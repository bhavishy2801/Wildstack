import { MOTION, SPRING, look } from '../theme.ts';
import { Spring, onFrame, stepSize, steps } from './spring.ts';

const clamp = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
/** Tilt of each moving element, -1 to 1 on both axes. The card materials read it. */
export const tilts = new WeakMap<Element, { x: number; y: number }>();
const bodies = new Map<number, Body>();
/** The moving body of a card on the table. */
export const bodyOf = (id: number): Body | undefined => bodies.get(id);

/**
 * The visible part of a card. The button around it sits at its logical place at once, so clicks are always right,
 * and this body springs towards it.
 */
export class Body {
  readonly x = new Spring(0, SPRING.position);
  readonly y = new Spring(0, SPRING.position);
  readonly r = new Spring(0, SPRING.rotation);
  readonly s = new Spring(1, SPRING.scale);
  readonly rx = new Spring(0, SPRING.tilt);
  readonly ry = new Spring(0, SPRING.tilt);
  readonly lift = new Spring(0, SPRING.scale);
  /** Where the button is. */
  lx = 0;
  ly = 0;
  /** Seconds until this body may move. */
  delay = 0;
  held = false;
  hovered = false;
  leaving = false;
  private lit = true;
  private flip = 0;
  private phase: number;
  private tilt = { x: 0, y: 0 };
  private el: HTMLElement;
  private shade: HTMLElement | null;
  private gloss: HTMLElement | null;
  private id: number;
  private stop: () => void;

  constructor(id: number, slot: HTMLElement) {
    this.id = id;
    this.el = slot.querySelector<HTMLElement>('.body')!;
    this.shade = slot.querySelector<HTMLElement>('.shade');
    this.gloss = slot.querySelector<HTMLElement>('.gloss');
    this.phase = (id * 2.399) % 6.283;
    tilts.set(this.el, this.tilt);
    bodies.set(id, this);
    this.stop = onFrame(this.frame);
  }

  /** Start face down somewhere else, then fly home after a delay. */
  dealFrom(x: number, y: number, delay: number): void {
    if (!look.motion) return;
    this.x.snap(x);
    this.y.snap(y);
    this.s.snap(0.72);
    this.r.snap(-24);
    this.y.v = -520; // thrown slightly upwards, which bends the path into an arc
    this.delay = delay;
    this.flip = 1;
    this.el.classList.add('down');
    this.el.style.visibility = 'hidden';
  }
  punch(power = 1): void {
    if (!look.motion) return;
    this.s.v += 9.5 * power;
    this.r.v += (Math.random() < 0.5 ? -1 : 1) * 210 * power;
    this.lift.v += 8 * power;
  }
  free(): void {
    this.stop();
    if (bodies.get(this.id) === this) bodies.delete(this.id);
  }

  private frame = (dt: number, now: number): void => {
    const { x, y, r, s, rx, ry, lift } = this;
    if (!look.motion) {
      for (const p of [x, y, r, s, rx, ry, lift]) p.snap();
      this.flip = 0;
      this.delay = 0;
    } else if (this.delay > 0) {
      this.delay -= dt * look.speed;
      if (this.delay > 0) return this.place(0, 0);
    } else {
      for (let i = 0; i < steps; i++) { x.step(stepSize); y.step(stepSize); r.step(stepSize); s.step(stepSize); rx.step(stepSize); ry.step(stepSize); lift.step(stepSize); }
      if (this.flip > 0) this.flip = Math.max(0, this.flip - dt / MOTION.flip * 0.8);
    }
    this.el.style.visibility = '';
    this.el.classList.toggle('down', this.flip > 0.5);
    const calm = look.motion && !this.held && !this.hovered && !this.leaving ? 1 : 0;
    this.place(Math.sin(now * 0.9 + this.phase) * calm, Math.cos(now * 1.15 + this.phase * 1.7) * calm);
  };

  private place(swayA: number, swayB: number): void {
    const { x, y, r, s, rx, ry, lift } = this;
    const lean = look.motion ? clamp(x.v * (this.held ? 0.016 : 0.006), MOTION.dragTilt) : 0;
    const turn = r.x + lean + swayA * MOTION.swayDeg;
    const flat = this.flip > 0 ? Math.max(0.02, Math.abs(Math.cos(this.flip * Math.PI))) : 1;
    const dx = x.x - this.lx;
    const dy = y.x - this.ly + swayB * MOTION.swayPx;
    this.el.style.transform = `translate3d(${dx.toFixed(2)}px,${dy.toFixed(2)}px,0) perspective(${MOTION.perspective}px) rotateX(${rx.x.toFixed(2)}deg) rotateY(${ry.x.toFixed(2)}deg) rotate(${turn.toFixed(2)}deg) scale(${(s.x * flat).toFixed(4)},${s.x.toFixed(4)})`;
    this.tilt.x = clamp((ry.x + lean + swayA * 1.6) / MOTION.hoverTilt, 1.4);
    this.tilt.y = clamp((rx.x + swayB * 1.6) / MOTION.hoverTilt, 1.4);
    if (this.shade) {
      // The light hangs over the middle of the table, so shadows fall outwards and grow as a card rises.
      const up = 5 + Math.max(0, lift.x) * 20;
      this.shade.style.transform = `translate3d(${(dx + clamp(x.x / 420, 1.2) * up).toFixed(1)}px,${(dy + up * 0.9).toFixed(1)}px,0) rotate(${turn.toFixed(2)}deg) scale(${(s.x * flat).toFixed(3)},${s.x.toFixed(3)})`;
      this.shade.style.opacity = this.delay > 0 ? '0' : (0.62 - Math.min(0.3, Math.max(0, lift.x) * 0.2)).toFixed(2);
    }
    // The highlight only exists while a card leans; a resting card needs no extra layer.
    const shine = Math.min(0.45, Math.max(0, Math.hypot(this.tilt.x, this.tilt.y) - 0.24) * 0.5);
    if (this.gloss && (shine > 0 || this.lit)) {
      this.lit = shine > 0;
      this.gloss.style.visibility = this.lit ? 'visible' : 'hidden';
      this.gloss.style.transform = `translate3d(${(this.tilt.x * 38).toFixed(1)}%,${(-this.tilt.y * 24).toFixed(1)}%,0)`;
      this.gloss.style.opacity = shine.toFixed(2);
    }
  }
}
