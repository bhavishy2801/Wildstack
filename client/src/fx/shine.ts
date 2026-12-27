import { EFFECTS, look } from '../theme.ts';
import { tilts } from './body.ts';
import type { MaterialName } from './materials.ts';
import type { ShineMsg } from './shine.worker.ts';
import { onFrame } from './spring.ts';

/**
 * Live card materials. Each shiny card owns a small canvas under its ink, so rank and suit are never covered.
 * A worker paints them; this side only reports how each card leans. Without workers the CSS gradients stay visible.
 */
type Item = { id: number; body: Element | null; x: number; y: number; seen: boolean; told: boolean };
const items = new Map<HTMLCanvasElement, Item>();
const ids = new WeakMap<HTMLCanvasElement, number>();
let next = 1;
let worker: Worker | null | undefined;
let stop: (() => void) | null = null;

const eyes = new IntersectionObserver((list) => {
  for (const e of list) { const it = items.get(e.target as HTMLCanvasElement); if (it && it.seen !== e.isIntersecting) { it.seen = e.isIntersecting; it.told = false; } }
});
const send = (m: ShineMsg, move: Transferable[] = []): void => worker?.postMessage(m, move);
const rate = (): number => (look.motion ? EFFECTS[look.effects].shineFps : 0);

function open(): boolean {
  if (worker !== undefined) return worker !== null;
  if (!('transferControlToOffscreen' in HTMLCanvasElement.prototype)) { worker = null; return false; }
  worker = new Worker(new URL('./shine.worker.ts', import.meta.url), { type: 'module' });
  send({ t: 'fps', fps: rate() });
  return true;
}
function report(): void {
  const v: number[] = [];
  for (const it of items.values()) {
    const t = it.body ? tilts.get(it.body) : undefined;
    const x = t?.x ?? 0;
    const y = t?.y ?? 0;
    if (it.told && Math.abs(x - it.x) + Math.abs(y - it.y) < 0.02) continue;
    it.told = true;
    it.x = x;
    it.y = y;
    v.push(it.id, x, y, it.seen ? 1 : 0);
  }
  if (v.length) { const f = new Float32Array(v); send({ t: 'tilt', v: f }, [f.buffer]); }
}

export function addShine(cv: HTMLCanvasElement, kind: MaterialName, seed: number): () => void {
  if (!open()) return () => {};
  let id = ids.get(cv);
  if (id === undefined) {
    id = next++;
    ids.set(cv, id);
    const off = cv.transferControlToOffscreen();
    send({ t: 'add', id, cv: off, kind, seed }, [off]);
  } else send({ t: 'set', id, kind, seed });
  items.set(cv, { id, body: cv.closest('.body'), x: 0, y: 0, seen: true, told: true });
  eyes.observe(cv);
  stop ??= onFrame(report);
  return () => {
    eyes.unobserve(cv);
    items.delete(cv);
    // A new material on the same card reuses its canvas; otherwise the card is gone.
    queueMicrotask(() => { if (!items.has(cv)) send({ t: 'drop', id }); });
    if (!items.size) { stop?.(); stop = null; }
  };
}
export const refreshShine = (): void => send({ t: 'fps', fps: rate() });
