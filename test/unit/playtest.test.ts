import { describe, expect, it } from 'vitest'
import { CONFIG, createGame, secondsToTicks, type Config } from '@/src/sim'
import { runBots } from './playtestBot'

/*
 * The 2.10 playtest pass, as a sim-level smoke test: bots play the whole loop (order, can,
 * sheen, mix, lid, hammer, shake, deliver) through the real `tick`, and the open store's tuning
 * (arrival rate, patience) is checked against the targets in the plan's "Decisions made": two
 * players are kept busy but don't lose customers, and one player alone can't keep up.
 */

const THREE_MINUTES = secondsToTicks(180)
const SIX_MINUTES = secondsToTicks(360)

describe('playtest bots', () => {
  it('two players run the full loop and serve every customer in a three-minute opening', () => {
    const report = runBots(createGame(1), THREE_MINUTES, { bots: ['p1', 'p2'] })
    expect(report.customersServed).toBeGreaterThanOrEqual(7)
    expect(report.lostInQueue + report.lostWaiting).toBe(0)
    expect(report.cansSold).toBe(report.customersServed)
    expect(report.state.stats.customersServed).toBe(report.customersServed)
    // Every order took at least the 15 s shake, and none came close to running out of patience.
    expect(Math.min(...report.orderSeconds)).toBeGreaterThan(CONFIG.shakeSeconds)
    expect(Math.min(...report.patienceLeft)).toBeGreaterThan(0.4)
    // Busy: the one shaker runs most of the time.
    expect(report.shakerBusy).toBeGreaterThan(0.55)
  })

  it('a quick team still finds customers happy, so the top tip can be earned', () => {
    const report = runBots(createGame(2), THREE_MINUTES, { bots: ['p1', 'p2'] })
    const happy = report.patienceLeft.filter((share) => share >= CONFIG.customers.moods.happy)
    expect(happy.length).toBeGreaterThan(0)
    expect(report.state.stats.tips).toBeGreaterThan(0)
  })

  it('serves multi-can orders one can at a time', () => {
    const twoCans: Config = {
      ...CONFIG,
      customers: { ...CONFIG.customers, orderSize: { min: 2, max: 2 } },
    }
    const report = runBots(createGame(3, twoCans), THREE_MINUTES, { bots: ['p1', 'p2'] }, twoCans)
    expect(report.customersServed).toBeGreaterThanOrEqual(3)
    expect(report.cansSold).toBeGreaterThanOrEqual(2 * report.customersServed)
  })

  it('keeps two players ahead of one, who loses some customers', () => {
    let duoServed = 0
    let duoLost = 0
    let soloServed = 0
    let soloLost = 0
    // Slower, human-like presses: 0.8 s reaction and 0.5 s per mixer key.
    const human = { reactionTicks: 16, panelTicksPerKey: 10 }
    for (const seed of [1, 2, 3]) {
      const duo = runBots(createGame(seed), SIX_MINUTES, { bots: ['p1', 'p2'], ...human })
      const solo = runBots(createGame(seed), SIX_MINUTES, { bots: ['p1'], ...human })
      duoServed += duo.customersServed
      duoLost += duo.lostInQueue + duo.lostWaiting
      soloServed += solo.customersServed
      soloLost += solo.lostInQueue + solo.lostWaiting
    }
    expect(duoLost).toBe(0)
    expect(duoServed).toBeGreaterThan(soloServed)
    expect(soloLost).toBeGreaterThan(0)
  })

  it('still throws paint away with a reaction longer than the confirm window', () => {
    // Customers give up quickly (35 s, about one can's best time with slow presses), so bots are
    // left holding paint nobody wants and must bin it.
    const impatient: Config = {
      ...CONFIG,
      customers: { ...CONFIG.customers, productionPatienceSeconds: [35, 35, 35, 35] },
    }
    const slow = { reactionTicks: 30 }
    const duo = runBots(
      createGame(4, impatient),
      SIX_MINUTES,
      { bots: ['p1', 'p2'], ...slow },
      impatient
    )
    const solo = runBots(
      createGame(4, impatient),
      SIX_MINUTES,
      { bots: ['p1'], ...slow },
      impatient
    )
    expect(duo.customersServed).toBeGreaterThanOrEqual(solo.customersServed)
    expect(duo.cansThrownAway).toBeGreaterThan(0)
    expect(duo.customersServed).toBeGreaterThan(0)
  })
})
