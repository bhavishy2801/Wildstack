import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, type Card, type HandRules, type Suit } from '../shared/hands.ts';
import {
  RuleError, act, beginRound, newGame, parseAction, publicView, replay, settleRound, targetFor,
  type Action, type Game, type Out, type Wild,
} from '../shared/engine.ts';
import { BOSS_IDS, CHARM_IDS, DECK_IDS, ENH_IDS, HAND_IDS, UPGRADE_IDS, charmDef } from '../shared/content.ts';
import { WILD_IDS, wildDef, type WildId } from '../shared/wilds.ts';
import { rand } from '../shared/rng.ts';
import { botAction, legal } from './bot.ts';

const SUIT: Record<string, Suit> = { s: 0, h: 1, c: 2, d: 3 };
const RANK: Record<string, number> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
let next = 5000;
const cards = (t: string): Card[] => t.split(' ').map((x) => ({ id: next++, r: RANK[x[0]!] ?? Number(x[0]), s: SUIT[x[1]!]! }));
const type = (t: string, r: HandRules = {}) => evaluate(cards(t), r).type;

/** A game mid-round with exactly these cards in hand. */
function table(hand: string, wilds: WildId[] = [], more: Partial<Game> = {}): Game {
  const st = newGame({ seed: 'T', deck: 'midnight' });
  beginRound(st);
  const h = cards(hand);
  st.deck = [...h, ...cards('2s 3h 4c 5d 6s 7h 8c 9d')];
  st.hand = h.map((c) => c.id);
  st.draw = st.deck.slice(h.length).map((c) => c.id);
  st.target = 1e9;
  st.wilds = wilds.map((k, i): Wild => ({ id: 900 + i, k, n: wildDef(k).n0 ?? 0 }));
  return Object.assign(st, more);
}
const handOut = (out: Out[]) => { const o = out.find((q) => q.o === 'hand'); assert(o?.o === 'hand'); return o; };
const playN = (st: Game, n: number) => { const r = act(st, { a: 'play', c: st.hand.slice(0, n) }); return { st: r.st, h: handOut(r.out) }; };

test('every hand type is recognised', () => {
  assert.equal(type('2s 5h 9c'), 'high');
  assert.equal(type('2s 2h 9c'), 'pair');
  assert.equal(type('2s 2h 9c 9d 4s'), 'twopair');
  assert.equal(type('2s 2h 2c 9d 4s'), 'trips');
  assert.equal(type('2s 3h 4c 5d 6s'), 'straight');
  assert.equal(type('As 2h 3c 4d 5s'), 'straight');
  assert.equal(type('Ts Jh Qc Kd As'), 'straight');
  assert.equal(type('Qs Kh Ac 2d 3s'), 'high', 'straights do not wrap');
  assert.equal(type('2s 9s 4s Ks 7s'), 'flush');
  assert.equal(type('2s 2h 2c 9d 9s'), 'full');
  assert.equal(type('2s 2h 2c 2d 9s'), 'quads');
  assert.equal(type('2s 3s 4s 5s 6s'), 'sflush');
  assert.equal(type('2s 2h 2c 2d 2s'), 'five');
  assert.equal(type('2s 2s 2s 9s 9s'), 'fhouse');
  assert.equal(type('2s 2s 2s 2s 2s'), 'ffive');
});

test('rule-bending wilds change hand detection', () => {
  assert.equal(type('2s 9s 4s Ks'), 'high');
  assert.equal(type('2s 9s 4s Ks', { four: true }), 'flush');
  assert.equal(type('2s 3h 4c 5d', { four: true }), 'straight');
  assert.equal(type('2s 4h 6c 7d 9s'), 'high');
  assert.equal(type('2s 4h 6c 7d 9s', { gap: true }), 'straight');
  assert.equal(type('2s 5h 6c 7d 9s', { gap: true }), 'high', 'only one rank may be skipped');
  assert.equal(type('2h 9d 4h Kd 7h', { smear: true }), 'flush');
  assert.equal(type('2h 9s 4h Kd 7h', { smear: true }), 'high');
  assert.equal(evaluate(cards('2s 2h 9c'), { splash: true }).scoring.length, 3);
  const prism = cards('2s 9s 4s Ks 7h');
  prism[4]!.e = 'prism';
  assert.equal(evaluate(prism).type, 'flush');
});

test('base scoring is chips times mult', () => {
  const { h, st } = playN(table('Ks Kh 3c 4d 9s 2h 5c 7d'), 2);
  assert.equal(h.hand, 'pair');
  assert.equal(h.total, (12 + 20) * 2);
  assert.equal(st.score, 64);
  assert.equal(st.hands, 3);
  assert.equal(st.hand.length, 8, 'hand refills');
});

test('finishes score as described', () => {
  const st = table('Ks Kh 3c 4d 9s 2h 5c 7d');
  const set = (i: number, e: Card['e']) => { const c = st.deck[i]!; if (e) c.e = e; else delete c.e; };
  set(0, 'chrome');
  assert.equal(playN(st, 2).h.total, (32 + 40) * 2);
  set(0, 'live');
  assert.equal(playN(st, 2).h.total, 32 * 7);
  set(0, 'glass');
  assert.equal(playN(st, 2).h.total, 32 * 4);
  set(0, 'echo');
  assert.equal(playN(st, 2).h.total, 42 * 2);
  set(0, undefined);
  set(2, 'ballast');
  assert.equal(playN(st, 2).h.total, 32 * 3);
});

test('wild order matters and Copycat copies to its right', () => {
  const hand = 'Ks Kh 3c 4d 9s 2h 5c 7d';
  assert.equal(playN(table(hand, ['streetlamp', 'twinmoons']), 2).h.total, 32 * 12);
  assert.equal(playN(table(hand, ['twinmoons', 'streetlamp']), 2).h.total, 32 * 8);
  assert.equal(playN(table(hand, ['copycat', 'streetlamp']), 2).h.total, 32 * 10);
  assert.equal(playN(table(hand, ['copycat', 'copycat', 'streetlamp']), 2).h.total, 32 * 14);
  assert.equal(playN(table(hand, ['streetlamp', 'copycat']), 2).h.total, 32 * 6, 'nothing to copy');
  assert.equal(playN(table(hand, ['copycat', 'turnstile']), 2).st.wilds[1]!.n, 1, 'copy does not grow the original');
});

test('retriggers', () => {
  const hand = 'Ks Kh 3c 4d 9s 2h 5c 7d';
  assert.equal(playN(table(hand, ['echochamber']), 2).h.total, (12 + 40) * 2);
  assert.equal(playN(table(hand, ['stagedoor']), 2).h.total, (12 + 40) * 2);
  assert.equal(playN(table(hand, ['soloact']), 2).h.total, 32 * 4);
});

test('copied round-end growth does not touch the original', () => {
  const st = table('Ks Kh 3c', ['copycat', 'rainmaker']);
  settleRound(st);
  assert.equal(st.wilds[1]!.n, 2);
});

test('boss rules', () => {
  const boss = (b: Game['boss'], hand = 'Ks Kh 3c 4d 9s 2h 5c 7d', w: WildId[] = []) => {
    const st = table(hand, w, { round: 3, boss: b });
    if (b === 'deadletter') st.off = st.wilds[0]!.id;
    return st;
  };
  assert.equal(playN(boss('blackout'), 2).h.total, 12 * 2, 'jammed cards add nothing');
  assert.equal(playN(boss('jamspade'), 2).h.total, 22 * 2);
  assert.equal(playN(boss('dampener'), 2).h.total, 26 * 1);
  assert.equal(playN(boss('crowd'), 2).h.total, 0);
  assert.equal(playN(boss('tollgate'), 2).st.money, 2);
  assert.equal(playN(boss('deadletter', undefined, ['streetlamp']), 2).h.total, 64);
  const once = playN(boss('encore', 'Ks Kh 3c 3d 9s 2h 5c 7d'), 2);
  assert.equal(once.h.total, 64);
  assert.equal(playN(once.st, 2).h.total, 0, 'second pair is blocked');
  const dry = newGame({ seed: 'x', deck: 'midnight' });
  Object.assign(dry, { round: 3, boss: 'drought' });
  beginRound(dry);
  assert.equal(dry.discards, 0);
  Object.assign(dry, { boss: 'narrows' });
  beginRound(dry);
  assert.equal(dry.hand.length, 7);
});

test('every charm does what it says', () => {
  for (const k of CHARM_IDS) {
    const d = charmDef(k);
    const st = table('Ks Ah 3c 4d 9s 2h 5c 7d', ['streetlamp']);
    st.pocket = [{ id: 77, kind: 'charm', k }];
    const ids = st.hand.slice(0, d.sel[1]);
    const r = act(st, { a: 'use', i: 77, c: ids }).st;
    const [a, b] = [r.deck.find((c) => c.id === ids[0]), r.deck.find((c) => c.id === ids[1])];
    if (d.enh) assert.equal(a!.e, d.enh);
    if (d.suit !== undefined) assert.equal(a!.s, d.suit);
    if (k === 'ladder') assert.deepEqual([a!.r, b!.r], [14, 2]);
    if (k === 'matchbook') { assert.equal(a, undefined); assert.equal(r.deck.length, 14); assert.equal(r.hand.length, 8); }
    if (k === 'carbon') assert.deepEqual([a!.r, a!.s], [14, 1]);
    if (k === 'payday') assert.equal(r.money, 8);
    if (k === 'stranger') assert.equal(r.wilds.length, 2);
    if (k === 'antenna') assert.equal(r.pocket.length, 2);
    if (k === 'tubebender') assert(r.wilds[0]!.ed);
    if (k !== 'antenna') assert.equal(r.pocket.length, 0);
    if (d.sel[1]) assert(!legal(st, { a: 'use', i: 77, c: [] }), `${k} needs a selection`);
  }
});

test('insurance saves a run once, and losing ends it', () => {
  const st = table('Ks Kh 3c 4d 9s 2h 5c 7d', ['insurance'], { hands: 1, target: 100 });
  const saved = playN(st, 2).st;
  assert.equal(saved.phase, 'cashout');
  assert.equal(saved.wilds.length, 0);
  assert.equal(playN({ ...st, wilds: [] }, 2).st.phase, 'over');
});

test('illegal actions are refused and never change the game', () => {
  const st = table('Ks Kh 3c 4d 9s 2h 5c 7d');
  const before = JSON.stringify(st);
  const bad: Action[] = [
    { a: 'play', c: [] }, { a: 'play', c: [st.hand[0]!, st.hand[0]!] }, { a: 'play', c: [st.draw[0]!] }, { a: 'play', c: st.hand.slice(0, 6) },
    { a: 'buy', i: 1 }, { a: 'next' }, { a: 'collect' }, { a: 'endless' }, { a: 'stand' }, { a: 'skippack' }, { a: 'start' }, { a: 'skip' },
    { a: 'sell', i: 12345 }, { a: 'use', i: 1, c: [] }, { a: 'move', i: 1, to: 0 }, { a: 'reroll' }, { a: 'pick', i: 1, c: [] },
  ];
  for (const a of bad) assert.throws(() => act(st, a), RuleError, JSON.stringify(a));
  assert.equal(JSON.stringify(st), before);
});

test('parseAction rejects malformed input', () => {
  for (const x of [null, 1, 'play', {}, { a: 'play' }, { a: 'play', c: 'x' }, { a: 'play', c: [1.5] }, { a: 'play', c: [1, 2, 3, 4, 5, 6] },
    { a: 'play', c: [NaN] }, { a: 'buy' }, { a: 'buy', i: -1 }, { a: 'move', i: 1 }, { a: '__proto__' }, { a: 'use', i: 1 }]) assert.equal(parseAction(x), null);
  assert.deepEqual(parseAction({ a: 'play', c: [1], evil: 1 }), { a: 'play', c: [1] });
});

test('online view hides the seed and the draw order', () => {
  const st = newGame({ seed: 'secret', deck: 'midnight', mode: 'versus' });
  beginRound(st);
  const v = publicView(st);
  assert(!JSON.stringify(v).includes('secret'));
  assert.deepEqual(v.draw, [...st.draw].sort((a, b) => a - b));
  assert.notDeepEqual(v.draw, st.draw);
});

test('random numbers look uniform', () => {
  let sum = 0;
  const bins = new Array(10).fill(0);
  for (let i = 0; i < 20000; i++) { const v = rand('s', 'x', i); sum += v; bins[Math.floor(v * 10)]++; }
  assert(Math.abs(sum / 20000 - 0.5) < 0.01);
  assert(bins.every((b) => Math.abs(b - 2000) < 200), String(bins));
});

test('targets rise', () => {
  for (let r = 4; r < 120; r++) {
    assert(Number.isFinite(targetFor(r, 'blackout')));
    if (r % 3 !== 1 || targetFor(r, 'blackout') < 1e299) assert(targetFor(r + 3, 'blackout') >= targetFor(r, 'blackout'));
  }
});

test('every wild has a working description and scores without error', () => {
  for (const k of WILD_IDS) {
    const st = table('Ks Kh Kc 4d 4s 2h Qc 7d', ['streetlamp', k, 'nightshift']);
    assert(wildDef(k).desc(null, null).length > 4);
    assert(wildDef(k).desc(st.wilds[1]!, st).length > 4);
    const r = playN(st, 5);
    assert(Number.isFinite(r.h.total) && r.h.total > 0, k);
    assert(!JSON.stringify(r.st).includes('null,"b'), k);
  }
});

test('bot runs replay exactly, on every deck', () => {
  for (const deck of DECK_IDS) {
    let st = newGame({ seed: `rep-${deck}`, deck });
    const log: Action[] = [];
    while (st.phase !== 'over' && st.phase !== 'won' && log.length < 600) { const a = botAction(st); log.push(a); st = act(st, a).st; }
    assert.deepEqual(replay({ seed: `rep-${deck}`, deck }, JSON.parse(JSON.stringify(log))), st);
    assert.deepEqual(JSON.parse(JSON.stringify(st)), st, 'state survives JSON');
  }
});

/** Random play: whatever a player does, the game stays consistent and never gets stuck. */
test('fuzz: random actions keep the game valid', () => {
  const kinds = ['play', 'play', 'discard', 'use', 'buy', 'buy', 'sell', 'move', 'pick', 'reroll', 'skippack', 'next', 'collect', 'start', 'skip', 'endless', 'stand'] as const;
  let actions = 0;
  for (let g = 0; g < 60; g++) {
    let k = 0;
    const r = (n: number) => Math.floor(rand(`fuzz${g}`, 'a', k++) * n);
    const mode = g % 3 === 0 ? 'versus' : 'solo';
    let st = newGame({ seed: `f${g}`, deck: DECK_IDS[g % DECK_IDS.length]!, mode });
    st.money = 60;
    if (mode === 'versus') beginRound(st);
    let refused = 0;
    for (let i = 0; i < 700 && st.phase !== 'over'; i++) {
      if (st.phase === 'play') st.target = Math.min(st.target, 60); // let random play progress
      if (st.phase === 'wait') { settleRound(st); continue; }
      const a = kinds[r(kinds.length)]!;
      const ids = [...st.hand].sort(() => r(3) - 1).slice(0, 1 + r(5));
      const things = [...st.wilds, ...st.pocket, ...(st.shop?.items ?? []), ...(st.pack?.items ?? [])];
      const i0 = things.length ? things[r(things.length)]!.id : 0;
      const action = parseAction({ a, c: ids, i: i0, to: r(6) })!;
      try { st = act(st, action).st; refused = 0; actions++; } catch (e) { assert(e instanceof RuleError, String((e as Error).stack)); refused++; }
      if (st.phase === 'ready') { st.round++; st.phase = 'select'; beginRound(st); }
      assert(refused < 300, `stuck in ${st.phase}`);
      const ids2 = new Set(st.deck.map((c) => c.id));
      assert.equal(ids2.size, st.deck.length, 'duplicate card ids');
      assert(st.hand.every((id) => ids2.has(id)) && st.draw.every((id) => ids2.has(id)));
      assert.equal(new Set([...st.hand, ...st.draw]).size, st.hand.length + st.draw.length);
      assert(Number.isFinite(st.money) && st.money >= -15 && st.wilds.length <= 6 && st.pocket.length <= 3);
      assert(st.deck.every((c) => c.r >= 2 && c.r <= 14 && c.s >= 0 && c.s <= 3));
    }
  }
  assert(actions > 3000, `only ${actions} legal actions`);
});

test('content tables are complete', () => {
  assert(WILD_IDS.length >= 50 && BOSS_IDS.length >= 12 && ENH_IDS.length === 7 && HAND_IDS.length === 12 && UPGRADE_IDS.length === 10);
});
