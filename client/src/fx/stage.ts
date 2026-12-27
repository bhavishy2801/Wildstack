import type { Step } from '../../../shared/engine.ts';
import { BEAT, COLOR, IMPACT, MOTION, look, rgb, tierOf } from '../theme.ts';
import { bodyOf } from './body.ts';
import { P, burst, flames, flash, ring, shake, trail } from './particles.ts';

/** Choreography: what each game event looks like. It reads positions from the page and never changes game state. */
const at = (sel: string): { x: number; y: number; w: number; h: number } | null => {
  const r = document.querySelector(sel)?.getBoundingClientRect();
  return r?.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height } : null;
};
const GOLD = rgb(COLOR.chips);
const SKY = rgb(COLOR.mult);
const MINT = rgb(COLOR.cash);
const CREAM = rgb(COLOR.cream);
const PARTY = [GOLD, SKY, MINT, rgb(COLOR.rose), rgb(COLOR.danger), CREAM];

/** A quick swell and settle on any element. */
export function punch(sel: string | Element | null, power = 1): void {
  const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
  if (!el || !look.motion) return;
  const turn = (Math.random() < 0.5 ? -1 : 1) * MOTION.punchDeg * 0.6 * power;
  el.animate([{ scale: 1, rotate: '0deg' }, { scale: 1 + (MOTION.punch - 1) * power, rotate: `${turn}deg`, offset: 0.35 }, { scale: 0.97, rotate: `${-turn * 0.3}deg`, offset: 0.7 }, { scale: 1, rotate: '0deg' }], { duration: MOTION.punchMs * 1.3, easing: 'ease-out' });
}
function rattle(el: Element | null): void {
  if (!el || !look.motion) return;
  el.animate([0, -8, 7, -5, 3, 0].map((d, i) => ({ rotate: `${d}deg`, scale: i === 0 || i === 5 ? 1 : 1.13 - i * 0.02 })), { duration: 330, easing: 'ease-out' });
}

const TO: Record<Step['k'], { sel: string; col: typeof GOLD } | null> = {
  chips: { sel: '[data-fx="chips"]', col: GOLD }, mult: { sel: '[data-fx="mult"]', col: SKY }, times: { sel: '[data-fx="mult"]', col: SKY }, cash: { sel: '[data-fx="cash"]', col: MINT },
  again: null, shatter: null, jam: null,
};
/** One scoring step: a card pops, or a wild rattles and sends light to the number it changes. */
export function stepFx(s: Step, ratio: number): void {
  const to = TO[s.k];
  const src = s.t === 'wild' ? at(`[data-own="${s.id}"]`) : at(`[data-cid="${s.id}"] .pc`);
  if (s.t === 'wild') rattle(document.querySelector(`[data-own="${s.id}"] .face`));
  else bodyOf(s.id)?.punch(s.k === 'times' ? 1.35 : 1);
  if (src && s.k === 'shatter') {
    burst(src.x, src.y, { kind: P.shard, n: 26, color: [rgb('#dff8ff'), rgb('#8cc4d8')], speed: 340, size: 9, life: 0.8, gravity: 900, spin: 14, w: src.w, h: src.h });
    shake(0.22);
  } else if (src && to) {
    const goal = at(to.sel);
    burst(src.x, src.y - src.h * 0.4, { kind: s.k === 'cash' ? P.coin : P.spark, n: s.k === 'times' ? 16 : 7, color: to.col, speed: s.k === 'cash' ? 190 : 230, size: s.k === 'cash' ? 7 : 5, life: 0.42, gravity: 420, dir: -1.57, arc: 2.6, ...(s.k === 'cash' ? { spin: 12 } : {}) });
    if (goal && (s.t !== 'card' || s.k !== 'chips')) trail(src.x, src.y, goal.x, goal.y, to.col, BEAT.trail, () => { punch(to.sel, s.k === 'times' ? 1.4 : 1); burst(goal.x, goal.y, { kind: P.spark, n: 6, color: to.col, speed: 170, size: 4, life: 0.3 }); });
    else punch(to.sel, 0.8);
  } else if (src && s.k === 'again') ring(src.x, src.y, src.w * 0.9, rgb(COLOR.rose), 0.4);
  if (s.k === 'times') shake(0.16);
  flames(ratio >= 1 ? Math.min(1, 0.45 + ratio * 0.1) : 0);
}
export function slamFx(): void {
  const p = at('.slam');
  if (p) burst(p.x, p.y + p.h * 0.3, { kind: P.smoke, n: 14, color: rgb('#93a4c4'), speed: 240, size: 20, life: 0.5, dir: 0, arc: 6.3, w: p.w * 0.7, alpha: 0.34, drag: 4 });
  shake(0.14);
}
/** Copies of the two counters fly to the middle and meet. */
export function clashFx(ms: number): void {
  const goal = at('.callout') ?? at('.felt');
  if (!goal || !look.motion) return;
  for (const [name, side] of [['chips', -1], ['mult', 1]] as const) {
    const el = document.querySelector<HTMLElement>(`[data-fx="${name}"]`);
    const p = at(`[data-fx="${name}"]`);
    if (!el || !p) continue;
    const fly = document.createElement('b');
    fly.className = `flyer ${name}`;
    fly.textContent = el.textContent;
    fly.style.left = `${p.x}px`;
    fly.style.top = `${p.y}px`;
    document.body.append(fly);
    const x = goal.x - p.x;
    const y = goal.y - p.y;
    const run = fly.animate([
      { transform: 'translate(-50%,-50%) scale(1)' },
      { transform: `translate(-50%,-50%) translate(${x + side * 150}px,${y}px) scale(1.7)`, offset: 0.66, easing: 'cubic-bezier(.7,0,1,.5)' },
      { transform: `translate(-50%,-50%) translate(${x + side * 14}px,${y}px) scale(1.9)` },
    ], { duration: ms, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
    const end = (): void => fly.remove();
    run.finished.then(() => setTimeout(end, BEAT.freeze), end);
  }
}
/** The two numbers have met and the total bursts out. Strength follows the share of the target. */
export function impactFx(ratio: number): void {
  const p = at('.bigtotal') ?? at('.felt');
  if (!p) return;
  const tier = tierOf(ratio);
  const i = IMPACT[tier];
  burst(p.x, p.y, { kind: P.spark, n: i.sparks, color: [GOLD, SKY, CREAM], speed: 380 + tier * 170, size: 6 + tier * 1.4, life: 0.55 + tier * 0.12, gravity: 300, drag: 2.2 });
  if (i.embers) burst(p.x, p.y + 30, { kind: P.ember, n: i.embers, color: [GOLD, rgb('#ff7a2f')], speed: 210, size: 8, life: 1.3, gravity: -190, drag: 1.1, w: p.w });
  for (let k = 0; k < i.rings; k++) setTimeout(() => ring(p.x, p.y, 210 + tier * 110 + k * 70, k % 2 ? SKY : GOLD, 0.5 + k * 0.12), k * 70);
  if (tier >= 2) burst(p.x, p.y, { kind: P.rays, n: 1, color: GOLD, speed: 0, size: 190 + tier * 90, grow: 260, life: 0.75, alpha: 0.5, spin: 0.6 });
  if (tier === 3) confetti(i.confetti);
  shake(i.shake);
  flash(i.flash);
  flames(ratio >= 1 ? 1 : 0);
}
/** The total flies up to the round score. */
export function bankFx(ms: number, tier: number): void {
  const el = document.querySelector<HTMLElement>('.bigtotal');
  const a = at('.bigtotal');
  const b = at('[data-fx="score"]');
  if (!el || !a || !b || !look.motion) return;
  el.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${(b.x - a.x) * 0.1}px, -26px) scale(1.06)`, offset: 0.25, opacity: 1 }, { transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(.22)`, opacity: 0.5 }], { duration: ms, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' });
  trail(a.x, a.y, b.x, b.y, GOLD, ms * look.speed, () => { punch('[data-fx="score"]', 0.6 + tier * 0.25); burst(b.x, b.y, { kind: P.spark, n: 10 + tier * 8, color: [GOLD, MINT], speed: 240, size: 5, life: 0.4 }); });
}
export function confetti(n = 110): void {
  for (const side of [0.12, 0.88]) burst(innerWidth * side, innerHeight + 10, { kind: [P.confetti, P.confetti, P.spade, P.heart, P.club, P.diamond], n: n / 2, color: PARTY, speed: innerHeight * 1.35, size: 8, life: 2.4, gravity: 620, drag: 1.15, spin: 11, dir: side < 0.5 ? -1.2 : -1.94, arc: 0.7 });
}
export function coinsFx(gain: number): void {
  const p = at('[data-fx="cash"]');
  if (!p) return;
  punch('[data-fx="cash"]');
  burst(p.x, p.y, { kind: P.coin, n: Math.min(22, 4 + gain), color: [GOLD, rgb('#ffd98a')], speed: 260, size: 7, life: 0.7, gravity: 900, spin: 13, dir: -1.57, arc: 1.9 });
}
export function spendFx(): void { punch('[data-fx="cash"]', 0.6); }
export function revealFx(): void {
  const p = at('.packopen') ?? at('.felt');
  if (!p) return;
  burst(p.x, p.y, { kind: P.rays, n: 1, color: CREAM, speed: 0, size: 150, grow: 620, life: 0.7, alpha: 0.7, spin: 0.8 });
  burst(p.x, p.y, { kind: [P.confetti, P.spark], n: 70, color: PARTY, speed: 520, size: 7, life: 0.8, gravity: 420, drag: 2, spin: 12 });
  ring(p.x, p.y, 280, CREAM);
  shake(0.3);
  flash(0.16);
}
export function winFx(): void { confetti(150); shake(0.25); const p = at('.felt'); if (p) ring(p.x, p.y, 420, GOLD, 0.8); }
export function loseFx(): void {
  shake(0.4);
  burst(innerWidth / 2, innerHeight * 0.2, { kind: P.smoke, n: 40, color: rgb('#2b3142'), speed: 60, size: 60, life: 2.2, gravity: 60, w: innerWidth, h: 80, alpha: 0.5 });
}
export function bossFx(): void {
  const p = at('.bossin h2');
  if (p) burst(p.x, p.y, { kind: P.spark, n: 60, color: [rgb(COLOR.danger), rgb('#ff9b6a')], speed: 520, size: 6, life: 0.6, w: p.w * 0.8, drag: 2.4 });
  shake(0.5);
  flash(0.16, '#ff3b2c');
}
