import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CHARMS, EDITION, ENH, PACKS, SIGNAL_NAME, UPGRADES, type Edition } from '../../../shared/content.ts';
import { isJammed, type Game, type ShopItem, type Step } from '../../../shared/engine.ts';
import { HAND, RANK_LABEL, type Card, type Suit } from '../../../shared/hands.ts';
import { wildDef, type WildId } from '../../../shared/wilds.ts';
import { S, bump, toggleCard } from '../store.ts';
import { cardName, fmt, fmtMult } from '../format.ts';
import { MOTION, SPRING, look } from '../theme.ts';
import { Body, tilts } from '../fx/body.ts';
import { prepareBurn } from '../fx/burn.ts';
import { Spring, onFrame, stepSize, steps } from '../fx/spring.ts';
import { addShine } from '../fx/shine.ts';
import type { MaterialName } from '../fx/materials.ts';
import { ACE_RAYS, FIGURE, PIPS, SUIT_PATH } from '../cardart.ts';
import { CHARM_ART, PACK_ART, SIGNAL_ART, UPGRADE_ART, WILD_ART } from '../icons.ts';

export const SuitMark = ({ s }: { s: Suit }) => <svg viewBox="0 0 24 24" class="suit" aria-hidden="true"><path d={SUIT_PATH[s]} /></svg>;


/** A live material behind the ink of a card. */
export function Shine({ kind, seed = 0 }: { kind: MaterialName; seed?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => addShine(ref.current!, kind, seed), [kind, seed]);
  return <canvas ref={ref} class="shine" aria-hidden="true" />;
}

/** Leans anything towards the pointer, for tiles that are not part of the hand. */
export function Tilt({ children, class: cls = '' }: { children: ComponentChildren; class?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = useRef<((x: number, y: number, on: boolean) => void) | null>(null);
  useEffect(() => {
    const el = ref.current!;
    const x = new Spring(0, SPRING.tilt);
    const y = new Spring(0, SPRING.tilt);
    const s = new Spring(1, SPRING.scale);
    const lean = { x: 0, y: 0 };
    tilts.set(el, lean);
    let stop: (() => void) | null = null;
    const frame = (): void => {
      for (let i = 0; i < steps; i++) { x.step(stepSize); y.step(stepSize); s.step(stepSize); }
      const done = x.resting && y.resting && s.resting && s.to === 1;
      if (done) { x.snap(); y.snap(); s.snap(); stop?.(); stop = null; }
      lean.x = y.x / MOTION.hoverTilt;
      lean.y = x.x / MOTION.hoverTilt;
      el.style.transform = done ? '' : `perspective(${MOTION.perspective}px) rotateX(${x.x.toFixed(2)}deg) rotateY(${y.x.toFixed(2)}deg) scale(${s.x.toFixed(3)})`;
    };
    move.current = (px, py, on) => {
      if (!look.motion) return;
      x.to = on ? -py * MOTION.hoverTilt * 1.2 : 0;
      y.to = on ? px * MOTION.hoverTilt * 1.2 : 0;
      s.to = on ? 1.05 : 1;
      stop ??= onFrame(frame);
    };
    return () => { stop?.(); };
  }, []);
  const at = (e: PointerEvent): void => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    move.current?.(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1, true);
  };
  return <div class={`tilt ${cls}`} onPointerMove={at} onPointerLeave={() => move.current?.(0, 0, false)}><div class="body" ref={ref}>{children}</div></div>;
}

export function PlayingCard({ card, jam }: { card: Card; jam?: boolean }) {
  const pips = PIPS[card.r];
  return (
    <div class={`pc s${card.s}${card.e ? ` e-${card.e}` : ''}${jam ? ' jam' : ''}`}>
      {card.e && <Shine kind={card.e} seed={card.id % 17} />}
      <span class="ix"><b>{RANK_LABEL[card.r]}</b><SuitMark s={card.s} /></span>
      <span class="ix low"><b>{RANK_LABEL[card.r]}</b><SuitMark s={card.s} /></span>
      <div class="mid">
        {pips ? <div class="pips">{pips.map(([x, y], i) => <i key={i} class={y > 50 ? 'flip' : ''} style={{ left: `${x}%`, top: `${y}%` }}><SuitMark s={card.s} /></i>)}</div>
          : card.r === 14 ? <div class="ace"><svg viewBox="0 0 60 60" aria-hidden="true"><path d={ACE_RAYS} /><circle cx="30" cy="30" r="21" /><circle cx="30" cy="30" r="24.500" /></svg><SuitMark s={card.s} /></div>
          : <svg class="figure" viewBox="0 0 60 90" aria-hidden="true"><g>{FIGURE[card.r]!.map(([c, d], i) => <path key={i} class={c} d={d} />)}</g><g transform="rotate(180 30 45)">{FIGURE[card.r]!.map(([c, d], i) => <path key={i} class={c} d={d} />)}</g></svg>}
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
      {ed && <Shine kind={ed} seed={name.length} />}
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

type Bye = { card: Card; at: number; burnt: boolean };
const EXIT_MS = MOTION.leave * 1000;

/**
 * The hand and any cards being played share one container, so a played card glides from the hand to the table
 * instead of being redrawn there. Buttons move to their place at once; a `Body` inside each one springs after it.
 */
export function Fan({ st, show }: { st: Game; show: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 360, cw: 96, ch: 134 });
  const [held, setHeld] = useState<number | null>(null);
  const drag = useRef<{ id: number; px: number; py: number; ox: number; oy: number; moved: boolean } | null>(null);
  const hover = useRef<number | null>(null);
  const bodies = useRef(new Map<number, Body>());
  const slots = useRef(new Map<number, HTMLElement>());
  const seen = useRef(new Map<number, Card>());
  const bye = useRef(new Map<number, Bye>());
  const [, again] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!;
    const read = (): void => {
      const probe = el.querySelector<HTMLElement>('.probe')!;
      setSize({ w: el.clientWidth, h: el.clientHeight, cw: probe.offsetWidth, ch: probe.offsetHeight });
    };
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    const idle = setTimeout(prepareBurn, 1200);
    return () => { ro.disconnect(); clearTimeout(idle); for (const b of bodies.current.values()) b.free(); bodies.current.clear(); };
  }, []);

  const pb = S.play;
  const byId = new Map(st.deck.map((c) => [c.id, c]));
  const hand = show ? S.order.filter((id) => st.hand.includes(id) && !pb?.cards.includes(id) && byId.has(id)) : [];
  const played = (pb?.cards ?? []).filter((id) => byId.has(id));
  const here = [...hand, ...played];

  // Cards that were here on the last draw and are not any more leave with a flourish.
  for (const [id, card] of seen.current) {
    if (here.includes(id)) continue;
    if (look.motion && !bye.current.has(id) && slots.current.has(id)) bye.current.set(id, { card, at: performance.now(), burnt: slots.current.get(id)!.classList.contains('gone') });
    seen.current.delete(id);
  }
  for (const id of here) { seen.current.set(id, byId.get(id)!); bye.current.delete(id); }
  const leaving = [...bye.current].filter(([, b]) => performance.now() - b.at < EXIT_MS + 60);

  const slot = (i: number, n: number, max: number): number => {
    const gap = Math.min(size.cw * max, (size.w - size.cw - 8) / Math.max(1, n - 1));
    return (i - (n - 1) / 2) * gap;
  };
  const rise = Math.min(MOTION.selectRise, size.ch * 0.24);
  const at = (id: number): { x: number; y: number; r: number; z: number } => {
    const p = played.indexOf(id);
    if (p >= 0) return { x: slot(p, played.length, 1.12), y: -(size.h - size.ch) * 0.56 - (pb!.part !== 'gather' && pb!.scoring.has(id) ? 14 : 0), r: 0, z: 50 + p };
    const i = hand.indexOf(id);
    const mid = (hand.length - 1) / 2;
    const off = hand.length > 1 ? (i - mid) / mid : 0;
    const bow = Math.min(1, hand.length / 6);
    return { x: slot(i, hand.length, 0.94), y: off * off * size.ch * 0.1 * bow - (S.sel.includes(id) ? rise : 0) - size.ch * 0.1, r: off * 5 * bow, z: i };
  };

  /** Point every body at its place. Runs after each draw and whenever the pointer moves to another card. */
  const aim = (): void => {
    const over = hover.current === null ? -1 : hand.indexOf(hover.current);
    for (const id of here) {
      const b = bodies.current.get(id);
      if (!b) continue;
      const p = at(id);
      b.lx = p.x;
      b.ly = p.y;
      if (b.held) continue;
      const i = hand.indexOf(id);
      const mine = i >= 0 && i === over && !pb;
      const part = i >= 0 && over >= 0 && i !== over ? Math.sign(i - over) * MOTION.spread / Math.abs(i - over) : 0;
      const on = S.sel.includes(id);
      const scoring = !!pb?.scoring.has(id);
      b.hovered = mine;
      b.x.to = p.x + part;
      b.y.to = p.y - (mine ? MOTION.hoverRise : 0);
      b.r.to = mine ? p.r * 0.3 : p.r;
      b.s.to = mine ? MOTION.hoverScale : i < 0 ? (scoring ? 1.06 : 0.94) : 1;
      b.lift.to = mine ? 1 : on ? 0.8 : i < 0 ? 0.5 : 0;
      if (!mine) { b.rx.to = 0; b.ry.to = 0; }
    }
  };
  useLayoutEffect(() => {
    const el = box.current!;
    let fresh = 0;
    for (const id of here) {
      const node = slots.current.get(id);
      if (!node || bodies.current.has(id)) continue;
      const b = new Body(id, node);
      bodies.current.set(id, b);
      const p = at(id);
      b.x.snap(p.x);
      b.y.snap(p.y);
      const pile = document.querySelector('.back')?.getBoundingClientRect();
      const mat = el.getBoundingClientRect();
      if (pile) b.dealFrom(pile.left + pile.width / 2 - mat.left - size.w / 2, pile.top + pile.height / 2 - mat.top - size.h + size.ch / 2, fresh++ * MOTION.dealGap);
    }
    let out = 0;
    for (const [id, x] of bye.current) {
      const b = bodies.current.get(id);
      if (!b || b.leaving) continue;
      b.leaving = true;
      b.hovered = b.held = false;
      if (x.burnt) continue;
      // Swept off to the right, one after another.
      const wait = out++ * MOTION.discardGap * 1000;
      setTimeout(() => { b.x.to = size.w * 0.5 + size.cw * 2.4; b.y.to = b.y.x - size.ch * 0.7; b.r.to = 46; b.s.to = 0.7; b.x.v = 260; b.y.v = -340; }, wait);
      setTimeout(() => { bye.current.delete(id); again((n) => n + 1); }, EXIT_MS + 70);
    }
    for (const [id, x] of bye.current) if (x.burnt) bye.current.delete(id);
    for (const [id, b] of bodies.current) if (!here.includes(id) && !bye.current.has(id)) { b.free(); bodies.current.delete(id); }
    aim();
  });

  const lean = (id: number, e: PointerEvent): void => {
    const b = bodies.current.get(id);
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (!b || pb) return;
    b.ry.to = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)) * MOTION.hoverTilt;
    b.rx.to = -Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1)) * MOTION.hoverTilt;
  };
  const point = (id: number | null): void => { if (hover.current !== id) { hover.current = id; aim(); } };
  const move = (id: number, e: PointerEvent): void => {
    const d = drag.current;
    if (!d) { point(id); lean(id, e); return; }
    if (d.id !== id) return;
    const b = bodies.current.get(id);
    if (!b) return;
    if (!d.moved) {
      lean(id, e);
      if (Math.hypot(e.clientX - d.px, e.clientY - d.py) < 9) return;
      d.moved = true;
      b.held = true;
      b.x.use(SPRING.drag);
      b.y.use(SPRING.drag);
      b.rx.to = b.ry.to = b.r.to = 0;
      b.s.to = 1.12;
      b.lift.to = 1.7;
      setHeld(id);
    }
    const x = d.ox + e.clientX - d.px;
    b.x.to = x;
    b.y.to = d.oy + e.clientY - d.py;
    const n = hand.length;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(slot(i, n, 0.94) - x) < Math.abs(slot(best, n, 0.94) - x)) best = i;
    if (hand.includes(id) && hand[best] !== id) {
      const next = hand.filter((q) => q !== id);
      next.splice(best, 0, id);
      S.order = next;
      S.sort = 'manual';
      bump();
    }
  };
  const drop = (id: number, tap: boolean): void => {
    const d = drag.current;
    drag.current = null;
    const b = bodies.current.get(id);
    if (b) { b.held = false; b.x.use(SPRING.position); b.y.use(SPRING.position); }
    setHeld(null);
    aim();
    if (tap && d && !d.moved) toggleCard(id);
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
  const hold = (id: number) => (el: HTMLElement | null): void => { if (el) slots.current.set(id, el); else slots.current.delete(id); };
  const face = (card: Card) => (
    <>
      <span class="shade" />
      <span class="body"><PlayingCard card={card} jam={isJammed(st, card)} /><span class="cardback" /><span class="glosswrap"><span class="gloss" /></span></span>
    </>
  );

  return (
    <div class="fan" ref={box}>
      <div class="probe" aria-hidden="true" />
      {here.map((id) => {
        const card = byId.get(id)!;
        const p = at(id);
        const isPlayed = played.includes(id);
        const active = pb?.active && pb.active.t !== 'wild' && pb.active.id === id ? pb.active : null;
        const cls = ['slot', S.sel.includes(id) && 'on', isPlayed && 'played', isPlayed && !pb!.scoring.has(id) && 'idle', active && 'hit', held === id && 'held', pb?.shattered.has(id) && 'gone'].filter(Boolean).join(' ');
        return (
          <button
            key={id} ref={hold(id)} type="button" class={cls} data-cid={id} disabled={!!pb} aria-pressed={S.sel.includes(id)}
            aria-label={`${cardName(card)}${isJammed(st, card) ? ', jammed' : ''}`} title={card.e ? `${ENH[card.e].name}: ${ENH[card.e].desc}` : undefined}
            style={{ transform: `translate(${p.x}px, ${p.y}px)`, zIndex: held === id ? 99 : p.z }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const b = bodies.current.get(id);
              drag.current = { id, px: e.clientX, py: e.clientY, ox: b?.x.x ?? p.x, oy: b?.y.x ?? p.y, moved: false };
              if (b) b.s.to = MOTION.pressScale;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => move(id, e)}
            onPointerUp={(e) => { if (e.pointerType !== 'mouse') hover.current = null; drop(id, true); }}
            onPointerCancel={() => { hover.current = null; drop(id, false); }}
            onPointerLeave={() => { if (!drag.current && hover.current === id) point(null); }}
            onClick={(e) => { if (e.detail === 0) toggleCard(id); /* keyboard only; pointer taps are handled above */ }}
            onKeyDown={(e) => { if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); nudge(id, e.key === 'ArrowLeft' ? -1 : 1); } }}
          >
            {face(card)}
            {active && <StepLabel s={active} n={active.c + active.m} />}
          </button>
        );
      })}
      {leaving.map(([id, b]) => <div key={id} ref={hold(id)} class="slot bye" aria-hidden="true" style={{ zIndex: 45, transform: `translate(${bodies.current.get(id)?.lx ?? 0}px, ${bodies.current.get(id)?.ly ?? 0}px)` }}>{face(b.card)}</div>)}
    </div>
  );
}
