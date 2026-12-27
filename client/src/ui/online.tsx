import { useEffect, useState } from 'preact/hooks';
import { Head, glow } from './window.tsx';
import { DECKS, DECK_IDS } from '../../../shared/content.ts';
import { COOP_ROUNDS, EMOTES, type OnlineMode, type RoomPlayer, type RoomView } from '../../../shared/protocol.ts';
import { S, connect, goOffline, sendNet, set, toast } from '../store.ts';
import { clock, fmt } from '../format.ts';

const MODES: Record<OnlineMode, { name: string; desc: string }> = {
  versus: { name: 'Versus', desc: 'Same cards, same shops. The lowest score each round loses a life, or the lowest two with 5 or more players. Last one standing wins.' },
  coop: { name: 'Co-op', desc: `Add your scores together to beat a shared target. The team has 2 lives and ${COOP_ROUNDS} rounds to survive.` },
};

function useClock(): string | null {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t); }, []);
  return S.deadline === null ? null : clock(S.deadline - Date.now());
}

const Avatar = ({ p }: { p: { name: string; avatar: string | null } }) => (
  <span class="avatar" aria-hidden="true">{p.avatar ? <img src={p.avatar} alt="" referrerpolicy="no-referrer" /> : [...p.name][0]?.toUpperCase()}</span>
);
export { Avatar };

const Lives = ({ n, of }: { n: number; of: number }) => (
  <span class="lives" role="img" aria-label={`${n} of ${of} lives`}>{Array.from({ length: of }, (_, i) => <i key={i} class={i < n ? 'on' : ''} />)}</span>
);

function Emotes() {
  const [open, setOpen] = useState(false);
  return (
    <div class="emotes">
      <button type="button" class="btn quiet" aria-expanded={open} onClick={() => setOpen(!open)}>Say something</button>
      {open && <div class="menu panel">{EMOTES.map((e, i) => <button key={e} type="button" onClick={() => { sendNet({ t: 'emote', e: i }); setOpen(false); }}>{e}</button>)}</div>}
    </div>
  );
}
const Bubble = ({ pid }: { pid: number }) => {
  const e = S.emotes.get(pid);
  return e ? <span class="bubble" key={e.id}>{EMOTES[e.e]}</span> : null;
};

const status = (r: RoomView, p: RoomPlayer): string =>
  !p.alive ? `Out, place ${p.place}` : !p.online ? 'Reconnecting' : r.phase === 'shop' ? (p.done ? 'Ready' : 'Shopping') : p.done ? 'Done' : `${p.hands} hand${p.hands === 1 ? '' : 's'} left`;

export function Standings() {
  const time = useClock();
  const r = S.room;
  if (!r) return null;
  const rows = [...r.players].sort((a, b) => Number(b.alive) - Number(a.alive) || (a.alive ? b.score - a.score : (a.place ?? 9) - (b.place ?? 9)));
  return (
    <aside class="standings panel" aria-label="Players">
      <header>
        <h2>{r.phase === 'shop' ? 'Shop closes in' : r.phase === 'over' ? 'Final result' : 'Round ends in'}</h2>
        {time && r.phase !== 'over' && <b class={S.deadline! - Date.now() < 15_000 ? 'time low' : 'time'}>{time}</b>}
      </header>
      {r.team && <p class="team">Team lives <Lives n={r.team.lives} of={2} /></p>}
      <ol>
        {rows.map((p) => (
          <li key={p.pid} class={`${p.you ? 'you' : ''} ${p.alive ? '' : 'dead'}`}>
            <Avatar p={p} />
            <span class="who"><b>{p.name}</b><small>{status(r, p)}</small></span>
            <span class="pts"><b>{fmt(p.score)}</b>{r.mode === 'versus' && <Lives n={p.lives} of={r.lives} />}</span>
            <Bubble pid={p.pid} />
          </li>
        ))}
      </ol>
      <Emotes />
    </aside>
  );
}

export function RoundResultPanel() {
  const r = S.room;
  const last = r?.last;
  if (!r || !last) return null;
  const name = (pid: number): string => { const p = r.players.find((q) => q.pid === pid); return p ? (p.you ? 'You' : p.name) : 'Left'; };
  return (
    <div class="veil">
      <div class="receipt win tone3" role="dialog" aria-label="Round result">
        <h2>{last.team ? (last.team.passed ? 'Target beaten' : 'The team loses a life') : `Round ${last.round} result`}</h2>
        {last.team && <p>{fmt(last.team.score)} of {fmt(last.team.target)}</p>}
        <dl>
          {last.rows.map((x) => (
            <div key={x.pid} class={x.lost ? 'lost' : ''}>
              <dt>{name(x.pid)}{x.out ? ' (out)' : x.lost ? ' (lost a life)' : ''}</dt><dd>{fmt(x.score)}</dd>
            </div>
          ))}
        </dl>
        <button type="button" class="btn go big" onClick={() => set({ showResult: false })}>Continue</button>
      </div>
    </div>
  );
}

function Entry() {
  const [mode, setMode] = useState<OnlineMode>('versus');
  const [code, setCode] = useState('');
  const off = S.net !== 'on';
  return (
    <div class="lobby win tone1" onPointerMove={glow}>
      <Head level={1} title="Play online" suit={1}><button type="button" class="btn quiet" onClick={goOffline}>Back</button></Head>
      <div class="modes" role="radiogroup" aria-label="Game mode">
        {(Object.keys(MODES) as OnlineMode[]).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} class="mode" onClick={() => setMode(m)}><b>{MODES[m].name}</b><span>{MODES[m].desc}</span></button>
        ))}
      </div>
      <div class="acts">
        <button type="button" class="btn go big" disabled={off} onClick={() => sendNet({ t: 'quick', mode })}>Find players</button>
        <button type="button" class="btn big" disabled={off} onClick={() => sendNet({ t: 'create', mode })}>Create private room</button>
      </div>
      <form class="join" onSubmit={(e) => { e.preventDefault(); if (code.trim()) sendNet({ t: 'join', code }); }}>
        <label for="code">Have a room code?</label>
        <input id="code" value={code} maxLength={5} autocomplete="off" autocapitalize="characters" spellcheck={false} placeholder="ABCDE" onInput={(e) => setCode(e.currentTarget.value.toUpperCase())} />
        <button type="submit" class="btn" disabled={off || code.trim().length < 5}>Join</button>
      </form>
    </div>
  );
}

function Lobby({ r }: { r: RoomView }) {
  const time = useClock();
  const me = r.players.find((p) => p.you)!;
  const host = me.host && !r.open;
  const setup = (p: Partial<Pick<RoomView, 'mode' | 'deck' | 'lives'>>): void => { sendNet({ t: 'setup', mode: r.mode, deck: r.deck, lives: r.lives, ...p }); };
  const link = `${location.origin}/?room=${r.code}`;
  const copy = (): void => { navigator.clipboard?.writeText(link).then(() => toast('Invite link copied'), () => toast(`Share this link: ${link}`)) ?? toast(`Share this link: ${link}`); };
  return (
    <div class="lobby win tone0" onPointerMove={glow}>
      <Head level={1} title={r.open ? 'Finding players' : 'Private room'} suit={0}><button type="button" class="btn quiet" onClick={() => sendNet({ t: 'leave' })}>Leave room</button></Head>
      <div class="code"><span>Room code</span><b aria-label={r.code}>{[...r.code].map((c, i) => <i key={i} aria-hidden="true" style={{ '--i': i }}>{c}</i>)}</b><button type="button" class="btn" onClick={copy}>Copy invite link</button></div>
      <p class="about"><b>{MODES[r.mode].name}.</b> {MODES[r.mode].desc}</p>
      {!r.open && (
        <fieldset disabled={!host}>
          <legend>{host ? 'Settings' : 'Settings, chosen by the host'}</legend>
          <label>Mode<select value={r.mode} onChange={(e) => setup({ mode: e.currentTarget.value as OnlineMode })}>{(Object.keys(MODES) as OnlineMode[]).map((m) => <option key={m} value={m}>{MODES[m].name}</option>)}</select></label>
          <label>Deck<select value={r.deck} onChange={(e) => setup({ deck: e.currentTarget.value as RoomView['deck'] })}>{DECK_IDS.map((d) => <option key={d} value={d}>{DECKS[d].name}</option>)}</select></label>
          {r.mode === 'versus' && <label>Lives<select value={r.lives} onChange={(e) => setup({ lives: Number(e.currentTarget.value) })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
        </fieldset>
      )}
      <ol class="seats">
        {r.players.map((p) => (
          <li key={p.pid} class={p.you ? 'you' : ''}><Avatar p={p} /><b>{p.name}</b><small>{!p.online ? 'Reconnecting' : p.host && !r.open ? 'Host' : p.ready ? 'Ready' : 'Waiting'}</small><Bubble pid={p.pid} /></li>
        ))}
        {r.players.length < 2 && <li class="open">Waiting for another player</li>}
      </ol>
      <div class="acts">
        {host ? <button type="button" class="btn go big" disabled={r.players.filter((p) => p.online).length < 2} onClick={() => sendNet({ t: 'start' })}>Start game</button>
          : <button type="button" class="btn go big" aria-pressed={me.ready} onClick={() => sendNet({ t: 'ready', on: !me.ready })}>{me.ready ? 'Ready. Tap to undo' : 'Ready'}</button>}
        <Emotes />
        {r.open && time && <span class="note">Starts in {time}</span>}
      </div>
    </div>
  );
}

export function MatchOver({ r }: { r: RoomView }) {
  const me = r.players.find((p) => p.you);
  const won = r.mode === 'coop' ? r.teamWon : me?.place === 1;
  const rows = [...r.players].sort((a, b) => (a.place ?? 9) - (b.place ?? 9) || b.score - a.score);
  return (
    <div class="veil">
      <div class="receipt win tone3" role="dialog" aria-label="Match result">
        <h2 class={won ? 'glow' : ''}>{r.mode === 'coop' ? (won ? 'Your team made it' : `Your team fell in round ${r.round}`) : won ? 'You win the match' : `You finished in place ${me?.place ?? '?'}`}</h2>
        <dl>{rows.map((p) => <div key={p.pid}><dt>{r.mode === 'versus' ? `${p.place}. ` : ''}{p.you ? 'You' : p.name}</dt><dd>{fmt(p.score)}</dd></div>)}</dl>
        <div class="acts">
          <button type="button" class="btn go big" onClick={() => sendNet({ t: 'rematch' })}>Play again</button>
          <button type="button" class="btn quiet" onClick={goOffline}>Leave</button>
        </div>
      </div>
    </div>
  );
}

export function OnlineHome() {
  return <main class="center">{S.room ? <Lobby r={S.room} /> : <Entry />}</main>;
}

export function NetBanner() {
  if (S.screen !== 'online' || S.net === 'on' || S.net === 'off') return null;
  return (
    <div class="net panel" role="status">
      {S.net === 'replaced' ? <>This game is open in another tab. <button type="button" class="btn sm" onClick={connect}>Play here</button><button type="button" class="btn sm quiet" onClick={goOffline}>Menu</button></>
        : S.net === 'connecting' ? 'Connecting' : <>Connection lost. Reconnecting <button type="button" class="btn sm quiet" onClick={goOffline}>Menu</button></>}
    </div>
  );
}
