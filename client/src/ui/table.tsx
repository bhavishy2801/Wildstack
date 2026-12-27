import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BOSSES, CHARMS, EDITION, ENH, TABLES, TIPS } from '../../../shared/content.ts';
import {
  FINAL_ROUND, canPay, districtOf, handBase, isBossRound, isOff, pocketSlots, rerollCost, rulesOf, sellValue, slotOf, targetFor, wildSlots,
  type Game, type Pocket, type ShopItem, type Wild,
} from '../../../shared/engine.ts';
import { HAND, evaluate } from '../../../shared/hands.ts';
import { wildDef } from '../../../shared/wilds.ts';
import { S, bossOf, bump, doAction, quitToMenu, savedRun, selected, set, skipPlayback, sortHand } from '../store.ts';
import { fit, fmt, fmtMult, handName, money } from '../format.ts';
import { CHARM_ART, PACK_ART, SIGNAL_ART } from '../icons.ts';
import { look, tierOf } from '../theme.ts';
import { revealFx } from '../fx/stage.ts';
import { play } from '../audio.ts';
import { Fan, Neon, StepLabel, Tile, Tilt, WildTile, describe } from './cards.tsx';
import { Count, PACK_MS, Rich, beat } from './show.tsx';
import { RoundResultPanel, Standings } from './online.tsx';

const Stat = ({ label, value, cls, fx }: { label: string; value: ComponentChildren; cls?: string; fx?: string }) => (
  <div class={`stat ${cls ?? ''}`} data-fx={fx}><span>{label}</span><b>{value}</b></div>
);

function Rail({ st }: { st: Game }) {
  const pb = S.play;
  const picks = selected();
  const online = st.mode !== 'solo';
  const team = S.room?.team;
  const res = !pb && st.phase === 'play' && picks.length ? evaluate(picks.map((id) => st.deck.find((c) => c.id === id)!), rulesOf(st)) : null;
  const base = res ? handBase(st, res.type) : null;
  const hand = pb?.hand ?? res?.type;
  const chips = pb ? pb.chips : (base?.chips ?? 0);
  const mult = pb ? pb.mult : (base?.mult ?? 0);
  const score = pb?.part === 'bank' ? pb.base + (pb.total ?? 0) : st.score;
  const slot = slotOf(st.round);
  const boss = slot === 2 ? bossOf(st) : null;
  const inRound = st.phase === 'play' || st.phase === 'wait' || !!pb;
  const goal = online ? (team?.target ?? 0) : st.target;
  const have = team ? Math.max(team.score, score) : score;
  return (
    <aside class="rail panel">
      <header class={boss ? 'where boss' : 'where'}>
        <small>District {districtOf(st.round)}, table {slot + 1} of 3</small>
        <h2>{boss ? boss.name : TABLES[slot].name}</h2>
        {boss && <p><Rich text={boss.desc} /></p>}
      </header>
      {st.mode !== 'versus' && inRound && (
        <div class="goal">
          <Stat label={team ? 'Team target' : 'Target'} value={fmt(goal)} />
          <div class={`bar${have >= goal && goal > 0 ? ' full' : ''}`} role="progressbar" aria-label="Progress to target" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, have / (goal || 1)) * 100)}>
            <i style={{ width: `${Math.min(100, (have / (goal || 1)) * 100)}%` }} />
          </div>
        </div>
      )}
      {inRound && <Stat label={team ? 'Your score' : 'Score'} value={<Count value={score} format={fmt} ms={420} />} cls="score" fx="score" />}
      {inRound && <div class="hand" aria-live="off">
        <div class="hname">{pb?.blocked ? pb.blocked : hand ? <>{HAND[hand].name} <small>level {pb?.lv ?? base!.lv}</small></> : <small>{st.phase === 'play' ? 'Select up to 5 cards' : ' '}</small>}</div>
        <div class={`calc${pb && (pb.part === 'clash' || pb.part === 'total') ? ' spent' : ''}`}>
          <b class="chips" data-fx="chips" style={fit(fmt(chips))}><Count value={chips} format={fmt} ms={140} /></b><i>×</i>
          <b class="mult" data-fx="mult" style={fit(Number.isInteger(mult) ? fmt(mult) : `${fmt(mult)}.00`)}><Count value={mult} format={fmtMult} ms={140} /></b>
        </div>
        <div class="calcl"><span>Chips</span><span>Mult</span></div>
      </div>}
      <div class="trio">
        {inRound && <Stat label="Hands" value={pb ? st.hands - 1 : st.hands} cls="hands" />}
        {inRound && <Stat label="Discards" value={st.discards} cls="discards" />}
        <Stat label="Money" value={<Count value={st.money} format={money} />} cls="cash" fx="cash" />
      </div>
      <nav>
        <button type="button" class="btn quiet" onClick={() => set({ dialog: 'info' })}>Run info</button>
        <button type="button" class="btn quiet" onClick={() => set({ dialog: 'options' })}>Options</button>
        <button type="button" class="btn quiet" onClick={() => (S.screen === 'gallery' ? quitToMenu() : set({ dialog: online ? 'leave' : 'quit' }))}>{online ? 'Leave' : 'Menu'}</button>
      </nav>
    </aside>
  );
}

const canArrange = (st: Game): boolean => ['select', 'play', 'shop', 'pack'].includes(st.phase) && !S.play;

function Owned({ st, id, name, body, children, actions, off, label }: {
  st: Game; id: number; name: string; body: string; children: ComponentChildren; actions: ComponentChildren; off?: boolean; label: string;
}) {
  const open = S.focus === id;
  const tip = useRef<HTMLDivElement>(null);
  // Keep the description inside the window, whichever tile it hangs from.
  const fit = (): void => { requestAnimationFrame(() => {
    const el = tip.current;
    if (!el) return;
    el.style.setProperty('--nudge', '0px');
    const r = el.getBoundingClientRect();
    if (r.width) el.style.setProperty('--nudge', `${Math.round(Math.max(8 - r.left, Math.min(0, innerWidth - 8 - r.right)))}px`);
  }); };
  const active = S.play?.active?.t === 'wild' && S.play.active.id === id ? S.play.active : null;
  return (
    <div class={`owned${open ? ' open' : ''}${active ? ' hit' : ''}${off ? ' off' : ''}`} data-own={id} onPointerEnter={fit} onFocusCapture={fit}>
      <button type="button" class="face" aria-expanded={open} aria-label={`${label}: ${name}. ${body}`} onClick={() => { set({ focus: open ? null : id }); fit(); }}><Tilt>{children}</Tilt></button>
      {active && <StepLabel s={active} n={active.c + active.m} />}
      <div class="tip panel" ref={tip}>
        <strong>{name}</strong>
        <p><Rich text={body} /></p>
        {off && <p class="warn">Switched off by the boss</p>}
        {open && canArrange(st) && <div class="acts">{actions}</div>}
      </div>
    </div>
  );
}

function Shelf({ st }: { st: Game }) {
  const wild = (w: Wild, i: number) => {
    const d = wildDef(w.k);
    return (
      <Owned
        key={w.id} st={st} id={w.id} name={d.name} label="Wild" off={isOff(st, w.id)}
        body={d.desc(w, st) + (w.ed ? `. ${EDITION[w.ed].name}: ${EDITION[w.ed].desc}` : '')}
        actions={<>
          <button type="button" class="btn sm" disabled={i === 0} onClick={() => doAction({ a: 'move', i: w.id, to: i - 1 })} aria-label="Move left">←</button>
          <button type="button" class="btn sm" disabled={i === st.wilds.length - 1} onClick={() => doAction({ a: 'move', i: w.id, to: i + 1 })} aria-label="Move right">→</button>
          <button type="button" class="btn sm cash" onClick={() => doAction({ a: 'sell', i: w.id })}>Sell ${sellValue(w)}</button>
        </>}
      ><WildTile k={w.k} ed={w.ed} /></Owned>
    );
  };
  const pocket = (p: Pocket) => {
    const item: ShopItem = p.kind === 'charm' ? { id: p.id, cost: 0, kind: 'charm', k: p.k } : { id: p.id, cost: 0, kind: 'signal', k: p.k };
    const d = describe(item, st);
    return (
      <Owned
        key={p.id} st={st} id={p.id} name={d.name} body={d.desc} label={p.kind === 'charm' ? 'Charm' : 'Signal'}
        actions={<>
          <button type="button" class="btn sm go" onClick={() => doAction({ a: 'use', i: p.id, c: p.kind === 'charm' && CHARMS[p.k].sel[1] > 0 ? selected() : [] })}>Use</button>
          <button type="button" class="btn sm cash" onClick={() => doAction({ a: 'sell', i: p.id })}>Sell $1</button>
        </>}
      ><Tile art={p.kind === 'charm' ? CHARM_ART[p.k] : SIGNAL_ART} tone={p.kind} name={d.name} /></Owned>
    );
  };
  const empty = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => <div key={`e${i}`} class="empty" />);
  return (
    <div class="shelf">
      <section class="wilds" aria-label="Your wilds">
        <div class="row">{st.wilds.map(wild)}{empty(wildSlots(st) - st.wilds.length)}</div>
        <small>Wilds {st.wilds.length}/{wildSlots(st)}</small>
      </section>
      <section class="pockets" aria-label="Your pockets">
        <div class="row">{st.pocket.map(pocket)}{empty(pocketSlots(st) - st.pocket.length)}</div>
        <small>Pockets {st.pocket.length}/{pocketSlots(st)}</small>
      </section>
      <section class="pile">
        <button type="button" class="back" onClick={() => set({ dialog: 'pile' })} aria-label={`Deck: ${st.phase === 'play' ? st.draw.length : st.deck.length} cards. Open deck view`}><i /></button>
        <small>Deck {st.phase === 'play' || st.phase === 'wait' ? `${st.draw.length}/${st.deck.length}` : st.deck.length}</small>
      </section>
    </div>
  );
}

function Controls({ st }: { st: Game }) {
  const n = S.sel.length;
  const finish = n ? st.deck.find((c) => c.id === S.sel[n - 1])?.e : undefined;
  if (S.play) return <div class="controls"><button type="button" class="btn quiet" onClick={skipPlayback}>Skip animation</button></div>;
  return (
    <div class="controls">
      <div class="sorts" role="group" aria-label="Sort hand">
        <button type="button" class="btn quiet" aria-pressed={S.sort === 'rank'} onClick={() => { sortHand('rank'); bump(); }}>By rank</button>
        <button type="button" class="btn quiet" aria-pressed={S.sort === 'suit'} onClick={() => { sortHand('suit'); bump(); }}>By suit</button>
      </div>
      {st.phase === 'play' && <>
        <button type="button" class="btn go big" disabled={!n || S.waiting} onClick={() => doAction({ a: 'play', c: selected() })}>Play hand</button>
        <button type="button" class="btn red big" disabled={!n || !st.discards || S.waiting} onClick={() => doAction({ a: 'discard', c: selected() })}>Discard</button>
        {st.mode === 'versus' && <button type="button" class="btn quiet" title="Keep your score and earn $1 for each hand you did not use" disabled={S.waiting} onClick={() => doAction({ a: 'stand' })}>Stand</button>}
      </>}
      <p class="hint">{finish ? `${ENH[finish].name}: ${ENH[finish].desc}` : ''}</p>
    </div>
  );
}

function Select({ st }: { st: Game }) {
  const first = st.round - slotOf(st.round);
  return (
    <div class="tables">
      {TABLES.map((t, i) => {
        const round = first + i;
        const now = round === st.round;
        const past = round < st.round;
        const boss = i === 2 ? BOSSES[st.boss] : null;
        return (
          <article key={i} class={`tcard panel${now ? ' now' : ''}${past ? ' past' : ''}${boss ? ' boss' : ''}`} style={{ '--i': i }}>
            <small>{past ? 'Done' : now ? 'Next up' : 'Later'}</small>
            <h3>{boss ? boss.name : t.name}</h3>
            {boss && <p class="rule"><Rich text={boss.desc} /></p>}
            <p class="need">Score at least<b>{fmt(targetFor(round, st.boss))}</b></p>
            <p class="pay">Pays ${t.pay}</p>
            {now && <button type="button" class="btn go big" onClick={() => doAction({ a: 'start' })}>Sit down</button>}
            {now && !boss && (
              <button type="button" class="btn quiet skip" onClick={() => doAction({ a: 'skip' })}>
                <b>Skip this table</b><span>No shop. {TIPS[st.tip]}</span>
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
}

function Receipt({ st }: { st: Game }) {
  const total = st.cash.reduce((n, l) => n + l.amount, 0);
  const won = st.phase === 'won';
  return (
    <div class="receipt panel">
      {won ? <><h2 class="glow">You beat The House</h2><p>All 8 districts cleared with the {handName(st)} as your best hand, worth {fmt(st.stats.best)}.</p></>
        : <h2>Table cleared</h2>}
      <dl>{st.cash.map((l, i) => <div key={i} style={{ animationDelay: `${i * 90}ms` }}><dt>{l.label}</dt><dd>${l.amount}</dd></div>)}</dl>
      {won ? (
        <div class="acts">
          <button type="button" class="btn go big" onClick={() => doAction({ a: 'endless' })}>Keep playing</button>
          <button type="button" class="btn quiet" onClick={() => quitToMenu(true)}>Finish run</button>
        </div>
      ) : <button type="button" class="btn go big" onClick={() => doAction({ a: 'collect' })}>Collect ${total}</button>}
    </div>
  );
}

function Goods({ item, st, verb, act, disabled, i = 0 }: { i?: number; item: ShopItem; st: Game; verb: string; act: () => void; disabled: boolean }) {
  const d = describe(item, st);
  return (
    <article class="goods" style={{ '--i': i }}>
      <Tilt>{d.tile}</Tilt>
      <div class="about"><strong>{d.name}</strong><small>{d.kind}</small><p><Rich text={d.desc} /></p></div>
      <button type="button" class="btn go" disabled={disabled} aria-label={`${verb} ${d.name}`} onClick={act}>{verb}</button>
    </article>
  );
}

function Shop({ st }: { st: Game }) {
  const shop = st.shop!;
  const buy = (i: ShopItem, n: number) => (
    <Goods key={i.id} i={n} item={i} st={st} verb={i.cost ? `Buy $${i.cost}` : 'Take it'} disabled={!canPay(st, i.cost) || S.waiting} act={() => doAction({ a: 'buy', i: i.id })} />
  );
  const shelf = shop.items.filter((i) => i.kind !== 'pack' && i.kind !== 'upgrade');
  const rest = shop.items.filter((i) => i.kind === 'pack' || i.kind === 'upgrade');
  return (
    <div class="shop panel">
      <header>
        <h2>Night market</h2>
        <span class="purse">{money(st.money)}</span>
        <button type="button" class="btn quiet" disabled={!canPay(st, rerollCost(st)) || S.waiting} onClick={() => doAction({ a: 'reroll' })}>Reroll ${rerollCost(st)}</button>
        <button type="button" class="btn go" disabled={S.waiting} onClick={() => doAction({ a: 'next' })}>{st.mode === 'solo' ? 'Next table' : 'Ready'}</button>
      </header>
      <div class="stock">{shelf.map(buy)}{!shelf.length && <p class="none">Shelf is empty. Reroll for new stock.</p>}</div>
      <h3>Packs and upgrades</h3>
      <div class="stock">{rest.map(buy)}{!rest.length && <p class="none">Sold out until the next table.</p>}</div>
    </div>
  );
}

function Pack({ st }: { st: Game }) {
  const p = st.pack!;
  const [open, setOpen] = useState(!look.motion);
  const tear = useRef<() => void>(() => {});
  useEffect(() => {
    if (open) return;
    play('open');
    let done = false;
    tear.current = () => { if (!done) { done = true; revealFx(); setOpen(true); } };
    const t = setTimeout(() => tear.current(), beat(PACK_MS));
    return () => { done = true; clearTimeout(t); };
  }, []);
  if (!open) return (
    <button type="button" class="packopen" aria-label="Open the pack now" onClick={() => tear.current()}>
      <span class="half top"><span class="wrap"><Neon art={PACK_ART[p.kind]} tone="pack" /></span></span>
      <span class="half"><span class="wrap"><Neon art={PACK_ART[p.kind]} tone="pack" /></span></span>
    </button>
  );
  return (
    <div class="shop pack panel">
      <header>
        <h2>Choose {p.picks}</h2>
        {p.kind === 'charms' && <span class="note">Select cards from your hand below first, if the charm needs them</span>}
        <button type="button" class="btn quiet" disabled={S.waiting} onClick={() => doAction({ a: 'skippack' })}>Skip</button>
      </header>
      <div class="stock">
        {p.items.map((i, n) => (
          <Goods
            key={i.id} i={n} item={i} st={st} disabled={S.waiting} verb={i.kind === 'charm' || i.kind === 'signal' ? 'Use' : 'Take it'}
            act={() => doAction({ a: 'pick', i: i.id, c: i.kind === 'charm' && CHARMS[i.k].sel[1] > 0 ? selected() : [] })}
          />
        ))}
      </div>
    </div>
  );
}

function Over({ st }: { st: Game }) {
  const daily = S.run?.day;
  return (
    <div class="receipt panel over">
      <h2>{st.won ? 'Endless run over' : 'Out of hands'}</h2>
      <p>{fmt(st.score)} of {fmt(st.target)} at {isBossRound(st) ? bossOf(st).name : TABLES[slotOf(st.round)].name}, district {districtOf(st.round)}.</p>
      <dl>
        <div><dt>Tables cleared</dt><dd>{st.stats.cleared}</dd></div>
        <div><dt>Best hand</dt><dd>{handName(st)}, {fmt(st.stats.best)}</dd></div>
        <div><dt>Total score</dt><dd>{fmt(st.stats.total)}</dd></div>
        {!daily && <div><dt>Seed</dt><dd>{S.run?.seed}</dd></div>}
      </dl>
      {!S.me && <button type="button" class="btn quiet" onClick={() => set({ dialog: { name: 'submit' } })}>{daily ? 'Put this on the daily board' : 'Save this to a profile'}</button>}
      <div class="acts">
        {daily ? <button type="button" class="btn go big" onClick={() => set({ dialog: 'daily' })}>See the board</button>
          : <button type="button" class="btn go big" onClick={() => set({ dialog: 'deck' })}>New run</button>}
        <button type="button" class="btn quiet" onClick={() => quitToMenu(savedRun() === null)}>Menu</button>
      </div>
    </div>
  );
}

export function Table({ st }: { st: Game }) {
  const online = st.mode !== 'solo';
  const me = S.room?.players.find((p) => p.you);
  const out = online && !!me && !me.alive;
  const withHand = !!S.play || !out && (st.phase === 'play' || st.phase === 'wait' || (st.phase === 'pack' && st.hand.length > 0));
  return (
    <main class={`table ph-${st.phase}${online ? ' online' : ''}`}>
      <h1 class="sr">Wildstack, {st.round > FINAL_ROUND ? 'endless' : `round ${st.round}`}</h1>
      <Rail st={st} />
      <section class="board">
        <Shelf st={st} />
        <div class="felt">
          {st.phase === 'select' && <Select st={st} />}
          {(st.phase === 'cashout' || st.phase === 'won') && <Receipt st={st} />}
          {st.phase === 'shop' && <Shop st={st} />}
          {st.phase === 'pack' && <Pack st={st} />}
          {st.phase === 'over' && <Over st={st} />}
          {out && !S.play && <p class="banner panel">You are out in place {me.place}. Stay to watch the scores, or leave the match</p>}
          {!out && st.phase === 'wait' && !S.play && S.room?.phase === 'play' && <p class="banner panel">Your round is done. Waiting for the others</p>}
          {st.phase === 'ready' && <p class="banner panel">Ready. Waiting for the others to finish shopping</p>}
          {online && S.showResult && !S.play && <RoundResultPanel />}
          <Fan st={st} show={withHand} />
          {S.play && (S.play.part === 'steps' || S.play.part === 'clash') && (S.play.hand || S.play.blocked) && (
            <div class={`callout ${S.play.part}`}><div class={`slam${S.play.blocked ? ' no' : ''}`}>{S.play.blocked ?? HAND[S.play.hand!].name}</div></div>
          )}
          {S.play?.part === 'total' && S.play.total! > 0 && <div class="callout"><div class={`bigtotal t${tierOf(S.play.ratio)}`}><Count value={S.play.total!} format={fmt} /></div></div>}
        </div>
        {(st.phase === 'play' || (st.phase === 'pack' && st.hand.length > 0) || S.play) && <Controls st={st} />}
      </section>
      {online && <Standings />}
    </main>
  );
}
