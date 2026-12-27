export type Suit = 0 | 1 | 2 | 3; // spades, hearts, clubs, diamonds
export type Enh = 'chrome' | 'live' | 'prism' | 'glass' | 'gilt' | 'ballast' | 'echo';
export type Card = { id: number; r: number; s: Suit; e?: Enh };

export const SUITS = ['Spades', 'Hearts', 'Clubs', 'Diamonds'] as const;
export const RANK_LABEL: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};
export const RANK_NAME: Record<number, string> = { ...RANK_LABEL, 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };

export type HandId =
  | 'high' | 'pair' | 'twopair' | 'trips' | 'straight' | 'flush' | 'full'
  | 'quads' | 'sflush' | 'five' | 'fhouse' | 'ffive';

export type HandDef = { id: HandId; name: string; chips: number; mult: number; upChips: number; upMult: number; secret?: boolean };

/** Ordered weakest to strongest. */
export const HANDS: readonly HandDef[] = [
  { id: 'high', name: 'High Card', chips: 8, mult: 1, upChips: 10, upMult: 1 },
  { id: 'pair', name: 'Pair', chips: 12, mult: 2, upChips: 15, upMult: 1 },
  { id: 'twopair', name: 'Two Pair', chips: 24, mult: 2, upChips: 20, upMult: 1 },
  { id: 'trips', name: 'Three of a Kind', chips: 32, mult: 3, upChips: 20, upMult: 2 },
  { id: 'straight', name: 'Straight', chips: 32, mult: 4, upChips: 30, upMult: 3 },
  { id: 'flush', name: 'Flush', chips: 36, mult: 4, upChips: 18, upMult: 2 },
  { id: 'full', name: 'Full House', chips: 44, mult: 4, upChips: 25, upMult: 2 },
  { id: 'quads', name: 'Four of a Kind', chips: 64, mult: 7, upChips: 30, upMult: 3 },
  { id: 'sflush', name: 'Straight Flush', chips: 100, mult: 8, upChips: 40, upMult: 4 },
  { id: 'five', name: 'Five of a Kind', chips: 120, mult: 12, upChips: 35, upMult: 3, secret: true },
  { id: 'fhouse', name: 'Flush House', chips: 140, mult: 14, upChips: 40, upMult: 4, secret: true },
  { id: 'ffive', name: 'Flush Five', chips: 160, mult: 16, upChips: 50, upMult: 3, secret: true },
];
export const HAND: Record<HandId, HandDef> = Object.fromEntries(HANDS.map((h) => [h.id, h])) as Record<HandId, HandDef>;

export type HandRules = { four?: boolean; gap?: boolean; smear?: boolean; splash?: boolean };
export type HandResult = {
  type: HandId;
  /** Ids of the cards that score, in the order they were played. */
  scoring: number[];
  /** Every simpler pattern present in the cards, used by "if the hand contains a..." effects. */
  has: { pair: boolean; twopair: boolean; trips: boolean; quads: boolean; full: boolean; straight: boolean; flush: boolean };
};

export function cardIsSuit(c: Card, s: Suit, smear = false): boolean {
  if (c.e === 'prism') return true;
  return smear ? (c.s & 1) === (s & 1) : c.s === s; // odd suits are red, even suits are black
}

export const cardChips = (r: number): number => (r === 14 ? 11 : r > 10 ? 10 : r);

function findStraight(cards: Card[], need: number, gap: boolean): Card[] | null {
  const vals = new Set<number>();
  for (const c of cards) {
    vals.add(c.r);
    if (c.r === 14) vals.add(1);
  }
  const sorted = [...vals].sort((a, b) => b - a);
  const step = gap ? 2 : 1;
  let run: number[] = [];
  let best: number[] = [];
  for (const v of sorted) {
    if (run.length && run[run.length - 1]! - v > step) run = [];
    run.push(v);
    if (run.length > best.length) best = [...run];
  }
  if (best.length < need) return null;
  const inRun = new Set(best);
  return cards.filter((c) => inRun.has(c.r) || (c.r === 14 && inRun.has(1)));
}

function findFlush(cards: Card[], need: number, smear: boolean): Card[] | null {
  for (const s of [0, 1, 2, 3] as const) {
    const hit = cards.filter((c) => cardIsSuit(c, s, smear));
    if (hit.length >= need) return hit;
  }
  return null;
}

export function evaluate(cards: Card[], rules: HandRules = {}): HandResult {
  const byRank = new Map<number, Card[]>();
  for (const c of cards) {
    const g = byRank.get(c.r);
    if (g) g.push(c);
    else byRank.set(c.r, [c]);
  }
  const groups = [...byRank.values()].sort((a, b) => b.length - a.length || b[0]!.r - a[0]!.r);
  const n0 = groups[0]?.length ?? 0;
  const n1 = groups[1]?.length ?? 0;
  const need = rules.four ? 4 : 5;
  const flush = findFlush(cards, need, !!rules.smear);
  const straight = findStraight(cards, need, !!rules.gap);
  const isFull = n0 >= 3 && n1 >= 2;

  let type: HandId;
  let hit: Card[];
  if (n0 >= 5 && flush) [type, hit] = ['ffive', cards];
  else if (isFull && flush) [type, hit] = ['fhouse', cards];
  else if (n0 >= 5) [type, hit] = ['five', cards];
  else if (straight && flush) [type, hit] = ['sflush', [...new Set([...straight, ...flush])]];
  else if (n0 >= 4) [type, hit] = ['quads', groups[0]!];
  else if (isFull) [type, hit] = ['full', cards];
  else if (flush) [type, hit] = ['flush', flush];
  else if (straight) [type, hit] = ['straight', straight];
  else if (n0 === 3) [type, hit] = ['trips', groups[0]!];
  else if (n0 === 2 && n1 === 2) [type, hit] = ['twopair', [...groups[0]!, ...groups[1]!]];
  else if (n0 === 2) [type, hit] = ['pair', groups[0]!];
  else [type, hit] = ['high', groups[0]?.slice(0, 1) ?? []];

  const ids = new Set(hit.map((c) => c.id));
  return {
    type,
    scoring: cards.filter((c) => rules.splash || ids.has(c.id)).map((c) => c.id),
    has: {
      pair: n0 >= 2,
      twopair: n0 >= 2 && n1 >= 2,
      trips: n0 >= 3,
      quads: n0 >= 4,
      full: isFull,
      straight: !!straight,
      flush: !!flush,
    },
  };
}
