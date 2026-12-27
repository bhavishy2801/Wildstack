import { render } from 'preact';
import { useEffect, useLayoutEffect, useReducer, useState } from 'preact/hooks';
import '@fontsource/tilt-neon/400.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles.css';
import { districtOf } from '../../shared/engine.ts';
import { S, doAction, goOnline, hadSeat, initStreet, loadMe, resumeRun, savedRun, selected, set, setMood, skipPlayback, street, subscribe, toast, toggleCard } from './store.ts';
import { Table } from './ui/table.tsx';
import { Avatar, MatchOver, NetBanner, OnlineHome } from './ui/online.tsx';
import { Dialogs, GoogleButton } from './ui/dialogs.tsx';

function Home() {
  const saved = savedRun();
  return (
    <main class="home">
      <header class="account">
        {S.me ? <button type="button" class="btn quiet me" onClick={() => set({ dialog: 'profile' })}><Avatar p={S.me} />{S.me.name}</button>
          : S.loaded && (S.google ? <GoogleButton /> : <button type="button" class="btn quiet" onClick={() => set({ dialog: 'profile' })}>Choose a name</button>)}
      </header>
      <h1 class="logo"><span>Wild</span><span>stack</span></h1>
      <p class="tagline">Poker hands, bent rules, one long wet night.</p>
      <nav aria-label="Main menu">
        {saved && <button type="button" class="btn go big" onClick={resumeRun}>Continue <small>District {districtOf(saved.st.round)}{saved.run.day ? ', daily' : ''}</small></button>}
        <button type="button" class={`btn big${saved ? '' : ' go'}`} onClick={() => set({ dialog: 'deck' })}>New run</button>
        <button type="button" class="btn big" onClick={goOnline}>Play online</button>
        <button type="button" class="btn big" onClick={() => set({ dialog: 'daily' })}>Daily challenge</button>
        <div class="pair">
          <button type="button" class="btn quiet" onClick={() => set({ dialog: 'help' })}>How to play</button>
          <button type="button" class="btn quiet" onClick={() => set({ dialog: 'options' })}>Options</button>
        </div>
      </nav>
    </main>
  );
}

function Perf() {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const t = setInterval(() => tick(0), 500); return () => clearInterval(t); }, []);
  const s = street?.stats();
  if (!s) return null;
  return <pre class="perf">{`${s.tier}  ${s.width}x${s.height}\n${s.fps.toFixed(0)} fps  GPU ${s.gpuMs === null ? 'n/a' : `${s.gpuMs.toFixed(2)} ms`}\ntargets ${s.targetsMb.toFixed(1)} MB`}</pre>;
}

function App() {
  const [, force] = useState(0);
  // A layout effect runs during the first render, so no update can arrive before we listen for it.
  useLayoutEffect(() => subscribe(() => force((n) => n + 1)), []);
  return (
    <>
      {S.screen === 'home' ? <Home /> : S.screen === 'online' && (!S.room || S.room.phase === 'lobby' || !S.st) ? <OnlineHome /> : S.st && <Table st={S.st} />}
      {S.screen === 'online' && S.room?.phase === 'over' && !S.play && <MatchOver r={S.room} />}
      <NetBanner />
      <div class="toasts" role="status">{S.toasts.map((t) => <p key={t.id} class={`panel${t.bad ? ' bad' : ''}`}>{t.text}</p>)}</div>
      <Dialogs />
      {S.settings.stats && <Perf />}
    </>
  );
}

addEventListener('keydown', (e) => {
  const el = e.target as HTMLElement;
  if (!S.st || S.dialog || S.showResult || e.ctrlKey || e.metaKey || e.altKey || el.closest('input,select,textarea,dialog')) return;
  if (S.play) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); skipPlayback(); } return; }
  if (S.st.phase !== 'play' && S.st.phase !== 'pack') return;
  if (/^[1-9]$/.test(e.key)) { const id = S.order[Number(e.key) - 1]; if (id !== undefined) toggleCard(id); return; }
  if (S.st.phase !== 'play') return;
  // Enter on a focused button should press that button, except for cards, which use Space.
  const onControl = el.closest('button') && !el.closest('.slot');
  if (e.key === 'Enter' && !onControl && S.sel.length) { e.preventDefault(); doAction({ a: 'play', c: selected() }); }
  if (e.key.toLowerCase() === 'd' && S.sel.length) doAction({ a: 'discard', c: selected() });
  if (e.key === 'Escape') set({ sel: [], focus: null });
});
addEventListener('pointerdown', (e) => { if (S.focus !== null && !(e.target as HTMLElement).closest('.owned,.slot,.controls')) set({ focus: null }); });

const query = new URLSearchParams(location.search);
const signin = query.get('signin');
const code = query.get('room') ?? sessionStorage.getItem('wildstack.join');
sessionStorage.removeItem('wildstack.join');
if (query.size) history.replaceState(null, '', '/');
if (code && /^[A-Za-z0-9]{5}$/.test(code)) S.joinCode = code.toUpperCase();

initStreet(document.querySelector<HTMLCanvasElement>('#street')!);
setMood();
render(<App />, document.querySelector('#app')!);
void loadMe().then(() => {
  if (signin === 'failed') toast('Google sign-in did not work. Please try again', true);
  if (signin === 'cancelled') toast('Sign-in was cancelled');
  if (signin === 'off') toast('Google sign-in is not set up on this server', true);
  if (signin === 'ok' && S.me) toast(`Signed in as ${S.me.name}`);
  if (S.joinCode || (S.me && hadSeat())) goOnline();
});
