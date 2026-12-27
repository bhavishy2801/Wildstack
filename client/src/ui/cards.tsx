import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CHARMS, EDITION, ENH, PACKS, SIGNAL_NAME, UPGRADES, type Edition } from '../../../shared/content.ts';
import { isJammed, type Game, type ShopItem, type Step } from '../../../shared/engine.ts';
import { HAND, RANK_LABEL, type Card, type Suit } from '../../../shared/hands.ts';
import { wildDef, type WildId } from '../../../shared/wilds.ts';
import { S, bump, toggleCard } from '../store.ts';
import { cardName, fmt, fmtMult } from '../format.ts';
import { CHARM_ART, PACK_ART, SIGNAL_ART, UPGRADE_ART, WILD_ART } from '../icons.ts';

const SUIT_PATH = [
  'M12 2c3 5 9 7.500 9 12.200 0 2.600-1.900 4.300-4.200 4.300-1.400 0-2.600-.6-3.400-1.600.2 2 .9 3.600 2.100 5.100h-7c1.200-1.500 1.900-3.100 2.100-5.100-.8 1-2 1.600-3.400 1.600C4.900 18.500 3 16.800 3 14.200 3 9.500 9 7 12 2z',
  'M12 21C5 15 2 11.500 2 7.800 2 5 4.200 3 6.800 3c2.100 0 4.100 1.200 5.200 3.300C13.100 4.200 15.100 3 17.200 3 19.800 3 22 5 22 7.800c0 3.700-3 7.200-10 13.200z',
  'M12 2a4.600 4.600 0 0 1 4 6.900 4.600 4.600 0 1 1-2.600 7.800c.2 2 .9 3.700 2.100 5.300h-7c1.200-1.600 1.900-3.300 2.100-5.300A4.600 4.600 0 1 1 8 8.900 4.600 4.600 0 0 1 12 2z',
  'M12 1.500l7.800 10.500L12 22.500 4.200 12z',
] as const;
export const SuitMark = ({ s }: { s: Suit }) => <svg viewBox="0 0 24 24" class="suit" aria-hidden="true"><path d={SUIT_PATH[s]} /></svg>;

const L = 27;
const C = 50;
const R = 73;
const PIPS: Record<number, [number, number][]> = {
  2: [[C, 18], [C, 82]],
  3: [[C, 18], [C, 50], [C, 82]],
  4: [[L, 18], [R, 18], [L, 82], [R, 82]],
  5: [[L, 18], [R, 18], [C, 50], [L, 82], [R, 82]],
  6: [[L, 18], [R, 18], [L, 50], [R, 50], [L, 82], [R, 82]],
  7: [[L, 18], [R, 18], [C, 34], [L, 50], [R, 50], [L, 82], [R, 82]],
  8: [[L, 18], [R, 18], [C, 34], [L, 50], [R, 50], [C, 66], [L, 82], [R, 82]],
  9: [[L, 18], [R, 18], [L, 39], [R, 39], [C, 50], [L, 61], [R, 61], [L, 82], [R, 82]],
  10: [[L, 18], [R, 18], [C, 28], [L, 39], [R, 39], [L, 61], [R, 61], [C, 72], [L, 82], [R, 82]],
};

/** Half-length figures, drawn once and turned over, as on a real deck. */
const FIGURE: Record<number, ComponentChildren> = {
  11: (
    <>
      <path class="ink" d="M8 45q2-15 14-18h16q12 3 14 18z" />
      <path class="trim" d="M24 27l6 9 6-9M30 36v9" />
      <path class="skin" d="M22 14h16v7q0 7-8 7t-8-7z" />
      <path class="ink" d="M18 15Q18 3 30 3t12 12l5 1q-1 3-6 3l-4-4H23l-4 4q-5 0-6-3z" />
      <path class="trim" d="M20 11h20M26 20h.1M34 20h.1" />
    </>
  ),
  12: (
    <>
      <path class="ink" d="M17 12q-6 10-3 20h32q3-10-3-20-3-7-13-7t-13 7z" />
      <path class="skin" d="M22 13q8-4 16 0v7q0 8-8 8t-8-8z" />
      <path class="ink" d="M7 45q3-14 15-17l8 7 8-7q12 3 15 17z" />
      <path class="trim" d="M20 9l3-7 7 5 7-5 3 7zM22 28l8 8 8-8M30 38a2 2 0 1 0 .1 0M26 19h.1M34 19h.1" />
    </>
  ),
  13: (
    <>
      <path class="ink" d="M5 45q2-15 17-18h16q15 3 17 18z" />
      <path class="skin" d="M21 12h18v8q0 7-9 7t-9-7z" />
      <path class="ink" d="M21 18q9 5 18 0 1 14-9 17-10-3-9-17z" />
      <path class="trim" d="M19 12V2l6 5 5-6 5 6 6-5v10zM12 45l5-14M48 45l-5-14M26 16h.1M34 16h.1M27 22h6" />
    </>
  ),
};

export function PlayingCard({ card, jam }: { card: Card; jam?: boolean }) {
  const pips = PIPS[card.r];
  return (
    <div class={`pc s${card.s}${card.e ? ` e-${card.e}` : ''}${jam ? ' jam' : ''}`}>
      <span class="ix"><b>{RANK_LABEL[card.r]}</b><SuitMark s={card.s} /></span>
      <span class="ix low"><b>{RANK_LABEL[card.r]}</b><SuitMark s={card.s} /></span>
      <div class="mid">
        {pips ? <div class="pips">{pips.map(([x, y], i) => <i key={i} class={y > 50 ? 'flip' : ''} style={{ left: `${x}%`, top: `${y}%` }}><SuitMark s={card.s} /></i>)}</div>
          : card.r === 14 ? <div class="ace"><SuitMark s={card.s} /></div>
          : <svg class="figure" viewBox="0 0 60 90" aria-hidden="true"><g>{FIGURE[card.r]}</g><g transform="rotate(180 30 45)">{FIGURE[card.r]}</g></svg>}
        <div class="big"><SuitMark s={card.s} /></div>
      </div>
      {card.e && <span class="tag">{ENH[card.e].name}</span>}
    </div>
  );
}

export function Neon({ art, tone }: { art: string; tone: string }) {
  const [a, b] = art.split('|');
  return (
    <svg class={`neon ${tone}`} viewBox="-3 -3 54 54" aria-hidden="true">
      <path class="n1" d={a} />
      {b && <path class="n2" d={b} />}
    </svg>
  );
}

export function Tile({ art, tone, name, ed, back }: { art: string; tone: string; name: string; ed?: Edition | undefined; back?: string }) {
  return (
    <div class={`tile ${tone}${ed ? ` ed-${ed}` : ''} ${back ?? ''}`}>
      <Neon art={art} tone={tone} />
      <span class="tname">{name}</span>
      {ed && <span class="tag">{EDITION[ed].name}</span>}
    </div>
  );
}
export const WildTile = ({ k, ed }: { k: WildId; ed?: Edition | undefined }) => <Tile art={WILD_ART[k]} tone={wildDef(k).rar} name={wildDef(k).name} ed={ed} />;

/** Name, kind and rules text of anything that can be sold or picked. */
export function describe(i: ShopItem, st: Game): { name: string; kind: string; desc: string; tile: ComponentChildren } {
  switch (i.kind) {
    case 'wild': {
      const d = wildDef(i.k);
      return {
        name: d.name, kind: `${d.rar[0]!.toUpperCase()}${d.rar.slice(1)} wild`,
        desc: d.desc(null, st) + (i.ed ? `. ${EDITION[i.ed].name}: ${EDITION[i.ed].desc}` : ''), tile: <WildTile k={i.k} ed={i.ed} />,
      };
    }
    case 'charm': return { name: CHARMS[i.k].name, kind: 'Charm', desc: CHARMS[i.k].desc, tile: <Tile art={CHARM_ART[i.k]} tone="charm" name={CHARMS[i.k].name} /> };
    case 'signal': {
      const h = HAND[i.k];
      return { name: h.name, kind: `Signal, ${SIGNAL_NAME[i.k]}`, desc: `Raises ${h.name} to level ${st.levels[i.k].lv + (st.upgrades.includes('tuner') ? 2 : 1)}. Each level adds +${h.upChips} Chips and +${h.upMult} Mult`, tile: <Tile art={SIGNAL_ART} tone="signal" name={h.name} /> };
    }
    case 'card': return { name: cardName(i.card), kind: 'Playing card', desc: i.card.e ? ENH[i.card.e].desc : 'Joins your deck', tile: <PlayingCard card={i.card} /> };
    case 'pack': {
      const p = PACKS[i.k];
      const what = { cards: 'playing cards', charms: 'charms, used at once', signals: 'signals, used at once', wilds: 'wilds' }[i.k];
      return { name: `${i.mega ? 'Big ' : ''}${p.name}`, kind: 'Pack', desc: `Choose ${i.mega ? 2 : 1} of ${p.show + (i.mega ? 2 : 0)} ${what}`, tile: <Tile art={PACK_ART[i.k]} tone="pack" name={`${i.mega ? 'Big ' : ''}${p.name}`} /> };
    }
    case 'upgrade': return { name: UPGRADES[i.k].name, kind: 'Upgrade, lasts all run', desc: UPGRADES[i.k].desc, tile: <Tile art={UPGRADE_ART[i.k]} tone="upgrade" name={UPGRADES[i.k].name} /> };
  }
}

export function StepLabel({ s, n }: { s: Step; n: number }) {
  const text = s.k === 'chips' ? `+${fmt(s.v)}` : s.k === 'mult' ? `+${fmtMult(s.v)} Mult` : s.k === 'times' ? `×${fmtMult(s.v)} Mult` : s.k === 'cash' ? `+$${s.v}`
    : s.k === 'again' ? 'Again' : s.k === 'jam' ? 'Jammed' : 'Shattered';
  return <span key={n} class={`pop p-${s.k}`}>{text}</span>;
}

/**
 * The hand and any cards being played share one container, so a played card glides
 * from the hand to the table instead of being redrawn there.
 */
export function Fan({ st }: { st: Game }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 360, cw: 96, ch: 134 });
  const drag = useRef<{ id: number; x: number; moved: boolean } | null>(null);
  const [dragX, setDragX] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const read = (): void => {
      const probe = el.querySelector<HTMLElement>('.probe')!;
      setSize({ w: el.clientWidth, h: el.clientHeight, cw: probe.offsetWidth, ch: probe.offsetHeight });
    };
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);

  const pb = S.play;
  const hand = S.order.filter((id) => st.hand.includes(id) && !pb?.cards.includes(id));
  const played = pb?.cards ?? [];
  const byId = new Map(st.deck.map((c) => [c.id, c]));
  const slot = (i: number, n: number, max: number): number => {
    const gap = Math.min(size.cw * max, (size.w - size.cw - 8) / Math.max(1, n - 1));
    return (i - (n - 1) / 2) * gap;
  };
  const at = (id: number): { x: number; y: number; r: number; z: number } => {
    const p = played.indexOf(id);
    if (p >= 0) return { x: slot(p, played.length, 1.1), y: -(size.h - size.ch) * 0.62 - (pb!.scoring.has(id) ? 14 : 0), r: 0, z: 50 + p };
    const i = hand.indexOf(id);
    const mid = (hand.length - 1) / 2;
    const off = hand.length > 1 ? (i - mid) / mid : 0;
    const up = S.sel.includes(id) ? size.ch * 0.2 : 0;
    return { x: slot(i, hand.length, 0.94), y: off * off * size.ch * 0.07 - up - size.ch * 0.08, r: off * 3.2, z: i };
  };

  const move = (e: PointerEvent): void => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 9) return;
    d.moved = true;
    const rect = box.current!.getBoundingClientRect();
    const x = e.clientX - rect.left - size.w / 2;
    setDragX(x);
    const n = hand.length;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(slot(i, n, 0.94) - x) < Math.abs(slot(best, n, 0.94) - x)) best = i;
    if (hand[best] !== d.id) {
      const next = hand.filter((id) => id !== d.id);
      next.splice(best, 0, d.id);
      S.order = next;
      S.sort = 'manual';
      bump();
    }
  };
  const nudge = (id: number, by: number): void => {
    const i = hand.indexOf(id);
    const j = i + by;
    if (j < 0 || j >= hand.length) return;
    const next = [...hand];
    [next[i], next[j]] = [next[j]!, next[i]!];
    S.order = next;
    S.sort = 'manual';
    bump();
  };

  return (
    <div class="fan" ref={box}>
      <div class="probe" aria-hidden="true" />
      {[...hand, ...played].map((id, tab) => {
        const card = byId.get(id);
        if (!card) return null;
        const p = at(id);
        const isPlayed = played.includes(id);
        const held = drag.current?.id === id && dragX !== null;
        const active = pb?.active && pb.active.t !== 'wild' && pb.active.id === id ? pb.active : null;
        const cls = ['slot', S.sel.includes(id) && 'on', isPlayed && 'played', isPlayed && !pb!.scoring.has(id) && 'idle', active && 'hit', held && 'held', pb?.shattered.has(id) && 'gone'].filter(Boolean).join(' ');
        return (
          <button
            key={id} type="button" class={cls} disabled={!!pb} aria-pressed={S.sel.includes(id)}
            aria-label={`${cardName(card)}${isJammed(st, card) ? ', jammed' : ''}`} title={card.e ? `${ENH[card.e].name}: ${ENH[card.e].desc}` : undefined}
            style={{ transform: `translate(${held ? dragX : p.x}px, ${p.y - (held ? 20 : 0)}px) rotate(${held ? 0 : p.r}deg)`, zIndex: held ? 99 : p.z, transitionDelay: isPlayed ? `${played.indexOf(id) * 35}ms` : '0ms', animationDelay: `${tab * 30}ms` }}
            onPointerDown={(e) => { if (e.button === 0) { drag.current = { id, x: e.clientX, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); } }}
            onPointerMove={move}
            onPointerUp={() => { const d = drag.current; drag.current = null; setDragX(null); if (d && !d.moved) toggleCard(id); }}
            onPointerCancel={() => { drag.current = null; setDragX(null); }}
            onClick={(e) => { if (e.detail === 0) toggleCard(id); /* keyboard only; pointer taps are handled above */ }}
            onKeyDown={(e) => { if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); nudge(id, e.key === 'ArrowLeft' ? -1 : 1); } }}
          >
            <PlayingCard card={card} jam={isJammed(st, card)} />
            {active && <StepLabel s={active} n={active.c + active.m} />}
          </button>
        );
      })}
    </div>
  );
}
