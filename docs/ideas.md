# Hue And Me — Later Ideas

Gameplay ideas proposed after the build plan was written. **None of these are adopted yet.** The build plan (`hue-and-me-build-plan.md`) is still the spec; when an idea is adopted, move it into the relevant phase, update that phase, and remove or mark it here. Codes, names, quantities, prices, timings and upgrade benefits below are illustrative, not decisions.

**Guiding principle:** players should always have multiple ways to solve a production problem, but each solution comes with a trade-off in time, money, inventory, equipment or space.

## Conflicts with the current plan

Some ideas replace mechanics the plan already specifies rather than adding to them. Settle these before building the affected phase:

- **Color mixing (ideas 1–3, 16) vs. the Mixing spec.** The Mixing spec uses fixed arbitrary recipes (base + pigment units, 8 pigments, 4 bases). The ideas replace this with rule-based mixing by volume from a few primaries. This affects inventory, pricing (the Pricing spec's price formula counts pigment units), equipment, storage, orders, progression and UI, so decide it before Task 2 (subtask 2.x) production work starts.
- **Days and after hours (ideas 10, 17) vs. the Days spec.** The Days spec has a 180-second opening and no after-closing limit (see `questions.md`, "After-closing time limit"). The ideas propose a 4-minute business day plus a fixed ~1-minute after-hours period ending in "lights out", and calling rounds "days" everywhere.
- **Tutorial (idea 3) vs. the Tutorial spec.** The Tutorial spec's tutorial was Cotton Candy Matte; the idea is a white-only tutorial that teaches the workflow before any color theory.
- **Supplier deliveries (ideas 11, 19, 20) vs. the Inventory spec.** Purchases currently arrive between rounds; the ideas add lead times and multiple suppliers.

## Priorities (as proposed)

| Feature                                         | Priority  |
| ----------------------------------------------- | --------- |
| Consistent, rule-based color formulas           | Essential |
| Fixed recipes across games                      | Essential |
| Standardized color codes + human-friendly names | Essential |
| Volume-based mixing                             | Essential |
| Colorblind accessibility                        | Essential |
| White-only tutorial                             | Essential |
| Business days instead of rounds                 | Essential |
| Alternative recipe architecture                 | Essential |
| Premixed ingredients                            | High      |
| Larger paint cans                               | High      |
| Commercial customers and future order deadlines | High      |
| Limited after-hours work                        | High      |
| Delayed supplier deliveries                     | High      |
| Mixer recipe memory and memory upgrades         | High      |
| Alternative recipe discovery                    | High      |
| Progressive automation                          | High      |
| Paint spills and mopping                        | Medium    |
| Customer reviews                                | Medium    |
| Interactive decoder wheel                       | Medium    |
| Equipment malfunctions                          | Medium    |
| Rent and recurring expenses                     | Medium    |
| Specialized recipe machinery                    | Medium    |
| Multiple suppliers and emergency purchasing     | Medium    |
| Supplier delivery schedules and weekly calendar | Later     |
| Store automation, conveyors, IT infrastructure  | Later     |
| Physical decoder disc                           | Optional  |

## Outstanding design decisions

| Decision             | Options                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| Color mixing model   | Traditional RYB, subtractive CMY, or simplified custom pigment system    |
| Color progression    | Discrete numbered shades vs. mathematically calculated colors            |
| Recipe validation    | Exact ingredient combination vs. equivalent color ratios                 |
| Premixed colors      | Purchasable, player-manufactured, or both                                |
| Can capacity         | Fixed starting size vs. progressively larger containers                  |
| Mixer capacity       | Unlimited ingredients vs. physical batch limits                          |
| Paint spills         | Random malfunctions vs. preventable player errors                        |
| Closing time         | Finish serving existing customers or immediately end residential service |
| After-hours duration | Fixed one-minute period vs. upgradeable duration                         |
| Commercial payment   | Deposit, payment on collection, or both                                  |
| Reputation           | One rating vs. separate residential and commercial ratings               |
| Supplier deliveries  | Immediate between days vs. scheduled deliveries                          |
| IT infrastructure    | Simplified capacity mechanic vs. detailed management                     |
| Automation scope     | Exact capabilities, prices, recipe discovery rules, recurring expenses   |

## Color and production

### 1. Rule-based color mixing

**Adopted for Task 2** — see the Mixing spec in the build plan.

Replace arbitrary pigment recipes with consistent rules loosely based on real subtractive color theory, so mixing is a learnable skill rather than recipe-following.

- Combinations follow predictable rules, and recipes are identical in every game, so experienced players can memorize them instead of consulting the color book.
- Primaries mix into secondaries; white lightens, black darkens; combining colors gives increasingly sophisticated shades.
- Previously mixed colors can be ingredients in other recipes.

**Color codes.** Every color has an industry-style code and a consumer name. Residential customers usually order by name; commercial customers may order by code.

| Code   | Name         |
| ------ | ------------ |
| WHT-01 | White        |
| BLU-02 | Sky Blue     |
| BLU-06 | Baby Blue    |
| GRN-02 | Guac Talk    |
| PNK-03 | Cotton Candy |
| PUR-04 | Plum Luck    |
| YLW-03 | Butter Up    |

### 2. Volume-based mixing

**Adopted for Task 2** — see the Mixing spec (4 oz cans; larger cans not yet) in the build plan.

Track actual paint quantities instead of abstract pigment units.

- Starting cans hold 4 oz (fictional units); each pour adds 1 oz. A can can't be overfilled.
- Players must hit both the right ratio and the right total volume (e.g. a 4 oz green = 2 yellow + 2 blue).
- Larger cans unlock through progression; large orders may need several mixing operations.
- Concept UI: one +1 button per ingredient with its current ounces, a target ("Green 01 — two yellow, two blue"), "Add N more ounces to fill the can", and an empty/reset button.

### 3. Starting ingredients and progressive unlocks

**Adopted for Task 2** — see the Mixing, Days and Tutorial specs (premixes not yet) in the build plan.

| Progression  | Ingredients                                 |
| ------------ | ------------------------------------------- |
| Tutorial     | White and basic sheens                      |
| Start        | White, Yellow, Blue                         |
| Early        | + Red                                       |
| Intermediate | + Black                                     |
| Advanced     | Premixed colors and specialized ingredients |

The tutorial is entirely white-paint orders in different sheens, teaching the production workflow before color theory.

### 4. Premixed paint and ingredient storage

- Common premixed colors can be bought from suppliers, or players can prepare popular colors in advance.
- Premixes can be ingredients in more complex formulas.
- Buying premixed costs more than mixing from raw ingredients but saves production time.
- Every stored color takes limited physical storage; more shelving and warehouse space must be bought.

### 5. Color book and decoder wheel

Expand the recipe book into a full reference: consumer names, codes, color families, ingredient ratios, swatches, quantities per can size, relationships between colors, and how to lighten and darken.

Add a rotating decoder wheel (like a color-mixing wheel or cipher disc) that translates codes into formulas and shows color relationships. Possible forms: interactive in-game wheel, printable decoder, or a physical companion accessory.

### 15. Mixer memory and favorite recipes

Mixers can store recipes; picking a saved recipe dispenses it automatically instead of entering each ingredient.

| Upgrade           | Slots | Capability                           |
| ----------------- | ----: | ------------------------------------ |
| Basic Mixer       |     0 | Fully manual                         |
| Memory Module I   |     1 | One saved favorite                   |
| Memory Module II  |     3 | Three favorites                      |
| Memory Module III |     6 | Six favorites                        |
| Digital Mixer     |    12 | Expanded recipe library              |
| Smart Mixer       |    24 | Advanced recipe and volume selection |

Players choose what to store based on demand, complexity and ingredient availability. Changing saved recipes might be limited to before opening or after closing, making it part of daily planning. Ties into the IT infrastructure idea (13). Note: the Mixing spec currently says "do not automatically enter recipes", so this would be an earned exception.

### 16. Alternative recipes

Several ingredient combinations can make the same standardized color, differing in material cost, production time, ingredient availability, number of mixing steps and equipment required. Example for Guac Talk (GRN-02, 4 oz):

- **A — Premixed:** 4 oz Green 02. One step, highest material cost.
- **B — Intermediate:** 3 oz Green 01 + 1 oz White. Two steps, moderate cost.
- **C — Raw:** 2 oz Yellow + 1 oz Blue + 1 oz White. Most manual work, lowest cost.

(Formulas must be validated against whichever mixing model is chosen.)

**Discovery:** through experimentation, progression, buying from suppliers, equipment upgrades or special customer orders. Once found, a recipe is permanently added to that campaign's color book. Formulas are the same in every game even though discovery is per campaign.

**Specialized machinery** (not every alternative should need it):

| Equipment         | Capability                                         |
| ----------------- | -------------------------------------------------- |
| Standard Mixer    | Basic combinations                                 |
| Precision Mixer   | Smaller ingredient increments                      |
| Multi-Stage Mixer | Combines previously mixed colors                   |
| Bulk Mixer        | Larger batches                                     |
| Advanced Mixer    | More complex alternative formulas                  |
| Color Analyzer    | Identifies valid colors from experimental mixtures |

### 14. Progressive automation

Start fully manual; invest in equipment that automates parts of the workflow: automatic pigment dispensing, recipe selection, can filling, lid application and hammering, transfer between stations, inventory monitoring, supplier reordering, conveyor belts. Automation should trade repetitive tasks for new logistical challenges, not remove gameplay.

## Accessibility

### 6. Colorblind accessibility (core requirement)

**Adopted for Task 2** — see the Mixing spec in the build plan.

A colorblind player must be able to play as effectively as anyone else.

- Every ingredient has a written name and unique identifier; containers have distinct symbols or patterns.
- Orders show names and codes alongside swatches.
- Recipe validation is numeric, never visual matching; players never have to tell two similar colors apart by appearance.
- Color wheels have text labels; machine states use icons and text as well as color.

## Customers and reputation

### 7. Residential vs. commercial customers

| Residential                 | Commercial                |
| --------------------------- | ------------------------- |
| Orders by name: "Baby Blue" | Orders by code: "BLU-06"  |
| Small (e.g. Matte · 4 oz)   | Bulk (e.g. Matte · 60 oz) |
| Immediate fulfillment       | Future deadline           |
| Lower value                 | Higher value              |
| Limited patience            | Requires advance planning |

Commercial customers place large orders to collect later (e.g. ordered Tuesday, collected Wednesday), worked on in quiet periods, between residential customers or after closing. New challenges: reserving inventory, allocating production capacity, storing large finished orders, meeting deadlines, and choosing commercial contracts vs. immediate residential sales.

### 8. Paint spills and cleanliness

Spills from mixer malfunctions, overflowing containers, overloaded or poorly maintained machines, or mishandled paint. Cleaned with a mop or cleaning station. Consequences: slower movement, lower satisfaction, bad reviews, blocked production areas. Cleaning competes with production but should be a manageable interruption, not a constant chore.

### 9. Customer reviews and reputation

A fictional review site gives the store an overall star rating from accumulated reviews (e.g. "4.2 ★ · 128 reviews" with a 5-to-1-star breakdown and recent reviews like "Great service, but it was really messy in there.").

- Rating factors: order accuracy, fulfillment speed, waiting time, cleanliness, inventory availability, commercial reliability, abandoned orders.
- Effects: customer arrival rate, access to larger commercial contracts, returning customers, customer expectations, and which customer types come in.
- Gives a long-term reason to serve well rather than maximize immediate revenue.

## Days, calendar and business

### 10 and 17. Business days instead of rounds

**Adopted for Task 2** — see "day" naming only; the day structure is decided with Task 3 in the build plan.

Use "day" everywhere instead of "round", so it feels like running a persistent business. Use terms like daily revenue, daily sales, operating expenses, business hours, closing time, tomorrow's orders, outstanding shipments.

Proposed day:

1. **Morning preparation:** receive shipments, organize inventory, review outstanding orders.
2. **Open for business (4 min):** customers enter and order; production, sales, deliveries.
3. **Closing time:** stop admitting new customers.
4. **After hours (~1 min):** clean, prepare popular colors for tomorrow, finish commercial orders and partial cans, organize inventory, maintain equipment, using only supplies on hand.
5. **Lights out:** production ends automatically (a humorous reason players can't work forever).
6. **Daily review:** sales, expenses, reviews, outstanding obligations.
7. **Purchasing and planning:** order supplies, buy equipment, plan ahead.
8. **Advance to next day:** save and update the calendar.

### 11. Calendar (later)

Persistent calendar with days of the week, traffic varying by day, closed Sundays, shorter or longer hours, supplier delivery schedules and shipping delays, weekend delivery advantages, commercial deadlines and seasonal demand. Advanced mechanic, not for the early game.

### 18. Rent and recurring expenses

Recurring costs: store and warehouse rent, electricity, water, internet, equipment maintenance, delivery fees, equipment financing. Introduce gradually so the early game isn't punishing.

| Store size          | Weekly rent |
| ------------------- | ----------: |
| Starting Paint Shop |        $100 |
| Small Warehouse     |        $175 |
| Expanded Warehouse  |        $300 |
| Production Facility |        $500 |
| Distribution Center |        $850 |

Expanding raises both capacity and running costs. A weekly operating statement (e.g. Week 3: paint sales +$1,840, commercial contracts +$650, materials −$740, rent −$175, electricity −$85, internet and server −$25, maintenance −$60, delivery fees −$45, net $1,360) shows whether the business can sustain its size.

### 19. Supplier lead times

| Supply                 | Delivery          |
| ---------------------- | ----------------- |
| White, Yellow, Blue    | Next business day |
| Red, Black             | Next business day |
| Common premixed colors | 1–2 days          |
| Specialized colors     | 2–3 days          |
| Rare ingredients       | 3–5 days          |
| Standard equipment     | 1–2 days          |
| Advanced equipment     | 2–4 days          |

An "Incoming shipments" panel lists each order with quantity, arrival day and days remaining. Players must anticipate demand. Example of why alternative recipes matter: on Wednesday a contractor needs 40 oz of Guac Talk by Thursday, premixed Green 02 is out until Friday, but there's enough Yellow, Blue and White to make it by hand. Options: spend production time mixing it, use a pricier alternative, buy emergency supplies, or risk missing the deadline.

### 20. Multiple suppliers and emergency purchasing

| Supplier        | Cost      | Speed     |
| --------------- | --------- | --------- |
| Wholesale       | Low       | Slow      |
| Standard        | Moderate  | Normal    |
| Express         | High      | Fast      |
| Specialty       | High      | Varies    |
| Local emergency | Very high | Immediate |

Supplier relationships can improve over time: discounts, faster shipping, exclusive colors, larger order sizes.

## Equipment and late game

### 12. Malfunctions and maintenance

Overheating, dispenser jams, mixer malfunctions, overflows, slower processing, maintenance requirements. Reliability drops with age and complex orders; machines need cleaning, repair or upgrades, giving another reason to invest beyond capacity.

### 13. Store automation and IT infrastructure (late game)

A humorous in-store server coordinates equipment and automation (e.g. "Server utilization 92% — additional mixing stations may exceed current server capacity"). Keep it late so it doesn't distract from paint production.

| Upgrade              | Benefit                          |
| -------------------- | -------------------------------- |
| Basic store server   | Supports initial equipment       |
| CPU upgrade          | More simultaneous machines       |
| Memory upgrade       | More complex production jobs     |
| Network upgrade      | More connected equipment         |
| Smart lighting       | Automates opening and closing    |
| Inventory automation | Better stock monitoring          |
| Smart sensors        | Detects equipment problems       |
| Backup power         | Fewer operational interruptions  |
| Advanced server      | Large-scale automated production |

## From the late-game balance (5.6)

- An auto-lid hammer that moves the sealed can into an adjacent free shaker: the first machine that saves labour (past two shakers a pair is labour-bound).
- Mixer memory as a late-game reward: one key fills a pinned recipe; helps slow pairs.
- A "colour of the day" or popular colours, so making leftover paint ahead and shelving it pays off.
- Physical restocking: deliveries land in the warehouse and must be carried to the front supplies during the day (real storage logistics).
- Demand that adapts to how the pair did yesterday, or an optional relaxed difficulty.
- A hint when the mixer is the bottleneck (a slow pair that buys the second mixer before the auto-lid hammer earns medals on about 90% of late days instead of 75%).

## From physical restocking (5.10)

- Trip-saving upgrades so demand can grow again: a bigger can supply up front, bigger mixer canisters, a trolley that carries two cases, a closer stock shelf behind the counter.

## From the three.js trial (2.5D)

The graphics work so far is in `graphics-upgrade-plan.md`; what's next is in `characters-plan.md`.

- If the 3D store stays: drop the flat sprites. Labels take their places from hidden sprites today, so every figure and can is still posed twice; give them plain positions instead, then delete the flat art and its lighting.
- Load three.js (and the 3D store) only when a game starts, so the menu doesn't wait for it.
- A graphics quality setting. The 3D store lowers its own quality when frames are slow (`three/quality.ts`), but players can't choose, and the shadow map (3072, redrawn every frame) never shrinks.
- `scripts/playtest-seats.mjs` is out of date: it reads `stock.sheens`, which went with the base station (8.1), so it stops soon after the store opens. Rewrite its work for the base station.
