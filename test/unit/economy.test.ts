// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { CONFIG, type Config } from '@/src/sim'
import {
  MODEL_SHAKERS,
  demandRows,
  runEconomy,
  saturatedCapacity,
  type EconomyRun,
} from './economySim'

/*
 * The economy simulation's targets (the Days spec), checked with human-speed bots over 20 days
 * (see `economySim.ts` for the equipment model). The full report over more seeds and both bot
 * speeds is `pnpm sim:economy` (`economyReport.test.ts`).
 */

const DAYS = 20
const SEEDS = [1, 2]

let human: EconomyRun[] = []

/** The modelled shakers in use on `day` (1-based) in a run. */
function shakersOn(run: EconomyRun, day: number): number {
  return run.days[day - 1]?.shakers ?? 1
}

describe('the economy simulation', () => {
  beforeAll(() => {
    human = SEEDS.map((seed) => runEconomy({ seed, days: DAYS, speed: 'human' }))
    // A long simulation: give it room when the whole suite runs at once.
  }, 60_000)

  it('plays every day of the campaign with supplies bought between days', () => {
    for (const run of human) {
      expect(run.days.map((d) => d.day)).toEqual(Array.from({ length: DAYS }, (_, i) => i + 1))
      // Never stuck: no supplier credit needed, and paint sold every day.
      expect(run.days.every((d) => d.creditOwed === 0 && d.cansSold > 0)).toBe(true)
      expect(run.state.stats.creditTaken).toBe(0)
    }
  })

  it('affords a second shaker by days 7–9', () => {
    for (const run of human) {
      const [second] = run.shakerBoughtAfterDay
      // Bought at that day's results: affordable then, in use from the next day.
      expect(second).toBeGreaterThanOrEqual(6)
      expect(second).toBeLessThanOrEqual(9)
    }
  })

  it("affords about three shakers' worth of capacity by day 16", () => {
    for (const run of human) {
      expect(run.shakerBoughtAfterDay).toHaveLength(MODEL_SHAKERS - 1)
      expect(run.shakerBoughtAfterDay[MODEL_SHAKERS - 2]).toBeLessThanOrEqual(15)
      expect(shakersOn(run, 16)).toBe(MODEL_SHAKERS)
    }
  })

  it('serves nearly every customer with the equipment the players could have bought', () => {
    for (const run of human) {
      const customers = run.days.reduce((sum, d) => sum + d.customers, 0)
      const lost = run.days.reduce((sum, d) => sum + d.lost, 0)
      expect(lost / customers).toBeLessThanOrEqual(0.05)
      for (const d of run.days) expect(d.lost).toBeLessThanOrEqual(Math.ceil(d.customers / 4))
    }
  })

  it('never lets demand outrun the equipment the players could have', () => {
    // Each demand row's largest day fits in what a pair makes flat out with the shakers they
    // would own (the fewest of either run) on the row's first day.
    for (const row of demandRows(DAYS)) {
      const shakers = Math.min(...human.map((run) => shakersOn(run, row.fromDay)))
      const capacity = saturatedCapacity({
        shakers,
        day: row.fromDay,
        speed: 'human',
        seeds: [1],
      })
      expect(row.max, `day ${row.fromDay}, ${shakers} shaker(s)`).toBeLessThanOrEqual(capacity.cans)
    }
  })

  it('rates well-played early days gold, and slower, sloppier play mostly silver', () => {
    // 4.4: human-speed bots (0.8 s reactions) serve everyone quickly; slow bots (1.5 s) serve
    // everyone too on days 1–6 but later in their patience.
    const early = (runs: EconomyRun[]) => runs.flatMap((run) => run.days.slice(0, 6))
    const slow = SEEDS.map((seed) => runEconomy({ seed, days: 6, speed: 'slow' }))
    const humanDays = early(human)
    const slowDays = early(slow)
    const gold = (days: { rating: string | null }[]) =>
      days.filter((d) => d.rating === 'gold').length
    expect(gold(humanDays)).toBeGreaterThanOrEqual(Math.ceil(humanDays.length * 0.75))
    expect(gold(slowDays)).toBeLessThanOrEqual(Math.floor(slowDays.length / 4))
    // Slow play that serves everyone still earns at least silver.
    for (const d of slowDays) {
      if (d.lost === 0) expect(d.rating === 'silver' || d.rating === 'gold').toBe(true)
    }
  })

  it('gets a stuck campaign going again with the supplier credit', () => {
    const broke: Config = { ...CONFIG, debug: { ...CONFIG.debug, startBroke: true } }
    const run = runEconomy({ seed: 3, days: 4, speed: 'human', equipment: false }, broke)
    expect(run.state.stats.creditTaken).toBeGreaterThan(0)
    expect(run.days.every((d) => d.cansSold > 0)).toBe(true)
    // Repaid from sales, and trading normally again.
    expect(run.state.creditOwed).toBe(0)
    expect(run.state.cash).toBeGreaterThan(0)
  })
})
