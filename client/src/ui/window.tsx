import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Suit } from '../../../shared/hands.ts';
import { S, set, street } from '../store.ts';
import { MOTION, look } from '../theme.ts';
import { play } from '../audio.ts';
import { SuitMark } from './cards.tsx';

/** Close the open window. It turns over and drops away first, unless animation is off. */
export function shut(): void {
  const was = S.dialog;
  const el = document.querySelector('dialog.win[open]');
  const end = (): void => { if (S.dialog === was) set({ dialog: null }); };
  if (!el || !look.motion) return end();
  if (el.classList.contains('out')) return;
  el.classList.add('out');
  play('deal');
  setTimeout(end, MOTION.windowOut);
}

/** Moves the light on a window to the pointer. */
export const glow = (e: PointerEvent): void => {
  const el = e.currentTarget as HTMLElement;
  if (!look.motion || e.pointerType !== 'mouse') return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`);
  el.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`);
};

export const Head = ({ title, suit, level = 2, children }: { title: string; suit: Suit; level?: 1 | 2; children?: ComponentChildren }) => {
  const H = `h${level}` as 'h1' | 'h2';
  return <header class="whead"><span class="chip" aria-hidden="true"><SuitMark s={suit} /></span><H>{title}</H>{children}</header>;
};

/** A window: a big playing card that is thrown onto the table and turns face up. */
export function Box({ title, suit, size = '', children }: { title: string; suit: Suit; size?: '' | 'wide' | 'tall' | 'wide tall'; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    const from = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    if (street) street.covered = true;
    play('deal');
    const t = look.motion ? setTimeout(() => play('select'), 230) : 0;
    return () => { clearTimeout(t); d.close(); if (street) street.covered = false;
      // Put the keyboard back on whatever opened the window.
      setTimeout(() => { if (from?.isConnected && !document.querySelector('dialog[open]')) from.focus({ preventScroll: true }); });
    };
  }, []);
  return (
    <dialog ref={ref} class={`win tone${suit} ${size}`} aria-label={title} onPointerMove={glow}
      onCancel={(e) => { e.preventDefault(); shut(); }}
      // A second Escape closes a dialog whatever we say, so follow it.
      onClose={(e) => { if (e.currentTarget.isConnected && S.dialog) set({ dialog: null }); }}
      onPointerDown={(e) => { if (e.target === ref.current) { const r = ref.current!.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) shut(); } }}>
      <Head title={title} suit={suit}>
        <button type="button" class="x" aria-label="Close" onClick={shut}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18" /></svg></button>
      </Head>
      <div class="wbody">{children}</div>
      <div class="wback" aria-hidden="true" />
    </dialog>
  );
}

type Pick<T> = readonly [value: T, label: string, suit?: Suit];
/** One choice out of a few, with a marker that slides to it. Arrow keys move the choice. */
export function Seg<T extends string | number>({ label, value, of, pick, tabs }: { label: string; value: T | undefined; of: readonly Pick<T>[]; pick: (v: T) => void; tabs?: boolean }) {
  const at = of.findIndex(([v]) => v === value);
  const key = (e: KeyboardEvent): void => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = (Math.max(at, 0) + d + of.length) % of.length;
    choose(of[i]![0]);
    (e.currentTarget as HTMLElement).querySelectorAll('button')[i]!.focus();
  };
  const choose = (v: T): void => { if (v !== value) { play('select'); pick(v); } };
  return (
    <div class={`seg${tabs ? ' tabs' : ''}`} role={tabs ? 'tablist' : 'radiogroup'} aria-label={label} style={{ '--n': of.length, '--at': at }} onKeyDown={key}>
      {at >= 0 && <i class="mark" aria-hidden="true" />}
      {of.map(([v, text, s], i) => (
        <button key={v} type="button" role={tabs ? 'tab' : 'radio'} {...(tabs ? { 'aria-selected': i === at } : { 'aria-checked': i === at })} tabIndex={i === Math.max(at, 0) ? 0 : -1} onClick={() => choose(v)}>
          {s !== undefined && <SuitMark s={s} />}<span>{text}</span>
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, max = 1, onInput, onDone }: { label: string; value: number; max?: number; onInput: (v: number) => void; onDone?: () => void }) {
  const text = `${Math.round(value * 100)}%`;
  return (
    <label class="opt slide"><span>{label}</span>
      <input type="range" min="0" max={max} step="0.05" value={value} aria-valuetext={text} style={{ '--v': `${(value / max) * 100}%`, '--turn': `${(value / max) * 300}deg` }}
        onInput={(e) => onInput(Number(e.currentTarget.value))} onChange={onDone} />
      <output>{value === 0 ? 'Off' : text}</output>
    </label>
  );
}
export const Toggle = ({ label, note, on, set: put }: { label: string; note?: string; on: boolean; set: (v: boolean) => void }) => (
  <label class="opt"><span>{label}{note && <small>{note}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => { play('select'); put(e.currentTarget.checked); }} /></label>
);
export const Row = ({ label, children }: { label: string; children: ComponentChildren }) => <div class="opt"><span aria-hidden="true">{label}</span>{children}</div>;
