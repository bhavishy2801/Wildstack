<div align="center">

<a href="https://wildstack.bhavishy.dev"><img src="docs/media/home.webp" width="880" alt="The Wildstack home page: a spinning tower of playing cards in front of glowing neon rings" /></a>

# Wildstack

**Poker hands, bent rules, one long wet night.**

A poker roguelike that runs in your browser. Play it alone, race the world in a daily challenge,<br/>or sit down online with up to 8 people.

<a href="https://wildstack.bhavishy.dev"><img src="docs/media/play.svg" width="260" alt="Play now, free" /></a>

![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Preact](https://img.shields.io/badge/Preact-673ab8?logo=preact&logoColor=white)
![WebGL2](https://img.shields.io/badge/WebGL2-990000?logo=webgl&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22.18+-5fa04e?logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169e1?logo=postgresql&logoColor=white)

[How to play](#how-to-play) · [Play online](#play-online) · [Run it yourself](#run-it-yourself) · [How it works](#how-it-works) · [Deploy](#deploy)

</div>

> The live site runs on a free server that sleeps when nobody is around. If it does not open at once, give it about a minute.

## One hand, start to finish

<img src="docs/media/score.webp" width="880" alt="Five hearts are played as a straight flush. Each card and wild adds to the score, which bursts out as 143,718" />

Every hand is worth **Chips × Mult**. Cards add Chips, wilds bend the numbers, and the order matters. The hand above starts at 100 × 8 and ends at 241 × 596.34, for **143,718** points against a target of 750.

## What's in the box

| | |
|---|---|
| 🃏 **57 wilds** | Rule-bending cards in four rarities, from Street Lamp (+4 Mult) to Neon Dragon (×1.5 Mult for every scored card with a finish) |
| ✨ **7 card finishes** | Chrome, Live Wire, Prism, Glass, Gilt, Ballast and Echo. Each has its own effect and its own live shader |
| 👁️ **14 bosses** | Every third table breaks a rule: jammed suits, no discards, a wild switched off |
| 🎴 **5 decks** | Extra hands, extra cash, only two suits, or no face cards at all |
| 🛒 **A shop between tables** | Wilds, charms, signals, card packs and 10 permanent upgrades |
| 🌍 **Online play** | Versus or co-op for 2 to 8 players, by quick match, room code or invite link |
| 📅 **Daily challenge** | One shared run a day, with a leaderboard the server checks |
| 📱 **Any screen** | Laptop, tablet or phone, by mouse, touch or keyboard |

## How to play

1. **Pick up to 5 cards** from your hand of 8 and play the best poker hand you can.
2. **Beat the target** before you run out of hands. You get 4 hands and 3 discards a round, before bonuses.
3. **Spend your winnings** on wilds and upgrades. Money you keep earns interest: $1 for every $5, up to $5.
4. **Clear 8 districts** of three tables each. The third table always has a boss.

<img src="docs/media/finish.webp" width="840" alt="A plain ace followed by the seven card finishes, each shimmering: Chrome, Live Wire, Prism, Glass, Gilt, Ballast and Echo" />

| Finish | What it does |
|---|---|
| **Chrome** | +40 Chips when scored |
| **Live Wire** | +5 Mult when scored |
| **Prism** | Counts as every suit |
| **Glass** | ×2 Mult when scored, then a 1 in 4 chance to shatter |
| **Gilt** | Pays $3 if held when the round ends |
| **Ballast** | ×1.5 Mult while held in hand |
| **Echo** | Scores a second time |

<table>
  <tr>
    <td width="50%"><img src="docs/media/boss.webp" alt="A red banner announces the boss Blackout: face cards are jammed" /></td>
    <td width="50%"><img src="docs/media/shop.webp" alt="The Night market shop, selling two wilds, two signal packs and an upgrade" /></td>
  </tr>
  <tr>
    <td align="center"><b>Bosses</b> change the rules for a round</td>
    <td align="center"><b>The Night market</b> opens after every table</td>
  </tr>
  <tr>
    <td><img src="docs/media/howto.webp" alt="The How to play window, showing example cards for each poker hand" /></td>
    <td><img src="docs/media/deck.webp" alt="The Choose a deck window with five different decks" /></td>
  </tr>
  <tr>
    <td align="center"><b>How to play</b> explains every hand and card</td>
    <td align="center"><b>Five decks</b>, each with its own twist</td>
  </tr>
</table>

<details>
<summary><b>Poker hands and what they are worth</b></summary>

<br/>

| Hand | Chips | Mult |
|---|---:|---:|
| Straight Flush | 100 | 8 |
| Four of a Kind | 64 | 7 |
| Full House | 44 | 4 |
| Flush | 36 | 4 |
| Straight | 32 | 4 |
| Three of a Kind | 32 | 3 |
| Two Pair | 24 | 2 |
| Pair | 12 | 2 |
| High Card | 8 | 1 |

Those are level 1 values. Signals from the shop raise them. There are also three secret hands, for players who take a deck somewhere it should not go.

</details>

<details>
<summary><b>Keyboard controls</b></summary>

<br/>

| Key | Action |
|---|---|
| `1` to `9` | Select a card |
| `Enter` | Play the selected cards |
| `D` | Discard the selected cards |
| `Esc` | Clear the selection |
| `Space` or `Enter` | Skip the scoring animation |

</details>

## Play online

<table>
  <tr>
    <td width="50%"><img src="docs/media/room.webp" alt="A private room with its code shown as five cards, and four players waiting" /></td>
    <td width="50%"><img src="docs/media/versus.webp" alt="A versus match with live scores and lives for four players" /></td>
  </tr>
</table>

| Mode | How it works |
|---|---|
| **Versus** | Everyone gets the same shuffles and shops. The lowest score each round loses a life, or the lowest two with 5 or more players. Last one standing wins |
| **Co-op** | Add your scores together to beat a shared target. The team has 2 lives and must survive 12 rounds |

Play as a guest, or sign in with Google to keep your results on any device. If you lose your connection or refresh the page, you go back to your seat.

## On your phone

<img src="docs/media/phone.webp" width="880" alt="Four phone screens: the home page, a table, the shop and the list of poker hands" />

## Comfort and accessibility

- Turn off motion or flashes, and set how strongly the screen shakes. Flashes never exceed three a second.
- Use high-contrast suits, and text from 100% to 150%.
- Watch scoring at 1×, 2× or 4× speed, or skip it.
- Play the whole game with a keyboard.
- Choose from four picture qualities, or turn the background off. On automatic, the game lowers its own quality when a device struggles.

## Run it yourself

You need [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/bhavishy2801/Wildstack.git
cd Wildstack
npm install
npm run dev
```

Open http://localhost:5180. No accounts, keys or database are needed: players pick a guest name, and results go into a local SQLite file.

To try online play by yourself, create a private room, then add a computer opponent with its code:

```bash
npm run bot -- ROOMCODE
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the game with live reloading |
| `npm run build` then `npm start` | Builds and runs the production version |
| `npm run check` | Checks the types |
| `npm test` | Tests the rules, sign-in and multiplayer |
| `npm run test:postgres` | Runs the online tests again on Postgres instead of SQLite |
| `npm run balance` | Has a bot play many runs and reports how far it gets |

<details>
<summary><b>Turn on Google sign-in</b></summary>

<br/>

1. Open the [Google Cloud credentials page](https://console.cloud.google.com/apis/credentials) and create or choose a project.
2. Set up the OAuth consent screen (External). The game asks only for `openid` and `profile`.
3. Create an **OAuth client ID** of type **Web application**.
4. Under **Authorized redirect URIs** add `http://localhost:5180/auth/google/callback`, plus `https://YOUR-DOMAIN/auth/google/callback` for a live site.
5. Copy `.env.example` to `.env`, paste in the client ID and secret, and restart the server.

While the consent screen is in "Testing", only the test users you list can sign in. Publish it to let everyone in. Never commit `.env`.

</details>

### The Android app

[`mobile/`](mobile) is a native Flutter version of the game, not the website in a wrapper. It has the same rules, accounts and online rooms, so app and browser players can share a match.

```bash
cd mobile
flutter pub get
flutter test
flutter build apk --release
```

The app talks to the live server. To use your own, add `--dart-define=SERVER=https://your-address` to the build. The rules in `mobile/lib/rules` are a port of `shared/`, and `test/parity_test.dart` checks them against games recorded from the originals. If you change the web rules, change both.

Without a signing key in `mobile/android/key.properties`, the APK is signed with your computer's debug key. That is fine for your own phones, but not for an app store.

## How it works

```mermaid
flowchart LR
  subgraph Browser
    UI["Preact interface"]
    GFX["WebGL2 scenes,<br/>shaders and particles"]
    SND["Synthesised audio"]
  end
  RULES{{"Shared rules engine<br/>one seed, no randomness outside it"}}
  subgraph Server["Node.js server"]
    API["Pages, API and<br/>Google sign-in"]
    ROOMS["Online rooms"]
    REPLAY["Run checker"]
  end
  DB[("Postgres or SQLite")]

  UI --> GFX & SND
  UI -- "solo play" --> RULES
  UI <-- "WebSocket: actions only" --> ROOMS
  UI -- "finished run" --> REPLAY
  ROOMS --> RULES
  REPLAY --> RULES
  API & ROOMS & REPLAY --> DB
```

**One set of rules, everywhere.** The browser and the server run the same engine. Everything random comes from one seed, so any run can be replayed exactly.

**Hard to cheat.** Online, the server runs the rules. Players send only their actions, and never receive the seed or the draw order. Solo and daily results count only after the server replays the whole run and gets the same score.

**Drawn, not downloaded.** The game ships no image or sound files apart from its icon. Cards are vector art, finishes and backgrounds are shaders, and all sound is synthesised as you play.

```
shared/    The rules: hands, wilds, shop, bosses and the seeded random numbers
server/    HTTP, Google sign-in, storage, and online rooms
client/    The interface (ui/), animation and effects (fx/), and 3D scenes (gfx/)
tests/     Rules, sign-in and multiplayer tests, plus the bots
docs/      Pictures for this page
```

<details>
<summary><b>Changing the visuals</b></summary>

<br/>

Start with **Gallery** on the menu. It plays every animation on demand with made-up numbers, and saves nothing.

| To change | Look in |
|---|---|
| Springs, timing, impact strength, background colours | `client/src/theme.ts` |
| The logo and every window | `client/src/window.css`, `client/src/ui/window.tsx` |
| The 3D card tower on the menu | `client/src/gfx/deck.ts` (`TOWER` and `LOOSE` set the number of cards) |
| The table background | The `FLOW` shader in `client/src/gfx/shaders.ts` |
| Card finishes | `client/src/fx/materials.ts` |
| Particles, flames, shake and flashes | `client/src/fx/particles.ts` |
| What each game event looks like | `client/src/fx/stage.ts` |
| Card art | `client/src/cardart.ts` |
| The card back | The `--back` variable in `client/src/styles.css`. It can be an image |

</details>

<details>
<summary><b>Picture quality levels</b></summary>

<br/>

Scenes are drawn in HDR, then get bloom, AgX tone mapping, grain and dither. "Automatic" starts at High on computers and Medium on phones, and steps down if frames run late. Turn on "Show performance figures" in Options to see the real cost.

| Level | Scale | Height cap | Bloom levels | Frame rate |
|---|---:|---:|---:|---:|
| Ultra | 1.0 | 1440 | 6 | 60 |
| High | 0.67 | 1080 | 5 | 60 |
| Medium | 0.5 | 720 | 4 | 30 |
| Low | 0.4 | 480 | 0 | 30 |
| Off | Plain backdrop | | | |

The menu's card tower uses at least 0.67 on Medium and above, so its small print stays sharp.

</details>

<details>
<summary><b>Changing the rules</b></summary>

<br/>

Wilds live in `shared/wilds.ts`. Finishes, charms, bosses, decks and upgrades live in `shared/content.ts`. Raise `RULES_VERSION` in `shared/engine.ts` when a change would make an old run play out differently, then run `npm test` and `npm run balance`.

</details>

## Deploy

The game is one Node process that serves the pages, the API and the live connections. It needs a host that supports WebSockets, so static hosting will not work.

<details>
<summary><b>Free, on Render and Neon</b></summary>

<br/>

[`render.yaml`](render.yaml) holds the settings. In your own copy, change `PUBLIC_URL` and the entry under `domains` to your address first.

1. Create a project at [Neon](https://neon.com), in the region nearest your server. Click **Connect** and copy the connection string.
2. Push your copy to GitHub.
3. In [Render](https://dashboard.render.com) choose **New > Blueprint** and pick the repository. Paste in `DATABASE_URL` (the connection string), `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. At your DNS provider, add a `CNAME` record from your subdomain to the service's `onrender.com` address.
5. Add `https://YOUR-DOMAIN/auth/google/callback` to the Google client.

To update the site, push to GitHub, then choose **Manual Deploy** in Render. That ends any matches in progress.

On the free plans, the server sleeps after 15 minutes without visitors, may restart at any time (which ends matches), and can send 5 GB a month. Accounts and results stay safe in the database.

</details>

<details>
<summary><b>On another host</b></summary>

<br/>

A [`Dockerfile`](Dockerfile) is included. Set these:

| Variable | Purpose |
|---|---|
| `PUBLIC_URL` | The real `https://` address, without a slash at the end |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Leave them out to allow guests only |
| `DATABASE_URL` | A Postgres database |
| `DB_PATH` | Or a SQLite file on a persistent disk. Without either, accounts are lost on each deploy |
| `TRUST_PROXY=1` | If the host puts one proxy in front of the app, as most do |
| `CLIENT_IP_HEADER` | Instead, if the host reports the player's address in its own header |

Run exactly **one** instance. Matches live in memory, so they end if the server restarts.

</details>

## Credits

Designed and built by [bhavishy2801](https://github.com/bhavishy2801).

Fonts: [Shrikhand](https://fonts.google.com/specimen/Shrikhand) and [Barlow Condensed](https://fonts.google.com/specimen/Barlow+Condensed), both under the SIL Open Font License.

<div align="center">
<br/>

**[Deal me in →](https://wildstack.bhavishy.dev)**

</div>
