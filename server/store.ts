import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import pg from 'pg';

export type Value = string | number | null;
/** Run one statement. Parameters are written $1, $2 and so on, which SQLite and Postgres both understand. */
export type Query = <T = unknown>(sql: string, ...p: Value[]) => Promise<T[]>;
export type Store = {
  kind: 'sqlite' | 'postgres';
  q: Query;
  /** Run several statements that succeed or fail together. */
  tx<T>(f: (q: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

/** A local file, for development and for hosts with a persistent disk. */
export function sqliteStore(path: string): Store {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  const direct: Query = async <T>(sql: string, ...p: Value[]) => {
    const named = Object.fromEntries(p.map((v, i) => [`$${i + 1}`, v]));
    return (p.length ? db.prepare(sql).all(named) : db.prepare(sql).all()) as T[];
  };
  // There is one connection, so work waits its turn and nothing slips into another caller's transaction.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(f: () => Promise<T>): Promise<T> => {
    const mine = last.then(f);
    last = mine.catch(() => undefined);
    return mine;
  };
  return {
    kind: 'sqlite',
    q: (sql, ...p) => inTurn(() => direct(sql, ...p)),
    tx: (f) => inTurn(async () => {
      db.exec('BEGIN IMMEDIATE');
      try { const r = await f(direct); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    }),
    close: () => inTurn(async () => db.close()),
  };
}

/** A hosted Postgres database, for hosts without a disk. */
export function postgresStore(url: string): Store {
  const u = new URL(url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  // The certificate is always checked for remote servers, whatever the address asks for.
  u.searchParams.delete('sslmode');
  u.searchParams.delete('channel_binding');
  const pool = new pg.Pool({
    connectionString: u.href, ssl: local ? false : { rejectUnauthorized: true },
    max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000, query_timeout: 15_000,
  });
  // A sleeping database drops idle connections. The pool opens a new one next time.
  pool.on('error', (e) => console.error('Database connection dropped:', e.message));
  return {
    kind: 'postgres',
    q: async <T>(sql: string, ...p: Value[]) => (await pool.query(sql, p)).rows as T[],
    async tx(f) {
      const c = await pool.connect();
      let broken = false;
      try {
        await c.query('BEGIN');
        const r = await f(async <T>(sql: string, ...p: Value[]) => (await c.query(sql, p)).rows as T[]);
        await c.query('COMMIT');
        return r;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => { broken = true; });
        throw e;
      } finally { c.release(broken); }
    },
    close: () => pool.end(),
  };
}
