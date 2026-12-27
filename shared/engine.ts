import {
  HAND, HANDS, cardChips, cardIsSuit, evaluate,
  type Card, type Enh, type HandId, type HandResult, type HandRules, type Suit,
} from './hands.ts';
import {
  BOSS_IDS, CHARM_IDS, DECKS, EDITION, ENH_IDS, PACKS, TABLES, UPGRADE_IDS, bossDef, charmDef,
  type BossId, type CharmId, type DeckId, type Edition, type PackKind, type TipId, type UpgradeId,
} from './content.ts';
import { WILDS, WILD_IDS, wildDef, type Rarity, type Score, type WildDef, type WildId } from './wilds.ts';
import { pick, roll, rollInt, shuffle } from './rng.ts';

/** Bump when a change would make an old action log replay differently. */
export const RULES_VERSION = 1;
export const FINAL_ROUND = 24;
export const MAX_PLAY = 5;
const CAP = 1e300; // keeps scores finite, so they always survive JSON

export type Mode = 'solo' | 'versus' | 'coop';
export type Phase = 'select' | 'play' | 'wait' | 'cashout' | 'shop' | 'pack' | 'ready' | 'won' | 'over';
export type Wild = { id: number; k: WildId; ed?: Edition; n: number };
export type Pocket = { id: number } & ({ kind: 'charm'; k: CharmId } | { kind: 'signal'; k: HandId });
export type ShopItem = { id: number; cost: number } & (
  | { kind: 'wild'; k: WildId; ed?: Edition }
  | { kind: 'charm'; k: CharmId }
  | { kind: 'signal'; k: HandId }
  | { kind: 'card'; card: Card }
  | { kind: 'pack'; k: PackKind; mega: boolean }
  | { kind: 'upgrade'; k: UpgradeId }
);
export type CashLine = { label: string; amount: number };

export type Game = {
  v: number;
  seed: string;
  mode: Mode;
  deckId: DeckId;
  rng: Record<string, number>;
  uid: number;
  phase: Phase;
  round: number;
  target: number;
  score: number;
  hands: number;
  discards: number;
  money: number;
  deck: Card[];
  draw: number[];
  hand: number[];
  wilds: Wild[];
  pocket: Pocket[];
  levels: Record<HandId, { lv: number; n: number }>;
  upgrades: UpgradeId[];
  boss: BossId;
  used: HandId[];
  /** Wild switched off by the boss for the current hand. */
  off: number | null;
  shop: { items: ShopItem[]; rerolls: number } | null;
  pack: { kind: PackKind; picks: number; items: ShopItem[] } | null;
  cash: CashLine[];
  tip: TipId;
  stockup: boolean;
  won: boolean;
  stats: { best: number; bestHand: HandId | null; total: number; played: number; cleared: number };
};

export type Action =
  | { a: 'start' | 'skip' | 'collect' | 'reroll' | 'skippack' | 'next' | 'stand' | 'endless' }
  | { a: 'play' | 'discard'; c: number[] }
  | { a: 'buy' | 'sell'; i: number }
  | { a: 'use' | 'pick'; i: number; c: number[] }
  | { a: 'move'; i: number; to: number };

export type Step = {
  /** What fired: a played card, a card held in hand, or a wild. */
  t: 'card' | 'held' | 'wild';
  id: number;
  k: 'chips' | 'mult' | 'times' | 'cash' | 'again' | 'shatter' | 'jam';
  v: number;
  c: number;
  m: number;
};
export type Out =
  | { o: 'hand'; hand: HandId; lv: number; cards: number[]; scoring: number[]; c0: number; m0: number; steps: Step[]; total: number; blocked: string | null }
  | { o: 'note'; text: string }
  | { o: 'level'; hand: HandId; lv: number };

export class RuleError extends Error {}
const deny = (msg: string): never => { throw new RuleError(msg); };

/* ---------- derived values ---------- */

export const districtOf = (round: number): number => Math.ceil(round / 3);
export const slotOf = (round: number): 0 | 1 | 2 => ((round - 1) % 3) as 0 | 1 | 2;
export const isBossRound = (st: Game): boolean => slotOf(st.round) === 2;
export const activeBoss = (st: Game) => (isBossRound(st) ? bossDef(st.boss) : null);

const BASE = [280, 750, 1900, 4500, 9500, 17000, 29000, 44000];
export function targetFor(round: number, boss: BossId): number {
  const d = districtOf(round);
  let base = BASE[Math.min(d, BASE.length) - 1]!;
  // Multiply step by step: Math.pow may differ in the last bit between JS engines.
  for (let k = BASE.length + 1; k <= d; k++) base = Math.min(CAP, base * (1.6 + 0.4 * (k - BASE.length)));
  const slot = slotOf(round);
  const mul = slot === 2 ? (bossDef(boss).tgt ?? TABLES[2].tgt) : TABLES[slot].tgt;
  return Math.min(CAP, Math.round(base * mul));
}

const has = (st: Game, k: WildId): boolean => st.wilds.some((w) => w.k === k);
const count = (st: Game, k: WildId): number => st.wilds.filter((w) => w.k === k).length;
const owns = (st: Game, u: UpgradeId): number => (st.upgrades.includes(u) ? 1 : 0);

export const handSize = (st: Game): number =>
  Math.max(1, 8 + count(st, 'deeppockets') + owns(st, 'bigcoat') + (st.phase === 'pack' ? 0 : (activeBoss(st)?.handSize ?? 0)));
export const wildSlots = (st: Game): number => 5 + owns(st, 'shelf');
export const pocketSlots = (st: Game): number => 2 + owns(st, 'sidepocket');
const maxHands = (st: Game): number =>
  Math.max(1, 4 + count(st, 'extrashift') + owns(st, 'overtime') + (st.deckId === 'overtime' ? 1 : 0) + (activeBoss(st)?.hands ?? 0));
const maxDiscards = (st: Game): number =>
  activeBoss(st)?.noDiscards ? 0 : 3 + count(st, 'sparebin') + owns(st, 'binbags') + (st.deckId === 'midnight' ? 1 : 0);
export const interestCap = (st: Game): number => (owns(st, 'savings') ? 10 : 5);
export const rerollCost = (st: Game): number => Math.max(0, 5 - 2 * owns(st, 'regular') + (st.shop?.rerolls ?? 0));
export const minMoney = (st: Game): number => (has(st, 'loanshark') ? -15 : 0);
export const canPay = (st: Game, cost: number): boolean => cost <= 0 || st.money - cost >= minMoney(st);

export const isOff = (st: Game, id: number): boolean => st.phase !== 'shop' && st.phase !== 'pack' && st.off === id;
export const isJammed = (st: Game, c: Card): boolean =>
  (st.phase === 'play' || st.phase === 'wait') && (activeBoss(st)?.jam?.(c) ?? false);

export function rulesOf(st: Game): HandRules {
  const on = (k: WildId): boolean => st.wilds.some((w) => w.k === k && !isOff(st, w.id));
  return { four: on('loosestitch'), gap: on('shortcut'), smear: on('colorfilter'), splash: on('splashzone') };
}

export function handBase(st: Game, h: HandId): { lv: number; chips: number; mult: number } {
  const { lv } = st.levels[h];
  const d = HAND[h];
  let chips = d.chips + d.upChips * (lv - 1);
  let mult = d.mult + d.upMult * (lv - 1);
  if (st.phase === 'play' && isBossRound(st) && st.boss === 'dampener') {
    chips = Math.ceil(chips / 2);
    mult = Math.ceil(mult / 2);
  }
  return { lv, chips, mult };
}

export const wildCost = (k: WildId, ed?: Edition): number => wildDef(k).cost + (ed ? EDITION[ed].cost : 0);
export const sellValue = (w: Wild): number => Math.max(1, Math.floor(wildCost(w.k, w.ed) / 2));
const price = (st: Game, base: number): number => (owns(st, 'haggler') ? Math.max(1, Math.floor(base * 0.75)) : base);

export const cardOf = (st: Game, id: number): Card => st.deck.find((c) => c.id === id) ?? deny('That card is not in your deck');

/* ---------- setup ---------- */

function startDeck(id: DeckId): Card[] {
  const out: Card[] = [];
  for (let s = 0; s < 4; s++) {
    for (let r = 2; r <= 14; r++) {
      if (id === 'backalley' && r >= 11 && r <= 13) continue;
      const suit = (id === 'duotone' ? s % 2 : s) as Suit;
      out.push({ id: out.length + 1, r, s: suit });
    }
  }
  return out;
}

export function newGame(o: { seed: string; deck: DeckId; mode?: Mode }): Game {
  if (!(o.deck in DECKS)) deny('Unknown deck');
  const deck = startDeck(o.deck);
  const st: Game = {
    v: RULES_VERSION, seed: o.seed, mode: o.mode ?? 'solo', deckId: o.deck, rng: {}, uid: 100,
    phase: 'select', round: 1, target: 0, score: 0, hands: 0, discards: 0, money: o.deck === 'gilded' ? 14 : 4,
    deck, draw: [], hand: [], wilds: [], pocket: [],
    levels: Object.fromEntries(HANDS.map((h) => [h.id, { lv: 1, n: 0 }])) as Game['levels'],
    upgrades: [], boss: 'blackout', used: [], off: null, shop: null, pack: null, cash: [], tip: 'cash', stockup: false, won: false,
    stats: { best: 0, bestHand: null, total: 0, played: 0, cleared: 0 },
  };
  setupRound(st);
  return st;
}

const uid = (st: Game): number => st.uid++;

/** Prepare the current round: choose the district boss when a new district opens. */
function setupRound(st: Game): void {
  if (slotOf(st.round) === 0) {
    const d = districtOf(st.round);
    const finale = d % 8 === 0;
    const pool = BOSS_IDS.filter((b) => {
      const def = bossDef(b);
      if (!!def.finale !== finale) return false;
      if (def.solo && st.mode !== 'solo') return false;
      return b !== st.boss || finale;
    });
    st.boss = pick(st, 'boss', pool);
  }
  st.tip = pick(st, 'tip', ['cash', 'charm', 'signal', 'stockup'] as const);
  st.target = targetFor(st.round, st.boss);
  st.score = 0;
  st.phase = 'select';
}

function pickOff(st: Game): void {
  st.off = null;
  if (!isBossRound(st) || !st.wilds.length) return;
  if (st.boss === 'deadletter') st.off = st.wilds[0]!.id;
  if (st.boss === 'thehouse') st.off = pick(st, 'off', st.wilds).id;
}

function drawUp(st: Game): void {
  const size = handSize(st);
  while (st.hand.length < size && st.draw.length) st.hand.push(st.draw.pop()!);
}

function shuffledIds(st: Game, stream: string): number[] {
  return shuffle(st, stream, st.deck.map((c) => c.id).sort((a, b) => a - b));
}

export function beginRound(st: Game): void {
  st.shop = null;
  st.pack = null;
  st.cash = [];
  for (let i = 0; i < st.wilds.length; i++) {
    const w = st.wilds[i]!;
    const prey = st.wilds[i + 1];
    if (w.k === 'shredder' && prey) {
      w.n += 3 * sellValue(prey);
      st.wilds.splice(i + 1, 1);
    }
  }
  st.phase = 'play';
  st.score = 0;
  st.used = [];
  st.hands = maxHands(st);
  st.discards = maxDiscards(st);
  st.hand = [];
  st.draw = shuffledIds(st, `deck:${st.round}`);
  pickOff(st);
  drawUp(st);
}

/* ---------- scoring ---------- */

/** The definition a wild acts as, after resolving Copycat chains. */
export function actsAs(st: Game, i: number): { def: WildDef; w: Wild } | null {
  let j = i;
  while (st.wilds[j]?.k === 'copycat') j++;
  const w = st.wilds[j];
  if (!w) return null;
  const def = wildDef(w.k);
  return j !== i && def.nocopy ? null : { def, w };
}

function scoreHand(st: Game, played: Card[], res: HandResult, base: { chips: number; mult: number }): { steps: Step[]; total: number; shattered: number[] } {
  let c = base.chips;
  let m = base.mult;
  const steps: Step[] = [];
  const shattered: number[] = [];
  let src: { t: Step['t']; id: number } = { t: 'card', id: 0 };
  const log = (k: Step['k'], v: number): void => { steps.push({ ...src, k, v, c, m }); };
  const rules = rulesOf(st);
  const allFace = st.wilds.some((w) => w.k === 'alleyes' && !isOff(st, w.id));
  const held = st.hand.map((id) => cardOf(st, id));

  const x: Score = {
    st, hand: res, played, held,
    isFace: (card) => allFace || (card.r >= 11 && card.r <= 13),
    isSuit: (card, s) => cardIsSuit(card, s, rules.smear),
    chips: (n) => { c = Math.min(CAP, c + n); log('chips', n); },
    mult: (n) => { m = Math.min(CAP, m + n); log('mult', n); },
    times: (n) => { m = Math.min(CAP, m * n); log('times', n); },
    cash: (n) => { st.money += n; log('cash', n); },
    chance: (p) => roll(st, 'luck') < p,
    int: (max) => rollInt(st, 'luck', max),
  };
  const crew = st.wilds.flatMap((w, i) => {
    const act = isOff(st, w.id) ? null : actsAs(st, i);
    return act ? [{ self: w, ...act }] : [];
  });

  const scoring = new Set(res.scoring);
  let sawScored = false;
  let sawFace = false;
  for (const card of played) {
    if (!scoring.has(card.id)) continue;
    src = { t: 'card', id: card.id };
    if (isJammed(st, card)) { log('jam', 0); continue; }
    const face = x.isFace(card);
    const first = { scored: !sawScored, face: face && !sawFace };
    sawScored = true;
    if (face) sawFace = true;
    const repeats: { t: Step['t']; id: number }[] = [];
    if (card.e === 'echo') repeats.push({ t: 'card', id: card.id });
    for (const { self, def, w } of crew) {
      const n = def.again?.(x, card, w, first) ?? 0;
      for (let k = 0; k < n; k++) repeats.push({ t: 'wild', id: self.id });
    }
    for (let rep = 0; rep <= repeats.length; rep++) {
      if (rep > 0) { src = repeats[rep - 1]!; log('again', 1); }
      src = { t: 'card', id: card.id };
      x.chips(cardChips(card.r));
      if (card.e === 'chrome') x.chips(40);
      if (card.e === 'live') x.mult(5);
      if (card.e === 'glass') x.times(2);
      for (const { self, def, w } of crew) {
        src = { t: 'wild', id: self.id };
        def.onCard?.(x, card, w, first);
      }
    }
  }

  for (const card of held) {
    if (isJammed(st, card)) continue;
    src = { t: 'held', id: card.id };
    if (card.e === 'ballast') x.times(1.5);
    for (const { self, def, w } of crew) {
      src = { t: 'wild', id: self.id };
      def.onHeld?.(x, card, w);
    }
  }

  st.wilds.forEach((w, i) => {
    if (isOff(st, w.id)) return;
    src = { t: 'wild', id: w.id };
    if (w.ed === 'neon') x.chips(50);
    if (w.ed === 'aurora') x.mult(10);
    const act = actsAs(st, i);
    act?.def.onHand?.(x, act.w);
    if (w.ed === 'spectrum') x.times(1.5);
  });

  for (const card of played) {
    if (card.e === 'glass' && scoring.has(card.id) && !isJammed(st, card) && x.chance(0.25)) {
      src = { t: 'card', id: card.id };
      shattered.push(card.id);
      log('shatter', 0);
    }
  }
  return { steps, total: Math.min(CAP, Math.floor(c * m)), shattered };
}

function takeFromHand(st: Game, ids: number[]): Card[] {
  if (!ids.length) deny('Select at least 1 card');
  if (ids.length > MAX_PLAY) deny('Select at most 5 cards');
  if (new Set(ids).size !== ids.length || ids.some((id) => !st.hand.includes(id))) deny('Those cards are not in your hand');
  return ids.map((id) => cardOf(st, id));
}

function destroy(st: Game, ids: number[]): void {
  const gone = new Set(ids);
  st.deck = st.deck.filter((c) => !gone.has(c.id));
  st.hand = st.hand.filter((id) => !gone.has(id));
  st.draw = st.draw.filter((id) => !gone.has(id));
}

function play(st: Game, ids: number[], out: Out[]): void {
  const cards = takeFromHand(st, ids);
  if (st.hands <= 0) deny('No hands left');
  const res = evaluate(cards, rulesOf(st));
  const boss = isBossRound(st) ? st.boss : null;
  const blocked =
    boss === 'crowd' && cards.length !== 5 ? 'Full Crowd: only 5 cards score'
    : boss === 'encore' && st.used.includes(res.type) ? `No Encore: ${HAND[res.type].name} already played`
    : null;
  st.hand = st.hand.filter((id) => !ids.includes(id));
  st.hands -= 1;
  st.levels[res.type].n += 1;
  if (!st.used.includes(res.type)) st.used.push(res.type);
  st.stats.played += 1;
  if (boss === 'tollgate') st.money = Math.max(Math.min(st.money, 0), st.money - cards.length);

  const { lv, chips, mult } = handBase(st, res.type);
  let steps: Step[] = [];
  let total = 0;
  if (!blocked) {
    for (const w of st.wilds) if (!isOff(st, w.id)) wildDef(w.k).onPlay?.(st, w, res);
    const r = scoreHand(st, cards, res, { chips, mult });
    steps = r.steps;
    total = r.total;
    if (r.shattered.length) {
      destroy(st, r.shattered);
      for (const _ of r.shattered) for (const w of st.wilds) if (!isOff(st, w.id)) wildDef(w.k).onShatter?.(st, w);
    }
  }
  st.score = Math.min(CAP, st.score + total);
  st.stats.total = Math.min(CAP, st.stats.total + total);
  if (total > st.stats.best) {
    st.stats.best = total;
    st.stats.bestHand = res.type;
  }
  out.push({ o: 'hand', hand: res.type, lv, cards: ids, scoring: res.scoring, c0: chips, m0: mult, steps, total, blocked });

  if (st.mode === 'solo' && st.score >= st.target) return settleRound(st);
  if (st.hands > 0) {
    drawUp(st);
    pickOff(st);
  }
  checkStuck(st, out);
}

/** End the round when no further hand can be played. */
function checkStuck(st: Game, out: Out[]): void {
  if (st.phase !== 'play' || (st.hands > 0 && st.hand.length > 0)) return;
  if (st.mode !== 'solo') { st.phase = 'wait'; return; }
  const ins = st.wilds.findIndex((w) => w.k === 'insurance' && !isOff(st, w.id));
  if (ins >= 0 && st.score >= st.target * 0.25) {
    st.wilds.splice(ins, 1);
    out.push({ o: 'note', text: 'Insurance Policy paid out. You survive this round' });
    return settleRound(st);
  }
  st.phase = 'over';
}

/** Pay out a finished round. Solo waits on the receipt; multiplayer goes straight to the shop. */
export function settleRound(st: Game, extra: CashLine[] = []): void {
  const lines: CashLine[] = [{ label: TABLES[slotOf(st.round)].name, amount: TABLES[slotOf(st.round)].pay }];
  if (st.hands > 0) lines.push({ label: `${st.hands} unused hand${st.hands > 1 ? 's' : ''}`, amount: st.hands });
  const gilt = st.hand.filter((id) => { const c = cardOf(st, id); return c.e === 'gilt' && !isJammed(st, c); }).length;
  if (gilt) lines.push({ label: 'Gilt cards in hand', amount: 3 * gilt });
  st.wilds.forEach((w, i) => {
    if (isOff(st, w.id)) return;
    const act = actsAs(st, i);
    if (!act?.def.onRoundEnd) return;
    // A copy earns the same cash but must not grow the original a second time.
    const amount = act.def.onRoundEnd(st, act.w === w ? w : { ...act.w });
    if (amount) lines.push({ label: wildDef(w.k).name, amount });
  });
  const interest = Math.min(interestCap(st), Math.floor(Math.max(0, st.money) / 5));
  if (interest) lines.push({ label: 'Interest ($1 per $5)', amount: interest });
  lines.push(...extra);
  st.cash = lines;
  st.stats.cleared += 1;
  st.hand = [];
  st.draw = [];
  st.off = null;
  if (st.mode === 'solo') {
    st.phase = 'cashout';
    if (st.round === FINAL_ROUND) { st.won = true; st.phase = 'won'; }
  } else {
    collect(st);
  }
}

function collect(st: Game): void {
  for (const l of st.cash) st.money += l.amount;
  openShop(st);
}

/** Move to the next round. Multiplayer servers call this, then beginRound. */
export function advanceRound(st: Game): void {
  st.shop = null;
  st.pack = null;
  st.hand = [];
  st.draw = [];
  st.round += 1;
  setupRound(st);
}

/* ---------- shop ---------- */

const RARITY_ROLL: [Rarity, number][] = [['common', 0.68], ['uncommon', 0.94], ['rare', 0.992], ['legendary', 1]];

function rollWild(st: Game, stream: string, taken: Set<WildId>): { k: WildId; ed?: Edition } | null {
  const r = roll(st, stream);
  const want = RARITY_ROLL.find(([, edge]) => r < edge)![0];
  const ok = WILD_IDS.filter((k) => !taken.has(k) && !(wildDef(k).solo && st.mode !== 'solo'));
  if (!ok.length) return null;
  const tier = ok.filter((k) => WILDS[k].rar === want);
  const k = pick(st, stream, tier.length ? tier : ok);
  const e = roll(st, stream);
  const ed: Edition | undefined = e < 0.015 ? 'spectrum' : e < 0.04 ? 'aurora' : e < 0.08 ? 'neon' : undefined;
  return ed ? { k, ed } : { k };
}

/** Secret hands only appear as signals once you have played them. */
const signalPool = (st: Game): HandId[] => HANDS.filter((h) => !h.secret || st.levels[h.id].n > 0).map((h) => h.id);

function rollItem(st: Game, stream: string, taken: Set<WildId>): ShopItem {
  const r = roll(st, stream);
  if (r < 0.7) {
    const w = rollWild(st, stream, taken);
    if (w) {
      taken.add(w.k);
      return { id: uid(st), kind: 'wild', ...w, cost: price(st, wildCost(w.k, w.ed)) };
    }
  }
  if (r < 0.86) return { id: uid(st), kind: 'charm', k: pick(st, stream, CHARM_IDS), cost: price(st, 3) };
  return { id: uid(st), kind: 'signal', k: pick(st, stream, signalPool(st)), cost: price(st, 3) };
}

function takenWilds(st: Game): Set<WildId> {
  const t = new Set(st.wilds.map((w) => w.k));
  for (const i of st.shop?.items ?? []) if (i.kind === 'wild') t.add(i.k);
  return t;
}

function stockShelf(st: Game): ShopItem[] {
  const stream = `shop:${st.round}`;
  const taken = takenWilds(st);
  return Array.from({ length: 2 + owns(st, 'widecounter') }, () => rollItem(st, stream, taken));
}

function openShop(st: Game): void {
  st.phase = 'shop';
  st.shop = { items: [], rerolls: 0 };
  const items = stockShelf(st);
  const stream = `packs:${st.round}`;
  if (st.stockup) {
    st.stockup = false;
    const w = rollWild(st, stream, new Set([...takenWilds(st), ...items.flatMap((i) => (i.kind === 'wild' ? [i.k] : []))]));
    if (w) items.push({ id: uid(st), kind: 'wild', ...w, cost: 0 });
  }
  for (let i = 0; i < 2; i++) {
    // The first pack of a run is always a Wild Pack, so nobody starts without a chance to build.
    const k = st.stats.cleared === 1 && i === 0 ? 'wilds' : pick(st, stream, ['cards', 'charms', 'charms', 'signals', 'signals', 'wilds'] as const);
    const mega = roll(st, stream) < 0.2;
    items.push({ id: uid(st), kind: 'pack', k, mega, cost: price(st, PACKS[k].cost + (mega ? 3 : 0)) });
  }
  const left = UPGRADE_IDS.filter((u) => !st.upgrades.includes(u));
  if (left.length) {
    // One upgrade per district: the same offer stays until the district changes or you buy it.
    const d = districtOf(st.round);
    const order = shuffle({ seed: st.seed, rng: {} }, `upgrade:${d}`, [...UPGRADE_IDS]);
    const offer = order.find((u) => !st.upgrades.includes(u))!;
    if ((st.rng[`bought:${d}`] ?? 0) === 0) items.push({ id: uid(st), kind: 'upgrade', k: offer, cost: price(st, 10) });
  }
  st.shop.items = items;
}

function openPack(st: Game, kind: PackKind, mega: boolean): void {
  const stream = `open:${st.round}`;
  const n = PACKS[kind].show + (mega ? 2 : 0);
  const items: ShopItem[] = [];
  const taken = takenWilds(st);
  const seen = new Set<string>();
  while (items.length < n) {
    if (kind === 'cards') {
      const card: Card = { id: uid(st), r: 2 + rollInt(st, stream, 13), s: rollInt(st, stream, 4) as Suit };
      if (roll(st, stream) < 0.45) card.e = pick(st, stream, ENH_IDS) as Enh;
      items.push({ id: card.id, kind: 'card', card, cost: 0 });
    } else if (kind === 'wilds') {
      const w = rollWild(st, stream, taken);
      if (!w) break;
      taken.add(w.k);
      items.push({ id: uid(st), kind: 'wild', ...w, cost: 0 });
    } else if (kind === 'charms') {
      const k = pick(st, stream, CHARM_IDS.filter((c) => !seen.has(c)));
      seen.add(k);
      items.push({ id: uid(st), kind: 'charm', k, cost: 0 });
    } else {
      const k = pick(st, stream, signalPool(st).filter((h) => !seen.has(h)));
      seen.add(k);
      items.push({ id: uid(st), kind: 'signal', k, cost: 0 });
    }
  }
  st.pack = { kind, picks: mega ? 2 : 1, items };
  st.phase = 'pack';
  if (kind === 'charms') {
    st.draw = shuffledIds(st, stream);
    st.hand = [];
    drawUp(st);
  }
}

function closePack(st: Game): void {
  st.pack = null;
  st.hand = [];
  st.draw = [];
  st.phase = 'shop';
}

function gain(st: Game, item: ShopItem): void {
  if (item.kind === 'wild') {
    if (st.wilds.length >= wildSlots(st)) deny('No free wild slot. Sell one first');
    const w: Wild = { id: item.id, k: item.k, n: wildDef(item.k).n0 ?? 0 };
    if (item.ed) w.ed = item.ed;
    st.wilds.push(w);
  } else if (item.kind === 'charm' || item.kind === 'signal') {
    if (st.pocket.length >= pocketSlots(st)) deny('Your pockets are full. Use or sell something first');
    st.pocket.push(item.kind === 'charm' ? { id: item.id, kind: 'charm', k: item.k } : { id: item.id, kind: 'signal', k: item.k });
  } else if (item.kind === 'card') {
    st.deck.push(item.card);
  }
}

function buy(st: Game, id: number): void {
  const shop = st.shop ?? deny('The shop is closed');
  const item = shop.items.find((i) => i.id === id) ?? deny('That item is gone');
  if (!canPay(st, item.cost)) deny('Not enough money');
  if (item.kind === 'upgrade') {
    st.upgrades.push(item.k);
    st.rng[`bought:${districtOf(st.round)}`] = 1;
  } else if (item.kind !== 'pack') {
    gain(st, item);
  }
  st.money -= item.cost;
  shop.items = shop.items.filter((i) => i.id !== id);
  if (item.kind === 'pack') openPack(st, item.k, item.mega);
}

/* ---------- charms and signals ---------- */

function levelUp(st: Game, h: HandId, out: Out[]): void {
  st.levels[h].lv += 1 + owns(st, 'tuner');
  out.push({ o: 'level', hand: h, lv: st.levels[h].lv });
}

function useCharm(st: Game, k: CharmId, ids: number[], out: Out[], freeing: number): void {
  const d = charmDef(k);
  const [lo, hi] = d.sel;
  if (hi > 0) {
    if (!st.hand.length) deny('You need cards in hand to use this');
    if (ids.length < lo || ids.length > hi) deny(lo === hi ? `Select exactly ${lo} card${lo > 1 ? 's' : ''}` : `Select ${lo} to ${hi} cards`);
    takeFromHand(st, ids);
  }
  const cards = hi > 0 ? ids.map((id) => cardOf(st, id)) : [];
  if (d.enh) for (const c of cards) c.e = d.enh;
  if (d.suit !== undefined) for (const c of cards) c.s = d.suit;
  switch (k) {
    case 'ladder':
      for (const c of cards) c.r = c.r === 14 ? 2 : c.r + 1;
      break;
    case 'matchbook':
      if (st.deck.length - cards.length < 5) deny('Your deck cannot go below 5 cards');
      destroy(st, ids);
      if (st.phase === 'play') { drawUp(st); checkStuck(st, out); }
      break;
    case 'carbon': {
      const [to, from] = [cards[0]!, cards[1]!];
      to.r = from.r;
      to.s = from.s;
      if (from.e) to.e = from.e;
      else delete to.e;
      break;
    }
    case 'payday':
      st.money += Math.min(20, Math.max(0, st.money));
      break;
    case 'stranger': {
      if (st.wilds.length >= wildSlots(st)) deny('No free wild slot. Sell one first');
      const w = rollWild(st, 'stranger', takenWilds(st)) ?? deny('No wilds left to find');
      gain(st, { id: uid(st), kind: 'wild', ...w, cost: 0 });
      out.push({ o: 'note', text: `${wildDef(w.k).name} joins your wilds` });
      break;
    }
    case 'antenna': {
      const room = pocketSlots(st) - (st.pocket.length - freeing);
      if (room <= 0) deny('You need a free pocket');
      for (let i = 0; i < Math.min(2, room); i++) st.pocket.push({ id: uid(st), kind: 'signal', k: pick(st, 'antenna', signalPool(st)) });
      break;
    }
    case 'tubebender': {
      const plain = st.wilds.filter((w) => !w.ed);
      if (!plain.length) deny('You have no plain wild to upgrade');
      const w = pick(st, 'bender', plain);
      w.ed = pick(st, 'bender', ['neon', 'neon', 'aurora', 'aurora', 'spectrum'] as const);
      out.push({ o: 'note', text: `${wildDef(w.k).name} is now ${EDITION[w.ed].name}` });
      break;
    }
  }
}

function usePocket(st: Game, id: number, ids: number[], out: Out[]): void {
  const p = st.pocket.find((q) => q.id === id) ?? deny('You do not have that');
  if (p.kind === 'signal') levelUp(st, p.k, out);
  else useCharm(st, p.k, ids, out, 1);
  st.pocket = st.pocket.filter((q) => q.id !== id);
}

function pickFromPack(st: Game, id: number, ids: number[], out: Out[]): void {
  const pack = st.pack ?? deny('No pack is open');
  const item = pack.items.find((i) => i.id === id) ?? deny('That item is gone');
  if (item.kind === 'signal') levelUp(st, item.k, out);
  else if (item.kind === 'charm') useCharm(st, item.k, ids, out, 0);
  else gain(st, item);
  pack.items = pack.items.filter((i) => i.id !== id);
  pack.picks -= 1;
  if (pack.picks <= 0 || !pack.items.length) closePack(st);
}

/* ---------- actions ---------- */

const need = (st: Game, ...p: Phase[]): void => { if (!p.includes(st.phase)) deny('You cannot do that right now'); };
const soloOnly = (st: Game): void => { if (st.mode !== 'solo') deny('Not available in online games'); };

/** Apply one player action. The input is never modified; an illegal action throws RuleError. */
export function act(prev: Game, action: Action): { st: Game; out: Out[] } {
  const st = structuredClone(prev);
  const out: Out[] = [];
  switch (action.a) {
    case 'start':
      soloOnly(st);
      need(st, 'select');
      beginRound(st);
      break;
    case 'skip': {
      soloOnly(st);
      need(st, 'select');
      if (isBossRound(st)) deny('A boss table cannot be skipped');
      const tip = st.tip;
      if (tip === 'cash') st.money += 6;
      else if (tip === 'stockup') st.stockup = true;
      else if (st.pocket.length < pocketSlots(st)) {
        st.pocket.push(tip === 'charm'
          ? { id: uid(st), kind: 'charm', k: pick(st, 'tipgift', CHARM_IDS) }
          : { id: uid(st), kind: 'signal', k: pick(st, 'tipgift', signalPool(st)) });
      } else out.push({ o: 'note', text: 'Your pockets were full, so the tip was lost' });
      advanceRound(st);
      break;
    }
    case 'play':
      need(st, 'play');
      play(st, action.c, out);
      break;
    case 'discard': {
      need(st, 'play');
      const cards = takeFromHand(st, action.c);
      if (st.discards <= 0) deny('No discards left');
      st.discards -= 1;
      st.hand = st.hand.filter((id) => !action.c.includes(id));
      st.wilds.forEach((w, i) => {
        const a = isOff(st, w.id) ? null : actsAs(st, i);
        const cash = a?.def.onDiscard?.(st, a.w, cards) ?? 0;
        if (cash) { st.money += cash; out.push({ o: 'note', text: `${wildDef(w.k).name}: +$${cash}` }); }
      });
      drawUp(st);
      checkStuck(st, out);
      break;
    }
    case 'stand':
      if (st.mode === 'solo') deny('Not available in solo runs');
      need(st, 'play');
      st.phase = 'wait';
      break;
    case 'collect':
      need(st, 'cashout');
      collect(st);
      break;
    case 'endless':
      need(st, 'won');
      st.phase = 'cashout';
      break;
    case 'buy':
      need(st, 'shop');
      buy(st, action.i);
      break;
    case 'reroll': {
      need(st, 'shop');
      const cost = rerollCost(st);
      if (!canPay(st, cost)) deny('Not enough money');
      st.money -= cost;
      const shop = st.shop!;
      const keep = shop.items.filter((i) => i.kind === 'pack' || i.kind === 'upgrade');
      shop.items = keep;
      shop.items = [...stockShelf(st), ...keep];
      shop.rerolls += 1;
      break;
    }
    case 'sell': {
      need(st, 'select', 'play', 'shop', 'pack');
      const w = st.wilds.find((q) => q.id === action.i);
      if (w) {
        st.money += sellValue(w);
        st.wilds = st.wilds.filter((q) => q !== w);
      } else if (st.pocket.some((q) => q.id === action.i)) {
        st.money += 1;
        st.pocket = st.pocket.filter((q) => q.id !== action.i);
      } else deny('You do not have that');
      break;
    }
    case 'use':
      need(st, 'select', 'play', 'shop', 'pack');
      usePocket(st, action.i, action.c, out);
      break;
    case 'pick':
      need(st, 'pack');
      pickFromPack(st, action.i, action.c, out);
      break;
    case 'skippack':
      need(st, 'pack');
      closePack(st);
      break;
    case 'move': {
      need(st, 'select', 'play', 'shop', 'pack');
      const from = st.wilds.findIndex((w) => w.id === action.i);
      if (from < 0) deny('You do not have that wild');
      const [w] = st.wilds.splice(from, 1);
      st.wilds.splice(Math.max(0, Math.min(st.wilds.length, action.to)), 0, w!);
      break;
    }
    case 'next':
      need(st, 'shop');
      if (st.mode === 'solo') advanceRound(st);
      else { st.shop = null; st.phase = 'ready'; }
      break;
  }
  return { st, out };
}

/* ---------- trust boundary ---------- */

const PLAIN = new Set(['start', 'skip', 'collect', 'reroll', 'skippack', 'next', 'stand', 'endless']);
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e9;
const isIds = (v: unknown): v is number[] => Array.isArray(v) && v.length <= MAX_PLAY && v.every(isId);

/** Validate untrusted input. Returns a clean action, or null if it is malformed. */
export function parseAction(u: unknown): Action | null {
  if (typeof u !== 'object' || u === null) return null;
  const o = u as Record<string, unknown>;
  const a = o['a'];
  if (typeof a !== 'string') return null;
  if (PLAIN.has(a)) return { a } as Action;
  if (a === 'play' || a === 'discard') return isIds(o['c']) ? { a, c: [...o['c']] } : null;
  if (!isId(o['i'])) return null;
  if (a === 'buy' || a === 'sell') return { a, i: o['i'] };
  if (a === 'use' || a === 'pick') return isIds(o['c']) ? { a, i: o['i'], c: [...o['c']] } : null;
  if (a === 'move') return isId(o['to']) ? { a, i: o['i'], to: o['to'] } : null;
  return null;
}

/** What a player may see of their own game online: no seed, no generator state, no draw order. */
export function publicView(st: Game): Game {
  return { ...st, seed: '', rng: {}, draw: [...st.draw].sort((a, b) => a - b) };
}

export function replay(o: { seed: string; deck: DeckId }, log: Action[]): Game {
  let st = newGame(o);
  for (const a of log) st = act(st, a).st;
  return st;
}
