# Hue And Me

A two-player online co-op game about running a small paint store: take orders, tint, lid, shake and hand over cans before customers lose patience. It runs entirely in the browser (React + TypeScript + Vite, PixiJS for the store). Two players connect peer to peer over WebRTC with PeerJS; there is no game server.

The design and build plan live in [`docs/hue-and-me-build-plan.md`](docs/hue-and-me-build-plan.md).

## Commands

Node 24 (see `.nvmrc`) and pnpm (pinned in `package.json`; run `corepack enable pnpm` once).

```
pnpm install
pnpm dev          # dev server at http://localhost:5173/
pnpm test         # unit tests (Vitest)
pnpm lint
pnpm build        # typecheck + production build
pnpm format:write
pnpm run deploy   # build and push to the deploy branch (GitHub Pages)
```

## Online play settings

PeerJS needs a signaling broker to introduce the two browsers; game data then flows directly between them. Defaults use the public PeerJS cloud broker. To use your own [PeerServer](https://github.com/peers/peerjs-server) or TURN server, set these Vite env vars (e.g. in `.env.local`) before `pnpm dev` or `pnpm build`:

| Variable           | Default                                               | Meaning                                                          |
| ------------------ | ----------------------------------------------------- | ---------------------------------------------------------------- |
| `VITE_PEER_HOST`   | `0.peerjs.com`                                        | Broker host                                                      |
| `VITE_PEER_PORT`   | `443`                                                 | Broker port                                                      |
| `VITE_PEER_PATH`   | `/`                                                   | Broker path                                                      |
| `VITE_PEER_SECURE` | `true`                                                | Use `wss`/`https` (`true` or `false`)                            |
| `VITE_PEER_KEY`    | `peerjs`                                              | Broker API key                                                   |
| `VITE_ICE_SERVERS` | PeerJS's list (Google STUN plus PeerJS's public TURN) | JSON array of `RTCIceServer`, e.g. `[{"urls":"stun:host:3478"}]` |

Example with a TURN server for restrictive networks:

```
VITE_ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:turn.example.com:3478","username":"user","credential":"pass"}]
```

Invalid values fall back to the default with a console warning.

## Testing online play

1. `pnpm dev` and open http://localhost:5173/ in two browser tabs (or two machines on the network with `pnpm dev --host`).
2. In one tab choose **Host Game**. It shows a six-character room code and an invite link.
3. In the other tab choose **Join Game** and type the code, or open the invite link.
4. Pick names and aprons, press **Ready up** in both, then **Start game** in the host tab.

### Test shortcuts

Add these to the address (e.g. http://localhost:5173/?solo) to skip the menu. They work in every build, including the deployed one, and only change how a game starts: the host still checks versions and validates everything.

| Address                 | What it does                                                                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `?solo`                 | A one-player game in this tab: you play one shopkeeper with the keyboard, your partner stands still.                                                     |
| `?seat=1` / `?seat=2`   | Open each in its own tab of the same browser: they go straight into a two-player game as "Seat 1" (teal, the host) and "Seat 2" (orange). Works offline. |
| `?seat=1&net=peer` etc. | The same over real PeerJS (needs the broker): seat 1 opens a room and leaves its code in `localStorage`, where seat 2 finds it.                          |

- The seat tabs may be opened in either order; seat 2 keeps looking for seat 1. With `&net=peer` it tries each published code once (then only watches `localStorage` for a new one) and waits longer between tries while the broker can't be reached. After 10 minutes without seat 1 it stops and offers **Try again**.
- Without `&net=peer` the tabs talk over a `BroadcastChannel`, so no PeerJS, broker or network is involved.
- Reconnecting comes later, so reloading or closing either seat restarts the game for both: seat 1 opens a fresh room and seat 2 joins it again on its own.
- Each seat can be open in one tab at a time; a second tab for the same seat says so and stays out.
- **Back to menu** removes the shortcut from the address, so a reload then opens the menu. Unknown values (`?seat=3`, `?net=foo`) open the menu too.

Both clients must run the same build (`<version>+<git SHA>` in production builds, `dev` under `pnpm dev`) and the same `PROTOCOL_VERSION` (`src/net/config.ts`); otherwise the guest is refused with a message showing both versions and asking both players to refresh.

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
