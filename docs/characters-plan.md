# Characters and polish plan (the 3D store)

What comes after `graphics-upgrade-plan.md`. The store looks good, but its people only walk, carry,
breathe and blink, and all wear the same smile. Its gauges are still flat drawings floating over a lit
3D scene. This plan builds the gauges into the machines and makes the people act, then adds bigger
payoff moments, more varied customers, a lived-in store, a neighbourhood, small camera moves and a
store that shows its history.

Work through the stages in order, with one review at the end of each. Each leaves the game finished
and playable, so we can stop after any of them. Stages 1 to 3 matter most.

## Rules for every item

The rules in `graphics-upgrade-plan.md` still hold (looks only, true paint colours, nothing decorative
looks like a job, still versions, smooth frames, what "done" means). The flat store is gone (removed
after stage 3), so there's only the 3D store to keep working, high contrast included.
Stage 9 alone may break "looks only". Also:

- **Acting follows the game, never the other way round.** Nobody waits for an animation: a player who
  moves drops the pose at once, and no pose moves anyone from where the sim has them.
- **The same on both screens.** Poses come from the game state, or from an id both players share,
  never from `Math.random`.
- **Work stays in view.** Arms, tools and bursts mustn't hide the paint in a can, a gauge or a label.
- **Body language adds to the mood badges**, which stay: they're clearer, and work in high contrast.
- **Made while loading.** Every face, tool and outfit is built before play. Building shapes in the
  middle of play caused hitches before.

## What's there to build on

| Need                    | Where it is now                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------- |
| Pouring                 | `Player.mixerLock.pouring` and `.flow`; `pourStreams` (`effects.ts`) has the spots |
| Taking an order         | `Customer.ordering.playerId`                                                       |
| Hammering               | `Can.hammerTicks` rises, but **nothing says which player**: see 0.2                |
| Each hammer blow        | `hammerBlows` (`machineIcons.ts`), which the sparks already go by                  |
| Mood, patience          | `CustomerView.mood` and `.patience`, not yet passed to the 3D figures              |
| Served, or gave up      | `Customer.exit`: `happy` or `angry`                                                |
| A perfect mix           | `MoneyEvent` of kind `perfect`                                                     |
| Weather                 | `weatherOn(seed, day)`                                                             |
| Upgrades and expansions | `GameState.upgrades`, `GameState.layout`                                           |
| Colours sold            | **Not kept anywhere:** stats only count cans. See 9.2                              |

## Stage 0: groundwork

- [x] 0.1 **An acting layer.** `three/acting.ts`, pure and tested: from what someone is doing and for
      how long, the turn of each arm, the lean, the head and the face. `characters.ts` only applies
      it. Poses blend in and out, over about 120 ms, and walking always wins.
- [x] 0.2 **Who's doing what.** A pure, tested function from game state to each player's action:
      nothing, pouring, hammering or taking an order. For hammering: the can's `hammerTicks` rose, and
      the hammerer is the player standing at that station (the one whose focus it is, if both are).
      An auto-lid hammer has nobody. Check it online too, where a guest draws itself and its partner
      at different moments.
- [x] 0.3 **A way to look at poses.** An address option, like `&weather=rain`, that lines up every pose
      and face in the store, for screenshots.
- [x] 0.4 **Starting figures** from `scripts/perf-store.mjs`, written here.

      Measured on 16 December 2026 at commit `7762918`, before any of this plan, in ms: M3 MacBook on
      mains power, 1440×900 window, clear weather, five runs, middle run (lowest–highest).

      | Pixel ratio, time, quality | `card`           | `script`      | Middle frame | 95%  | Slowest |
      | -------------------------- | ---------------- | ------------- | ------------ | ---- | ------- |
      | 1×, midday, 0 (everything) | 7.1 (6.1–11.0)   | 1.7 (1.6–3.4) | 10.0         | 16.0 | 17.3    |
      | 1×, midday, 4 (plainest)   | 5.8 (5.7–9.4)    | 1.5 (1.3–2.8) | 8.7          | 13.6 | 13.9    |
      | 1×, closing, 0             | 6.9 (5.9–8.6)    | 2.0 (1.6–3.1) | 10.3         | 23.2 | 25.3    |
      | 1×, closing, 4             | 5.8 (5.3–8.5)    | 1.5 (1.3–2.9) | 8.6          | 9.9  | 13.0    |
      | 2×, midday, 0              | 11.9 (11.3–13.2) | 2.4 (2.1–3.6) | 17.4         | 24.4 | 25.2    |
      | 2×, midday, 4              | 8.5 (7.4–10.5)   | 1.8 (1.6–2.4) | 11.5         | 22.2 | 22.2    |
      | 2×, closing, 0             | 11.4 (11.0–13.7) | 2.5 (2.0–3.5) | 17.2         | 23.2 | 26.0    |
      | 2×, closing, 4             | 8.3 (7.0–9.0)    | 1.8 (1.6–2.2) | 12.7         | 18.1 | 19.4    |

      Between frames on screen, with the automatic quality: 16.7 (middle), up to 16.8 (95%) and 33.4
      (slowest), staying at quality 0 throughout.

      **The computer wasn't quiet:** other programs had the graphics card 21% of the time, so take
      `card` as good to 1 ms or so. An earlier run the same evening gave `card` within 0.8 ms of these,
      but at 2× its automatic quality went down to 2. With another job on the processor, the same code
      took 3 to 6 ms more. So never hold a later stage's figures against this table alone: measure it
      beside the code from before, with `PERF_AGAINST`. Done so for 0.1 to 0.3, the middle `card` times
      were within about 1 ms of each other, either way, which is noise.

## Stage 1: gauges that belong in the store

Before this stage `machineGauges.ts` drew the shaker's clock, the lid station's bar and its mallet with
PixiJS, over the 3D store. High contrast keeps those.

- [x] 1.1 **The shaker's dial.** A glowing dial on the machine that fills as it runs, and a light that
      turns green when it's done. A base's short mix must still look different from a paint shake, and
      a dual shaker needs one for each can. The seconds left must be as easy to read as they are now,
      whichever way the machine faces and at every zoom: if not, keep the number floating.
- [x] 1.2 **The lid station's bulbs.** A row that lights up, one with each blow (`hammerBlows`).
- [x] 1.3 **A real hammer.** 3D, in place of the floating mallet: on its own arm on the auto-lid hammer.
      By hand it swings over the can until 2.1 puts it in the player's hand.
- [x] 1.4 **A dab of paint on each sealed lid,** in the paint's true colour (`trueColor`), as paint shops
      do. No words or codes, since the labels were taken off on purpose. It tells players a little
      more than now, so play-test it.
- [x] 1.5 **A softer highlight.** A gentle glow round the station in focus, in place of its ring on the
      floor (`floorMarks.ts`). The other rings (customers, tickets, the tutorial, pings) stay, and so
      does the station's ring in high contrast.
- [x] 1.6 **A wall clock** whose hand goes round with the day (`DayState.ticksLeft`). The HUD's clock
      stays.

## Stage 2: players who work

- [x] 2.1 **Hammering.** A hammer in hand, raised and brought down so each blow lands with its sparks
      and sound, with a small dip of the body. Time it from `hammerTicks`, so faster hammers (the lid
      station upgrade) swing faster.
- [x] 2.2 **Pouring.** One hand reaches to the canister that's pouring and the head tips towards the
      can. The reach follows the flow: a trickle is careful, full flow is committed.
- [x] 2.3 **Taking an order.** Facing the customer, tapping at the register, with a nod as the order
      is revealed.
- [x] 2.4 **Picking up and putting down.** Arms reach to the spot and back, in place of hands that snap
      from hanging to holding.
- [x] 2.5 **Standing idle.** After a few seconds with nothing to do: a look round, a wipe of hands on
      the apron. Small and rare.

      Arms are one stiff piece each and stretch to reach. Judge that with 2.1 and 2.2: add elbows only
      if it looks wrong, since they add two parts per person. (Judged at 2.1 and 2.2: none for now; see
      `questions.md`.)

## Stage 3: customers with feelings

- [x] 3.1 **Faces.** Take the mouth out of the head shape and add brows, then swap them by mood, as the
      eyelids are now: smile, flat, wavy, frown. Match the shapes on the badges (`drawMoodFace`).
- [x] 3.2 **Waiting.** Happy: looks round the store. Neutral: shifts their weight. Impatient: taps a
      foot and checks a watch. Angry: arms crossed, leaning towards the counter. Each in their own
      time, so a queue never moves in step.
- [x] 3.3 **Ordering.** Faces the register and points towards the paint as they ask.
- [x] 3.4 **Served.** A hop and a raised arm, then off with a bouncier walk, the can in hand if that
      reads well.
- [x] 3.5 **Gave up.** A stamp, then a fast, heavy walk out with the head down.
- [x] 3.6 **They notice things.** Heads turn to a player coming with their paint, and people flinch at
      thunder.

## Stage 4: payoff moments

- [ ] 4.1 **The lid goes on.** On the last blow the lid drops flush and a glint runs round the rim.
- [ ] 4.2 **A perfect mix.** A short burst of drops in that paint's own colour as it's handed over,
      clear of other cans. The can has left the game by then, so its colour comes from the state
      before.
- [ ] 4.3 **Served.** Coins hop from the customer to the register, with the floating amount kept.
- [ ] 4.4 **Lights out.** The lamps go off one by one towards the door, in place of one fade. Work is
      already over by then, so nothing is hidden from players.
- [ ] 4.5 **A good day.** Players cheer behind the results for a medal, and slump without one.

## Stage 5: a varied crowd

- [ ] 5.1 **Builds.** Slight differences in height and width, from the customer's id. Within about 6%, so
      badges and labels still sit right.
- [ ] 5.2 **Dressed for the weather.** Raincoats and folded umbrellas in rain, scarves and woolly hats in
      snow, sunglasses on some clear days.
- [ ] 5.3 **More looks.** More hair, hats and clothes over the six customer looks. Work it out from the
      id in the drawing, rather than raising `CONFIG.customers.looks`, which would change the sim's
      random draws.
- [ ] 5.4 **A dog.** Now and then one trots in behind a customer, sits while they wait and wags when
      they're served. Only a look: it never blocks anyone. Drop it if it gets in the way.

## Stage 6: a lived-in store

- [ ] 6.1 **Wear through the day.** Dried drips down the mixers in the colours poured, gone by morning.
      Thin, dull and only on the machines, never on the floor, so they don't look like something to
      clean. Nothing records the day's pours, so each screen remembers the ones it saw; a player who
      rejoins sees fewer, which is fine.
- [ ] 6.2 **Fogged-up windows** on rainy, foggy and snowy days, thickest at the edges, so the light still
      comes through.

## Stage 7: the neighbourhood

All of it stays darker and plainer than the store, and fits every store size and expansion
(`street.ts`, `surroundings.ts`). Nothing stands in front of the store or looks like a customer
coming in.

- [ ] 7.1 **Shopfronts** across the street, dim by day, with windows that light up at dusk, each in its
      own time.
- [ ] 7.2 **Trees** along the pavement, which sway with the wind as the plants do.
- [ ] 7.3 **Seasons.** Blossom, green leaves, orange leaves, then bare branches, by the day's number.
      Snow can fall on any day now, so make it a winter thing, or have it lie on the leaves.
- [ ] 7.4 **Passers-by,** now and then, on the far pavement, with umbrellas in the rain.
- [ ] 7.5 **A glowing shop sign** that flickers on at dusk and reflects in the wet road. One flicker, not
      a strobe, and none with reduced motion.

## Stage 8: camera moments

- [ ] 8.1 **Opening.** A slow push in during the countdown, ended by the time the doors open.
- [ ] 8.2 **Closing.** A slow pull back at lights out.

      The labels must stay lined up with the 3D store throughout, so this goes through `camera.ts`,
      which both use. Never while the doors are open, and not at all with reduced motion.

## Stage 9: a store with a history

- [ ] 9.1 **From scruffy to smart.** Chipped paint, a bare bulb and a taped-up sign on day 1, put right
      as upgrades and expansions are bought. Looks only: it reads what the save already has.
- [ ] 9.2 **The wall of colours.** A dab on the wall for each colour sold, so every store's wall is its
      own. **This isn't looks only:** the game has to remember colours sold, which means a new field in
      the sim, a new save version and a protocol bump. Old saves start with an empty wall.

## Choices made (say if you'd like them different)

- **The gauges come first,** since players look at them for nearly every can.
- **Both players and customers act,** players first, since you watch them most.
- **Cartoony, not subtle.** People are small on screen, and the miniature look was dropped because
  nobody could notice it.
- **No new sounds** in this plan, though poses must land on the sounds there are.
- **The wall of colours comes last,** as it's the only part that touches saves and online play.

## Riskiest parts

| Part                | Risk                                       | If it goes wrong                          |
| ------------------- | ------------------------------------------ | ----------------------------------------- |
| 0.2 Who's hammering | Wrong player swings, or it flickers online | Keep the last answer for a few ticks      |
| 1.1 Dials           | Harder to read than the flat ones          | Keep the number floating over the machine |
| 1.4 Dabs            | Matching cans gets too easy                | Leave them out                            |
| 2.1 Stiff arms      | The swing looks wooden                     | Add elbows                                |
| 2.2 Reaching        | An arm hides the can being filled          | Use the arm further from the camera       |
| 3.1 Faces           | Too small to read at normal zoom           | Bigger brows and mouth; lean on posture   |
| 5 Outfits           | Many more shapes to draw and to load       | Fewer outfits, shared by all looks        |
| 7 Neighbourhood     | It outshines the store, or costs too much  | Darken it; high quality only              |
