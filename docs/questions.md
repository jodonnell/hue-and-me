# Questions

Open questions for the user, and defaults chosen while building. Answer inline (replace "Default" with "Answer") and the next subtask will follow it; answered questions override earlier defaults.

## Open

- **What the lid dab shows (characters 1.4).** Default: one brush stroke across each sealed lid in the whole can's colour, the same colour the open can showed, kept true in any light; it's on sealed cans from the moment they're sealed (in the shaker too), so a can can be told by its lid on the shelf, in the pickup area and in hand. Only in the 3D store: the flat store (`&view=2d`) has none. Play-test whether matching gets too easy. Alternative: leave the dabs out, or only on finished cans.
- **The focus glow (characters 1.5).** Default: soft light in the focus colour (red for a bin waiting to be confirmed) lies on the floor round the station in focus and, for one against a back wall, on the wall behind it, fading out from its outline and breathing with the old ring's pulse (held still with reduced motion). It's under or behind everything, so nothing on the station is tinted, and the station is no longer drawn brighter (that washed out the mixer's navy and the gauges). Only the local player's focus is drawn, as before, so the two players' never show together on one screen. (A halo drawn round the station itself was tried first: it showed through shelf boards and washed out the gauges.) Alternative: a stronger glow, or the ring back as well.
- **The wall clock (characters 1.6).** Default: a round clock on the west wall over the customers' side (between the lamp and the window; elsewhere on a back wall if that tile ever isn't free), keeping shop hours: nine before opening, nine to five through the opening period, five to six through after hours, six at lights out and over the results, sweeping on round to nine for the next day. Its hands keep moving with reduced motion (they show the time; only the sweeps are cut), and in high contrast. The tutorial's stays at nine. Alternative: one hand going once round the face over the opening period.
- **The shaker's seconds (characters 1.1).** Default: the dial is built into the machine (a ring filling, a green face with a tick when done), but the seconds left are still drawn as words over its face, without the "s", so they stay sharp at every zoom and quality. Alternative: draw the numbers in 3D too, which blurs at the lower quality steps.
- **A lid hammered shut (characters 1.2).** Default: its bulbs stay lit until the can is taken, so a finished lid shows from across the store. Alternative: they go dark as soon as it's shut, as the old bar did.
- **Hammering (characters 2.1).** Default: the hammer is in the hand of whoever's seen hammering when they stand within about a tile of the can (where most stand to hammer); they turn to face the can (the game's facing doesn't say where the can is), with the arm nearer the camera, and lean further in the further off they stand. From further away, or in high contrast, they stand at rest and the hammer swings over the can by itself, as before 2.1. With reduced motion the hammer is held still, half raised. Alternative: always in hand, with the player stepping closer, which would move them away from where the game has them.
- **Pouring (characters 2.2).** Default: the pouring player faces the can and reaches for the canister with the arm on its side, beside it at full flow and lower at a trickle, the head turned to the can and tipped away from the arm; if that arm would hide the can, the paint or the stream from the camera, they reach less far or use the other arm. Seen from behind, at the mixers along the back wall, the arm shows only a little past the body. Alternative: reach further up, which covers the canisters.
- **Taking an order (characters 2.3).** Default: while the order is being taken (0.35 s) the player turns to the customer and taps the register's middle key with the hand on the keys' side (or the one nearer the camera), about six taps a second; as the order is revealed they nod once, with a smaller second dip, as the hand comes off the keys (0.56 s). With reduced motion the hand rests on the keys and there's no nod; in high contrast both show, since they say who took the order. Alternative: look at the keys instead of the customer while tapping.
- **Picking up and putting down (characters 2.4).** Default: the sim moves things at once, so the reach is a follow-through only: on the frame a can, a group of cans, a case or a cartridge changes hands, both hands are at the spot (with what was picked up in them), and they come back to the body over 0.32 s, leaning in up to about 20 degrees for a spot further off, and glancing at it. A spot further than the hands get to (the stiff arms stretch to 1.7 times) is met as near as they get, so something picked up from far off still starts a little way from its slot. Handing paint to a customer, carried or across the desk, reaches towards the customer; across the desk with both players at the slot, the reach is the first player's (the host's), since nothing says whose hands it was. Walking, a tool in hand, or reduced motion end a reach for good (stopping again doesn't take it up), and things go straight to the hands as before. Kept in high contrast. Alternative: a longer or slower reach, or the player turning to face the spot.
- **Standing idle (characters 2.5).** Default: after 4 s standing still with nothing to do and nothing in hand (not at a mixer's panel), a look round (to their left, then right, 2.8 s) or a wipe of the hands on the apron (three strokes, 1.7 s), at most one every 12 s and some 12 s with none, timed from the game's ticks and the player's id, so each is in their own time and the two screens show them at about the same moments (a screen that has just joined starts counting late, so it can be out of step until the player next moves or works). Any work counts as busy, even hammering from just out of reach, and the wait starts again after it. None with reduced motion or in high contrast. Alternative: rarer, or a third gesture (a stretch, a yawn).
- **Elbows (characters 2.1 and 2.2).** Default: none. The one-piece arms read as reaching and swinging at play zoom, and are often behind the body. Alternative: elbows, two more parts per person.
- **Walking out of a pose (characters 0.1, matters from 2.1).** Default: someone who starts walking drops what their arms were doing at once, so the controls feel instant. Alternative: let the arms ease down while the legs already walk, if it looks abrupt.
- **Who's seen hammering (characters 0.2, matters from 2.1).** Default: with both players at the lid station, it's whoever put the can down (or was there first), even if the other one hammers, since the game doesn't record whose hands did it. Alternative: record it, which needs a sim change and a protocol bump.
- **Plainer picture after a slow spell (graphics 0.2).** Default: once frames have been slow for a while and effects are dropped, they come back only between days, so nothing changes mid-play. Alternative: bring them back as soon as there's room.
- **Light at a new day (graphics 0.1).** Default: the evening light fades out and the morning in, 0.45 s each (at once with reduced motion). Alternative: slower, like a sunrise.
- **High contrast in the 3D store (graphics 0.1).** Default: the same plain daylight all day, with no lamp colour, as clear as possible; the clock alone tells the time. Alternative: a slight change of brightness through the day.

- **Pour speed halved (8.5).** Default: mixers pour 1 oz a second (was 2; the advanced mixer 1.5, was 3; the nozzle upgrade +0.2 / +0.4, was +0.4 / +0.8), so the 8.1 tolerances (halved in ounces, with the pigments half the can) are as forgiving in time as the old ones, and a full can's 2 oz of pigments takes as long as the old 4 oz. The base station pours water and resin at the same rate. Alternative: keep 2 oz a second and widen the tolerances instead (they can't go past about ±0.45 oz a full can, or paint missing a pigment would sell at 1 oz).
- **Tolerance rule (8.5).** Default: unchanged from 8.1 (every ingredient, water and resin included, within the same ounces; scaled with the amount, with floors). Tried: each ingredient within a share of its own amount (with the 8.1 floor); a share of a half or more lets Sky Blue's exact recipe sell as Baby Blue at 1 and 2 oz, and below that it barely helps the base. A test now checks that no color's exact recipe sells as another at any amount and that paint missing any one ingredient never sells.
- **Retuned numbers (8.5).** Default: base shake 6 → 3 s (the user's answer said 6 s as a default), the base station's resin canister 8 → 16 oz and powder hopper 24 → 48 scoops, production patience +60 s (180/195/210/225) and 55 s per extra can (was 45), the shaker $1,250 → $1,100, and demand cut (days 1–2 7–8, 3–4 8–9, 5–6 7–8, 7–9 8–9, 10–12 9–10, 13–15 10–12, 16–20 10–11, 21–25 12–13, 26+ 14–16; was 8–10 … 18–20). Alternative: keep more demand and accept more lost customers.
- **Tutorial base steps (8.5).** Default: the base gets two steps (pour it and put it in the shaker; take it out once mixed) and the warehouse part gains a bag of matting powder for a hopper short of full, whose card says resin cartridges work the same way; 15 steps now (was 13). The tutorial starts the hopper at 12 scoops (three Matte bases), so a first can poured wrong can be emptied and its base made again before the bag step. Alternative: one base step, or a resin cartridge step as well.
- **Supplier credit and what's up front (8.5).** Default: credit is offered only when no color can be made counting everything up front and in the warehouse together (as since 5.10): what's left in a canister and a cartridge add up, since a cartridge goes in once the canister is poured dry, with the can still in the station. `basicsCost` now prices what's missing the same way (it counted only the warehouse). Alternative: none needed; the 8.4 review's worry (a cartridge that can't go in) doesn't happen.
- **Second shaker as early as day 5 (8.5).** On seed 7 of 8 the good pair affords the second shaker after day 5 (the target is days 6–9; seeds 1 and 2 buy it after days 7 and 6). Default: left, since the shaker is cheaper ($1,100) to help the slow pair. Alternative: $1,150–1,200.

- **Open can's top while pigments go in (8.3).** In the store an open can's top is still plain white paint; the whole-can colour shows in the mixer panel's cup, the mixer's icon, the shelf card and the carried-can swatch. Default: as described. Alternative: tint the open can's top in the world with the whole-can colour.
- **The mixer's icon over a base alone (8.3).** Default: once a mixed base is in the mixer, the icon above it shows the whole can ("2 oz", with the base's off-white swatch). Alternative: hide it until the first pigment goes in, as 8.1 did.
- **Wall lamp over the base station (8.2).** The lamp on the back wall above the base station hid its tanks, so no wall lamp now hangs over the base station or a mixer (it drops the lamp at x = 2; the corner over the can supply is a little darker). Default: as described. Alternative: keep every lamp and make the containers shorter.
- **Base station capacities (8.4, changed in 8.5).** Default: the resin canister holds 16 oz (8.5, was 8; a full can's base takes 1 oz) and the powder hopper 48 scoops (8.5, was 24; twelve Matte cans), low at 2 oz and 4 scoops. With the 8.5 pour speed and patience the bigger ones saved the bots a few customers. Alternative: 8 oz / 24 scoops (more trips).
- **Resin cartridge vs powder bag (8.4).** Default: a resin cartridge works like a mixer's (fills the canister to 8 oz and whatever was left is lost as waste), while a bag of powder tops the hopper up like a case of cans (nothing lost). Alternative: both lose the remainder, or both top up.
- **One shelf for both (8.4).** Default: one base supply shelf, 2 tiles wide where the sheen cases stood, with a picker (1 Resin cartridge, 2 Matting powder) like the cartridge rack. Alternative: two single-item shelves with no picker.
- **Canister upgrades (8.4).** Default: the mixers' bigger-canister upgrade (6.9) doesn't enlarge the base station's resin canister. Alternative: it does.
- **Economy targets loosened again (8.4).** The bots now fetch resin and powder (about two trips of each a day), which costs customers. Unavoidable without retuning (tried 8, 12 and 16 oz canisters and 24–32 scoop hoppers): `lateLostShare` 0.55 → 0.65, the slow pair's `daysWithoutSales` 1 → 4 (busy days serving nobody in time, never stuck) and `earlyLostPerDay` 7 → 8, and `purchasing.test.ts`'s bots-buying run allows five lost a day (was three). 8.5 restored them all but two (see "Slow pair's late days" and "A busy day with one shaker").
- **Base station levels before 8.4 (8.2).** Superseded by 8.4: the canister and hopper now show the station's own levels.
- **Base panel targets (8.2).** Default: the open order items no can is on yet ("#3 (mine) 4 oz Satin", mine first, up to 4), or "Full can 4 oz" when there are none; the cup marks water up to a quarter of the amount, then resin up to half, and the pips over the scoop count outline the chosen sheen's scoops. Alternative: list each amount and sheen once, without order numbers.
- **What a base looks like (8.2).** Default: in the panel cup water is clear at the bottom, resin milky over it and powder a white layer (4 px a scoop) on top; in a can, clear water over the bare metal, a milky swirl of resin and a small powder heap. Mixed, it's one off-white from 60% opaque with a strong glint (High-Gloss) to 93% with almost none (Matte). Cans in the world are small, so the difference shows best up close.

- **Pouring tolerances with bases (8.1; see "Pour speed halved", 8.5).** Default: halved for a full can (perfect ±0.125 oz, sale ±0.375 oz, at least ±0.08 / ±0.1 oz on small cans), since the pigments are now half the can and the old ±0.75 oz would let a can missing a pigment sell. This makes the bots redo many more mixes and is the main reason the economy targets are loosened until 8.5. Alternative: keep today's ±0.25 / ±0.75 oz (the bots then do much better) and accept looser color matching.
- **Base station panel keys (8.1).** Default: hold 1 for Water, 2 for Resin, 3 adds a scoop, Backspace empties the can, Enter takes it. 8.2 redraws the panel.
- **A base with only water, or only resin (8.1).** Default: the shaker takes any base with some water or resin (only a can with just powder is refused, "Pour the base first."); a wrong base simply won't sell. Alternative: refuse a base missing either liquid.
- **Old saves (8.1).** Default: format 17 and older saves load without the cans they kept (their paint has no base), with the starting resin and powder; sheen units are dropped.
- **Resin and powder before 8.4 (8.1).** Default: the base station draws them straight from warehouse stock (no front level or restocking trip yet); 8.4 adds shelves, front levels and restocking.

- **Which shelf an upgrade goes to (playtest: shelves).** Default: the first 2-slot shelf in config order (the starting shelf, then the front shelves, then the warehouse ones); the shop says how many are at 4 slots. Alternative: pick the shelf to upgrade (in the shop or by standing at it).
- **Shelf price growth (playtest: shelves).** Default: every shelf purchase (front, warehouse or upgrade) makes the next one 20% dearer, rounded to $5 (all 15 purchases $3,700–4,750). Alternative: a gentler 10–15%, or growth per kind (front shelves only get dearer with front shelves).
- **Machine room at the start drops from 20 to 18 (playtest: shelves).** Default: the two warehouse shelf spots are kept clear before they're bought, like the front ones (6.8), so two fewer machine places at the start. Alternative: build a new shelf at the first free spot when bought, keeping 20.
- **Warehouse shelf spots (playtest: shelves).** Default: two single shelves against the warehouse's east wall, in its two bottom rows. Alternative: one two-tile shelf, or along another wall.
- **Recipe parts in the mixer panel (7.1).** The panel was stripped to "no words to read"; 7.1 adds one line under the recipe list with the chosen recipe in parts ("3 parts White, 1 part Yellow"). Default: keep it. Alternative: parts only in the cup marks' tooltips.
- **How parts are written in the color book (7.1).** Default: full words, one ingredient per line ("3 parts White, 1 part Blue"). Alternative: a shorter "3 White : 1 Blue".
- **Order amounts (7.2, retuned in 7.3).** Default: every can is 4 oz on days 1–2; from day 3, 7 in 8 are 4 oz and the rest 1–3 oz, all campaign. More small cans cost a slow pair its third shaker by day 16 (1 in 4: after days 16–20) and make a good pair's late days nearly all gold. Alternative: more small cans with other help for a slow pair (a higher `canBasePrice`, cheaper machines), or small cans from day 1.
- **Small-can prices (7.3).** Answer (user): a fixed part per can plus the rest by the ounce. Default fixed part: $8 (Sky Blue Matte 1/2/3/4 oz: $13/$17/$22/$26). Alternative: a larger fixed part ($10–12), so small cans pay nearly as well as full ones for the work.
- **Cheaper shaker (7.3).** Default: $1,250 (was $1,500), so a slow pair still affords its third shaker by day 16 with small cans in the mix. Alternative: keep $1,500 and fewer small cans.
- **Tolerance on small cans (7.2).** Default: how close a mix must be scales with the amount (a 2 oz can allows half the 4 oz tolerance), down to ±0.2 oz at 1 oz, so small cans take more care. Alternative: the same ±0.75 / ±0.25 oz at every amount (easy small cans, but 0.7 oz of plain White would sell as 1 oz of Sky Blue).
- **Size on every label (7.2).** Default: the shelf card, the mixer's icon and every ticket line show its size, "4 oz" included. Alternative: show only sizes under 4 oz.
- **Order size (matters in Task 2).** Default: 1 can per order on days 1–4, up to 2 from day 5, up to 3 from day 10.
- **Mixer after confirming (matters in Task 2).** The player is locked in the mixer panel while entering the formula. Default: once they confirm, they're free to walk away while it dispenses, and the can can't be removed until dispensing finishes.
- **Pickup area size (matters in Task 2).** Default: holds bundles for up to 3 orders at once (configurable).
- **Store layout (from 1.2).** Default: 14×13 tiles with production equipment along the back wall, the front desk across the middle, and a 3×2 open area for future equipment. Easy to change in `src/sim/config.ts`; best judged once you can see it (1.3).
- **Pushing (from 1.2).** Default: players block each other and can't push. Alternative: walking into a partner nudges them.
- **Front counter size (from 1.2).** Default: 4 slots for temporarily putting cans down.
- **Movement direction (from 1.3).** Default: screen-relative, so W walks up the screen (diagonal in the store's grid). Alternative: W moves along the store's grid.
- **Viewing angle (from 1.3).** Default: viewed from the south-east, entrance at the lower left. Alternative: from the south-west.
- **Throw-away confirm (from 1.4).** Default: press E at the bin, then E again within 1.5 s. Alternative: hold E about 1 s (but that's close to the hammer's hold-E).
- **Hint when nothing can be done (from 1.4).** Default: no prompt or highlight (e.g. empty-handed at an empty counter). Alternative: a passive hint like "Shaker (empty)".
- **Interaction reach (from 1.4).** Default: 1 tile, so on the 4-slot counter you stand roughly in front of the slot you want. A longer reach makes slot choice depend more on exact position.
- **Joining from an invite link (from 1.5).** Default: the link fills in the code and the guest presses Join. Alternative: connect immediately.
- **Swapping aprons (from 1.5).** Default: one player takes theirs off and the other picks it. Alternative: a one-click swap request the partner accepts.
- **Ready after a partner's change (from 1.5).** Default: only your own name/apron changes clear your ready mark. Alternative: any change clears both.
- **Emoji names (from 1.5).** Names need at least one letter or number, so emoji-only names are refused, and combined emoji are split. Default: keep it strict. Alternative: allow emoji-only names.
- **Connection details in more places (from 2.4).** Default: the button is in the lobby and on the in-game "room ended" notice. Alternative: also on the seat-tab screen and in the pause panel while the link is lost.
- **Partner smoothing delay (from 1.6).** Default: the partner is drawn 100 ms behind the newest update. 150 ms absorbs more jitter but shows them later. Best judged in a real two-machine playtest.
- **Easing your own corrections (from 1.6).** Default: when the host corrects your position it snaps (one-tick glide); corrections were rare and small in testing. Alternative: ease them over several frames.
- **Noticing a closed tab (from 1.7).** Default: a closed guest tab is noticed after the 6 s silence timeout. Alternative: the guest sends "leaving" on page hide so the host pauses at once.
- **Resume countdown (from 1.7).** Default: 3 s countdown after both press Ready. Alternative: resume immediately.
- **Guest presses Leave game (from 1.7).** Default: their place is held and they can rejoin from the same browser while the host waits paused. Alternative: leaving gives up the place.
- **Who takes the partner's place in a continued room (from 1.8).** Default: whoever joins, offered the saved apron and name. Alternative: a way to claim a specific saved player.
- **Key conflicts (from 1.9).** Default: choosing a key another action uses swaps the two. Alternative: refuse until the other action's key is freed.
- **Remembered name in a continued room (from 1.9).** Default: as a guest, your remembered name replaces the partner name saved in that campaign.
- **Tab during play (from 1.9).** Default: Tab is the recipe-book key during play, so keyboard-only players can't Tab to on-screen buttons until paused (remapping frees it).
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
- **Taking an order (from 2.7).** Default: one press, and you can walk away during the reveal (1 s then; 0.35 s since 6.4). Alternative: you're held at the register for that second.
- **Queue patience variation (from 2.7).** Default: only production patience varies (±5 s). Alternative: vary queue patience too.
- **Color book and order list together (from 2.8).** Default: they share the right side, so opening one closes the other. Alternative: the list on the left so both can be open.
- **Choosing tickets by keyboard (from 2.8).** Default: mouse only (click a ticket card or list entry); Q and Esc open and close the list. Alternative: keys to step through tickets and toggle Mine.
- **Tip timing (from 2.9).** Default: the tip uses patience left at the last delivery. Alternative: at the first.
- **Leftover paint in the pickup area (from 2.9).** Default: refused; it goes on the shelf or counter. Alternative: the pickup area accepts it.
- **Open-store pace (from 2.10; user: tune later).** Measured with playtest bots (`test/unit/playtestBot.ts`): one shaker lets two players make about 3.2 cans a minute at best, one player alone about 2. Default: a customer every 15–25 s (about 3 a minute) with production patience 110/125/140/155 s, so two players stay busy without losing customers and one player loses some. Alternative: the old relaxed pace (20–35 s, which one player keeps up with), or tighter patience instead of more customers.
- **Patience vs. the fastest possible order (from 2.10).** One can takes about 30 s from order to payment even when played perfectly (15 s of it shaking), so with the spec's 80–125 s patience every customer was already "neutral" by delivery and the 10% tip could never be earned. Default: 30 s added to every production patience step. Alternative: keep the spec's patience and lower the tip/mood thresholds, or start production patience once the order is revealed plus a grace period.
- **Early colors in the open store (from 2.10).** Default: until days exist, the store opens with the start and early colors (nine White/Yellow/Blue colors); their average ingredient use fits the starting stock, where the three start colors alone ran out of White after about 10 cans. Alternative: start colors only, as the Days spec has for days 1–2.
- **Running out of stock in Task 2 (from 2.10; user: tune later).** The 12 starting cans last about 4 minutes at this pace, and there's no buying until Task 3; after that every customer is lost. Default: the debug Restock button (dev builds, or `CONFIG.debug.restock`). Alternative: show Restock in every build until Task 3, or start Task 2 games with more stock.
- **Pickup area far from the employee opening (from 2.10).** The pickup area is at the west end of the desk and the opening at the east end, so carrying a bundle out costs about 11 tiles (3 s) each way; delivering straight from the shaker is usually faster. Default: keep the layout; serving across the desk (subtask 2.11) removes most of the walk. Alternative: also move the opening (or the pickup area) so they're next to each other.
- **Task 2 saves and the new unlocks (from 2.10 review).** Campaigns saved before 2.10 keep only the 3 start colors when continued (their unlocks are restored), so White runs out sooner. Default: leave it (Task 2 saves are temporary). Alternative: widen saved unlocks on load.
- **Space as a second Interact key (from 2.11).** Default: yes, for muscle memory. Alternative: Space unbound.
- **Loose-lidded cans at the lid station (from 2.11).** Default: they can't be picked up; E hammers them (2.5 s). Alternative: a way to take them off unsealed.
- **Key for "Take the can" (from 2.11).** Default: a mixer panel button only (a quick double E would otherwise take the can straight back). Alternative: a key such as T.
- **Walk-out tip granularity (from 2.12).** Default: per order, only on the delivery that completes it. Alternative: per can walked out.
- **Carried cans calling customers (from 2.12).** Default: a player behind the desk carrying a can a customer would accept calls them to the desk (they turn back if you then walk out). Alternative: only a bundle in the pickup area calls them.
- **Picking up a bundle while its customer is at the desk (from 2.12).** Default: no, E hands it over. Alternative: allow picking it up to walk it out for the extra tip.
- **Guest drops with its menu open (from 2.13).** Default: the pause it asked for ends and both press Ready on return. Alternative: reopen its menu when it rejoins.
- **Solo resume (from 2.13).** Default: immediate. Alternative: the 3 s countdown used online.
- **Guest menu responsiveness (from 2.13).** Default: waits for the host's reply (one round trip). Alternative: open at once on the guest and sync afterwards.
- **Lights out mid-work (from 3.1).** Default: production stops at once, even mid-hammer; progress is kept for tomorrow. Alternative: let the current action finish.
- **Quiet end of the opening (from 3.1).** Default: no arrivals in the last 30 s of the 4 minutes. Alternative: arrivals right up to closing.
- **Saving mid-day (from 3.1).** Default: Continue replays that day from before opening, keeping the in-progress sales. Alternative: only allow saving between days (3.2 makes autosave between days the main path).
- **Day 1–2 demand (from 3.1).** Default: the Days spec table (3–5 cans), much quieter than Task 2's open store (12–16). Alternative: start busier; 3.7 retunes from the bots.
- **Stored paint in operating profit (from 3.2).** Default: no, shown separately as an asset. Alternative: count it as inventory value.
- **Unfinished cans on the shelf during the day (from 3.2).** Default: the shelf takes any can; unfinished cans only cost a slot at review. Alternative: refuse unfinished cans on the shelf (3.5).
- **Starting the shelf review pre-filled (from 3.2).** Default: it starts with a valid choice (oldest finished cans kept), so Next day is never blocked. Alternative: nothing marked, players must choose.
- **Unfinished cans value on results (from 3.3).** Default: shown as its own line when above $0. Alternative: fold into stored paint value, or hide.
- **When the shop is open (from 3.4).** Default: before opening and at the results. Alternative: results only.
- **Package price rounding (from 3.4).** Default: per package (e.g. 5 Matte for $10). Alternative: per line.
- **Locked products in the shop (from 3.4).** Default: shown and marked locked. Alternative: hidden.
- **Shelf upgrade bought at the results (from 3.5).** Default: it doesn't raise tonight's review limit (it's built after the review). Alternative: let it count for tonight.
- **The decorative desk end becomes storage (from 3.5).** Default: yes, at the 4-can upgrade. Alternative: put that shelf elsewhere.
- **Unlock thresholds (from 3.6).** Default (retuned in 4.7): Red at day 5 + $600 sales, Satin at day 7 + $350 purchases, Black at day 10 + $1,600 sales, complexity 4 at day 16 + $3,200 sales (about half of what slow bots reach by then).
- **Credit repayment share (from 3.6, retuned in 3.7).** Default: 50% of each sale until repaid (100% left a broke team unable to restock). Alternative: a share of each sale.
- **Credit kit (from 3.6, retuned in 3.7).** Default: a fixed kit covering every starting color in both starting sheens (5 cans, 3 Matte, 2 Semi-Gloss, 16 oz White, 8 oz Yellow, 8 oz Blue; $73, $88 owed). Alternative: a kit that adapts to what's missing.
- **Orders for out-of-stock unlocked sheens (from 3.6).** Default: yes, per the spec (e.g. Eggshell before anyone buys it). Alternative: only order sheens the store stocks.
- **Credit while still owing (from 3.6 review).** The spec says both "credit prevents softlocks" and "one credit outstanding at a time", which conflict when a team uses up the kit before repaying. Default: one credit account; a stuck team can take another kit, added to what's owed. Alternative: forgive the balance when stuck. (3.7 also made repayment half of each sale.)
- **Unlock thresholds never bind (from 3.7).** The bots unlock everything on schedule; should sales/purchase conditions hold a team back? Default: unchanged.
- **Storage limits late on (from 3.7).** From day 16, sheen storage (30 units over 5 sheens) and 20 empty cans run out now and then. Default: Task 4's supply rack solves it. Alternative: raise base storage now.
- **Early game too relaxed? (from 3.7).** Days 1–12 lose no customers with human-speed bots. Default: demand unchanged (real players are slower than bots).
- **Cash piling up after day 13 (from 3.7).** About $3,800 by day 20 with nothing to buy until Task 4. Default: Task 4's warehouse and machines are the sinks, at 3.2× the draft prices (shaker $800).
- **Credit offer text (from 3.7).** Half of each sale now repays the credit. Default: text unchanged. Alternative: say so in the offer.
- **Shelf upgrade prices (from 3.7 review).** Raised ×3 with the equipment ($300/$750/$1,500/$2,400) for proportion, not from data: the bots never buy shelves. Default: keep; check against waste in playtests (the bots waste nothing and never use the shelf, so they give no data). Alternative: keep the first upgrade cheap ($100).
- **Days 21+ (from 3.7 review).** The 21+ demand row (up to 24 cans) sits at a human pair's three-standard-shaker limit and isn't asserted in tests. Default: Task 4's express/dual shakers cover it.
- **Auto-lid hammer unlock (from 4.1).** Default: day 13 with the other advanced machines. Alternative: earlier, since it saves labour.
- **Machine build order (from 4.1).** Default: cart (shop) order. Alternative: click order (4.2's placement will let players move them anyway).
- **Third shaker barely helps a pair (from 4.1).** About 22.7 → 23 cans a day: past two shakers a pair is labour-bound (one mixer, one lid station). Default: leave; a second mixer or the auto-lid is the next step up. Alternative: retune demand or targets.
- **Placeable floor before the warehouse (from 4.2).** The 3×2 area holds about 4 one-tile machines. Default: unchanged until the warehouse (4.3). Alternative: open more floor now.
- **Arranging covers the store (from 4.2).** The Arrange grid sits in the day panel over most of the store. Default: keep. Alternative: an in-world overlay later.
- **Later expansion conditions (from 4.3).** Default: extension day 13, bulk supply room day 16, annex day 18, each with 18 cans sold. Alternative: cash or rating thresholds.
- **Warehouse storage numbers (from 4.3).** Default: warehouse +20 cans / +30 sheen / +64 oz; bulk supply room +40/+60/+128; supply rack +10/+15/+32. Alternative: different amounts.
- **Zoom key (from 4.3).** Default: Z. Alternative: another key.
- **Pickup bundles collected automatically (from 4.4).** Default: yes, customers take a ready bundle from the pickup area without Interact. Alternative: keep Interact for bundles.
- **Starting stock (from 4.4).** Default: covers day 1 only (day 2 bought in the shop); covering both would need more storage. Alternative: raise storage and stock.
- **Rating thresholds (from 4.4).** Default: gold 100% served and 85% satisfaction, silver 80%/65%, bronze 60% served; a customer still happy (75% patience left) counts as fully satisfied. Alternative: more or less strict.
- **Quick message picker (from 4.5).** Default: G opens a list, 1–8 sends. Alternative: a hold-to-open wheel.
- **Your own ping markers (from 4.5).** Default: shown on your screen too, as confirmation ("You" in the feed). Alternative: partner only.
- **Ping rate limit (from 4.5).** Default: 4 per 4 s per player. Tune after a playtest.
- **Info panel start state (from 4.6).** Default: expanded, as before. Alternative: start minimized to free the top left.
- **Screen shake events (from 4.6).** Default: a lost customer, and lights out with customers waiting. Alternative: other events, or off by default.
- **Large UI scale on small windows (from 4.6).** At 125% on 1024-wide windows and at 150% below 1536×864 the HUD can overlap the store's edge. Default: accept. Alternative: shrink the HUD.
- **Machines past two shakers don't raise a pair's output (from 4.7).** A pair is limited by its own labour. Default: rules unchanged; extra machines are things to spend on. Alternative: make advanced machines save labour (e.g. the advanced mixer cutting panel time, an auto-lid hammer that also loads a shaker, "mixer memory" from ideas.md).
- **Slow pairs fall behind from day 7 (from 4.7).** They lose 1–4 customers a day, topping out near 15–16 cans. Default: accept as learning players falling behind. Alternative: lower mid-game demand.
- **Late-game difficulty (from 4.7).** Days 21+ demand now tops out at 22 cans, so later difficulty has to come from something other than volume (5.5). Default: 20–22.
- **Three shakers by day 16 (from 4.7).** The spec target stays, though the third adds little for a pair. Default: keep the target.
- **Mute key (from 5.1).** Default: no key; Mute is in Settings → Sound. Alternative: M toggles mute.
- **Shaker rattle (from 5.1).** Default: a quiet rattle every 3 s while a shaker runs, plus start and done sounds. Alternative: only start and done.
- **Sound in a background tab (from 5.1).** Default: silent while the tab is hidden. Alternative: keep playing.
- **Music while paused (from 5.2).** Default: keeps playing at 40% loudness. Alternative: switch to the calm section.
- **Music tempo and volume (from 5.2).** Default: 112 bpm while open, 124 in the last minute and after hours; quiet under the effects. Listen: `48-music-*.wav` in the session scratchpad. Alternative: same tempo throughout, or louder.
- **Unrated days (from 5.3).** Default: no celebration banner. Alternative: a small consolation banner.
- **Brand names (from 5.3).** Default: SWIRLOO, PRIMLY, TWIRLWELL, GLAZEBY, DABBLETON (all made up).
- **Perfect-mix bonus (from 5.4).** Default: 10% of the can price, at least $1. Alternative: bigger, to reward care.
- **Pour speed (from 5.4).** Default: 2 oz/s (3 with the advanced mixer). Alternative: slower for more control, or faster.
- **Too-far-off cans before delivery (from 5.4).** Default: the mixer's icon and the shelf card show "Custom mix" so players see the problem at once. Alternative: hide it until the customer refuses.
- **Pouring mistakes and difficulty (from 5.4).** The bots show days 13–25 have little room for pouring errors. Default: unchanged for now; 5.6 retunes with this in mind.
- **After an online tutorial (from 5.5).** Default: Back to menu. Alternative: offer to start a campaign together straight away.
- **Tutorial from the main menu (from 5.5).** Default: solo; online through the lobby checkbox. Alternative: the menu entry can also host online.
- **Slow pairs in the late game (from 5.6).** They lose about a third of customers from day 13, though never go broke and earn medals on most days. Default: accept. Alternative: an adaptive or "relaxed" difficulty, or lower demand from day 13 (quieter days for good pairs too).
- **4-can orders (from 5.6).** Default: from day 26. Alternative: day 21 (harder for slow pairs).
- **Late machines barely used (from 5.6).** An express shaker bought late sits far away and is rarely the nearest free shaker. Default: leave it as something to spend on. Alternative: make late machines save work (see ideas.md).
- **Checks left to the user (from 5.7).** Firefox and Safari (main menu; `?solo`, open the store, customers walk in; pour at the mixer; a `&daylen=10` day reaching results; sound after the first click; no console errors; on a dev server `?solo&stress=30&daylen=600` stays smooth). For Safari automation, turn on Develop → Allow Remote Automation. A two-network connection test, with and without a TURN server in `VITE_ICE_SERVERS`.
- **How much Restock buys (from 5.8).** Default: the forecast's top of range (leftovers carry over). Alternative: a margin above it (the bots buy twice the top).
- **Order bubbles off screen (from 5.9; 6.6 bubbles too).** Default: no bubble when the customer is off camera (the ticket has the order). Alternative: a small edge hint.
- **Order bubble text size (from 5.9; 6.6 uses 12 px codes).** Default: fixed size. Alternative: follow the UI scale setting.
- **Demand after physical restocking (from 5.10; user: keep the cut for now).** Days 1–2 are 8–10 cans and the late game 12–14, nearly flat from day 10, so buying machines past the second shaker no longer raises sales. Alternative: upgrades that cut trips (a bigger can supply, bigger canisters) so demand can climb again.
- **Sheens up front (from 5.10).** Default: 4 of each.
- **Topping off a partly full canister (from 5.10).** Default: allowed, the leftover is lost as waste.
- **Pour tail length (from 5.11).** Default: about 0.3 oz over 0.35 s after letting go, so you let go a little before the line. Alternative: shorter.
- **Switching canisters during a tail (from 5.11).** Default: the new pour waits for the tail to stop. Alternative: cut the tail.
- **Refusal reasons without an arrow (from 6.1).** When nothing in reach accepts what you hold, there's no arrow, but the HUD still says why (e.g. "Seal the can first."). This also drops the red ring around a customer who won't take the paint. Default: as described. Alternative: hide the reason too, or keep the red ring.
- **Register look (from 6.1).** Default: the screen leans towards the cashier; customers see its back with an amber price display. Alternative: turn the whole till so the screen is easier to see from the camera.
- **Debug buttons (from 6.2).** Restock (debug) and Spawn customer (debug) are in the game menu, so using them pauses the game. Default: in the menu. Alternative: a dev-only row back in the top-left box.
- **Small windows shrink the game HUD (from 6.2).** A window too small for the HUD at your UI scale (e.g. 1024×600 at 150% zoom) gets a slightly smaller HUD and store instead of overlapping boxes. Default: shrink. Alternative: keep the size and accept overlap.
- **Solo button wording (from 6.3).** Default: solo's button names the action ("Open the store", "Next day", "End day"). Alternative: say "Ready" everywhere for strict sameness.
- **Host confirm after both ready (from 6.3).** Default: the host still presses "Open the store" / "Next day" once both are ready. Alternative: go on automatically as soon as both are ready.
- **Order reveal time (from 6.4).** Default: 0.35 s after pressing Interact. Alternative: 0.45 s (also passes the economy targets).
- **Thinking bubble (from 6.4).** Default: a small static "…" bubble. Alternative: bigger or with bouncing dots (6.6 reworks the bubbles).
- **Cartridge rack cap (from 6.5).** The rack shows at most 4 cartridges per ingredient, so 32 oz and 64 oz look the same; it starts showing a drop from 3 down. Default: cap at 4. Alternative: scale to storage capacity.
- **Small sheen tubs (from 6.5).** With 4–5 sheens unlocked the tubs up front are small; the tag carries the numbers. Default: one row per sheen. Alternative: bigger tubs, showing only the low sheens.
- **Order bubble contents (from 6.6).** Default: the mood face and "#N" stay in the bubble with the cans; no greeting at the reveal. Alternative: cans and patience ring only, or a brief greeting.
- **Very crowded store (from 6.6).** With 20+ orders on screen some bubbles still partly overlap. Default: show all, stacked. Alternative: shrink them, or show only the nearest or most urgent.
- **Highlight for unfinished paint (from 6.6).** Default: only paint Interact would hand over lights a bubble. Alternative: also light for mixed but unfinished cans.
- **Warehouse door position (from 6.7).** Default: (13,5)–(13,6), so its south tile opens next to the desk's employee opening. Alternative: move or shrink shelf unit 4 to centre the door (changes shelf room).
- **Arrange in the store itself (from 6.8).** Default: a top-down plan in the day panel. Alternative: an in-world isometric arrange mode with a ghost in the store.
- **Reserved shelf-upgrade spots (from 6.8).** Default: floor for shelf units not bought yet stays clear. Alternative: build a new unit at the first free spot when bought (frees floor, less predictable).
- **The desk's storage counter (from 6.8).** Default: fixed, as part of the desk. Alternative: movable, leaving a gap in the desk.
- **Shared undo (from 6.8).** Default: each player undoes only their own moves. Alternative: one shared undo list.
- **Rotation keys (from 6.8).** Default: R / Shift+R, not remappable. Alternative: remappable in Settings.
- **More room for machines (from 6.8).** New machines may go on any free staff floor once the equipment area is full (room for 21 at the start instead of 10). Default: allowed. Alternative: keep the old cap of the equipment area.
- **Store upgrades apply per kind of machine (from 6.9).** Default: a machine upgrade (shaker tune-up, lid station hammer, auto-lid tune-up, quick-pour nozzles) improves every machine of that kind, including ones bought later. Alternative: upgrade one machine at a time.
- **Carry two cases (from 6.9).** Default: left out: the hands hold one thing, and carrying two would need new carrying rules and art. Alternative: add it as a capacity upgrade.
- **Door bell chime (from 6.9).** Default: left out: a bell already rings for every customer who walks in. Alternative: a louder or distinct chime as an upgrade.
- **Upgrade unlock days (from 6.9).** Default: first tiers from days 2–14, second tiers from days 9–17, so something costing at most $400 is on sale every day from day 2. Alternative: tie them to the unlock rules.
- **Late demand with upgrades (from 6.9).** Upgrades lift what a pair makes flat out by about 4 cans, and their extra patience made nearly every late day gold for the bots, so days 21–25 are 15–17 cans (was 12–14) and days 26+ 17–19. A pair that buys few upgrades will lose more customers late. Default: keep. Alternative: weaker patience upgrades (bench, radio +5/+10 s) and a smaller rise.
- **Nozzles and pour accuracy (from 6.9).** Faster pouring makes it harder to stop on the exact amount. Default: sold anyway (from day 8); the bots don't buy it. Alternative: drop it, or slow the last ounce.

## Defaults to tune in playtesting

These were left to judgment; the starting values are in the plan.

- Satisfaction, bronze/silver/gold thresholds and emergency supplier credit terms (the Pricing spec).
- Demand table, lowered for 3-minute openings and counted in cans; second shaker affordable around rounds 7–9 (the Days spec). 2.10 measured one shaker at about 3.2 cans a minute for two good players (about 12–13 cans in a 4-minute opening) and about 2 for one player; Task 3 can rerun `runBots` per day's demand.

## Answered

- **Slow pair's late days (8.5).** Answer (user): accept the slower game (option A). A pair with 1.5 s reactions makes about 7–8 cans a day whatever it owns, since every can now takes the base station's presses too. `economySlow.test.ts` is re-baselined: over seeds 1–8 it earns a medal on 2–5 of days 21–30 (seeds 1 and 2: 3 and 2) and loses 46–50% of those days' customers, so the test asks for a medal on at least 2 of them (was 5) and at most 55% lost. Its days 1–6 bound: answer (user): at most 5 lost a day (was 2; seed 2 loses 3 of 9 on day 3, 0–5 a day over seeds 1–8).

- **A busy day with one shaker (8.5).** Answer (user): accept the slower game (option A). `BUSY` in `playtest.test.ts` is re-baselined from 12–16 to 9–11 cans: over seeds 1–8 the quick bots serve 9–11 and lose none (at least 52% of the patience left), human-speed ones serve 7–9 and lose 0–2 (one player 6, losing 3–5). The pair at human speed may lose at most 3 a run (seeds 1 and 3: 2 and 1; was none), and fewer than one player.

- **Demand table against the Days spec's shape (8.5).** Answer (user): accept the slower game (option A). `days.test.ts`'s "keep days 1–2 busy" is re-baselined: days 1–2 at least 8 cans at most (was 9), customers at most 34 s apart on average (measured 29–32 s over seeds 1–3; was 30), and demand grows over the campaign, a row dipping by at most a can (days 5–6 7–8 after 8–9; days 16–20 10–11 after 10–12) and never below the row two back, with the last row the busiest.

- Moving the starting machines (from 4.2): yes, everything inside except the register, front counter, doors and walls can be arranged (user, Task 6; built in 6.8).

- **Eased pouring (user, after 5.10; became 5.11).** The mixer eases in (pours slower for about a second) and keeps pouring briefly after the button is released.

- **Warehouse from the start, physical restocking (user, after 5.9; became 5.10).** The warehouse is open from day 1. Up front only 6 empty cans; carry a case from the warehouse to refill the front. Sheens the same way. Each mixer canister holds 8 oz; carry a cartridge from the warehouse to refill it, and installing one on a partly full canister uses the whole cartridge (the remainder is lost). This replaces the earlier "no per-mixer cartridges" choice (5.4).

- **Customer speech bubbles (user, after the 5.8 deploy; became 5.9).** Taking an order shows a big, somewhat translucent word bubble below the customer saying what they'd like (e.g. painting the baby's room Baby Blue) with the colour; it doesn't lock controls.

- **Between-days screen too busy (user, after the 5.7 deploy; became 5.8).** "It should just be like buy more x"; remove projected cans and the other analysis from the results and shop.

- **Hold-to-pour mixer (user, after 5.2; became 5.4).** Turn the mixer panel into a dispenser like the user's sketch, with the can drawn like a measuring cup (1 oz lines); hold to pour, so a recipe like 3 oz White + 1 oz Yellow is done by eye. No per-mixer cartridges for now. Accuracy: all ingredients within ±0.25 oz earn a bonus, within ±0.75 oz a normal sale, further off and the customer doesn't pay.

- **Early days, ending the day, and counter hand-over (user, after playing the 4.1 deploy).** Day 1 and 2 are far too easy and slow (first customer after ~40 s); at least double the customers. An "End day" button at the top right during after hours that both players must select. Handing a can over the counter is awkward: putting it on any counter slot should let the matching customer pick it up. A bronze rating for an easy day felt wrong. Also: the shop is too cramped; drop the bulk buttons and buy by 1; bulk discounts apply automatically above a quantity threshold. Became subtask 4.4.

- Final art: keep the drawn-in-code placeholder art for now and polish it as we go; decide on real sprites closer to Task 5.
- Solo: two-player only for now; `?solo` stays a test mode (idle partner, no saving). Revisit after Task 3.
- Settings in game: add Settings to the host's Esc menu and a new guest menu; opening it pauses both players (subtask 2.12).
- Color catalog and prices: keep the drafted 23 colors and per-ounce prices; 2.10 and 3.7 tune them from measurements.

- Day structure (Task 3): 4 minutes open, then a fixed ~1 minute after hours ending in "lights out" (from `ideas.md`); customers still inside at lights out are lost. Replaces the after-closing time limit question.
- Serving: both across the desk and by walking out to the customer; walking out earns a small extra tip (subtask 2.11).
- Relay: online play across two computers worked in a real test after 2.4, so no extra relay for now; the connection details button stays for diagnosing failures. Add a TURN relay only if players hit "Negotiation ... failed" again.
- Camera: fit the whole store for now; switch to following the player (or a zoom key) when the warehouse expands the store in Task 4.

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
