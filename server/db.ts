import { createHash, randomBytes } from 'node:crypto';
import type { BoardRow, Profile } from '../shared/protocol.ts';
import type { Query, Store } from './store.ts';

export type User = { id: number; google_sub: string | null; name: string; avatar: string | null };
const SESSION_DAYS = 90;
const hash = (t: string): string => createHash('sha256').update(t).digest('hex');
const USER = 'id, google_sub, name, avatar';

const schema = (kind: Store['kind']): string[] => {
  const id = kind === 'postgres' ? 'INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY' : 'INTEGER PRIMARY KEY';
  return [
    'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
    `CREATE TABLE IF NOT EXISTS users (
       id ${id}, google_sub TEXT UNIQUE, name TEXT NOT NULL, avatar TEXT, created BIGINT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS sessions (
       token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires BIGINT NOT NULL)`,
    'CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)',
    `CREATE TABLE IF NOT EXISTS runs (
       id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT,
       round INTEGER NOT NULL, total DOUBLE PRECISION NOT NULL, best DOUBLE PRECISION NOT NULL, won INTEGER NOT NULL, created BIGINT NOT NULL,
       PRIMARY KEY (user_id, id))`,
    'CREATE INDEX IF NOT EXISTS runs_day ON runs(day, round DESC, total DESC)',
    `CREATE TABLE IF NOT EXISTS results (
       match TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       mode TEXT NOT NULL, place INTEGER NOT NULL, won INTEGER NOT NULL, created BIGINT NOT NULL,
       PRIMARY KEY (user_id, match))`,
  ];
};

/** Accounts, sessions and results. Every statement here runs unchanged on SQLite and Postgres. */
export class Db {
  private store: Store;
  private constructor(store: Store) { this.store = store; }

  static async open(store: Store): Promise<Db> {
    for (const s of schema(store.kind)) await store.q(s);
    return new Db(store);
  }

  private async one<T>(q: Query, sql: string, ...p: (string | number | null)[]): Promise<T | undefined> { return (await q<T>(sql, ...p))[0]; }

  /** A random value created once and kept, used to make future daily seeds unguessable. */
  async secret(): Promise<string> {
    await this.store.q('INSERT INTO meta (k, v) VALUES ($1, $2) ON CONFLICT DO NOTHING', 'secret', randomBytes(32).toString('hex'));
    return (await this.one<{ v: string }>(this.store.q, 'SELECT v FROM meta WHERE k = $1', 'secret'))!.v;
  }

  async createGuest(name: string): Promise<User> {
    return (await this.one<User>(this.store.q, `INSERT INTO users (name, created) VALUES ($1, $2) RETURNING ${USER}`, name, Date.now()))!;
  }

  /**
   * Find or create the account for a Google identity. A guest who signs in keeps their results:
   * a new identity upgrades the guest row, and a known one absorbs it.
   */
  signIn(sub: string, name: string, avatar: string | null, guestId: number | null): Promise<User> {
    return this.store.tx(async (q) => {
      const known = await this.one<User>(q, `UPDATE users SET avatar = $1 WHERE google_sub = $2 RETURNING ${USER}`, avatar, sub);
      if (known) {
        const guest = guestId === null ? undefined : await this.one<User>(q, `SELECT ${USER} FROM users WHERE id = $1 AND google_sub IS NULL`, guestId);
        if (guest) {
          await q('UPDATE runs SET user_id = $1 WHERE user_id = $2 AND id NOT IN (SELECT id FROM runs WHERE user_id = $1)', known.id, guest.id);
          await q('UPDATE results SET user_id = $1 WHERE user_id = $2 AND match NOT IN (SELECT match FROM results WHERE user_id = $1)', known.id, guest.id);
          await q('DELETE FROM users WHERE id = $1', guest.id);
        }
        return known;
      }
      if (guestId !== null) {
        const up = await this.one<User>(q, `UPDATE users SET google_sub = $1, avatar = $2 WHERE id = $3 AND google_sub IS NULL RETURNING ${USER}`, sub, avatar, guestId);
        if (up) return up;
      }
      return (await this.one<User>(q,
        `INSERT INTO users (google_sub, name, avatar, created) VALUES ($1, $2, $3, $4)
         ON CONFLICT (google_sub) DO UPDATE SET avatar = excluded.avatar RETURNING ${USER}`, sub, name, avatar, Date.now()))!;
    });
  }

  async rename(id: number, name: string): Promise<void> { await this.store.q('UPDATE users SET name = $1 WHERE id = $2', name, id); }
  async deleteUser(id: number): Promise<void> { await this.store.q('DELETE FROM users WHERE id = $1', id); }

  async createSession(userId: number): Promise<{ token: string; maxAge: number }> {
    const token = randomBytes(32).toString('base64url');
    const maxAge = SESSION_DAYS * 86400;
    await this.store.q('DELETE FROM sessions WHERE expires < $1', Date.now());
    await this.store.q('INSERT INTO sessions (token, user_id, expires) VALUES ($1, $2, $3)', hash(token), userId, Date.now() + maxAge * 1000);
    return { token, maxAge };
  }
  sessionUser(token: string): Promise<User | undefined> {
    return this.one<User>(this.store.q,
      'SELECT u.id, u.google_sub, u.name, u.avatar FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND s.expires > $2',
      hash(token), Date.now());
  }
  async endSession(token: string): Promise<void> { await this.store.q('DELETE FROM sessions WHERE token = $1', hash(token)); }

  async saveRun(userId: number, r: { id: string; day: string | null; round: number; total: number; best: number; won: boolean }): Promise<void> {
    const higher = (c: string): string => `${c} = CASE WHEN excluded.${c} > runs.${c} THEN excluded.${c} ELSE runs.${c} END`;
    await this.store.q(
      `INSERT INTO runs (id, user_id, day, round, total, best, won, created) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id, id) DO UPDATE SET ${['round', 'total', 'best', 'won'].map(higher).join(', ')}`,
      r.id, userId, r.day, r.round, r.total, r.best, r.won ? 1 : 0, Date.now());
  }

  /** Each player's best attempt for a day, ranked by round reached and then by total score. */
  async dailyBoard(day: string, userId: number | null): Promise<{ rows: BoardRow[]; mine: { place: number; round: number; total: number } | null }> {
    const all = await this.store.q<{ uid: number; name: string; avatar: string | null; round: number; total: number; won: number }>(
      `SELECT * FROM (
         SELECT r.user_id AS uid, u.name, u.avatar, r.round, r.total, r.won,
           ROW_NUMBER() OVER (PARTITION BY r.user_id ORDER BY r.round DESC, r.total DESC) AS nth
         FROM runs r JOIN users u ON u.id = r.user_id WHERE r.day = $1) AS ranked
       WHERE nth = 1 ORDER BY round DESC, total DESC, uid`, day);
    const at = all.findIndex((r) => r.uid === userId);
    return {
      rows: all.slice(0, 50).map((r) => ({ name: r.name, avatar: r.avatar, round: r.round, total: r.total, won: !!r.won, you: r.uid === userId })),
      mine: at < 0 ? null : { place: at + 1, round: all[at]!.round, total: all[at]!.total },
    };
  }

  saveMatch(match: string, mode: string, rows: { userId: number; place: number; won: boolean }[]): Promise<void> {
    return this.store.tx(async (q) => {
      for (const r of rows) {
        // Selecting from users skips anyone who deleted their account mid-match.
        await q(
          `INSERT INTO results (match, user_id, mode, place, won, created)
           SELECT CAST($1 AS TEXT), id, CAST($2 AS TEXT), CAST($3 AS INTEGER), CAST($4 AS INTEGER), CAST($5 AS BIGINT) FROM users WHERE id = $6
           ON CONFLICT DO NOTHING`, match, mode, r.place, r.won ? 1 : 0, Date.now(), r.userId);
      }
    });
  }

  async profile(id: number): Promise<Profile> {
    // Postgres counts are 64-bit and arrive as text, so they are cast to ordinary integers.
    const r = (await this.one<{ runs: number; wins: number; round: number; hand: number }>(this.store.q,
      `SELECT CAST(count(*) AS INTEGER) AS runs, CAST(coalesce(sum(won), 0) AS INTEGER) AS wins,
         coalesce(max(round), 0) AS round, coalesce(max(best), 0) AS hand FROM runs WHERE user_id = $1`, id))!;
    const m = await this.store.q<{ mode: string; n: number; w: number }>(
      'SELECT mode, CAST(count(*) AS INTEGER) AS n, CAST(sum(won) AS INTEGER) AS w FROM results WHERE user_id = $1 GROUP BY mode', id);
    const of = (mode: string) => m.find((x) => x.mode === mode) ?? { n: 0, w: 0 };
    const [v, c] = [of('versus'), of('coop')];
    return {
      runs: r.runs, wins: r.wins, bestRound: r.round, bestHand: r.hand,
      versusPlayed: v.n, versusWon: v.w, coopPlayed: c.n, coopWon: c.w,
    };
  }

  close(): Promise<void> { return this.store.close(); }
}
