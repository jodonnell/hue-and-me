# Graphics upgrade plan (the 3D store)

What comes after the lighting upgrade in `src/render/three/`: liquid paint, better materials,
weather, a street outside, bounced light, more movement, lamp shadows and a miniature look. Paint
comes first, since it's what the game is about.

Work through the stages in order, a stage at a time, with one review at the end of each. Each stage leaves the game finished and
playable, so we can stop after any of them.

## Rules for every item

- **Looks only.** No `sim`, `net` or `save` changes, and nothing here changes how the game plays.
  Both players must see the same weather, so it's worked out from `day.seed` and `day.number`,
  which they already share. Small things (drops, dust) may differ between screens.
- **Paint colours stay readable.** Players match colours by eye. No effect may make one paint look
  like another, at any time of day or in any weather.
- **Nothing decorative looks like a job.** Puddles, splats and stock mustn't look like something to
  clean up or pick up.
- **Reduced motion and high contrast.** Every moving effect has a still version; high contrast turns
  off anything that only adds mood.
- **It stays smooth.** Each costly effect gets a place in `QUALITY_STEPS` (`three/quality.ts`).
  Measure frame times before and after, on the busiest store, with no other tab drawing the game. An
  effect that can't hold 60 fps on the development Mac gets made cheaper or dropped.
- **Done means:** screenshots in the morning, at closing time, at lights out and in high contrast;
  the timing maths (not the drawing) in pure, tested functions; and
  `pnpm lint && pnpm test && pnpm build && pnpm format`.

## Stage 0: solid ground

- [x] 0.1 **Play-test the new lighting.** A full day solo, a two-player game, and a store with every
      station and expansion. Fix what turns up. (Done: six problems fixed. Two players were tested
      over PeerJS on one computer only, not between two networks.)
- [x] 0.2 **A repeatable speed test.** A script that opens a fixed busy store and reports the median
      and slowest frames, so each item can be compared with the last. Write the starting figures
      here. Also check the automatic quality: in 0.1, reflections and glow sometimes switched off and
      on while the computer was busy.

      `node scripts/perf-store.mjs [baseUrl] [runs]` (what it needs is at its top). Compare `card`,
      the graphics card's own work per frame, and judge a change with `PERF_AGAINST`, which measures
      the old code in turn with the new. Starting figures, in ms: M3 MacBook, 1440×900 window, five
      runs, middle run (lowest–highest). Another program was using the card about two thirds of the
      time, so the frame times are far worse than a quiet computer's, and `card` is good to 1–2 ms.

      | Pixel ratio, time, quality   | `card`           | `script` | Middle frame | 95%  | Slowest |
      | ---------------------------- | ---------------- | -------- | ------------ | ---- | ------- |
      | 1×, midday, 0 (everything)   | 10.6 (8.1–11.1)  | 8.5      | 34.9         | 63.3 | 65.6    |
      | 1×, midday, 4 (plainest)     | 8.0 (7.2–11.2)   | 6.2      | 32.2         | 41.3 | 49.0    |
      | 1×, closing, 0               | 9.9 (8.3–12.1)   | 9.6      | 43.3         | 63.5 | 65.7    |
      | 1×, closing, 4               | 9.9 (8.5–10.6)   | 6.4      | 31.7         | 46.0 | 53.3    |
      | 2×, midday, 0                | 15.1 (14.2–15.9) | 8.5      | 67.4         | 79.3 | 84.6    |
      | 2×, midday, 4                | 11.8 (11.6–12.0) | 5.9      | 34.9         | 45.8 | 53.0    |
      | 2×, closing, 0               | 14.9 (14.6–15.4) | 7.9      | 67.6         | 79.5 | 86.4    |
      | 2×, closing, 4               | 10.6 (10.1–11.8) | 6.3      | 33.0         | 46.7 | 53.1    |

      Between frames on screen, with the automatic quality (middle, 95%, slowest): 16.7, 33.4 and
      50 ms at 1×, staying at quality 0; 33–50, 66.7 and 183–200 ms at 2×, going down to 4. At 2×
      everything on leaves only 1–2 ms of a 16.7 ms frame, so new effects need savings first.

      The switching came from judging one second's average, which a few late frames tip over the
      limit, and trying the better picture again eight seconds later. Now only lasting slowness
      counts, and the better picture comes back between days (`three/quality.ts`).

- [x] 0.3 **True paint colours.** Compare every paint in the morning, at sunset and at lights out. If
      the golden light shifts them too far, light the paint in cans (and the swatches) with a more
      neutral light than the room. Seen in 0.1: blue turns lavender at closing time, and the black
      canister looks brown by a lamp. (Done: paint in cans,
      canisters and streams keeps its own colour, `trueColor` in `three/paint.ts`, and paint in cans
      is drawn over the sunbeams, which turned navy purple. All 23 colours compared at midday, closing time and
      lights out. The wall's swatch poster is only decoration and takes the room's light.)
- [x] 0.4 **Room for more.** Cans, people and stations are drawn in batches (`three/batching.ts`):
      about 1,700 draws a frame became 460 in the busy store, and `script` fell by a fifth or more
      (6.4 to 5.0 ms at 1×, midday). `card` barely moved (7.3 to 6.9), so it's still the limit at 2×.

## Stage 1: liquid paint

Before this stage, a pour was a row of flat drops drawn by PixiJS over the 3D store (`effectViews.ts`), and the
paint in a can was a flat disc that never rose (`three/cans.ts`). (Now: `three/liquid.ts` works out
how paint moves, `three/paint.ts` draws it.)

- [x] 1.1 **Paint fills the can.** The surface rises with what's been poured, with a glossy rim where
      it meets the wall. Overfull and nearly full must still be easy to tell apart.
- [x] 1.2 **Pouring streams.** A thick, glossy 3D stream from canister to can that stretches as it
      starts and thins to drips as it stops. Reuse `pourStreams` and `pourPoint` (`effects.ts`) for
      where and when; PixiJS stops drawing its drops in the 3D view.
- [x] 1.3 **Ripples.** Rings spread from where the stream lands, and the surface tilts and settles
      when a can is carried or put down.
- [x] 1.4 **Swirls.** A new pigment lands as a ribbon of its own colour and swirls into the rest, done
      in the paint's shader. It settles to the true mixed colour about a second after pouring stops,
      so the player can judge it.
- [x] 1.5 **Wet and dry.** Wet paint gleams; each sheen, matte to high gloss, is clearly different
      under the lamps.
- [x] 1.6 **Splashes.** A few droplets on pouring, and small glossy splats round the mixer that fade
      within seconds. (Real spills to mop are a gameplay idea, in `ideas.md`.)

## Stage 2: better materials

- [x] 2.1 **Metal and enamel.** Brushed steel with stretched highlights; a clear-coat shine on the
      machines and cans.
- [x] 2.2 **Wood and stone.** Fine grain and varnish on the boards, so reflections break up along
      them; faint bumps at the joints.
- [x] 2.3 **Glass.** Canisters, doors and the window get brighter edges, reflections and a slight
      tint. No true refraction: it means drawing the scene again.
- [x] 2.4 **Leaves.** Light glows through them from behind.

      Stage 2 costs nothing measurable (12.9 ms of the card's time at 2×, before and after).

## Stage 3: weather

- [x] 3.1 **The forecast.** `weather.ts`: a pure function from seed and day number to clear, cloudy,
      rain, storm, fog or snow. Mostly clear, and day 1 always is. An address option (`&weather=rain`)
      for testing.
- [x] 3.2 **The light follows.** Sun strength and colour, shadow softness, beams and the ground's
      light each take the weather into account, easing between states.
- [x] 3.3 **Rain.** Streaks round the outside of the store (never inside, though its roof is cut
      away), splashes on the ground, drops running down the windows, and a wet ground that reflects
      the store.
- [x] 3.4 **Storms.** Now and then a flash that throws hard shadows through the windows. Soft and
      rare: at most one in ten seconds, never strobing, and none with reduced motion.
- [x] 3.5 **Fog and snow.** Fog: a soft glow round lamps and doors. Snow: slow flakes, and a white
      ground and ledge.
- [x] 3.6 **Wet footprints** by the doors on rainy days, fading quickly.

      Stage 3 costs nothing measurable (a storm against a clear day: 13.6 and 13.2 ms of the card's
      time at 2×, less than the runs differ).

## Stage 4: the street outside

- [x] 4.1 **A pavement and road** round the store, dark and simple, so the store stays the brightest
      thing on screen. It must fit every store size and expansion.
- [x] 4.2 **Streetlights** that flicker on at dusk.
- [x] 4.3 **Passing cars.** Headlights sweep across the ground and through the doors in the evening.
- [x] 4.4 **Small life.** Fireflies on clear nights, drifting leaves on windy days.

      The street's cost: nothing measurable at 2× (13.1 and 12.2 ms of the card's time, against 12.9
      and 12.6); perhaps 1 ms at 1× (9.6 and 10.3, against 9.3 and 8.4), where there's room.

## Stage 5: bounced light

**Tried and dropped (16 December 2026).** With 300 sample points the store came out brighter but
flatter: the lamps' pools of light, the bricks and the posters washed out, and everything turned paler,
which is bad for matching paint. Sampling took 10–12 s a store. The flat sky light stays.

- [x] 5.1 **Try it.** When a store is built, sample the light at a coarse grid of points through the
      room (a few per frame, so nothing freezes) and use it in place of the flat sky light. Compare
      screenshots: go on only if it's clearly better.
- 5.2 (dropped) **Through the day.** Sample a few times of day and blend between them.
- 5.3 (dropped) **After changes.** Resample when stations move or the store expands, easing from old to new.

## Stage 6: more movement

- [x] 6.1 **Plants sway,** more in a storm or when someone walks past. (The lamps don't: they're
      fixed to the wall on iron brackets.)
- [x] 6.2 **Characters.** A little stretch in each step, heads that come round a moment after the
      body, and blinking. (Aprons don't trail: they're one shape with the body, and at this size it
      wouldn't show.)
- [x] 6.3 **Machines.** A running shaker rattles what's beside it, and a soft light sweeps down
      screens. (No blur on the shaker: it would hide the cans in it.)

## Stage 7: lamp shadows

**Tried and dropped (16 December 2026).** With the two lamps nearest a player casting shadows, the
difference could hardly be seen (the lamps hang on the back walls, and the sun's shadows and the corner
shading already ground everything), while frames took about 10–30% longer.

- 7.1 (dropped) **Evening shadows from the lamps.** Only the lamps nearest the players cast them, redrawn in
  turn rather than all at once. Graphics cards limit how many textures a material can use, so
  check the count before adding shadow maps.
- 7.2 (dropped) **Blend them** so a shadow never pops as players move from lamp to lamp.

## Stage 8: the final look

- [x] 8.1 (Taken out again on 16 December 2026: too subtle to notice, and in the way if stronger.)
      **Miniature look.** A slight blur at the top and bottom edges of the screen, never over a
      station in use, and less when zoomed out. A setting, off until we've tried it in play.
- [x] 8.2 **Sharper at low quality.** FSR 1-style upscaling, so lower quality steps look crisp rather
      than soft. On the middle steps only: it costs about a fifth more card time, too much for the
      plainest step, and at high quality it made thin floor lines look dotted.
- [x] 8.3 **A graphics setting.** Auto, high, medium or low.
- [ ] 8.4 **Last pass.** Every weather at every time of day, on a slower computer too. (All 24 checked on
      16 December 2026; still to try on a slower computer.)

## Left out

- **DLSS:** only for NVIDIA RTX cards, and browsers don't offer it to web pages.
- **Full ray tracing:** too slow and grainy in a browser; stage 5 gets much of the look.

## Riskiest parts

| Part                | Risk                            | If it goes wrong                          |
| ------------------- | ------------------------------- | ----------------------------------------- |
| 1.4 Swirls          | Hides the true colour           | Shorten the swirl, or only tint the edges |
| 3.3 Rain            | Clutters the store              | Keep it to the ground and windows         |
| 5 Bounced light     | Much work for a subtle gain     | Stop after 5.1                            |
| 7 Lamp shadows      | Slow on weak cards              | High quality only                         |
| Stages 3–4 together | The outside outshines the store | Darken and simplify the street            |

## Speed (16 December 2026)

Play in Safari wasn't smooth, and all the measuring had been in Chrome. Made cheaper with the same
picture: corner shade, glow, blur and colour are one pass at full size (there were four more); sun
shadows and reflections are drawn in turns, every other frame; shapes share their corners and tiny
curves have fewer faces. Graphics card time fell by about a third and script time by about two fifths in
Chrome, with the game also open in Safari. Auto quality now goes by the average frame and gives up
sharpness to hold 60 fps; effects only go below about 42.

Then the hitches, found by replaying bots' play in a window with Safari's own engine (a `WKWebView` in
a few lines of Swift). Over a minute of play, frames whose script took longer than a screen frame fell
from about 90 to 10 there, and from about 20 to 10 or fewer in Chrome. The causes, to keep away from:

- **PixiJS `Text` that changes** draws and uploads the whole label again: 10-20 ms in Safari. Use
  `createWords` (`render/words.ts`), whose letters are drawn once.
- **One material on both single and grouped meshes** has three.js work its shader out again for every
  draw. Groups have copies (`batching.ts`).
- **Building shapes in the middle of play**: a pour rebuilt a whole rack of glassware, now only the
  paint in it; customers are built while the store loads.
- **Drawing the flat store under the 3D one**: the flat store is gone since.
- **Freeing a shader's last user before its next one is drawn**: three.js throws a shader away with
  the last material using it, so a rebuild (a move in Arrange, a purchase) that freed the old
  building, lamps and street before drawing the new made 15 shaders again. They're now freed a few
  frames after the new ones are drawn (`retire` in `store3d.ts`), and a hidden can keeps the paint's
  shader for when no can is left. PixiJS's shared shader is drawn once while loading
  (`prepareLabels.ts`): high contrast first needed it at its first flat gauge.
- **A change in how many lights there are**: three.js makes every lit shader for a number of lights,
  so buying an expansion, which brought the starting store's 7 wall lamps to the most that light (8),
  made about 45 shaders again (found at characters 9.1). There are now always 8 lamp lights, the ones
  a store has no lamp for unlit (`lights.ts`).

Loading froze the page for about 3 s the first time, one shader after another. They're now made all at
once (`Post.prepare`) behind a spinner.
