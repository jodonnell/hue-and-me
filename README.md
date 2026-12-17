# Hue And Me

A two-player online co-op game about running a small paint store. Customers queue at the register and ask for a color and sheen; you and your partner take the orders, pick a can and sheen, pour the color by hand at the mixer, hammer the lid on, shake it and hand it over before the customer runs out of patience. Between days you spend the takings on supplies, machines and a bigger store, and the orders get harder over 30 days.

It runs entirely in the browser (React + TypeScript + Vite, three.js draws the store and PixiJS the labels over it, sounds and music are synthesized with Web Audio). The two players connect peer to peer over WebRTC with PeerJS; there is no game server.

The design, build plan and every decision made along the way live in [`docs/hue-and-me-build-plan.md`](docs/hue-and-me-build-plan.md).

## How to play

From the main menu: **Host Game** opens a store and shows a six-character room code and invite link for your partner; **Join Game** takes a code; **Continue** carries on a saved campaign; **Tutorial** teaches the job step by step on your own (to learn it together, tick "Play the tutorial together" in the host's lobby). New players are pointed at the tutorial on their first visit, and either player can skip a step or the whole tutorial.

A day: both players press **Ready**, the host opens the store, customers arrive for 4 minutes, then you finish the last orders after hours and end the day; the results show the rating, takings and the shop for the next day.

| Key (default)         | What it does                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------- |
| W A S D or arrow keys | Walk (screen-relative: W walks up the screen)                                               |
| E or Space            | Interact: take, place, use a station, take an order, hand paint over (hold to hammer a lid) |
| 1–5 at the mixer      | Hold a canister's key to pour; Enter takes the can, Backspace empties, Esc leaves           |
| Tab                   | Color book (recipes)                                                                        |
| Q                     | Order list                                                                                  |
| F / G                 | Ping what you're looking at / quick messages                                                |
| Z                     | Zoom out to the whole store (once it has grown)                                             |
| Esc                   | Game menu (the host's pauses the game for both and can save)                                |

Keys follow your keyboard layout's labels and can be rebound in **Settings**, which also has volume and mute, UI scale, reduced motion, high contrast and screen shake.

## Setup

Node 24 (see `.nvmrc`) and pnpm (pinned in `package.json`; run `corepack enable pnpm` once). Don't use npm or yarn.

```
pnpm install
pnpm dev          # dev server at http://localhost:5173/
```

## Development

```
pnpm dev          # dev server (add --port N for a second one)
pnpm test         # unit tests (Vitest, jsdom)
pnpm lint         # ESLint, including the layer rules
pnpm build        # typecheck (tsc -b) + production build into dist/
pnpm preview      # serve the production build
pnpm format       # check formatting (pnpm format:write fixes it)
pnpm sim:economy  # the economy simulation's full report (about 3 minutes)
```

Before finishing a change: `pnpm lint && pnpm test && pnpm build && pnpm format`. Code layout and the import rules between `src/sim`, `net`, `save`, `session`, `render` and `ui` are in [`CLAUDE.md`](CLAUDE.md) (summary) and the build plan's Architecture spec (full).

### Shortcuts in the address

Add these to the address (e.g. http://localhost:5173/?solo) to skip the menu. They work in every build, including the deployed one, and only change how a game starts: the host still checks versions and validates everything.

| Address                 | What it does                                                                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `?solo`                 | A one-player game in this tab: you play one shopkeeper with the keyboard, your partner stands still.                                                     |
| `?tutorial`             | The tutorial, solo (`?seat=1&tutorial` plays it in the seat tabs).                                                                                       |
| `?seat=1` / `?seat=2`   | Open each in its own tab of the same browser: they go straight into a two-player game as "Seat 1" (teal, the host) and "Seat 2" (orange). Works offline. |
| `?seat=1&net=peer` etc. | The same over real PeerJS (needs the broker): seat 1 opens a room and leaves its code in `localStorage`, where seat 2 finds it.                          |

- The seat tabs may be opened in either order; seat 2 keeps looking for seat 1. With `&net=peer` it tries each published code once (then only watches `localStorage` for a new one) and waits longer between tries while the broker can't be reached. After 10 minutes without seat 1 it stops and offers **Try again**.
- Without `&net=peer` the tabs talk over a `BroadcastChannel`, so no PeerJS, broker or network is involved.
- Reloading seat 2 puts it back into the same game (it reclaims its place with its rejoin token), and both seats press ready for themselves, so the game carries on after the countdown. Reloading or closing seat 1 restarts the game for both (seats don't load saves): seat 1 opens a fresh room and seat 2 joins it again on its own. Seat 1 has the game menu (Esc) and can save; both seats share one browser's Continue list.
- Each seat can be open in one tab at a time; a second tab for the same seat says so and stays out.
- **Back to menu** removes the shortcut from the address, so a reload then opens the menu. Unknown values (`?seat=3`, `?net=foo`) open the menu too.

Under `pnpm dev` only (ignored by production builds), a `?solo` or `?seat` game also takes:

| Parameter                   | What it does                                                                    |
| --------------------------- | ------------------------------------------------------------------------------- |
| `&day=N`                    | Start a new game on day N (1–999), with that day's unlocks                      |
| `&daylen=S`                 | Keep the store open S seconds (10–600); after hours shrinks to match            |
| `&orders=N` / `&orders=A-B` | Every order is N cans, or A to B cans (1–3)                                     |
| `&cash=N`                   | Start with N dollars (to try buying machines and expansions)                    |
| `&broke`                    | Start with no cash and no supplies (to try the supplier credit)                 |
| `&stress=N`                 | Keep N customers (1–60) in the store while it's open, to measure the frame rate |
| `&quality=N`                | Draw the 3D store at one quality, 0 (everything) to 4 (the plainest)            |
| `&weather=W`                | The weather outside: `clear`, `cloudy`, `rain`, `storm`, `fog` or `snow`        |
| `&poses`                    | Line up people in every pose and face in the 3D store, for screenshots          |

Dev builds also show **Restock** and **Spawn customer** buttons in the info panel, a **Local Test** entry on the main menu, and expose the drawn frame as `window.__hueFrame()` for browser scripts.

### Scripts

These drive the game in Chrome and are not part of `pnpm test`. They need a dev server (run a second one beside yours with `pnpm exec vite --port 5310 --bypass-lock`) and `puppeteer-core`, installed outside the project (`npm i puppeteer-core` in a scratch folder, then copy the script there and run the copy: the scripts are ES modules, which ignore `NODE_PATH`). `CHROME_PATH` overrides the Chrome location (default: the macOS app).

- `scripts/playtest-seats.mjs`: two seat tabs play a day (or several) together with real key presses, taking screenshots. Usage and options are at the top of the file, e.g. `node scripts/playtest-seats.mjs http://localhost:5310/ 1-2 5 120`.
- `scripts/perf-stress.mjs`: the frame-rate check. Opens `?solo&stress=30`, waits for 30 customers, walks the player about and records frame times, at full speed and under 4× CPU throttling: `node scripts/perf-stress.mjs http://localhost:5310/ 30 8 1,4`. It prints fps and frame-time percentiles per run and fails if p95 is over 18.5 ms. `PERF_PROFILE=out.cpuprofile` saves a CPU profile.

The simulation has its own speed check in `pnpm test` (`test/unit/stress.test.ts`: ticks a second with 30 customers).

Measured on this Mac (Chrome, dev server, 30 customers, 10 s runs): 60 fps with p95 16.7 ms at full speed and under 4× and 6× CPU throttling. Before 5.7's HUD fix the 6× run fell to about 50 fps (p95 33 ms): every customer's patience redrew all 30 order tickets several times a second.

### Testing online play

1. `pnpm dev` and open http://localhost:5173/ in two browser tabs (or two machines on the network with `pnpm dev --host`).
2. In one tab choose **Host Game**. It shows a six-character room code and an invite link.
3. In the other tab choose **Join Game** and type the code, or open the invite link.
4. Pick names and aprons, press **Ready up** in both, then **Start game** in the host tab.

Both clients must run the same build (`<version>+<git SHA>` in production builds, `dev` under `pnpm dev`) and the same `PROTOCOL_VERSION` (`src/net/config.ts`); otherwise the guest is refused with a message showing both versions and asking both players to refresh.

#### Disconnects and reconnecting

- If either player's connection drops during a game (a closed tab, lost Wi-Fi, a sleeping laptop), the game pauses for both and shows who is missing. A link that goes quiet without closing is noticed after a few seconds of silence (`linkTimeoutMs` in `src/net/config.ts`; each side pings once a second).
- The guest keeps trying to get back for a minute, then offers **Try again**. A guest who closed the tab can reopen the game in the same browser and join the same room code again: a rejoin token kept in `localStorage` gives them their character back. Nobody else can take the empty place: anyone else trying is told it is being held.
- Once both players are back, each presses **Ready** (or Enter); the game carries on after a 3-second countdown.
- If the host loses the matchmaking server, it reconnects by itself under the same room code. If the host leaves (or closes the tab), the guest is told the room closed; the host can carry on from the last save (below).
- To try it with two tabs: start a game, close the guest tab, reopen it and join the same code (the invite link fills it in).

#### Saves and save codes

- During a game the host presses **Esc** (or **Menu**) to open the game menu, which pauses the game for both players. **Save** keeps the campaign in the host's browser and sends the guest a copy (or sends it when the guest is back, if their connection is down), so either player can host it next time. The guest keeps copies of one campaign per room, never dated far ahead of its own clock, and a copy never pushes the guest's own saves out of a full list. **Resume** (or Esc again) carries on after the countdown.
- A save holds the campaign: the day, cash and credit, stock, unlocks, totals, the bought machines and expansions and where the machines stand, the cans in the store and in hands, the players' names and aprons, and the room code. It holds no rejoin tokens. A continued campaign starts before opening: on the next day if the saved one was over, else on the saved day again from the start.
- **Continue** on the main menu lists the campaigns saved in this browser, newest first. **Continue** on one hosts a new room from it, under the same room code if the matchmaking server lets go of it within a few seconds (otherwise a new code). Whoever joins takes the partner's place: they are offered the partner's saved apron, and get the partner's saved name unless they typed their own.
- **Copy code** and **Download .hue** export a save as a code like `HUE1.<checksum>.<data>` (the save as JSON, gzipped, in base64url; the checksum is a CRC-32 of the data). Paste a code or choose a `.hue` file under **Import** in Continue to add it to the list, e.g. in another browser. Damaged, cut-off or newer-version codes are refused with a message saying so, and so is an older code of a campaign this browser has a later save of (delete that save first to go back).
- Saves live in `localStorage` (`hue-and-me-saves`, up to 20 campaigns). The save format's version and migrations are in `src/save/` (`SAVE_FORMAT_VERSION`, `MIGRATIONS`).

## Deploy

```
pnpm run deploy
```

(`pnpm run deploy`, not `pnpm deploy`, which is a pnpm builtin.) `scripts/deploy.sh` needs a clean working tree (the build is stamped with the commit's SHA); it builds, then force-pushes `deploy` on origin: one commit on top of `HEAD` holding its files plus the built site at the root (`index.html`, `favicon.svg`, `assets/`, `.nojekyll`). It builds that commit with a temporary git index and pushes it directly, so your working tree, index and current branch are never touched; it works from any branch, a detached `HEAD` or a worktree, and a failed build or push changes nothing. In the GitHub repository set **Settings → Pages → Build and deployment → Deploy from a branch → `deploy` / (root)**. The build uses relative paths (Vite `base: './'`), so it works under a project subpath such as `https://<user>.github.io/hue-and-me/`. To try the production build locally, `pnpm build && pnpm preview`.

Env vars (below) are read at build time, so set them before `pnpm run deploy` (in `.env.local` or the shell). Every deploy is a new build id: players with the page open from the old build are asked to refresh when they join each other.

## Online play: broker and relay

PeerJS needs a signaling broker to introduce the two browsers; game data then flows directly between them. Defaults use the public PeerJS cloud broker. To use your own [PeerServer](https://github.com/peers/peerjs-server) or a TURN relay, set these Vite env vars (e.g. in `.env.local`, which git ignores, or in the shell) before `pnpm dev` or `pnpm build`:

| Variable           | Default                   | Meaning                                                          |
| ------------------ | ------------------------- | ---------------------------------------------------------------- |
| `VITE_PEER_HOST`   | `0.peerjs.com`            | Broker host                                                      |
| `VITE_PEER_PORT`   | `443`                     | Broker port                                                      |
| `VITE_PEER_PATH`   | `/`                       | Broker path                                                      |
| `VITE_PEER_SECURE` | `true`                    | Use `wss`/`https` (`true` or `false`)                            |
| `VITE_PEER_KEY`    | `peerjs`                  | Broker API key                                                   |
| `VITE_ICE_SERVERS` | PeerJS's list (STUN only) | JSON array of `RTCIceServer`, e.g. `[{"urls":"stun:host:3478"}]` |

Invalid values fall back to the default with a console warning (`Hue And Me: VITE_… must be …`). The parsing is in `src/net/peerOptions.ts`.

No relay is bundled or configured by default. PeerJS's own list is a Google STUN server plus PeerJS's public TURN hosts (`eu-0.turn.peerjs.com`, `us-0.turn.peerjs.com`), but those hostnames haven't resolved since at least December 2026, so in practice the defaults have no relay. Most home networks connect directly without one. If players can't connect (below), add a TURN server, for example:

```
VITE_ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"},{"urls":["turn:turn.example.com:3478?transport=udp","turn:turn.example.com:3478?transport=tcp","turns:turn.example.com:443"],"username":"user","credential":"pass"}]
```

Options: a hosted TURN service such as Metered.ca's (static credentials, which end up public in the built site, so anyone could use your quota), a TURN server that issues short-lived credentials (e.g. Cloudflare's, behind a small Worker that the game would need to fetch from; not built in), or your own [coturn](https://github.com/coturn/coturn). Listing `turns:` on port 443 helps on networks that only allow web traffic.

## Troubleshooting

- **"Your two networks couldn't connect directly"** (PeerJS `negotiation-failed`): some home, school, work and mobile networks block direct connections. Try another network for one player (a phone hotspot often works); the real fix is a TURN relay in `VITE_ICE_SERVERS` (above). Each player can press **Copy connection details** (in the lobby and on the error screen) for a short report of what WebRTC tried (candidate types and counts, ICE states, where it stopped; no addresses). A report without any `relay/…` local candidates means no relay was reachable.
- **"Couldn't reach room … in time"** or a code that isn't found: check the code, and that the host's lobby is still open; the broker may be briefly unreachable (try again).
- **Refused because the versions differ**: both players refresh, so both run the latest deployed build.
- **No sound**: browsers only start audio after a click or key press on the page; check **Settings → Mute** and the volumes, and the tab isn't muted.
- **A save code is refused**: it was cut off when copied, is from a newer version, or this browser has a later save of the same campaign (the message says which).
- **Keys do nothing**: click the game first (a text field or another window may have focus); keys can be reset in **Settings**.
- **Low frame rate**: the game targets 60 fps with a full store; close other heavy tabs and check the browser uses hardware acceleration. `scripts/perf-stress.mjs` measures it.

## Browser support

Checked in Chrome on macOS (dev and production builds, the production build served from a subpath): menu, a solo game with customers, pouring at the mixer, the day's results, and sound starting on the first click with no errors. Edge uses Chrome's engine. Firefox and Safari need recent versions (the game uses `CompressionStream`, `BroadcastChannel` and Web Locks, available since Firefox 113 and Safari 16.4).

# AI agent setup

## Claude Code

Project instructions live in `CLAUDE.md` (picked up automatically).

Browser use MCP server (lets Claude open the dev server and check the game):

```
claude mcp add playwright -- npx @playwright/mcp@latest
```

## Codex

Browser use MCP server:

```
codex mcp add playwright npx "@playwright/mcp@latest"
```

Docker sandbox (note: requires a `Dockerfile`, which is not checked in):

```
brew install --cask docker
open -a Docker
docker build -t codex-sandbox .
docker run --rm -it --privileged -v "$PWD":/workspace -w /workspace -p 5173:5173 -v ~/.codex/auth.json:/root/.codex/auth.json:ro codex-sandbox
codex --sandbox danger-full-access --ask-for-approval never
```
