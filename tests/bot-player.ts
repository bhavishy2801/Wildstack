/** A practice opponent for trying online play by yourself: npm run bot -- ROOMCODE [name] [server url] */
import { WebSocket } from 'ws';
import type { Game } from '../shared/engine.ts';
import type { RoomView, ToClient, ToServer } from '../shared/protocol.ts';
import { botAction } from './bot.ts';

const [code, name = 'Robo', base = 'http://localhost:5180'] = process.argv.slice(2);
if (!code) { console.error('Usage: npm run bot -- ROOMCODE [name] [server url]'); process.exit(1); }
const res = await fetch(`${base}/api/guest`, { method: 'POST', headers: { origin: base }, body: JSON.stringify({ name }) });
if (!res.ok) throw new Error(`Could not create a guest: ${await res.text()}`);
const cookie = res.headers.getSetCookie()[0]!.split(';')[0]!;
const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie, origin: base } });
const send = (m: ToServer): void => ws.send(JSON.stringify(m));
let room: RoomView | null = null;
let st: Game | null = null;
ws.on('open', () => send({ t: 'join', code }));
ws.on('message', (d) => {
  const m = JSON.parse(String(d)) as ToClient;
  if (m.t === 'room') {
    if (room && !m.room) process.exit(0);
    room = m.room;
    const me = room?.players.find((p) => p.you);
    if (room?.phase === 'lobby' && me && !me.ready) send({ t: 'ready', on: true });
  }
  if (m.t === 'game') st = m.st;
  if (m.t === 'error') console.log('Server:', m.text);
});
ws.on('close', () => process.exit(0));
setInterval(() => {
  const me = room?.players.find((p) => p.you);
  if (!room || !st || !me?.alive) return;
  if (room.phase === 'play' && st.phase === 'play') send({ t: 'act', a: botAction({ ...st, target: 5000 }) });
  else if (room.phase === 'shop' && (st.phase === 'shop' || st.phase === 'pack')) send({ t: 'act', a: botAction(st) });
}, 1500);
