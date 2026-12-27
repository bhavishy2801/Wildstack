import { act, newGame, districtOf } from '../shared/engine.ts';
import { DECK_IDS } from '../shared/content.ts';
import { botAction } from './bot.ts';
const N = Number(process.argv[2] ?? 60);
const reach = new Map<number, number>();
let won = 0;
const t0 = Date.now();
let runs = 0;
for (let i = 0; i < N && Date.now() - t0 < 25000; i++) {
  let st = newGame({ seed: `bal${i}`, deck: DECK_IDS[i % DECK_IDS.length]! });
  while (st.phase !== 'over' && st.phase !== 'won') st = act(st, botAction(st)).st;
  runs++;
  if (st.won) won++;
  const d = st.won ? 9 : districtOf(st.round);
  reach.set(d, (reach.get(d) ?? 0) + 1);
}
console.log({ runs, won, ms: Date.now() - t0, endedIn: Object.fromEntries([...reach].sort((a, b) => a[0] - b[0])) });
