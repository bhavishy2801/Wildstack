import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { S, bump, mockHand, openGallery, quitToMenu, selected, set, setMood, showBoss } from '../store.ts';
import { BEAT, PALETTE, look, type MoodName, type RGB } from '../theme.ts';
import { stepSize, onFrame } from '../fx/spring.ts';
import { coinsFx, loseFx, punch, winFx } from '../fx/stage.ts';
import { bodyOf } from '../fx/body.ts';
import { play } from '../audio.ts';
import { PlayingCard, SuitMark, Tilt } from './cards.tsx';
import { Head, glow } from './window.tsx';

/** A number that rolls to its new value instead of jumping. */
export function Count({ value, format, ms = 260 }: { value: number; format: (n: number) => string; ms?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const now = useRef(value);
  useLayoutEffect(() => {
    const el = ref.current!;
    const from = now.current;
    if (from === value || !look.motion) { now.current = value; el.textContent = format(value); return; }
    let t = 0;
    const whole = Number.isInteger(from) && Number.isInteger(value);
    const stop = onFrame((dt) => {
      t = Math.min(1, t + (Math.max(dt, stepSize) * 1000 * look.speed) / ms);
      const v = from + (value - from) * (1 - (1 - t) ** 3);
      now.current = t >= 1 ? value : whole ? Math.round(v) : v;
      el.textContent = format(now.current);
      if (t >= 1) stop();
    });
    return stop;
  }, [value]);
  return <span ref={ref}>{format(now.current)}</span>;
}

const KEYWORD = /([+×-]?\s?[\d.,]+\s(?:Chips|Mult)|×[\d.,]+|\$\d+|\bChips\b|\bMult\b|\b\d+ in \d+ chance\b)/g;
/** Colours the numbers and keywords in a description. */
export function Rich({ text }: { text: string }) {
  return <>{text.split(KEYWORD).map((s, i) => (i % 2 === 0 ? s
    : <b key={i} class={`kw ${/Chips/.test(s) ? 'chips' : /Mult|×/.test(s) ? 'mult' : s.startsWith('$') ? 'k-cash' : 'warn'}`}>{s}</b>))}</>;
}

export function Shutter() {
  return <div class={`shutter${S.shut ? ' down' : ''}`} aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}<b>Wildstack</b></div>;
}
export function BossIntro() {
  const b = S.intro;
  if (!b) return null;
  return (
    <div class="bossin" role="status">
      <div class="band">
        <small>Boss table</small>
        <h2>{b.name}</h2>
        <p><Rich text={b.desc} /></p>
      </div>
    </div>
  );
}

const DECOR = [
  { card: { id: 7001, r: 13, s: 1, e: 'gilt' }, x: -46, y: 10, a: -17 },
  { card: { id: 7002, r: 12, s: 2, e: 'prism' }, x: -23, y: -3, a: -8 },
  { card: { id: 7003, r: 14, s: 0, e: 'chrome' }, x: 0, y: -8, a: 1 },
  { card: { id: 7004, r: 11, s: 3, e: 'live' }, x: 23, y: -3, a: 9 },
  { card: { id: 7005, r: 10, s: 1, e: 'glass' }, x: 46, y: 10, a: 18 },
] as const;
/** Floating cards on the menu. They lean towards the pointer like the cards on the table. */
export const MenuCards = () => (
  <div class="drift" aria-hidden="true">
    {DECOR.map((d, i) => (
      <div key={i} class="afloat" style={{ left: `${50 + d.x}%`, top: `${50 + d.y}%`, rotate: `${d.a}deg`, '--d': `${-i * 1.7}s`, '--i': i }}>
        <Tilt><PlayingCard card={{ ...d.card }} /></Tilt>
      </div>
    ))}
  </div>
);
/** The dot of the i is a heart, so the letter itself is drawn without one. */
const WORDS = [['W', '\u0131', 'l', 'd'], ['s', 't', 'a', 'c', 'k']] as const;
/** The name in thick sign lettering. Each letter drops in, then a gleam runs across. The solid sides are a second copy behind the faces. */
export const Logo = () => (
  <h1 class="logo" aria-label="Wildstack">
    {WORDS.map((w, k) => (
      <span key={k} class="word" aria-hidden="true">
        {(['side', 'front'] as const).map((l) => <span key={l} class={l}>{w.map((c, i) => <i key={i} style={{ '--n': k * 4 + i }}>{c}{c === '\u0131' && l === 'front' && <SuitMark s={1} />}</i>)}</span>)}
      </span>
    ))}
  </h1>
);

const MOODS: [MoodName, string][] = [['calm', 'First table'], ['dusk', 'Second table'], ['boss', 'Boss'], ['shop', 'Shop'], ['win', 'Victory'], ['lose', 'Defeat']];
const ink = (c: RGB): string => `rgb(${c.map((v) => Math.round(255 * Math.min(1, v) ** 0.45)).join(' ')})`;
/** Every animation, one button each. The table behind it is a sandbox, so nothing here is saved. */
export function GalleryPanel() {
  const [open, setOpen] = useState(true);
  const [mega, setMega] = useState(false);
  const busy = !!S.play || S.st?.phase !== 'play';
  const chosen = (): number[] => (selected().length ? selected() : S.order.slice(0, 3));
  const away = (ids: number[]): void => {
    const all = [...S.order];
    S.sel = [];
    S.order = all.filter((id) => !ids.includes(id));
    play('deal');
    bump();
    setTimeout(() => { if (S.screen === 'gallery') { S.order = all; play('deal'); bump(); } }, 750);
  };
  const mood = (m: MoodName): void => { S.mood = m; setMood(); bump(); };
  const pack = (): void => {
    const st = S.st!;
    set({ st: { ...st, phase: 'pack', pack: { kind: 'wilds', picks: 1, items: [{ id: 991, cost: 0, kind: 'wild', k: 'straycat', ed: 'aurora' }, { id: 992, cost: 0, kind: 'wild', k: 'nighttrain' }] } } });
    setMega(true);
  };
  if (mega && S.st?.phase !== 'pack') setMega(false);
  const B = ({ t, f, any }: { t: string; f: () => void; any?: boolean }) => <button type="button" class="btn sm" disabled={!any && busy} onClick={f}>{t}</button>;
  return (
    <aside class={`gallery win tone3${open ? '' : ' folded'}`} aria-label="Visual gallery" onPointerMove={glow}>
      <Head title="Gallery" suit={3}><button type="button" class="btn sm quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button></Head>
      {open && <div class="wbody">
        <p class="note">Hover, drag and select the cards. Nothing here is saved.</p>
        <h3>Cards</h3>
        <div class="acts"><B t="Deal" f={() => away([...S.order])} /><B t="Discard" f={() => away(chosen())} /><B t="Pop" f={() => chosen().forEach((id, i) => setTimeout(() => bodyOf(id)?.punch(), i * 90))} /><B t="Burn a card" f={() => void mockHand(0.3, 'shatter')} /></div>
        <h3>Score, as a share of the target</h3>
        <div class="acts"><B t="Small, 0.15×" f={() => void mockHand(0.15)} /><B t="Solid, 0.6×" f={() => void mockHand(0.6)} /><B t="Big, 2.5×" f={() => void mockHand(2.5)} /><B t="Huge, 8×" f={() => void mockHand(8)} /></div>
        <h3>Moments</h3>
        <div class="acts"><B any t="Boss" f={() => { mood('boss'); showBoss('The Narrows', '-1 hand size'); }} /><B t="Open a pack" f={pack} /><B any t="Coins" f={() => { play('cash'); coinsFx(12); }} /><B any t="Victory" f={() => { mood('win'); play('win'); winFx(); }} /><B any t="Defeat" f={() => { mood('lose'); play('lose'); loseFx(); }} /><B any t="Transition" f={openGallery} /><B any t="Punch" f={() => { punch('[data-fx="chips"]'); punch('[data-fx="mult"]'); }} /></div>
        <h3>Background</h3>
        <div class="swatches">{MOODS.map(([m, t]) => <button key={m} type="button" aria-pressed={S.mood === m} style={{ background: `radial-gradient(circle at 30% 20%, ${ink(PALETTE[m][2])}, ${ink(PALETTE[m][1])} 55%, ${ink(PALETTE[m][0])})` }} onClick={() => mood(m)}><span>{t}</span></button>)}</div>
        <button type="button" class="btn go" onClick={() => quitToMenu()}>Back to menu</button>
      </div>}
    </aside>
  );
}
/** How long the pack shakes before it tears. */
export const PACK_MS = 720;
export const beat = (ms: number): number => ms / look.speed;
export { BEAT };
