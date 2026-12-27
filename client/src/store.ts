import { RuleError, act, newGame, type Action, type Game, type Out, type Step } from '../../shared/engine.ts';
import { HAND, type HandId } from '../../shared/hands.ts';
import { bossDef, type DeckId } from '../../shared/content.ts';
import type { Daily, Me, RoomView, ToClient, ToServer } from '../../shared/protocol.ts';
import { play, setRain, setVolume, thunder } from './audio.ts';
import { Street, type TierChoice } from './gfx/street.ts';

export type Settings = { sound: number; ambience: number; graphics: TierChoice; speed: number; motion: boolean; flashes: boolean; stats: boolean };
type Run = { id: string; seed: string; deck: DeckId; day: string | null; log: Action[]; sent: boolean };
type FinishedRun = Omit<Run, 'sent'> & { v: number };
export type Playback = {
  cards: number[]; scoring: Set<number>; hand: HandId; lv: number; chips: number; mult: number;
  active: Step | null; total: number | null; blocked: string | null; shattered: Set<number>; base: number;
};
export type Dialog =
  | null | 'deck' | 'info' | 'options' | 'help' | 'pile' | 'daily' | 'profile' | 'quit' | 'leave' | 'delete'
  | { name: 'online' | 'submit' };
export type Toast = { id: number; text: string; bad: boolean };

const DEFAULTS: Settings = {
  sound: 0.7, ambience: 0.4, graphics: 'auto', speed: 1, stats: false,
  motion: !matchMedia('(prefers-reduced-motion: reduce)').matches, flashes: !matchMedia('(prefers-reduced-motion: reduce)').matches,
};
function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(`wildstack.${key}`); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
function save(key: string, v: unknown): void {
  try { if (v === null) localStorage.removeItem(`wildstack.${key}`); else localStorage.setItem(`wildstack.${key}`, JSON.stringify(v)); } catch { /* private mode: play on without saving */ }
}

export const S = {
  screen: 'home' as 'home' | 'solo' | 'online',
  me: null as Me | null,
  google: false,
  loaded: false,
  st: null as Game | null,
  run: null as Run | null,
  sel: [] as number[],
  /** Hand order chosen by the player, as card ids. */
  order: [] as number[],
  sort: 'rank' as 'rank' | 'suit' | 'manual',
  play: null as Playback | null,
  dialog: null as Dialog,
  /** Wild or pocket item whose details are open. */
  focus: null as number | null,
  toasts: [] as Toast[],
  settings: { ...DEFAULTS, ...load<Partial<Settings>>('settings', {}) },
  net: 'off' as 'off' | 'connecting' | 'on' | 'lost' | 'replaced',
  room: null as RoomView | null,
  /** Local time at which the online phase ends. */
  deadline: null as number | null,
  waiting: false,
  emotes: new Map<number, { e: number; id: number }>(),
  showResult: false,
  daily: null as Daily | null,
  joinCode: null as string | null,
};

const subs = new Set<() => void>();
export const subscribe = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function bump(): void { for (const f of subs) f(); }
export function set(p: Partial<typeof S>): void { Object.assign(S, p); bump(); }

let toastId = 0;
export function toast(text: string, bad = false): void {
  const id = ++toastId;
  S.toasts = [...S.toasts.filter((t) => t.text !== text).slice(-2), { id, text, bad }];
  if (bad) play('deny');
  bump();
  setTimeout(() => { S.toasts = S.toasts.filter((t) => t.id !== id); bump(); }, 3200);
}

/* ---------- scene ---------- */

export let street: Street | null = null;
export function initStreet(canvas: HTMLCanvasElement): void {
  street = new Street(canvas, thunder);
  applySettings();
}
function applySettings(): void {
  const s = S.settings;
  setVolume(s.sound, s.ambience);
  document.documentElement.classList.toggle('still', !s.motion);
  if (street) {
    street.flashes = s.flashes;
    street.still = !s.motion;
    street.setTier(s.graphics);
    street.wake();
  }
}
export function setSettings(p: Partial<Settings>): void {
  S.settings = { ...S.settings, ...p };
  save('settings', S.settings);
  applySettings();
  bump();
}
const ACCENT: Record<string, [number, number, number]> = {
  home: [1, 0.12, 0.1], play: [0.1, 0.42, 1], back: [1, 0.46, 0.08], boss: [1, 0.05, 0.06], shop: [1, 0.55, 0.12],
};
/** Weather and light follow the game: drizzle at the first table, a storm at the boss. */
export function setMood(): void {
  if (!street) return;
  const st = S.screen === 'home' ? null : S.st;
  const slot = st ? (st.round - 1) % 3 : 0;
  const shop = st && ['shop', 'pack', 'ready', 'cashout'].includes(st.phase);
  const key = !st ? 'home' : shop ? 'shop' : (['play', 'back', 'boss'] as const)[slot]!;
  const m = street.mood;
  m.accent = ACCENT[key]!;
  m.rain = !st ? 0.65 : shop ? 0.25 : [0.35, 0.65, 1][slot]!;
  m.storm = key === 'boss';
  m.dim = st ? 0.72 : 1;
  setRain(m.rain);
  if (street.still) street.wake();
}

/* ---------- solo runs ---------- */

type Saved = { run: Run; st: Game };
export const savedRun = (): Saved | null => {
  const s = load<Saved | null>('run', null);
  return s && s.st?.v === 1 && Array.isArray(s.run?.log) ? s : null;
};
const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

export function startRun(deck: DeckId, daily: Daily | null = null): void {
  const seed = daily ? daily.seed : newId().slice(0, 10);
  const d = daily ? daily.deck : deck;
  const run: Run = { id: newId(), seed, deck: d, day: daily ? daily.date : null, log: [], sent: false };
  const st = newGame({ seed, deck: d });
  save('run', { run, st });
  enter(run, st);
}
export function resumeRun(): void {
  const s = savedRun();
  if (s) enter(s.run, s.st);
}
function enter(run: Run, st: Game): void {
  resetTable();
  set({ screen: 'solo', run, st, dialog: null });
  syncOrder();
  setMood();
  bump();
}
export function quitToMenu(abandon = false): void {
  if (abandon) save('run', null);
  resetTable();
  set({ screen: 'home', st: null, run: null, dialog: null });
  setMood();
}
function resetTable(): void {
  epoch++;
  inbox = [];
  Object.assign(S, { sel: [], order: [], play: null, focus: null, waiting: false, showResult: false });
}

/* ---------- finished runs ---------- */

function finishRun(st: Game): void {
  const run = S.run;
  if (!run || run.sent) return;
  if (st.phase !== 'over' && st.phase !== 'won') return;
  if (st.phase === 'over') run.sent = true;
  const { sent: _sent, ...rest } = run;
  const list = load<FinishedRun[]>('outbox', []).filter((r) => r.id !== run.id);
  save('outbox', [...list.slice(-4), { ...rest, v: st.v }]);
  void flushOutbox();
}
let flushing = false;
/** Send finished runs once there is an account to attach them to. Kept until the server answers. */
export async function flushOutbox(): Promise<void> {
  if (!S.me || flushing) return;
  flushing = true;
  try {
    for (const r of load<FinishedRun[]>('outbox', [])) {
      const res = await fetch('/api/run', { method: 'POST', body: JSON.stringify(r) });
      if (res.status >= 500 || res.status === 429 || res.status === 401) break;
      save('outbox', load<FinishedRun[]>('outbox', []).filter((q) => q.id !== r.id));
      if (!res.ok) toast(((await res.json()) as { error: string }).error, true);
      else if (r.day) { toast('Your daily result is on the board'); void loadDaily(); }
    }
  } catch { /* offline: try again next time */ } finally { flushing = false; }
}

/* ---------- account ---------- */

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({ error: 'The server did not answer' }))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? 'The server did not answer');
  return data;
}
export async function loadMe(): Promise<void> {
  try {
    const r = await api<{ me: Me | null; google: boolean }>('/api/me');
    set({ me: r.me, google: r.google, loaded: true });
    void flushOutbox();
  } catch { set({ loaded: true }); }
}
export async function loadDaily(): Promise<void> {
  try { set({ daily: await api<Daily>('/api/daily') }); } catch (e) { toast((e as Error).message, true); }
}
export function signIn(): void {
  if (S.joinCode) sessionStorage.setItem('wildstack.join', S.joinCode);
  location.href = '/auth/google';
}

/* ---------- table ---------- */

export function syncOrder(): void {
  const st = S.st;
  if (!st) return;
  const keep = S.order.filter((id) => st.hand.includes(id));
  S.order = [...keep, ...st.hand.filter((id) => !keep.includes(id))];
  if (S.sort !== 'manual') sortHand(S.sort);
  S.sel = S.sel.filter((id) => st.hand.includes(id));
}
export function sortHand(by: 'rank' | 'suit'): void {
  S.sort = by;
  const card = new Map(S.st!.deck.map((c) => [c.id, c]));
  const suit = [0, 1, 2, 3];
  S.order = [...S.order].sort((x, y) => {
    const a = card.get(x)!;
    const b = card.get(y)!;
    return by === 'rank' ? b.r - a.r || suit[a.s]! - suit[b.s]! || x - y : a.s - b.s || b.r - a.r || x - y;
  });
}
export function toggleCard(id: number): void {
  if (S.play) return;
  if (S.sel.includes(id)) S.sel = S.sel.filter((x) => x !== id);
  else if (S.sel.length >= 5) return toast('You can select up to 5 cards', true);
  else S.sel = [...S.sel, id];
  play('select');
  bump();
}
/** Selected cards in the order they sit on screen, which is the order they score. */
export const selected = (): number[] => S.order.filter((id) => S.sel.includes(id));

let epoch = 0;
let inbox: { st: Game; out: Out[] }[] = [];
let running = false;

export function doAction(a: Action): void {
  if (!S.st || S.play || S.waiting) return;
  if (S.screen === 'online') {
    if (!sendNet({ t: 'act', a })) return toast('You are offline. Reconnecting', true);
    S.waiting = true;
    return bump();
  }
  let r;
  try { r = act(S.st, a); } catch (e) {
    if (e instanceof RuleError) return toast(e.message, true);
    throw e;
  }
  S.run!.log.push(a);
  save('run', r.st.phase === 'over' ? null : { run: S.run, st: r.st });
  finishRun(r.st);
  show(r.st, r.out, a);
}

function show(st: Game, out: Out[], a?: Action): void {
  if (a) actionSound(a);
  inbox.push({ st, out });
  if (!running) void pump();
}
function actionSound(a: Action): void {
  if (a.a === 'buy' || a.a === 'pick') play('buy');
  else if (a.a === 'sell' || a.a === 'collect' || a.a === 'skip') play('cash');
  else if (a.a === 'discard' || a.a === 'start') play('deal');
  else if (a.a !== 'play') play('tick');
}
async function pump(): Promise<void> {
  running = true;
  const mine = epoch;
  try {
    while (inbox.length) {
      const { st, out } = inbox.shift()!;
      for (const o of out) {
        if (o.o === 'hand') {
          await playback(o, mine);
          if (epoch !== mine) return;
        } else if (o.o === 'note') toast(o.text);
        else { toast(`${HAND[o.hand].name} is now level ${o.lv}`); play('level'); }
      }
      const was = S.st;
      S.st = st;
      S.play = null;
      if (was?.phase !== st.phase || was.round !== st.round) S.focus = null;
      syncOrder();
      setMood();
      if (was && was.phase !== st.phase) {
        if (st.phase === 'cashout' || st.phase === 'won' || (st.mode !== 'solo' && st.phase === 'shop' && was.phase === 'wait')) play('win');
        if (st.phase === 'over') play('lose');
      }
      bump();
    }
  } finally {
    running = false;
    if (inbox.length) void pump();
  }
}

let hurry = false;
let wake: (() => void) | null = null;
/** Finish the current scoring animation quickly. */
export function skipPlayback(): void { hurry = true; wake?.(); }
const wait = (ms: number): Promise<void> => new Promise((r) => {
  const t = setTimeout(() => { wake = null; r(); }, hurry ? 0 : ms / S.settings.speed);
  wake = () => { clearTimeout(t); wake = null; r(); };
});

async function playback(o: Extract<Out, { o: 'hand' }>, mine: number): Promise<void> {
  hurry = false;
  const pb: Playback = {
    cards: o.cards, scoring: new Set(o.scoring), hand: o.hand, lv: o.lv, chips: o.c0, mult: o.m0, active: null, total: null,
    blocked: o.blocked, shattered: new Set(), base: S.st?.score ?? 0,
  };
  S.play = pb;
  S.sel = [];
  S.focus = null;
  play('deal');
  bump();
  await wait(o.blocked ? 1100 : 520);
  let dt = 300;
  let pitch = 0;
  for (const step of o.steps) {
    if (epoch !== mine) return;
    pb.active = step;
    pb.chips = step.c;
    pb.mult = step.m;
    if (step.k === 'shatter') pb.shattered.add(step.id);
    if (!hurry) {
      if (step.k === 'chips' || step.k === 'mult' || step.k === 'times') play(step.k, pitch++);
      else if (step.k === 'cash') play('cash');
      else if (step.k === 'shatter') play('shatter');
      else play('tick');
      if (street && step.k !== 'chips') street.mood.heat = Math.min(1, street.mood.heat + (step.k === 'times' ? 0.4 : 0.12));
    }
    bump();
    await wait(dt);
    dt = Math.max(75, dt * 0.95);
  }
  if (epoch !== mine) return;
  pb.active = null;
  pb.total = o.total;
  if (o.total) play('total');
  if (street && S.st && S.st.target > 0 && o.total > S.st.target * 0.5) street.mood.heat = 1;
  bump();
  hurry = false;
  await wait(o.total ? 900 : 500);
}

/* ---------- online ---------- */

let ws: WebSocket | null = null;
let tries = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let emoteId = 0;

export function goOnline(): void {
  if (!S.me) return set({ dialog: { name: 'online' } });
  resetTable();
  set({ screen: 'online', st: null, run: null, dialog: null });
  connect();
}
// A free host puts the server to sleep when no requests arrive, even with players waiting in a room.
setInterval(() => { if (S.room) fetch('/healthz').catch(() => undefined); }, 5 * 60_000);

/** Remembers, for this tab only, that a room is open so a page refresh goes back to it. */
const seat = (on: boolean): void => { if (on) sessionStorage.setItem('wildstack.seat', '1'); else sessionStorage.removeItem('wildstack.seat'); };
export const hadSeat = (): boolean => sessionStorage.getItem('wildstack.seat') === '1';

export function goOffline(): void {
  clearTimeout(retry);
  if (S.room) sendNet({ t: 'leave' });
  seat(false);
  const old = ws;
  ws = null;
  old?.close();
  set({ net: 'off', room: null, deadline: null });
  quitToMenu();
}
export function sendNet(m: ToServer): boolean {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(m));
  return true;
}
export function connect(): void {
  clearTimeout(retry);
  ws?.close();
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws = sock;
  set({ net: S.net === 'lost' ? 'lost' : 'connecting' });
  sock.onopen = () => {
    if (ws !== sock) return;
    tries = 0;
    S.waiting = false;
    set({ net: 'on' });
  };
  sock.onmessage = (e) => { if (ws === sock) receive(JSON.parse(String(e.data)) as ToClient); };
  sock.onclose = (e) => {
    if (ws !== sock) return;
    ws = null;
    S.waiting = false;
    if (e.code === 4000) return set({ net: 'replaced' });
    set({ net: 'lost' });
    retry = setTimeout(connect, Math.min(8000, 500 * 2 ** tries++) + Math.random() * 300);
  };
}

function receive(m: ToClient): void {
  switch (m.t) {
    case 'hello':
      if (!m.inRoom) {
        if (S.room) { toast('That game is no longer running', true); resetTable(); S.st = null; }
        S.room = null;
        seat(false);
        if (S.joinCode) { sendNet({ t: 'join', code: S.joinCode }); S.joinCode = null; }
        bump();
      }
      return;
    case 'room': {
      const was = S.room;
      S.room = m.room;
      seat(!!m.room);
      S.deadline = m.room?.left == null ? null : Date.now() + m.room.left;
      if (!m.room || m.room.phase === 'lobby') {
        if (S.st) { resetTable(); S.st = null; setMood(); }
        if (m.room && was && m.room.players.length > was.players.length) play('join');
      }
      if (m.room?.last && m.room.last.round !== was?.last?.round && was) S.showResult = true;
      if (m.room?.phase === 'play' && was?.phase !== 'play') S.showResult = false;
      return bump();
    }
    case 'game':
      if (m.mine) S.waiting = false;
      return show(m.st, m.out);
    case 'error':
      S.waiting = false;
      return toast(m.text, true);
    case 'emote': {
      const id = ++emoteId;
      S.emotes.set(m.pid, { e: m.e, id });
      play('tick');
      bump();
      setTimeout(() => { if (S.emotes.get(m.pid)?.id === id) { S.emotes.delete(m.pid); bump(); } }, 3000);
    }
  }
}

export const bossOf = (st: Game) => bossDef(st.boss);
