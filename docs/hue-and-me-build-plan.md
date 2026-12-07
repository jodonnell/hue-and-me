# Hue And Me — Game Design & Phased Build Plan

**Genre:** Two-player cooperative paint-store management simulation  
**Platform:** Desktop web browser (fully client-side static site; online co-op peer-to-peer)  
**Perspective:** Elevated isometric / three-quarter top-down  
**Round duration:** Three-minute opening period, then players finish remaining orders and end the day when ready

## Build checklist

Work through the chunks below in order with the `do-plan` skill. Each chunk is small enough to build, review and commit on its own. The phase sections after this checklist are the full spec; each chunk names the parts it covers. Only the current release is broken into chunks: break the next release down when this one is done, so it can use what was learned.

Release chunk ids: `1.x` = v0.1, `2.x` = v0.2, and so on.

### v0.1 — Multiplayer shared store (Phases 0–3)

- [x] **1.1 Project setup and app shell**
  - Add `pixi.js` and `peerjs` at their current major versions (check the registry; don't assume). No other runtime dependencies.
  - Create the folders from Phase 1's code layout (`src/sim/`, `src/net/`, `src/save/`, `src/session/`, `src/render/`, `src/ui/`) and a centralized config module in `src/sim/config.ts` (start with movement speed, tick rate, snapshot rate; later chunks add to it).
  - Replace the template `App.tsx` page with the game's app shell: a main menu with Host Game, Join Game, Continue, Settings and How to Play. Buttons may lead to placeholder screens. Remove the template's leftover copy and styles.
  - Enforce Phase 1's "Layer rules" with no new dependencies:
    - ESLint `no-restricted-imports`, configured per folder in `eslint.config.js`, matching the layer table (both `@/src/...` alias and relative imports, plus the banned packages).
    - A separate `tsconfig` for `src/sim/` with no DOM `lib` or DOM types, wired into `tsc -b` so browser APIs in the simulation fail `pnpm build`.
    - ESLint `no-restricted-globals` (browser globals) and `no-restricted-properties` (`Math.random`, `Date.now`, `performance.now`) for `src/sim/`.
  - Update CLAUDE.md's Layout section to describe the new folders and the layer rules (sim is pure and deterministic; Pixi draws the world; React draws the overlay; session wires them together).
  - **Done when:** the menu renders with all five options; a Testing Library test covers it; the template test is replaced; a test runs ESLint (via its Node API) on small in-memory sources placed in each folder and asserts that every forbidden import, browser global and nondeterministic call is reported, and that allowed imports are not; using `window` in `src/sim/` fails `tsc -b` (checked once by hand and noted); all checks pass.

- [x] **1.2 Simulation core and store layout**
  - Apply the layer-rule changes from `questions.md`: forbid `peerjs` in `src/session/` (lint table, tests, CLAUDE.md), and add the sim `log` abstraction described in "Layer rules".
  - In `src/sim/`: `GameState` types, a fixed-step `tick(state, inputs)` function, a seeded RNG, and plain-data state that serializes to JSON.
  - The starting store (Phase 2) as a tile grid defined in config: walls, entrance, register, customer queue area, front counter and pickup area, decorative aisles, employee opening, White base and sheen supply, one mixer, one manual lid station, one shaker, two-slot completed-paint shelf, disposal bin, locked warehouse door, and a small open area behind the front desk for future equipment. Mark employee-only vs customer tiles.
  - Two players spawn behind the front desk. Movement from directional input with wall and station collision (players slide along walls rather than sticking). Players collide with each other.
  - **Done when:** unit tests cover movement, collision, sliding, player–player blocking, spawn positions, and determinism (same inputs → same state, including after a JSON round trip).

- [x] **1.3 PixiJS renderer and local play**
  - `src/render/` owns a Pixi `Application` mounted once by a React component. Isometric projection with tested world↔screen conversion. Draws floor, walls, every station from 1.2, and players, with correct depth sorting.
  - Camera fits the whole store on screen and rescales with the window.
  - Placeholder art in the Phase 2 spirit (rounded, colored, shaded shapes; recognizable stations; teal and orange aprons; name labels above players), loaded through a single texture/atlas module so it can be swapped for sprite sheets later.
  - A "Local Test" entry (dev builds only) runs the sim in one browser with one keyboard-controlled player (the loop lives in `src/session/`; the UI hands the renderer a way to read state, since `render` cannot import `session`), so rendering and movement can be tried without networking.
  - **Done when:** projection math has unit tests; in a real browser the store renders, the player walks with WASD/arrows and collides with walls and stations.

- [x] **1.4 Cans, carrying and interaction**
  - Can entities with a unique id, location (player, slot, floor-free surfaces), base and an `open` state for now (production states come in v0.2; design the state field to extend to Phase 4's list).
  - Interacting with the White base supply creates an open can in the player's hands (sheen selection and inventory deduction come later). Players carry one can at a time.
  - Pick up / place (Space) on worktable-like slots: front counter, pickup area, shelf slots, and machine slots. Machines just hold a can for now. Disposal bin removes a can after a short confirm.
  - Nearest interactable object is highlighted with a contextual prompt. E is interact, Space is pick up/place (record which actions use which in "Decisions made").
  - All of these are commands processed by the sim in order, so two players can't take the same can.
  - **Done when:** tests cover create, pick up, place, slot occupancy, handoff via a surface, disposal, rejecting invalid commands, and two players grabbing the same can in the same tick (exactly one succeeds); works in local play.

- [x] **1.5 PeerJS rooms and lobby**
  - `src/net/` transport interface with a PeerJS implementation and an in-memory fake for tests. Typed message protocol with runtime validation of incoming messages.
  - Host Game creates a six-character room code (unambiguous characters), host peer id `hue-and-me-<CODE>`, and an invite URL with `?room=<CODE>`. Join Game accepts a code or opens from the URL.
  - Handshake checks the build version; mismatches are refused with a clear message.
  - Lobby: both players pick name and character (teal or orange apron, no duplicates) and toggle ready. Host starts the game when both are ready.
  - Broker host and ICE servers come from Vite env vars with public-PeerJS defaults; document them in README.
  - **Done when:** tests with the fake transport cover join, version mismatch, a full room (third peer refused), lobby state changes and start; two browser tabs can join each other via PeerJS.

- [x] **1.6 Networked play**
  - The host and guest loops live in `src/session/`. Host runs the sim at the configured tick rate and sends snapshots to the guest; the guest sends sequenced inputs and commands, validated by the host sim.
  - Guest predicts its own movement and reconciles with snapshots; other entities are interpolated. The host plays with no added latency.
  - Both players see each other move, carry, place and dispose of cans.
  - The store layout lives in `GameState`; send it only when it changes (or split static data out of snapshots) rather than in every 20 Hz snapshot.
  - Keep the guest's layout object identity stable between snapshots (the renderer rebuilds sprites when the layout reference changes), or compare a layout version.
  - Snapshots must not pile up on a slow link: expose the connection's buffered amount (or a drop-if-congested send) and skip or coalesce snapshots when it's high, so the guest always gets recent state.
  - Commands carry the focus the player saw (station, slot, action); the host applies a command only if it still matches the host's own `findFocus` for that player, otherwise rejects it. This stops a delayed guest press acting on a different can or slot than the one shown. Focus is still decided by the sim, never trusted from the client.
  - The host loop must tick from a timer, not `requestAnimationFrame`, so a hidden host tab doesn't freeze the game for the guest.
  - The renderer's `RenderFrame` has one interpolation alpha; the guest loop combines its predicted self with the interpolated partner into that shape (or extend `RenderFrame` if that gets awkward).
  - **Done when:** tests with the fake transport and simulated latency show guest prediction converging to the host state and guest commands that conflict with the host resolved by the host (e.g. both grab one can); two browser tabs play together smoothly.

- [x] **1.6b Test shortcuts (solo and two-tab seats)**
  - `?solo`: skip the menu and start a one-player game in this browser (the Local Test setup: one keyboard player, partner idle). Available in every build, not just dev.
  - `?seat=1` / `?seat=2`: two tabs in the same browser go straight into a two-player game with default names and aprons, auto-ready and auto-start once both seats are open. Seat 1 is the host. The tabs talk over a `BroadcastChannel` transport (a third `Transport` implementation in `src/net/`, no PeerJS or broker needed, works offline). Reloading a seat's tab rejoins as that seat (if reconnect isn't built yet, reloading either tab restarts the game for both).
  - `?seat=1&net=peer` / `?seat=2&net=peer`: the same over real PeerJS; seat 1 hosts and publishes its room code in `localStorage`, seat 2 reads it and joins.
  - These shortcuts only change how a game starts: the host still validates everything, and the handshake still checks versions. Unknown or invalid values fall back to the main menu. The README documents them.
  - **Done when:** tests cover URL parsing, the BroadcastChannel transport (behind the same transport tests as the fake, using an in-memory `BroadcastChannel` stand-in in jsdom), seat auto-start and the solo start; in a real browser, `?solo` plays, and two tabs with `?seat=1` and `?seat=2` play together, both over `BroadcastChannel` and with `&net=peer`.

- [x] **1.7 Disconnect, pause and reconnect**
  - Explain connection failures in plain words instead of PeerJS's raw message: e.g. for `negotiation-failed`, say the two networks couldn't connect directly and suggest trying another network; point to the TURN setup in the README.
  - Detect silently dead links with a protocol-level ping and idle timeout (PeerJS may take a long time, or never, to report a closed channel after a crash, Wi-Fi loss or sleep).
  - The host reconnects to the PeerJS broker after a broker disconnect (`peer.reconnect()`), and `createHostLobby` can reopen a specific room code.
  - If either player disconnects, the game pauses for both with a visible status.
  - The guest stores a reconnect token in localStorage and reclaims its character on rejoin. If the host leaves, the guest is told the room closed; the host can reopen the same room code (from the in-memory state if the tab survived, otherwise from the save added in 1.8) and the guest rejoins.
  - Resume only when both players mark ready again.
  - **Done when:** fake-transport tests cover guest drop/rejoin with token, stale/foreign token refused, host drop and reopen, pause/resume; manual two-tab test by closing and reopening the guest tab.

- [x] **1.8 Saves and save codes**
  - Reopening a room from a save: `createHostLobby` must accept an initial game state and lobby (names, aprons, the held guest place and its rejoin token if it was saved). Retry `idTaken` a few times with delays for a fixed room code, since the broker may hold the old id briefly after the previous tab closed.
  - Decide where the guest's rejoin tokens live. They are in `src/session/rejoinTokens.ts` today; `src/save/` can't import `net`, so either keep them in session or move the code parsing they need.
  - Campaign save format (Phase 1 "Saves") with a format version and migration hook. In v0.1 it holds what exists: player names and characters, and cans placed on the shelf. Later releases extend it.
  - Host autosave to localStorage (in v0.1, on a host "Save" action in the pause menu, until rounds exist in v0.2+), the Continue menu listing saved campaigns (load, delete), and the host sending a copy to the guest on save.
  - Save codes: `HUE1.<checksum>.<data>` with JSON → gzip (`CompressionStream`) → base64url. Copy to clipboard, download `.hue`, import by paste or file. Invalid, truncated or future-version codes are rejected with a clear message.
  - **Done when:** tests cover encode/decode round trip, checksum failure, truncation, unknown version, migration hook, localStorage list/load/delete; in a browser, exporting a save and importing it in another browser profile restores it.

- [x] **1.9 Controls, settings and HUD basics**
  - Key bindings for every Phase 3 action live in config; Settings lets each player remap them (stored in their own localStorage, with conflicts prevented and a reset button).
  - Settings also covers master/music/effects volume (stored only; audio comes later), UI scale and reduced motion.
  - HUD bottom-left (Phase 11): player name, carried item, current prompt. Ping, recipe book and orders keys may show "coming soon".
  - **Done when:** tests cover remapping, conflict handling, persistence and reset, and the HUD showing the carried item and prompt; remapped keys work in local and networked play.

### Decisions made

Defaults chosen during building, one line each, with the chunk that chose them.

- 1.1: Tick rate 20 Hz, one snapshot per tick (20 Hz), movement speed 4 tiles/s, all in `src/sim/config.ts`.
- 1.1: Dependencies: `pixi.js` 8.x and `peerjs` 1.x.
- 1.1: Layer import rules match paths by folder name, so a subfolder must not be named after another layer (e.g. `render/ui/`). Unnormalized paths (`../sim/../ui`, `//`) are refused.
- 1.1: Layer rules cover static imports, dynamic `import()` and type-position `import()`, in every JS/TS file extension.
- 1.1: Layer folders may not import `src/App.tsx` or `src/main.tsx`.
- 1.1: `src/sim/` also bans `globalThis`, all browser-only globals (including `console`, `setTimeout`, `crypto`), `Date()`/`new Date()` with no arguments, and triple-slash references.
- 1.1: `src/sim/` is type-checked by `tsconfig.sim.json` (ES2022 lib, no ambient types). Checked by hand: `window` in `src/sim/` fails `tsc -b` with TS2304.
- 1.1: The `@/*` alias is declared in the app and sim tsconfigs so alias imports type-check, not just bundle.
- 1.1: Menu navigation is local React state in `App.tsx`; the session store comes later.
- 1.2: Positions are integers at 1000 units per tile; speed is 200 units per tick (141 per axis on diagonals).
- 1.2: Players are 0.6-tile squares with axis-separated collision and wall sliding (no corner nudging); an obstacle a player already overlaps only allows moving away from it.
- 1.2: Players move in array order each tick (p1, then p2); each sees the other's already-moved position.
- 1.2: Input is `{ moveX, moveY }` in {-1, 0, 1}; `tick` sanitizes all input itself and treats malformed input as none.
- 1.2: The store layout lives in `GameState` (not only config) so later phases can change it.
- 1.2: Starting store is 14×13 tiles: supplies, mixer, lid station, shaker, 2-slot shelf and disposal bin along the back wall; pickup area, register, front counter and a one-tile employee opening along the desk; 3×2 open equipment area; locked warehouse door in the back wall. Player ids are `p1`/`p2`.
- 1.2: Stations have a `facing` side (where players use them) and, for register and pickup area, a `customerFacing` side.
- 1.2: Station slots: shelf 2, mixer/lid station/shaker 1, front counter 4, pickup area 3 (order bundles).
- 1.2: RNG is mulberry32 with its single-integer state in `GameState.rng`.
- 1.2: The sim log sink is module-global, receives copies of primitive-only data, and ignores sink errors; spawn tiles are validated when a game is created.
- 1.3: Isometric 2:1 tiles at 128×64 px, viewed from the south-east: north and west walls are tall back walls, south and east walls are low cutaways.
- 1.3: Movement keys are screen-relative (W walks up the screen); the keys → direction → `PlayerInput` path lives in `src/session/keyboard.ts`, with bindings by `KeyboardEvent.code` in `DEFAULT_KEY_BINDINGS`.
- 1.3: Depth order uses a topological sort over footprints (multi-tile counters break a plain x+y key); static objects are sorted once per layout and moving objects merged in each frame.
- 1.3: Placeholder art is generated in code behind one `ArtAtlas` interface keyed by `ArtKey`; object anchors sit at the footprint's north corner, characters at their feet.
- 1.3: The local loop runs on `requestAnimationFrame` with a fixed-step clock (catch-up capped at 5 ticks); moves over 1 tile snap instead of interpolating.
- 1.3: "Local Test" is a dev-only, lazy-loaded screen under a separate "Developer tools" menu; Pixi isn't in the production bundle yet.
- 1.3: Held keys are cleared on window blur, on Meta release (macOS drops keyups) and when the page is hidden.
- 1.4: E (interact) takes a can from the base supply and throws a can away at the bin; Space (pick up / place) takes from or puts into any slot (front counter, pickup area, shelf, mixer, lid station, shaker).
- 1.4: Commands carry no target: the sim resolves each player's focus (nearest actionable slot or station within `interactionReach` of 1 tile, player on the station's working side; ties go to the earlier station, then the lower slot) from the state at the start of the tick. Renderer and HUD show that same focus.
- 1.4: One command per player per tick; commands run in player order (p1, then p2) and are re-checked, so a contested can or slot goes to exactly one player.
- 1.4: Throwing a can away takes a second E within 1.5 s (`disposalConfirmSeconds`); the pending confirm is player state and is cancelled by walking away, putting the can down, or timing out.
- 1.4: Cans are always in a player's hands or a slot, never on the floor. Ids are `can-<n>` from `GameState.nextCanId`, never reused; what's carried and which slots are full are derived from `GameState.cans`.
- 1.4: Command key presses are queued in session (at most 3, auto-repeat ignored, cleared on blur or hide) and handed to the sim one per tick.
- 1.4: The contextual prompt text is shown in the bottom-left HTML HUD; the world shows an outline, brightened station and arrow marker.
- 1.5: The handshake requires the same `PROTOCOL_VERSION` (integer in `src/net/config.ts`, bumped when messages change) and the same build id (`<version>+<git short SHA>` from `pnpm build`, or a date stamp without git; `dev` under `vite dev` and tests); mismatches are refused with a "refresh the page" message.
- 1.5: Connection constants (code length and alphabet, timeouts, message caps) live in `NET_CONFIG` in `src/net/config.ts`; the game-facing name limit (`nameMaxLength: 16`) is in sim config.
- 1.5: Room codes are 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` via `crypto.getRandomValues`; a taken peer id gets a new code (up to 5 tries).
- 1.5: Lobby rules are pure functions in `src/sim/lobby.ts`; the host is authoritative and the guest sends only requests. A refused request gets `lobbyRejected` plus the current `lobbyState`.
- 1.5: The host is p1 in teal and the guest p2 in the free apron; aprons can be taken off to swap; changing your own name or apron clears your ready mark; an apron is required to be ready.
- 1.5: Names: control, format (`\p{Cf}`) and line-separator characters stripped, whitespace collapsed, at most 16 characters, at least one letter or number (so emoji-only names are refused); defaults "Player 1" / "Player 2".
- 1.5: Messages are JSON strings over reliable, ordered PeerJS data channels with 'raw' serialization; the host closes any other kind of channel, drops invalid messages, and closes connections whose first message isn't a valid `hello`.
- 1.5: PeerJS is lazy-loaded into its own chunk; `App` takes an injectable `createTransport` so tests use the in-memory fake.
- 1.5: An invite link opens Join Game with the code filled in (the player presses Join); leaving to the menu removes `?room=` and the remembered code.
- 1.5: Broker and ICE settings come from `VITE_PEER_*` and `VITE_ICE_SERVERS` env vars (documented in README), defaulting to the PeerJS cloud broker.
- 1.6: Protocol 2 adds `input` (`seq`, movement, action, `seenFocus`) and `snapshot` (`ack`, `layout` only when it changes, the rest of `GameState`); snapshots carry full state, no deltas.
- 1.6: A guest command carries the focus it saw (`PlayerInput.seenFocus`); `tick` runs it only if it matches the sim's own `findFocus` (a seen `dispose` also matches `confirmDispose` at the same bin, so a quick double E works online).
- 1.6: Host input queue: repeats a late guest's last movement for up to 3 ticks, drains extra waiting inputs two per tick after 3 ticks of backlog, never drops or merges commands, refuses repeated or already-used sequence numbers, hard cap 64 held inputs.
- 1.6: The host skips a snapshot while more than 4 KB waits on the connection; the next one carries the latest state.
- 1.6: The guest draws its partner and the partner's cans 2 ticks (100 ms) behind the newest snapshot (render clock speeds up or slows by up to 20%, jumps when more than 10 ticks off); its own player and cans come from its prediction and the newest snapshot; focus comes from the newest snapshot.
- 1.6: Guest prediction blocks against the partner's newest-snapshot position; commands are not predicted.
- 1.6: `RenderFrame` gained optional `playerAlpha` and `focus`.
- 1.6: Host and guest loops tick from a worker-backed timer (Blob URL worker, falls back to `setTimeout`) so hidden tabs keep ticking; host catch-up up to 40 ticks, guest 5.
- 1.6: The guest's game starts with the host's first snapshot; it gives up with a "refresh and start again" message after 10 s or 20 unreadable snapshots in a row. The host seed comes from `crypto.getRandomValues`.
- 1.6: A disconnect stops the game and leaves the last frame with a notice and "Back to menu" (pause and reconnect come in 1.7).
- 1.6: Game-rule numbers live in `src/sim/config.ts`; connection and sync constants in `NET_CONFIG` (`src/net/config.ts`).
- 1.6b: `?solo` (also `=1`/`=true`) opens the solo game in every build; `?seat` accepts only `1`/`2` and `net` only `tabs` (default) or `peer`; conflicting or repeated shortcuts open the menu; `?solo` wins over `?room=`.
- 1.6b: Seat tabs talk on one BroadcastChannel (`hue-and-me-tabs`) using addressed envelopes (filtering, not authentication; the host still validates everything). Listen waits 150 ms for a holder, simultaneous probes are settled by a random nonce, connect gives up after 1 s.
- 1.6b: Over BroadcastChannel seat 1 uses room code `SEATAB`; over PeerJS it opens a fresh room and publishes `{code, at}` in localStorage, removed on leave and page hide.
- 1.6b: Each seat is held by a Web Lock (waited for up to 2 s, so a reloading tab can let go); a second tab for the same seat is refused. A failed seat releases its lock and offers Try again.
- 1.6b: Over PeerJS, seat 2 tries each published code once, then polls localStorage (no network) until it changes; other failures back off from 2 s to a 30 s cap; it gives up after 10 minutes with Try again.
- 1.6b: If either seat leaves mid-game, the game restarts for both. Seats play as "Seat 1" (teal) and "Seat 2" (orange). Leaving a shortcut game removes the shortcut from the address.
- 1.7: Connection errors are mapped to plain messages in `src/net/connectionErrors.ts` (e.g. `negotiation-failed` suggests another network or a TURN relay, per the README).
- 1.7: Protocol 3 adds `hello.token`, `welcome.token`/`inGame`, `resumeReady`, `pause`, `closed`, `replaced`, `ping`; refusal reasons are `version`, `full` and `held` (a place held for a dropped guest).
- 1.7: Heartbeat: both sides ping every 1 s; any message counts as alive; 6 s of silence closes the link. Runs on the worker timers.
- 1.7: Pause is host-owned session state (not in `GameState`, so not saved), with pure rules in `src/sim/pause.ts`; the host doesn't tick while paused. A drop clears ready marks; resume follows a 3 s countdown once nobody is away and both are ready; key presses made while paused are discarded.
- 1.7: Rejoin tokens are 16 crypto bytes (hex), one per guest place per lobby, stored in localStorage (`hue-and-me-rejoin`, last 8 rooms) by `src/session/rejoinTokens.ts`. The newest connection with a valid token wins; the older gets `replaced` and stops.
- 1.7: The guest retries immediately, then after 1, 2, 4, 8, 8… s for 60 s, then offers Try again; the host reconnects to the broker with backoff from 1 s capped at 8 s. A drop before the first snapshot ends the room with "join again with the same code".
- 1.7: The host sends `closed` on Leave and page hide; a locally closed PeerJS connection stays up 250 ms so the last message gets out.
- 1.7: Seat 2 reload rejoins and both seats auto-ready; seat 1 reload still restarts for both. The Ready button takes focus so Enter works.
- 1.8: Campaign types and capture/restore live in sim (`src/sim/campaign.ts`); the save record, validation, migrations (`MIGRATIONS[n]`, n → n+1), codes and storage in `src/save/`; when to save and sending copies in session. Rejoin tokens stay in `src/session/rejoinTokens.ts` (save can't import net).
- 1.8: A v0.1 save holds id, label, created/saved times, room code, which player this browser played (`selfId`), `fromPartner`, both players' names and aprons, and the cans on the shelf. Saves hold no rejoin tokens; a continued room's partner place goes to whoever joins (saved apron offered, saved name if they typed none).
- 1.8: Save codes are `HUE1.<CRC-32 hex>.<base64url(gzip(JSON))>`; codes up to 64K characters, unpacked JSON up to 256 KB (decompressed in 4 KB slices), labels 40 characters, 64 stored cans, 20 campaigns in `localStorage` key `hue-and-me-saves`.
- 1.8: Esc (`cancel` binding) opens a host-only game menu (Resume, Save, Leave) that pauses both players (protocol 4: `pause.menu`, `campaignSaved`). On close, players who were playing when it opened count as ready; anyone who dropped or returned meanwhile must press Ready. Solo has no Save in v0.1.
- 1.8: On save the host sends the guest a copy without the token; a save made while the guest is away is sent when they rejoin. The guest keeps copies of one campaign per room, refuses copies dated over 10 minutes ahead of its clock, and a partner copy only replaces other partner copies in a full list.
- 1.8: Continue reopens the saved room code (retrying a taken id 5 times at 1, 2, 4, 8 s), then opens under a new code and says so; restored cans go back to their own shelf slot, else the first free one, else they're dropped; spawn positions are fresh.
- 1.8: Importing an older code of a campaign this browser has a later save of is refused (delete the later save first); store results (`stored`, `alreadySaved`, `newerKept`, `evicted`, `failed`) drive accurate messages.
- 1.9: Settings (key bindings, volumes, UI scale, reduced motion, remembered name and apron) live in `src/session/settings.ts` under `localStorage` key `hue-and-me-settings`; they're client-only and never sent to the partner. Defaults for keys stay in `DEFAULT_KEY_BINDINGS`.
- 1.9: Each action has a main key and an optional second key; hammer is "hold Interact". Choosing a key another action uses swaps them; an action can't lose its only key. Esc is always Cancel's main key; Esc while choosing a key cancels.
- 1.9: Bindable keys: letters, digits, number pad, arrows, punctuation, Shift, Space, Tab, Enter and editing keys (not Ctrl/Alt/Cmd, Caps Lock or F-keys). In-game shortcuts ignore modifier combinations.
- 1.9: Tab is the recipe-book key and is captured only while playing and not paused. Recipe book, orders and ping show "coming soon" hints bottom-right.
- 1.9: Stored settings are parsed field by field; an action left without a key gets its free default keys, else the first free letter or digit, keeping the rest of the remap.
- 1.9: Volumes default to master 80, music 70, effects 80 (stored only). UI scale 80–150% scales the HTML overlay via `--ui-scale`, never the canvas. Reduced motion follows the system by default (On/Off override) and stops walk bob, highlight pulse, arrow bounce and CSS transitions.
- 1.9: The lobby remembers the last name and apron you pick; as a guest it replaces a continued campaign's saved partner name. Settings is reachable only from the main menu in v0.1.

## Phase 0 — Development instructions

Build a functional cooperative game incrementally. Complete and test each phase before proceeding. Keep recipes, prices, timers, inventory and progression in centralized configuration. Use original artwork and modular TypeScript code. Test with two separate browser clients. Preserve existing functionality and maintain a development checklist.

## Phase 1 — Architecture and multiplayer

The game is entirely client-side and uses this repo's stack, React 19, TypeScript and Vite, plus PixiJS for the game world. It is deployed as a static site (GitHub Pages). There is no game server, database or Docker. Two players connect peer-to-peer over WebRTC using PeerJS. The **host's browser is authoritative**: it runs the simulation, validates every action and owns the save. The guest's browser sends inputs and renders the state it receives from the host.

Code layout:

- `src/sim/`: pure game rules and centralized config. No DOM, PixiJS, React or networking. Fixed-step tick, deterministic given its inputs, unit-tested with Vitest.
- `src/net/`: PeerJS connection, message protocol, snapshot/input sync.
- `src/render/`: PixiJS isometric renderer, animation, effects and camera.
- `src/save/`: save format, localStorage persistence and save-code import/export.
- `src/session/`: wires the layers together: the host loop (run sim, send snapshots, autosave), the guest loop (send inputs, predict, reconcile), local test play, and the store React reads.
- `src/ui/`: React menus, lobby, HUD, recipe book, purchasing, results, settings.

### Layer rules

Each folder may only import from the layers listed for it. Lint and the type checker enforce this (chunk 1.1), so a violation fails the checks.

| Folder         | May import                                | Must not import                                                |
| -------------- | ----------------------------------------- | -------------------------------------------------------------- |
| `src/sim/`     | nothing outside itself                    | any other `src/` folder, `react`, `pixi.js`, `peerjs`          |
| `src/net/`     | `sim` (commands, state types)             | `save`, `session`, `render`, `ui`, `react`, `pixi.js`          |
| `src/save/`    | `sim`                                     | `net`, `session`, `render`, `ui`, `react`, `pixi.js`, `peerjs` |
| `src/session/` | `sim`, `net`, `save`                      | `render`, `ui`, `react`, `pixi.js`, `peerjs`                   |
| `src/render/`  | `sim` (reads state)                       | `net`, `save`, `session`, `ui`, `react`, `peerjs`              |
| `src/ui/`      | `sim`, `net`, `save`, `session`, `render` | `pixi.js` directly (goes through `render`), `peerjs` directly  |

- `src/sim/` also cannot use browser APIs (`window`, `document`, `localStorage`, `requestAnimationFrame`, ...): it is type-checked without DOM types.
- `src/sim/` must be deterministic: no `Math.random`, `Date.now` or `performance.now`. Use the seeded RNG and the simulation's tick time. Time and randomness enter only as inputs.
- Only `src/net/` imports `peerjs`; everything else uses `net`'s transport interface.
- `src/sim/` logs through its own `log` abstraction (a sink the host plugs in from `session`, defaulting to a no-op), never `console` directly. Logging must never change simulation results.
- `src/main.tsx` and `src/App.tsx` sit at the top and may import anything.
- Tests may import any layer they test.

### Rendering and UI split

- **PixiJS (WebGL) draws the game world**: store, characters, customers, cans, machines, and everything attached to world objects: order numbers above customers, patience meters, interaction prompts and highlights, machine progress rings, floating revenue. It also handles sprite-sheet animation, filters (highlight glow, soft shadows, warm tint, high contrast), particles, isometric depth sorting (`zIndex` on sortable containers) and the camera (one container for pan, zoom and screen shake). PixiJS is a renderer only; game rules never live in it. Use the current major version.
- **The renderer is driven directly, not through React.** `src/render/` owns the Pixi `Application`, reads the latest simulation state each frame (interpolated for the guest) and updates display objects. Do not use `@pixi/react`. React only mounts the canvas element once.
- **React draws screen-space UI as an HTML overlay** on top of the canvas: the edge HUD, order tickets, menus, lobby, recipe book, purchasing, results, settings, key remapping and save import/export. HTML gives text input, scrolling, focus, clipboard, file pickers, screen-reader support and UI scaling for free.
- **One small store in `src/session/` bridges the simulation and React.** Components subscribe with `useSyncExternalStore` and selectors, and re-render only when the values they show change (e.g. the round timer once per second, not every frame).
- Sprite sheets are loaded through Pixi's asset loader from swappable atlases so placeholder art can be replaced without code changes.

- Main menu: Host Game, Join Game, Continue, Settings, How to Play.
- Host creates a private room with a six-character code. The host's PeerJS ID is derived from the code (e.g. `hue-and-me-<CODE>`), and the invitation URL is the game URL with `?room=<CODE>`. The second player joins by URL or by typing the code. Both select characters, names and ready status. Host starts rounds.
- Signaling uses the public PeerJS broker by default. The broker host and ICE servers (STUN, optional TURN for restrictive networks) are configurable through Vite env vars so a self-hosted PeerServer can be swapped in later.
- The host ticks the simulation at a fixed rate (e.g. 20 Hz) and sends snapshots or deltas over a reliable data channel. The guest sends sequenced inputs and commands. The guest predicts its own movement and reconciles against host snapshots, and interpolates every other entity.
- Synchronize movement, orders, customers, machine timers, cans, cash, purchases, inventory and layout.
- Pickups, machine reservations, deliveries and purchases are commands applied by the host simulation one at a time, so they are atomic and cannot duplicate. Guest messages are untrusted: validate their shape and legality before applying.
- The connection handshake checks the build version and refuses mismatched clients.
- Pause when either player disconnects. A guest reconnects with a session token kept in localStorage and reclaims their character. If the host leaves, the room closes; the host can reopen it from the save with the same room code and the guest rejoins. Resume when both players are ready.

### Saves

- The host's browser autosaves the campaign to localStorage at the end of every round (after round-end review). Continue loads the most recent campaign; saved campaigns can be listed, loaded and deleted.
- Saves hold campaign state only, never mid-round state: round number, cash, lifetime stats, unlocks, inventory, equipment layout, stored and unfinished cans, paused machine timers and player names/characters.
- **Save codes:** any save can be exported as a text code and imported again. Encoding: JSON → gzip (`CompressionStream`) → base64url, with a prefix carrying the format version and a checksum, e.g. `HUE1.<checksum>.<data>`. The checksum catches truncated or mistyped pastes. Offer Copy to Clipboard and Download (`.hue` file); import by pasting a code or choosing a file from the Continue menu.
- At the end of each round, the host also sends the save to the guest, who keeps a copy. Either player can then continue the campaign as host.
- Save codes are not encrypted or tamper-proof; the game is co-op, so editing a save only affects the people playing it. On import, validate the structure and value ranges, reject invalid codes with a clear message, and migrate older format versions.
- Guests store only their name, settings, key bindings and reconnect token.

**Acceptance:** Two browsers on different machines can join with a room code, move, interact and reconnect reliably. A save exported as a code and imported in another browser restores the same campaign.

## Phase 2 — Art direction and store

Create original visuals inspired by the playful cartoon aesthetic of Uncooked: rounded exaggerated equipment, expressive short characters, oversized heads, soft shadows, warm lighting, vibrant paint colors and miniature-diorama presentation. Avoid photorealism and generic geometric placeholders in the finished game.

Starting store: entrance, register, customer queue, front counter and pickup area, decorative brush and paint sample aisles, employee opening, White base and sheen supplies, one mixer, one manual lid station, one shaker, two-slot completed-paint shelf, disposal bin and locked warehouse door. Leave limited open floor behind the front desk (room for a few pieces of equipment) so players can buy equipment and rearrange the layout before the warehouse opens. Both players spawn behind the front desk. Customers cannot enter employee areas. Retail shelves are decorative.

Warehouse: bulk supplies, additional bases, pigment racks, mixers, shakers, auto-lid machines, worktables, storage and expansion space. Initially inaccessible. Keep the original front counter useful throughout progression.

Camera: initially fit the entire store on screen; later follow each player independently at the same viewing angle with optional zoom-out. Animate walking, carrying, mixing, lid placement, hammering, shaking, customer browsing, impatience and transactions. Paint cans visibly reflect production state.

**Acceptance:** Navigable, readable store with collisions and recognizable equipment.

## Phase 3 — Movement and interaction

| Action             | Key           |
| ------------------ | ------------- |
| Movement           | WASD / arrows |
| Interact / confirm | E             |
| Pick up / place    | Space         |
| Hammer             | Hold E        |
| Recipe book        | Tab           |
| Active orders      | Q             |
| Ping               | F             |
| Cancel             | Esc           |

Distinct employee aprons (teal and orange), player names and configurable controls. Highlight nearby interactable objects and display contextual prompts. Each player carries one can; worktables and machines hold cans independently. Physical transportation and handoffs are required. Either player can perform every job. No permanently assigned roles.

## Phase 4 — Paint recipes and production

Every customer places an order of one or more cans; each can specifies a color and sheen. Order size grows with progression (default: 1 can in rounds 1–4, up to 2 from round 5, up to 3 from round 10; configurable). Each color has an ID, display swatch, base, pigment quantities, complexity and unlock requirement. Sheen is independent of recipe.

Bases: White, Neutral, Deep, Ultra Deep. Initially White only. Sheens: Matte and Semi-Gloss initially; unlock Eggshell, Satin and High-Gloss. Pigments: Red, Blue, Yellow, Green, Black, Magenta, Cyan, Brown. Consume one base and one sheen unit per can.

| Color          | Base       | Pigments                    | Complexity |
| -------------- | ---------- | --------------------------- | ---------: |
| White          | White      | None                        |          1 |
| Cotton Candy   | White      | Red 2                       |          1 |
| Sky Blue       | White      | Blue 3                      |          1 |
| Peach Fuzz     | White      | Red 2, Yellow 3             |          2 |
| Baby Blue      | White      | Blue 5, Green 2, Yellow 1   |          3 |
| Mint Condition | White      | Green 4, Blue 1             |          2 |
| Lilac Attack   | White      | Blue 3, Magenta 4           |          2 |
| Butter Up      | White      | Yellow 5, Brown 1           |          2 |
| Guac Talk      | Neutral    | Green 6, Yellow 4, Brown 1  |          3 |
| Coral Chaos    | Neutral    | Red 6, Yellow 3, Magenta 2  |          3 |
| Mauve Over     | Neutral    | Magenta 5, Blue 3, Brown 2  |          3 |
| Dijon Vu       | Neutral    | Yellow 8, Brown 3, Red 1    |          3 |
| Plum Luck      | Deep       | Magenta 8, Blue 5, Black 2  |          4 |
| Blue Monday    | Deep       | Blue 10, Cyan 3, Black 2    |          4 |
| Moss Boss      | Deep       | Green 8, Brown 4, Black 2   |          4 |
| Berry Drama    | Deep       | Magenta 9, Red 5, Blue 3    |          4 |
| Midnight Snack | Ultra Deep | Blue 12, Black 6, Magenta 2 |          5 |
| Inkognito      | Ultra Deep | Black 10, Blue 5, Cyan 3    |          5 |
| Grape Escape   | Ultra Deep | Magenta 10, Blue 8, Black 3 |          5 |
| Drama Queen    | Ultra Deep | Red 12, Magenta 6, Black 4  |          5 |

These are fictional game formulas. Names must be one or two words. Both players independently access a searchable recipe book with swatches, bases, ingredients, prices and pinned recipes. Opening it does not pause the game. Do not automatically enter recipes.

### Production workflow

1. Collect base and select sheen; deduct inventory and create open can.
2. Bring can to mixer; manually select pigment quantities. The player is locked in place in the mixer panel while entering the formula, and the other player cannot see the entry. Once confirmed, the mixer dispenses each unit in approximately 0.25 seconds and an icon above the machine shows the color being made (the recipe name if the formula matches one, otherwise a "custom mix" swatch). Consumed pigment cannot be recovered. Missing pigment can be added, but excess cannot be removed.
3. Apply a loose lid at the lid station.
4. Hold E for 2.5 seconds to hammer. Releasing pauses animation and preserves progress; either player can resume. Show progress and impact animation.
5. Load sealed can into shaker. Reject unsealed cans. Run exactly 15 seconds, unattended, with a circular clock filling clockwise. Vibrate and play completion chime; machine remains occupied until unloaded.
6. Retrieve the finished can. Either deliver it straight to the customer, or place it in the front-counter pickup area, where it marks that item ready and joins the bundle for that customer's order.
7. Deliver to the customer by interacting while carrying a single can or a bundle from the pickup area. Validate exact base, sheen, pigment recipe and production state for each can against the order's undelivered items. Each delivered can is paid immediately without returning to the register. The order is complete, and the customer leaves, once every item has been delivered.

The two-slot shelf is separate from the pickup area: it only stores completed paint for later orders (Phase 9).

Each unique can tracks location, carrier, base, sheen, pigment amounts, lid and hammer progress, shaker progress, cost and optional order assignment. States: open, pigmented, loose lid, partially hammered, sealed, shaking, finished, ready, stored, sold/discarded ("ready" means waiting in the pickup area as part of an order's bundle). Validate every transition in the host simulation.

## Phase 5 — Customer AI and orders

Customers enter offscreen, queue at register, and reveal orders only when a player interacts with the first customer (approximately one second). After ordering, customers browse aisles, examine samples or wait to the side. Use simple pathfinding and avoid blocking employees.

Shared tickets show order number, customer ID, each item (color swatch/name, sheen, price, status: to do, in progress, ready in pickup, delivered), patience, and overall status. Optional nonexclusive assignment to a player. Selecting ticket highlights customer; show order number above customer.

Queue patience: 45 seconds initially. Production patience by complexity 1–5: 80, 95, 110, 125, 140 seconds, with small variations. Facial-expression and circular meter progress from happy (75–100%) to neutral (50–75%), impatient (25–50%), angry (1–25%) and abandonment at zero. Animate watch checking, crossed arms and angry departures.

Successful delivery: cash-register sound, floating dollar amount, shared revenue increment exactly once per can. When the last item is delivered: smiling customer, ticket removed, customer exits. Wrong paint is rejected with clear feedback.

Abandonment: close ticket, record lost customer, leave paint physically present. Finish and store, reuse for an identical order or discard without refund.

## Phase 6 — Rounds and progression

Each round (a business day) has a 180-second opening period. Before starting, show unlocks, demand forecast and inventory; both ready, then three-second countdown. Customers arrive only during the opening period. When it ends, the doors close: no new customers arrive, but customers already inside keep waiting (their patience still runs) and players keep working. After closing, players can also make extra paint and store it on the shelf for the next day. Players end the day when both are ready (host confirms); any customer still waiting then leaves and counts as lost. Then show results. No production between rounds outside the after-closing period. Unfinished cans can be retained or discarded; unfinished machine timers resume next round. Completed cans must occupy persistent shelf slots or be discarded during round-end review.

Results: served/lost customers, sales, material cost, waste, stored value, average fulfillment time, satisfaction, operating profit, available cash and lifetime sales. Optional bronze/silver/gold performance ratings.

| Rounds | Demand | Unlocks                                 |
| ------ | ------ | --------------------------------------- |
| 1–2    | 3–5    | White base, Matte, Semi-Gloss, 3 colors |
| 3–4    | 5–7    | Pastels, Eggshell                       |
| 5–6    | 7–9    | Warehouse, Neutral, 2-can orders        |
| 7–9    | 8–11   | Satin, additional pigments              |
| 10–12  | 10–13  | Deep, advanced recipes, 3-can orders    |
| 13–15  | 12–16  | High-Gloss, automation                  |
| 16–20  | 15–19  | Ultra Deep, expansion                   |
| 21+    | 17–24  | Endless advanced demand                 |

Demand is counted in cans, not customers. Demand ranges are tuning targets. Size them against shaker capacity: one standard shaker makes at most 12 cans in the 180-second opening (more with after-closing time). Make sure the economy lets players afford a second shaker by about rounds 7–9 and roughly three shakers' worth of capacity (extra shakers, express or dual shakers) by round 16, before demand requires it. Check this with a simple economy simulation once v0.3 exists. Randomize arrivals, avoid overwhelming players before equipment is available. Unlock based on rounds, lifetime sales and purchases. Unlocked products may be ordered even if out of stock. Increase difficulty through volume, complexity, bursts and logistics rather than patience alone.

## Phase 7 — Pricing and economy

Starting cash $150, starting equipment and materials included. Shared finances.

All money is whole dollars: cash, prices, costs, tips and discounts. Wherever a formula produces a fraction, round once to the nearest dollar, half up.

Selling price = round(base price + sheen premium + 1.25 × pigment units + complexity premium).

| Base       | Price component | Material cost |
| ---------- | --------------: | ------------: |
| White      |             $24 |            $9 |
| Neutral    |             $30 |           $12 |
| Deep       |             $38 |           $16 |
| Ultra Deep |             $46 |           $21 |

| Sheen      | Price premium | Material cost |
| ---------- | ------------: | ------------: |
| Matte      |            $0 |            $2 |
| Semi-Gloss |            $5 |            $3 |
| Eggshell   |            $4 |            $3 |
| Satin      |            $7 |            $4 |
| High-Gloss |           $12 |            $6 |

Pigments are bought in packs priced in whole dollars (10 for $4, 25 for $10, 50 for $20); a can's recorded material cost is base + sheen + round($0.40 × pigment units). Complexity premiums for levels 1–5: $0, $4, $10, $18, $30.

| Order                     | Sale | Material cost | Gross profit |
| ------------------------- | ---: | ------------: | -----------: |
| White Matte               |  $24 |           $11 |          $13 |
| Cotton Candy Semi-Gloss   |  $32 |           $13 |          $19 |
| Sky Blue Matte            |  $28 |           $12 |          $16 |
| Baby Blue Matte           |  $44 |           $14 |          $30 |
| Guac Talk Satin           |  $61 |           $20 |          $41 |
| Plum Luck Satin           |  $82 |           $26 |          $56 |
| Midnight Snack High-Gloss | $113 |           $35 |          $78 |

Optional tips, paid when an order completes: 10% of the order total above 75% remaining patience, 5% at 50–75%, none below 50%. Inventory purchases reduce cash once; consumption does not charge cash again. Recognize cost of goods sold and waste separately. Stored paint retains material value. Equipment purchases separate from operating profit. Emergency supplier credit prevents campaign softlocks. Starting default (tune in playtesting): offered between rounds when the players cannot make any unlocked color from stock and cannot afford the basics to do so; up to $60 of White base, Matte and starter pigments; repaid automatically from the next sales with a 20% surcharge; one credit outstanding at a time.

Starting defaults for metrics (tune in playtesting):

- **Satisfaction:** the average, over every customer of the day, of their remaining patience fraction when their order completed; lost customers count as 0. Shown as a percentage.
- **Ratings:** bronze for at least 60% of customers served; silver for at least 80% served and at least 60% satisfaction; gold for 100% served and at least 75% satisfaction.

## Phase 8 — Inventory and purchasing

Starting supplies: 12 White base cans, 8 Matte units, 8 Semi-Gloss units, 30 Red and 30 Blue pigment units. Lids unlimited and included in base cost. Unlock other supplies with recipes.

Starting capacities: 20 total bases, 30 total sheen units, 75 units per pigment, two finished cans. Track raw materials, finished and unfinished cans. HUD displays quantities and low-stock/out-of-stock indicators.

Between rounds, shared purchasing interface with results, base, sheen, pigment, equipment, storage, expansion and demand tabs. Either player edits shared cart; both approve and host confirms. Show current and projected quantities, prices, totals and remaining cash. Validate capacity and funds server-side. Deliver before next round.

Package sizes: bases/sheens 1, 5, 10; pigments 10, 25, 50. Optional 5% medium and 10% large discounts. Forecast approximate demand and likely bases, sheens and pigments, but not exact orders.

## Phase 9 — Finished paint and waste

Persistent shelf initially holds two completed cans, visibly labeled with color/name/sheen. Matching new order highlights stored can; retrieve and deliver without reprocessing. Exact recipe and sheen required. Storage persists indefinitely across rounds.

| Storage capacity | Upgrade cost |
| ---------------- | -----------: |
| 2                |     Included |
| 4                |         $100 |
| 8                |         $250 |
| 16               |         $500 |
| 24               |         $800 |

Physically expand storage. Disposal requires short confirmation, removes can, frees slot, records wasted material and gives no refund. Worktables hold temporary cans but cannot bypass persistent completed-paint capacity at round end.

## Phase 10 — Warehouse and equipment

Unlock initial warehouse after four completed rounds, 18 cans sold and $250 purchase. Unlock advanced bases and production equipment as progression permits.

| Equipment          |   Cost | Function                               |
| ------------------ | -----: | -------------------------------------- |
| Worktable          |    $60 | Two temporary cans                     |
| Supply rack        |   $100 | Raw capacity                           |
| Manual lid station |   $125 | Parallel hammering                     |
| Shaker             |   $250 | 15 seconds per can                     |
| Mixer              |   $350 | Parallel mixing                        |
| Auto-lid hammer    |   $500 | Apply/seal lid unattended in 3 seconds |
| Express shaker     |   $700 | 10 seconds per can                     |
| Advanced mixer     |   $850 | Twice as fast pigment dispensing       |
| Dual shaker        | $1,100 | Two independent 15-second cycles       |

Standard equipment remains useful. Advanced mixers still require manual formula entry. Auto-lid machine holds one can; either player retrieves it.

| Expansion           |   Cost |
| ------------------- | -----: |
| Initial warehouse   |   $250 |
| Warehouse extension |   $650 |
| Bulk supply room    | $1,200 |
| Production annex    | $2,000 |

Each expansion adds navigable floor space. Between rounds allow grid-based equipment placement (in the open area behind the front desk from the start, and in each expansion once bought), rotation and free rearrangement. Validate collision, doors, pathways and machine accessibility. No placement during rounds. Bulk inventory and advanced bases live in warehouse; original front counter handles simpler production. Roles emerge naturally and remain interchangeable.

## Phase 11 — UI and cooperation

HUD: top left round/cash/revenue, top center timer and order tickets, top right served/lost/satisfaction, bottom left player/carried item/prompt, bottom right stock warnings and recipe/communication shortcuts. Keep play area unobstructed.

Tickets show swatch, name, sheen, ID, price, patience, optional assignment and production status. Machine indicators show available, occupied, processing, complete, missing ingredients or invalid state. Use icons, labels, sound and animations; never rely exclusively on color.

Ping customers, machines, orders, storage, shortages and locations. Quick messages: I'll take this order; Paint is ready; Need help; Out of stock; Shaker available; Check warehouse; Take this customer; Paint in storage. Built-in voice chat not required.

Accessibility: volume controls, remappable keys, UI scaling, high contrast, reduced motion and screen shake, descriptive color labels.

## Phase 12 — Audio and polish

Original or appropriately licensed playful, upbeat, slightly jazzy instrumental soundtrack. Increase intensity near round end if desired. Distinct sounds for door bell, order, pickup/place, pigments, lid, hammer, shaker start/finish, sale, impatience, abandonment, stock warning, upgrades and round completion.

Add pigment droplets, can bounce, hammer particles, shaker vibration, floating revenue, completion checkmarks and subtle celebration. Decorate with paint-stained aprons/worktables, swatch posters, fictional brands, cartons, signage and animated doors. Preserve readability.

## Phase 13 — Tutorial

Optional scripted cooperative tutorial: Cotton Candy Matte. Teach movement, order taking, recipe book, base and sheen selection, pigments, lid, interruptible hammering, shaker, customer delivery, storage and purchasing. Introduce warehouse mechanics later as unlocked.

## Phase 14 — Testing and deployment

- Multiplayer: rooms, movement, concurrent pickups and machine interactions, inventory, shared purchases, guest and host reconnects, round transitions, version mismatch.
- Saves: localStorage autosave, save-code round trip, rejection of corrupted or truncated codes, migration from older format versions, guest copy of the save.
- Simulation rules in `src/sim/` are covered by Vitest unit tests without a browser or network; the PeerJS layer is tested against an in-memory fake transport. React UI is tested with Testing Library in jsdom. The PixiJS renderer needs WebGL, so it is not unit-tested; it is checked by playtesting and, if useful later, browser-based screenshot tests.
- Production: reject wrong base/sheen/pigments, reject loose lids, preserve hammer progress, exact 15-second shaker, prevent duplicate collection, persist stored cans, preserve abandoned paint.
- Economy: credit sales once, charge purchases once, enforce cash/capacity, recognize waste and stored value correctly, test emergency credit.
- Playtest early game (relaxed), middle game (division of labor), late game (busy logistics). Tune for coordination rather than arbitrary difficulty.
- Target 60 FPS on modern browsers, responsive input, 30 customers in the store at once and Chrome/Edge/Firefox/Safari compatibility.
- Deliver source, README and development instructions. Deploy as a static site to GitHub Pages with `pnpm run deploy`. Document the env vars for the PeerJS broker and ICE/TURN servers. Testing online play locally: two browser tabs or two machines against `pnpm dev`.

## Playable release milestones

| Release | Phases | Objective                                  |
| ------- | ------ | ------------------------------------------ |
| v0.1    | 0–3    | Multiplayer shared store                   |
| v0.2    | 4–5    | Full paint production and customers        |
| v0.3    | 6–9    | Rounds, finances, inventory and storage    |
| v0.4    | 10–11  | Warehouse, equipment and cooperation       |
| v1.0    | 12–14  | Polish, tutorial, balancing and deployment |

## Design notes

The 15-second shaker establishes a theoretical ceiling of 12 cans per standard machine during the 180-second opening (24 for two, 36 for three), plus whatever the after-closing period adds. Actual throughput is lower due to loading, travel, preparation and delivery. Express shaker theoretical ceiling is 18, dual shaker 24. Use these bottlenecks to make investment and layout meaningful.

Prioritize the complete production loop before warehouse expansion. The strategic tension is spending shared cash on immediate inventory versus longer-term production and storage capacity. Every expansion should create new opportunities for cooperation, specialization and efficiency.

All proposed prices, timing values, progression gates and technical choices are configurable starting points, not playtested final balance. The game is a static site with no backend of its own; the only external service is the PeerJS signaling broker, which is needed only to connect two players (gameplay data then flows directly between browsers).

Open questions and defaults awaiting the user's input are tracked in `questions.md`.

## Later ideas

Gameplay ideas proposed after this plan was written (rule-based color mixing by volume, color codes, colorblind accessibility, commercial customers, business days with after hours, reviews, spills, supplier lead times, alternative recipes, mixer memory, automation, rent, IT infrastructure) are collected in `ideas.md`. They are not part of the spec until adopted into a phase. Several would replace mechanics in Phases 4, 6, 8 and 13 (listed under "Conflicts with the current plan" there), so review them before breaking down v0.2.
