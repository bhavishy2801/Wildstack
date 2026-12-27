# Wildstack

A poker roguelike for the browser. Play poker hands, collect wilds that bend the scoring rules, and clear 8 districts. Play solo, in a shared daily challenge, or online with 2 to 8 people in versus or co-op.

## Run it

Needs Node 22.18 or newer.

```
npm install
npm run dev
```

Open http://localhost:5180. Everything works without Google sign-in; players choose a guest name instead.

To try online play alone, create a private room, then run `npm run bot -- ROOMCODE` to add a computer opponent.

## Turn on Google sign-in

1. Open https://console.cloud.google.com/apis/credentials and create or choose a project.
2. Set up the OAuth consent screen (External). The game asks only for `openid` and `profile`.
3. Create an **OAuth client ID** of type **Web application**.
4. Under **Authorized redirect URIs** add `http://localhost:5180/auth/google/callback`, plus `https://YOUR-DOMAIN/auth/google/callback` for the live site.
5. Copy `.env.example` to `.env`, paste in the client ID and secret, and restart the server.

While the consent screen is in "Testing", only the test users you list can sign in. Publish it to let everyone in.

## Put it online

The game is one Node process that serves the pages, the API and the live connections.

```
npm run build
npm start
```

### Free, on Render and Neon

`render.yaml` is ready. Neither service needs a card.

1. Create a project at https://neon.com in the Singapore region. Click **Connect** and copy the connection string.
2. Put this folder in a private GitHub repository.
3. At https://dashboard.render.com choose **New > Blueprint**, pick the repository, and paste in `DATABASE_URL` (the connection string), `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. At the domain's DNS provider add a `CNAME` record for `wildstack` pointing to the service's `onrender.com` address.
5. Add `https://wildstack.bhavishy.dev/auth/google/callback` to the Google client.

To update the site, push to GitHub, then choose **Manual Deploy** in Render. That ends any matches in progress.

Limits of the free plans: the server sleeps after 15 minutes without visitors and takes about a minute to wake, Render may restart it at any time (which ends matches), and it can send 5 GB a month. Accounts and results are safe in the database throughout.

### On another host

A `Dockerfile` is included. The host must support WebSockets and long-running processes, so static hosts will not work. You need:

- `PUBLIC_URL` set to the real `https://` address
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
- `DATABASE_URL` for a Postgres database, or a persistent disk for `DB_PATH`. Without either, accounts are lost on each deploy
- `TRUST_PROXY=1` if the host puts one proxy in front of the app (most do), or `CLIENT_IP_HEADER` if the host has its own header for the player's address
- exactly **one** instance: matches live in memory, so they end if the server restarts

## Commands

| Command | What it does |
|---|---|
| `npm run check` | Type check |
| `npm test` | Rules, sign-in and multiplayer tests |
| `npm run test:postgres` | The online tests again, on Postgres instead of SQLite |
| `npm run balance` | Bot plays many runs and reports how far it gets |
| `npm run bot -- CODE` | Adds a bot to a private room |

## How it is built

- `shared/`: the rules, with no browser or server code. Everything random comes from one seed, so a run can be replayed exactly. Bump `RULES_VERSION` when a rules change would alter old runs.
- `server/`: HTTP, Google sign-in, SQLite or Postgres storage, and rooms. Online, the server runs the rules; clients send only actions and never see the seed or the draw order. Solo results are accepted only after the server replays the run.
- `client/`: Preact interface, a WebGL2 street renderer and synthesised audio. No image or sound files. Fonts are Shrikhand and Barlow Condensed, both under the SIL Open Font License.

### Street renderer

One analytic HDR pass, then bloom, then AgX tone mapping, grain and dither. "Automatic" starts at High and steps down if frames run late. Turn on "Show performance figures" in Options to see the real cost.

| Tier | Scale | Height cap | Bloom levels | Frame rate |
|---|---|---|---|---|
| Ultra | 1.0 | 1440 | 6 | 60 |
| High | 0.67 | 1080 | 5 | 60 |
| Medium | 0.5 | 720 | 4 | 30 |
| Low | 0.4 | 480 | 0 | 30 |
| Off | CSS backdrop | | | |

## Changing the visuals

- `client/src/theme.ts` holds every spring, duration, impact strength, effect level and background palette. Change the look there first.
- `client/src/fx/` holds the engine: `spring.ts` (one shared frame loop), `body.ts` (how a card moves), `materials.ts` and `shine.worker.ts` (live card finishes), `particles.ts` (particles, flames, shake, flashes) and `stage.ts` (what each game event looks like).
- The logo and every window are styled in `client/src/window.css`. The window frame and its controls are in `client/src/ui/window.tsx`.
- The menu's 3D card tower is in `client/src/gfx/deck.ts`. `TOWER` and `LOOSE` set how many cards it has. It uses the same art as the real cards, from `client/src/cardart.ts`.
- The table background is the `FLOW` shader in `client/src/gfx/shaders.ts`.
- The card back is the `--back` variable at the top of `client/src/styles.css`. It can be an image.
- **Visual gallery** on the menu plays every animation on demand with made-up numbers, and saves nothing.
