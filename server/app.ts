import { createHmac } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { RULES_VERSION, RuleError, parseAction, replay, type Action } from '../shared/engine.ts';
import { DECKS, DECK_IDS, type DeckId } from '../shared/content.ts';
import type { Daily, Me, ToClient } from '../shared/protocol.ts';
import { hash32 } from '../shared/rng.ts';
import { Db, type User } from './db.ts';
import type { Store } from './store.ts';
import { APP_LINK, AppSignIn, GoogleAuth, type GoogleConfig, type Identity } from './google.ts';
import { Rooms, TIMINGS, type Conn, type Timings } from './rooms.ts';

export type AppConfig = {
  publicUrl: string;
  store: Store;
  google: GoogleConfig | null;
  /** Folder with the built client, or null when a dev server handles pages. */
  dist: string | null;
  /** Header in which the proxy reports the player's address, or null when there is no proxy. */
  ipHeader: string | null;
  timings?: Timings;
};
export type App = {
  server: Server;
  /** Serves anything that is not an API route. Replaced by the dev server in development. */
  pages: (req: IncomingMessage, res: ServerResponse) => void;
  close(): Promise<void>;
};

const MAX_BODY = 256 * 1024;
const MAX_LOG = 4000;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Token bucket per key, forgotten once full again. */
class Limiter {
  private buckets = new Map<string, { n: number; at: number }>();
  private size: number;
  private perSec: number;
  constructor(size: number, perSec: number) { this.size = size; this.perSec = perSec; }
  take(key: string): boolean {
    const now = Date.now();
    if (this.buckets.size > 10_000) for (const [k, b] of this.buckets) if (b.n + ((now - b.at) / 1000) * this.perSec >= this.size) this.buckets.delete(k);
    const b = this.buckets.get(key) ?? { n: this.size, at: now };
    b.n = Math.min(this.size, b.n + ((now - b.at) / 1000) * this.perSec);
    b.at = now;
    this.buckets.set(key, b);
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  }
}

export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return s ? [...s].slice(0, 16).join('').trim() : null;
}

function cookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return out;
}

export const today = (ms = Date.now()): string => new Date(ms).toISOString().slice(0, 10);

export async function createApp(cfg: AppConfig): Promise<App> {
  const db = await Db.open(cfg.store);
  const secret = await db.secret();
  const base = new URL(cfg.publicUrl);
  const secure = base.protocol === 'https:';
  const google = cfg.google ? new GoogleAuth(cfg.google, new URL('/auth/google/callback', base).href) : null;
  const appSignIn = new AppSignIn();
  const rooms = new Rooms(cfg.timings ?? TIMINGS, (match, mode, rows) => {
    db.saveMatch(match, mode, rows).catch((e: unknown) => console.error('Could not save a match:', e));
  });
  const authLimit = new Limiter(20, 0.2);
  const guestLimit = new Limiter(20, 0.05);
  const runLimit = new Limiter(10, 0.1);

  let warned = false;
  const ipOf = (req: IncomingMessage): string => {
    const fwd = cfg.ipHeader ? String(req.headers[cfg.ipHeader] ?? '').split(',').pop()!.trim() : '';
    if (cfg.ipHeader && !fwd && !warned) {
      warned = true;
      console.warn(`The proxy did not send ${cfg.ipHeader}, so all players share one rate limit.`);
    }
    return fwd || req.socket.remoteAddress || 'unknown';
  };
  /** Requests that change something must come from our own pages. */
  const sameOrigin = (req: IncomingMessage): boolean => {
    const o = req.headers.origin;
    if (!o || !URL.canParse(o)) return false;
    const host = new URL(o).host;
    return host === base.host || host === req.headers.host;
  };
  const cookie = (name: string, value: string, maxAge: number): string =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  const userOf = async (req: IncomingMessage): Promise<User | undefined> => {
    const t = cookies(req)['ws_session'];
    return t ? db.sessionUser(t) : undefined;
  };
  const meOf = (u: User): Me => ({ name: u.name, avatar: u.avatar, guest: u.google_sub === null });
  const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };
  const go = (res: ServerResponse, to: string, set: string[] = []): void => {
    res.writeHead(302, { location: to, 'cache-control': 'no-store', 'set-cookie': set });
    res.end();
  };

  /** Sends the phone's browser back to the app. The button is there because some browsers only follow such links on a tap. */
  const backToApp = (res: ServerResponse, query: string, clear: string): void => {
    const link = `${APP_LINK}?${query}`;
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'set-cookie': clear,
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    });
    res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="0;url=${link}"><title>Wildstack</title>
<body style="margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:20px;background:#0b0d14;color:#f0ebe3;font:18px system-ui,sans-serif;text-align:center">
<p style="margin:0">${query.startsWith('code=') ? 'You are signed in.' : 'You are not signed in.'}</p><a href="${link}" style="background:#ffb43a;color:#1d1200;padding:14px 26px;border-radius:10px;font-weight:700;text-decoration:none">Back to Wildstack</a></body></html>`);
  };
  /** Turn a checked Google identity into a session, keeping what a guest already played. */
  const enter = async (req: IncomingMessage, who: Identity): Promise<{ user: User; set: string }> => {
    const old = cookies(req)['ws_session'];
    const guest = await userOf(req);
    const user = await db.signIn(who.sub, cleanName(who.name) ?? 'Player', who.avatar, guest && guest.google_sub === null ? guest.id : null);
    if (old) await db.endSession(old);
    const s = await db.createSession(user.id);
    return { user, set: cookie('ws_session', s.token, s.maxAge) };
  };

  const dailyOf = (date: string): { seed: string; deck: DeckId } => {
    const seed = createHmac('sha256', secret).update(date).digest('hex').slice(0, 12);
    return { seed, deck: DECK_IDS[hash32(seed) % DECK_IDS.length]! };
  };

  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req as AsyncIterable<Buffer>) {
      size += c.length;
      if (size > MAX_BODY) throw new HttpError(413, 'Too large');
      chunks.push(c);
    }
    if (!size) return {};
    try {
      const v: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch { /* handled below */ }
    throw new HttpError(400, 'Bad JSON');
  }

  /** Accept a finished solo run by replaying it, so nobody can submit a score they did not play. */
  async function submitRun(u: User, b: Record<string, unknown>): Promise<void> {
    if (b['v'] !== RULES_VERSION) throw new HttpError(409, 'This run was played on an older version of the game');
    const id = b['id'];
    if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id)) throw new HttpError(400, 'Bad run id');
    const day = b['day'] ?? null;
    let seed: string;
    let deck: DeckId;
    if (day === null) {
      if (typeof b['seed'] !== 'string' || b['seed'].length > 40 || typeof b['deck'] !== 'string' || !Object.hasOwn(DECKS, b['deck'])) throw new HttpError(400, 'Bad run');
      seed = b['seed'];
      deck = b['deck'] as DeckId;
    } else {
      // A run started just before midnight still counts for its own day.
      if (day !== today() && day !== today(Date.now() - 86_400_000)) throw new HttpError(400, 'That daily challenge is over');
      ({ seed, deck } = dailyOf(day as string));
    }
    const raw = b['log'];
    if (!Array.isArray(raw) || raw.length > MAX_LOG) throw new HttpError(400, 'Bad run log');
    const log: Action[] = raw.map((x) => {
      const a = parseAction(x);
      if (!a) throw new HttpError(400, 'Bad run log');
      return a;
    });
    let end;
    try { end = replay({ seed, deck }, log); } catch (e) {
      if (e instanceof RuleError) throw new HttpError(400, 'That run does not follow the rules');
      throw e;
    }
    if (end.phase !== 'over' && !end.won) throw new HttpError(400, 'That run is not finished');
    await db.saveRun(u.id, { id, day: day as string | null, round: end.round, total: end.stats.total, best: end.stats.best, won: end.won });
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<void> {
    const key = `${req.method} ${path}`;
    if (req.method === 'POST' && !sameOrigin(req)) throw new HttpError(403, 'Wrong origin');
    const signedIn = async (): Promise<User> => {
      const u = await userOf(req);
      if (!u) throw new HttpError(401, 'Pick a name or sign in first');
      return u;
    };

    switch (key) {
      case 'GET /healthz': return json(res, 200, { ok: true });
      case 'GET /api/me': {
        const u = await userOf(req);
        return json(res, 200, { me: u ? meOf(u) : null, google: !!google, app: !!google });
      }
      case 'POST /api/guest': {
        if (await userOf(req)) throw new HttpError(409, 'You already have a name');
        if (!guestLimit.take(ipOf(req))) throw new HttpError(429, 'Too many new players from your network. Try again soon');
        const name = cleanName((await body(req))['name']);
        if (!name) throw new HttpError(400, 'Enter a name');
        const u = await db.createGuest(name);
        const s = await db.createSession(u.id);
        return json(res, 200, { me: meOf(u) }, { 'set-cookie': cookie('ws_session', s.token, s.maxAge) });
      }
      case 'POST /api/name': {
        const u = await signedIn();
        const name = cleanName((await body(req))['name']);
        if (!name) throw new HttpError(400, 'Enter a name');
        await db.rename(u.id, name);
        return json(res, 200, { me: meOf({ ...u, name }) });
      }
      case 'POST /api/logout': {
        const t = cookies(req)['ws_session'];
        if (t) await db.endSession(t);
        return json(res, 200, {}, { 'set-cookie': cookie('ws_session', '', 0) });
      }
      case 'POST /api/delete-account':
        await db.deleteUser((await signedIn()).id);
        return json(res, 200, {}, { 'set-cookie': cookie('ws_session', '', 0) });
      case 'GET /api/profile': return json(res, 200, await db.profile((await signedIn()).id));
      case 'GET /api/daily': {
        const date = today();
        const out: Daily = { date, ...dailyOf(date), ...await db.dailyBoard(date, (await userOf(req))?.id ?? null) };
        return json(res, 200, out);
      }
      case 'POST /api/run': {
        const u = await signedIn();
        if (!runLimit.take(String(u.id))) throw new HttpError(429, 'Too many runs sent. Try again soon');
        await submitRun(u, await body(req));
        return json(res, 200, { ok: true });
      }
      case 'POST /api/app-signin': {
        if (!authLimit.take(ipOf(req))) throw new HttpError(429, 'Too many tries. Wait a minute');
        const b = await body(req);
        const who = appSignIn.redeem(b['code'], b['verifier']);
        if (!who) throw new HttpError(400, 'That sign-in has expired. Try again');
        const { user, set } = await enter(req, who);
        return json(res, 200, { me: meOf(user) }, { 'set-cookie': set });
      }
      case 'GET /auth/google': {
        if (!google) return go(res, '/?signin=off');
        if (!authLimit.take(ipOf(req))) return go(res, '/?signin=failed');
        const { url, state } = google.begin();
        const challenge = q.get('app');
        if (challenge !== null) {
          if (!AppSignIn.valid(challenge)) throw new HttpError(400, 'Bad sign-in request');
          appSignIn.begin(state, challenge);
        }
        return go(res, url, [cookie('ws_oauth', state, 600)]);
      }
      case 'GET /auth/google/callback': {
        const state = q.get('state') ?? '';
        const code = q.get('code');
        const clear = cookie('ws_oauth', '', 0);
        const challenge = appSignIn.claim(state);
        const back = (how: 'cancelled' | 'failed'): void => (challenge ? backToApp(res, `error=${how}`, clear) : go(res, `/?signin=${how}`, [clear]));
        if (q.has('error')) return back('cancelled');
        // The cookie ties the reply to the browser that started it, which blocks login CSRF.
        if (!google || !code || !state || cookies(req)['ws_oauth'] !== state) return back('failed');
        try {
          const who = await google.finish(state, code);
          if (challenge) return backToApp(res, `code=${appSignIn.grant(who, challenge)}`, clear);
          return go(res, '/?signin=ok', [clear, (await enter(req, who)).set]);
        } catch (e) {
          console.error('Google sign-in failed:', (e as Error).message);
          return back('failed');
        }
      }
    }
    if (path.startsWith('/api/') || path.startsWith('/auth/')) throw new HttpError(404, 'Not found');
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed');
    app.pages(req, res);
  }

  function serveDist(req: IncomingMessage, res: ServerResponse): void {
    if (!cfg.dist || !existsSync(join(cfg.dist, 'index.html'))) {
      res.writeHead(503, { 'content-type': 'text/plain' });
      return void res.end('The client is not built. Run: npm run build');
    }
    let path: string;
    try { path = decodeURIComponent(new URL(req.url ?? '/', base).pathname); } catch { throw new HttpError(400, 'Bad path'); }
    let file = normalize(join(cfg.dist, path));
    const inside = file.startsWith(normalize(cfg.dist) + sep) && !path.includes('\0');
    const found = inside && existsSync(file) && statSync(file).isFile();
    if (!found) {
      if (extname(path)) throw new HttpError(404, 'Not found');
      file = join(cfg.dist, 'index.html');
    }
    const host = req.headers.host ?? base.host;
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'content-length': statSync(file).size,
      'cache-control': found && path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'content-security-policy': `default-src 'self'; img-src 'self' data: https://*.googleusercontent.com; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://${host} wss://${host}; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
    });
    if (req.method === 'HEAD') return void res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  const server = createServer((req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    if (secure) res.setHeader('strict-transport-security', 'max-age=31536000');
    let url: URL;
    try { url = new URL(req.url ?? '/', base); } catch { res.writeHead(400); return void res.end(); }
    // One public address: the host's own address forwards here, so cookies and sign-in never split.
    // The host's health check calls the machine directly and must not be forwarded.
    if (secure && req.headers.host !== base.host && url.pathname !== '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(308, { location: base.origin + url.pathname + url.search });
      return void res.end();
    }
    route(req, res, url.pathname, url.searchParams).catch((e: unknown) => {
      const known = e instanceof HttpError;
      if (!known) console.error(e);
      if (res.headersSent) return res.destroy();
      json(res, known ? e.status : 500, { error: known ? e.message : 'Something went wrong on the server' });
      if (!req.complete) req.resume();
    });
  });

  /* ---------- live connections ---------- */

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const alive = new WeakSet<WebSocket>();
  server.on('upgrade', async (req, socket, head) => {
    let path = '';
    try { path = new URL(req.url ?? '/', base).pathname; } catch { /* refused below */ }
    if (path !== '/ws') {
      if (cfg.dist) socket.destroy(); // in development the dev server owns the other sockets
      return;
    }
    // Nothing else listens to this socket while the account is looked up.
    const drop = (): void => { socket.destroy(); };
    socket.on('error', drop);
    let user: User | undefined;
    try { user = await userOf(req); } catch (e) { console.error(e); return drop(); }
    if (!sameOrigin(req) || !user) {
      socket.end(`HTTP/1.1 ${user ? 403 : 401} Refused\r\nConnection: close\r\n\r\n`);
      return;
    }
    const { id, name, avatar } = user;
    socket.off('error', drop);
    wss.handleUpgrade(req, socket, head, (ws) => {
      alive.add(ws);
      const conn: Conn = {
        send: (m: ToClient) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); },
        close: (code, why) => ws.close(code, why),
      };
      const who = { id, name, avatar };
      const limit = new Limiter(40, 12);
      ws.on('pong', () => alive.add(ws));
      ws.on('error', () => ws.terminate());
      ws.on('close', () => rooms.disconnect(who.id, conn));
      ws.on('message', (data) => {
        if (!limit.take('c')) return ws.close(4008, 'too many messages');
        let m: unknown;
        try { m = JSON.parse(String(data)); } catch { return conn.send({ t: 'error', text: 'Bad message' }); }
        try { rooms.receive(who, conn, m); } catch (e) {
          console.error(e);
          conn.send({ t: 'error', text: 'Something went wrong on the server' });
        }
      });
      rooms.connect(who, conn);
    });
  });
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) { ws.terminate(); continue; }
      alive.delete(ws);
      ws.ping();
    }
  }, 20_000);

  const app: App = {
    server,
    pages: serveDist,
    async close() {
      clearInterval(beat);
      rooms.stop();
      for (const ws of wss.clients) ws.terminate();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
      await db.close();
    },
  };
  return app;
}

