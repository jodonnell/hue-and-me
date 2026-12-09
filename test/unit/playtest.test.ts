import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  createGame,
  daySchedule,
  secondsToTicks,
  withMachines,
  type Config,
} from '@/src/sim'
import { runBots } from './playtestBot'

/*
 * The playtest pass, as a sim-level smoke test: bots play whole days through the real `tick`
 * (both mark ready, the host confirms, the store opens, after hours, lights out, results) and the
 * full loop inside them (order, can, sheen, mix, lid, hammer, shake, deliver). Day 1 is checked
 * at the Days spec's demand; tuning is checked on a busy day at the 2.10 reference pace (12–16
 * cans in the 4-minute opening, about Task 2's open store): two players are kept busy but don't
 * lose customers, and one player alone can't keep up.
 */

/** Longer than a whole day (countdown, open, after hours, lights out). */
const DAY = secondsToTicks(400)

/**
 * The 2.10 reference for "busy" was 12–16 one-can orders over the 4-minute opening. 8.1: each can
 * now also takes the base station and a short open base shake in the one shaker. 8.5:
 * re-baselined to the base-station game (user's choice): 9–11 cans, what a quick pair serves
 * with one shaker without losing anyone (over seeds 1–8: 9–11 served, none lost, at least 52% of
 * the patience left; at 12–16 they served 9–11 and lost 1–5).
 */
const BUSY: Config = {
  ...CONFIG,
  days: {
    ...CONFIG.days,
    demand: [{ fromDay: 1, cans: { min: 9, max: 11 } }],
  },
}

describe('playtest bots', () => {
  it('play day 1 through to the results, serving everyone the forecast promised', () => {
    const start = createGame(1)
    const report = runBots(start, DAY, { bots: ['p1', 'p2'], untilResults: true })
    const { day } = report.state
    expect(day.phase).toBe('results')
    expect(day.number).toBe(1)
    const due = daySchedule(start.day.seed, 1, start.unlocks)
    expect(report.customersArrived).toBe(due.length)
    expect(report.customersServed).toBe(due.length)
    expect(report.lostInQueue + report.lostWaiting).toBe(0)
    expect(day.stats.cansSold).toBeGreaterThanOrEqual(CONFIG.days.demand[0].cans.min)
    expect(day.stats.cansSold).toBeLessThanOrEqual(CONFIG.days.demand[0].cans.max)
    expect(day.stats).toEqual(report.state.stats)
    expect(report.state.customers).toEqual([])
  })

  it('two players run the full loop and serve every customer of a busy day', () => {
    const report = runBots(
      createGame(1, BUSY),
      DAY,
      { bots: ['p1', 'p2'], untilResults: true },
      BUSY
    )
    expect(report.state.day.phase).toBe('results')
    expect(report.customersServed).toBeGreaterThanOrEqual(BUSY.days.demand[0].cans.min)
    expect(report.lostInQueue + report.lostWaiting).toBe(0)
    expect(report.cansSold).toBe(report.customersServed)
    expect(report.state.day.stats.customersServed).toBe(report.customersServed)
    // Every order took at least the 15 s shake, and none came close to running out of patience.
    expect(Math.min(...report.orderSeconds)).toBeGreaterThan(CONFIG.shakeSeconds)
    expect(Math.min(...report.patienceLeft)).toBeGreaterThan(0.4)
    // Busy: the one shaker runs most of the working day.
    expect(report.shakerBusy).toBeGreaterThan(0.5)
  })

  it('a quick team still finds customers happy, so the top tip can be earned', () => {
    const report = runBots(
      createGame(2, BUSY),
      DAY,
      { bots: ['p1', 'p2'], untilResults: true },
      BUSY
    )
    // 8.1: the base station and the base's shake take the first can past the happy mark
    // (about 36 s at best, 71% of the patience left); 8.5 retunes to bring the top tip back.
    const happy = report.patienceLeft.filter((share) => share >= CONFIG.customers.moods.happy)
    expect(happy.length).toBeGreaterThan(0)
    expect(report.state.day.stats.tips).toBeGreaterThan(0)
  })

  it('serves multi-can orders one can at a time', () => {
    const twoCans: Config = {
      ...BUSY,
      customers: { ...BUSY.customers, orderSize: { min: 2, max: 2 } },
    }
    const report = runBots(
      createGame(3, twoCans),
      DAY,
      { bots: ['p1', 'p2'], untilResults: true },
      twoCans
    )
    expect(report.customersServed).toBeGreaterThanOrEqual(3)
    // Every order is 2 cans but perhaps the day's last (an odd total leaves 1 can for it).
    expect(report.cansSold).toBeGreaterThanOrEqual(2 * report.customersServed - 1)
  })

  it('keeps two players ahead of one, who loses some customers', () => {
    let duoServed = 0
    let duoLost = 0
    let soloServed = 0
    let soloLost = 0
    // Slower, human-like presses: 0.8 s reaction and 0.5 s per mixer key.
    const human = { reactionTicks: 16, panelTicksPerKey: 10, untilResults: true }
    for (const seed of [1, 3]) {
      const duo = runBots(createGame(seed, BUSY), DAY, { bots: ['p1', 'p2'], ...human }, BUSY)
      const solo = runBots(createGame(seed, BUSY), DAY, { bots: ['p1'], ...human }, BUSY)
      duoServed += duo.customersServed
      duoLost += duo.lostInQueue + duo.lostWaiting
      // 8.5: re-baselined to the base-station game (user's choice): at most 3 a run (was none).
      expect(duo.lostInQueue + duo.lostWaiting, `seed ${seed}`).toBeLessThanOrEqual(3)
      soloServed += solo.customersServed
      soloLost += solo.lostInQueue + solo.lostWaiting
      // Whoever was still waiting at lights out counts as lost, in the day's totals too.
      expect(solo.state.day.stats.customersLost).toBe(solo.lostInQueue + solo.lostWaiting)
    }
    // 8.5: re-baselined to the base-station game (user's choice): a pair at human speed loses
    // 0–2 a day over seeds 1–8 (seeds 1 and 3: 2 and 1); fewer than the one player loses.
    expect(duoLost).toBeLessThan(soloLost)
    expect(duoServed).toBeGreaterThan(soloServed)
    expect(soloLost).toBeGreaterThan(0)
    // Bots play whole days: slow when the whole suite runs at once.
  }, 30_000)

  it('still throws paint away with a reaction longer than the confirm window', () => {
    // Customers give up quickly (50 s, about one can's best time with slow presses; 8.5: was 35 s
    // before the base station and the base's shake), so bots are left holding paint nobody wants
    // and must bin it.
    const impatient: Config = {
      ...BUSY,
      customers: { ...BUSY.customers, productionPatienceSeconds: [50, 50, 50, 50] },
    }
    const slow = { reactionTicks: 30, untilResults: true }
    const duo = runBots(createGame(4, impatient), DAY, { bots: ['p1', 'p2'], ...slow }, impatient)
    const solo = runBots(createGame(4, impatient), DAY, { bots: ['p1'], ...slow }, impatient)
    expect(duo.customersServed).toBeGreaterThanOrEqual(solo.customersServed)
    expect(duo.cansThrownAway).toBeGreaterThan(0)
    expect(duo.customersServed).toBeGreaterThan(0)
  })

  it('carry on into the next day once both are ready and the host confirms', () => {
    // Day 1, then day 2's before opening and opening.
    const report = runBots(createGame(5), DAY + secondsToTicks(30), { bots: ['p1', 'p2'] })
    expect(report.state.day.number).toBe(2)
    expect(report.state.day.phase).toBe('open')
    expect(report.state.day.stats.customersServed).toBeLessThan(report.state.stats.customersServed)
  })

  it('use every machine they own: a bought shaker, a second mixer and an auto-lid hammer', () => {
    // 4.7: a busy day with one more of each built behind the desk.
    const start = createGame(2, BUSY)
    const built = withMachines(start.layout, ['shaker', 'autoLidHammer', 'mixer'], BUSY)
    expect(built.dropped).toEqual([])
    const report = runBots(
      { ...start, layout: built.layout },
      DAY,
      { bots: ['p1', 'p2'], untilResults: true },
      BUSY
    )
    expect(report.state.day.phase).toBe('results')
    for (const id of ['shaker-1', 'shaker-2', 'mixer-1', 'mixer-2', 'auto-lid-1']) {
      expect(report.stationUses[id] ?? 0, id).toBeGreaterThan(0)
    }
    expect(report.lostInQueue + report.lostWaiting).toBe(0)
    expect(report.cansSold).toBeGreaterThanOrEqual(BUSY.days.demand[0].cans.min)
  })
})
