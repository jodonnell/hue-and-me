# Flaky tests: what was found, and what's left

December 2026. `pnpm test` failed 2–6 tests a run (mostly 5 s timeouts) that passed alone.

## What made them fail

- **Load, not logic.** Almost every failing test is pure CPU on a manual clock and an in-memory network (nothing waits on real time). On this machine (8 cores, 4 of them efficiency cores, 8 GB of memory with most of the swap in use), a full run already makes a test 3–5 times slower than alone, and with other work at the same time (three runs at once, as several worktrees running `pnpm test` do) CPU-bound tests ran **20–30 times** slower: the economy campaigns overran 120 s, bot days overran 5 s. A test that takes 0.2 s alone is then near the default timeout.
- **Real-time waits.** A few tests did depend on the wall clock: `findBy…` (up to 1 s of real time) waiting for a `React.lazy` screen to load, `saves.test.ts` sleeping 20 × 1 ms for real compression streams, the stress benchmark timing ticks with `performance.now()`, and the first `layerRules` case loading ESLint and TypeScript inside its 5 s.

## What was done

See the commits on the `flaky-tests` branch: the sim and the playtest bots do less work a tick (cached per-layout spots, upgraded configs, grid-based path finding), the serving soak checks without an `expect` per customer per tick, 65 test files that need no DOM run in the node environment, the real-time waits above wait on the actual events (or CPU time), and tests that play whole days share `SIMULATION_TIMEOUT_MS` (`test/unit/simHelpers.ts`, which says why).

## Left open

- **Several full runs at once still overload the machine.** Each run uses every core but one. Three full runs at once, before these changes: 7–9 failed tests and a failed economy suite in each run. After: in each run, only `economySlow.test.ts`'s beforeAll (two 30-day campaigns of the slow pair, about 7.5 s alone, given 120 s) ran out of time. The campaigns spend most of their time matching paint against the catalog (`nearestColors` / `sellsAs`, asked for every can and order item every tick), which a cache per mix could cut. Options for the load itself: cap `maxWorkers` in `vite.config.ts` (e.g. 4: before these changes a lone run measured 62 s with 4 workers against about 45 s with 7), or run the full suite in one worktree at a time. Not done: it slows every lone run for the sake of concurrent ones.
- **Whole-machine stalls.** Failures of tests that take 30–120 ms alone (`musicNet`, `seatSession`, `daysNet`) at 5 s need a 40–150× slowdown, beyond what CPU contention explains: swapping (the machine runs with ~8 GB of swap in use) or the laptop idle-sleeping mid-run (pmset shows idle sleeps) pause every test in flight. Nothing in those tests waits on real time. Seen again later in December 2026 with `AppSeatControls` (0.2 s alone, over 5 s once) while browsers were measuring the 3D store at the same time, at a load of 14 on 8 cores: don't run the two together.
- **Remaining 1 s `findBy…` waits.** `ContinueScreen.test.tsx` waits with `findBy…` / `waitFor` on real work (reading a file, real (de)compression); AppLocalTest's click waits on React. Short work, but still a real-time bound.
- **`AppOnline.test.tsx` runs the lobby on real timers.** `App` has no way to give the online lobby a manual clock (only `seatOptions` for `?seat=` tabs), so its game loop and heartbeats run on real timers while the test only flushes the fake network; a pause of more than the link timeout (6 s) between flushes would drop the link. An `App` prop for the lobby's timers and clock would fix it.
