import { act, canPay, cardOf, handBase, pocketSlots, rulesOf, sellValue, wildSlots, type Action, type Game } from '../shared/engine.ts';
import { cardChips, evaluate, type Card } from '../shared/hands.ts';
import { charmDef } from '../shared/content.ts';

export function* subsets(ids: number[], max = 5, min = 1): Generator<number[]> {
  for (let mask = 1; mask < 1 << ids.length; mask++) {
    const out = ids.filter((_, i) => mask & (1 << i));
    if (out.length <= max && out.length >= min) yield out;
  }
}

/** Rough value of a play without wild effects. */
function rough(st: Game, ids: number[]): number {
  const cards = ids.map((id) => cardOf(st, id));
  const r = evaluate(cards, rulesOf(st));
  const b = handBase(st, r.type);
  const s = new Set(r.scoring);
  return (b.chips + cards.filter((c) => s.has(c.id)).reduce((n, c) => n + cardChips(c.r), 0)) * b.mult;
}

/** A competent but simple player: no lookahead, buys obvious upgrades. */
export function botAction(st: Game): Action {
  switch (st.phase) {
    case 'select': return { a: 'start' };
    case 'cashout': return { a: 'collect' };
    case 'won': return { a: 'endless' };
    case 'play': {
      const ranked = [...subsets(st.hand)].map((c) => ({ c, v: rough(st, c) })).sort((x, y) => y.v - x.v).slice(0, 10);
      let best = { c: ranked[0]!.c, v: -1 };
      for (const r of ranked) {
        const o = act(st, { a: 'play', c: r.c }).out.find((q) => q.o === 'hand');
        const v = o?.o === 'hand' ? o.total : 0;
        if (v > best.v) best = { c: r.c, v };
      }
      if (st.discards > 0 && best.v * st.hands < (st.target - st.score) * 1.6) {
        const hand = st.hand.map((id) => cardOf(st, id));
        const keep = bestDraw(hand);
        const toss = hand.filter((c) => !keep.has(c.id)).sort((a, b) => a.r - b.r).slice(0, 5).map((c) => c.id);
        if (toss.length >= 2) return { a: 'discard', c: toss };
      }
      return { a: 'play', c: best.c };
    }
    case 'pack': {
      const p = st.pack!;
      for (const i of p.items) {
        const tryIt: Action = { a: 'pick', i: i.id, c: i.kind === 'charm' ? targets(st, i.k) : [] };
        if (legal(st, tryIt)) return tryIt;
      }
      return { a: 'skippack' };
    }
    case 'shop': {
      for (const q of st.pocket) {
        const use: Action = { a: 'use', i: q.id, c: [] };
        if (legal(st, use)) return use;
      }
      const items = st.shop!.items;
      const w = items.filter((i) => i.kind === 'wild' && canPay(st, i.cost));
      if (w.length) {
        if (st.wilds.length < wildSlots(st)) return { a: 'buy', i: w[0]!.id };
        const worst = [...st.wilds].sort((a, b) => sellValue(a) - sellValue(b))[0]!;
        const top = [...w].sort((a, b) => b.cost - a.cost)[0]!;
        if (Math.floor(top.cost / 2) > sellValue(worst) + 1) return { a: 'sell', i: worst.id };
      }
      const other = items.find((i) => (i.kind === 'upgrade' || i.kind === 'pack' || (i.kind === 'signal' && st.pocket.length < pocketSlots(st))) && canPay(st, i.cost + 3));
      if (other) return { a: 'buy', i: other.id };
      if (st.money >= 30) return { a: 'reroll' };
      return { a: 'next' };
    }
    default: throw new Error(`bot has no move in ${st.phase}`);
  }
}

function targets(st: Game, k: Parameters<typeof charmDef>[0]): number[] {
  const [, hi] = charmDef(k).sel;
  return [...st.hand].sort((a, b) => cardOf(st, b).r - cardOf(st, a).r).slice(0, hi);
}
export function legal(st: Game, a: Action): boolean {
  try { act(st, a); return true; } catch { return false; }
}
function bestDraw(hand: Card[]): Set<number> {
  for (const s of [0, 1, 2, 3]) {
    const f = hand.filter((c) => c.s === s);
    if (f.length >= 4) return new Set(f.map((c) => c.id));
  }
  const n = new Map<number, number>();
  for (const c of hand) n.set(c.r, (n.get(c.r) ?? 0) + 1);
  const groups = hand.filter((c) => n.get(c.r)! >= 2);
  if (groups.length) return new Set(groups.map((c) => c.id));
  return new Set([...hand].sort((a, b) => b.r - a.r).slice(0, 3).map((c) => c.id));
}
