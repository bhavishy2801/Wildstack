/** Plays random games with the web game's rules and records a checksum after every action, for the app to reproduce. */
import { act, newGame, targetFor, RuleError, type Action, type Game, type Mode, type Out } from '../../shared/engine.ts';
import { BOSS_IDS, CHARM_IDS, DECK_IDS, ENH_IDS, UPGRADE_IDS, charmDef } from '../../shared/content.ts';
import { HANDS } from '../../shared/hands.ts';
import { WILD_IDS, wildDef } from '../../shared/wilds.ts';
import { hash32 } from '../../shared/rng.ts';

/** JSON with sorted keys and no undefined values. */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canon(x)}`).join(',')}}`;
  return JSON.stringify(v);
}

/** Changes made to a new game before play, to reach states a short run would never see. */
type Patch = { round: number; boss: string; money: number; wilds: { k: string; ed?: string }[]; pocket: string[]; upgrades: string[]; enh: [number, string][]; levels: [string, number][] };
type Run = { seed: string; deck: string; mode: Mode; patch: Patch | null; log: [Action, number | string][]; end: string };

export function parityLog(count: number): Run[] {
  let x = 7;
  const rnd = (): number => hash32(`parity|${x++}`) / 2 ** 32;
  const n = (max: number): number => Math.floor(rnd() * max);
  const one = <T>(l: readonly T[]): T => l[n(l.length)]!;
  const some = <T>(l: readonly T[], k: number): T[] => { const c = [...l]; const out: T[] = []; while (out.length < k && c.length) out.push(...c.splice(n(c.length), 1)); return out; };
  const runs: Run[] = [];
  for (let g = 0; g < count; g++) {
    const mode: Mode = g % 5 === 4 ? one(['versus', 'coop'] as const) : 'solo';
    const seed = `P${g}é`;
    const deck = DECK_IDS[g % DECK_IDS.length]!;
    let st: Game = newGame({ seed, deck, mode });
    let patch: Patch | null = null;
    if (g % 6) {
      patch = {
        round: 1 + n(g % 7 === 0 ? 60 : 24), boss: one(BOSS_IDS), money: n(60) - 5,
        wilds: Array.from({ length: n(6) }, (_, i) => ({ k: i === 0 ? WILD_IDS[g % WILD_IDS.length]! : one(WILD_IDS), ...(rnd() < 0.4 ? { ed: one(['neon', 'aurora', 'spectrum']) } : {}) })),
        pocket: some(CHARM_IDS, n(3)), upgrades: some(UPGRADE_IDS, n(5)),
        enh: st.deck.filter(() => rnd() < 0.35).map((c) => [c.id, one(ENH_IDS)]),
        levels: some(HANDS.map((h) => h.id), 4).map((h) => [h, 1 + n(9)]),
      };
      applyPatch(st, patch);
    }
    const log: Run['log'] = [];
    for (let k = 0; k < 60 && st.phase !== 'over'; k++) {
      const a = choose(st, n, rnd, some);
      let mark: number | string;
      try {
        const r: { st: Game; out: Out[] } = act(st, a);
        st = r.st;
        mark = hash32(canon({ st, out: r.out }));
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        mark = e.message;
      }
      log.push([a, mark]);
      // Online the server moves everyone on; here a new game stands in for the next round.
      if (mode !== 'solo' && (st.phase === 'wait' || st.phase === 'ready')) break;
    }
    runs.push({ seed, deck, mode, patch, log, end: canon(st) });
  }
  return runs;
}

function applyPatch(st: Game, p: Patch): void {
  Object.assign(st, { round: p.round, boss: p.boss, money: p.money, target: targetFor(p.round, p.boss as Game['boss']), upgrades: [...p.upgrades] });
  p.wilds.forEach((w, i) => st.wilds.push({ id: 5000 + i, k: w.k, n: wildDef(w.k as Game['wilds'][0]['k']).n0 ?? 0, ...(w.ed ? { ed: w.ed } : {}) } as Game['wilds'][0]));
  p.pocket.forEach((k, i) => st.pocket.push({ id: 6000 + i, kind: 'charm', k } as Game['pocket'][0]));
  for (const [id, e] of p.enh) st.deck.find((c) => c.id === id)!.e = e as Game['deck'][0]['e'] & string;
  for (const [h, lv] of p.levels) st.levels[h as keyof Game['levels']].lv = lv;
  if (st.mode !== 'solo') st.phase = 'cashout'; // the shop, the way the server opens it
}

function choose(st: Game, n: (m: number) => number, rnd: () => number, some: <T>(l: readonly T[], k: number) => T[]): Action {
  const own = [...st.wilds, ...st.pocket].map((w) => w.id);
  if (rnd() < 0.05) return { a: 'use', i: st.pocket[0]?.id ?? 1, c: some(st.hand, n(4)) };
  if (own.length && rnd() < 0.05) return { a: 'sell', i: own[n(own.length)]! };
  if (st.wilds.length && rnd() < 0.05) return { a: 'move', i: st.wilds[n(st.wilds.length)]!.id, to: n(6) };
  if (rnd() < 0.02) return { a: 'reroll' };
  const sel = (k: string): number => { const [lo, hi] = charmDef(k as Parameters<typeof charmDef>[0]).sel; return lo + n(hi - lo + 1); };
  const pocket = st.pocket[0];
  if (pocket && st.phase !== 'cashout' && rnd() < 0.3) return { a: 'use', i: pocket.id, c: pocket.kind === 'charm' ? some(st.hand, sel(pocket.k)) : [] };
  switch (st.phase) {
    case 'select': return rnd() < 0.25 ? { a: 'skip' } : { a: 'start' };
    case 'play': {
      // Lean towards real hands: often take cards of one rank or suit.
      const by = n(3);
      const c0 = st.deck.find((c) => c.id === st.hand[0]);
      const like = st.hand.filter((id) => { const c = st.deck.find((q) => q.id === id)!; return by === 0 ? c.r === c0?.r : by === 1 ? c.s === c0?.s : true; });
      return { a: rnd() < 0.25 ? 'discard' : 'play', c: some(like, 1 + n(5)) };
    }
    case 'cashout': return { a: 'collect' };
    case 'won': return { a: 'endless' };
    case 'pack': {
      const i = st.pack!.items[n(st.pack!.items.length)]!;
      return rnd() < 0.1 ? { a: 'skippack' } : { a: 'pick', i: i.id, c: i.kind === 'charm' ? some(st.hand, sel(i.k)) : [] };
    }
    case 'shop': {
      const items = st.shop!.items;
      return items.length && rnd() < 0.7 ? { a: 'buy', i: items[n(items.length)]!.id } : { a: rnd() < 0.3 ? 'reroll' : 'next' };
    }
    default: return { a: 'stand' };
  }
}
