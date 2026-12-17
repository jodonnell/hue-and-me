import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  captureCampaign,
  addLobbyPlayer,
  confirmDay,
  createGame,
  campaignUnlocks,
  createGameFromCampaign,
  createLobbyAs,
  dayDemand,
  dayStep,
  daySchedule,
  finishedCanContents,
  materialCost,
  mixedBaseContents,
  toOunces,
  findFocus,
  openStore,
  openTicks,
  orderSizes,
  secondsToTicks,
  setDayReady,
  shakeTicks,
  spawnCustomer,
  tick,
  zeroStats,
  type Config,
  type Customer,
  type DayStep,
  type GameState,
  type TickInputs,
} from '@/src/sim'
import { testCan } from './simHelpers'

/** What a campaign that has sold plenty has unlocked by `day`. */
function unlockedOn(day: number) {
  return campaignUnlocks(day, { ...zeroStats(), sales: 100_000, spentOnCans: 100_000 })
}

/** A short day so tests run quickly: 10 s open, 5 s after hours, 3 s lights out. */
const SHORT: Config = {
  ...CONFIG,
  days: { ...CONFIG.days, openSeconds: 10, afterHoursSeconds: 5, lightsOutSeconds: 3 },
  customers: { ...CONFIG.customers, arrivals: false },
}
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

function run(state: GameState, ticks: number, config: Config = SHORT, inputs: TickInputs = {}) {
  let s = state
  for (let i = 0; i < ticks; i++) s = tick(s, inputs, config)
  return s
}

const ready = (state: GameState, config: Config = SHORT) =>
  tick(
    state,
    {
      p1: { moveX: 0, moveY: 0, action: 'dayReady', ready: true, readyFor: dayStep(state.day)! },
      p2: { moveX: 0, moveY: 0, action: 'dayReady', ready: true, readyFor: dayStep(state.day)! },
    },
    config
  )

function confirmed(state: GameState, config: Config = SHORT): GameState {
  const result = confirmDay(state, config)
  if (!result.ok) throw new Error(result.reason)
  return result.value
}

/** Runs until the day reaches `phase` (at most `limit` ticks). */
function runUntil(
  state: GameState,
  phase: GameState['day']['phase'],
  config = SHORT,
  limit = 5000
) {
  let s = state
  for (let i = 0; i < limit && s.day.phase !== phase; i++) s = tick(s, {}, config)
  expect(s.day.phase).toBe(phase)
  return s
}

/** A customer waiting for order `orderNumber` at a wait spot. */
function waiting(id: number, orderNumber: number, patch: Partial<Customer> = {}): Customer {
  return {
    id: `customer-${id}`,
    look: 0,
    x: center(4 + id),
    y: center(9),
    tile: { x: 4 + id, y: 9 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 1000,
    patienceTotal: 1000,
    ordering: null,
    orderNumber,
    waitSpot: { x: 4 + id, y: 9 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
    ...patch,
  }
}

describe('day phases', () => {
  it('starts day 1 before opening, with nobody ready and no timer', () => {
    const game = createGame(3)
    expect(game.day).toMatchObject({
      number: 1,
      phase: 'beforeOpening',
      ticksLeft: null,
      ready: [],
      arrivals: [],
    })
  })

  it('takes ready marks from both players, and only opens once both are and the host confirms', () => {
    let s = createGame(3, SHORT)
    expect(confirmDay(s, SHORT)).toEqual({ ok: false, reason: 'Both players must be ready.' })
    s = tick(
      s,
      { p2: { moveX: 0, moveY: 0, action: 'dayReady', ready: true, readyFor: dayStep(s.day)! } },
      SHORT
    )
    expect(s.day.ready).toEqual(['p2'])
    expect(confirmDay(s, SHORT).ok).toBe(false)
    s = tick(
      s,
      { p1: { moveX: 0, moveY: 0, action: 'dayReady', ready: true, readyFor: dayStep(s.day)! } },
      SHORT
    )
    expect(s.day.ready).toEqual(['p1', 'p2'])
    // Taking a mark back off.
    const undone = tick(
      s,
      { p2: { moveX: 0, moveY: 0, action: 'dayReady', ready: false, readyFor: dayStep(s.day)! } },
      SHORT
    )
    expect(undone.day.ready).toEqual(['p1'])
    // Nothing happens on its own while waiting for the host.
    expect(run(s, 200).day.phase).toBe('beforeOpening')
    s = confirmed(s)
    expect(s.day.ticksLeft).toBe(secondsToTicks(SHORT.days.countdownSeconds))
    expect(s.day.ready).toEqual([])
    // Ready marks mean nothing during the countdown, and it can't be confirmed again.
    expect(ready(s).day.ready).toEqual([])
    expect(confirmDay(s, SHORT)).toEqual({ ok: false, reason: 'The store is about to open.' })
    s = run(s, secondsToTicks(SHORT.days.countdownSeconds) - 1)
    expect(s.day.phase).toBe('beforeOpening')
    s = tick(s, {}, SHORT)
    expect(s.day.phase).toBe('open')
    expect(s.day.ticksLeft).toBe(openTicks(SHORT))
  })

  it('ignores ready marks made for another step, or while the day is under way', () => {
    const mark = (state: GameState, readyFor?: DayStep | null, ready = true) =>
      tick(
        state,
        {
          p1: { moveX: 0, moveY: 0, action: 'dayReady', ready, ...(readyFor ? { readyFor } : {}) },
        },
        SHORT
      )
    const start = createGame(3, SHORT)
    expect(dayStep(start.day)).toEqual({ day: 1, step: 'open' })
    // No step, the wrong day, or the wrong step: ignored.
    expect(mark(start).day.ready).toEqual([])
    expect(mark(start, { day: 2, step: 'open' }).day.ready).toEqual([])
    expect(mark(start, { day: 1, step: 'next' }).day.ready).toEqual([])
    expect(mark(start, { day: 1, step: 'open' }).day.ready).toEqual(['p1'])
    // During the countdown, open, after hours and lights out there is no step to be ready for.
    const counting = confirmed(ready(start))
    expect(dayStep(counting.day)).toBeNull()
    expect(mark(counting, { day: 1, step: 'open' }).day.ready).toEqual([])
    let s = runUntil(counting, 'open')
    for (const phase of ['open', 'afterHours', 'lightsOut'] as const) {
      s = runUntil(s, phase)
      for (const step of ['open', 'next'] as const) {
        expect(mark(s, { day: 1, step }).day.ready).toEqual([])
      }
    }
    // At the results, only a mark for going on from day 1 counts; one from before opening
    // (a late press) doesn't.
    const results = runUntil(s, 'results')
    expect(dayStep(results.day)).toEqual({ day: 1, step: 'next' })
    expect(mark(results, { day: 1, step: 'open' }).day.ready).toEqual([])
    const marked = mark(results, { day: 1, step: 'next' })
    expect(marked.day.ready).toEqual(['p1'])
    // A late "next" press from day 1 doesn't count on day 2.
    const day2 = confirmed(ready(marked))
    expect(mark(day2, { day: 1, step: 'next' }).day.ready).toEqual([])
    expect(
      mark(mark(marked, { day: 1, step: 'next' }, false), { day: 1, step: 'next' }).day.ready
    ).toEqual(['p1'])
  })

  it('opens at once with no countdown configured', () => {
    const now: Config = { ...SHORT, days: { ...SHORT.days, countdownSeconds: 0 } }
    expect(confirmed(ready(createGame(3, now), now), now).day.phase).toBe('open')
  })

  it('runs open, after hours, lights out and results, then on to the next day', () => {
    let s = runUntil(confirmed(ready(createGame(3, SHORT))), 'open')
    s = run(s, openTicks(SHORT) - 1)
    expect(s.day.phase).toBe('open')
    s = tick(s, {}, SHORT)
    expect(s.day.phase).toBe('afterHours')
    expect(s.day.ticksLeft).toBe(secondsToTicks(SHORT.days.afterHoursSeconds))
    s = run(s, secondsToTicks(SHORT.days.afterHoursSeconds))
    expect(s.day.phase).toBe('lightsOut')
    // Nobody inside, so the results show straight away.
    s = tick(s, {}, SHORT)
    expect(s.day).toMatchObject({ phase: 'results', ticksLeft: null, ready: [] })
    expect(confirmDay(s, SHORT).ok).toBe(false)
    s = confirmed(ready(s))
    expect(s.day).toMatchObject({ number: 2, phase: 'beforeOpening', ticksLeft: null, ready: [] })
  })

  it("keeps the day's totals apart from the lifetime ones, starting each day at zero", () => {
    let s = runUntil(confirmed(ready(createGame(3, SHORT))), 'open')
    const before = { ...s.stats, cansSold: 4, sales: 100 }
    s = { ...s, stats: before }
    s = runUntil(s, 'results')
    expect(s.stats).toEqual(before)
    expect(s.day.stats).toEqual(zeroStats())
  })

  it('never lets anyone work outside working hours; walking is fine', () => {
    let s = createGame(3, SHORT)
    // p1 spawns at (5,5); walk to the can supply's working tile and press interact.
    s = { ...s, players: s.players.map((p) => (p.id === 'p1' ? { ...p, x: 1500, y: 2400 } : p)) }
    expect(findFocus(s, 'p1', SHORT)).toBeNull()
    const pressed = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, SHORT)
    expect(pressed.cans).toEqual([])
    expect(pressed.stock).toEqual(s.stock)
    const walked = tick(s, { p1: { moveX: 1, moveY: 0 } }, SHORT)
    expect(walked.players[0].x).toBeGreaterThan(s.players[0].x)
    const open = runUntil(confirmed(ready(s)), 'open')
    expect(findFocus(open, 'p1', SHORT)).toMatchObject({ action: 'takeCan' })
  })
})

describe("the day's customers", () => {
  it('fall in the demand range, in cans, the same for the same seed and day', () => {
    for (let day = 1; day <= 25; day++) {
      const demand = dayDemand(day)
      for (const seed of [1, 99, 12345]) {
        const schedule = daySchedule(seed, day, unlockedOn(day))
        const cans = schedule.reduce((sum, a) => sum + a.cans, 0)
        expect(cans).toBeGreaterThanOrEqual(demand.cans.min)
        expect(cans).toBeLessThanOrEqual(demand.cans.max)
        expect(daySchedule(seed, day, unlockedOn(day))).toEqual(schedule)
        for (const arrival of schedule) {
          expect(arrival.cans).toBeLessThanOrEqual(orderSizes(unlockedOn(day)).max)
        }
      }
    }
    const one = unlockedOn(4)
    expect(daySchedule(1, 4, one)).not.toEqual(daySchedule(2, 4, one))
    expect(daySchedule(1, 4, one)).not.toEqual(
      daySchedule(1, 5, one).slice(0, daySchedule(1, 4, one).length)
    )
  })

  it('order one can at a time until day 5, up to 2 from day 5 and up to 3 from day 10', () => {
    expect(orderSizes(unlockedOn(1))).toEqual({ min: 1, max: 1 })
    expect(orderSizes(unlockedOn(4))).toEqual({ min: 1, max: 1 })
    expect(orderSizes(unlockedOn(5))).toEqual({ min: 1, max: 2 })
    expect(orderSizes(unlockedOn(10))).toEqual({ min: 1, max: 3 })
    const forced: Config = {
      ...CONFIG,
      customers: { ...CONFIG.customers, orderSize: { min: 2, max: 2 } },
    }
    expect(orderSizes(unlockedOn(1), forced)).toEqual({ min: 2, max: 2 })
    // A day's schedule holds orders of the sizes unlocked.
    const sizes = daySchedule(7, 12, unlockedOn(12)).map((a) => a.cans)
    expect(Math.max(...sizes)).toBe(3)
    expect(Math.max(...daySchedule(7, 12, unlockedOn(1)).map((a) => a.cans))).toBe(1)
    // The configured cap on a day's cans holds whatever the table says.
    const capped: Config = { ...CONFIG, days: { ...CONFIG.days, maxDayCans: 10 } }
    expect(dayDemand(25, capped).cans).toEqual({ min: 10, max: 10 })
  })

  it('are spread over the open period, one per slot, never after closing', () => {
    const open = openTicks()
    for (const seed of [3, 4, 5]) {
      const schedule = daySchedule(seed, 21, unlockedOn(21))
      const span = Math.floor(open * CONFIG.days.arrivalShare)
      for (let i = 0; i < schedule.length; i++) {
        expect(schedule[i].tick).toBeLessThan(span)
        if (i > 0) expect(schedule[i].tick).toBeGreaterThanOrEqual(schedule[i - 1].tick)
      }
      expect(schedule[0].tick).toBeGreaterThanOrEqual(0)
      // The last comes in the last part of the spread, not all at the start.
      expect(schedule.at(-1)!.tick).toBeGreaterThan(span / 2)
    }
  })

  it('start within seconds of opening, then come every so often, with no long gaps', () => {
    const open = openTicks()
    const span = Math.floor(open * CONFIG.days.arrivalShare)
    for (const day of [1, 2, 5, 12, 21]) {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const schedule = daySchedule(seed, day, unlockedOn(day))
        // The first customer comes a few seconds after opening, on every day.
        expect(schedule[0].tick).toBe(secondsToTicks(CONFIG.days.firstArrivalSeconds))
        expect(schedule[0].tick).toBeLessThanOrEqual(secondsToTicks(5))
        // The rest come in the middle of their slots: never two slots apart (after the first,
        // who comes at the start of theirs), and less than that from then on.
        const slot = (span - schedule[0].tick) / schedule.length
        for (let i = 1; i < schedule.length; i++) {
          const gap = schedule[i].tick - schedule[i - 1].tick
          const most = i === 1 ? 2 * slot : slot * (1 + CONFIG.days.arrivalJitter) + 1
          expect(gap).toBeLessThanOrEqual(most)
        }
      }
    }
  })

  it('keep days 1–2 busy: about double the first demand table, a customer every ~30 s', () => {
    // 4.4: the first playtest found days 1–2 (3–5 cans) far too quiet. 5.10: a little fewer
    // customers (8–10 cans), since fetching cases and cartridges from the warehouse keeps the
    // pair busy between them. 8.5: re-baselined to the base-station game (user's choice): 7–8
    // cans, about what one shaker makes with each can's base too; customers 29–32 s apart over
    // seeds 1–3 (was at most 30 s).
    for (const day of [1, 2]) {
      const { cans } = dayDemand(day)
      expect(cans.min).toBeGreaterThanOrEqual(6)
      // 8.5: re-baselined to the base-station game (user's choice): was at least 9.
      expect(cans.max).toBeGreaterThanOrEqual(8)
      for (const seed of [1, 2, 3]) {
        const schedule = daySchedule(seed, day, unlockedOn(day))
        const seconds = (schedule.at(-1)!.tick - schedule[0].tick) / CONFIG.tickRate
        // 8.5: re-baselined to the base-station game (user's choice): was at most 30 s.
        expect(seconds / (schedule.length - 1)).toBeLessThanOrEqual(34)
      }
    }
    // Demand grows over the campaign. 8.5: re-baselined to the base-station game (user's
    // choice): a row may dip by a can at most (days 5–6, when two-can orders start, and days
    // 16–20), but is never quieter than the row before the one it follows, and the last row is
    // the busiest (was: every row at least the one before).
    const rows = CONFIG.days.demand
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].cans.min).toBeGreaterThanOrEqual(rows[i - 1].cans.min - 1)
      expect(rows[i].cans.max).toBeGreaterThanOrEqual(rows[i - 1].cans.max - 1)
      if (i >= 2) {
        expect(rows[i].cans.min).toBeGreaterThanOrEqual(rows[i - 2].cans.min)
        expect(rows[i].cans.max).toBeGreaterThanOrEqual(rows[i - 2].cans.max)
      }
    }
    const last = rows.at(-1)!.cans
    expect(rows.every((r) => r.cans.max <= last.max && r.cans.min <= last.min)).toBe(true)
  })

  it('arrive only while the store is open; any not in by closing time never come', () => {
    // Few enough customers that all fit in the store during a short day.
    const arriving: Config = {
      ...SHORT,
      days: { ...SHORT.days, demand: [{ fromDay: 1, cans: { min: 3, max: 3 } }] },
      customers: { ...SHORT.customers, arrivals: true },
    }
    let s = createGame(8, arriving)
    s = run(s, 400, arriving)
    expect(s.customers).toEqual([])
    s = runUntil(confirmed(ready(s, arriving), arriving), 'open', arriving)
    expect(s.day.arrivals.length).toBeGreaterThan(0)
    expect(s.day.arrivals.every((a) => a.tick < s.tick + openTicks(arriving))).toBe(true)
    // Block the entrance so nobody can come in, and let the doors close.
    const blocked = {
      ...s,
      players: s.players.map((p, i) => ({ ...p, x: center(6 + i), y: center(12) })),
    }
    const closed = runUntil(blocked, 'afterHours', arriving)
    expect(closed.customers).toEqual([])
    expect(closed.day.arrivals).toEqual([])
    expect(spawnCustomer(closed, arriving)).toEqual({ ok: false, reason: 'The store is closed.' })
    // Unblocked, they come during the day.
    const visited = runUntil(s, 'afterHours', arriving)
    expect(visited.nextCustomerId - 1).toBe(s.day.arrivals.length)
  })
})

describe('lights out', () => {
  /**
   * After hours, a second before lights out, with: a customer queueing (no order), one waiting
   * for order 1 walking up to a collection spot with its can set aside in the pickup area, one waiting for
   * order 2 whose can p2 carries as a bundle, and one leaving happy.
   */
  function lateState(): GameState {
    const s = runUntil(confirmed(ready(createGame(3, SHORT))), 'afterHours')
    const set = (id: string, order: number) => ({
      ...testCan(
        id,
        id === 'can-1'
          ? { kind: 'slot', stationId: 'pickup-area', slot: 0 }
          : { kind: 'player', playerId: 'p2' },
        { ...finishedCanContents('WHT-01', 'matte'), state: 'ready' }
      ),
      assignment: { order, item: 0 },
    })
    return {
      ...s,
      day: { ...s.day, ticksLeft: 1 },
      customers: [
        {
          ...waiting(1, 0),
          phase: 'queueing',
          orderNumber: null,
          waitSpot: null,
          tile: { x: 1, y: 8 },
          x: center(1),
          y: center(8),
        },
        // Walking up to the pickup area's spot (not there yet, so not collecting).
        waiting(2, 1, { collectSpot: { x: 3, y: 7 } }),
        waiting(3, 2),
        { ...waiting(4, 3), phase: 'leaving', exit: 'happy', waitSpot: null, orderNumber: null },
      ],
      orders: [1, 2].map((number) => ({
        number,
        customerId: `customer-${number + 1}`,
        items: [
          { color: 'WHT-01', sheen: 'matte' as const, amount: 400, status: 'ready' as const },
        ],
        placedTick: 0,
        status: 'open' as const,
        claims: [],
        takenBy: null,
      })),
      cans: [set('can-1', 1), set('can-2', 2)],
      nextCanId: 3,
      nextCustomerId: 5,
      nextOrderNumber: 3,
    }
  }

  it('sends every unserved customer home as lost, reverting their set-aside cans', () => {
    const start = lateState()
    const out = tick(start, {}, SHORT)
    expect(out.day.phase).toBe('lightsOut')
    expect(out.customers.map((c) => [c.id, c.phase, c.exit, c.collectSpot])).toEqual([
      ['customer-1', 'leaving', 'angry', null],
      ['customer-2', 'leaving', 'angry', null],
      ['customer-3', 'leaving', 'angry', null],
      ['customer-4', 'leaving', 'happy', null],
    ])
    expect(out.orders).toEqual([])
    // The cans become plain finished paint where they are: no cans lost or made.
    expect(out.cans.map((c) => [c.id, c.state, c.assignment, c.location.kind])).toEqual([
      ['can-1', 'finished', null, 'slot'],
      ['can-2', 'finished', null, 'player'],
    ])
    expect(out.stats.customersLost).toBe(start.stats.customersLost + 3)
    expect(out.day.stats.customersLost).toBe(start.day.stats.customersLost + 3)
    expect(out.cash).toBe(start.cash)
    expect(findFocus(out, 'p2', SHORT)).toBeNull()
  })

  it('shows the results once everyone has walked out, or when its time is up', () => {
    const out = tick(lateState(), {}, SHORT)
    const results = runUntil(out, 'results')
    expect(results.customers).toEqual([])
    // With a very short lights out the stragglers are simply gone.
    const quick: Config = { ...SHORT, days: { ...SHORT.days, lightsOutSeconds: 0.05 } }
    const cut = tick(tick(lateState(), {}, quick), {}, quick)
    expect(cut.day.phase).toBe('results')
    expect(cut.customers).toEqual([])
    expect(cut.stats.customersLost).toBe(lateState().stats.customersLost + 3)
  })

  it('never leaves a can set aside for an order into the results', () => {
    const late = runUntil(tick(lateState(), {}, SHORT), 'lightsOut')
    // Even a can still marked for an order (which lights out should already have undone).
    const stray = {
      ...late,
      cans: late.cans.map((c) => ({
        ...c,
        state: 'ready' as const,
        assignment: { order: 9, item: 0 },
      })),
    }
    const results = runUntil(stray, 'results')
    expect(results.orders).toEqual([])
    expect(results.cans.map((c) => [c.id, c.state, c.assignment])).toEqual([
      ['can-1', 'finished', null],
      ['can-2', 'finished', null],
    ])
  })

  it('lets go of a player at the mixer panel', () => {
    let s = runUntil(confirmed(ready(createGame(3, SHORT))), 'afterHours')
    s = {
      ...s,
      day: { ...s.day, ticksLeft: 1 },
      cans: [testCan('can-1', { kind: 'slot', stationId: 'mixer-1', slot: 0 }, { sheen: 'matte' })],
      nextCanId: 2,
      players: s.players.map((p) =>
        p.id === 'p1'
          ? {
              ...p,
              x: 4500,
              y: 2400,
              mixerLock: {
                stationId: 'mixer-1',
                slot: 0,
                canId: 'can-1',
                pouring: null,
                flow: null,
              },
            }
          : p
      ),
    }
    const out = tick(s, {}, SHORT)
    expect(out.players[0].mixerLock).toBeNull()
  })
})

describe('machines across days', () => {
  it('hold a shaking can (and a can left in the mixer) through the night and carry on the next day', () => {
    let s = runUntil(confirmed(ready(createGame(3, SHORT))), 'afterHours')
    const shaking = testCan(
      'can-1',
      { kind: 'slot', stationId: 'shaker-1', slot: 0 },
      { ...finishedCanContents('WHT-01', 'matte'), state: 'shaking', shakeTicks: 100 }
    )
    const mixing = testCan(
      'can-2',
      { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      { ...mixedBaseContents('matte'), state: 'mixing', ounces: toOunces({ white: 1.3 }) }
    )
    s = {
      ...s,
      day: { ...s.day, ticksLeft: 1 },
      cans: [shaking, { ...mixing, cost: materialCost(mixing) }],
      nextCanId: 3,
    }
    s = tick(s, {}, SHORT)
    expect(s.day.phase).toBe('lightsOut')
    const night = runUntil(s, 'results')
    const held = run(night, 500)
    // Nothing moved on overnight.
    expect(held.cans.find((c) => c.id === 'can-1')?.shakeTicks).toBe(101)
    expect(held.cans.find((c) => c.id === 'can-2')?.ounces.white).toBe(130)
    // The next day: the shaker finishes what was left; the mixer's can waits as it was.
    const nextDay = runUntil(confirmed(ready(confirmed(ready(held)))), 'open')
    const later = run(nextDay, shakeTicks(SHORT))
    const can1 = later.cans.find((c) => c.id === 'can-1')!
    expect(can1.shakeTicks).toBe(shakeTicks(SHORT))
    expect(later.cans.find((c) => c.id === 'can-2')?.ounces.white).toBe(130)
  })
})

describe('days in campaigns', () => {
  const lobby = () => addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')

  it('continue the same day when saved during it, and the next one when saved after it', () => {
    let s: GameState = { ...createGame(3, SHORT), day: { ...createGame(3).day, number: 4 } }
    expect(captureCampaign(s, lobby())?.day).toBe(4)
    s = runUntil(confirmed(ready(s)), 'open')
    expect(captureCampaign(s, lobby())?.day).toBe(4)
    s = runUntil(s, 'results')
    expect(captureCampaign(s, lobby())?.day).toBe(5)
    const restored = createGameFromCampaign(9, captureCampaign(s, lobby())!)
    expect(restored.day).toMatchObject({ number: 5, phase: 'beforeOpening', ticksLeft: null })
  })

  it('start on the configured day (the dev `&day=` shortcut)', () => {
    const later: Config = { ...CONFIG, debug: { ...CONFIG.debug, startDay: 12 } }
    expect(createGame(1, later).day.number).toBe(12)
    expect(openStore(createGame(1, later), later).day.arrivals.length).toBeGreaterThan(0)
  })

  it('refuse ready marks from a player who is not in the game', () => {
    const s = createGame(1)
    expect(setDayReady({ ...s, players: s.players.slice(0, 1) }, 'p2', true).day.ready).toEqual([])
  })
})
