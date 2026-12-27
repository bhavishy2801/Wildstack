import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { DECKS, DECK_IDS, ENH, ENH_IDS, EDITION, UPGRADES, type DeckId, type Edition } from '../../../shared/content.ts';
import { districtOf, handBase, type Game } from '../../../shared/engine.ts';
import { HANDS, RANK_LABEL, SUITS, type Suit } from '../../../shared/hands.ts';
import type { Me, Profile } from '../../../shared/protocol.ts';
import {
  S, SPEEDS, api, flushOutbox, goOffline, goOnline, loadDaily, quitToMenu, savedRun, set, setSettings, signIn, startRun, street, toast,
} from '../store.ts';
import type { TierChoice } from '../gfx/street.ts';
import type { Effects } from '../theme.ts';
import { fmt } from '../format.ts';
import { SuitMark } from './cards.tsx';
import { Avatar } from './online.tsx';

const shut = (): void => set({ dialog: null });

function Box({ title, children, wide }: { title: string; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} class={`panel${wide ? ' wide' : ''}`} aria-label={title} onCancel={(e) => { e.preventDefault(); shut(); }} onClick={(e) => { if (e.target === ref.current) shut(); }}>
      <div class="dbody">
        <header><h2>{title}</h2><button type="button" class="btn quiet" onClick={shut}>Close</button></header>
        {children}
      </div>
    </dialog>
  );
}

/** Google's multi-colour mark, as its sign-in branding rules require. */
export const GoogleButton = () => (
  <button type="button" class="google" onClick={signIn}>
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
    Sign in with Google
  </button>
);

function NameForm({ done, label }: { done: () => void; label: string }) {
  const [name, setName] = useState(S.me?.name ?? '');
  const [busy, setBusy] = useState(false);
  const go = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api<{ me: Me }>(S.me ? '/api/name' : '/api/guest', { name });
      set({ me: r.me });
      void flushOutbox();
      done();
    } catch (err) { toast((err as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <form class="join" onSubmit={go}>
      <label for="name">{S.me ? 'Player name' : 'Play as a guest'}</label>
      <input id="name" value={name} maxLength={16} autocomplete="nickname" placeholder="Your name" onInput={(e) => setName(e.currentTarget.value)} />
      <button type="submit" class="btn go" disabled={!name.trim() || busy}>{label}</button>
    </form>
  );
}

function Join({ why, done }: { why: string; done: () => void }) {
  return (
    <Box title="Who is playing?">
      <p>{why}</p>
      {S.google ? <><GoogleButton /><p class="note">Google shares your name and picture. We do not ask for your email.</p></> : <p class="note">Google sign-in is not set up on this server yet, so play as a guest.</p>}
      <NameForm label="Continue" done={done} />
    </Box>
  );
}

function DeckPick() {
  const saved = savedRun();
  const [deck, setDeck] = useState<DeckId>('midnight');
  return (
    <Box title="Choose a deck">
      <div class="modes" role="radiogroup" aria-label="Deck">
        {DECK_IDS.map((d) => <button key={d} type="button" role="radio" aria-checked={deck === d} class="mode" onClick={() => setDeck(d)}><b>{DECKS[d].name}</b><span>{DECKS[d].desc}</span></button>)}
      </div>
      {saved && <p class="warn">Starting a new run replaces your saved run in district {districtOf(saved.st.round)}.</p>}
      <button type="button" class="btn go big" onClick={() => startRun(deck)}>Start run</button>
    </Box>
  );
}

function HandTable({ st }: { st: Game | null }) {
  return (
    <table>
      <thead><tr><th>Hand</th><th>Level</th><th>Chips</th><th>Mult</th>{st && <th>Played</th>}</tr></thead>
      <tbody>
        {[...HANDS].reverse().filter((h) => !h.secret || (st && st.levels[h.id].n > 0)).map((h) => {
          const b = st ? handBase({ ...st, phase: 'shop' }, h.id) : { lv: 1, chips: h.chips, mult: h.mult };
          return <tr key={h.id}><td>{h.name}</td><td>{b.lv}</td><td class="chips">{fmt(b.chips)}</td><td class="mult">{fmt(b.mult)}</td>{st && <td>{st.levels[h.id].n}</td>}</tr>;
        })}
      </tbody>
    </table>
  );
}

function Pile({ st }: { st: Game }) {
  const left = new Set(st.phase === 'play' ? st.draw : st.deck.map((c) => c.id));
  return (
    <Box title="Your deck" wide>
      <p class="note">{st.phase === 'play' ? 'Bright cards are still in the deck. Dim cards are drawn or used.' : `${st.deck.length} cards.`}</p>
      <div class="pilegrid">
        {([0, 1, 2, 3] as Suit[]).map((s) => {
          const row = st.deck.filter((c) => c.s === s).sort((a, b) => b.r - a.r || a.id - b.id);
          return (
            <section key={s}>
              <h3 class={`s${s}`}><SuitMark s={s} /> {SUITS[s]} <small>{row.filter((c) => left.has(c.id)).length}</small></h3>
              <div class="minis">{row.map((c) => <span key={c.id} class={`mini s${s}${left.has(c.id) ? '' : ' spent'}${c.e ? ` e-${c.e}` : ''}`} title={c.e ? ENH[c.e].name : undefined}>{RANK_LABEL[c.r]}</span>)}</div>
            </section>
          );
        })}
      </div>
    </Box>
  );
}

function Help() {
  return (
    <Box title="How to play" wide>
      <ol class="steps">
        <li>Each table asks for a score. You have 4 hands to reach it. Select 1 to 5 cards and play a poker hand.</li>
        <li>A hand scores its <b class="chips">Chips</b> times its <b class="mult">Mult</b>. Each scoring card adds its rank to Chips. Face cards add 10 and Aces add 11.</li>
        <li>Discard cards you do not want. You start with 3 discards a table.</li>
        <li>Clear the table to get paid, then spend it at the night market. You earn $1 interest for every $5 you keep, up to $5.</li>
        <li>Wilds are the heart of your build. They trigger from left to right, so put +Mult before ×Mult.</li>
        <li>Charms change your cards. Signals raise the level of a poker hand.</li>
        <li>Every third table has a boss with its own rule. Clear 8 districts to win.</li>
      </ol>
      <h3>Poker hands</h3><HandTable st={null} />
      <h3>Card finishes</h3><dl class="defs">{ENH_IDS.map((e) => <div key={e}><dt>{ENH[e].name}</dt><dd>{ENH[e].desc}</dd></div>)}</dl>
      <h3>Wild editions</h3><dl class="defs">{(Object.keys(EDITION) as Edition[]).map((e) => <div key={e}><dt>{EDITION[e].name}</dt><dd>{EDITION[e].desc}</dd></div>)}</dl>
      <h3>Keyboard</h3><p>1 to 9 select cards, Enter plays, D discards, Space skips the scoring animation. Drag a card to reorder your hand, or focus it and press Shift with an arrow key.</p>
    </Box>
  );
}

const PRESET = {
  low: { graphics: 'low', effects: 'low', screen: 'sharp' },
  medium: { graphics: 'medium', effects: 'medium', screen: 'soft' },
  high: { graphics: 'auto', effects: 'high', screen: 'soft' },
} as const;
function Options() {
  const s = S.settings;
  const preset = (['low', 'medium', 'high'] as const).find((k) => PRESET[k].graphics === s.graphics && PRESET[k].effects === s.effects && PRESET[k].screen === s.screen);
  const slider = (label: string, key: 'sound' | 'ambience' | 'shake' | 'pace', max = 1) => (
    <label class="opt"><span>{label}</span><input type="range" min="0" max={max} step="0.05" value={s[key]} onInput={(e) => setSettings({ [key]: Number(e.currentTarget.value) })} /></label>
  );
  const check = (label: string, key: 'motion' | 'flashes' | 'stats' | 'contrast') => (
    <label class="opt"><span>{label}</span><input type="checkbox" checked={s[key]} onChange={(e) => setSettings({ [key]: e.currentTarget.checked })} /></label>
  );
  return (
    <Box title="Options">
      <h3>Sound</h3>
      {slider('Sound effects', 'sound')}
      {slider('Music and rain', 'ambience')}
      <h3>Picture</h3>
      <label class="opt"><span>Scoring speed</span><select value={String(s.speed)} onChange={(e) => setSettings({ speed: Number(e.currentTarget.value) })}>{SPEEDS.map((v) => <option key={v} value={String(v)}>{v === 0.7 ? 'Relaxed' : `${v}×`}</option>)}</select></label>
      <div class="opt" role="group" aria-label="Visual preset"><span>Visual preset</span><span class="acts">
        {(['low', 'medium', 'high'] as const).map((k) => <button key={k} type="button" class="btn sm" aria-pressed={preset === k} onClick={() => setSettings(PRESET[k])}>{k[0]!.toUpperCase() + k.slice(1)}</button>)}
      </span></div>
      <label class="opt"><span>Table background</span><select value={s.backdrop} onChange={(e) => setSettings({ backdrop: e.currentTarget.value as typeof s.backdrop })}><option value="flow">Neon water</option><option value="street">Rainy street</option></select></label>
      {slider('Background speed', 'pace', 1.5)}
      <label class="opt"><span>Card and particle effects</span><select value={s.effects} onChange={(e) => setSettings({ effects: e.currentTarget.value as Effects })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
      <label class="opt"><span>Screen</span><select value={s.screen} onChange={(e) => setSettings({ screen: e.currentTarget.value as typeof s.screen })}><option value="sharp">Sharp</option><option value="soft">Soft vignette</option><option value="tube">Old tube TV</option></select></label>
      <label class="opt"><span>Background quality{street && s.graphics === 'auto' ? ` (now ${street.stats().tier})` : ''}</span>
        <select value={s.graphics} onChange={(e) => setSettings({ graphics: e.currentTarget.value as TierChoice })}>
          <option value="auto">Automatic</option><option value="ultra">Ultra</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="off">Off</option>
        </select>
      </label>
      <h3>Comfort</h3>
      {check('Animation', 'motion')}
      {slider('Screen shake', 'shake')}
      {check('Flashes and lightning', 'flashes')}
      {check('High-contrast suits', 'contrast')}
      <label class="opt"><span>Text size</span><select value={String(s.text)} onChange={(e) => setSettings({ text: Number(e.currentTarget.value) })}><option value="1">100%</option><option value="1.25">125%</option><option value="1.5">150%</option></select></label>
      {check('Show performance figures', 'stats')}
    </Box>
  );
}

function DailyBox() {
  useEffect(() => { void loadDaily(); }, []);
  const d = S.daily;
  return (
    <Box title="Daily challenge">
      {!d ? <p>Loading today's challenge</p> : <>
        <p>Everyone plays the same run today with the {DECKS[d.deck].name}. Your best attempt counts. New challenge at 00:00 UTC.</p>
        <button type="button" class="btn go big" onClick={() => { const s = savedRun(); if (s && !confirm('This replaces your saved run. Continue?')) return; startRun(d.deck, d); }}>{d.mine ? 'Try again' : 'Play today\'s run'}</button>
        {d.mine && <p>Your best: place {d.mine.place}, district {districtOf(d.mine.round)}, {fmt(d.mine.total)} points.</p>}
        {d.rows.length ? (
          <table>
            <thead><tr><th>#</th><th>Player</th><th>Reached</th><th>Total score</th></tr></thead>
            <tbody>{d.rows.map((r, i) => <tr key={i} class={r.you ? 'you' : ''}><td>{i + 1}</td><td><Avatar p={r} /> {r.name}</td><td>{r.won ? 'Won' : `District ${districtOf(r.round)}, table ${((r.round - 1) % 3) + 1}`}</td><td>{fmt(r.total)}</td></tr>)}</tbody>
          </table>
        ) : <p class="note">Nobody has finished today's run yet.</p>}
      </>}
    </Box>
  );
}

function ProfileBox() {
  const [p, setP] = useState<Profile | null>(null);
  useEffect(() => { if (S.me) api<Profile>('/api/profile').then(setP, (e: Error) => toast(e.message, true)); }, []);
  if (!S.me) return <Join why="Keep your results and play against other people." done={shut} />;
  const out = async (path: string): Promise<void> => {
    try { await api(path, {}); if (S.screen === 'online') goOffline(); set({ me: null, dialog: null }); } catch (e) { toast((e as Error).message, true); }
  };
  if (S.dialog === 'delete') {
    return (
      <Box title="Delete your account?">
        <p>This removes your name, results and board entries from the server. It cannot be undone.</p>
        <div class="acts"><button type="button" class="btn red" onClick={() => out('/api/delete-account')}>Delete account</button><button type="button" class="btn quiet" onClick={shut}>Keep it</button></div>
      </Box>
    );
  }
  return (
    <Box title={S.me.name}>
      <NameForm label="Save" done={() => toast('Name saved')} />
      {p && <dl class="defs">
        <div><dt>Runs finished</dt><dd>{p.runs}</dd></div><div><dt>Runs won</dt><dd>{p.wins}</dd></div>
        <div><dt>Furthest</dt><dd>{p.bestRound ? `District ${districtOf(p.bestRound)}` : 'None yet'}</dd></div><div><dt>Best hand</dt><dd>{fmt(p.bestHand)}</dd></div>
        <div><dt>Versus</dt><dd>{p.versusWon} won of {p.versusPlayed}</dd></div><div><dt>Co-op</dt><dd>{p.coopWon} won of {p.coopPlayed}</dd></div>
      </dl>}
      {S.me.guest && (S.google ? <><p>You are a guest on this browser. Sign in to keep your results everywhere.</p><GoogleButton /></> : <p class="note">You are a guest on this browser.</p>)}
      <div class="acts"><button type="button" class="btn quiet" onClick={() => out('/api/logout')}>Sign out</button><button type="button" class="btn quiet" onClick={() => set({ dialog: 'delete' })}>Delete account</button></div>
    </Box>
  );
}

export function Dialogs() {
  const d = S.dialog;
  const st = S.st;
  if (d === null) return null;
  if (typeof d === 'object') {
    return d.name === 'online' ? <Join key="j" why="Pick a name so other players know who you are." done={goOnline} />
      : <Join key="s" why="Pick a name to save this run." done={shut} />;
  }
  switch (d) {
    case 'deck': return <DeckPick />;
    case 'help': return <Help />;
    case 'options': return <Options />;
    case 'daily': return <DailyBox />;
    case 'profile': case 'delete': return <ProfileBox key={d} />;
    case 'pile': return st ? <Pile st={st} /> : null;
    case 'info': return st ? (
      <Box title="Run info">
        <HandTable st={st} />
        <h3>Upgrades</h3>
        {st.upgrades.length ? <dl class="defs">{st.upgrades.map((u) => <div key={u}><dt>{UPGRADES[u].name}</dt><dd>{UPGRADES[u].desc}</dd></div>)}</dl> : <p class="note">None yet. The night market sells one in each district.</p>}
        <p class="note">{DECKS[st.deckId].name}: {DECKS[st.deckId].desc}{S.run && !S.run.day ? `. Seed ${S.run.seed}` : ''}</p>
      </Box>
    ) : null;
    case 'quit': return (
      <Box title="Leave the table?">
        <p>Your run is saved on this device. You can continue it from the menu.</p>
        <div class="acts"><button type="button" class="btn go" onClick={() => quitToMenu()}>Save and exit</button><button type="button" class="btn quiet" onClick={() => quitToMenu(true)}>Abandon run</button></div>
      </Box>
    );
    case 'leave': return (
      <Box title="Leave this match?">
        <p>You will be out of the match and cannot come back to it.</p>
        <div class="acts"><button type="button" class="btn red" onClick={goOffline}>Leave match</button><button type="button" class="btn quiet" onClick={shut}>Stay</button></div>
      </Box>
    );
  }
}
