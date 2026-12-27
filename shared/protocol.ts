import type { Action, Game, Out } from './engine.ts';
import type { DeckId, Edition } from './content.ts';
import type { WildId } from './wilds.ts';

export type OnlineMode = 'versus' | 'coop';
export const MAX_PLAYERS = 8;
export const COOP_ROUNDS = 12;
export const EMOTES = ['Nice hand', 'Good luck', 'So close', 'Ouch', 'Hurry up', 'Thank you', 'No way', 'Good game'] as const;

export type Me = { name: string; avatar: string | null; guest: boolean };
export type Profile = {
  runs: number; wins: number; bestRound: number; bestHand: number;
  versusPlayed: number; versusWon: number; coopPlayed: number; coopWon: number;
};
export type BoardRow = { name: string; avatar: string | null; round: number; total: number; won: boolean; you: boolean };
export type Daily = { date: string; seed: string; deck: DeckId; rows: BoardRow[]; mine: { place: number; round: number; total: number } | null };

export type RoomPlayer = {
  pid: number; name: string; avatar: string | null; you: boolean; host: boolean; online: boolean; ready: boolean;
  alive: boolean; lives: number; score: number; hands: number; done: boolean; place: number | null;
  wilds: { k: WildId; ed?: Edition }[];
};
export type RoundResult = {
  round: number;
  rows: { pid: number; score: number; lost: boolean; out: boolean }[];
  team: { score: number; target: number; passed: boolean } | null;
};
export type RoomView = {
  code: string; mode: OnlineMode; open: boolean; deck: DeckId; lives: number;
  phase: 'lobby' | 'play' | 'shop' | 'over';
  round: number;
  /** Milliseconds until the current phase ends by itself, or null. */
  left: number | null;
  players: RoomPlayer[];
  team: { score: number; target: number; lives: number } | null;
  last: RoundResult | null;
  /** Co-op only: whether the finished match was won. */
  teamWon: boolean | null;
};

export type ToServer =
  | { t: 'create'; mode: OnlineMode }
  | { t: 'quick'; mode: OnlineMode }
  | { t: 'join'; code: string }
  | { t: 'leave' } | { t: 'start' } | { t: 'rematch' }
  | { t: 'ready'; on: boolean }
  | { t: 'setup'; mode: OnlineMode; deck: DeckId; lives: number }
  | { t: 'act'; a: Action }
  | { t: 'emote'; e: number };

export type ToClient =
  | { t: 'hello'; inRoom: boolean }
  | { t: 'room'; room: RoomView | null; why?: string }
  | { t: 'game'; st: Game; out: Out[]; mine: boolean }
  | { t: 'error'; text: string }
  | { t: 'emote'; pid: number; e: number };
