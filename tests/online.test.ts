import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { WebSocket } from 'ws';
import { createApp, type App } from '../server/app.ts';
import { sqliteStore, type Query, type Store } from '../server/store.ts';
import { act, newGame, type Action, type Game, type Out } from '../shared/engine.ts';
import { WILD_IDS } from '../shared/wilds.ts';
import type { Daily, RoomView, ToClient, ToServer } from '../shared/protocol.ts';
import { botAction, legal } from './bot.ts';

/** Run with TEST_DB=postgres to test against a real Postgres engine that lives in memory. */
async function testStore(): Promise<Store> {
  if (process.env['TEST_DB'] !== 'postgres') return sqliteStore(':memory:');
  const { PGlite } = await import('@electric-sql/pglite');
  const db = await PGlite.create();
  const on = (c: Pick<typeof db, 'query'>): Query => async <T>(sql: string, ...p: unknown[]) => (await c.query<T>(sql, p)).rows;
  return { kind: 'postgres', q: on(db), tx: (f) => db.transaction((t) => f(on(t as never))), close: () => db.close() };
}

const CLIENT = 'test-client';
let app: App;
let idp: Server;
let url = '';
let idpUrl = '';
/** What the fake identity provider will answer next. */
let next = { sub: 'g-1', given_name: 'Asha', picture: 'https://lh3.googleusercontent.com/a', aud: CLIENT, badNonce: false, badKey: false };
const grants = new Map<string, { nonce: string; challenge: string; redirect: string }>();

const port = (s: Server): number => (s.address() as AddressInfo).port;
const freePort = async (): Promise<number> => { const s = createServer(); await new Promise<void>((r) => s.listen(0, () => r())); const p = port(s); await new Promise((r) => s.close(r)); return p; };

before(async () => {
  const good = await generateKeyPair('RS256');
  const evil = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(good.publicKey)), kid: 'k', alg: 'RS256', use: 'sig' };
  idp = createServer(async (req, res) => {
    if (req.url === '/jwks') return void res.setHeader('content-type', 'application/json').end(JSON.stringify({ keys: [jwk] }));
    let text = '';
    for await (const c of req) text += String(c);
    const f = new URLSearchParams(text);
    const g = grants.get(f.get('code') ?? '');
    grants.delete(f.get('code') ?? '');
    const ok = g && f.get('client_secret') === 'shh' && f.get('redirect_uri') === g.redirect
      && createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') === g.challenge;
    if (!ok) return void res.writeHead(400).end('{}');
    const { aud, badKey, badNonce, ...claims } = next;
    const id_token = await new SignJWT({ ...claims, nonce: badNonce ? 'x' : g.nonce }).setProtectedHeader({ alg: 'RS256', kid: 'k' })
      .setIssuer(idpUrl).setAudience(aud).setIssuedAt().setExpirationTime('5m').sign(badKey ? evil.privateKey : good.privateKey);
    res.setHeader('content-type', 'application/json').end(JSON.stringify({ id_token }));
  });
  await new Promise<void>((r) => idp.listen(0, () => r()));
  idpUrl = `http://localhost:${port(idp)}`;
  const p = await freePort();
  url = `http://localhost:${p}`;
  app = await createApp({
    publicUrl: url, store: await testStore(), dist: null, ipHeader: 'cf-connecting-ip',
    google: { clientId: CLIENT, clientSecret: 'shh', authUrl: `${idpUrl}/auth`, tokenUrl: `${idpUrl}/token`, jwksUrl: `${idpUrl}/jwks`, issuers: [idpUrl] },
    timings: { play: 4000, shop: 4000, publicStart: 300, grace: 300, drop: 900 },
  });
  await new Promise<void>((r) => app.server.listen(p, () => r()));
});
after(async () => { await app.close(); idp.close(); idp.closeAllConnections(); });

/** A browser, as far as cookies are concerned. */
class Browser {
  jar = new Map<string, string>();
  ip = `10.0.0.${Math.floor(Math.random() * 1e6)}`;
  cookie(): string { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  async call(path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
      headers: { cookie: this.cookie(), origin: url, 'cf-connecting-ip': this.ip, 'x-forwarded-for': `${this.ip}, 66.241.0.1`, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const c of res.headers.getSetCookie()) {
      assert.match(c, /HttpOnly; SameSite=Lax/);
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!;
      if (v) this.jar.set(k!, v); else this.jar.delete(k!);
    }
    return res;
  }
  async json<T>(path: string, body?: unknown): Promise<T> { const r = await this.call(path, body); assert.equal(r.status, 200, `${path} ${r.status}`); return (await r.json()) as T; }
  async guest(name: string): Promise<this> { await this.json('/api/guest', { name }); return this; }
  async google(): Promise<string> {
    const to = new URL((await this.call('/auth/google')).headers.get('location')!);
    const code = Math.random().toString(36);
    grants.set(code, { nonce: to.searchParams.get('nonce')!, challenge: to.searchParams.get('code_challenge')!, redirect: to.searchParams.get('redirect_uri')! });
    return (await this.call(`/auth/google/callback?code=${code}&state=${to.searchParams.get('state')}`)).headers.get('location')!;
  }
  me() { return this.json<{ me: { name: string; guest: boolean } | null }>('/api/me').then((r) => r.me); }
}

class Client {
  ws: WebSocket;
  room: RoomView | null = null;
  st: Game | null = null;
  out: Out[] = [];
  errors: string[] = [];
  closed: number | null = null;
  games = 0;
  constructor(b: Browser, origin = url) {
    this.ws = new WebSocket(url.replace('http', 'ws') + '/ws', { headers: { cookie: b.cookie(), origin } });
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ToClient;
      if (m.t === 'room') this.room = m.room;
      if (m.t === 'game') { this.st = m.st; this.out = m.out; this.games++; }
      if (m.t === 'error') this.errors.push(m.text);
    });
    this.ws.on('close', (c) => { this.closed = c; });
    this.ws.on('error', () => { this.closed ??= -1; });
  }
  send(m: ToServer | Record<string, unknown>): void { this.ws.send(JSON.stringify(m)); }
  async act(a: Action): Promise<void> { const n = this.games; this.send({ t: 'act', a }); await until(() => this.games > n, `action reply to ${JSON.stringify(a)} phase ${this.st?.phase} room ${this.room?.phase} round ${this.room?.round} errors ${this.errors} closed ${this.closed} ${JSON.stringify(this.room?.players)}`); }
}
async function until(f: () => boolean, what: string, ms = 6000): Promise<void> {
  const end = Date.now() + ms;
  while (!f()) { if (Date.now() > end) assert.fail(`timed out: ${what}`); await new Promise((r) => setTimeout(r, 5)); }
}
async function seat(name: string): Promise<Client> { const c = new Client(await new Browser().guest(name)); await until(() => c.ws.readyState === 1, 'open'); return c; }
async function table(n: number, mode: 'versus' | 'coop', lives = 3): Promise<Client[]> {
  const cs = await Promise.all(Array.from({ length: n }, (_, i) => seat(`P${i + 1}`)));
  cs[0]!.send({ t: 'create', mode });
  await until(() => !!cs[0]!.room, 'room');
  for (const c of cs.slice(1)) { c.send({ t: 'join', code: cs[0]!.room!.code.toLowerCase() }); await until(() => !!c.room, 'join'); }
  cs[0]!.send({ t: 'setup', mode, deck: 'midnight', lives });
  cs[0]!.send({ t: 'start' });
  await until(() => cs.every((c) => c.st?.phase === 'play'), 'start');
  return cs;
}
const close = (cs: Client[]): void => cs.forEach((c) => c.ws.terminate());

test('google sign-in creates an account and keeps a session', async () => {
  const b = new Browser();
  assert.equal(await b.me(), null);
  assert.equal(await b.google(), '/?signin=ok');
  assert.deepEqual(await b.me(), { name: 'Asha', avatar: next.picture, guest: false });
  await b.json('/api/logout', {});
  assert.equal(await b.me(), null);
});

test('google sign-in refuses forged or replayed replies', async () => {
  const good = { ...next };
  for (const bad of [{ badNonce: true }, { badKey: true }, { aud: 'other-app' }]) {
    next = { ...good, ...bad };
    const b = new Browser();
    assert.equal(await b.google(), '/?signin=failed', JSON.stringify(bad));
    assert.equal(await b.me(), null);
  }
  next = good;
  const victim = new Browser();
  const attacker = new Browser();
  const state = new URL((await attacker.call('/auth/google')).headers.get('location')!).searchParams.get('state');
  assert.equal((await victim.call(`/auth/google/callback?code=x&state=${state}`)).headers.get('location'), '/?signin=failed');
  assert.equal((await victim.call('/auth/google/callback?error=access_denied')).headers.get('location'), '/?signin=cancelled');
});

test('the phone app signs in through the browser and keeps the guest', async () => {
  next = { ...next, sub: 'g-app' };
  const verifier = 'v'.repeat(43);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const flow = async (phone: Browser): Promise<string> => {
    const to = new URL((await phone.call(`/auth/google?app=${challenge}`)).headers.get('location')!);
    const code = Math.random().toString(36);
    grants.set(code, { nonce: to.searchParams.get('nonce')!, challenge: to.searchParams.get('code_challenge')!, redirect: to.searchParams.get('redirect_uri')! });
    const res = await phone.call(`/auth/google/callback?code=${code}&state=${to.searchParams.get('state')}`);
    assert.equal(res.status, 200);
    return /href="wildstack:\/\/signin\?code=([\w-]+)"/.exec(await res.text())![1]!;
  };
  const web = new Browser(); // the phone's browser, which shares no cookies with the app
  const app = await new Browser().guest('Meera');
  await app.json('/api/run', finishedRun('app-run-1'));
  const code = await flow(web);
  assert.equal(await web.me(), null, 'the browser itself is not signed in');
  await app.json('/api/app-signin', { code, verifier });
  assert.deepEqual({ ...(await app.me()), avatar: null }, { name: 'Meera', avatar: null, guest: false });
  assert.equal((await app.json<{ runs: number }>('/api/profile')).runs, 1);
  assert.equal((await new Browser().call('/api/app-signin', { code, verifier })).status, 400, 'a code works once');
  const stolen = await flow(web);
  assert.equal((await new Browser().call('/api/app-signin', { code: stolen, verifier: 'x'.repeat(43) })).status, 400, 'a code is useless without the secret');
  assert.equal((await new Browser().call('/api/app-signin', { code: stolen, verifier })).status, 400, 'and a wrong secret uses it up');
  assert.equal((await web.call('/auth/google?app=short')).status, 400);
  const state = new URL((await web.call(`/auth/google?app=${challenge}`)).headers.get('location')!).searchParams.get('state');
  assert.match(await (await web.call(`/auth/google/callback?error=access_denied&state=${state}`)).text(), /wildstack:\/\/signin\?error=cancelled/);
});

test('a guest who signs in keeps their results', async () => {
  const run = finishedRun('guest-run');
  next = { ...next, sub: 'g-new' };
  const b = await new Browser().guest('Ravi');
  await b.json('/api/run', run);
  await b.google();
  assert.deepEqual({ ...(await b.me()), avatar: null }, { name: 'Ravi', avatar: null, guest: false });
  assert.equal((await b.json<{ runs: number }>('/api/profile')).runs, 1);
  const other = await new Browser().guest('Phone');
  await other.json('/api/run', { ...run, id: 'second-run-1' });
  await other.google();
  assert.equal((await other.me())!.name, 'Ravi');
  assert.equal((await other.json<{ runs: number }>('/api/profile')).runs, 2);
  await other.json('/api/delete-account', {});
  assert.equal(await b.me(), null, 'deleting the account ends every session');
});

function finishedRun(id: string, seed = 'abc', deck: Parameters<typeof newGame>[0]['deck'] = 'midnight', day: string | null = null) {
  let st = newGame({ seed, deck });
  const log: Action[] = [];
  while (st.phase !== 'over' && !st.won) {
    // Play badly on purpose, so the run ends quickly.
    const a: Action = st.phase === 'play' ? { a: 'play', c: st.hand.slice(0, 1) } : botAction(st);
    log.push(a);
    st = act(st, a).st;
  }
  return { v: 1, id, seed, deck, day, log };
}

test('solo runs are verified by replay', async () => {
  const b = await new Browser().guest('Solo');
  const d = await b.json<Daily>('/api/daily');
  const run = finishedRun('daily-run-1', d.seed, d.deck, d.date);
  await b.json('/api/run', run);
  const after1 = await b.json<Daily>('/api/daily');
  assert(after1.mine && after1.rows.some((r) => r.you && r.total === after1.mine!.total));
  const status = async (x: unknown) => (await b.call('/api/run', x)).status;
  assert.equal(await status({ ...run, log: run.log.slice(0, -1) }), 400, 'unfinished');
  assert.equal(await status({ ...run, log: [{ a: 'play', c: [99] }] }), 400, 'illegal');
  assert.equal(await status({ ...run, log: 'x' }), 400);
  assert.equal(await status({ ...run, day: '2020-01-01' }), 400, 'old day');
  assert.equal(await status({ ...run, v: 0 }), 409);
  assert.equal((await new Browser().call('/api/run', run)).status, 401);
});

test('cross-site requests and bad names are refused', async () => {
  const b = new Browser();
  assert.equal((await b.call('/api/guest', { name: 'x' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await b.call('/api/guest', { name: ' \u0000 ' })).status, 400);
  assert.equal((await b.call('/api/nope')).status, 404);
  await b.guest('  <b>Long name that goes on</b> ');
  assert.equal((await b.me())!.name, '<b>Long name tha');
  const evil = new Client(b, 'https://evil.example');
  await until(() => evil.closed !== null, 'refused');
  const anon = new Client(new Browser());
  await until(() => anon.closed !== null, 'refused');
});

test('versus: a full match with real play ends with one winner', async () => {
  const cs = await table(3, 'versus', 1);
  assert(cs.every((c) => c.st!.seed === '' && Object.keys(c.st!.rng).length === 0), 'secrets stay on the server');
  assert.deepEqual(cs[0]!.st!.hand, cs[1]!.st!.hand, 'same shuffle for everyone');
  // Player 1 plays well, player 2 plays one card at a time, player 3 stands at once.
  await cs[2]!.act({ a: 'stand' });
  for (let i = 0; i < 4; i++) await cs[1]!.act({ a: 'play', c: cs[1]!.st!.hand.slice(0, 1) });
  while (cs[0]!.st!.phase === 'play') { const st = { ...cs[0]!.st!, target: 1e6 }; await cs[0]!.act(botAction(st)); }
  await until(() => cs[0]!.room!.phase === 'shop', 'shop');
  const p3 = cs[2]!.room!.players.find((p) => p.you)!;
  assert.deepEqual([p3.alive, p3.lives, p3.place], [false, 0, 3]);
  assert.equal(cs[0]!.room!.last!.rows.length, 3);
  const w = cs[0]!.st!.shop!.items.find((i) => legal(cs[0]!.st!, { a: 'buy', i: i.id }) && i.kind === 'wild');
  if (w) await cs[0]!.act({ a: 'buy', i: w.id });
  cs[2]!.send({ t: 'act', a: { a: 'next' } });
  await until(() => cs[2]!.errors.length > 0, 'eliminated players cannot act');
  await cs[0]!.act({ a: 'next' });
  await cs[1]!.act({ a: 'next' });
  await until(() => cs[0]!.room!.round === 2 && cs[0]!.st!.phase === 'play', 'round 2');
  for (let i = 0; i < 4; i++) await cs[0]!.act(botAction({ ...cs[0]!.st!, discards: 0 }));
  await cs[1]!.act({ a: 'stand' });
  await until(() => cs[0]!.room!.phase === 'over', 'over');
  assert.deepEqual(cs[0]!.room!.players.map((p) => p.place), [1, 2, 3]);
  cs[1]!.send({ t: 'rematch' });
  await until(() => cs.every((c) => c.room!.phase === 'lobby'), 'rematch');
  close(cs);
});

test('co-op: the team shares a target and two lives', async () => {
  const cs = await table(2, 'coop');
  assert.equal(cs[0]!.room!.team!.target, 560);
  for (let round = 1; round <= 2; round++) {
    await Promise.all(cs.map((c) => c.act({ a: 'stand' })));
    if (round === 1) {
      await until(() => cs[0]!.room!.phase === 'shop', 'shop');
      assert.equal(cs[0]!.room!.team!.lives, 1);
      await Promise.all(cs.map((c) => c.act({ a: 'next' })));
      await until(() => cs.every((c) => c.st!.phase === 'play'), 'next round');
    }
  }
  await until(() => cs[0]!.room!.phase === 'over', 'over');
  assert.equal(cs[0]!.room!.teamWon, false);
  close(cs);
});

test('co-op: reaching the team target ends the round for everyone', async () => {
  const cs = await table(2, 'coop');
  for (let c; (c = cs.find((x) => x.st!.phase === 'play')) && cs[0]!.room!.phase === 'play';) {
    await c.act(botAction(c.st!));
  }
  await until(() => cs[0]!.room!.phase === 'shop', 'shop');
  const last = cs[0]!.room!.last!.team!;
  assert.equal(last.passed, last.score >= last.target);
  close(cs);
});

test('reconnecting resumes the game, and a second tab replaces the first', async () => {
  const b = await new Browser().guest('Back');
  const a = new Client(b);
  await until(() => a.ws.readyState === 1, 'open');
  const other = await seat('Other');
  a.send({ t: 'create', mode: 'versus' });
  await until(() => !!a.room, 'room');
  other.send({ t: 'join', code: a.room!.code });
  await until(() => a.room!.players.length === 2, 'join');
  a.send({ t: 'start' });
  await until(() => a.st?.phase === 'play', 'play');
  await a.act({ a: 'play', c: a.st!.hand.slice(0, 1) });
  const score = a.st!.score;
  a.ws.terminate();
  await until(() => other.room!.players.some((p) => !p.online), 'offline shown');
  const again = new Client(b);
  await until(() => !!again.st, 'resumed');
  assert.equal(again.st!.score, score);
  const tab = new Client(b);
  await until(() => again.closed === 4000, 'replaced');
  await until(() => !!tab.st, 'tab has the game');
  tab.ws.terminate();
  await until(() => other.room!.phase === 'over', 'dropped player loses');
  assert.equal(other.room!.players.find((p) => p.you)!.place, 1);
  close([other]);
});

test('an idle table is moved on by the timer', async () => {
  const cs = await table(2, 'versus', 1);
  await until(() => cs[0]!.room!.phase === 'over', 'timer', 7000);
  assert.deepEqual(cs[0]!.room!.players.map((p) => p.place).sort(), [1, 2]);
  close(cs);
});

test('quick match pairs strangers and starts by itself', async () => {
  const cs = await Promise.all([seat('Q1'), seat('Q2')]);
  for (const c of cs) { c.send({ t: 'quick', mode: 'versus' }); await until(() => !!c.room, 'room'); }
  assert.equal(cs[0]!.room!.code, cs[1]!.room!.code);
  await until(() => cs.every((c) => c.st?.phase === 'play'), 'auto start');
  close(cs);
});

test('host rules, bad input and flooding', async () => {
  const [a, b] = await Promise.all([seat('Host'), seat('Guest')]);
  a!.send({ t: 'create', mode: 'versus' });
  await until(() => !!a!.room, 'room');
  a!.send({ t: 'start' });
  await until(() => a!.errors.length === 1, 'needs 2');
  b!.send({ t: 'join', code: 'ZZZZZ' });
  await until(() => b!.errors.length === 1, 'no room');
  b!.send({ t: 'join', code: a!.room!.code });
  await until(() => !!b!.room, 'join');
  b!.send({ t: 'start' });
  b!.send({ t: 'setup', mode: 'versus', deck: 'midnight', lives: 1 });
  b!.send({ t: '__proto__' });
  b!.ws.send('not json');
  await until(() => b!.errors.length === 5, 'four refusals');
  a!.send({ t: 'setup', mode: 'versus', deck: 'toString', lives: 3 });
  await until(() => a!.errors.length === 2, 'bad deck');
  a!.send({ t: 'leave' });
  await until(() => b!.room!.players[0]!.host && b!.room!.players.length === 1, 'host moves on');
  for (let i = 0; i < 80; i++) b!.send({ t: 'ready', on: true });
  await until(() => b!.closed === 4008, 'flood closed');
  close([a!]);
});

test('eight bots finish a versus match', async () => {
  const cs = await table(8, 'versus', 1);
  const drive = async (c: Client, i: number): Promise<void> => {
    while (c.room!.phase !== 'over' && c.room!.players.find((p) => p.you)!.alive) {
      const st = c.st!;
      if (c.room!.phase === 'play' && st.phase === 'play') await c.act(i % 2 ? { a: 'play', c: st.hand.slice(0, 5) } : botAction({ ...st, discards: 0 }));
      else if (c.room!.phase === 'shop' && (st.phase === 'shop' || st.phase === 'pack')) await c.act(st.phase === 'pack' ? { a: 'skippack' } : { a: 'next' });
      else await new Promise((r) => setTimeout(r, 5));
    }
  };
  await Promise.all(cs.map(drive));
  await until(() => cs[0]!.room!.phase === 'over', 'over');
  assert.deepEqual(cs[0]!.room!.players.map((p) => p.place).sort(), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert(cs[0]!.room!.players.every((p) => p.wilds.every((w) => WILD_IDS.includes(w.k))));
  close(cs);
});

test('a live site forwards other addresses to its public one', async () => {
  const live = await createApp({ publicUrl: 'https://game.example', store: await testStore(), dist: null, ipHeader: null, google: null });
  live.pages = (_req, res) => void res.end('page');
  const p = await freePort();
  await new Promise<void>((r) => live.server.listen(p, () => r()));
  const get = (path: string, host: string) => new Promise<{ status: number; to: string | undefined }>((done, fail) => {
    request({ port: p, path, headers: { host } }, (res) => { res.resume(); done({ status: res.statusCode!, to: res.headers.location }); }).on('error', fail).end();
  });
  try {
    assert.deepEqual(await get('/?room=ABCD', 'game.host.example'), { status: 308, to: 'https://game.example/?room=ABCD' });
    assert.equal((await get('//evil.example/x', 'game.host.example')).to, 'https://game.example/x');
    assert.equal((await get('/', 'game.example')).status, 200);
    assert.equal((await get('/healthz', '172.19.0.2:5180')).status, 200);
  } finally { await live.close(); }
});
