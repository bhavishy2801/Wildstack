import { useEffect, useState } from 'preact/hooks';
import { DECKS, DECK_IDS, ENH, ENH_IDS, EDITION, UPGRADES, type DeckId, type Edition } from '../../../shared/content.ts';
import { districtOf, handBase, type Game } from '../../../shared/engine.ts';
import { HAND, HANDS, RANK_LABEL, SUITS, cardChips, type Card, type HandId, type Suit } from '../../../shared/hands.ts';
import type { Me, Profile } from '../../../shared/protocol.ts';
import {
  S, SPEEDS, api, flushOutbox, goOffline, goOnline, loadDaily, quitToMenu, savedRun, set, setSettings, signIn, startRun, street, toast,
} from '../store.ts';
import type { TierChoice } from '../gfx/street.ts';
import type { Effects } from '../theme.ts';
import { fmt } from '../format.ts';
import { play } from '../audio.ts';
import { PlayingCard, SuitMark, Tilt, WildTile } from './cards.tsx';
import { Count, Rich } from './show.tsx';
import { Box, Row, Seg, Slider, Toggle, shut } from './window.tsx';
import { Avatar } from './online.tsx';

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
    <Box title="Who is playing?" suit={1}>
      <p class="intro">{why}</p>
      {S.google ? <><GoogleButton /><p class="note">Google shares your name and picture. We do not ask for your email.</p><p class="or"><span>or</span></p></> : <p class="note">Google sign-in is not set up on this server yet, so play as a guest.</p>}
      <NameForm label="Continue" done={done} />
    </Box>
  );
}

/** Turn of the colour wheel that gives each deck its own back. */
const DECK_HUE: Record<DeckId, number> = { midnight: 0, overtime: 62, gilded: -52, duotone: 132, backalley: -95 };
const DeckBack = ({ d }: { d: DeckId }) => <i class="dback" style={{ filter: `hue-rotate(${DECK_HUE[d]}deg)` }} aria-hidden="true" />;

function DeckPick() {
  const saved = savedRun();
  const [deck, setDeck] = useState<DeckId>('midnight');
  const at = DECK_IDS.indexOf(deck);
  const key = (e: KeyboardEvent): void => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = (at + d + DECK_IDS.length) % DECK_IDS.length;
    choose(DECK_IDS[i]!);
    (e.currentTarget as HTMLElement).querySelectorAll('button')[i]!.focus();
  };
  const choose = (d: DeckId): void => { if (d !== deck) { play('deal'); setDeck(d); } };
  return (
    <Box title="Choose a deck" suit={0} size="wide">
      <div class="decks" role="radiogroup" aria-label="Deck" onKeyDown={key}>
        {DECK_IDS.map((d, i) => (
          <button key={d} type="button" role="radio" aria-checked={deck === d} aria-label={`${DECKS[d].name}. ${DECKS[d].desc}`} tabIndex={deck === d ? 0 : -1} style={{ '--i': i, '--o': i - at }} onClick={() => choose(d)}><DeckBack d={d} /></button>
        ))}
      </div>
      <div class="plate" key={deck} aria-live="polite"><h3>{DECKS[deck].name}</h3><p><Rich text={DECKS[deck].desc} /></p></div>
      {saved && <p class="warn">Starting a new run replaces your saved run in district {districtOf(saved.st.round)}.</p>}
      <button type="button" class="btn go big stretch" onClick={() => startRun(deck)}>Start run</button>
    </Box>
  );
}

/** An example of each hand. Cards that do not score come after the bar. */
const EXAMPLE: Record<HandId, string> = {
  high: 'As|9d7c4h2s', pair: 'KsKh|8c5d3s', twopair: 'QhQc6d6s|2h', trips: '9s9h9d|Kc4s', straight: '5h6s7d8c9h', flush: 'AhJh8h6h3h', full: 'JsJhJc4d4s', quads: '7s7h7c7d|Ah', sflush: '8s9sTsJsQs',
  five: 'KsKhKcKdKs', fhouse: '9h9h9h5h5h', ffive: 'AsAsAsAsAs',
};
const RANKS = '..23456789TJQKA';
const readCard = (t: string): Pick<Card, 'r' | 's'> => ({ r: RANKS.indexOf(t[0]!) as Card['r'], s: 'shcd'.indexOf(t[1]!) as Suit });
const Mini = ({ c, dim, i = 0 }: { c: Pick<Card, 'r' | 's'>; dim?: boolean; i?: number }) => <span class={`mini s${c.s}${dim ? ' spent' : ''}`} style={{ '--i': i }}>{RANK_LABEL[c.r]}<SuitMark s={c.s} /></span>;
const readHand = (t: string): [Pick<Card, 'r' | 's'>[], number] => {
  const on = t.split('|')[0]!.length / 2;
  return [t.replace('|', '').match(/../g)!.map(readCard), on];
};

function HandRows({ st }: { st: Game | null }) {
  return (
    <ul class="handlist">
      {[...HANDS].reverse().filter((h) => !h.secret || (st && st.levels[h.id].n > 0)).map((h, i) => {
        const b = st ? handBase({ ...st, phase: 'shop' }, h.id) : { lv: 1, chips: h.chips, mult: h.mult };
        const [cards, on] = readHand(EXAMPLE[h.id]);
        return (
          <li key={h.id} style={{ '--i': i }}>
            <span class="hn"><b>{h.name}</b>{st && <small>Level {b.lv}, played {st.levels[h.id].n}</small>}</span>
            <span class="minis" aria-hidden="true">{cards.map((c, k) => <Mini key={k} c={c} dim={k >= on} i={k} />)}</span>
            <span class="sum"><b class="cbox">{fmt(b.chips)}</b><i>×</i><b class="cbox m">{fmt(b.mult)}</b></span>
          </li>
        );
      })}
    </ul>
  );
}

function Pile({ st }: { st: Game }) {
  const left = new Set(st.phase === 'play' ? st.draw : st.deck.map((c) => c.id));
  return (
    <Box title="Your deck" suit={0} size="wide">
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

/** A pair being scored, over and over. */
function Lesson() {
  const [cards, on] = readHand(EXAMPLE.pair);
  const chips = HAND.pair.chips + cards.slice(0, on).reduce((n, c) => n + cardChips(c.r), 0);
  return (
    <figure class="lesson">
      <div class="lcards" aria-hidden="true">{cards.map((c, i) => <div key={i} class={i < on ? 'lhit' : ''} style={{ '--i': i }}><PlayingCard card={{ id: 7100 + i, ...c } as Card} />{i < on && <em>+{cardChips(c.r)}</em>}</div>)}</div>
      <figcaption><span>Pair of Kings</span><b class="cbox">{chips}</b><i>×</i><b class="cbox m">{HAND.pair.mult}</b><i>=</i><b class="cbox t">{chips * HAND.pair.mult}</b></figcaption>
    </figure>
  );
}
const HELP = [['basics', 'Basics', 1], ['hands', 'Hands', 0], ['cards', 'Cards', 3], ['wilds', 'Wilds', 2], ['keys', 'Controls']] as const;
function Help() {
  const [tab, setTab] = useState<(typeof HELP)[number][0]>('basics');
  return (
    <Box title="How to play" suit={2} size="wide tall">
      <Seg tabs label="Help topics" value={tab} of={HELP} pick={setTab} />
      <div class="page" role="tabpanel" key={tab}>
        {tab === 'basics' && <>
          <Lesson />
          <ol class="steps">
            <li><b>Beat the score.</b> Each table asks for a score. You have 4 hands to reach it. Select 1 to 5 cards and play a poker hand.</li>
            <li><b>Chips times Mult.</b> A hand scores its <b class="chips">Chips</b> times its <b class="mult">Mult</b>. Each scoring card adds its rank to Chips. Face cards add 10 and Aces add 11.</li>
            <li><b>Throw away the rest.</b> Discard cards you do not want. You start with 3 discards a table.</li>
            <li><b>Get paid.</b> Clear the table for cash, then spend it at the night market. You earn <b class="k-cash">$1</b> interest for every $5 you keep, up to $5.</li>
            <li><b>Beat the bosses.</b> Every third table has a boss with its own rule. Clear 8 districts to win.</li>
          </ol>
        </>}
        {tab === 'hands' && <><p class="note">Strongest first. Bright cards score, dim cards do not.</p><HandRows st={null} /></>}
        {tab === 'cards' && <>
          <p class="intro">Charms change your cards. A card can wear one finish.</p>
          <ul class="finishes">{ENH_IDS.map((e, i) => <li key={e} style={{ '--i': i }}><Tilt><PlayingCard card={{ id: 7200 + i, r: ([14, 13, 12, 11, 10, 9, 8] as const)[i % 7]!, s: (i % 4) as Suit, e }} /></Tilt><p><Rich text={ENH[e].desc} /></p></li>)}</ul>
        </>}
        {tab === 'wilds' && <>
          <p class="intro">Wilds are the heart of your build. They trigger from left to right, so put +Mult before ×Mult.</p>
          <ul class="finishes eds">{(Object.keys(EDITION) as Edition[]).map((e, i) => <li key={e} style={{ '--i': i }}><Tilt><WildTile k={(['straycat', 'nighttrain', 'straycat'] as const)[i]!} ed={e} /></Tilt><p><b>{EDITION[e].name} edition</b><br /><Rich text={EDITION[e].desc} /></p></li>)}</ul>
          <p>Signals raise the level of a poker hand, so it starts with more Chips and Mult for the rest of the run.</p>
        </>}
        {tab === 'keys' && <dl class="keys">
          <div><dt><kbd>1</kbd> to <kbd>9</kbd></dt><dd>Select cards</dd></div>
          <div><dt><kbd>Enter</kbd></dt><dd>Play the hand</dd></div>
          <div><dt><kbd>D</kbd></dt><dd>Discard</dd></div>
          <div><dt><kbd>Space</kbd></dt><dd>Skip the scoring animation</dd></div>
          <div><dt><kbd>Shift</kbd> <kbd>←</kbd> <kbd>→</kbd></dt><dd>Move the focused card</dd></div>
          <div><dt>Mouse or finger</dt><dd>Tap to select, drag to reorder</dd></div>
        </dl>}
      </div>
    </Box>
  );
}

const PRESET = {
  low: { graphics: 'low', effects: 'low', screen: 'sharp' },
  medium: { graphics: 'medium', effects: 'medium', screen: 'soft' },
  high: { graphics: 'auto', effects: 'high', screen: 'soft' },
} as const;
const OPTS = [['sound', 'Sound', 1], ['picture', 'Picture', 3], ['comfort', 'Comfort', 2]] as const;
function Options() {
  const s = S.settings;
  const [tab, setTab] = useState<(typeof OPTS)[number][0]>('sound');
  const preset = (['low', 'medium', 'high'] as const).find((k) => PRESET[k].graphics === s.graphics && PRESET[k].effects === s.effects && PRESET[k].screen === s.screen);
  return (
    <Box title="Options" suit={3} size="wide tall">
      <Seg tabs label="Kinds of option" value={tab} of={OPTS} pick={setTab} />
      <div class="page" role="tabpanel" key={tab}>
        {tab === 'sound' && <>
          <div class="eq" aria-hidden="true" style={{ '--a': s.sound, '--b': s.ambience }}>{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ '--i': i, '--d': `${-((i * 37) % 23) / 10}s` }} />)}</div>
          <Slider label="Sound effects" value={s.sound} onInput={(sound) => setSettings({ sound })} onDone={() => play('chips')} />
          <Slider label="Music and rain" value={s.ambience} onInput={(ambience) => setSettings({ ambience })} />
        </>}
        {tab === 'picture' && <>
          <div class="demo" aria-hidden="true">{([['gilt', 13, 1], ['prism', 12, 2], ['chrome', 14, 0], ['live', 11, 3]] as const).map(([e, r, u], i) => <div key={e} style={{ '--i': i }}><Tilt><PlayingCard card={{ id: 7300 + i, r, s: u, e }} /></Tilt></div>)}</div>
          <Row label="Visual preset"><Seg label="Visual preset" value={preset} of={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} pick={(k) => setSettings(PRESET[k])} /></Row>
          <Row label="Scoring speed"><Seg label="Scoring speed" value={s.speed} of={SPEEDS.map((v) => [v, v === 0.7 ? 'Relaxed' : `${v}×`] as const)} pick={(speed) => setSettings({ speed })} /></Row>
          <Row label="Table background"><Seg label="Table background" value={s.backdrop} of={[['flow', 'Neon water'], ['street', 'Rainy street']]} pick={(backdrop) => setSettings({ backdrop })} /></Row>
          <Row label="Screen"><Seg label="Screen" value={s.screen} of={[['sharp', 'Sharp'], ['soft', 'Vignette'], ['tube', 'Old TV']]} pick={(screen) => setSettings({ screen })} /></Row>
          <Row label="Card effects"><Seg label="Card effects" value={s.effects} of={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] as readonly [Effects, string][]} pick={(effects) => setSettings({ effects })} /></Row>
          <Slider label="Background speed" value={s.pace} max={1.5} onInput={(pace) => setSettings({ pace })} />
          <label class="opt"><span>Background quality{street && s.graphics === 'auto' && <small>Now {street.stats().tier}</small>}</span>
            <select value={s.graphics} onChange={(e) => setSettings({ graphics: e.currentTarget.value as TierChoice })}>
              <option value="auto">Automatic</option><option value="ultra">Ultra</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="off">Off</option>
            </select>
          </label>
          <Toggle label="Performance figures" on={s.stats} set={(stats) => setSettings({ stats })} />
        </>}
        {tab === 'comfort' && <>
          <div class="demo plain" aria-hidden="true">{([0, 1, 2, 3] as Suit[]).map((u, i) => <div key={u} style={{ '--i': i }}><PlayingCard card={{ id: 7400 + i, r: 14, s: u }} /></div>)}</div>
          <Toggle label="High-contrast suits" note="Darker inks and bigger ranks" on={s.contrast} set={(contrast) => setSettings({ contrast })} />
          <Row label="Text size"><Seg label="Text size" value={s.text} of={[[1, '100%'], [1.25, '125%'], [1.5, '150%']]} pick={(text) => setSettings({ text })} /></Row>
          <Toggle label="Animation" on={s.motion} set={(motion) => setSettings({ motion })} />
          <Toggle label="Flashes and lightning" on={s.flashes} set={(flashes) => setSettings({ flashes })} />
          <Slider label="Screen shake" value={s.shake} onInput={(shake) => setSettings({ shake })} />
        </>}
      </div>
    </Box>
  );
}

/** Time until the next daily challenge, which starts at 00:00 UTC. */
function Countdown() {
  const left = (): number => 86_400_000 - (Date.now() % 86_400_000);
  const [ms, setMs] = useState(left);
  useEffect(() => {
    const t = setInterval(() => setMs((was) => { const now = left(); if (now > was) void loadDaily(); return now; }), 1000);
    return () => clearInterval(t);
  }, []);
  const n = Math.floor(ms / 1000);
  return <span class="clock" role="timer" aria-label="Time until the next challenge">{[n / 3600, (n / 60) % 60, n % 60].map((v, i) => <b key={i}>{String(Math.floor(v)).padStart(2, '0')}</b>)}</span>;
}

function DailyBox() {
  const [sure, setSure] = useState(false);
  useEffect(() => { void loadDaily(); }, []);
  const d = S.daily;
  return (
    <Box title="Daily challenge" suit={2} size="wide">
      {!d ? <p class="wait">Loading today's challenge</p> : <>
        <div class="today">
          <div class="stackd"><DeckBack d={d.deck} /></div>
          <div><h3>{DECKS[d.deck].name}</h3><p>Everyone plays the same run today, and your best attempt counts.</p><p class="next">Next challenge in <Countdown /></p></div>
        </div>
        {sure && <p class="warn" role="alert">This replaces your saved run. Press again to go ahead.</p>}
        <button type="button" class="btn go big stretch" onClick={() => { if (savedRun() && !sure) return setSure(true); startRun(d.deck, d); }}>{sure ? 'Replace it and play' : d.mine ? 'Try again' : 'Play today\'s run'}</button>
        {d.mine && <p class="best">Your best: <b>place {d.mine.place}</b>, district {districtOf(d.mine.round)}, {fmt(d.mine.total)} points</p>}
        {d.rows.length ? (
          <ol class="ranks" aria-label="Today's leaderboard">
            {d.rows.map((r, i) => <li key={i} class={r.you ? 'you' : ''} style={{ '--i': i }}><span class={`place p${i + 1}`}>{i + 1}</span><Avatar p={r} /><b>{r.name}</b><small>{r.won ? 'Won' : `District ${districtOf(r.round)}, table ${((r.round - 1) % 3) + 1}`}</small><strong>{fmt(r.total)}</strong></li>)}
          </ol>
        ) : <p class="note">Nobody has finished today's run yet. Yours could be the first name on the board.</p>}
      </>}
    </Box>
  );
}

/** A figure that rolls up from zero when it appears. */
function Roll({ v }: { v: number }) {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setTimeout(() => setN(v), 380); return () => clearTimeout(t); }, [v]);
  return <Count value={n} format={fmt} ms={900} />;
}
const Rate = ({ name, won, of }: { name: string; won: number; of: number }) => (
  <div class="rate"><span><b>{name}</b><small>{of ? `${won} won of ${of}` : 'No matches yet'}</small></span><i><i style={{ '--w': of ? won / of : 0 }} /></i></div>
);

function ProfileBox() {
  const [p, setP] = useState<Profile | null>(null);
  useEffect(() => { if (S.me) api<Profile>('/api/profile').then(setP, (e: Error) => toast(e.message, true)); }, []);
  if (!S.me) return <Join why="Keep your results and play against other people." done={shut} />;
  const out = async (path: string): Promise<void> => {
    try { await api(path, {}); if (S.screen === 'online') goOffline(); set({ me: null, dialog: null }); } catch (e) { toast((e as Error).message, true); }
  };
  if (S.dialog === 'delete') {
    return (
      <Box title="Delete your account?" suit={1}>
        <p>This removes your name, results and board entries from the server. It cannot be undone.</p>
        <div class="acts"><button type="button" class="btn red" onClick={() => out('/api/delete-account')}>Delete account</button><button type="button" class="btn quiet" onClick={shut}>Keep it</button></div>
      </Box>
    );
  }
  return (
    <Box title="Your profile" suit={1} size="wide">
      <div class="hero">
        <span class="ring"><Avatar p={S.me} /></span>
        <div><h3>{S.me.name}</h3><small>{S.me.guest ? 'Guest on this browser' : 'Signed in with Google'}</small></div>
        <span class="wm" aria-hidden="true"><SuitMark s={1} /></span>
      </div>
      <NameForm label="Save" done={() => toast('Name saved')} />
      <div class="stats" aria-busy={!p}>
        <div><small>Runs finished</small><b><Roll v={p?.runs ?? 0} /></b></div>
        <div><small>Runs won</small><b><Roll v={p?.wins ?? 0} /></b></div>
        <div><small>Best district</small><b>{p?.bestRound ? <Roll v={districtOf(p.bestRound)} /> : 'None'}</b></div>
        <div><small>Best hand</small><b><Roll v={p?.bestHand ?? 0} /></b></div>
      </div>
      <div class="rates"><Rate name="Versus" won={p?.versusWon ?? 0} of={p?.versusPlayed ?? 0} /><Rate name="Co-op" won={p?.coopWon ?? 0} of={p?.coopPlayed ?? 0} /></div>
      {S.me.guest && S.google && <div class="keep"><p>Sign in to keep your results on every device.</p><GoogleButton /></div>}
      <div class="acts end"><button type="button" class="btn quiet" onClick={() => out('/api/logout')}>Sign out</button><button type="button" class="btn quiet" onClick={() => set({ dialog: 'delete' })}>Delete account</button></div>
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
      <Box title="Run info" suit={3} size="wide">
        <HandRows st={st} />
        <h3>Upgrades</h3>
        {st.upgrades.length ? <dl class="defs">{st.upgrades.map((u) => <div key={u}><dt>{UPGRADES[u].name}</dt><dd>{UPGRADES[u].desc}</dd></div>)}</dl> : <p class="note">None yet. The night market sells one in each district.</p>}
        <p class="note">{DECKS[st.deckId].name}: {DECKS[st.deckId].desc}{S.run && !S.run.day ? `. Seed ${S.run.seed}` : ''}</p>
      </Box>
    ) : null;
    case 'quit': return (
      <Box title="Leave the table?" suit={0}>
        <p>Your run is saved on this device. You can continue it from the menu.</p>
        <div class="acts"><button type="button" class="btn go" onClick={() => quitToMenu()}>Save and exit</button><button type="button" class="btn quiet" onClick={() => quitToMenu(true)}>Abandon run</button></div>
      </Box>
    );
    case 'leave': return (
      <Box title="Leave this match?" suit={1}>
        <p>You will be out of the match and cannot come back to it.</p>
        <div class="acts"><button type="button" class="btn red" onClick={goOffline}>Leave match</button><button type="button" class="btn quiet" onClick={shut}>Stay</button></div>
      </Box>
    );
  }
}
