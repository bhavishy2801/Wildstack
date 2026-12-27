import type { Game } from '../../shared/engine.ts';
import { HAND, RANK_NAME, SUITS, type Card } from '../../shared/hands.ts';
import { ENH } from '../../shared/content.ts';

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const two = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export function fmt(n: number): string {
  if (Math.abs(n) < 1e9) return whole.format(n);
  const e = Math.floor(Math.log10(n));
  return `${two.format(n / 10 ** e)}e${e}`;
}
export const fmtMult = (n: number): string => (n < 1e6 ? two.format(n) : fmt(n));
/** Shrinks a long number so it always fits its box in the score panel. */
export const fit = (text: string): { '--fit': number } => ({ '--fit': Math.min(1, 4.4 / text.length) });
export const money = (n: number): string => (n < 0 ? `-$${-n}` : `$${n}`);
export const cardName = (c: Card): string => `${RANK_NAME[c.r]} of ${SUITS[c.s]}${c.e ? `, ${ENH[c.e].name}` : ''}`;
export const handName = (st: Game): string => (st.stats.bestHand ? HAND[st.stats.bestHand].name : 'None');
export const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
