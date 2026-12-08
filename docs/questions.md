# Questions

Open questions for the user, and defaults chosen while building. Answer inline (replace "Default" with "Answer") and the next subtask will follow it; answered questions override earlier defaults.

## Open

- **Final art (matters from 1.3).** Who supplies final character and equipment art? Default: original placeholder art drawn in code, loaded through one swappable texture module so sprite sheets can replace it later.
- **After-closing time limit (matters in Task 3, the Days spec).** After the doors close there is no time limit, so players could keep making paint for the next day as long as they have stock and shelf space. Default: no limit; shelf capacity and inventory are the only constraints. Alternative: cap after-closing time (e.g. 60 seconds after the last customer leaves).
- **Order size (matters in Task 2).** Default: 1 can per order on days 1–4, up to 2 from day 5, up to 3 from day 10.
- **Mixer after confirming (matters in Task 2).** The player is locked in the mixer panel while entering the formula. Default: once they confirm, they're free to walk away while it dispenses, and the can can't be removed until dispensing finishes.
- **Pickup area size (matters in Task 2).** Default: holds bundles for up to 3 orders at once (configurable).
- **Store layout (from 1.2).** Default: 14×13 tiles with production equipment along the back wall, the front desk across the middle, and a 3×2 open area for future equipment. Easy to change in `src/sim/config.ts`; best judged once you can see it (1.3).
- **Pushing (from 1.2).** Default: players block each other and can't push. Alternative: walking into a partner nudges them.
- **Front counter size (from 1.2).** Default: 4 slots for temporarily putting cans down.
- **Movement direction (from 1.3).** Default: screen-relative, so W walks up the screen (diagonal in the store's grid). Alternative: W moves along the store's grid.
- **Viewing angle (from 1.3).** Default: viewed from the south-east, entrance at the lower left. Alternative: from the south-west.
- **Store size on screen (from 1.3).** The camera fits the whole store, so on wide screens it's fairly small. Default: fit the whole store (the Store spec says to start that way). Alternative: zoom in and follow the player.
- **Throw-away confirm (from 1.4).** Default: press E at the bin, then E again within 1.5 s. Alternative: hold E about 1 s (but that's close to the hammer's hold-E).
- **Hint when nothing can be done (from 1.4).** Default: no prompt or highlight (e.g. empty-handed at an empty counter). Alternative: a passive hint like "Shaker (empty)".
- **Interaction reach (from 1.4).** Default: 1 tile, so on the 4-slot counter you stand roughly in front of the slot you want. A longer reach makes slot choice depend more on exact position.
- **Joining from an invite link (from 1.5).** Default: the link fills in the code and the guest presses Join. Alternative: connect immediately.
- **Swapping aprons (from 1.5).** Default: one player takes theirs off and the other picks it. Alternative: a one-click swap request the partner accepts.
- **Ready after a partner's change (from 1.5).** Default: only your own name/apron changes clear your ready mark. Alternative: any change clears both.
- **Emoji names (from 1.5).** Names need at least one letter or number, so emoji-only names are refused, and combined emoji are split. Default: keep it strict. Alternative: allow emoji-only names.
- **Relay (TURN) server for online play (matters now).** PeerJS's built-in relay no longer exists (its hostnames don't resolve), so players on networks that need a relay can't join. Default: none until credentials are provided. Recommended: Metered.ca free TURN credentials in `VITE_ICE_SERVERS` via an uncommitted `.env` (they end up public in the bundle); later, Cloudflare TURN with a small Worker issuing short-lived credentials.
- **Connection details in more places (from 2.4).** Default: the button is in the lobby and on the in-game "room ended" notice. Alternative: also on the seat-tab screen and in the pause panel while the link is lost.
- **Partner smoothing delay (from 1.6).** Default: the partner is drawn 100 ms behind the newest update. 150 ms absorbs more jitter but shows them later. Best judged in a real two-machine playtest.
- **Easing your own corrections (from 1.6).** Default: when the host corrects your position it snaps (one-tick glide); corrections were rare and small in testing. Alternative: ease them over several frames.
- **Solo partner (from 1.6b).** Default: the partner stands idle in `?solo`. Alternative: a second set of keys controls the partner on the same keyboard.
- **Noticing a closed tab (from 1.7).** Default: a closed guest tab is noticed after the 6 s silence timeout. Alternative: the guest sends "leaving" on page hide so the host pauses at once.
- **Resume countdown (from 1.7).** Default: 3 s countdown after both press Ready. Alternative: resume immediately.
- **Guest presses Leave game (from 1.7).** Default: their place is held and they can rejoin from the same browser while the host waits paused. Alternative: leaving gives up the place.
- **Who takes the partner's place in a continued room (from 1.8).** Default: whoever joins, offered the saved apron and name. Alternative: a way to claim a specific saved player.
- **Saving in solo (from 1.8).** Default: no Save in solo for Task 1. Alternative: solo campaigns.
- **Key conflicts (from 1.9).** Default: choosing a key another action uses swaps the two. Alternative: refuse until the other action's key is freed.
- **Remembered name in a continued room (from 1.9).** Default: as a guest, your remembered name replaces the partner name saved in that campaign.
- **Settings during a game (from 1.9).** Default: only from the main menu in Task 1. Alternative: add Settings to the host's Esc menu and a guest menu.
- **Tab during play (from 1.9).** Default: Tab is the recipe-book key during play, so keyboard-only players can't Tab to on-screen buttons until paused (remapping frees it).
- **Color catalog and prices (from the Task 2 plan).** The Mixing spec's 23 colors, their recipes and unlock groups, and the Pricing spec's per-ounce prices are a first draft for volume mixing. Default: build them as written and tune in 2.10.
- **Day structure (matters in Task 3).** The Days spec (180 s open, no after-closing limit) vs. `ideas.md` (4 min open, ~1 min after hours, "lights out"). Default: decide when Task 3 is planned.
- **Ingredient unlocks (from the Task 2 plan).** Default: White, Yellow, Blue at the start; Red on days 5–6; Black on days 10–12 (the Days spec table). `ideas.md` suggests Red earlier.
- **Empty keeps the sheen (from 2.1).** Default: the mixer's Empty wastes only the paint; the can keeps its sheen. Alternative: the sheen is wasted too.
- **Stock in saves during Task 2 (from 2.1).** Default: a continued campaign keeps its used-up stock, so with no buying until Task 3 it can run dry (subtask 2.2 adds a debug restock). Alternative: refill to starting stock on Continue during Task 2.
- **Passive hints (from 2.2).** Empty-handed at the sheen supply shows "Bring an empty can to choose its sheen." (the first "why not" hint; elsewhere there's still no prompt). Alternative: no prompt.
- **Mixer icon for a partial mix (from 2.2).** Default: "n/4 oz". Alternative: list the catalog colors it can still become.
- **Empty key in the mixer (from 2.2).** Default: Backspace, not remappable. Alternative: a bindable key in Settings.
- **Sheen picker and movement (from 2.2).** Default: movement is blocked while the picker is open. Alternative: walking away closes it.
- **AZERTY number-row labels (from 2.3).** Default: the mixer and sheen picker show the digit on the keycap ("1"). Alternative: the unshifted character ("&"), or both.
- **Movement on Dvorak (from 2.3).** Default: movement keys are by position (`, O A E` on Dvorak, keeping WASD's shape); only action keys can be moved to their printed letters. Alternative: an option to move movement to the printed W A S D too.
- **Taking a can your partner is hammering (from 2.5).** Default: allowed (progress stays with the can). Alternative: blocked with "Your partner is hammering".
- **What the lid station accepts (from 2.5).** Default: only cans it can lid, refused with a reason when you try to put one down. Alternative: accept any can like a counter and explain on Interact.
- **Where the color book sits (from 2.6).** Default: a 22rem panel on the right, which covers the shaker and shelf on narrower windows. Alternative: left side, or narrower.
- **Pins in two tabs of one browser (from 2.6).** Default: pins are per browser, so `?seat` tabs share them. Alternative: per seat.
- **Locked colors in the book (from 2.6).** Default: shown and marked with what unlocks them. Alternative: hidden.
- **Customers blocking players (from 2.7).** Default: players walk through customers, so nobody gets trapped. Alternative: customers block players too.
- **Taking an order (from 2.7).** Default: one press, and you can walk away during the 1 s reveal. Alternative: you're held at the register for that second.
- **Queue patience variation (from 2.7).** Default: only production patience varies (±5 s). Alternative: vary queue patience too.
- **Color book and order list together (from 2.8).** Default: they share the right side, so opening one closes the other. Alternative: the list on the left so both can be open.
- **Choosing tickets by keyboard (from 2.8).** Default: mouse only (click a ticket card or list entry); Q and Esc open and close the list. Alternative: keys to step through tickets and toggle Mine.
- **Serving across the desk (from 2.9).** Default: walk out through the employee opening to hand paint to a customer. Alternative: serve customers across the front desk or from the pickup area.
- **Tip timing (from 2.9).** Default: the tip uses patience left at the last delivery. Alternative: at the first.
- **Leftover paint in the pickup area (from 2.9).** Default: refused; it goes on the shelf or counter. Alternative: the pickup area accepts it.

## Defaults to tune in playtesting

These were left to judgment; the starting values are in the plan.

- Satisfaction, bronze/silver/gold thresholds and emergency supplier credit terms (the Pricing spec).
- Demand table, lowered for 3-minute openings and counted in cans; second shaker affordable around rounds 7–9 (the Days spec).

## Answered

- Pickup area vs. shelf: the shelf only stores completed paint. Finished cans go straight to the customer or into the pickup area, where they bundle per order; orders complete when every item is delivered.
- Space picks up / places; E interacts.
- Mixer: the player is locked in place while entering; the other player only sees an icon of the color once the machine starts.
- Some open floor behind the front desk for equipment before the warehouse.
- Warehouse unlock: 18 cans sold.
- Rounds: 3-minute opening period for arrivals, then players finish orders (and can make extra paint to store) and end the day when ready.
- Money is whole dollars only.
- PeerJS: only `src/net/` may import `peerjs`; `src/session/` goes through `src/net/`'s transport interface.
- Color mixing: volume-based mixing from `ideas.md` (ideas 1–3, 6) is adopted for Task 2; the Mixing, Days, Pricing and Inventory specs are rewritten around it.
- Rounds are called "days" in code and UI from Task 2.
- Non-US keyboards: controls must work on Dvorak and other layouts (subtask 2.3): position-based keys with labels from the real layout.
- Remembering names: done in 1.9 (the lobby remembers your last name and apron).
- Logging in the simulation is fine, but through an abstraction (`log`), not `console` directly.
