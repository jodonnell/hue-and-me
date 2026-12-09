// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { runEconomy, type EconomyRun } from './economySim'

/*
 * The economy simulation's targets for a slow, sloppy pair (5.6): bots with 1.5 s reactions that
 * slip pouring on 6% of canisters (`BOT_SPEEDS.slow`), over 30 days. Such a pair makes about 14–17
 * cans a day against the middle and late game's 18–22, so it falls behind from about day 13
 * (losing about a third of its customers; see the build plan's 5.6 decisions), but the game must
 * stay playable for it: never broke, still buying machines, and a medal on most late days. In
 * its own file so it runs beside `economy.test.ts`.
 */

const DAYS = 30
const SEEDS = [1, 2]

let slow: EconomyRun[] = []

describe('the economy simulation with a slow pair', () => {
  beforeAll(() => {
    slow = SEEDS.map((seed) => runEconomy({ seed, days: DAYS, speed: 'slow' }))
  }, 60_000)

  it('is never stuck: no supplier credit, paint sold and cash left every day', () => {
    for (const run of slow) {
      expect(run.days).toHaveLength(DAYS)
      expect(run.state.stats.creditTaken).toBe(0)
      for (const d of run.days) {
        expect(d.cansSold, `day ${d.day}`).toBeGreaterThan(0)
        expect(d.cashAfterSupplies, `day ${d.day}`).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('still affords the second and third shakers and machines past them', () => {
    for (const run of slow) {
      expect(run.shakerBoughtAfterDay[0]).toBeLessThanOrEqual(9)
      // 7.2: 16 → 17 (seed 1 buys it after day 17, 16 with only full cans ordered). Small cans
      // have tighter tolerances, and this pair's slips are whole tenths of an ounce whatever the
      // can, so it spoils more of them: over seeds 1–6 it loses 22% of its customers instead of
      // 20%, and saves up more slowly. 7.3's lower prices for small cans won't fix that.
      expect(run.shakerBoughtAfterDay[1]).toBeLessThanOrEqual(17)
      const bought = run.days.flatMap((d) => d.bought)
      // 5.10: the warehouse comes with the store; the cash goes on machines beyond shakers.
      expect(bought).not.toContain('warehouse')
      expect(bought.some((b) => b !== 'shaker')).toBe(true)
    }
  })

  it('loses few early customers, and earns a medal on most later days', () => {
    for (const run of slow) {
      // Days 1–6: at most two customers lost a day.
      for (const d of run.days.slice(0, 6)) expect(d.lost, `day ${d.day}`).toBeLessThanOrEqual(2)
      // Days 13–30: bronze (60% served) or better on at least half the days in each stretch.
      for (const [from, to] of [
        [13, 20],
        [21, 30],
      ]) {
        const days = run.days.filter((d) => d.day >= from && d.day <= to)
        const medals = days.filter((d) => d.rating !== null).length
        expect(medals, `days ${from}–${to}`).toBeGreaterThanOrEqual(Math.ceil(days.length / 2))
      }
    }
  })
})
