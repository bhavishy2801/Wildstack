import { HANDS, type Card, type Enh, type HandId, type Suit } from './hands.ts';

export const ENH: Record<Enh, { name: string; desc: string }> = {
  chrome: { name: 'Chrome', desc: '+40 Chips when scored' },
  live: { name: 'Live Wire', desc: '+5 Mult when scored' },
  prism: { name: 'Prism', desc: 'Counts as every suit' },
  glass: { name: 'Glass', desc: '×2 Mult when scored, then a 1 in 4 chance to shatter' },
  gilt: { name: 'Gilt', desc: 'Pays $3 if held when the round ends' },
  ballast: { name: 'Ballast', desc: '×1.5 Mult while held in hand' },
  echo: { name: 'Echo', desc: 'Scores a second time' },
};
export const ENH_IDS = Object.keys(ENH) as Enh[];

export type Edition = 'neon' | 'aurora' | 'spectrum';
export const EDITION: Record<Edition, { name: string; desc: string; cost: number }> = {
  neon: { name: 'Neon', desc: '+50 Chips', cost: 2 },
  aurora: { name: 'Aurora', desc: '+10 Mult', cost: 3 },
  spectrum: { name: 'Spectrum', desc: '×1.5 Mult', cost: 5 },
};

export type CharmDef = {
  name: string;
  desc: string;
  /** Smallest and largest number of hand cards to select. [0, 0] needs none. */
  sel: [number, number];
  enh?: Enh;
  suit?: Suit;
};
export const CHARMS = {
  polish: { name: 'Chrome Polish', desc: 'Turn up to 2 cards into Chrome cards', sel: [1, 2], enh: 'chrome' },
  jumper: { name: 'Jumper Cable', desc: 'Turn up to 2 cards into Live Wire cards', sel: [1, 2], enh: 'live' },
  prismlens: { name: 'Prism Lens', desc: 'Turn 1 card into a Prism card', sel: [1, 1], enh: 'prism' },
  furnace: { name: 'Glass Furnace', desc: 'Turn 1 card into a Glass card', sel: [1, 1], enh: 'glass' },
  goldleaf: { name: 'Gold Leaf', desc: 'Turn 1 card into a Gilt card', sel: [1, 1], enh: 'gilt' },
  sandbag: { name: 'Sandbag', desc: 'Turn 1 card into a Ballast card', sel: [1, 1], enh: 'ballast' },
  tapeloop: { name: 'Tape Loop', desc: 'Turn 1 card into an Echo card', sel: [1, 1], enh: 'echo' },
  inkspade: { name: 'Blue Ink', desc: 'Turn up to 3 cards into Spades', sel: [1, 3], suit: 0 },
  inkheart: { name: 'Red Ink', desc: 'Turn up to 3 cards into Hearts', sel: [1, 3], suit: 1 },
  inkclub: { name: 'Green Ink', desc: 'Turn up to 3 cards into Clubs', sel: [1, 3], suit: 2 },
  inkdiamond: { name: 'Amber Ink', desc: 'Turn up to 3 cards into Diamonds', sel: [1, 3], suit: 3 },
  ladder: { name: 'Fire Escape', desc: 'Raise up to 2 cards by one rank', sel: [1, 2] },
  matchbook: { name: 'Matchbook', desc: 'Destroy up to 2 cards', sel: [1, 2] },
  carbon: { name: 'Carbon Copy', desc: 'Select 2 cards. The first becomes a copy of the second', sel: [2, 2] },
  payday: { name: 'Payday', desc: 'Double your money, up to +$20', sel: [0, 0] },
  stranger: { name: 'Stranger\'s Gift', desc: 'Get a random wild. Needs a free wild slot', sel: [0, 0] },
  antenna: { name: 'Pirate Antenna', desc: 'Get 2 random signals. Needs a free pocket', sel: [0, 0] },
  tubebender: { name: 'Tube Bender', desc: 'Give a random plain wild a Neon, Aurora or Spectrum edition', sel: [0, 0] },
} satisfies Record<string, CharmDef>;
export type CharmId = keyof typeof CHARMS;
export const CHARM_IDS = Object.keys(CHARMS) as CharmId[];
export const charmDef = (k: CharmId): CharmDef => CHARMS[k];

/** One signal per hand type; using it raises that hand's level. */
export const SIGNAL_NAME: Record<HandId, string> = {
  high: 'Channel 1', pair: 'Channel 2', twopair: 'Channel 4', trips: 'Channel 3', straight: 'Channel 5', flush: 'Channel 6',
  full: 'Channel 32', quads: 'Channel 44', sflush: 'Channel 56', five: 'Channel 55', fhouse: 'Channel 66', ffive: 'Channel 99',
};
export const HAND_IDS = HANDS.map((h) => h.id);

export const UPGRADES = {
  overtime: { name: 'Overtime', desc: '+1 hand each round' },
  binbags: { name: 'Bin Bags', desc: '+1 discard each round' },
  bigcoat: { name: 'Big Coat', desc: '+1 hand size' },
  sidepocket: { name: 'Side Pocket', desc: '+1 pocket for charms and signals' },
  shelf: { name: 'Extra Shelf', desc: '+1 wild slot' },
  haggler: { name: 'Haggler', desc: 'Everything in the shop costs 25% less' },
  regular: { name: 'Regular Customer', desc: 'Rerolls cost $2 less' },
  widecounter: { name: 'Wide Counter', desc: 'The shop shows 1 more item' },
  savings: { name: 'Savings Account', desc: 'Interest cap rises from $5 to $10' },
  tuner: { name: 'Fine Tuner', desc: 'Signals raise hands by 2 levels' },
} as const satisfies Record<string, { name: string; desc: string }>;
export type UpgradeId = keyof typeof UPGRADES;
export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[];

export type BossDef = {
  name: string;
  desc: string;
  /** Target multiplier relative to the district base. */
  tgt?: number;
  jam?: (c: Card) => boolean;
  handSize?: number;
  hands?: number;
  noDiscards?: boolean;
  solo?: boolean;
  finale?: boolean;
};
export const BOSSES = {
  blackout: { name: 'Blackout', desc: 'Face cards are jammed', jam: (c) => c.r >= 11 && c.r <= 13 },
  jamspade: { name: 'Blue Static', desc: 'Spades are jammed', jam: (c) => c.s === 0 },
  jamheart: { name: 'Red Static', desc: 'Hearts are jammed', jam: (c) => c.s === 1 },
  jamclub: { name: 'Green Static', desc: 'Clubs are jammed', jam: (c) => c.s === 2 },
  jamdiamond: { name: 'Amber Static', desc: 'Diamonds are jammed', jam: (c) => c.s === 3 },
  tollgate: { name: 'Toll Gate', desc: 'Lose $1 for each card you play' },
  narrows: { name: 'The Narrows', desc: '-1 hand size', handSize: -1 },
  drought: { name: 'Drought', desc: 'No discards this round', noDiscards: true },
  encore: { name: 'No Encore', desc: 'Each hand type scores only once this round' },
  crowd: { name: 'Full Crowd', desc: 'Only hands of exactly 5 cards score' },
  dampener: { name: 'Dampener', desc: 'Base Chips and Mult of every hand are halved' },
  deadletter: { name: 'Dead Letter', desc: 'Your leftmost wild is switched off' },
  highrise: { name: 'High Rise', desc: 'The target is much higher', tgt: 3, solo: true },
  thehouse: { name: 'The House', desc: 'Higher target. A random wild is switched off for each hand', tgt: 2.5, finale: true },
} satisfies Record<string, BossDef>;
export type BossId = keyof typeof BOSSES;
export const BOSS_IDS = Object.keys(BOSSES) as BossId[];
export const bossDef = (k: BossId): BossDef => BOSSES[k];

export const TABLES = [
  { name: 'Street Table', tgt: 1, pay: 3 },
  { name: 'Back Room', tgt: 1.5, pay: 4 },
  { name: 'Boss Table', tgt: 2, pay: 5 },
] as const;

export const DECKS = {
  midnight: { name: 'Midnight Deck', desc: '+1 discard each round' },
  overtime: { name: 'Graveyard Shift', desc: '+1 hand each round' },
  gilded: { name: 'Rainy Day Deck', desc: 'Start with $10 extra' },
  duotone: { name: 'Duotone Deck', desc: '26 Spades and 26 Hearts' },
  backalley: { name: 'Back Alley Deck', desc: 'No face cards. Starts with 40 cards' },
} as const satisfies Record<string, { name: string; desc: string }>;
export type DeckId = keyof typeof DECKS;
export const DECK_IDS = Object.keys(DECKS) as DeckId[];

export type PackKind = 'cards' | 'charms' | 'signals' | 'wilds';
export const PACKS: Record<PackKind, { name: string; cost: number; show: number }> = {
  cards: { name: 'Card Pack', cost: 4, show: 3 },
  charms: { name: 'Charm Pack', cost: 4, show: 3 },
  signals: { name: 'Signal Pack', cost: 4, show: 3 },
  wilds: { name: 'Wild Pack', cost: 5, show: 2 },
};

export type TipId = 'cash' | 'charm' | 'signal' | 'stockup';
export const TIPS: Record<TipId, string> = {
  cash: 'Get $6 now',
  charm: 'Get a random charm (needs a free pocket)',
  signal: 'Get a random signal (needs a free pocket)',
  stockup: 'The next shop opens with a free wild on the counter',
};
