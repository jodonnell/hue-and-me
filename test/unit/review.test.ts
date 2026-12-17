import { describe, expect, it } from 'vitest'
import { parseSave, SAVE_FORMAT_VERSION } from '@/src/save'
import {
  CONFIG,
  addLobbyPlayer,
  applyReview,
  baseShakeTicks,
  captureCampaign,
  confirmDay,
  createGame,
  createGameFromCampaign,
  createLobbyAs,
  dayRating,
  dayResults,
  dayStep,
  defaultDiscards,
  emptyMixerCan,
  finishedCanContents,
  handOver,
  isCompletedPaint,
  materialCost,
  mixedBaseContents,
  reviewCan,
  reviewProblem,
  satisfactionPoints,
  secondsToTicks,
  shakeTicks,
  storedValue,
  tick,
  toOunces,
  zeroStats,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type PlayerId,
  type StoreStats,
} from '@/src/sim'
import { isPlainJson, testCan } from './simHelpers'

/*
 * 3.2: the end-of-day results (every number against a scripted day), ratings, the round-end
 * review of the shelf and unfinished cans, and saving and loading between days.
 */

/** A short day with no arrivals of its own: 10 s open, 5 s after hours, 3 s lights out. */
const SHORT: Config = {
  ...CONFIG,
  days: { ...CONFIG.days, openSeconds: 10, afterHoursSeconds: 5, lightsOutSeconds: 3 },
  customers: { ...CONFIG.customers, arrivals: false },
}
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

const ready = (state: GameState, who: PlayerId[] = ['p1', 'p2']) =>
  tick(
    state,
    Object.fromEntries(
      who.map((id) => [
        id,
        { moveX: 0, moveY: 0, action: 'dayReady', ready: true, readyFor: dayStep(state.day)! },
      ])
    ),
    SHORT
  )

function confirmed(state: GameState): GameState {
  const result = confirmDay(state, SHORT)
  if (!result.ok) throw new Error(result.reason)
  return result.value
}

function runUntil(state: GameState, phase: GameState['day']['phase'], limit = 5000) {
  let s = state
  for (let i = 0; i < limit && s.day.phase !== phase; i++) s = tick(s, {}, SHORT)
  expect(s.day.phase).toBe(phase)
  return s
}

/** One review mark through the tick, as a player's command. */
const mark = (state: GameState, playerId: PlayerId, canId: string, keep: boolean, day?: number) =>
  tick(
    state,
    {
      [playerId]: {
        moveX: 0,
        moveY: 0,
        action: 'reviewCan',
        review: { day: day ?? state.day.number, canId, keep },
      },
    },
    SHORT
  )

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
    patience: 100_000,
    patienceTotal: 100_000,
    ordering: null,
    orderNumber,
    waitSpot: { x: 4 + id, y: 9 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
    ...patch,
  }
}

function order(number: number, color: string, placedTick: number): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items: [{ color, sheen: 'matte', amount: 800, status: 'inProgress' }],
    placedTick,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

const slot = (stationId: string, n = 0): CanLocation => ({ kind: 'slot', stationId, slot: n })
const hands = (playerId: PlayerId): CanLocation => ({ kind: 'player', playerId })
const finished = (id: string, code: string, location: CanLocation): Can => ({
  id,
  ...finishedCanContents(code, 'matte'),
  location,
  assignment: null,
})

const SKY_BLUE = finishedCanContents('BLU-02', 'matte').cost
const WHITE = finishedCanContents('WHT-01', 'matte').cost
const BUTTER_UP = finishedCanContents('YLW-02', 'matte').cost

/** 8.1: the part-mixed can: a full Matte base and 2 oz of White. */
const PART_MIXED = {
  ...mixedBaseContents('matte'),
  state: 'mixing' as const,
  ounces: toOunces({ white: 2 }),
}
/** What pouring it out wastes: everything but the empty can (8.1: the base and powder too). */
const POURED = materialCost(PART_MIXED) - CONFIG.pricing.canCost
/** The empty can it leaves. */
const EMPTY = CONFIG.pricing.canCost

function deliver(state: GameState, canId: string, customerId: string, walkedOut: boolean) {
  const can = state.cans.find((c) => c.id === canId)!
  const customer = state.customers.find((c) => c.id === customerId)!
  const result = handOver(state, [can], customer, walkedOut, SHORT)
  if (!result.ok) throw new Error(result.reason)
  return result.value
}

/**
 * The scripted day: day 1 opens; three customers are waiting (orders 1 and 2 were placed 200 and
 * 300 ticks ago, order 3 just now). Customer 1 gets Sky Blue across the desk with 1500 of 1900
 * patience left; customer 2 gets White by walking out with 1000 of 1900 left; customer 3 is still
 * waiting at lights out. A part-mixed can poured out at the mixer wastes its base and 2 oz of
 * White. Left in the store:
 * Sky Blue on the shelf, White in the pickup area, Butter Up (which nobody ordered, so no customer
 * comes for it) on the counter, a part-mixed can in the mixer and Sky Blue shaken and waiting in
 * the shaker.
 */
function scriptedDay(): GameState {
  let s = runUntil(confirmed(ready(createGame(3, SHORT))), 'open')
  const now = s.tick
  s = {
    ...s,
    customers: [
      waiting(1, 1, { patience: 1500, patienceTotal: 1900 }),
      waiting(2, 2, { patience: 1000, patienceTotal: 1900 }),
      waiting(3, 3),
    ],
    orders: [order(1, 'BLU-02', now - 200), order(2, 'WHT-01', now - 300), order(3, 'BLU-02', now)],
    nextCustomerId: 4,
    nextOrderNumber: 4,
    cans: [
      finished('can-1', 'BLU-02', hands('p1')),
      finished('can-2', 'WHT-01', hands('p2')),
      finished('can-3', 'BLU-02', slot('shelf-1', 0)),
      finished('can-4', 'WHT-01', slot('pickup-area', 0)),
      finished('can-5', 'YLW-02', slot('front-counter', 1)),
      testCan('can-6', slot('mixer-1'), { ...PART_MIXED, cost: materialCost(PART_MIXED) }),
      {
        ...finished('can-7', 'BLU-02', slot('shaker-1')),
        state: 'shaking',
        shakeTicks: shakeTicks(SHORT),
      },
    ],
    nextCanId: 8,
  }
  s = deliver(s, 'can-1', 'customer-1', false)
  s = deliver(s, 'can-2', 'customer-2', true)
  // Pour the part-mixed can out: its base (2 oz of resin, $1, and 4 scoops of powder, $4) and 2 oz
  // of White ($1) wasted.
  s = {
    ...s,
    players: s.players.map((p) =>
      p.id === 'p1'
        ? {
            ...p,
            mixerLock: { stationId: 'mixer-1', slot: 0, canId: 'can-6', pouring: null, flow: null },
          }
        : p
    ),
  }
  const poured = emptyMixerCan(s, 'p1', SHORT)
  if (!poured.ok) throw new Error(poured.reason)
  return runUntil(poured.value, 'results')
}

describe('the day records what the results need', () => {
  it('counts the material cost of cans sold, fulfilment time and satisfaction on delivery', () => {
    let s = runUntil(confirmed(ready(createGame(3, SHORT))), 'open')
    s = {
      ...s,
      customers: [waiting(1, 1, { patience: 1500, patienceTotal: 1900 })],
      orders: [order(1, 'BLU-02', s.tick - 200)],
      cans: [finished('can-1', 'BLU-02', hands('p1'))],
      nextCanId: 2,
      nextCustomerId: 2,
      nextOrderNumber: 2,
    }
    const done = deliver(s, 'can-1', 'customer-1', false)
    expect(done.day.stats).toMatchObject({
      cansSold: 1,
      materialCost: SKY_BLUE,
      fulfilmentTicks: 200,
      // 1500 of 1900 patience left is over three quarters (happy): fully satisfied.
      satisfaction: 10_000,
    })
    expect(done.stats).toEqual(done.day.stats)
  })
})

describe('the end-of-day results', () => {
  it('gives every number for a scripted day', () => {
    const s = scriptedDay()
    // 8.1: $3 can + 4 scoops $4 + 2 oz resin $1 + the pigments.
    expect(SKY_BLUE).toBe(11)
    expect(WHITE).toBe(10)
    expect(BUTTER_UP).toBe(11)
    expect(POURED).toBe(6)
    expect(s.day.stats).toEqual({
      ...zeroStats(),
      cansSold: 2,
      sales: 26 + 20,
      // 10% of $26 is $2.60, so $3; 5% of $20 is $1, and $1 more for walking out. Both cans are
      // perfect mixes: a 10% bonus each ($3 and $2, 5.4).
      tips: 3 + 1 + 1 + 3 + 2,
      perfectMixes: 2,
      mixBonuses: 3 + 2,
      walkOutTips: 1,
      customersServed: 2,
      customersLost: 1,
      materialCost: SKY_BLUE + WHITE,
      waste: POURED,
      fulfilmentTicks: 200 + 300,
      // In basis points: 1500 / 1900 is happy (fully satisfied); 1000 / 1900 counts in proportion
      // to the happy share, 0.5263 / 0.75; customer 3 counts 0.
      satisfaction: 10_000 + 7018,
    })
    // The review starts with the shelf's can and the next completed can kept (the shelf holds
    // two); the counter's can and the shaken one are marked to be thrown away.
    expect(s.day.discard).toEqual(['can-5', 'can-7'])
    expect(dayResults(s, SHORT)).toEqual({
      day: 1,
      customersServed: 2,
      customersLost: 1,
      cansSold: 2,
      sales: 46,
      tips: 10,
      materialCost: 21,
      // $6 poured out, plus the two cans the review throws away.
      waste: POURED + BUTTER_UP + SKY_BLUE,
      storedValue: SKY_BLUE + WHITE,
      // The poured-out can is kept as an empty can ($3; 8.1: its base went with the paint): work
      // in progress.
      workInProgress: EMPTY,
      // 500 ticks over 2 customers is 12.5 s, rounded up to 13.
      averageFulfilmentSeconds: Math.round((200 + 300) / 2 / SHORT.tickRate),
      // 17018 / 3 is 56.73%, rounded down once (never shown above what the ratings compare).
      satisfactionPercent: 56,
      operatingProfit: 46 + 10 - 21 - (POURED + BUTTER_UP + SKY_BLUE),
      cash: CONFIG.pricing.startingCash + 46 + 10,
      lifetimeSales: 46,
      creditOwed: 0,
      rating: 'bronze',
    })
    expect(Math.round((200 + 300) / 2 / SHORT.tickRate)).toBe(13)
    expect(isPlainJson(s)).toBe(true)
  })

  it('has no averages or rating for a day without customers', () => {
    const s = runUntil(runUntil(confirmed(ready(createGame(3, SHORT))), 'open'), 'results')
    expect(dayResults(s, SHORT)).toMatchObject({
      averageFulfilmentSeconds: null,
      satisfactionPercent: null,
      operatingProfit: 0,
      rating: null,
    })
  })
})

describe('ratings', () => {
  const day = (served: number, lost: number, satisfaction: number): StoreStats => ({
    ...zeroStats(),
    customersServed: served,
    customersLost: lost,
    satisfaction,
  })

  it('follow the Pricing spec defaults', () => {
    // Satisfaction in basis points (100 per percent). Gold: everyone served, at least 85%.
    expect(dayRating(day(4, 0, 34_000))).toBe('gold')
    expect(dayRating(day(4, 0, 33_999))).toBe('silver')
    // 84.6% (which would show as 85%) is not gold.
    expect(dayRating(day(1, 0, 8460))).toBe('silver')
    // Silver: at least 80% served, at least 65% satisfied.
    expect(dayRating(day(4, 1, 32_500))).toBe('silver')
    expect(dayRating(day(4, 1, 32_499))).toBe('bronze')
    expect(dayRating(day(4, 0, 25_999))).toBe('bronze')
    // Bronze: at least 60% served.
    expect(dayRating(day(3, 2, 0))).toBe('bronze')
    expect(dayRating(day(3, 3, 30_000))).toBeNull()
    expect(dayRating(day(0, 0, 0))).toBeNull()
  })

  it('count a customer served while still happy as fully satisfied', () => {
    // 4.4: at least the happy share of their patience left (`customers.moods.happy`, 75%) is full
    // marks; below that, in proportion.
    expect(CONFIG.customers.moods.happy).toBe(0.75)
    const served = (patience: number) => satisfactionPoints({ patience, patienceTotal: 2000 })
    expect(served(2000)).toBe(10_000)
    expect(served(1500)).toBe(10_000)
    expect(served(1499)).toBe(9993)
    expect(served(750)).toBe(5000)
    expect(served(0)).toBe(0)
  })

  it('give gold to a fully served day played well, even with the shaker taking 15 s a can', () => {
    // A busy day 1 (the days' demand) served in full, every order handed over 20–35 s after it
    // was placed (110 s patience), as a pair keeping cans moving would. Under the old rules
    // (patience left itself, gold at 75%) this was at best borderline gold.
    const patienceTotal = secondsToTicks(110)
    const dayServedIn = (times: number[]) => {
      let stats = zeroStats()
      for (const seconds of times) {
        const patience = patienceTotal - secondsToTicks(seconds)
        stats = {
          ...stats,
          customersServed: stats.customersServed + 1,
          satisfaction: stats.satisfaction + satisfactionPoints({ patience, patienceTotal }),
        }
      }
      return stats
    }
    const well = dayServedIn([20, 25, 30, 25, 30, 35, 30, 25, 20, 30, 25])
    expect(dayRating(well)).toBe('gold')
    // Slower service (40–55 s an order) is silver; lost customers bring it down further.
    expect(dayRating(dayServedIn([40, 45, 50, 55, 50, 45, 40, 55, 50, 45, 40]))).toBe('silver')
    expect(dayRating({ ...well, customersLost: 1 })).toBe('silver')
    expect(dayRating({ ...well, customersLost: 3 })).toBe('bronze')
  })

  it('come from config', () => {
    const lenient: Config = {
      ...CONFIG,
      results: {
        ...CONFIG.results,
        ratings: [{ medal: 'gold', minServedPercent: 0, minSatisfactionPercent: 0 }],
      },
    }
    expect(dayRating(day(0, 5, 0), lenient)).toBe('gold')
  })
})

describe('the round-end review', () => {
  it('lets either player keep or throw cans away, refusing what the shelf has no room for', () => {
    let s = ready(scriptedDay(), ['p1'])
    expect(s.day.ready).toEqual(['p1'])
    // The shelf is full: keeping the shaken can is refused, and nothing changes.
    expect(reviewCan(s, 'p2', { day: 1, canId: 'can-7', keep: true }, SHORT)).toEqual({
      ok: false,
      reason: 'The shelf is full: throw another can away first.',
    })
    expect(mark(s, 'p2', 'can-7', true).day).toEqual(s.day)
    // Marks for another day, or a can that isn't there, are ignored.
    expect(mark(s, 'p2', 'can-3', false, 2).day).toEqual(s.day)
    expect(mark(s, 'p2', 'can-99', false).day).toEqual(s.day)
    // Throwing the shelf's can away makes room; a change clears both ready marks.
    s = mark(s, 'p2', 'can-3', false)
    expect(s.day).toMatchObject({ discard: ['can-3', 'can-5', 'can-7'], ready: [] })
    s = mark(s, 'p2', 'can-7', true)
    s = mark(s, 'p1', 'can-6', false)
    expect(s.day.discard).toEqual(['can-3', 'can-5', 'can-6'])
    expect(reviewProblem(s, s.day.discard, SHORT)).toBeNull()
    const waste = POURED + SKY_BLUE + BUTTER_UP + EMPTY
    expect(dayResults(s, SHORT)).toMatchObject({
      waste,
      storedValue: WHITE + SKY_BLUE,
      operatingProfit: 46 + 10 - 21 - waste,
    })

    // Confirming carries it out once: thrown cans gone (their cost is waste), kept completed paint
    // on the shelf (the shaken can comes out finished), nothing duplicated.
    s = confirmed(ready(s))
    expect(s.day).toMatchObject({ number: 2, phase: 'beforeOpening', discard: [] })
    expect(s.cans.map((c) => [c.id, c.state, c.location])).toEqual([
      ['can-4', 'finished', slot('shelf-1', 0)],
      ['can-7', 'finished', slot('shelf-1', 1)],
    ])
    expect(s.stats.waste).toBe(waste)
    expect(s.stats.sales).toBe(46)
    expect(s.day.stats).toEqual(zeroStats())
    expect(storedValue(s, SHORT)).toBe(WHITE + SKY_BLUE)
    expect(s.cash).toBe(CONFIG.pricing.startingCash + 56)
  })

  it('keeps unfinished cans where they are, so machines carry on, and an unfinished can on the shelf takes a slot', () => {
    let s = runUntil(runUntil(confirmed(ready(createGame(3, SHORT))), 'open'), 'results')
    s = {
      ...s,
      cans: [
        testCan('can-1', slot('shelf-1', 0), mixedBaseContents('matte')),
        finished('can-2', 'BLU-02', slot('front-counter', 0)),
        finished('can-3', 'WHT-01', hands('p2')),
        {
          ...finished('can-4', 'BLU-02', slot('shaker-1')),
          state: 'shaking',
          shakeTicks: 10,
        },
      ],
      nextCanId: 5,
    }
    s = { ...s, day: { ...s.day, discard: defaultDiscards(s, SHORT) } }
    // One slot left for completed paint: the oldest one keeps it.
    expect(s.day.discard).toEqual(['can-3'])
    expect(mark(s, 'p1', 'can-3', true).day.discard).toEqual(['can-3'])
    s = mark(s, 'p1', 'can-1', false)
    s = mark(s, 'p1', 'can-3', true)
    expect(s.day.discard).toEqual(['can-1'])
    s = confirmed(ready(s))
    expect(s.cans.map((c) => [c.id, c.state, c.location])).toEqual([
      ['can-2', 'finished', slot('shelf-1', 0)],
      ['can-3', 'finished', slot('shelf-1', 1)],
      // Still shaking: it stays in the shaker with its progress.
      ['can-4', 'shaking', slot('shaker-1')],
    ])
    expect(s.cans[2].shakeTicks).toBe(10)
    expect(s.stats.waste).toBe(mixedBaseContents('matte').cost)
  })

  it('leaves a base whose base shake is done in the shaker: a base, not completed paint (8.1)', () => {
    let s = runUntil(runUntil(confirmed(ready(createGame(3, SHORT))), 'open'), 'results')
    const shaken: Can = testCan('can-1', slot('shaker-1'), {
      ...mixedBaseContents('satin'),
      state: 'baseShaking',
      sheen: null,
      shakeTicks: baseShakeTicks(SHORT),
    })
    s = { ...s, cans: [shaken], nextCanId: 2 }
    expect(isCompletedPaint(shaken, SHORT)).toBe(false)
    s = { ...s, day: { ...s.day, discard: defaultDiscards(s, SHORT) } }
    expect(s.day.discard).toEqual([])
    expect(storedValue(s, SHORT)).toBe(0)
    s = confirmed(ready(s))
    // Not moved onto the shelf still shaking: it waits in the shaker to be taken out.
    expect(s.cans.map((c) => [c.id, c.state, c.location, c.shakeTicks])).toEqual([
      ['can-1', 'baseShaking', slot('shaker-1'), baseShakeTicks(SHORT)],
    ])
    expect(s.stats.waste).toBe(0)
  })

  it('throws away a can left in the mixer, and only ever empties the review', () => {
    const base = createGame(3, SHORT)
    const can = testCan('can-1', slot('mixer-1'), { sheen: 'matte', state: 'mixing', cost: 6 })
    const state: GameState = {
      ...base,
      cans: [can],
      nextCanId: 2,
      day: { ...base.day, phase: 'results', ticksLeft: null, discard: ['can-1'] },
    }
    const result = applyReview(state, state.day.discard, SHORT)
    expect(result).toMatchObject({ wasted: 6, thrown: 1 })
    expect(result.state.cans).toEqual([])
    expect(result.state.day.discard).toEqual([])
  })

  it('is refused outside the results', () => {
    const s = createGame(3, SHORT)
    expect(reviewCan(s, 'p1', { day: 1, canId: 'can-1', keep: false }, SHORT).ok).toBe(false)
  })
})

describe('saving between days', () => {
  const lobby = () => addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')

  it('continues at the next day with the shelf, kept cans and totals restored', () => {
    let s = mark(scriptedDay(), 'p1', 'can-6', true)
    s = confirmed(ready(s))
    const campaign = captureCampaign(s, lobby(), SHORT)!
    expect(campaign.day).toBe(2)
    // Through the save format (as stored and sent to the guest).
    const parsed = parseSave(
      JSON.parse(
        JSON.stringify({
          version: SAVE_FORMAT_VERSION,
          id: '0123456789abcdef',
          label: 'Rosa & Theo',
          createdAt: 1,
          savedAt: 2,
          roomCode: null,
          selfId: 'p1',
          fromPartner: false,
          campaign,
        })
      )
    )
    if (!parsed.ok) throw new Error(parsed.error)
    const restored = createGameFromCampaign(9, parsed.save.campaign, SHORT)
    expect(restored.day).toMatchObject({ number: 2, phase: 'beforeOpening', discard: [] })
    expect(restored.stats).toEqual(s.stats)
    expect(restored.stats).toMatchObject({
      sales: 46,
      materialCost: SKY_BLUE + WHITE,
      waste: POURED + BUTTER_UP + SKY_BLUE,
    })
    expect(restored.cash).toBe(s.cash)
    expect(restored.cans.map((c) => [c.state, c.location, c.cost])).toEqual(
      s.cans.map((c) => [c.state, c.location, c.cost])
    )
    expect(restored.cans.map((c) => c.location)).toEqual([
      slot('shelf-1', 0),
      slot('shelf-1', 1),
      slot('mixer-1'),
    ])
  })

  it('restores a base mid-shake into its shaker, still shaking (8.1)', () => {
    let s = runUntil(runUntil(confirmed(ready(createGame(3, SHORT))), 'open'), 'results')
    const shaking = testCan('can-1', slot('shaker-1'), {
      ...mixedBaseContents('satin'),
      state: 'baseShaking',
      sheen: null,
      shakeTicks: 40,
    })
    s = confirmed(ready({ ...s, cans: [shaking], nextCanId: 2 }))
    const campaign = captureCampaign(s, lobby(), SHORT)!
    const parsed = parseSave(
      JSON.parse(
        JSON.stringify({
          version: SAVE_FORMAT_VERSION,
          id: '0123456789abcdef',
          label: 'Rosa & Theo',
          createdAt: 1,
          savedAt: 2,
          roomCode: null,
          selfId: 'p1',
          fromPartner: false,
          campaign,
        })
      )
    )
    if (!parsed.ok) throw new Error(parsed.error)
    const restored = createGameFromCampaign(9, parsed.save.campaign, SHORT)
    expect(restored.cans.map((c) => [c.state, c.location, c.shakeTicks, c.scoops])).toEqual([
      ['baseShaking', slot('shaker-1'), 40, 2],
    ])
    // And the shaker carries on with it once the store opens.
    const open = runUntil(confirmed(ready(restored)), 'open')
    const later = runUntil(open, 'afterHours')
    expect(later.cans[0]).toMatchObject({ state: 'baseShaking', location: slot('shaker-1') })
    expect(later.cans[0].shakeTicks).toBe(baseShakeTicks(SHORT))
  })

  it('carries out the review when saved at the results, or the default one at lights out', () => {
    const results = scriptedDay()
    const atResults = captureCampaign(mark(results, 'p2', 'can-4', false), lobby(), SHORT)!
    expect(atResults.day).toBe(2)
    // can-4 thrown; can-5 and can-7 marked by default; can-3 stays on the shelf.
    expect(atResults.storedCans.map((c) => [c.stationId, c.slot])).toEqual([
      ['shelf-1', 0],
      ['mixer-1', 0],
    ])
    expect(atResults.stats.waste).toBe(POURED + WHITE + BUTTER_UP + SKY_BLUE)

    let s = scriptedDay()
    // Back to lights out with the same cans: the review the results would start with.
    s = { ...s, day: { ...s.day, phase: 'lightsOut', ticksLeft: 5, discard: [] } }
    const atLightsOut = captureCampaign(s, lobby(), SHORT)!
    expect(atLightsOut.day).toBe(2)
    expect(atLightsOut.storedCans.map((c) => [c.stationId, c.slot, c.state])).toEqual([
      ['shelf-1', 0, 'finished'],
      ['shelf-1', 1, 'finished'],
      ['mixer-1', 0, 'empty'],
    ])
    expect(atLightsOut.stats.waste).toBe(POURED + BUTTER_UP + SKY_BLUE)
  })

  it('records waste for a can thrown in the bin during the day', () => {
    const s = runUntil(confirmed(ready(createGame(3, SHORT))), 'open')
    const binTile = { x: 12, y: 2 }
    let state: GameState = {
      ...s,
      players: s.players.map((p) =>
        p.id === 'p1'
          ? { ...p, x: center(binTile.x), y: center(binTile.y), facingX: 0, facingY: -1 }
          : p
      ),
      cans: [finished('can-1', 'BLU-02', hands('p1'))],
      nextCanId: 2,
    }
    const press = { p1: { moveX: 0 as const, moveY: 0 as const, action: 'interact' as const } }
    state = tick(state, press, SHORT)
    state = tick(state, press, SHORT)
    expect(state.cans).toEqual([])
    expect(state.day.stats.waste).toBe(SKY_BLUE)
    expect(state.stats.waste).toBe(SKY_BLUE)
    expect(secondsToTicks(1, SHORT)).toBeGreaterThan(0)
  })
})
