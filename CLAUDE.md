# CLAUDE.md

Browser game template: React 19 + TypeScript + Vite 8, tested with Vitest + Testing Library (jsdom).

## Motto: continuous improvement

Leave things better than you found them. When you run into a problem on the way to something else (a flaky test, a slow test, a misleading comment, a rough edge), fix it at the root then and there, or write it down in `docs/` if it's too big for now. Never work around it.

- **Flaky tests get fixed, not rerun.** A test that passes alone but fails in the full suite is a bug: find why (profile it if it's slow) and fix the cause. Only raise a timeout when the work is truly that big, as the economy tests do.

## Commands

- Package manager is **pnpm** (pinned via `packageManager`). Never use npm/yarn or create `package-lock.json`.
- `pnpm dev` — dev server at http://localhost:5173/
- `pnpm build` — typecheck (`tsc -b`) + production build
- `pnpm lint` / `pnpm test` / `pnpm format` (check) / `pnpm format:write`
- `pnpm run deploy` — builds and force-pushes to the `deploy` branch (GitHub Pages). Use `pnpm run deploy`, not `pnpm deploy` (that's a pnpm builtin). Only run when asked.

## Layout

- `src/main.tsx` (entry) and `src/App.tsx` (root component, screen switching) sit on top and may import anything.
- `src/sim/` — game rules and the centralized config (`config.ts`). Pure, deterministic TypeScript: no DOM, React, PixiJS or networking; time and randomness only come in as inputs. Every game-rule number lives in `src/sim/config.ts`; connection and sync constants (timeouts, message caps, snapshot and input buffering) live in `NET_CONFIG` in `src/net/config.ts`.
- `src/net/` — `Transport` interface (PeerJS implementation, in-memory fake for tests), validated message protocol, room codes. Connection constants and `PROTOCOL_VERSION` live in `src/net/config.ts` (bump the protocol version whenever a message changes).
- `src/save/` — save format, localStorage persistence, save codes.
- `src/session/` — wires the layers together: host/guest loops, local play, and the store React reads (`useSyncExternalStore`).
- `src/render/` — draws the game, driven directly from sim state each frame (no `@pixi/react`): three.js draws the store, PixiJS what's written over it (`gameView.ts` runs both).
  - `lighting.ts` plans the light from the layout and day phase (pure, tested); `ambientViews.ts` draws the vignette and leaves over the view.
  - `src/render/three/` — the store in 3D ("2.5D": three.js, real lights and shadows, one fixed angle), on its own canvas under the PixiJS one, which draws only the labels, gauges and arrows. `space.ts` lines the two up exactly; `store3d.ts` runs the scene. Light follows the day (`sun.ts`, `lights.ts`, `sunlight.ts`), floors mirror the store (`reflections.ts`), `finishes.ts` adds brushed steel, glass edges and light through swaying leaves, `liveliness.ts` the small movements (blinking, rattling), `street.ts` is the street in front, with shops and trees across it (`shopfronts.ts`, `trees.ts`, placed and timed in `neighbourhood.ts`, pure) and passers-by on its far pavement (`passersBy.ts`, pure, drawn by `passerViews.ts`), the store's glowing sign faces it (`glowSign.ts`, pure, built in `glowSignView.ts`), each day has its weather and season (`weather.ts`, `seasons.ts`, only looks, from the day's seed and number), and `post.ts` adds corner shading, glow and colour, and a crisp stretch for middle quality (`upscale.ts`); `quality.ts` drops effects when frames are slow (or keeps to the graphics setting), and high contrast turns them off. People are drawn by `characters.ts`; what customers wear and their dogs are chosen from their id and the weather in `outfits.ts` and `dogWalk.ts` (pure) and built in `wear.ts`, one tinted shape per piece. New station art goes in `three/stations.ts`, built with `builder.ts`.
- `src/ui/` — React draws the HTML overlay (menus, lobby, HUD, settings) and reads state through the session store.
- `test/unit/` — tests (`*.test.ts(x)`), setup in `test/setupTests.ts`
- `docs/` — build plan (`hue-and-me-build-plan.md`), open questions (`questions.md`) and later ideas (`ideas.md`)
- `public/` — static files served as-is; `assets/` is overwritten by deploy
- `@/` import alias maps to the repo root (e.g. `@/src/sim/config`)

## Layer rules

Each `src/` folder imports only what it's allowed (full table in `docs/hue-and-me-build-plan.md`, "Layer rules"):

| Folder    | May import                                | Must not import                                       |
| --------- | ----------------------------------------- | ----------------------------------------------------- |
| `sim`     | nothing outside itself                    | other layers, `react`, `pixi.js`, `three`, `peerjs`   |
| `net`     | `sim`                                     | other layers, `react`, `pixi.js`, `three`             |
| `save`    | `sim`                                     | other layers, `react`, `pixi.js`, `three`, `peerjs`   |
| `session` | `sim`, `net`, `save`                      | `render`, `ui`, `react`, `pixi.js`, `three`, `peerjs` |
| `render`  | `sim`                                     | other layers, `react`, `peerjs`                       |
| `ui`      | `sim`, `net`, `save`, `session`, `render` | `pixi.js`, `three`, `peerjs`                          |

- Enforced by `eslint.config.js` for every JS/TS extension: `no-restricted-imports` per folder for static imports and re-exports, and `no-restricted-syntax` for `import()` and `typeof import('x')`, matching both `@/src/...` and relative paths (layers also can't import `App`/`main`, and paths like `a/../b` or `a//b` are refused). For `src/sim/` also: `no-restricted-globals` (browser globals), `no-restricted-properties` (`Math.random`, `Date.now`, `performance.now`), `no-restricted-syntax` (`new Date()`, `Date()`), no triple-slash references, and `tsconfig.sim.json` (no DOM lib, no ambient `@types`), which `tsc -b` checks. `test/unit/layerRules.test.ts` pins the rules to the table.
- Only `src/net/` imports `peerjs`; other layers go through `net`'s transport interface.
- `src/sim/` logs through `log` (`src/sim/log.ts`): `session` plugs in a sink with `setLogSink`; the default is a no-op. Never use `console` in sim, and never let logging change results.
- Never loosen these rules to make code pass; move the code to the right layer instead. Don't name a subfolder after a layer (`render/ui/`): relative imports are matched by folder name.
- Tests may import any layer.

## Before finishing a change

Run `pnpm lint && pnpm test && pnpm build && pnpm format`.

## Notes

- TypeScript is held at 6.0.x: typescript-eslint doesn't support TS 7 yet.
- Vite `base` is `./` so the build works from a GitHub Pages subpath.
