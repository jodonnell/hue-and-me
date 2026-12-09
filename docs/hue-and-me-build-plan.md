# Hue And Me — Game Design & Build Plan

**Genre:** Two-player cooperative paint-store management simulation  
**Platform:** Desktop web browser (fully client-side static site; online co-op peer-to-peer)  
**Perspective:** Elevated isometric / three-quarter top-down  
**Day length:** Three-minute opening period, then players finish remaining orders and end the day when ready

## Build checklist

**Progress** (updated with every subtask commit):

| Task | Goal                                        | Done     |
| ---- | ------------------------------------------- | -------- |
| 1    | Multiplayer shared store                    | 11/11 ✅ |
| 2    | Paint production and customers              | 13/13 ✅ |
| 3    | Days, finances, inventory and storage       | 7/7 ✅   |
| 4    | Warehouse, equipment and cooperation        | 7/7 ✅   |
| 5    | Polish, tutorial, balancing and deployment  | 11/11 ✅ |
| 6    | Playtest feedback: readability and upgrades | 6/9      |

How this plan is organized:

- **Spec sections** (after this checklist, e.g. "Mixing spec", "Customers spec") describe what the game is, by topic. They're named, not numbered, and say nothing about build order.
- **Tasks** (Task 1, Task 2, …) are the main pieces of work, each ending in a playable game; each builds a few spec sections (see "Playable milestones").
- **Subtasks** are the build steps inside a task, numbered task.step: subtask `2.2` is the second step of Task 2. Work through them in order with the `do-plan` skill; each is small enough to build, review and commit on its own, and names the spec parts it covers.

Tasks 3–5 are drafted early (at the user's request) and get revised when the task before them is done, so they can use what was learned.

### Task 1 — Multiplayer shared store (specs: Development, Architecture, Store, Controls)

- [x] **1.1 Project setup and app shell**
  - Add `pixi.js` and `peerjs` at their current major versions (check the registry; don't assume). No other runtime dependencies.
  - Create the folders from the Architecture spec's code layout (`src/sim/`, `src/net/`, `src/save/`, `src/session/`, `src/render/`, `src/ui/`) and a centralized config module in `src/sim/config.ts` (start with movement speed, tick rate, snapshot rate; later subtasks add to it).
  - Replace the template `App.tsx` page with the game's app shell: a main menu with Host Game, Join Game, Continue, Settings and How to Play. Buttons may lead to placeholder screens. Remove the template's leftover copy and styles.
  - Enforce the Architecture spec's "Layer rules" with no new dependencies:
    - ESLint `no-restricted-imports`, configured per folder in `eslint.config.js`, matching the layer table (both `@/src/...` alias and relative imports, plus the banned packages).
    - A separate `tsconfig` for `src/sim/` with no DOM `lib` or DOM types, wired into `tsc -b` so browser APIs in the simulation fail `pnpm build`.
    - ESLint `no-restricted-globals` (browser globals) and `no-restricted-properties` (`Math.random`, `Date.now`, `performance.now`) for `src/sim/`.
  - Update CLAUDE.md's Layout section to describe the new folders and the layer rules (sim is pure and deterministic; Pixi draws the world; React draws the overlay; session wires them together).
  - **Done when:** the menu renders with all five options; a Testing Library test covers it; the template test is replaced; a test runs ESLint (via its Node API) on small in-memory sources placed in each folder and asserts that every forbidden import, browser global and nondeterministic call is reported, and that allowed imports are not; using `window` in `src/sim/` fails `tsc -b` (checked once by hand and noted); all checks pass.

- [x] **1.2 Simulation core and store layout**
  - Apply the layer-rule changes from `questions.md`: forbid `peerjs` in `src/session/` (lint table, tests, CLAUDE.md), and add the sim `log` abstraction described in "Layer rules".
  - In `src/sim/`: `GameState` types, a fixed-step `tick(state, inputs)` function, a seeded RNG, and plain-data state that serializes to JSON.
  - The starting store (the Store spec) as a tile grid defined in config: walls, entrance, register, customer queue area, front counter and pickup area, decorative aisles, employee opening, can supply (was the White base supply) and sheen supply, one mixer, one manual lid station, one shaker, two-slot completed-paint shelf, disposal bin, locked warehouse door, and a small open area behind the front desk for future equipment. Mark employee-only vs customer tiles.
  - Two players spawn behind the front desk. Movement from directional input with wall and station collision (players slide along walls rather than sticking). Players collide with each other.
  - **Done when:** unit tests cover movement, collision, sliding, player–player blocking, spawn positions, and determinism (same inputs → same state, including after a JSON round trip).

- [x] **1.3 PixiJS renderer and local play**
  - `src/render/` owns a Pixi `Application` mounted once by a React component. Isometric projection with tested world↔screen conversion. Draws floor, walls, every station from 1.2, and players, with correct depth sorting.
  - Camera fits the whole store on screen and rescales with the window.
  - Placeholder art in the spirit of the Store spec (rounded, colored, shaded shapes; recognizable stations; teal and orange aprons; name labels above players), loaded through a single texture/atlas module so it can be swapped for sprite sheets later.
  - A "Local Test" entry (dev builds only) runs the sim in one browser with one keyboard-controlled player (the loop lives in `src/session/`; the UI hands the renderer a way to read state, since `render` cannot import `session`), so rendering and movement can be tried without networking.
  - **Done when:** projection math has unit tests; in a real browser the store renders, the player walks with WASD/arrows and collides with walls and stations.

- [x] **1.4 Cans, carrying and interaction**
  - Can entities with a unique id, location (player, slot, floor-free surfaces), base and an `open` state for now (production states come in Task 2; design the state field to extend to the Mixing spec's list).
  - Interacting with the can supply (originally the White base supply) creates an open can in the player's hands (sheen selection and inventory deduction come later). Players carry one can at a time.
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
  - Campaign save format (the Architecture spec "Saves") with a format version and migration hook. In Task 1 it holds what exists: player names and characters, and cans placed on the shelf. Later releases extend it.
  - Host autosave to localStorage (in Task 1, on a host "Save" action in the pause menu, until rounds exist in Task 2 and later), the Continue menu listing saved campaigns (load, delete), and the host sending a copy to the guest on save.
  - Save codes: `HUE1.<checksum>.<data>` with JSON → gzip (`CompressionStream`) → base64url. Copy to clipboard, download `.hue`, import by paste or file. Invalid, truncated or future-version codes are rejected with a clear message.
  - **Done when:** tests cover encode/decode round trip, checksum failure, truncation, unknown version, migration hook, localStorage list/load/delete; in a browser, exporting a save and importing it in another browser profile restores it.

- [x] **1.9 Controls, settings and HUD basics**
  - Key bindings for every Controls spec action live in config; Settings lets each player remap them (stored in their own localStorage, with conflicts prevented and a reset button).
  - Settings also covers master/music/effects volume (stored only; audio comes later), UI scale and reduced motion.
  - HUD bottom-left (the UI spec): player name, carried item, current prompt. Ping, recipe book and orders keys may show "coming soon".
  - **Done when:** tests cover remapping, conflict handling, persistence and reset, and the HUD showing the carried item and prompt; remapped keys work in local and networked play.

### Task 2 — Paint production and customers (specs: Mixing, Customers)

Task 2 has no days yet (they come in Task 3): the store is simply open, customers arrive on a configurable schedule, and supplies start at the Inventory spec's starting amounts with no way to buy more (a debug "restock" exists for testing). Code and UI say "day", not "round", from here on.

- [x] **2.1 Colors, ingredients and the can model**
  - Sim data in config: ingredients (White, Yellow, Blue, Red, Black, each with a name, short id and symbol/pattern id), sheens, the Mixing spec color catalog (code, name, ounces per ingredient, unlock group), can size 4 oz, starting supplies (the Inventory spec) and the Pricing spec price and material-cost rules.
  - Pure functions: match ounces to a catalog color (or custom mix), complexity, selling price, material cost, and a display swatch computed from the ounces (looks only; never used to validate).
  - Extend the can to the Mixing spec's model: sheen, ounces per ingredient, state (empty, mixing, loose lid, hammering progress, sealed, shaking, finished, ready, stored), cost. Every transition is a validated sim function; invalid ones are refused with a reason.
  - Shared stock in sim state (empty cans, sheen units, ounces per ingredient) deducted by production; unlocked ingredients and colors tracked (Task 2 starts with the start group; a debug toggle unlocks everything).
  - Rename the "White base supply" to the can supply. Bump the save format (with a migration from Task 1 saves) and `PROTOCOL_VERSION`.
  - **Done when:** tests cover catalog matching (including custom mixes and overfill), prices and costs against the Pricing spec's table, every can transition and refusal, stock deduction, and loading a Task 1 save.

- [x] **2.2 Can supply, sheen and mixer**
  - Interact at the can supply takes an empty can (one empty can used); interact at the sheen supply while holding an empty can opens a small picker for the unlocked sheens (one sheen unit used). Out of stock is refused with a clear message.
  - Mixer (the Mixing spec step 2): with a can with a sheen in the mixer, Interact opens the mixer panel and locks that player in place. The panel shows a +1 oz button per unlocked ingredient (name, symbol, current ounces), ounces left to fill, Empty (wastes the paint), Dispense and Cancel. Entries stay on that player's machine until Dispense, so the partner never sees them; Dispense sends one validated command.
  - The mixer pours one ounce about every 0.25 s; above it an icon shows the color code and name, or "custom mix". The can can't be taken out while pouring; the pourer is free to walk once they press Dispense (questions.md, "Mixer after confirming").
  - **Done when:** tests cover taking cans and sheens, stock running out, panel lock and unlock (including Cancel and Esc), pour timing, top-ups, Empty, overfill refusal, the partner not seeing entries, and both players using the mixer in networked play.

- [x] **2.3 Keyboard layouts (Dvorak and others)**
  - Requested by the user: controls must work on Dvorak (and other layouts such as AZERTY and Colemak). Today bindings use physical key positions (`KeyboardEvent.code`) but labels assume US QWERTY, so on Dvorak the prompt says "E" while the key printed E is a different position.
  - Keep position-based bindings (WASD's shape stays under the left hand on any layout), but every label (HUD prompts, help text, shortcut hints, Settings, panels) shows the character the player's layout actually prints there.
  - Detect the layout with `navigator.keyboard.getLayoutMap()` where the browser supports it; add a "Keyboard layout" setting (Automatic, QWERTY, Dvorak, AZERTY, Colemak) used where detection isn't available or is wrong.
  - Optionally a "Use letter keys" preset per layout (e.g. Dvorak defaults that put interact on the key printed E); default stays position-based. Record the choice in Decisions made.
  - **Done when:** tests cover label mapping for each listed layout (including the mixer panel's number keys and punctuation), detection with and without `getLayoutMap`, the setting overriding detection, and remapping on a non-QWERTY layout showing the right label.

- [x] **2.4 Connection diagnostics**
  - Found in a real playtest: joining from another machine failed with "Negotiation of connection … failed", although the same two networks connected in another PeerJS game the same day, and our build already uses PeerJS's default ICE servers (Google STUN plus PeerJS's TURN relay). The cause is unknown; make the next failure diagnosable instead of guessing.
  - Record, per join attempt, what WebRTC tried: ICE servers in use, local and remote candidate types gathered (host, srflx, relay), ICE and connection state changes with timestamps, the selected candidate pair if any, and where it failed (broker, offer/answer, ICE, data channel). No IP addresses or other personal data in what's shown or copied (candidate types and counts only).
  - The join/connection error screen and the lobby get a "Copy connection details" button that copies a short plain-text report (build id, browser, the above). Both host and guest can copy theirs.
  - Compare our connection setup with a plain PeerJS connection (serialization, reliable, connection options, timeouts that could close a peer connection before ICE finishes) and note any difference that could matter.
  - **Done when:** tests cover the report contents for a successful and a failed (fake) connection, no addresses leaking into the report, and the button on both error and lobby screens.

- [x] **2.5 Lid, hammer and shaker**
  - Lid station: a full can with a sheen gets a loose lid. Hold Interact for 2.5 s to hammer it sealed; releasing pauses and keeps progress; either player can resume; show a progress bar and impact animation (respecting reduced motion).
  - Shaker: accepts only sealed cans; runs exactly 15 s unattended with a clockwise clock; vibrates and shows done; stays occupied until the can is taken out, which marks it finished.
  - **Done when:** tests cover lidding refusals (not full, no sheen), interrupted and shared hammering, shaker refusing unsealed cans, exact 15 s timing (sim ticks), and nothing being collected twice in networked play.

- [x] **2.6 Color book and accessibility**
  - Tab opens each player's own searchable color book (the Mixing spec): swatch, code, name, ounces per ingredient, price, sheen premiums, and pinned colors (pins stored per player, locally). It doesn't pause play and never fills in the mixer.
  - Ingredient symbols or patterns on canisters, in the mixer panel and in the book; cans and machine icons show code/name text as well as color (the Mixing spec accessibility).
  - **Done when:** tests cover search by code and name, pinning, locked colors being hidden or marked, the book not pausing the game, and every ingredient having a distinct name and symbol.

- [x] **2.7 Customers arrive and order**
  - Customers (sim entities with seeded randomness) walk in from offscreen, queue at the register, and avoid employee tiles and players, using simple grid pathfinding (the Customers spec).
  - Interacting with the first customer in the queue takes their order (about 1 s): 1 can for now (order size comes from config; multi-can orders unlock later), picked from unlocked colors and sheens. Then they browse an aisle or wait to the side.
  - Arrivals follow a configurable schedule in the open store; a debug option spawns a customer on demand. Queue patience 45 s, production patience by complexity (the Customers spec, adjusted for complexity 1–4) with small random variation.
  - Placeholder customer art with a face/meter showing mood (happy, neutral, impatient, angry) and the order number above them.
  - **Done when:** tests cover arrivals from a seed, the queue order, taking orders, pathfinding around blocked tiles and players, patience decreasing, and the guest seeing customers in networked play.

- [x] **2.8 Orders and tickets**
  - Shared tickets (the Customers spec): order number, customer, each item (swatch, code and name, sheen, price, status: to do, in progress, ready in pickup, delivered), patience and overall status. Optional, non-exclusive "mine" assignment per player. Selecting a ticket highlights the customer.
  - The orders key opens the full ticket list; a compact ticket strip sits at the top of the HUD.
  - **Done when:** tests cover ticket contents and status changes, assignment from both players, highlighting, and tickets staying in sync in networked play.

- [x] **2.9 Delivery, payment and abandonment**
  - Finished cans can go straight to the customer, or into the pickup area where they're matched to an order item and bundled (the Mixing spec steps 6–7; pickup area holds up to 3 orders' bundles). Interacting with a customer while carrying a can or a bundle validates exact ounces, sheen and state against their undelivered items.
  - Each delivered can is paid at once (shared cash, whole dollars) with a floating amount; tips per the Pricing spec when the order completes; the customer leaves happy. Wrong paint is refused with a clear reason (e.g. "Wrong sheen: Matte needed").
  - Customers whose patience runs out leave angry; their ticket closes and is counted as lost; their paint stays where it is and can be used for an identical order, stored on the shelf or thrown away.
  - Save the new state (cash, stock, cans in all stations, including carried cans and cans in machines) when the host saves. Until then (from 2.1) saves keep the stock but only shelf cans, so a can in progress at save time is lost along with the stock it used.
  - **Done when:** tests cover delivering single cans and bundles, exact-once payment, tips, wrong paint, abandonment and leftover paint, multi-can orders (forced via config), and a full order played through in networked play.

- [x] **2.10 Playtest pass**
  - Run the full loop in two seat tabs (customer in, order, can, sheen, mix, lid, hammer, shake, deliver) with screenshots, fix rough edges, and tune arrival rate, patience and catalog unlocks so a two-player session feels busy but fair.
  - Record tuning choices in "Decisions made" and open questions in `questions.md`.
  - **Done when:** a scripted two-tab browser run completes several orders including a multi-can one, and lint, tests, build and format pass.

- [x] **2.11 One interact key, and a minimizable info panel**
  - Requested by the user ("the two button system is just too klunky"): remove the separate pick up / place key (Space); Interact (E) does everything, based on what you hold and where you are:
    - Counters, shelf, pickup area: E puts down what you hold, or picks up when empty-handed.
    - Mixer: E with a can puts it in and opens the mixer panel at once. With a can in the mixer, E opens the panel again while it isn't full, and picks the can up once it's full (the panel also gets a "Take the can" button for a partly filled can).
    - Lid station: hold E with a full can: it goes down, gets its lid, and is hammered until sealed, in one hold (releasing pauses as before; E again or holding resumes). E on a sealed can there picks it up.
    - Shaker: E with a sealed can puts it in and starts shaking; E when done takes it out.
    - Bin: throwing away keeps its confirm (E, then E again), and holding E there never throws away by itself.
  - Remove the pick up / place action from key bindings, Settings, hints and help text; stored settings with it still load (the binding is dropped). Prompts name the single action ("E Put in the mixer", "E Take the can").
  - The top-left info panel (room code, controls, debug buttons) can be minimized to a small button and restored; the choice is remembered locally.
  - Bump PROTOCOL_VERSION if commands change.
  - **Done when:** tests cover every station's E behaviour (place, pick up, mixer open/pick-up rules, one-hold lid and hammer, shaker load-and-start, bin confirm), old settings loading without the Space binding, the panel minimizing and staying minimized, and the full loop played with E only in networked play.

- [x] **2.12 Serving across the desk**
  - Requested by the user: paint can be handed over both across the desk and by walking out to the customer; walking out earns a small extra tip.
  - When an order is ready (its bundle is in the pickup area, or a player holds a finished can for it), the customer walks up to the customer side of the pickup area/front counter; a player behind the desk hands over with Interact. Walking out to the customer still works.
  - Walking out adds an extra tip (config, e.g. +5% of the can's price, whole dollars, paid once per order or per can — decide) shown as its own floating amount; record it in the Pricing spec.
  - **Done when:** tests cover serving across the desk (single can and bundle), the customer walking up and returning, the walk-out bonus paid exactly once, and both ways in networked play.

- [x] **2.13 Settings in game**
  - Requested by the user: Settings (keys, keyboard layout, volume, UI scale, reduced motion) reachable during a game from the host's Esc menu and a new guest menu (the guest gets an Esc menu with Settings, Resume and Leave game). Opening either pauses both players like the host menu (1.8), with the reason shown to the partner.
  - Changes apply live (bindings, labels, scale, motion) without leaving the game.
  - **Done when:** tests cover opening Settings from both menus, both players pausing and resuming, live-applied changes in local and networked play, and Esc/Cancel handling with overlays open.

### Task 3 — Days, finances, inventory and storage (specs: Days, Pricing, Inventory, Leftover paint)

Revised after Task 2. Day structure (answered): 4 minutes open, then a fixed ~1 minute after hours ending in "lights out" (`ideas.md`, ideas 10/17).

What Task 2 leaves for this task to build on (read the 2.x "Decisions made" first):

- `stats` already totals served/lost customers, sales and tips; money events float in the world; closed orders are pruned. Extend these rather than adding a parallel tracker.
- Every can's cost is the material cost of its contents (2.1), so cost of goods sold, waste and stored value can be read off cans as they're sold, thrown away or kept.
- The 2.10 playtest bots (`test/unit/playtestBot.ts`) play the real sim at walking speed; 3.7's economy simulation should drive them (or a faster variant) rather than a separate model. Measured: one shaker lets a pair make about 3.2 cans a minute at best (15 s per shake), so a 4-minute day tops out near 13–16 cans per shaker.
- Task 2's open store (arrivals every 15–25 s, about 12–16 customers in 4 minutes, start and early colors unlocked) is far busier than the Days spec's day 1–2 demand (3–5 cans). Days replace it; the demand table and patience are retuned in 3.7 from the bots, with the 2.10 numbers as the reference for "busy".
- Stock only refills through a dev-only restock button; 3.4 makes purchasing the real path and keeps the button dev-only.
- Pause and menus (1.8, 2.13) must stop the day timer as well as ticks; the guest's predicted HUD timer must not run ahead during a pause.
- The serving layout changed in 2.12 (queue on the west wall, one pickup collection spot); Task 4's equipment placement must keep collection spots clear of queue tiles.

- [x] **3.1 The day loop**
  - Sim day phases: before opening (unlocks, forecast, stock; both ready, host confirms, 3 s countdown), open for 4 minutes (customers arrive only now), after hours for about 1 minute (no arrivals; customers inside keep waiting; players finish orders and prep paint for tomorrow with supplies on hand), lights out (production stops; customers still inside leave as lost), then results. Day number and a HUD timer (top centre).
  - Update the Days spec text and the shaker-capacity design notes for the 4-minute day (at most 16 cans per shaker while open). Replace Task 2's endless open store with days; arrivals per day follow the Days spec's demand table (counted in cans), seeded per day.
  - Unfinished cans carry over: machine timers resume next day; pending decisions happen in 3.2.
  - Customers mid-collection (2.12) or with a set-aside bundle at lights out leave as lost and their cans revert to finished paint (as for abandoned orders in 2.9).
  - **Done when:** tests cover phase transitions and confirmations from both players, arrivals only while open, end-of-day losses, timers resuming, and a day played through in networked play.

- [x] **3.2 End-of-day results and saving**
  - Results screen for both players: served/lost customers, sales, tips, material cost, waste, stored value, average fulfilment time, satisfaction, operating profit, cash and lifetime sales; bronze/silver/gold ratings (Pricing spec defaults).
  - Round-end review: completed cans must fit the persistent shelf or be thrown away; other unfinished cans kept or discarded.
  - Autosave at the end of every day (replacing the v0.1 manual Save as the main path); save format bump with a migration.
  - **Done when:** tests cover every results number against a scripted day, ratings, the shelf review, autosave and loading mid-campaign.

- [x] **3.3 Accounting**
  - Cost of goods sold vs waste vs stored value, recorded when cans are sold, thrown away or kept (Pricing spec); purchases charge cash once; consumption never charges again.
  - **Done when:** tests prove sales are credited once, purchases charged once, waste and stored value correct across days and saves.

- [x] **3.4 Purchasing between days**
  - Shared purchasing screen between days with tabs (results, cans, sheens, ingredients, storage; equipment and expansion tabs appear in Task 4): either player edits a shared cart, both approve, host confirms. Current and projected quantities, prices, package sizes and discounts (Inventory spec), totals, remaining cash.
  - Capacity and funds validated in sim; deliveries arrive before the next day. Low/out-of-stock indicators in the HUD.
  - Demand forecast: approximate cans, likely sheens and ingredients, not exact orders.
  - **Done when:** tests cover cart edits from both players, approvals, refusals for cash and capacity, exactly-once charging, deliveries, and the forecast.

- [x] **3.5 Leftover paint and storage**
  - Shelf cans labelled with code, name and sheen; a new order matching a stored can highlights it (extend 2.8's ticket highlight and 2.9's item matching, which already count any matching finished can); retrieve and deliver without reprocessing. Storage upgrades (Leftover paint spec table) bought in 3.4's storage tab and shown physically.
  - Throwing away records wasted material with no refund.
  - **Done when:** tests cover matching stored cans to orders, delivery from storage, upgrades, waste records, and storage persisting across days and saves.

- [x] **3.6 Progression and unlocks**
  - Unlocks by day, lifetime sales and purchases per the Days spec table (colors, ingredients, sheens, multi-can orders), replacing Task 2's fixed open-store unlocks; unlocked products may be ordered even if out of stock. Show unlocks before each day. Campaigns saved during Task 2 get their unlocks recomputed from their day count on load.
  - Emergency supplier credit (Pricing spec default) so a campaign can't get stuck.
  - **Done when:** tests cover each unlock trigger, out-of-stock orders, and the emergency credit being offered, repaid with surcharge, and limited to one at a time.

- [x] **3.7 Economy simulation and tuning**
  - A headless bot-driven economy simulation over 20+ days checking the Days spec's targets (second shaker affordable by days 7–9, about three shakers' capacity by day 16, demand never outrunning available equipment). Retune prices, demand, patience and the Leftover paint/Warehouse spec prices from it.
  - Playtest pass in two seat tabs over several days; record tuning in Decisions made.
  - **Done when:** the simulation runs in tests with its targets asserted, and a scripted multi-day two-tab run completes.

### Task 4 — Warehouse, equipment and cooperation (specs: Warehouse, UI)

Revised after Task 3. What Task 3 leaves for this task (read the 3.x "Decisions made" first):

- Prices are already retuned: `CONFIG.equipment` and `CONFIG.expansions` (3.7, about 3.2× the draft; raised ×1.875 for machines in 4.4: shaker $1,500; warehouse $800). Purchases go through the 3.4 cart and the 3.3 ledger (`recordPurchase`, a new `equipment` category, kept out of operating profit).
- The economy simulation (`test/unit/economySim.ts`) models extra shakers as one faster shaker; 4.1 replaces the model with real purchases and the bots using real machines, and keeps its targets passing (expect somewhat lower numbers: the model is an upper bound).
- Layout changes already flow to the guest (3.5's shelf units, equal-tick snapshots) and must keep walking paths, the queue, collection spots (2.12), the door, the employee opening and station reach clear; 3.5's tests check this for shelves and should be extended to equipment.
- Machines already pause overnight and draw as paused (3.1). Shaker, mixer and lid station logic live in `finishing.ts` and `mixer.ts`.
- Days 21+ sit at a human pair's limit. 3.7 expected express/dual shakers or a second mixer/lid station to let demand keep growing; 4.7 measured that past two shakers a pair is labour-bound, so days 21+ stay at 20–22 cans (see 4.7 in Decisions made).

- [x] **4.1 Equipment purchases and new machines**
  - Equipment tab in purchasing: extra shakers, express/dual shakers, advanced mixer, auto-lid hammer (Warehouse spec table, retuned in 3.7). Each machine's behaviour in sim with states and indicators (available, occupied, processing, complete, missing ingredients, invalid).
  - Until 4.2 adds placement, a bought machine goes into the first free spot of the open area behind the front desk (the 3×2 equipment area); buying is refused when there's no room. The bots buy and use real machines, replacing 3.7's model.
  - **Done when:** tests cover buying each machine once, its timings and states, and both players using it in networked play.

- [x] **4.2 Placing equipment**
  - Between days, grid-based placement in the open area behind the front desk (and expansions later): move, rotate, rearrange; validated for collisions, doors, paths and machine access. No placement during a day. Layout saved.
  - **Done when:** tests cover valid and invalid placements, path checks, persistence, and both players seeing the same layout.

- [x] **4.3 Warehouse and expansions**
  - Warehouse: after four completed days and 18 cans sold it can be bought for $800 (3.7 prices); buying it opens the locked door: new floor space with bulk storage and ingredient racks. Further expansions (Warehouse spec table) add navigable space. The camera switches from fitting the whole store to following the player (or a zoom key) once the store is bigger (answered).
  - **Done when:** tests cover unlock conditions, the new space being walkable for players and not customers, storage there, and saves.

- [x] **4.4 Playtest feedback: busier days, ending the day, setting paint on the counter, a simpler shop**
  - From the user's first playtest of days (deployed build at 4.1): "day 1 is stupid easy. the first customer doesnt even come in for 40 seconds so thats boring. at least double the customers but maybe even more." "day 2 is ridiculous too." "i scored a bronze for day 1, but i dont really think i could have done better it was so easy."
  - Busier early days: at least double day 1–2 demand (more if the bots show room), and the first customer arrives within a few seconds of opening. Retune the rest of the demand table to match, re-run the economy simulation and keep its targets (retune prices if income moves the shaker milestones).
  - Ratings that reflect play: find out why an easy, fully served day rated bronze (satisfaction vs. the shaker's 15 s and patience, the gold/silver thresholds) and fix the rules or numbers so a well-played day can earn gold.
  - End the day early: an "End day" button at the top right during after hours; both players must select it (shown to the partner, either can unselect; solo needs one press); then lights out at once. Customers still waiting count as lost, so the button warns when anyone is waiting.
  - Setting paint on the counter: putting a finished can on any front counter or pickup area slot hands it to a waiting customer whose order it matches (oldest first); that customer walks up and takes it with no Interact needed, and it's paid as a delivery across the desk. Keep walking out (with its extra tip) and handing over with Interact working.
  - Simpler shop (user: "the ui for purchasing new stuff is way too cramped... remove all the buttons for bulk buying and just leave purchase by 1"): one package size per product — 1 empty can, 1 sheen unit, 8 oz of an ingredient (the smallest package) — with a single "−" and "+" per row; give the rows room. Bulk discounts stay but apply automatically once a line's quantity passes a threshold (user: "there can be bulk discounts still, they just trigger when you have gone above a threshold"), e.g. 5% from 5 units / 16 oz and 10% from 10 units / 32 oz, shown on the row ("10% off from 10") and in the line total. Update the Inventory spec's package sizes and discounts to match.
  - **Done when:** tests cover the new arrival timing and demand, the economy targets, ratings for a fully served day, the single-size shop, the end-day vote (both players, solo, unselecting, warning) in networked play, and customers collecting cans set on the counter (single can, multi-can orders, two matching customers, a can picked back up before they arrive).

- [x] **4.5 Pings and quick messages**
  - Ping customers, machines, orders, storage, shortages and locations; quick messages (UI spec list) shown to the partner with icon and text. Local key bindings and layout-aware labels.
  - **Done when:** tests cover sending each ping/message, display on the partner's screen, rate limiting, and validation of guest messages.

- [x] **4.6 Full HUD and accessibility**
  - UI spec HUD layout: top left day/cash/revenue, top centre timer and tickets, top right served/lost/satisfaction, bottom left player panel, bottom right stock warnings and shortcuts. Machine state indicators with icons and labels. High-contrast mode and screen-shake option.
  - **Done when:** tests cover each HUD element's data, high contrast, and the play area staying unobstructed at common window sizes.

- [x] **4.7 Mid-game playtest and tuning**
  - Play middle-game days (division of labour, warehouse logistics) in two tabs; retune equipment prices and demand with the economy simulation.
  - **Done when:** a scripted run reaches the warehouse unlock and uses a bought machine, and the simulation targets still pass.

### Task 5 — Polish, tutorial, balancing and deployment (specs: Audio, Tutorial, Testing)

Revised after Task 4. What changed from the draft: sounds and music are generated in code with the Web Audio API (original by construction, no files to license); art stays drawn in code and gets polished (questions.md "Final art"); late-game balance starts from 4.7's finding that a pair is labour-bound past two shakers; a TURN relay is only documented and made configurable (questions.md "Relay": add one only if players hit connection failures), and the two-networks check is left to the user.

- [x] **5.1 Sound effects**
  - Sounds synthesized in code (Web Audio) for door bell, order taken, pickup/place, pouring, lid, hammer taps, shaker start/finish, sale, impatience, a customer leaving, stock warning, purchases/unlocks, ping and quick message, and day end/lights out. Driven from sim state changes each frame on each screen (no new protocol messages), so both players hear shared events and each hears their own actions; master/effects volume and mute from 1.9 apply; nothing plays before the first user gesture (browser autoplay rules). Audio code sits in a layer the rules allow (it touches a browser API, not game rules).
  - **Done when:** tests cover state changes mapping to sounds (with a fake audio output), volume and mute, no duplicate sounds from snapshot catch-up or reconnects, and the guest hearing the same shared events as the host.

- [x] **5.2 Music**
  - A playful, upbeat, slightly jazzy instrumental loop generated in code (a small sequencer: a few chord patterns, bass and melody), one calmer pattern for menus and between days, more intensity in the last minute of opening and in after hours; music volume.
  - **Done when:** music starts and stops with the day phases, respects volume and mute, follows the shared day clock on both screens, and doesn't restart on reconnects.

- [x] **5.3 Visual polish**
  - Effects from the Audio spec: paint drips while pouring, can bounce on placing, hammer sparks, shaker vibration, floating revenue on sales, completion checkmarks, a small celebration at the results. Decoration: paint-stained aprons and worktables, swatch posters, fictional brand cartons, signage, an animated front door. Polish the code-drawn art; readability first. Reduced motion respected throughout.
  - **Done when:** screenshots of each effect with and without reduced motion, effects driven from state (tests for when each fires), and the frame rate staying at target with a busy store.

- [x] **5.4 Hold-to-pour mixer**
  - From the user (after 5.2): the mixer panel becomes a dispenser like the user's sketch: one canister per unlocked ingredient (White, Yellow, Blue, Red, Black) with its symbol, name and level from the shared stock (a "Low" warning), and the can in the middle drawn like a measuring cup with 1 oz lines. Holding a canister's key (or the mouse button on it) pours continuously; releasing stops. Ounces become fractional (stock, can contents, cost), so pouring is a skill: the recipe says 3 oz White + 1 oz Yellow, and you get as close as you can. No per-mixer cartridges (user's choice; maybe later).
  - Payment by accuracy (user's choice): every ingredient within ±0.25 oz of the recipe earns a bonus tip; every ingredient within ±0.75 oz is a normal sale; any ingredient further off and the customer refuses to pay (the can is wasted). Matching a can to an order item uses the closest catalog color within tolerance. Numbers in config, tunable.
  - Host-authoritative: the hold is an input state the sim applies per tick (pour rate in config), with guest prediction only for the panel's display; the guest's pour lands where the host says. Save format, protocol and economy (cost per fractional ounce, bots pouring with human-like error) updated; the color book, tickets and tags show the target recipe; the plan's Mixing spec updated.
  - **Done when:** tests cover pouring by holding (start, stop, stock running out, the can full), fractional ounces in saves and the wire, each accuracy band (bonus, normal, refused), matching to the closest color, a networked guest pouring, and the economy simulation targets still passing with bots that pour with realistic error.

- [x] **5.5 Tutorial**
  - Optional scripted cooperative tutorial (Tutorial spec) using only White in different sheens: movement, taking an order, the color book, cans and sheen, pouring, lid and hammer, shaker, delivering (counter pickup from 4.4), storage and the shop; then a short color-mixing step. Warehouse tips when the warehouse unlocks. Works solo and online; either player can skip; a step waits until both have done what it needs where it's a shared task.
  - **Done when:** tests cover each step's trigger and completion, skipping, finishing it in networked play, and that it never changes a saved campaign's economy.

- [x] **5.6 Late-game balance**
  - Days 1–30 with the economy simulation and two-tab runs, for early (relaxed), middle (division of labour) and late game (busy logistics). Starting point: 4.7's finding that machines past two shakers don't add output, so the late game needs coordination pressure rather than volume (e.g. more multi-can orders and complex colors, leftover paint use, storage logistics), and the questions from 4.7 (advanced machines saving labour, slow pairs falling behind).
  - **Done when:** simulation targets for days 1–30 pass and the tuning is recorded.

- [x] **5.7 Performance, browsers and release** (Firefox, Safari and the two-network test are left to the user: see questions.md "Checks left to the user")
  - 60 FPS with 30 customers in the store; Chrome, Firefox and Safari checked on this Mac (Edge shares Chrome's engine; checked if available); ICE/TURN servers configurable through env vars and documented (no relay service bundled); README and deploy finalised.
  - **Done when:** a performance test with 30 customers holds the target, each browser has been checked with screenshots, and the README covers setup, development, deploy and relay configuration. A two-network connection test is left to the user.

- [x] **5.8 Simpler between-days screen**
  - From the user (after the 5.7 deploy): "the ui in the in between days is overwhelming. i think it should just be like buy more x and get rid of a ton of all the extra bs like projected cans or whatever". Cut the results and shop down to what a player needs: a short results summary (served, lost, money made, rating) with the rest out of the way; a shop that reads as "buy more X": each supply with what you have and a + / − (bulk discounts still automatic), plus one "Restock for tomorrow" button; no forecasts, projected or "needed" numbers, per-ingredient averages or other analysis on screen. Machines, storage, the warehouse and arranging stay reachable but out of the way of the everyday restock.
  - **Done when:** tests cover the slimmer results and shop (what's shown and what isn't), the restock button's purchase, and that buying, the cart and confirming still work for both players; screenshots before and after.

- [x] **5.9 Customer speech bubbles**
  - From the user (after the 5.8 deploy): "when a customer comes in and you hit the interact button a big word bubble appears below them, it's somewhat translucent so you can see what's going on behind them. it should say something like hello, i'd like to paint my baby's room baby blue (or whatever the code is). i don't think it should lock the interacted controls or anything they just talk".
  - When an order is taken, a large, somewhat translucent speech bubble appears below that customer with a friendly line naming what they want (colour name and code, sheen, and each can of a multi-can order), e.g. "Hello! I'd like to paint my baby's room Baby Blue (BLU-02), Matte." It never locks controls or pauses anything; it fades after a few seconds. Both players see it. Original, varied lines (rooms, projects, small personalities), picked deterministically so both screens show the same words.
  - **Done when:** tests cover when a bubble appears and disappears, the text for one- and multi-can orders, both screens agreeing, no effect on input, and reduced motion / high contrast; screenshots.

- [x] **5.10 Warehouse from the start and physical restocking**
  - From the user (after 5.9): "we want the warehouse opened from the start. the idea is you can only have 6 empty cans up front from the start; you can refill them from the back like you carry them over. you carry a case so it resets the stock up front. likewise the paint machine can't hold much of the base colors … you have to run back to the back to pick up red or whatever and then refill the machine. if you top off an almost full one it uses the whole cartridge. so this will introduce many trips to the warehouse." Their choices: sheens work the same way as cans; each mixer canister holds 8 oz.
  - The warehouse is part of the store from day 1 (no longer bought; other expansions stay). Bought stock lands in the warehouse. Up front, the can supply holds at most 6 empty cans and the sheen supply a few of each sheen; a player carries a case (of cans, or of one sheen) from a warehouse shelf to the front supply, which refills it to full. Each mixer has its own canister per ingredient holding 8 oz; a player carries a cartridge of one ingredient from the warehouse to a mixer, and installing it fills that canister to 8 oz, whatever was left in it is lost (recorded as waste). Pouring draws from the mixer's canister; an empty canister can't pour (the panel shows its level and "Empty"/"Low"). Numbers in config.
  - Host-authoritative carrying (one thing in hand at a time), prompts and HUD (front levels, low warnings pointing at the warehouse), tutorial and economy (bots fetch cases and cartridges; retune demand and prices so the extra trips feel busy but fair), saves (format bump and migration: existing stock goes to the warehouse, fronts start full), protocol bump.
  - **Done when:** tests cover the front limits, carrying and installing a case and a cartridge (including the lost remainder), pouring stopping on an empty canister, bought stock landing in the warehouse, a networked guest restocking, save migration, and the economy simulation targets passing with bots that make the trips.

- [x] **5.11 Eased pouring**
  - From the user (after 5.10): "we want for the paint mixing machine to have a slight easing curve to both starting up and turning off. so it pours slower for a second and continues to pour for a little bit after letting go of the button".
  - Holding a canister starts the pour slow and eases up to full rate (default: from about 25% to 100% over about 0.6 s); letting go keeps it pouring briefly while it eases to a stop (default: about 0.35 s). Host-authoritative in the sim, numbers in config; the guest's panel prediction, the 5.4 accuracy bands, canister and can limits (5.10), sounds and the pour effect all follow the eased flow. Bots learn to let go early.
  - **Done when:** tests cover the ease-in and ease-out amounts, taps, the tail stopping at an empty canister or a full can, a networked guest pour landing where the host says, perfect mixes still reachable, and the economy targets passing.

### Task 6 — Playtest feedback: readability, layout and upgrades (specs: Store, UI, Warehouse, Customers)

From the user's playtest after 5.11 (feedback in their words is quoted in each subtask). Their answers to follow-up questions: replace the speech bubbles with glanceable icon bubbles; "arrange" covers everything inside the store except the register, front counter, doors and walls; add more and cheaper upgrades of the capacity, speed and customer kinds, plus machine upgrades; "the tip window" is the warehouse tip card.

- [x] **6.1 Quick fixes: the register, shelf depth, the focus arrow, the warehouse tip**
  - "cash register is backwards": turn the register's art so it faces the side the player works it from (customers on the other side of the counter).
  - "z-index screwy on shelving, sometimes it shows through the shelve above it": fix depth sorting so storage shelves (and the cans on them) never draw through the shelf or object behind/above them, in every direction a shelf can face and at every place a shelf can stand (front store, warehouse, expansions).
  - "arrow shows for many squares you cannot put paint, like when your near it it shows the arrow but you cant actually place it there": the focus outline and arrow only appear where Interact would actually do something with what the player holds (a free slot that accepts that item, a machine that takes it, a customer it matches, ...). If nothing in reach accepts it, no arrow; one reason the sim and the render share (`findFocus` and the interaction rules agree), so they can't drift apart again.
  - "remove the tip window": remove the warehouse tip card (`WarehouseTip`), its setting and its tests; anything it explained that a player still needs goes into the tutorial or the prompts.
  - **Done when:** tests cover the register's facing, depth order of shelves (and stacked cans) at each facing, the focus agreeing with what Interact would do for each held item at a full shelf, a full counter, an empty-handed player, and a machine that refuses the item, and the tip gone; screenshots of the register and shelves.

- [x] **6.2 The HUD at any window size and zoom**
  - "in the top left you have to scroll in that window. i think in general there are issues at different screen sizes and zooms."
  - Nothing in the HUD should need scrolling in normal play: the top-left box (day, cash, revenue and the info panel) fits its content, or what's rarely needed moves into the game menu. Check every HUD box, panel and overlay (tickets, color book, mixer panel, day panels, shop, arrange, pause) at common window sizes (from 1280×720 up to 2560×1440, plus a narrow window) and browser zoom 75–150% / the UI scale setting; fix overflow, clipping, overlap and anything that scrolls when it needn't.
  - **Done when:** `hudLayout` tests extended to the window sizes and zoom levels above, with no box scrolling at its normal content; screenshots at the smallest and largest size and at 150% zoom.

- [x] **6.3 One clear Ready**
  - "i dont love the ready/not ready mechanic, a little confusing. they arent consistent either. ready should be a much more obvious state." "pause screen ready weird."
  - One shared Ready control used everywhere players vote to go on: the lobby, the pause screen, the between-days panels and the End day vote. The same big button in every place: when not ready it says "Ready" (the action); when ready it is filled, coloured, with a check and says "Ready ✓" (the state), and pressing it again takes it back. Next to it each player's status in the same form (name, check or empty circle), "Waiting for <partner>…" when only you are ready. Solo games skip the vote (one press goes on). The pause screen's version gets the same layout and wording as the rest.
  - **Done when:** tests cover the shared control's two states and labels, each place using it, solo skipping the wait, and a networked vote (both ready, one unready); screenshots of each place.

- [x] **6.4 Instant feedback when taking an order**
  - From the user (after 6.2): "when you interact with a customer there is a fairly long delay until they say anything so i often hit interact like 5 times thinking its not working".
  - Today pressing Interact at the register starts a silent 1 s wait (`customers.orderSeconds`) before the order, its sound and its bubble appear, and since 6.1 the register loses its focus mark during that wait, so it looks like nothing happened. The moment the order is started: a short register sound, the customer shows a "thinking" bubble ("…") over their head until the order is revealed, and the player's HUD prompt says the order is being taken. Cut the wait to about 0.4 s (config; re-run the economy simulation). Pressing again while the order is being taken does nothing harmful and gets no new sound. Both players see and hear it; an online guest's own press gets its sound at once (predicted locally), not after the round trip. Keep the thinking bubble simple: 6.6 reworks the order bubbles and should build on it.
  - **Done when:** tests cover the immediate sound, thinking bubble and prompt when an order starts, the shorter reveal, repeated presses during the wait, the guest's predicted sound with no duplicate when the host's state arrives, and the economy targets passing.

- [x] **6.5 Supplies you can see**
  - "visualize how low you are on supplies, ideally it shows you 6 cans if you have 6 cans etc. if the paint can be visualized more clearly on top of the machine. in the warehouse. etc."
  - The front can supply draws one empty can per can it holds (6 cans → 6 cans on it, 2 → 2); the sheen supply draws its units of each sheen the same way. Each mixer shows its canisters on top of the machine as clear tubes in each ingredient's colour, filled to their level, readable from across the store (low ones stand out). Warehouse shelves draw boxes/cases for what's stored (more stock, more boxes, up to the shelf's room), so a glance at the back shows what's running out. Numbers stay in the labels where they help; readability first, high contrast and reduced motion respected.
  - **Done when:** tests cover the drawn counts following stock (full, partial, empty) on both screens, canister fill levels, and warehouse shelves; screenshots of each at full, low and empty.

- [x] **6.6 Glanceable order bubbles**
  - "rework the word bubbles SOMEHOW. right now i just ignore them." User's choice: a glanceable icon bubble.
  - Replace the 5.9 sentence bubble with a small bubble over the customer's head, shown from when the order is taken until they're served or leave: a swatch per can in the order's colours with its code and a sheen icon, so you can match cans to customers without opening the tickets. Patience shows on the bubble (its outline or a ring empties and turns from green to red). A matching can in hand highlights that customer's bubble. The friendly sentence is dropped (or kept to a one-line greeting for a moment when the order is taken, if it reads well). Never covers the player; stacked bubbles in the queue stay readable.
  - **Done when:** tests cover a bubble for one- and multi-can orders, the patience display, the highlight for a matching held can, both screens agreeing, high contrast and reduced motion; screenshots of a busy queue.

- [ ] **6.7 A two-tile warehouse door**
  - "make door bigger to warehouse two squares."
  - The door between the store and the warehouse is two tiles wide (and the doors to later expansions too, if they're one tile). Layout, paths, the camera and placement checks follow; saves of existing campaigns migrate (save format bump if the layout changes there; anything standing where the wider door goes moves to a free spot).
  - **Done when:** tests cover both door tiles walkable, two players passing each other in the doorway, placement refusing to block either tile, and save migration.

- [ ] **6.8 Arrange everything inside**
  - "arrange not working great. i feel like you should be able to rearrange all the devices cause why not." User's choice: everything inside except the register, front counter, doors and walls.
  - Between days, every machine (the starting mixer, lid station and shaker too), the can and sheen supplies, worktables, supply racks, storage shelves and warehouse racks can be moved and rotated anywhere in the store, warehouse and expansions where it fits. Fix what makes arranging feel bad today (find out in play first: selection, moving, feedback on why a spot is refused, rotating, keyboard and mouse) and make it obvious: pick up with a click or key, a ghost that shows green or red with the reason, put down, undo. Validation still keeps walking paths, the queue, collection spots, doors, the employee opening and every station's working side clear; cans kept on a moved shelf or machine move with it. Both players see the arrangement; saved.
  - **Done when:** tests cover moving each kind of thing (starting machines, supplies, shelves with cans on them, warehouse racks), refused spots with their reasons, rotating, undo, saves, the bots still working in a rearranged store, and a networked arrangement.

- [ ] **6.9 More upgrades, many cheap**
  - "generally more upgrades and cheap upgrades." User's choice: capacity, speed and customer upgrades, plus machine upgrades.
  - A tiered upgrades tab in the shop (each tier a little dearer, cheapest about $100–400), each with a clear one-line effect, for example:
    - capacity: front can supply 6 → 8 → 10, more of each sheen up front, bigger mixer canisters (8 → 12 → 16 oz), carry two cases at once;
    - speed: comfy shoes (walk faster), faster pour rate, quicker lid and hammering;
    - customers: a waiting bench or radio (more patience), better signage (bigger tips), a door bell chime (a cue when someone walks in);
    - machines: upgrade an existing machine in place (a shaker's time cut a few seconds, a mixer's pour faster, a lid station with a built-in hammer) as a cheaper path than buying a new one.
  - Numbers in config, unlocks spread across the campaign so there's something affordable to buy most days; saves (format bump), protocol bump if needed, the bots buy upgrades, and the economy simulation is retuned so targets still pass with upgrades bought (demand may rise where upgrades add output).
  - **Done when:** tests cover buying each upgrade and its effect, tier order and prices, unlocks, saves and migration, a networked purchase, and the economy simulation targets passing with bots that buy upgrades.

### Decisions made

Defaults chosen during building, one line each, with the subtask that chose them.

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
- 1.2: The store layout lives in `GameState` (not only config) so later tasks can change it.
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
- 1.4: E (interact) takes a can from the base supply and throws a can away at the bin; Space (pick up / place) takes from or puts into any slot (front counter, pickup area, shelf, mixer, lid station, shaker). Superseded by 2.11: E does both.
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
- 1.5: PeerJS is lazy-loaded into its own subtask; `App` takes an injectable `createTransport` so tests use the in-memory fake.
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
- 1.8: A Task 1 save holds id, label, created/saved times, room code, which player this browser played (`selfId`), `fromPartner`, both players' names and aprons, and the cans on the shelf. Saves hold no rejoin tokens; a continued room's partner place goes to whoever joins (saved apron offered, saved name if they typed none).
- 1.8: Save codes are `HUE1.<CRC-32 hex>.<base64url(gzip(JSON))>`; codes up to 64K characters, unpacked JSON up to 256 KB (decompressed in 4 KB slices), labels 40 characters, 64 stored cans, 20 campaigns in `localStorage` key `hue-and-me-saves`.
- 1.8: Esc (`cancel` binding) opens a host-only game menu (Resume, Save, Leave) that pauses both players (protocol 4: `pause.menu`, `campaignSaved`). On close, players who were playing when it opened count as ready; anyone who dropped or returned meanwhile must press Ready. Solo has no Save in Task 1. (Since 2.13 both players have a game menu; see 2.13.)
- 1.8: On save the host sends the guest a copy without the token; a save made while the guest is away is sent when they rejoin. The guest keeps copies of one campaign per room, refuses copies dated over 10 minutes ahead of its clock, and a partner copy only replaces other partner copies in a full list.
- 1.8: Continue reopens the saved room code (retrying a taken id 5 times at 1, 2, 4, 8 s), then opens under a new code and says so; restored cans go back to their own shelf slot, else the first free one, else they're dropped; spawn positions are fresh.
- 1.8: Importing an older code of a campaign this browser has a later save of is refused (delete the later save first); store results (`stored`, `alreadySaved`, `newerKept`, `evicted`, `failed`) drive accurate messages.
- 1.9: Settings (key bindings, volumes, UI scale, reduced motion, remembered name and apron) live in `src/session/settings.ts` under `localStorage` key `hue-and-me-settings`; they're client-only and never sent to the partner. Defaults for keys stay in `DEFAULT_KEY_BINDINGS`.
- 1.9: Each action has a main key and an optional second key; hammer is "hold Interact". Choosing a key another action uses swaps them; an action can't lose its only key. Esc is always Cancel's main key; Esc while choosing a key cancels.
- 1.9: Bindable keys: letters, digits, number pad, arrows, punctuation, Shift, Space, Tab, Enter and editing keys (not Ctrl/Alt/Cmd, Caps Lock or F-keys). In-game shortcuts ignore modifier combinations.
- 1.9: Tab is the recipe-book key and is captured only while playing and not paused. Recipe book, orders and ping show "coming soon" hints bottom-right (the recipe book became the color book in 2.6).
- 1.9: Stored settings are parsed field by field; an action left without a key gets its free default keys, else the first free letter or digit, keeping the rest of the remap.
- 1.9: Volumes default to master 80, music 70, effects 80 (stored only). UI scale 80–150% scales the HTML overlay via `--ui-scale`, never the canvas. Reduced motion follows the system by default (On/Off override) and stops walk bob, highlight pulse, arrow bounce and CSS transitions.
- 1.9: The lobby remembers the last name and apron you pick; as a guest it replaces a continued campaign's saved partner name. Settings is reachable only from the main menu in Task 1. (Since 2.13 Settings is also reachable from the in-game menu.)
- 2.1: Cans have no base: a can holds a sheen (or none yet), whole ounces of all 5 ingredients, a state, hammer and shake progress in ticks, and a cost. Ingredient ids W Y B R K; symbols circle, sun, drop, heart, square.
- 2.1: A can's cost is always the material cost of its contents at current prices: snapshots must match it exactly and saves recompute it on load. Pouring out (the mixer's Empty) keeps the can and its sheen and wastes only the paint.
- 2.1: A shaken can stays "shaking" at full progress until taken out, which marks it finished. Colors are matched against the whole catalog regardless of unlocks; a partly filled can lists the colors it can still become.
- 2.1: Unlocks are stored as lists (ingredients, sheens, color codes); sheens unlock separately, Matte and Semi-Gloss at the start. Debug: `CONFIG.debug.unlockEverything` and `unlockEverything(state)`.
- 2.1: Save format 2 holds stock and unlocks (Task 1 saves get the starting ones); a stored can that can't be read is left out (and logged) rather than refusing the save. Protocol 5; snapshots validate can fields, stock and unlocks strictly via shared sim readers.
- 2.2: Out of empty cans shows "Out of empty cans." A new `unavailable` focus shows a reason with no key; a spot where something can be done wins over a nearer one that only explains why not. A spot can offer one action per key (mixer: E opens the panel, Space picks up), and the HUD shows both. (The two-actions-per-spot part is superseded by 2.11: one action per spot.)
- 2.2: The sheen picker is local session state; choosing sends `interact` with a `sheen`, checked against the `chooseSheen` focus, and a queued choice is dropped if the focus has moved.
- 2.2: The mixer lock is `Player.mixerLock` in sim state; the panel entries live only in that player's UI. Panel commands `mixerCancel` / `mixerEmpty` / `mixerDispense` (with `pours`). Dispense and Cancel always release the player; a refused Dispense pours nothing and shows the reason for 3 s. The guest predicts its own release (an exception to "commands aren't predicted"). Protocol 6.
- 2.2: Pouring: one ounce every 0.25 s (5 ticks); stock is used per ounce as it pours, and Dispense counts ounces other pours still owe. The can can't be taken, emptied or reopened while pouring.
- 2.2: The mixer icon shows the final result of the pour: code and name, "Custom mix" for a full non-catalog can, otherwise "n/4 oz".
- 2.2: Panel keys: 1–9 / number pad add ingredients, Enter dispenses, Esc cancels, Backspace empties; panel keys win over Cancel's second key; game keys and shortcut hints are suspended while a panel is open.
- 2.2: Locks are released when the guest drops and when a game starts or continues; the sim also releases a lock whose can has left the mixer.
- 2.2: Debug restock raises each supply to at least its starting amount; a button on the solo screen and for the host, only in `vite dev` or with `CONFIG.debug.restock`.
- 2.3: Bindings stay by position (`KeyboardEvent.code`); labels follow the player's layout. A named layout in Settings ("Keyboard layout", stored as `keyboardLayout`) beats detection; Automatic uses `navigator.keyboard.getLayoutMap()` (re-checked on `layoutchange` and window focus), and QWERTY labels when the browser can't tell. Labels are local only; Reset controls keeps the layout.
- 2.3: Layout tables for US QWERTY, US Dvorak, French AZERTY and Colemak live in `src/session/keyboardLayouts.ts`; a browser-reported map is used as given, so other layouts also get correct labels.
- 2.3: Number-row keys are labelled with their digit on every layout (AZERTY prints `&é"'(` unshifted); panels accept them with or without Shift, and the number pad.
- 2.3: An optional Settings button ("Put actions on their letters") puts Interact, orders and ping on the keys printed E, Q, F; movement stays by position except that a movement key holding one of those letters swaps with the action (Dvorak: Move right takes Interact's old key). Shown only when it would change something; Reset controls returns to position-based keys.
- 2.4: Cause of the playtest join failure (checked with `dig`): PeerJS's default TURN hosts `eu-0`/`us-0.turn.peerjs.com` no longer resolve, so PeerJS's default ICE list is Google STUN only, with no relay. Networks that need a relay can't connect (in any PeerJS game). Fix: a working TURN service in `VITE_ICE_SERVERS`.
- 2.4: Compared with plain PeerJS (same 1.5.5): we use 'raw' serialization (default is binary) and `reliable: true`, which change framing, not ICE; the host refuses non-raw or unreliable channels (only our guests connect); the guest gives up after 20 s including broker registration and destroys the peer (shown as "couldn't reach room in time", not `negotiation-failed`); `config` is set only when `VITE_ICE_SERVERS` is. None of these explain `negotiation-failed`.
- 2.4: Each transport keeps up to 5 attempts of connection diagnostics (60 timeline lines each; stats sampled every 1 s until open, failure or `connectTimeoutMs`). Reports hold candidate types and counts, state changes, ICE errors and the selected pair's types; addresses, ports, ufrag/pwd, SDP, credentials, player names, error texts and the full user agent are scrubbed or left out. "Copy connection details" is in every lobby phase and on the in-game "room ended" notice.
- 2.5 (lid flow superseded by 2.11): Lid flow: Space puts a full can with a sheen on the lid station (other cans are refused with a reason when you try to put them down), Interact puts the loose lid on, and holding Interact hammers; one hold carries on from lidding into hammering from the next tick.
- 2.5: Holding is `PlayerInput.hold`, sent every tick while Interact is down; a tap counts as one tick. Hammering counts only with empty hands, on the lid the player was focused on, and only with a matching `seenFocus` for presses. Two players hammering make single-speed progress. Progress stays with the can if it's picked up. Holding never repeats any other action. Protocol 7.
- 2.5: The host's input queue never repeats a held Interact for a stalled guest, and never drops or merges held inputs when catching up (so a backlog only shrinks once the guest lets go). The shaker counts from the tick after the can goes in and is done exactly 300 ticks (15 s) later; taking it out early is refused, and taking it out marks it finished.
- 2.5: Render: progress pill and mallet blows over the lid station, clockwise clock with seconds left over the shaker, vibration while running, a "Done" badge; reduced motion keeps only the static bar, clock and badge. No audio yet.
- 2.6: The color book is local UI state (never sim state or sent to the partner). Tab or its hint toggles it during unpaused play with no panel open; it opens with the cursor in the search box, where the game ignores typing. Enter leaves the search box with the book open so you can walk; Tab or Esc closes it (Esc closes the book before the host's menu, also while paused). Character keys type in the search box even if bound to Cancel or the book.
- 2.6: Search matches every typed word against code or name, ignoring case, dashes and spaces. Locked colors are listed after unlocked ones, marked with what unlocks them; pins come first. Prices are shown for a chosen sheen using the sim's `sellingPrice`.
- 2.6: Pins live in settings (`pinnedColors`), at most 6, catalog codes only, kept by Reset all; locked colors can be pinned. The mixer panel shows pinned recipes read-only.
- 2.6: The mixer carries 5 labelled ingredient canisters (symbol on each). Cans outside the mixer carry a tag: the code for a full catalog color, "Custom" for other full cans, and "W1 B1 · 2/4 oz" for partly filled cans; empty cans and cans in the mixer have none. Book search and sort live in `src/session/colorBook.ts` (presentation, not game rules).
- 2.7: Customers walk tile centre to tile centre at 2.5 tiles/s, stepping by BFS over customer tiles (tiles a player overlaps and tiles other customers hold are blocked), only taking steps that get closer and otherwise waiting; they freeze mid-step if a player walks into their target tile. Customers never block players.
- 2.7: Taking an order is one Interact press at the register on the first customer once they're at the front spot; the order is revealed 1 s later (queue patience pauses meanwhile) and the player is free to walk. Order numbers count up from 1. Order size comes from `CONFIG.customers.orderSize` (1 for now); items start as `toDo`.
- 2.7: Arrivals: first at 4 s, then every 20–35 whole seconds (seeded); at most 6 customers in the store; an arrival waits while the store or queue is full or the entrance is blocked.
- 2.7: Queue patience 45 s (no variation). Production patience from the hardest color's complexity 1–4: 80/95/110/125 s, plus 30 s per extra can, ±5 s. Moods: happy ≥75%, neutral ≥50%, impatient ≥25%, angry below. At 0 the customer stays angry until 2.9 adds leaving.
- 2.7: After ordering, customers wait next to a decorative aisle or on another free customer tile (never queue tiles, the entrance or the tiles in front of the register and pickup area). Customers and orders aren't saved; a continued campaign starts with an empty store. Protocol 8. Debug "Spawn customer" button in dev or with `CONFIG.debug.spawnCustomer`.
- 2.7: Customers come in only while every customer in the store has a free wait spot; side spots never include tiles next to the entrance. Orders plus customers yet to order are capped at `CONFIG.customers.maxOrders` (200, within the snapshot limit of 256). Customer config is checked and rounded once by `customerSettings`. Customers fade in over the tile before the door.
- 2.8: Item to do / in progress is derived by the sim every tick from the cans: a can counts once it has at least 1 oz (poured or queued in the mixer), has the item's sheen, and can still become the item's color. Each can counts for at most one item (maximum matching; oldest order and earliest item first, older cans preferred); cans in the pickup area don't count. Ready in pickup and delivered are set by 2.9; `Order.status` is `open | complete | lost`.
- 2.8: "Mine" is a validated sim command that sets or clears one player's claim (non-exclusive, not predicted on the guest). Protocol 9. The selected ticket and its customer highlight (violet ring and arrow) are local UI state. A queued Mine click waits for a tick with no key command, so it never swallows a key press or hold.
- 2.8: The order list and the color book share the right-side slot (opening one closes the other); Q toggles the list, Esc closes it before the host menu, and it doesn't pause the game. The strip at the top shows one card per order (number, swatch, code, sheen abbreviation and status per item, a status word, patience bar, claims); the list adds customer, names, prices, total, patience seconds and mood, and the Mine button.
- 2.9: Pickup area: only finished paint goes in. A can put in an empty slot is set aside (`ready`, with an order/item assignment) for the oldest open order that needs it; that order's other matching cans join the same slot, so each slot holds one order's bundle (up to 3). An order whose bundle is being carried counts as having one, and a carried bundle can go back into its own order's slot. Paint no order needs is refused (shelf or counter instead). Picking up takes the whole bundle, or one leftover can.
- 2.9: Delivering means walking into the customer area through the employee opening and pressing Interact next to a waiting customer with a can or bundle; each can is checked for exact ounces, sheen and finished state and paid at once (shared whole-dollar cash, starting at $150) with a floating "+$N" (1.5 s). The tip is paid once when the order completes, from patience left then (10% at ≥75%, 5% at ≥50%, rounded half up once). Refusals give a reason and change nothing.
- 2.9: Customers whose patience runs out leave angry; the order closes as lost and its set-aside cans revert to finished paint where they are. Closed orders are removed at once; totals live in `stats` (cans sold, sales, tips, served, lost). Patience runs only while queueing or waiting, not while ordering. Protocol 10.
- 2.9: Save format 3 (migrates from 2): cash, stats, stock and every can in every station, including carried cans (back to the same player's hands, else shelf, counter, other stations, pickup area, else dropped with a warning) and cans in machines (pending mixer pours are finished at save time, deducting stock; hammer and shake progress kept). Set-aside cans are saved as plain finished paint. Customers and orders still aren't saved.
- 2.10: Tuning is measured with playtest bots (`test/unit/playtestBot.ts`, smoke-tested in `test/unit/playtest.test.ts`) that play the real sim with key-press commands at walking speed (Manhattan paths, a reaction pause after each press, a few ticks per mixer key). One can takes about 30 s from order to payment at best (15 s shaking); one shaker caps two good players at about 3.2 cans a minute (shaker busy about 85%) and one player at about 2.
- 2.10: Arrivals every 15–25 s (about 3 customers a minute). Measured: that is about 95% of the two-player ceiling for fast bots (0.3 s reaction) and about 100% for human-speed bots, which serve everyone as a pair; one fast bot alone keeps up, one human-speed bot loses about 8%. Real players (looking up recipes, making mistakes) will likely fall behind; to tune later (user: "we'll tune later").
- 2.10: Production patience is the Customers spec's steps plus 30 s (110/125/140/155 s by complexity), since with 80–125 s even a perfect delivery found the customer "neutral". Fast bots now earn the 10% tip on harder colors, but complexity-1 orders (110 s) still essentially never do, and human-speed bots rarely; to tune later.
- 2.10: Until days exist the open store unlocks the start and early colors (nine White/Yellow/Blue colors, complexity 1–3); their average ingredient use fits the starting stock, which the start colors alone (3.3 oz White per can) ran out of after about 10 cans. Sheens stay Matte and Semi-Gloss; orders stay 1 can.
- 2.10: In `vite dev`, `&orders=N` or `&orders=A-B` (1–3 cans) sets the order size of a `?solo` or `?seat` game, and `window.__hueFrame()` exposes the drawn frame (read-only) for browser scripts; both are left out of release builds. The scripted two-tab run is `scripts/playtest-seats.mjs` (needs a dev server and puppeteer-core installed separately; not part of `pnpm test`). The scripted two-tab run drives both seats with real key presses, using the frame only to steer.
- 2.11: Interact is the only action key (Space is its second key by default). Each spot offers one action: counters, shelf and pickup area put down or pick up; the mixer takes a can with a sheen and no lid and opens the panel at once if it isn't full, reopens the panel for a can with room, picks up a full can, refuses while pouring; the lid station puts a full can down and lids it in one press, held ticks hammer from the next tick, and a sealed can is picked up (a loose-lidded can can't be picked up: E hammers it); the shaker loads and starts, then gives the can back when done; the bin keeps its two-press confirm.
- 2.11: Holding Interact only ever hammers; putting down, picking up, loading and throwing away each need a fresh press. "Take the can" is a mixer panel button (`mixerTake`, no key) that drops undispensed entries. Protocol 11. Settings version 2: old stored settings drop the pick up / place binding, and its first free key becomes Interact's second key if there's room.
- 2.11: The top-left info panel minimizes to a small button showing its title (e.g. the room code) and any online notice; stored as the `infoPanelMinimized` setting, kept by Reset all. The one-key flow is a little quicker (a human-speed solo bot lost 1 customer in three 6-minute runs, down from 5).
- 2.12: The starting desk changed so the queue can't wall in the pickup area: the queue runs down the west wall (x=1) with the register at x=1, and the pickup area moved to x=2–3 (rows 7–10 are `#q...........#`). Collection spots are customer tiles of the pickup area and front counter (the front counter now has `customerFacing: 'south'`) that don't touch a queue tile: (3,7) for the pickup area and (4..7,7) for the counter; they're never wait spots or queue places. A soak test (full queue, slow serving, 6 seeds × 8 min) checks nobody gets stuck. A waiting customer walks up when a can is set aside for their order in the pickup area (to that area's spot nearest the slot), or when a player behind the desk carries paint they'd accept (to the free spot nearest that player; each player calls only the oldest such order). Spots go to the oldest orders first; when the paint stops being ready the customer walks back to their wait spot. Patience keeps running.
- 2.12: Across the desk, E at a bundle's pickup slot hands it over (`handOver`) once its customer stands at that area's spot; without the customer, E picks the bundle up. A carried can is handed across to a customer at any spot. Serving a customer wins over any other action in reach.
- 2.12: Walk-out tip: 5% of the order total (rounded once, half up), paid once when the order completes, only if the completing delivery is made from the customer floor (the employee opening counts as behind the desk); floats as "+$N extra" and counts in `stats.tips`. Protocol 12. Measured with bots: pairs finish orders about 5 s faster with many more happy customers.
- 2.13: Both players (and solo) have an Esc game menu: Resume, Settings, Save (host only) and Leave game (solo: Resume, Settings, Back to menu, no Save, pausing at once with no countdown). Pause state lists who has a menu open (`menu`) and who of them is in Settings (`settings`); the game resumes, with the 3 s countdown, only when no menu is open. The guest asks with a `menu` message (protocol 13) and its menu appears once the host's pause includes it (one round trip).
- 2.13: A player who drops has their own menu closed; on return both press Ready as after any drop. The partner sees "X is in the game menu." or "X is changing settings." Settings stay per browser and are never sent to the partner; changes apply live.
- 2.13: Esc goes to whatever is on top: a key being chosen in Settings, then Settings (back to the menu), then the menu (resume). With no menu open, an active production panel, the color book or the order list take Esc first; during a pause a disabled panel lets Esc open your menu. While your menu is open the game's keys are blocked (keyboard blocks are counted per source, panel or menu) and focus stays in the dialog.
- 3.1: A day is before opening → open (240 s) → after hours (60 s) → lights out (until everyone has walked out, at most 6 s) → results (`src/sim/days.ts`, numbers in `CONFIG.days`). Each player marks ready (`dayReady`); only the host confirms (`confirmDay`, refused while paused), then a 3 s countdown that pausing stops and un-readying doesn't cancel. In solo the partner is always ready. Day stats run beside lifetime stats. Ready marks carry the step they are for (`readyFor: { day, step: open | next }`) and are ignored otherwise. Protocol 15; save format 4 (`day`; Task 2 saves start at day 1).
- 3.1: Arrivals follow the Days spec demand table, counted in cans and seeded per day (`src/sim/demand.ts`), stratified over the first 87.5% of the opening (one customer per equal slot, first about 4 s in, none in the last 30 s); arrivals not in by closing never come. Order size runs from the config min to the larger of the config max and the row's max (2 cans from day 5, 3 from day 10). The day's schedule is sent in snapshots.
- 3.1: Production (interact, mixer, claims, hammering, pours, shakers) runs only while open or after hours; players can walk in every phase. Shake and hammer progress freeze overnight and resume next day; held machines look paused ("Paused · N s"). Lights out turns every unserved customer (queueing, waiting, collecting, with a bundle set aside) into a loss: orders dropped, set-aside cans back to plain finished paint, collection spots, mixer locks and disposal confirms cleared.
- 3.1: A save made during a day continues from that day's before-opening (the per-day seed isn't saved); one made at lights out or results continues at the next day. Dev-only `&day=N` and `&daylen=S` (after hours S/4, 5–60 s). A top-centre clock reads e.g. "Day 1 · Open · 3:42"; a non-modal day panel shows the forecast, stock, colors and ready marks before opening, and a Today / All days table with "Next day" at results.
- 3.2: Results (one sim function, `dayResults`): a Today / All days table (served, lost, cans sold, sales, tips, material cost, waste) plus stored paint value, average time per order, satisfaction, operating profit, cash and lifetime sales, and a bronze/silver/gold rating (`CONFIG.results.ratings`). Operating profit = sales + tips − material cost of cans sold − waste; stored paint is shown as an asset, not counted in profit. Waste covers cans thrown in the bin, paint poured out at the mixer, and cans thrown away in the review.
- 3.2: Average time per order runs from the order being revealed to completion, served orders only, whole seconds. Satisfaction is each served customer's patience left at completion averaged over everyone served or lost (lost = 0), stored in basis points and rounded only for display; ratings compare unrounded figures. Old `stored`-state cans load as finished paint.
- 3.2: Shelf review (`src/sim/review.ts`) at results lists every can with Keep / Throw away for either player (`reviewCan`, host-validated; keeping beyond shelf room is refused; any change clears both ready marks). It starts with finished cans kept while the shelf has room (cans already on the shelf first, then oldest first), the rest marked to throw away, and unfinished cans kept. "Completed paint" is finished cans plus cans done shaking. The shelf holds 2 and accepts any can during the day. On confirm the review runs once: thrown cans removed as waste, kept finished cans move to free shelf slots (a shaken can comes out finished), kept unfinished cans stay put so machines resume.
- 3.2: The host autosaves when the results appear (with the starting review) and again when it confirms them (final marks win; each save replaces the last); solo doesn't save. The guest gets a copy each time, as with manual saves, and the manual Save stays in the host's menu. A manual save at results applies the review as it stands; one at lights out applies the starting review. Continue lists "Day N · $cash · N cans". Save format 5 (format 4 loads with zero new totals); protocol 16.
- 3.3: All money goes through `src/sim/ledger.ts`: `recordSale` (a list of `{canId, price}`; only cans still present are paid, so nothing is credited twice), `recordTip`, `recordWaste`/`throwAwayCans`, `recordPurchase` and `recordClosing`. Totals stay in `StoreStats` (today and lifetime); walk-out tips count inside `tips` and also on their own (`walkOutTips`).
- 3.3: Purchases are totalled by category (cans, sheens, ingredients, storage; equipment in Task 4), charged once, refused when cash is short (spending the last dollar is allowed), and left out of operating profit. The dev restock is not a purchase. `stockValue` (raw materials at cost) exists for 3.7 and isn't shown.
- 3.3: At each review the day records stored value (kept completed paint) and work in progress (kept unfinished cans at full material cost) in `closing`; both are shown separately and neither counts in profit. Results show a Purchases row and an "Unfinished cans value" line only when non-zero. A saved can with no room on load is thrown away as waste. Save format 6; protocol 17.
- 3.4: The shop (`src/sim/purchasing.ts`) is a shared cart in `DayState.cart`, open before opening (until the countdown) and at the results; the day panel gets tabs Results/Today, Cans, Sheens, Ingredients, Storage with a cart summary under each. Either player sends `cartChange` (+1/−1 package, so simultaneous clicks both count); adding is refused for locked products, beyond cash, or beyond storage (20 empty cans, 30 sheen units, 64 oz per ingredient — checked only for what the cart adds); removing is always allowed; any change clears both ready marks. The host's one confirm applies the review, starts the next day, then buys the cart (so results-time purchases count in the day they're for) (charged once per category via `recordPurchase`, stock delivered at once), re-checking it first. Protocol 18.
- 3.4: Each package has a whole-dollar price rounded once, half up (5%/10% off medium/large); a line costs price × count. Prices: cans $3/14/27, Matte $2/10/18, White $8/15/29. Locked sheens and ingredients are listed and marked. Shelf upgrades are listed as "Coming soon" until 3.5. The cart is never saved (a save at results drops it unbought).
- 3.4: Forecast (today before opening, tomorrow at results): the demand table's cans range, an even share per unlocked sheen, and each unlocked ingredient's average ounces per can across unlocked colors × that range, rounded outwards; it never uses the seed. Low-stock warnings bottom-right: 4 empty cans, 2 units of a sheen, 8 oz of an ingredient ("Out" at zero), unlocked items only. The playtest bot buys up to twice the forecast's high end.
- 3.5: Shelf cans carry a world tag with code and short sheen ("BLU-02 M"); standing at the shelf shows a card with the full name, sheen and the order it's for. A new order for the exact recipe and sheen of a finished shelf can gets that can (`src/sim/storage.ts`; `matchItemsToCans` prefers exact finished paint and cans no other order has): the tag turns violet with "#N", the ticket gets a "Shelf" badge ("On the shelf: pick it up"), and the prompt reads "Pick up Sky Blue from the shelf for customer #1".
- 3.5: Shelf upgrades are sold in the Storage tab through the cart (product `shelf`, category `storage`), in order, each once: $100/$250/$500/$800 for 4/8/16/24 cans (2 cans per shelf tile), applied after that night's review when the host confirms. Shelf capacity, the review's limit and the save (`shelfCapacity`) read the same number. New shelf tiles (`CONFIG.storage.shelves`): (8,1), the desk end (8,6, turning the decorative desk end into a storage counter at 4 cans), (1,3), (12,3), (11,1), (3,1); tests keep walking paths, the queue, collection spots, the door and the employee opening clear. A player standing where a new shelf goes is moved to the nearest free tile.
- 3.5: Matching tries finished exact-match shelf cans first, then other finished paint, then the rest, so a shelf can stays with its order (replaces 2.8's "older cans preferred"). A shelf is only used from in front of it (the player's centre within its span on the working side), so shelf end slots never steal focus from a neighbouring station. Save format 7 (older saves at capacity 2; an unknown saved capacity snaps to the largest valid one at or below it); protocol 19 (snapshots reject a shelf size no upgrade gives). Upgrading a shelf respreads its slots, so its cans shift along it. The guest now keeps a new store layout even from a snapshot with the same tick as the last one.
- 3.6: Unlocks come from a rule table (`CONFIG.unlocks`, `src/sim/unlocks.ts`) checked at each day start (new game, load, and the host's confirm after that night's cart is bought); nothing is taken away, and `DayState.newUnlocks` lists what fired. Rules: start colors, Matte, Semi-Gloss, 1-can orders (day 1); early colors and Eggshell (day 3); Red (day 5, $150 lifetime sales); 2-can orders (day 5); Satin (day 7, $100 lifetime purchases); Black (day 10, $600 sales); 3-can orders (day 10); High-Gloss (day 13); complexity-4 colors (day 16, $1,500 sales). Task 4 rows (Warehouse, automation, expansion) are left out. Task 2's start-plus-early set is replaced: days 1–2 have the 3 start colors only.
- 3.6: `Unlocks.orderSize` is the one source of order size (the demand rows no longer carry it). Customers order any unlocked color and sheen regardless of stock. The before-opening panel shows "New today" (not the starting set) and "Coming up" (the next rules and their conditions); the color book and shop say exactly what unlocks a locked item. The forecast at the results uses tomorrow's expected unlocks. Dev `&day=N` grants every rule up to day N; dev `&broke` starts with no cash and no stock.
- 3.6: Emergency supplier credit (`src/sim/credit.ts`, `CONFIG.credit`): offered before opening or at the results when nothing is owed, no unlocked color can be made from stock (paint already in cans doesn't count), and cash is below the cheapest packages that would make one. Taken as a cart product (either player adds it, both approve, the host's confirm delivers it): a fixed kit of 5 cans, 5 Matte, 16 oz White and 8 oz Blue at shop prices ($55, cap $60), $66 owed. The kit counts as purchases and `creditTaken` with no cash paid; the whole of each sale (never tips) repays it until paid off. One credit account: whenever the players are stuck the kit is offered again, even with something owed, and its cost plus surcharge is added to the balance (at most one kit per cart), so owing money can never softlock a campaign. The kit is trimmed to `CONFIG.credit.maxAmount`. A save made mid-day may grant unlocks a day early on load (accepted). Results-time forecast lines for items that unlock tomorrow say "(unlocks tomorrow — buy before opening)"; the shop sells only what's unlocked today. Cash = start + sales + tips − purchases + credit taken − credit repaid; credit and surcharge stay out of operating profit. Save format 8 (format 7 recomputes unlocks from day and lifetime totals); protocol 20.
- 3.7: The economy simulation (`test/unit/economySim.ts`) has the playtest bots play whole campaigns through the real sim, shopping between days with the bot's policy (no debug restock): `economy.test.ts` asserts the Days spec's targets with human-speed bots (2 seeds, 20 days, about 4 s); `pnpm sim:economy` prints the full report (6 seeds × both speeds × 25 days, about 45 s; `economyReport.test.ts`, skipped in `pnpm test`).
- 3.7: Equipment is modelled in the harness until Task 4: at each day's results, after the cart for tomorrow, the pair buys another shaker (up to 3) when the cash left covers its price (`CONFIG.equipment.shaker`) plus a $100 reserve; the price comes off the cash. `n` shakers are modelled as one shaker shaking `n` times as fast. Shakers fit in the 3×2 open equipment area, so the warehouse isn't needed for them and isn't bought. "Demand never outrunning equipment" = each demand row's largest day fits what a pair makes flat out (`saturatedCapacity`) with the shakers they'd own on the row's first day. Task 4 replaces the model with real purchases and machines. The model is an upper bound (no slot contention or walking to extra machines), so Task 4's real machines should measure lower.
- 3.7: Measured (human-speed bots, 6 seeds): the second shaker at $800 is affordable at the results of day 7 and the third at day 10 on every seed (fast bots: the same days; their tips are higher but demand caps both). Customers lost: none on days 1–12, 0.06/day on 13–15, about 0.5/day on 16–20 (sheen storage: 30 units over 5 sheens runs out of one now and then), 1/day on 21–25. With one shaker all along, a human-speed pair loses 0.3/day on 13–15 and 2/day on 16–20, so the second shaker is needed from about day 13, well after it's affordable. Cash after supplies then grows by about about $330 a day on days 13–15, $410 on 16–20 and $490 on 21–25 (about $3,800 left at day 20 after both shakers), for Task 4's warehouse and machines.
- 3.7: Retuned: equipment and expansion prices about 3.2× the first draft (shaker $250 → $800 and the rest in proportion; Warehouse spec), now in `CONFIG.equipment`/`CONFIG.expansions` for Task 4; shelf upgrades $300/$750/$1,500/$2,400 (were $100/$250/$500/$800), in proportion. Sale prices, demand, patience and unlock thresholds are unchanged: the demand table already stays within the capacity the players can afford, and complexity-1 orders now earn the top tip 38% of the time at human speed (77% fast) on these quieter days.
- 3.7: Supplier credit retuned: the 3.6 kit made only White and Sky Blue in Matte, and with every sale repaying it a team starting broke sold about one can a day for a week. The kit is now 5 cans, 3 Matte, 2 Semi-Gloss, 16 oz White, 8 oz Yellow, 8 oz Blue ($73, cap $75, $88 owed), and `CONFIG.credit.repayPercent` (50%) of each sale repays it (rounded once per sale, half up), so the same team serves nearly everyone from day 2.
- 3.7: Bot fixes found by the long runs: shopping goes round the products one package at a time, keeps each sheen to an even share of the 30-unit sheen storage, and uses tomorrow's unlocks at the results (High-Gloss was never bought before); a can left in the mixer by lights out is reused or binned; the second bot gives way when the pair would walk into each other forever; a run started at the results plays the next day. Sim fix: two customers who each want the tile the other stands on (one walking up to collect, the other walking back to wait) pass each other instead of waiting forever (`walk` in `customers.ts`).
- 3.7: The scripted two-tab run takes `PLAYTEST_DAYS=N` (play until day N's results) and `PLAYTEST_MINUTES`, logs each day's totals, and the host clears a can left in hands or in the mixer when a day ends mid-job, waits by the shaker when idle (it used to stand behind the pickup area, blocking the guest), and the guest drops a bundle whose order went at lights out. Measured with `PLAYTEST_DAYS=3` and 120 s days: 3 days, 6 orders (two multi-can) served, 5 lost (4 on day 3, whose Eggshell orders the script can't make: it never shops).
- 4.1: Machines keep the existing station types plus a `machine` field (shaker, expressShaker, dualShaker, mixer, advancedMixer, lidStation, autoLidHammer; `CONFIG.machines`, `src/sim/equipment.ts`), with ids like `shaker-2`, `express-shaker-1`. Express shaker 10 s, standard and dual 15 s (dual has two slots); the advanced mixer pours 2 oz per step; the auto-lid hammer holds one can, lids it on placement and seals it by itself in 3 s (locked until sealed). Each machine slot has a state tag: Free / In use / Working / Paused / Done / Low paint / Bad mix.
- 4.1: Machines are a cart product (`machine`) in a new Equipment tab, charged once under the ledger's `equipment` category and built at the host's confirm in cart (shop) order into the first free equipment spot: (8,3)W, (8,4)W, (10,4)W, (10,3)W (all worked from the walkway at x=9, so no machine shares a working tile with a shelf at any capacity) — room for 4 one-tile machines; a dual shaker takes two tiles. The cart refuses locked machines, too little cash, or no room (checked against the layout the cart would produce, shelves first). Shaker, mixer and lid station are sold from day 1; the four advanced machines from day 13 (new `automation` unlock rule). The worktable and supply rack wait for the warehouse (4.3). Save format 9 (machines bought, rebuilt on load; cans restore to the same machine slot, including sealed cans on lid stations and the auto-lid hammer); protocol 21. Dev-only `&cash=N`.
- 4.1: The economy simulation buys real shakers through the cart (replacing 3.7's model); the bots use every shaker slot but only the first mixer and lid station. Measured (human-speed, 6 seeds): second shaker at day 7's results, third at day 10–11; lost per day 0.06 (days 10–15), 0.63 (16–20), 1.10 (21–25); flat out a pair makes about 12 / 22.7 / 23 cans a day with 1 / 2 / 3 shakers (labour-bound after two).
- 4.2: Either player arranges bought machines in an "Arrange" tab of the day panel (`src/sim/arrange.ts`, `src/ui/ArrangeView.tsx`): a top-down grid of the equipment area plus 2 tiles around it; click a machine, click a tile, turn it with North/East/South/West, or nudge it with arrows. Each move is one absolute command (`moveMachine`: step, station id, top-left tile, facing), allowed only while the shop is open (before opening until the countdown, and at results); it clears both ready marks; refused places show the reason (also in each tile's label) and send nothing; while the day panel is up Tab moves focus instead of opening the color book. Only bought machines move (the starting mixer, lid station and shaker and the shelves stay fixed). Machines move with their contents; anyone standing there steps aside.
- 4.2: A machine must stand on free equipment-area (`o`) floor; its working tile must be open employee floor and not any other station's working tile, including shelf units not built yet; with every shelf unit built, every station, spawn, the opening and the door stay reachable. A move that leaves the cart's machines no room is refused. New machines try the 4.1 spots first, then any tile and facing. Save format 10 stores `{kind, id, x, y, facing}` per bought machine (ids survive gaps, so cans return to the right machine; a machine with no room is dropped and its cans count as waste once) (4.1 saves migrate to their 4.1 spots; a saved place that no longer fits falls back to the first free spot). Protocol 22.
- 4.3: Expansions (`src/sim/expansions.ts`, `CONFIG.expansions`: warehouse $800, extension $2,000, bulk supply room $3,800, production annex $6,400) are a cart product in a new Expansion tab, bought in order, once each (removing one removes the later ones), charged once under the ledger's `equipment` category and built at confirm. The map grows east so existing coordinates stay: the warehouse door moved from the back wall (10,0) to the east wall (13,5); the warehouse (x 13–20) has bulk storage ×2, an ingredient rack and 4×2 of placeable floor; the extension (south) 4×3 of floor; the bulk supply room (x 20–25 north) bulk storage ×2, an ingredient rack and 2×2 of floor; the annex (x 20–25 south) 3×3 of floor. New tiles: `D` doorway (employee floor; no machine may stand on it or next to it) and `_` void. Customers never get the new floor. The number owned is derived from the layout's tiles. Removing an expansion or supply rack from the cart also removes machines that need it and trims supplies to the room left. Decorative stations (bulk storage) reserve no working tile.
- 4.3: Unlocks: the warehouse from day 5 with 18 cans sold (which also unlocks the worktable and supply rack, both needing the warehouse owned or in the same cart); extension day 13, bulk supply room day 16, annex day 18, each also with 18 cans sold. Storage is capacities only (stock doesn't physically live in the warehouse): base 20 cans / 30 sheen units / 64 oz per ingredient; the warehouse adds 20/30/64, the bulk supply room 40/60/128, each supply rack 10/15/32. The worktable holds two cans. Machines bought once the area behind the desk is full go onto warehouse floor. Save format 11; protocol 23.
- 4.3: Camera (`src/render/camera.ts`): fit the store while the whole map fits at the starting scale (i.e. until an expansion is owned); then each player's camera follows their own player at the starting store's scale, clamped to the map, easing about 140 ms (snapping with reduced motion or on resize). A new Zoom action (Z by default, in Settings, help and the shortcut hints; left alone by "Put actions on their letters") toggles a fit-the-whole-map view once the store is expanded.
- 4.4 (user playtest feedback): Busier days: the first customer arrives 3 s after opening and the others in the middle 60% of their time slot (`arrivalJitter`). Demand (cans) is now 10–12 / 11–13 / 11–13 / 13–15 / 14–18 / 16–20 / 18–22 / 20–25 from days 1 / 3 / 5 / 7 / 10 / 13 / 16 / 21 (was 3–5 … 17–24), each row just under what the shakers owned by then can make. Starting stock 16 cans, 12 Matte, 12 Semi-Gloss, 48 oz White, 16 oz Yellow and Blue (covers day 1's top; day 2 is bought in the shop). Machine prices ×1.875 rounded to $50 (shaker $1,500) so the second shaker lands at day 6–7 and the third at day 11; expansions and shelf upgrades unchanged. Measured (human-speed bots): no losses on days 1–9, 0.9 a day on 16–20.
- 4.4: Why an easy day rated bronze: satisfaction was the share of patience left, and with 110 s patience and ~30 s minimum per can even perfect bots peaked near 77% (gold needed 75%), a real player near 55% (under silver's 60%). Now a customer served while still happy (at least 75% patience left) counts as fully satisfied, in proportion below that; gold needs everyone served and 85% satisfaction, silver 80% served and 65%, bronze 60% served. Measured on days 1–6: human-speed bots gold on 22 of 24 days, slow (1.5 s reaction) bots silver on 21 of 24; `economy.test.ts` asserts this.
- 4.4: End day: during after hours an "End day" control at the top right; each player votes (`endDay` input; shown to the partner; either can take theirs back; solo needs one press), and once everyone has voted the lights go out at once. It warns "N customer(s) still waiting will leave and count as lost" (counting everyone not leaving, queue included). Protocol 24.
- 4.4: Setting paint on the counter: each finished can on a front counter or pickup slot is claimed by the oldest waiting order it matches (in can creation order; a bundle by its own order first); that customer walks to the nearest free collection spot and takes the cans at that station on arrival, paid as across the desk (no walk-out tip). Bundles in the pickup area are collected automatically too (no Interact). A player carrying a matching can behind the desk calls the customer up, who takes it the moment it's set down. Handing a carried can across with Interact and walking out still work.
- 4.4: Shop: one unit per product (1 can, 1 sheen unit, 8 oz) with a single − and + per row; bulk discounts apply automatically per line (5% from 5 units / 16 oz, 10% from 10 / 32 oz), shown on the row and in the line total; the cart summary counts "items".
- 4.5: Pings and quick messages bypass the sim: they're separate `signal` messages (protocol 25), never in snapshots or saves; each side keeps its own board. Shared rules (target kinds, the eight UI spec messages, target checks, positions, descriptions) are in `src/sim/pings.ts`; the channel, board and rate limiter in `src/session/signals.ts`. The host checks each guest signal (shape, target exists, rate limit) and doesn't echo it back; the sender's own copy shows at once (solo shows your own).
- 4.5: Ping (F) picks the interact focus; otherwise, within 1.6 tiles and not behind the player, the nearest customer, then a working station, then a decorative one; otherwise the player's own tile. Orders and stock warnings have small "Ping" buttons. Quick messages: G opens a list, 1–8 (or click) sends and closes, Esc closes it before the game menu; it doesn't pause or block walking. Messages carry a target when it makes sense ("Need help" your ping target or spot; "Out of stock" the focus or the first supply that's out; "Check warehouse" none; the rest the focus only).
- 4.5: The partner sees a floor ring and pin in the sender's apron colour with icon and name (and the message words) for 6 s, fading over the last 1.5 s, an edge arrow when it's off their camera, and a feed line ("Jacob pinged the shaker", "Rosa: Paint is ready (the shaker)"; latest 6). Rate limit: 4 pings and messages per 4 s per player (sliding window; the host's window for the guest is 1 s shorter); excess shows "Slow down"; reconnecting doesn't reset it. Rate numbers in `NET_CONFIG`, display timings in `SIGNAL_CONFIG` (session). Digits bound to a game action are left to that action while the quick list is open; each Esc closes one overlay.
- 4.6: HUD regrouped to the UI spec (`src/ui/HudStats.tsx`, box sizes in `src/ui/hudLayout.ts` shared with CSS): top left day, cash and today's revenue above the minimizable info panel (still starts expanded); top centre the clock ("Open · 3:42", no day number) and tickets; top right today's served, lost and satisfaction (live, same rule as results) plus End day after hours (the box always reserves its after-hours size); bottom left the player panel (name in apron colour, carried item with swatch, prompt; a refusal notice replaces the prompt while it shows; the panel grows to fit, never clipping); bottom right stock warnings, the signal feed and shortcuts (short labels, full names in aria-label and tooltip).
- 4.6: Play area (`src/render/playArea.ts`: usable floor, stations and what's drawn above them; walls may sit under the HUD) stays clear of the HUD: the fitted store shrinks to no less than 70% to clear the corner boxes (else stays full size), and the follow camera centres the player in the space the HUD leaves. Guaranteed (tested, info panel open or folded) at 80% and 100% UI scale from 1024×640 to 1920×1080, 125% from 1280 wide, 150% from 1536×864; below that the store keeps full size and may sit under the HUD edges. On narrow windows the clock stacks above the tickets (the strip keeps at least 11rem). HUD space is measured with a ResizeObserver (no per-frame DOM reads), the camera plan is cached, toggling the info panel or UI scale eases the camera, and following after an expansion uses the HUD-aware home scale. The day panel comes before the HUD in tab order.
- 4.6: Machine tags have an icon per state plus words: Free (ring), In use (dot), Working (arc), Paused (bars), Done (check), Low stock (no-drop), Bad mix (cross). High contrast (Settings → Accessibility, live): black/white overlay with thick borders, one contrast filter pass on the world, black background, black-on-white machine tags. Screen shake (`src/render/screenShake.ts`, deterministic, renderer-only): small when a customer leaves unserved, bigger at lights out with customers waiting; on by default, always off with reduced motion. Settings version 3. Satisfaction is shown rounded down (84.6% reads 84%, matching the rating).
- 4.7: The economy bots use every machine they own (each job claims its machine; a waiting bot steps off machine working tiles) and buy from a fixed wishlist at the results with a $100 reserve: second shaker, warehouse, third shaker, auto-lid hammer, mixer, express shaker, advanced mixer (locked items skipped; an unaffordable one is saved for). When storage can't hold a day's forecast they buy room first (warehouse, then up to 2 supply racks), and racks and worktables go on the warehouse floor. `economy.test.ts` runs 25 days and asserts days 13–20 lose at most 3% of customers, the warehouse and a non-shaker machine get bought and used, and equipment spending is at least twice the cash left at day 25.
- 4.7: Finding: past two shakers a pair is labour-bound (~22 s of work per can; a human-speed pair makes ~23 cans flat out whatever else it owns, a slow pair ~16), so days 21+ demand is 20–22 (was 20–25) and equipment, expansion and shelf prices and storage stay as they are (they pace spending; cash at day 25 is ~$1,200–1,500 instead of ~$6,500). Unlock thresholds rose to about half of what slow bots reach by then: Red $600, Satin $350 spent on supplies (cans, sheens and ingredients only; storage and equipment no longer count), Black $1,600, complexity 4 $3,200.
- 4.7: The scripted two-tab mid-game run is `PLAYTEST_MIDGAME=1` (`&day=5&cash=4000`): plays day 5, buys the warehouse and a shaker, places the shaker in the warehouse on the Arrange tab, uses it during day 6, and finishes on customers served. The `&day` switch grants the warehouse unlock directly; the economy simulation earns it by play (bought on day 9–10 on every seed). Recorded run: day 6 ended with 9 cans sold, 7 served and 10 lost (the scripted bots are slow at the counter, not a game fault), $2,300 spent on equipment, a can shaken in the warehouse shaker.
- 5.1: Sound cues come from a pure diff of successive authoritative states (`src/session/sounds.ts`, numbers in `SOUND_CONFIG`; `PlayableGame.latestState()`: the sim state on the host and solo, the newest snapshot on the guest), synthesized with Web Audio in `src/ui/soundEngine.ts`/`soundRecipes.ts` (one AudioContext created on the first gesture, master gain, a limiter, at most 12 voices; an error never stops the sound loop); no sound files, no protocol change. Cues: door bell, order revealed, pickup, place, pour, lid, hammer taps (one per 0.25 s), sealed, shaker start/quiet rattle every 3 s/done, sale, tip, trash (when waste goes up), impatience, angry leaving, stock low/out, purchase, unlock, opening, closing, lights out, ping and quick message.
- 5.1: No replays: a director's first state only sets the baseline, older states are ignored, jumps over 2 s are absorbed silently (reconnects, hidden tab), one-shot events are remembered by id (last 512), and each kind has a minimum gap (pour about 3 a second overall). The partner's own actions play at 70%; no distance attenuation. Can sounds only while open or after hours. Effects gain = (master/100)² × (effects/100)²; Mute is a setting (settings version 4), no key.
- 5.2: Music is original note data in F major written as text in `src/session/music.ts` (ii–V–I 7th/9th voicings, swung eighths, walking bass, brushed drums; main loop A1, A2, B, a resting bar; calm loop with rests; numbers in `MUSIC_CONFIG`), played by soft synthesized instruments (`src/ui/musicInstruments.ts`) through a page-wide lookahead scheduler on the 5.1 context and limiter (`src/ui/musicEngine.ts`: wakes every 25 ms, schedules 120 ms ahead).
- 5.2: Sections come from the authoritative day phase and timer (`musicMood`), so both screens switch on the same tick: calm (84 bpm) in menus, lobby, before opening and results; main (112) while open; intense (124, extra layers) in the last 60 s of opening and after hours; silent at lights out (1 s fade). Changes wait for the next bar line; asking for the playing section changes nothing, so reconnects never restart it. Paused: keeps playing at 40%. Hidden tab: fades out, resumes at the next bar; after a short stall the notes that fell in it are dropped (never started late). Muted: keeps time silently. Level: `musicGain` × 0.5 (peaks ~0.11 at default volumes, under the effects).
- 5.3: Sounds and effects share `canChange` (`src/sim/canChanges.ts`: picked up, put down, lidded, sealed, poured into, shake started, shaken). One-shot effects come from a pure state diff (`src/render/effects.ts`, `EFFECTS_CONFIG`) with the sound director's no-replay rules; pooled Pixi shapes, at most 48 at once. Effects: a bounce on every put-down into a slot (320 ms), 8 sparks per mallet blow at manual lid stations (under the can's tag), checkmarks (1.1 s) when a lid seals, a can finishes shaking and a customer leaves served, drops arcing from the poured ingredient's canister while pouring. Shaker vibration, the mallet and floating revenue already existed.
- 5.3: Reduced motion: no bounce, one still fading star instead of sparks, checkmarks fade in place, a still dotted pour arc, doors snap, celebration splats static.
- 5.3: Decoration: depth-sorted images on the inside of the north and west walls from a fixed list (`DECOR_PLACES`; anything not on a wall with floor in front is skipped): a "HUE & ME / PAINT CO." sign, two swatch posters, SWIRLOO and PRIMLY posters; made-up brands TWIRLWELL and GLAZEBY on supply crates, SWIRLOO and DABBLETON on storage cartons; paint stains on aprons and the worktable. The front door is two sliding glass leaves per entrance that open for customers within 1.6 tiles (260 ms; at once when a customer is in the doorway) and fade to 30% while open so they never hide customers, with an OPEN/CLOSED sign following the day phase. In high contrast, sparks are white with a black outline and checkmarks a black disc with a white tick.
- 5.3: Results celebration: a banner for rated days only (gold "Masterpiece of a day!", silver "Great day!", bronze "Nice work!") with 10/7/5 paint splats at fixed positions, hidden from screen readers (the rating line says it). FPS unchanged: 60 fps with p95 16.7 ms, also under 6× CPU throttle.
- 5.4: Ounces are stored in hundredths (`OUNCE_UNITS = 100`; config stays in ounces) and shown to a tenth. Holding a canister is a per-tick input (`PlayerInput.pour`) applied on the host by `pourAtPanel` after commands: 2 oz/s (advanced mixer 3 oz/s), a tap about 0.1 oz, straight from the shared stock; it stops on release, stock out, a full can (5 oz; recipes stay 4 oz), leaving the panel, pausing or the day ending. The guest predicts its own pour only for the panel display. Protocol 26; save format 12 (`migrateV11` multiplies old ounces by 100).
- 5.4: Accuracy per ingredient against the recipe: within ±0.25 oz on all = perfect (bonus tip of 10% of the can price, minimum $1, paid once with the sale, counted in tips, ★ on the tag); within ±0.75 oz on all = normal sale; else the customer refuses it ("Too far off White to sell…"), keeps waiting, and the can stays the players'. Interact at the mixer reopens the panel for any can with room left (only a full can is picked up). Emptying at the mixer leaves the books balanced to within 50¢ per can; cash stays exact. The guest input queue never merges a held or pouring tick with a command. Days 7–9 demand trimmed to 13–14 cans (taking a can now goes through the panel). A can's colour is the closest catalog colour among those within tolerance (ties go to the colour the order wants); otherwise it's a custom mix. Material cost is per hundredth of an ounce, rounded once per can.
- 5.4: Dispenser panel (`src/ui/MixerPanel.tsx`): canisters with layout-aware key, symbol, name, stock level and "Low"/"Out" warnings; a measuring-cup can with 1 oz lines, paint stacked by ingredient and dashed recipe marks; a recipe picker (this can's order items plus pinned colours); per-ingredient readout and a NOT READY / READY / PERFECT light; Take (Enter), Empty (Backspace), Leave (Esc). Key repeat ignored; blur or closing stops pouring.
- 5.4: Bots pour with seeded error: human-speed bots are off by 0.3–0.6 oz on 14% of canisters and slip (0.8–1.2 oz off) on 1%, slow bots slip on 6%; they read the light and fix or redo a mix. Finding: losses rise steeply with the slip rate (3% slips push days 13–20 to 3.5% lost, 5% to about 4.7%), so the mid and late game have little slack for pouring mistakes — carried into 5.6.
- 5.5: The tutorial is its own unsaved game in the sim (`src/sim/tutorial.ts`, `GameState.tutorial`, `createTutorialGame`): an open day-1 store with only White in Matte and Semi-Gloss, a frozen clock, scripted patient customers, no random arrivals; never captured as a campaign and the host refuses to save it. Steps: move, take an order, color book, can and sheen, pour, lid, shake, deliver (counter pickup), storage (a leftover White Semi-Gloss can on the counter goes on the shelf), shop (before-opening phase, cart must not be empty), mixing (unlocks Yellow; a Butter Up YLW-02 Semi-Gloss order), done. Steps finish on milestones latched each tick (early completion counts; at most one step per tick); move and color book wait for every taking-part player (solo: p1).
- 5.5: A `tutorial` input action (`book`/`skip`/`skipAll` with the step) only applies to the current step. Skip tutorial needs a confirm and ends it for both. The step card shows the player's own keys, a "You ✓ / Partner …" line on each-of-you steps, Skip step, Skip tutorial, Hide, and Back to menu when done; world highlights are blue rings and arrows. Main menu: a solo "Tutorial" entry and a first-visit nudge; online: the host's lobby checkbox "Play the tutorial together". `?tutorial` / `?seat=N&tutorial` shortcuts. Protocol 27; settings v5 (`tutorialSeen`, `warehouseTipSeen`); save format unchanged.
- 5.5: In a tutorial the day panel hides the forecast, "Coming up" and the shop's "Needed"; card numbers (can size, tolerances, shake time) and canister keys come from config and the mixer's own key labels; a guest's color-book press is resent each second until it lands; `tutorialSeen` is set whenever a tutorial runs; Esc closes the "Skip the tutorial?" question before the game menu.
- 5.5: Warehouse tip: a one-time dismissible card per browser once the warehouse is for sale or owned (camera follow, Z zoom, Arrange).
- 5.6: Days 21+ demand stays at 20–22 cans; the late game gets harder through what's ordered: colours weighted by complexity 1/2/3/3 from day 21 (`customers.colorWeights`, `colorWeight` in `src/sim/demand.ts`, also used by the shop forecast; with no weights the pick and RNG use are exactly as before), and orders of up to 4 cans from day 26 (unlock `fourCans`; from day 21 it cost slow pairs too many medal days). Day 21 announces "Customers want harder colors" under New today (a notice-only unlock rule, `harderColors`; such rules unlock nothing and aren't listed under Coming up). No save or protocol change.
- 5.6: Targets, human-speed bots days 21–30 (`economy.test.ts`, 30 days): at most 6% lost and at most 2 a day, a medal every day, gold on 4–8 of 10 days, every unlock by day 26, equipment spend at least twice the cash at day 30, machines owned by day 27 used. Measured over 6 seeds: 1.9% (21–25) and 3.4% (26–30) lost, 53–67% gold. Slow pair (`economySlow.test.ts`): never needs credit, cash never negative, 2nd/3rd shakers by days 9/16, a medal on at least half of days 13–20 and 21–30 (measured 67–80%, about 35% of customers lost from day 13).
- 5.6: Pouring sensitivity: at 3% slips a human-speed pair loses 2.5% on days 21–25 and 6.4% on days 26–30; 4-can days carry the slip risk. Slip model unchanged. Machines unchanged: a human-speed pair makes about 23 cans flat out with any machine; a slow pair gains about 1 can from one extra machine, 2 from three. The two-tab script takes a mixed can through "Take the can" (broken since 5.4); a day-26–28 run with 4-can orders and a warehouse shaker played without deadlocks.
- 5.7: `&stress=N` (dev builds only, 1–60, `CONFIG.debug.stressCustomers` 0 by default and ignored in production) fills the queue, then adds customers with orders already placed at free wait spots. The frame-rate target is p95 ≤ 18.5 ms over 8–10 s with 30 customers at 1× and 4× CPU throttle (`scripts/perf-stress.mjs`, system Chrome); a sim benchmark requires at least 10× real time (measured ~7,500 ticks/s). Before: 50 fps at 6× throttle; after: 60 fps at 1×, 4× and 6×, guest seat included.
- 5.7: The hot spot was HUD re-renders (one ticket's patience redrew all 30 tickets): `shareHud` keeps unchanged HUD parts as the same objects and ticket cards are memoized. React has its own build chunk (no size warning); PixiJS still loads only with the game screens.
- 5.7: `scripts/deploy.sh` refuses uncommitted changes (the build is stamped with the commit), builds, then makes one commit on top of HEAD with a temporary git index (HEAD's tree plus `index.html`, `favicon.svg`, `assets/` and `.nojekyll` from `dist/`) and force-pushes it to origin's `deploy`; it never touches the working tree, index or current branch, so it works from a detached worktree, and a failed build or push changes nothing. No relay is bundled; the README documents TURN options. Chrome checked with screenshots (including the build served from `/hue-and-me/`); Firefox and Safari couldn't be automated here and are left to the user, along with the two-network test.
- 5.8: From the user ("just be like buy more x"): the between-days panel has Results | Supplies | Upgrades at the results, Supplies | Upgrades before opening (starting on Supplies). Results: the rating plus Served, Lost, Money made (sales + tips) and Cash tiles; everything else behind a "Details" disclosure, closed by default. The shelf review is one summary line ("Leftover paint: 3 cans kept, 1 thrown away. Change") that opens to Keep / Throw away; hidden when there are no cans. This supersedes the panel layout in 3.4, the forecast display in 3.4, and "Coming up" / locked listings in 3.6 (locked supplies and machines are hidden; the forecast still runs internally).
- 5.8: Supplies: one row per unlocked supply ("You have N", − count +, price; a small discount tag only once one applies; a one-line note when + is blocked by room or cash), a one-line cart summary ("Cart: 6 items, $16. Cash after: $484."), and "Restock for tomorrow" ("for today" before opening): a `restock` command (protocol 28) either player can send; the host tops each unlocked supply up to the forecast day's top-of-range need, counting stock and the cart, never removing anything, and shares packages out round by round when cash or room runs short. Upgrades: Machines | Shelf | Warehouse | Arrange with the existing views. "New today" is one short line before opening.
- 5.9 (replaced by 6.6's order bubbles; the sentence bubble and phrase tables are gone): Speech bubbles come only from state: an order shows one from its reveal tick for 5.5 s of game time plus 1 s per extra can (`SPEECH_CONFIG` in `src/render/speechBubbles.ts`); paused it stays up, reconnects never replay it; no protocol message or sim state. Words come from original phrase tables (5 personalities, 30 projects, one-can and multi-can patterns), picked by a hash of game seed, day, customer id and order number so both screens agree: greeting + project + paint ("Name (CODE), Sheen"), multi-can orders listed naturally.
- 5.9: Bubbles are drawn in screen pixels (21 px text at any zoom) on their own Pixi layer over the store and under the HTML HUD, never taking clicks: under the customer with the tail up, flipped above or slid sideways to stay clear of the view edges and HUD boxes (if neither side fits, the side that covers less, tail hidden when pushed over the customer), none when the customer is off screen; white at 80% opacity, the whole bubble at 35% while it covers this player's own character; at most 3, newest on top; hidden when the customer leaves. Pop-in 200 ms and fade 700 ms; reduced motion just shows and hides; high contrast is solid white with a black border and outlined text. The full Orders list shows each customer's line under its ticket.
- 5.9 (follow-up, user asked for more variety): phrase tables moved to `src/render/speechPhrases.ts` and grown to 10 personalities (60 greetings, 60 closers, with their own voice), 128 projects, 40 optional reasons, 27 colour reactions, 44 one-can and 23 multi-can frames (some per personality). Greetings, projects and reasons come from a per-day shuffle (seed, day) read at the order number, so nothing repeats within a day until a table runs out; lines are capped at 160 (one can) / 230 characters (several), dropping optional parts first.
- 5.10: The warehouse is in the starting layout (`startingExpansions: 1`); its shelves are working stations: a can case shelf, a sheen case shelf and a cartridge rack (the sheen shelf and rack open a numbered picker). Bought stock lands in the warehouse. Up front (`CONFIG.front`, `src/sim/restocking.ts`): at most 6 empty cans (low at 2), 4 of each sheen (low at 1), and per mixer an 8 oz canister per ingredient (low at 2 oz). A case fills its supply to full taking only what's missing; a cartridge fills a canister to 8 oz (or what the warehouse has), the old remainder lost as waste at cost. Carrying is a `ProductId` on the player (one thing in hand; stock leaves the warehouse only when unloaded or installed; it can be put back). Production draws on the front only; the shop, Restock and the credit kit count front + warehouse. Protocol 29, save format 13 (`migrateV12` adds the warehouse and fills the front from saved stock). The worktable and supply rack keep the old warehouse unlock rule. A cartridge that would leave a canister lower than it is now is refused. Front supplies going low or out play the stock warning sound.
- 5.10: Demand cut (user OK'd "for now"): 8–10 / 9–10 / 9–11 / 10–12 / 11–13 / 11–13 / 11–13 / 12–14 cans for days 1/3/5/7/10/13/16/21, because at the old demand the bots spent 35–45% of their time fetching and lost a quarter of customers; queue patience 50 s, production patience +5 s per complexity, +40 s per extra can. Starting Yellow and Blue 24 oz. Human-speed bots: 1–2.3% lost over 30 days, a medal every day, gold on 17–20 of 30; waste about $20 a day from canister remainders. Tutorial gains "Fetch a case" and "Fill a canister" steps.
- 5.11: Eased pouring: the mixer lock records the flowing ingredient and its rate in thousandths of full; holding raises it in even steps from 30% to full over 0.6 s, letting go lowers it to zero over 0.35 s (`pourStartPercent`, `pourEaseInSeconds`, `pourEaseOutSeconds`); each tick pours that share, rounded to a hundredth of an ounce (at least 0.01). At 2 oz/s a tap pours about 0.06 oz, the ramp 0.75 oz (vs 1.2 at full rate), the tail 0.30 oz (advanced mixer 0.45). Holding another canister during a tail waits for it to stop; pressing again speeds back up from the current rate; taking the can, cancel, Empty, closing, an empty canister or a full can stop it at once. A host tick filled in for a missing guest input neither pours nor ramps, and inputs sent during a tail are never merged or dropped, so the guest's pour lands where it predicted. Protocol 30. Patience raised to 120/135/150/165 s, +45 s per extra can (the slow pair missed a shaker target by a day without it). Bots let go early by the expected tail. The guest replays its unacknowledged inputs on the host's own mixer lock, so its predicted ounces never jump on a jittery link (tested every tick). With the patience bump the slow pair buys its 2nd shaker on days 8–10 (9 or earlier on all but one seed) and the human pair matches the pre-5.11 results.
- 6.1: The register has its keypad and drawer on the worked side; the monitor stands at the customers' edge with its glass leaning towards the cashier, and customers see its back with an amber price display (`registerArt.ts`).
- 6.1: A storage shelf is drawn as two images; its top board and front posts (`stationFront/...`, `shelfArt.ts`) draw at the shelf's rank + 0.6, over its cans (+0.5) and slot marks (+0.4). Ordering between separate objects was already correct.
- 6.1: `focusActs` (`interaction.ts`) is the one "can act here" rule, shared by `applyAction`, the guest's command sending and the renderer (`markedFocus`). An `unavailable` focus gets no world mark (no outline, arrow or customer warning ring); the HUD still shows its reason without a key.
- 6.1: The warehouse tip, its `warehouseTipSeen` setting and the HUD's `warehouseUnlocked` are removed; a stored `warehouseTipSeen` is ignored (settings version stays 5). The tutorial's shop card now says bought stock lands on the warehouse shelves and Arrange can move machines onto the warehouse floor.
- 6.2: The controls help, Back to menu / Leave game and the dev Restock / Spawn customer buttons live in the game menu; the top-left box keeps day, cash, revenue, the partner line and the Menu button (online, Leave game stays there only while the menu can't be reached).
- 6.2: In a game screen (`html:has(main.local-test)`), a window smaller than 37.5 × 26 rem at the chosen UI scale gets a smaller rem (`fittedRem`, `hudFitRoom`) so the HUD never overlaps; menus, lobby and settings keep the normal size.
- 6.2: Stock warnings: short lines, out before low, at most 2 shown or 1 plus "+N more: <products>"; a front "buy more" line replaces the matching warehouse line and keeps its Ping.
- 6.2: The day panel is 44rem wide; title, tabs, cart and Ready stay put and only the tab's list scrolls. The game menu and in-game Settings draw over it.
- 6.2: On a short game screen (under 40rem) the mixer's canisters lie on their side and the cup is shorter; under 30rem the pour hint hides. The color book and order list keep at least 24rem of height.
- 6.2: The top-left box may grow 2.5rem past its modelled 13rem for a long online notice (`noticeGrowth`); the narrowed bottom-left box is modelled at 11rem (`narrowHeight`). Checked in Chrome at 7 window sizes × 75–150% zoom and UI scale 80/150%.
- 6.3: One shared `ReadyControl` (lobby, pause, day panel, End day): "Ready" before, filled teal "Ready ✓" after (press again to take it back), each player's name with a check or empty circle (dashed ✕ when disconnected), "Waiting for <partner>…" when only you are ready. Each place asks its own question ("Ready to start?", "Ready to carry on?", "Ready to open the store?", "Ready for day N?", "End the day?").
- 6.3: Solo has no vote: the button names the action ("End day", "Open the store", "Next day") and goes on in one press, only for the step it was made on (`confirmDay(readyFor)`); the second click of a double-click is ignored; a refusal shows until the shop changes.
- 6.3: Online, the host still confirms between days with its button beside Ready ("Both ready: press <confirm>." / guest: "Waiting for <host> to …").
- 6.3: The pause screen hides Ready while a game menu is open, and shows marks without a button while a partner is away. The End day box stays within its 12.5rem: the warning is "N waiting will be lost.", and at the narrowest corner the button and text shrink.
- 6.4: The order is revealed 0.35 s after Interact (`customers.orderSeconds`, was 1 s): 0.4 s failed an economy target on seed 2's day 21 (noise; 0.35 and 0.45 pass). Economy results otherwise unchanged within noise.
- 6.4: Starting an order plays a new `orderStarted` sound (key click and soft chime; the presser full, the partner quieter), and the customer shows a small fixed "…" bubble over their head (`thinkingBubbles`, from state alone) until the reveal; the HUD says "Taking the order…" / "Your partner is taking this order." No protocol change.
- 6.4: The online guest predicts its own register press (sound, prompt, bubble) until the host acks the input; a refused prediction is dropped and its sound key forgotten so the real start still sounds. The prediction uses `orderTakenBy` (no log line).
- 6.5: Stock is drawn from state on each station (`supplyStock.ts`, `supplyArt.ts`, `supplyStockViews.ts`), redrawn only when what a station shows changes, at depth rank + 0.45 (`IN_STATION_DEPTH.stock`, between slot marks and cans). Can supply: one can per can on a 3×2 grid, front spots first, faint rings for empty spots. Sheen supply: one row per unlocked sheen, one tub per unit, coloured bands (Matte grey, Semi-Gloss orange, Eggshell teal, Satin magenta, High-Gloss gold).
- 6.5: Mixers show a clear tube per unlocked ingredient filled to its level with the ingredient's symbol; low tubes get an orange outline, empty a thicker red one. The old row of level bars is gone; the "Low:/Empty:" word stays under the mixer's tag.
- 6.5: Warehouse shelves draw one case per case's worth of stock, rounded up (case = what refills the front, via `frontLimit`), minus cases players are carrying, capped at the shelf's room, lower level first. Can shelf 4 spots; sheen shelf one equal column per unlocked sheen (4 spots each for 1–2 sheens, 2 each for 3–5); cartridge rack up to 4 per unlocked ingredient. Locked products aren't drawn.
- 6.6: The 5.9 sentence bubble is replaced by an order bubble over the head (`orderBubbles.ts`, `orderBubbleViews.ts`) from the reveal until the customer is served or leaves, taking over from 6.4's thinking bubble in the same spot. No greeting line; the phrase tables and the Orders list's "The customer said" line are removed.
- 6.6: The bubble carries the mood face and "#N", then one swatch per kind of can (colour, code, a sheen pill in the 6.5 sheen colours, "×N" for repeats); delivered cans drop out, set-aside cans are faded. It replaces the customer's badge while shown. Its outline is the patience ring (clockwise from twelve, coloured by mood). Fixed screen sizes: code 12 px, sheen/count 10 px.
- 6.6: The match highlight uses the sim's `planDelivery` for this screen's player only (finished paint Interact would hand over): pale yellow bubble with a glow (pulsing unless reduced motion), the swatches it would fill framed, drawn on top.
- 6.6: Bubbles are laid out together: over the head (under if no room), nearest customer first, moving up to 3.2 heights or 0.9 widths to avoid other bubbles and this player and label, keeping last frame's spot while it's free; 35% see-through only if it can't get off the player. Focus, ticket, shelf and tutorial arrows and ping pins draw in a mark layer above the bubbles, pointing at the bubble's top.

## Development spec: development instructions

Build a functional cooperative game incrementally. Complete and test each phase before proceeding. Keep recipes, prices, timers, inventory and progression in centralized configuration. Use original artwork and modular TypeScript code. Test with two separate browser clients. Preserve existing functionality and maintain a development checklist.

## Architecture spec: architecture and multiplayer

The game is entirely client-side and uses this repo's stack, React 19, TypeScript and Vite, plus PixiJS for the game world. It is deployed as a static site (GitHub Pages). There is no game server, database or Docker. Two players connect peer-to-peer over WebRTC using PeerJS. The **host's browser is authoritative**: it runs the simulation, validates every action and owns the save. The guest's browser sends inputs and renders the state it receives from the host.

Code layout:

- `src/sim/`: pure game rules and centralized config. No DOM, PixiJS, React or networking. Fixed-step tick, deterministic given its inputs, unit-tested with Vitest.
- `src/net/`: PeerJS connection, message protocol, snapshot/input sync.
- `src/render/`: PixiJS isometric renderer, animation, effects and camera.
- `src/save/`: save format, localStorage persistence and save-code import/export.
- `src/session/`: wires the layers together: the host loop (run sim, send snapshots, autosave), the guest loop (send inputs, predict, reconcile), local test play, and the store React reads.
- `src/ui/`: React menus, lobby, HUD, recipe book, purchasing, results, settings.

### Layer rules

Each folder may only import from the layers listed for it. Lint and the type checker enforce this (subtask 1.1), so a violation fails the checks.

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

## Store spec: art direction and store

Create original visuals inspired by the playful cartoon aesthetic of Uncooked: rounded exaggerated equipment, expressive short characters, oversized heads, soft shadows, warm lighting, vibrant paint colors and miniature-diorama presentation. Avoid photorealism and generic geometric placeholders in the finished game.

Starting store: entrance, register, customer queue, front counter and pickup area, decorative brush and paint sample aisles, employee opening, can supply (empty cans) and sheen supply, one mixer, one manual lid station, one shaker, two-slot completed-paint shelf, disposal bin and the warehouse door (5.10: the warehouse is open from day 1). Leave limited open floor behind the front desk (room for a few pieces of equipment) so players can buy equipment and rearrange it. Both players spawn behind the front desk. Customers cannot enter employee areas. Retail shelves are decorative.

Warehouse: the shelves bought stock is kept on (a can case shelf, a sheen case shelf and an ingredient cartridge rack, 5.10), open floor for mixers, shakers, auto-lid machines, worktables and storage, and the way to the later expansions. Part of the store from day 1 (5.10); the later expansions are bought. Keep the original front counter useful throughout progression.

Camera: initially fit the entire store on screen; later follow each player independently at the same viewing angle with optional zoom-out. Animate walking, carrying, mixing, lid placement, hammering, shaking, customer browsing, impatience and transactions. Paint cans visibly reflect production state.

**Acceptance:** Navigable, readable store with collisions and recognizable equipment.

## Controls spec: movement and interaction

| Action             | Key           |
| ------------------ | ------------- |
| Movement           | WASD / arrows |
| Interact / confirm | E (or Space)  |
| Hammer             | Hold E        |
| Recipe book        | Tab           |
| Active orders      | Q             |
| Ping               | F             |
| Cancel             | Esc           |

Distinct employee aprons (teal and orange), player names and configurable controls. Highlight nearby interactable objects and display contextual prompts. Since 2.11 one key does everything: Interact picks up, puts down, puts cans into machines (the mixer panel opens at once; the shaker starts at once), and holding it hammers. Each player carries one can; worktables and machines hold cans independently. Physical transportation and handoffs are required. Either player can perform every job. No permanently assigned roles.

## Mixing spec: paint recipes and production

Adopted from `ideas.md` (ideas 1–3 and 6) before Task 2: paint is mixed **by volume** from a few ingredients using consistent rules, not from arbitrary pigment recipes. Recipes are the same in every game, so players can learn them.

Every customer places an order of one or more cans; each can specifies a color and a sheen. Order size grows with progression (default: 1 can on days 1–4, up to 2 from day 5, up to 3 from day 10, up to 4 from day 26; configurable). Sheen is independent of color.

**Cans and ingredients.** Recipes are 4 oz (fictional units); a can holds up to 5 oz, so there's room to pour a little over. Paint is poured by holding a canister at the mixer (5.4), so amounts are fractional: the sim keeps them in hundredths of an ounce (whole numbers), and the game shows them to a tenth ("3.1 oz"). A can can't be overfilled, and any can with paint in it can be lidded. Ingredients: White, Yellow and Blue from the start; Red unlocks early; Black at the intermediate stage. Later ideas (premixed colors as ingredients, larger cans, alternative recipes) stay in `ideas.md` until adopted. Sheens: Matte and Semi-Gloss initially; Eggshell, Satin and High-Gloss unlock later. Each can uses one empty can (lid included) and one sheen unit; ingredients are used by the ounce.

**Mixing rules.** A color's recipe is so many ounces of each ingredient, totalling 4 oz. Primaries mix into secondaries, White lightens, Black darkens. Validation is numeric (ounces per ingredient plus sheen), never visual. Pouring is a skill (5.4): paint sells as the nearest of the catalog colors it's within ±0.75 oz of on every ingredient (nearest by the smallest total error over all five ingredients; a color nearer overall but further off than that in some ingredient doesn't count; a tie counts for whichever color the order wants, and shows as the first in the book). Within ±0.25 oz of every ingredient it's a **perfect mix**, which earns a bonus tip (the Pricing spec). Further off than ±0.75 oz in any ingredient, and no customer will pay for it: a "custom mix" (also any paint lidded before it became a color). Tolerances are in config. Displayed swatches are computed from the ounces for looks only.

**Colors.** Each catalog color has a code (family + number) and a one- or two-word consumer name. Complexity is the number of different ingredients. Starting catalog (4 oz cans; tune in Task 2):

| Code   | Name           | Recipe (oz)                     | Complexity | Unlocks with |
| ------ | -------------- | ------------------------------- | ---------: | ------------ |
| WHT-01 | White          | White 4                         |          1 | start        |
| BLU-02 | Sky Blue       | White 3, Blue 1                 |          2 | start        |
| YLW-02 | Butter Up      | White 3, Yellow 1               |          2 | start        |
| YLW-01 | Sunny Side     | Yellow 4                        |          1 | early        |
| BLU-01 | True Blue      | Blue 4                          |          1 | early        |
| BLU-03 | Baby Blue      | White 2, Blue 2                 |          2 | early        |
| GRN-01 | Green Light    | Yellow 2, Blue 2                |          2 | early        |
| GRN-02 | Guac Talk      | White 1, Yellow 2, Blue 1       |          3 | early        |
| GRN-03 | Mint Condition | White 2, Yellow 1, Blue 1       |          3 | early        |
| RED-01 | Red Alert      | Red 4                           |          1 | Red          |
| PNK-01 | Cotton Candy   | White 3, Red 1                  |          2 | Red          |
| ORG-01 | Citrus Twist   | Red 2, Yellow 2                 |          2 | Red          |
| PUR-01 | Grape Escape   | Red 2, Blue 2                   |          2 | Red          |
| ORG-02 | Peach Fuzz     | White 2, Red 1, Yellow 1        |          3 | Red          |
| PUR-02 | Lilac Attack   | White 2, Red 1, Blue 1          |          3 | Red          |
| CRL-01 | Coral Chaos    | White 1, Red 2, Yellow 1        |          3 | Red          |
| GRY-01 | Rain Check     | White 3, Black 1                |          2 | Black        |
| GRY-02 | Storm Front    | White 2, Black 2                |          2 | Black        |
| BLK-01 | Inkognito      | Black 4                         |          1 | Black        |
| BLU-04 | Blue Monday    | Blue 3, Black 1                 |          2 | Black        |
| GRN-04 | Moss Boss      | Yellow 2, Blue 1, Black 1       |          3 | Black        |
| PUR-04 | Plum Luck      | Red 2, Blue 1, Black 1          |          3 | Black        |
| PUR-05 | Drama Queen    | White 1, Red 1, Blue 1, Black 1 |          4 | Black, late  |

These are fictional colors. Both players independently access a searchable color book (recipe book) with swatches, codes, names, ounces per ingredient, prices and pinned colors. Opening it does not pause the game. Recipes are never entered automatically (mixer memory from `ideas.md` would be a later, earned exception).

**Colorblind accessibility (core requirement).** Every ingredient has a written name and a distinct symbol or pattern on its canister and in the mixer panel; orders show code and name alongside the swatch; machine states use icons and text as well as color. No task requires telling two colors apart by sight.

### Production workflow

0. Restocking (5.10): bought stock is kept in the warehouse, and production only draws on what's up front. The can supply holds at most 6 empty cans and the sheen supply at most 4 of each sheen; each mixer has its own canister per ingredient holding 8 oz. Interact at the warehouse's can case shelf takes a case of empty cans; at the sheen case shelf or the cartridge rack it opens a picker (numbered keys) for which sheen or ingredient. A player carries one thing at a time (a can, a case or a cartridge; host-authoritative, and nothing leaves the warehouse until it's used). Unloading a case at its supply fills that supply to full, taking only what's missing from the warehouse. Installing a cartridge at a mixer fills that ingredient's canister to 8 oz (from the warehouse's ounces, up to what it has), and whatever was left in the canister is lost as waste: topping off an almost full canister uses a whole cartridge. A carried supply that can't be used can be put back on its shelf. Prompts, the bottom-right warnings ("Cans low up front — fetch a case from the warehouse") and the world (levels on the supplies, gauges on each mixer, the case or cartridge in a player's hands) show what needs fetching. Numbers are in `CONFIG.front`. A new game (and a save migrated from format 12) starts with the front full.
1. Take an empty can from the can supply, then choose its sheen at the sheen supply (one sheen unit used).
2. Put the can in the mixer: its panel opens, a dispenser, and the player is held in place while it's open. Across the top, one canister per unlocked ingredient with its key, symbol, name and level in that mixer's canister ("x/8 oz", with "Low" at 2 oz or less and "Empty" at none; an empty canister can't pour, and the panel says to fetch a cartridge); in the middle the can, drawn like a measuring cup with a line every ounce; beside it the recipe to aim at (an order item for this can's sheen, or a pinned color), each ingredient's ounces against it ("3.1 oz of 3"), and a READY light (PERFECT within the bonus tolerance) once the can would sell as that color. Holding a canister's key (or the mouse button on it) pours 2 oz a second (the advanced mixer 3), from that mixer's canister as it pours, stopping at once when it runs dry or the can is full. The flow eases (5.11): it starts at 30% of the rate and speeds up to full over 0.6 s, and after letting go it keeps pouring for 0.35 s while it slows to a stop (about 0.3 oz from full rate), so you let go a little early; a tap pours about 0.06 oz. Holding another canister meanwhile waits for that tail to run out; taking the can, Esc, Empty or the store closing cut the flow at once. The panel's stream thickens and thins with the flow. The hold is a per-tick input the host applies, like holding Interact; the guest predicts its own pour for the panel. Take the can (Enter) hands it over as it is; Empty (Backspace) pours it out (the paint is wasted); Esc leaves it in the mixer. The icon above the machine names the color the paint sells as (★ when perfect), "Custom mix", or its ounces so far. Interact on a can in the mixer with room for more reopens the panel (to top it up, empty it or take it); a can filled to the brim is picked up. Poured paint can't be taken back out except by emptying the whole can.
3. Apply a loose lid at the lid station (the can must have paint in it and a sheen).
4. Hold Interact for 2.5 seconds to hammer. Releasing pauses and preserves progress; either player can resume. Show progress and impact animation.
5. Load the sealed can into the shaker. Reject unsealed cans. Run exactly 15 seconds, unattended, with a circular clock filling clockwise. Vibrate and play a completion chime; the machine stays occupied until unloaded.
6. Retrieve the finished can. Either deliver it straight to the customer, or place it in the front-counter pickup area, where it marks that item ready and joins the bundle for that customer's order.
7. Deliver to the customer by interacting while carrying a single can or a bundle from the pickup area. Validate the color the paint sells as (the Mixing rules' tolerance), sheen and production state for each can against the order's undelivered items; paint too far off its recipe is refused with how it's off ("Too far off Sky Blue to sell: White 3.8 oz (needs 3)"), and the customer keeps waiting. Each delivered can is paid immediately without returning to the register. The order is complete, and the customer leaves, once every item has been delivered.

The two-slot shelf is separate from the pickup area: it only stores completed paint for later orders (the Leftover paint spec).

Each unique can tracks location, carrier, sheen, ounces per ingredient, lid and hammer progress, shaker progress, cost and optional order assignment. States: empty, mixing (partly or fully poured), loose lid, partially hammered, sealed, shaking, finished, ready, stored, sold/discarded ("ready" means waiting in the pickup area as part of an order's bundle). Validate every transition in the host simulation.

## Customers spec: customer AI and orders

Customers enter offscreen, queue at register, and reveal orders only when a player interacts with the first customer (approximately one second). After ordering, customers browse aisles, examine samples or wait to the side. Use simple pathfinding and avoid blocking employees.

Shared tickets show order number, customer ID, each item (color swatch/name, sheen, price, status: to do, in progress, ready in pickup, delivered), patience, and overall status. Optional nonexclusive assignment to a player. Selecting ticket highlights customer; show order number above customer.

Queue patience: 50 seconds. Production patience by the hardest color's complexity 1–4: 120, 135, 150, 165 seconds, plus 45 s for each can after the first, ±5 s (the numbers live in `CONFIG.customers`; retuned in 2.7, 3.7, 5.10 and 5.11). Facial-expression and circular meter progress from happy (75–100%) to neutral (50–75%), impatient (25–50%), angry (1–25%) and abandonment at zero. Animate watch checking, crossed arms and angry departures.

Successful delivery: cash-register sound, floating dollar amount, shared revenue increment exactly once per can. When the last item is delivered: smiling customer, ticket removed, customer exits. Wrong paint is rejected with clear feedback.

Abandonment: close ticket, record lost customer, leave paint physically present. Finish and store, reuse for an identical order or discard without refund.

## Days spec: days and progression

Terminology (adopted from `ideas.md`, ideas 10/17): a round is called a **day** in code and UI from Task 2 on. Older text in this plan may still say "round"; it means a day. The day structure was decided for Task 3 (answered in `questions.md`): a 4-minute opening plus a fixed ~1-minute after hours ending in "lights out".

Each day has five phases. **Before opening:** show the day number, unlocks, demand forecast and stock; both players mark ready, the host confirms, then a three-second countdown. **Open** (4 minutes, with a timer at the top centre): customers arrive only now, on the day's schedule. **After hours** (1 minute): the doors close, so no new customers arrive, but customers already inside keep waiting (their patience still runs) and players keep working: they finish orders and can prepare paint for tomorrow with the supplies on hand and store it on the shelf. **Lights out:** production stops (nobody can interact; machines hold their progress; players can still walk), and every customer still inside leaves and counts as lost, including those collecting at the desk or with a bundle set aside (its cans go back to plain finished paint where they are). **Results:** the day's totals; both ready, host confirms, and the next day's before opening follows. No production outside the open and after-hours periods. Unfinished cans can be retained or discarded; unfinished machine timers resume next day. Completed cans must occupy persistent shelf slots or be discarded during the end-of-day review.

Results: served/lost customers, sales, material cost, waste, stored value, average fulfillment time, satisfaction, operating profit, available cash and lifetime sales. Optional bronze/silver/gold performance ratings.

| Days  | Demand | Unlocks                                                                                  |
| ----- | ------ | ---------------------------------------------------------------------------------------- |
| 1–2   | 8–10   | White, Yellow, Blue; Matte, Semi-Gloss; White, Sky Blue, Butter Up; the warehouse (5.10) |
| 3–4   | 9–10   | Remaining early colors (pure and green mixes), Eggshell                                  |
| 5–6   | 9–11   | Worktable and supply rack, Red and its colors, 2-can orders                              |
| 7–9   | 10–12  | Satin                                                                                    |
| 10–12 | 11–13  | Black and its colors, 3-can orders                                                       |
| 13–15 | 11–13  | High-Gloss, automation                                                                   |
| 16–20 | 11–13  | Complexity-4 colors, expansion                                                           |
| 21–25 | 12–14  | Advanced demand: harder colors favoured (5.6)                                            |
| 26+   | 12–14  | 4-can orders (5.6)                                                                       |

5.10 cut demand (it was 10–12, 11–13, 11–13, 13–14, 14–18, 16–20, 18–22, 20–22, 20–22) for the trips to the warehouse; see the Design notes.

Demand is counted in cans, not customers: each day's customers order a total picked from its range (seeded per day), arriving spread over the opening. Demand ranges are tuning targets. Size them against shaker capacity: one standard shaker makes at most 16 cans in the 4-minute opening (4 more in the minute after hours). Make sure the economy lets players afford a second shaker by about rounds 7–9 and a third by about round 13–14. Since 5.10 (the user's choice for now) demand is nearly flat from day 10 (11–13 cans, 12–14 from day 21), within what a pair makes with the trips to the warehouse, so extra machines are a convenience rather than a need; the difficulty comes from the warehouse trips (cases and cartridges) and, from day 21, harder colors and bigger orders, not from volume. Check this with a simple economy simulation once Task 3 exists. Randomize arrivals, avoid overwhelming players before equipment is available. Unlock based on rounds, lifetime sales and purchases. Unlocked products may be ordered even if out of stock. Increase difficulty through complexity, bursts and logistics (since 5.10 above all the warehouse trips) rather than volume or patience alone.

## Pricing spec: pricing and economy

Starting cash $150, starting equipment and materials included. Shared finances.

All money is whole dollars: cash, prices, costs, tips and discounts. Wherever a formula produces a fraction, round once to the nearest dollar, half up.

Selling price = $20 + sheen premium + $2 per ounce of non-White ingredient + complexity premium (complexity 1–4: $0, $4, $10, $18).

Material cost = $3 per can (lid included) + sheen cost + ingredients ($1/oz White; $2/oz Yellow, Blue and Red; $3/oz Black), by the fraction of an ounce actually poured, rounded once per can. A can sells at the price of the color it sells as (the Mixing rules), however close.

| Sheen      | Price premium | Material cost |
| ---------- | ------------: | ------------: |
| Matte      |            $0 |            $2 |
| Semi-Gloss |            $5 |            $3 |
| Eggshell   |            $4 |            $3 |
| Satin      |            $7 |            $4 |
| High-Gloss |           $12 |            $6 |

| Order (4 oz)            | Sale | Material cost | Gross profit |
| ----------------------- | ---: | ------------: | -----------: |
| White Matte             |  $20 |            $9 |          $11 |
| Sky Blue Matte          |  $26 |           $10 |          $16 |
| Cotton Candy Semi-Gloss |  $31 |           $11 |          $20 |
| Guac Talk Satin         |  $43 |           $14 |          $29 |
| Plum Luck Satin         |  $45 |           $16 |          $29 |
| Drama Queen High-Gloss  |  $56 |           $17 |          $39 |

These prices are lower than the old pigment model's, so equipment and expansion prices (the Leftover paint and Warehouse specs) were retuned with the Task 3 economy simulation (3.7): a pair earns far more per day than the first draft assumed, so they're about 3× the draft's; 4.4's busier days raised machine prices another ×1.875 (shaker $1,500), with expansions and shelf upgrades unchanged.

Optional tips, paid when an order completes: 10% of the order total above 75% remaining patience, 5% at 50–75%, none below 50%. A perfect mix (5.4: every ingredient within ±0.25 oz of the recipe) earns a bonus tip of 10% of that can's price (at least $1), paid with the sale whatever the patience, shown as its own floating amount and counted in tips. Walking out to the customer (handing paint over from the customer floor rather than across the desk) earns an extra tip of 5% of the order total, paid once per order when it completes, if the delivery that completes it was made by walking out; shown as its own floating amount. Inventory purchases reduce cash once; consumption does not charge cash again. Recognize cost of goods sold and waste separately. Stored paint retains material value. Equipment purchases separate from operating profit. Emergency supplier credit prevents campaign softlocks. Starting default (tune in playtesting; retuned in 3.7): offered between rounds when the players cannot make any unlocked color from stock and cannot afford the basics to do so; up to $75 of empty cans, the starting sheens and the starting ingredients (enough for every starting color in either starting sheen); repaid automatically from half of each of the next sales with a 20% surcharge; one credit outstanding at a time.

Starting defaults for metrics (tune in playtesting):

- **Satisfaction:** the average, over every customer of the day, of how satisfied they were when their order completed: fully satisfied if still happy (at least three quarters of their patience left), otherwise in proportion to the patience left over three quarters; lost customers count as 0. Shown as a percentage.
- **Ratings:** bronze for at least 60% of customers served; silver for at least 80% served and at least 65% satisfaction; gold for 100% served and at least 85% satisfaction.

## Inventory spec: inventory and purchasing

Starting supplies: 16 empty cans, 12 Matte units, 12 Semi-Gloss units, 48 oz White, 24 oz Yellow and 24 oz Blue (enough for the busiest day 1; 5.10 raised Yellow and Blue from 16 oz since filling the mixer's 8 oz canisters takes some of each). A new game puts what the front holds up front (6 cans, 4 of each sheen, 8 oz in each canister) and keeps the rest in the warehouse. Bought stock lands in the warehouse (5.10); the HUD's stock and its low warnings are the warehouse's, with separate warnings for the front. Lids unlimited and included in the can cost. Other ingredients and sheens unlock with progression.

Starting capacities (the warehouse's; the front's limits are the Mixing spec's restocking rules): 20 empty cans, 30 total sheen units, 64 oz per ingredient, two finished cans. Track raw materials, finished and unfinished cans. HUD displays quantities and low-stock/out-of-stock indicators.

Between days, shared purchasing interface with results, cans, sheen, ingredient, equipment, storage, expansion and demand tabs. Either player edits shared cart; both approve and host confirms. Show current and projected quantities, prices, totals and remaining cash. Validate capacity and funds server-side. Deliver before next round.

Package sizes: one per product: 1 empty can, 1 sheen unit, 8 oz of an ingredient (stock is kept to a hundredth of an ounce, since pouring uses fractions; shown to a tenth), with a single "−" and "+" per row. Bulk discounts apply by themselves once a line reaches a threshold: 5% from 5 units (16 oz of an ingredient) and 10% from 10 units (32 oz), shown on the row and in the line total. Forecast approximate demand and likely sheens and ingredients, but not exact orders.

## Leftover paint spec: finished paint and waste

Persistent shelf initially holds two completed cans, visibly labeled with color/name/sheen. Matching new order highlights stored can; retrieve and deliver without reprocessing. Same color (as the Mixing rules match it) and sheen required. Storage persists indefinitely across rounds.

| Storage capacity | Upgrade cost |
| ---------------- | -----------: |
| 2                |     Included |
| 4                |         $300 |
| 8                |         $750 |
| 16               |       $1,500 |
| 24               |       $2,400 |

Physically expand storage. Disposal requires short confirmation, removes can, frees slot, records wasted material and gives no refund. Worktables hold temporary cans but cannot bypass persistent completed-paint capacity at round end.

## Warehouse spec: warehouse and equipment

The initial warehouse is part of the store from day 1 (5.10; it used to unlock after four completed rounds and 18 cans sold, for $800): bought stock is kept there and fetched to the front by the case or the cartridge (the Mixing spec's restocking rules). The worktable and supply rack keep its old gate (day 5, 18 cans sold). Unlock further ingredients and production equipment as progression permits.

| Equipment          |   Cost | Function                               |
| ------------------ | -----: | -------------------------------------- |
| Worktable          |   $400 | Two temporary cans                     |
| Supply rack        |   $550 | Raw capacity                           |
| Manual lid station |   $750 | Parallel hammering                     |
| Shaker             | $1,500 | 15 seconds per can                     |
| Mixer              | $2,050 | Parallel mixing                        |
| Auto-lid hammer    | $3,000 | Apply/seal lid unattended in 3 seconds |
| Express shaker     | $4,150 | 10 seconds per can                     |
| Advanced mixer     | $5,050 | Twice as fast dispensing               |
| Dual shaker        | $6,550 | Two independent 15-second cycles       |

Standard equipment remains useful. Advanced mixers still require manual formula entry. Auto-lid machine holds one can; either player retrieves it.

| Expansion           |                      Cost |
| ------------------- | ------------------------: |
| Initial warehouse   | Included (5.10; was $800) |
| Warehouse extension |                    $2,000 |
| Bulk supply room    |                    $3,800 |
| Production annex    |                    $6,400 |

Each expansion adds navigable floor space. Between rounds allow grid-based equipment placement (in the open area behind the front desk from the start, and in each expansion once bought), rotation and free rearrangement. Validate collision, doors, pathways and machine accessibility. No placement during rounds. All bought stock lives in the warehouse and the front only holds a few of each (5.10), so somebody keeps carrying cases and cartridges forward; original front counter handles simpler production. Roles emerge naturally and remain interchangeable.

## UI spec: UI and cooperation

HUD: top left round/cash/revenue, top center timer and order tickets, top right served/lost/satisfaction, bottom left player/carried item/prompt, bottom right stock warnings and recipe/communication shortcuts. Keep play area unobstructed.

Tickets show swatch, name, sheen, ID, price, patience, optional assignment and production status. Machine indicators show available, occupied, processing, complete, missing ingredients or invalid state. Use icons, labels, sound and animations; never rely exclusively on color.

Ping customers, machines, orders, storage, shortages and locations. Quick messages: I'll take this order; Paint is ready; Need help; Out of stock; Shaker available; Check warehouse; Take this customer; Paint in storage. Built-in voice chat not required.

Accessibility: volume controls, remappable keys, UI scaling, high contrast, reduced motion and screen shake, descriptive color labels.

## Audio spec: audio and polish

Original or appropriately licensed playful, upbeat, slightly jazzy instrumental soundtrack. Increase intensity near round end if desired. Distinct sounds for door bell, order, pickup/place, pouring, lid, hammer, shaker start/finish, sale, impatience, abandonment, stock warning, upgrades and round completion.

Add paint drips, can bounce, hammer particles, shaker vibration, floating revenue, completion checkmarks and subtle celebration. Decorate with paint-stained aprons/worktables, swatch posters, fictional brands, cartons, signage and animated doors. Preserve readability.

## Tutorial spec: tutorial

Optional scripted cooperative tutorial using only White paint in different sheens (adopted from `ideas.md`, idea 3), so it teaches the production workflow before any color mixing: movement, order taking, the color book, cans and sheen selection, pouring, lid, interruptible hammering, shaker, customer delivery, storage and purchasing. Color mixing is introduced afterwards. Introduce warehouse mechanics later as unlocked.

## Testing spec: testing and deployment

- Multiplayer: rooms, movement, concurrent pickups and machine interactions, inventory, shared purchases, guest and host reconnects, round transitions, version mismatch.
- Saves: localStorage autosave, save-code round trip, rejection of corrupted or truncated codes, migration from older format versions, guest copy of the save.
- Simulation rules in `src/sim/` are covered by Vitest unit tests without a browser or network; the PeerJS layer is tested against an in-memory fake transport. React UI is tested with Testing Library in jsdom. The PixiJS renderer needs WebGL, so it is not unit-tested; it is checked by playtesting and, if useful later, browser-based screenshot tests.
- Production: reject wrong sheen or ounces, custom mixes, reject loose lids, preserve hammer progress, exact 15-second shaker, prevent duplicate collection, persist stored cans, preserve abandoned paint.
- Economy: credit sales once, charge purchases once, enforce cash/capacity, recognize waste and stored value correctly, test emergency credit.
- Playtest early game (relaxed), middle game (division of labor), late game (busy logistics). Tune for coordination rather than arbitrary difficulty.
- Target 60 FPS on modern browsers, responsive input, 30 customers in the store at once and Chrome/Edge/Firefox/Safari compatibility.
- Deliver source, README and development instructions. Deploy as a static site to GitHub Pages with `pnpm run deploy`. Document the env vars for the PeerJS broker and ICE/TURN servers. Testing online play locally: two browser tabs or two machines against `pnpm dev`.

## Playable milestones

| Task   | Spec sections                              | Objective                                   |
| ------ | ------------------------------------------ | ------------------------------------------- |
| Task 1 | Development, Architecture, Store, Controls | Multiplayer shared store                    |
| Task 2 | Mixing, Customers                          | Full paint production and customers         |
| Task 3 | Days, Pricing, Inventory, Leftover paint   | Days, finances, inventory and storage       |
| Task 4 | Warehouse, UI                              | Warehouse, equipment and cooperation        |
| Task 5 | Audio, Tutorial, Testing                   | Polish, tutorial, balancing and deployment  |
| Task 6 | Store, UI, Warehouse, Customers            | Playtest feedback: readability and upgrades |

## Design notes

The 15-second shaker establishes a theoretical ceiling of 16 cans per standard machine during the 4-minute opening (32 for two, 48 for three), plus 4 more per machine in the minute after hours. Actual throughput is lower due to loading, travel, preparation and delivery (2.10 measured about 3.2 cans a minute for two good players, about 13 in an opening). 3.7 measured what a pair of bots makes in a whole day (open and after hours) with more customers than they can serve: one shaker 12–15 cans at human speed (13–16 fast), two about 22 (27), three about 24 (33); past two shakers a human-speed pair is limited by their own hands, not the shakers. 4.7 measured the other machines with the bots using every machine they own: flat out a human-speed pair makes about 23 cans with two shakers and about the same with a third, an auto-lid hammer, a second mixer or lid station, an express shaker or an advanced mixer (each within ±0.5); a slow pair (1.5 s reactions) about 16–17, the same with an auto-lid hammer. Each can costs a human-speed pair about 22 s of work (mixing about 9 s, lidding 4.5 s, delivering 4.5 s, loading 3 s, taking the order 1.5 s), so a machine only adds output if it saves work, and the auto-lid hammer's 2.5 s of hammering is mostly spent again walking to it and back. Express shaker theoretical ceiling is 24, dual shaker 32. Use these bottlenecks to make investment and layout meaningful. 5.6 ran days 1–30: since volume can't rise past what a pair's hands make, the late game gets harder through what is ordered instead, at the same 20–22 cans: from day 21 customers pick colors by complexity weights 1/2/3/3 (`customers.colorWeights`; three- and four-ingredient colors about half the cans, up from a third; pure colors 10%, from 22%), and from day 26 orders hold up to 4 cans (bigger bundles to coordinate). A human-speed pair loses about as many customers on days 21–25 as on days 16–20 (about 2% lost, gold on about two thirds of days) and days 26–30 are a little harder (about 3.4% lost, gold on about half); a slow pair (1.5 s reactions, 6% pouring slips) makes 14–16 cans against 18–22 from day 13 and loses about a third of its customers, but is never broke and earns a medal on about 70–80% of days. Flat out on day-26 orders a human-speed pair still makes about 23 cans with any extra machine (the advanced mixer included), and a slow pair gains about a can with a second mixer, lid station, auto-lid hammer or express shaker, about 2 with three extra machines.

5.10 (warehouse from day 1, physical restocking): with 6 cans and 4 of each sheen up front and 8 oz canisters on each mixer, the bots spend 20–40% of their time fetching cases and cartridges, and a human-speed pair makes about 13–15 cans a day whatever it owns; on the old table it lost about a quarter of its customers (a third in the middle game). Demand was cut to about what a pair makes with the trips (8–10 cans on days 1–2, 12–14 from day 21), queue patience raised 45 → 50 s, production patience +5 s and +40 s (from 30) per extra can, and starting Yellow and Blue 16 → 24 oz; prices were left alone. Human-speed bots (seeds 1 and 2) then lose 1–2% of customers over days 1–30 (3–6% on days 21–30), earn gold on 17–20 of 30 days and a medal on every day, buy the second shaker on day 7–8 and the third on day 13 (then an auto-lid hammer and a second mixer), and throw away about $20 of canister leftovers a day (cartridges installed at the low mark); slow bots lose 16–23% and earn a medal on 25–27 of 30 days.

Prioritize the complete production loop before warehouse expansion. The strategic tension is spending shared cash on immediate inventory versus longer-term production and storage capacity. Every expansion should create new opportunities for cooperation, specialization and efficiency.

All proposed prices, timing values, progression gates and technical choices are configurable starting points, not playtested final balance. The game is a static site with no backend of its own; the only external service is the PeerJS signaling broker, which is needed only to connect two players (gameplay data then flows directly between browsers).

Open questions and defaults awaiting the user's input are tracked in `questions.md`.

## Later ideas

Gameplay ideas proposed after this plan was written (rule-based color mixing by volume, color codes, colorblind accessibility, commercial customers, business days with after hours, reviews, spills, supplier lead times, alternative recipes, mixer memory, automation, rent, IT infrastructure) are collected in `ideas.md`. They are not part of the spec until adopted into a spec section. Some are already adopted (volume mixing, color codes, colorblind accessibility, "day" naming); others would replace mechanics in the Days, Inventory and Tutorial specs (listed under "Conflicts with the current plan" there), so review them before breaking down the task that builds those sections.
