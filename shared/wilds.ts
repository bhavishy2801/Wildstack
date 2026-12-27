import type { Card, HandResult } from './hands.ts';
import type { Game, Wild } from './engine.ts';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary';

/** What a wild can do while a hand is being scored. Each call is logged for the client to animate. */
export type Score = {
  st: Game;
  hand: HandResult;
  played: Card[];
  held: Card[];
  /** True for ranks J, Q, K, and for every rank when "All Eyes" is active. */
  isFace(c: Card): boolean;
  isSuit(c: Card, s: 0 | 1 | 2 | 3): boolean;
  chips(n: number): void;
  mult(n: number): void;
  times(n: number): void;
  cash(n: number): void;
  chance(p: number): boolean;
  int(max: number): number;
};

export type WildDef = {
  name: string;
  rar: Rarity;
  cost: number;
  desc: (w: Wild | null, st: Game | null) => string;
  /** Not offered in multiplayer, where the effect has no meaning. */
  solo?: boolean;
  /** Passive rule or growth effects cannot be copied. */
  nocopy?: boolean;
  /** Starting value of the counter `n`. */
  n0?: number;
  onCard?: (x: Score, c: Card, w: Wild, first: { scored: boolean; face: boolean }) => void;
  onHeld?: (x: Score, c: Card, w: Wild) => void;
  onHand?: (x: Score, w: Wild) => void;
  again?: (x: Score, c: Card, w: Wild, first: { scored: boolean }) => number;
  /** Runs once before scoring; used to grow counters. Never copied. */
  onPlay?: (st: Game, w: Wild, h: HandResult) => void;
  onDiscard?: (st: Game, w: Wild, cards: Card[]) => number;
  onShatter?: (st: Game, w: Wild) => void;
  /** Returns cash earned at the end of the round. */
  onRoundEnd?: (st: Game, w: Wild) => number;
};

const has = (h: HandResult, k: keyof HandResult['has']): boolean => h.has[k];
const n2 = (n: number): string => String(Math.round(n * 100) / 100);

const suitSign = (name: string, s: 0 | 1 | 2 | 3, suit: string): WildDef => ({
  name, rar: 'common', cost: 4,
  desc: () => `Each scored ${suit} gives +3 Mult`,
  onCard: (x, c) => { if (x.isSuit(c, s)) x.mult(3); },
});
const ifHas = (
  name: string, rar: Rarity, cost: number, k: keyof HandResult['has'], label: string, kind: 'chips' | 'mult' | 'times', v: number,
): WildDef => ({
  name, rar, cost,
  desc: () => `${kind === 'times' ? `×${v} Mult` : `+${v} ${kind === 'chips' ? 'Chips' : 'Mult'}`} if the hand contains a ${label}`,
  onHand: (x) => { if (has(x.hand, k)) x[kind](v); },
});

export const WILDS = {
  streetlamp: { name: 'Street Lamp', rar: 'common', cost: 3, desc: () => '+4 Mult', onHand: (x) => x.mult(4) },
  lantern: suitSign('Red Lantern', 1, 'Heart'),
  awning: suitSign('Amber Awning', 3, 'Diamond'),
  exitsign: suitSign('Exit Sign', 2, 'Club'),
  payphone: suitSign('Blue Payphone', 0, 'Spade'),
  twinbrolly: ifHas('Twin Umbrellas', 'common', 4, 'pair', 'Pair', 'mult', 8),
  espresso: ifHas('Triple Espresso', 'common', 4, 'trips', 'Three of a Kind', 'mult', 14),
  nighttrain: ifHas('Night Train', 'common', 4, 'straight', 'Straight', 'mult', 14),
  paintjob: ifHas('Paint Job', 'common', 4, 'flush', 'Flush', 'mult', 12),
  loosechange: ifHas('Loose Change', 'common', 3, 'pair', 'Pair', 'chips', 50),
  longqueue: ifHas('Long Queue', 'common', 4, 'straight', 'Straight', 'chips', 110),
  spraycan: ifHas('Spray Can', 'common', 4, 'flush', 'Flush', 'chips', 90),
  smalltalk: {
    name: 'Small Talk', rar: 'common', cost: 5, desc: () => '+18 Mult if you play 3 or fewer cards',
    onHand: (x) => { if (x.played.length <= 3) x.mult(18); },
  },
  oddjob: {
    name: 'Odd Job', rar: 'common', cost: 4, desc: () => 'Each scored A, 3, 5, 7 or 9 gives +30 Chips',
    onCard: (x, c) => { if (c.r === 14 || (c.r < 10 && c.r % 2 === 1)) x.chips(30); },
  },
  evenkeel: {
    name: 'Even Keel', rar: 'common', cost: 4, desc: () => 'Each scored 2, 4, 6, 8 or 10 gives +4 Mult',
    onCard: (x, c) => { if (c.r <= 10 && c.r % 2 === 0) x.mult(4); },
  },
  paparazzi: {
    name: 'Paparazzi', rar: 'common', cost: 4, desc: () => 'Each scored face card gives +30 Chips',
    onCard: (x, c) => { if (x.isFace(c)) x.chips(30); },
  },
  acepilot: {
    name: 'Ace Pilot', rar: 'common', cost: 4, desc: () => 'Each scored Ace gives +20 Chips and +4 Mult',
    onCard: (x, c) => { if (c.r === 14) { x.chips(20); x.mult(4); } },
  },
  coatcheck: {
    name: 'Coat Check', rar: 'common', cost: 4, desc: () => '+30 Chips for each discard you have left',
    onHand: (x) => { if (x.st.discards > 0) x.chips(30 * x.st.discards); },
  },
  dryspell: {
    name: 'Dry Spell', rar: 'common', cost: 4, desc: () => '+15 Mult when you have no discards left',
    onHand: (x) => { if (x.st.discards === 0) x.mult(15); },
  },
  straycat: {
    name: 'Stray Cat', rar: 'common', cost: 4, desc: () => '+3 Mult for each wild you own',
    onHand: (x) => x.mult(3 * x.st.wilds.length),
  },
  slotreel: {
    name: 'Jammed Reel', rar: 'common', cost: 4, desc: () => '+0 to +23 Mult, picked at random',
    onHand: (x) => { const v = x.int(24); if (v) x.mult(v); },
  },
  tipjar: {
    name: 'Tip Jar', rar: 'common', cost: 4, desc: () => 'Each scored face card has a 1 in 2 chance to pay $2',
    onCard: (x, c) => { if (x.isFace(c) && x.chance(0.5)) x.cash(2); },
  },
  nightshift: { name: 'Night Shift', rar: 'common', cost: 5, desc: () => 'Earn $4 at the end of each round', onRoundEnd: () => 4 },
  recycler: {
    name: 'Bottle Return', rar: 'common', cost: 4, desc: () => 'Earn $2 each time you discard 5 cards',
    onDiscard: (_st, _w, cards) => (cards.length === 5 ? 2 : 0),
  },
  deeppockets: { name: 'Deep Pockets', rar: 'common', cost: 4, nocopy: true, desc: () => '+1 hand size' },
  sparebin: { name: 'Spare Bin', rar: 'common', cost: 4, nocopy: true, desc: () => '+1 discard each round' },
  noodlecart: {
    name: 'Noodle Cart', rar: 'common', cost: 5, n0: 110,
    desc: (w) => `+${w ? w.n : 110} Chips. Loses 5 Chips each hand played`,
    onHand: (x, w) => { if (w.n > 0) x.chips(w.n); },
    onPlay: (_st, w) => { w.n = Math.max(0, w.n - 5); },
  },
  vending: {
    name: 'Vending Machine', rar: 'uncommon', cost: 6,
    desc: (_w, st) => `+3 Chips for each $1 you have${st ? ` (now +${Math.max(0, st.money) * 3})` : ''}`,
    onHand: (x) => { if (x.st.money > 0) x.chips(3 * x.st.money); },
  },
  lastcall: {
    name: 'Last Call', rar: 'uncommon', cost: 6, desc: () => '×3 Mult on the final hand of the round',
    onHand: (x) => { if (x.st.hands === 0) x.times(3); },
  },
  echochamber: {
    name: 'Echo Chamber', rar: 'uncommon', cost: 6, desc: () => 'The first scored card scores 2 extra times',
    again: (_x, _c, _w, f) => (f.scored ? 2 : 0),
  },
  lowrider: {
    name: 'Low Rider', rar: 'uncommon', cost: 6, desc: () => 'Each scored 2, 3, 4 or 5 scores again',
    again: (_x, c) => (c.r <= 5 ? 1 : 0),
  },
  stagedoor: {
    name: 'Stage Door', rar: 'uncommon', cost: 6, desc: () => 'Each scored face card scores again',
    again: (x, c) => (x.isFace(c) ? 1 : 0),
  },
  turnstile: {
    name: 'Turnstile', rar: 'uncommon', cost: 6, n0: 0,
    desc: (w) => `Gains +1 Mult each hand you play (now +${w ? w.n : 0})`,
    onPlay: (_st, w) => { w.n += 1; },
    onHand: (x, w) => { if (w.n) x.mult(w.n); },
  },
  scaffold: {
    name: 'Scaffold', rar: 'uncommon', cost: 5, n0: 0,
    desc: (w) => `Gains +20 Chips when you play a Straight (now +${w ? w.n : 0})`,
    onPlay: (_st, w, h) => { if (h.has.straight) w.n += 20; },
    onHand: (x, w) => { if (w.n) x.chips(w.n); },
  },
  twotimer: {
    name: 'Two-Timer', rar: 'uncommon', cost: 5, n0: 0,
    desc: (w) => `Gains +3 Mult when you play a hand with Two Pair (now +${w ? w.n : 0})`,
    onPlay: (_st, w, h) => { if (h.has.twopair) w.n += 3; },
    onHand: (x, w) => { if (w.n) x.mult(w.n); },
  },
  glassblower: {
    name: 'Glassblower', rar: 'uncommon', cost: 6, n0: 1,
    desc: (w) => `Gains ×0.75 Mult each time a Glass card shatters (now ×${n2(w ? w.n : 1)})`,
    onShatter: (_st, w) => { w.n += 0.75; },
    onHand: (x, w) => { if (w.n > 1) x.times(w.n); },
  },
  anvil: {
    name: 'Anvil', rar: 'uncommon', cost: 7,
    desc: (_w, st) => `×0.25 Mult for each Ballast card in your deck${st ? ` (now ×${n2(1 + 0.25 * st.deck.filter((c) => c.e === 'ballast').length)})` : ''}`,
    onHand: (x) => { const n = x.st.deck.filter((c) => c.e === 'ballast').length; if (n) x.times(1 + 0.25 * n); },
  },
  shortcut: { name: 'Shortcut Map', rar: 'uncommon', cost: 6, nocopy: true, desc: () => 'Straights may skip one rank between cards, such as 2 4 6 7 9' },
  loosestitch: { name: 'Loose Stitch', rar: 'uncommon', cost: 6, nocopy: true, desc: () => 'Flushes and Straights need only 4 cards' },
  colorfilter: { name: 'Color Filter', rar: 'uncommon', cost: 6, nocopy: true, desc: () => 'Hearts and Diamonds count as one suit. So do Spades and Clubs' },
  alleyes: { name: 'All Eyes', rar: 'uncommon', cost: 5, nocopy: true, desc: () => 'Every card counts as a face card' },
  splashzone: { name: 'Splash Zone', rar: 'common', cost: 3, nocopy: true, desc: () => 'Every card you play scores' },
  loanshark: { name: 'Loan Shark', rar: 'common', cost: 1, nocopy: true, desc: () => 'You can go down to -$15' },
  brokenclock: {
    name: 'Broken Clock', rar: 'uncommon', cost: 6, n0: 0,
    desc: (w) => `×4 Mult on every 4th hand you play (${w ? (3 - (w.n % 4) === 0 ? 'next hand' : `${3 - (w.n % 4)} hands before it`) : 'counts across rounds'})`,
    onPlay: (_st, w) => { w.n += 1; },
    onHand: (x, w) => { if (w.n > 0 && w.n % 4 === 0) x.times(4); },
  },
  soloact: {
    name: 'Solo Act', rar: 'uncommon', cost: 6, desc: () => 'The first scored face card gives ×2 Mult',
    onCard: (x, _c, _w, f) => { if (f.face) x.times(2); },
  },
  insurance: {
    name: 'Insurance Policy', rar: 'uncommon', cost: 5, solo: true, nocopy: true,
    desc: () => 'If you miss a target but reach 25% of it, you survive and this is destroyed',
  },
  extrashift: { name: 'Extra Shift', rar: 'uncommon', cost: 7, nocopy: true, desc: () => '+1 hand each round' },
  copycat: { name: 'Copycat', rar: 'rare', cost: 10, desc: () => 'Copies the effect of the wild to its right' },
  throneroom: {
    name: 'Throne Room', rar: 'rare', cost: 8, desc: () => 'Each King held in hand gives ×1.5 Mult',
    onHeld: (x, c) => { if (c.r === 13) x.times(1.5); },
  },
  queenbee: {
    name: 'Queen Bee', rar: 'uncommon', cost: 6, desc: () => 'Each Queen held in hand gives +13 Mult',
    onHeld: (x, c) => { if (c.r === 12) x.mult(13); },
  },
  twinmoons: ifHas('Twin Moons', 'rare', 8, 'pair', 'Pair', 'times', 2),
  trinity: ifHas('Trinity', 'rare', 8, 'trips', 'Three of a Kind', 'times', 3),
  theloop: ifHas('The Loop', 'rare', 8, 'straight', 'Straight', 'times', 3),
  floodlight: ifHas('Floodlight', 'rare', 8, 'flush', 'Flush', 'times', 2.5),
  shredder: {
    name: 'Shredder', rar: 'rare', cost: 7, n0: 0, nocopy: true,
    desc: (w) => `When a round starts, destroys the wild to its right and gains Mult equal to 3 times its sale price (now +${w ? w.n : 0})`,
    onHand: (x, w) => { if (w.n) x.mult(w.n); },
  },
  neondragon: {
    name: 'Neon Dragon', rar: 'legendary', cost: 16, desc: () => 'Each scored card with a finish gives ×1.5 Mult',
    onCard: (x, c) => { if (c.e) x.times(1.5); },
  },
  rainmaker: {
    name: 'Rainmaker', rar: 'legendary', cost: 16, n0: 1.5,
    desc: (w) => `Gains ×0.5 Mult when a round ends (now ×${n2(w ? w.n : 1.5)})`,
    onRoundEnd: (_st, w) => { w.n += 0.5; return 0; },
    onHand: (x, w) => x.times(w.n),
  },
} satisfies Record<string, WildDef>;

export type WildId = keyof typeof WILDS;
export const WILD_IDS = Object.keys(WILDS) as WildId[];
export const wildDef = (k: WildId): WildDef => WILDS[k];
