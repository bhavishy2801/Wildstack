import type { SpringSpec } from '../theme.ts';

/** A damped spring. Steps are fixed, so it stays stable when frames run late. */
export class Spring {
  x: number;
  to: number;
  v = 0;
  k: number;
  d: number;
  constructor(x: number, [k, d]: SpringSpec) { this.x = x; this.to = x; this.k = k; this.d = d; }
  use([k, d]: SpringSpec): void { this.k = k; this.d = d; }
  snap(x = this.to): void { this.x = x; this.to = x; this.v = 0; }
  step(dt: number): void {
    this.v += (-this.k * (this.x - this.to) - this.d * this.v) * dt;
    this.x += this.v * dt;
  }
  get resting(): boolean { return Math.abs(this.v) < 0.01 && Math.abs(this.x - this.to) < 0.001; }
}

const STEP = 1 / 120;
const jobs = new Set<(dt: number, now: number) => void>();
let raf = 0;
let last = 0;
let debt = 0;
/** Fixed steps to run this frame. */
export let steps = 0;
export const stepSize = STEP;

let slow: (() => void) | null = null;
let frames = 0;
let spent = 0;
let bad = 0;
/** Called when motion stays under 45 frames a second, so effects can be turned down. */
export const onSlow = (f: () => void): void => { slow = f; };
function watch(gap: number): void {
  if (gap > 250) { frames = spent = 0; return; } // the tab was hidden or the page was loading
  frames++;
  spent += gap;
  if (spent < 2000) return;
  bad = (frames * 1000) / spent < 45 ? bad + 1 : 0;
  frames = spent = 0;
  if (bad >= 2) { bad = 0; slow?.(); }
}

function frame(ms: number): void {
  if (last) watch(ms - last);
  const dt = Math.min(0.05, last ? (ms - last) / 1000 : STEP);
  last = ms;
  debt += dt;
  steps = Math.floor(debt / STEP);
  debt -= steps * STEP;
  for (const f of jobs) f(dt, ms / 1000);
  raf = jobs.size ? requestAnimationFrame(frame) : 0;
  if (!raf) last = 0;
}
/** Run a function every frame until the returned function is called. All motion shares one loop, which stops when idle. */
export function onFrame(f: (dt: number, now: number) => void): () => void {
  jobs.add(f);
  if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
  return () => { jobs.delete(f); };
}
