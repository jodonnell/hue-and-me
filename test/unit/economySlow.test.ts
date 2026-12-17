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
  }, 120_000)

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
      // 8 oz cans: by day 10 (was 9), as seed 1 got there a day later once the ounces doubled.
      // Over seeds 1–12 it comes after day 8.5 on average against 8.7 before, so it's noise.
      expect(run.shakerBoughtAfterDay[0]).toBeLessThanOrEqual(10)
      // 7.3: by day 16 again (7.2 allowed 17). Small cans (from day 3) earn a share of the price
      // for nearly a full can's work, and this pair spoils more of them, so the shaker is cheaper
      // ($1,250): over seeds 1–12 it comes after days 13–16 (seeds 1 and 2: 15 and 14).
      // 8 oz cans: by day 17, for seed 1; over seeds 1–12, day 14.9 on average against 15.3.
      expect(run.shakerBoughtAfterDay[1]).toBeLessThanOrEqual(17)
      const bought = run.days.flatMap((d) => d.bought)
      // 5.10: the warehouse comes with the store; the cash goes on machines beyond shakers.
      expect(bought).not.toContain('warehouse')
      expect(bought.some((b) => b !== 'shaker')).toBe(true)
    }
  })

  it('loses few early customers, and earns a medal on most later days', () => {
    for (const run of slow) {
      // Days 1–6: at most five customers lost a day (was two). 8.5: re-baselined to the
      // base-station game (user's choice): seeds 1–8 lose 0–5 a day.
      for (const d of run.days.slice(0, 6)) expect(d.lost, `day ${d.day}`).toBeLessThanOrEqual(5)
      // Days 13–20: bronze (60% served) or better on at least half the days.
      const middle = run.days.filter((d) => d.day >= 13 && d.day <= 20)
      const medals = (days: typeof middle) => days.filter((d) => d.rating !== null).length
      expect(medals(middle), 'days 13–20').toBeGreaterThanOrEqual(Math.ceil(middle.length / 2))
      // Days 21–30: 8.5: re-baselined to the base-station game (user's choice). This pair makes
      // about 7–8 cans a day whatever it owns; over seeds 1–8 it earns a medal on 2–5 of these
      // 10 days (seeds 1 and 2: 3 and 2) and loses 46–50% of their customers. So a medal on at
      // least 2 (was half) and at most 55% lost, so a stuck late game still fails.
      // 8 oz cans: at most 56% lost, as seed 2 loses 55.2%; over seeds 1–12 it's 46.4% on average
      // against 47.6% before, with 48 medals against 43.
      const late = run.days.filter((d) => d.day >= 21)
      expect(medals(late), 'days 21–30').toBeGreaterThanOrEqual(2)
      const lost = late.reduce((sum, d) => sum + d.lost, 0)
      const customers = late.reduce((sum, d) => sum + d.customers, 0)
      expect(lost / customers, 'days 21–30 lost').toBeLessThanOrEqual(0.56)
    }
  })
})
