import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  planDelivery,
  zeroStats,
  canGroupProblem,
  createGame,
  customerQueue,
  finishedCanContents,
  findFocus,
  mixedBaseContents,
  orderItemPrice,
  queueSpots,
  secondsToTicks,
  spawnCustomer,
  tick,
  tipFor,
  unavailableReason,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type OrderItem,
  type PlayerAction,
  type PlayerId,
  type SheenId,
  type TickInputs,
} from '@/src/sim'
import { materialCost, toOunces, toUnits } from '@/src/sim/paint'
import { isPlainJson, testCan, openDay } from './simHelpers'

/** No arrivals, and no perfect-mix bonus (5.4): that has its own tests, with `WITH_BONUS`. */
const NO_ARRIVALS: Config = {
  ...CONFIG,
  customers: { ...CONFIG.customers, arrivals: false },
  pricing: { ...CONFIG.pricing, perfectMixBonusPercent: 0 },
}
const WITH_BONUS: Config = { ...NO_ARRIVALS, pricing: CONFIG.pricing }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

/** Where players stand: at a waiting customer, at pickup slots 0 and 2, and out of the way. */
const AT_CUSTOMER_1 = { x: center(4), y: center(8) - 400 }
const AT_CUSTOMER_2 = { x: center(10), y: center(8) - 400 }
const AT_PICKUP_0 = { x: 2333, y: 5600 }
const AT_PICKUP_2 = { x: 3500, y: 5600 }
const AT_COUNTER_0 = { x: 4700, y: 5600 }
const AT_BIN = { x: 12500, y: 2400 }
const AT_SHELF_0 = { x: 8500, y: 2400 }
const AWAY = { x: 11500, y: 4500 }

const HELD = (playerId: PlayerId = 'p1'): CanLocation => ({ kind: 'player', playerId })
const PICKUP = (slot: number): CanLocation => ({ kind: 'slot', stationId: 'pickup-area', slot })

function item(color: string, sheen: SheenId = 'matte'): OrderItem {
  return { color, sheen, amount: 400, status: 'toDo' }
}

function finished(id: string, location: CanLocation, color = 'BLU-02', sheen: SheenId = 'matte') {
  return testCan(id, location, finishedCanContents(color, sheen))
}

/** Ounces of water, resin and each pigment, as people write them. */
type PaintOunces = Parameters<typeof toOunces>[0] & { water: number; resin: number }

/**
 * A finished Matte can of exactly this paint (8.1: water, resin and pigments, in ounces), costing
 * what it holds.
 */
function paintCan(id: string, location: CanLocation, { water, resin, ...pigments }: PaintOunces) {
  const contents = {
    ...finishedCanContents('BLU-02', 'matte'),
    ounces: toOunces(pigments),
    water: toUnits(water),
    resin: toUnits(resin),
  }
  return testCan(id, location, { ...contents, cost: materialCost(contents) })
}

/** A waiting customer with order `number`, standing by the aisles at tile (x, 8). */
function waiting(number: number, x: number, patience = 1500, patienceTotal = 1900): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(x),
    y: center(8),
    tile: { x, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience,
    patienceTotal,
    ordering: null,
    orderNumber: number,
    waitSpot: { x, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number, items: OrderItem[]): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items,
    placedTick: 0,
    status: 'open',
    claims: [],
  }
}

/** A quiet store with these players, cans, orders and customers. */
function shop({
  p1 = AWAY,
  p2 = { x: 10500, y: 4500 },
  cans = [] as Can[],
  orders = [order(1, [item('BLU-02')])],
  customers = [waiting(1, 4)],
}: {
  p1?: { x: number; y: number }
  p2?: { x: number; y: number }
  cans?: Can[]
  orders?: Order[]
  customers?: Customer[]
} = {}): GameState {
  const game = createGame(5, NO_ARRIVALS)
  return {
    ...game,
    players: game.players.map((p) => ({ ...p, ...(p.id === 'p1' ? p1 : p2) })),
    cans,
    nextCanId: 100,
    orders,
    customers,
    nextCustomerId: 10,
    nextOrderNumber: 10,
    day: openDay(),
    tick: 100,
  }
}

function act(
  state: GameState,
  actions: Partial<Record<PlayerId, PlayerAction>>,
  config = NO_ARRIVALS
): GameState {
  const inputs: TickInputs = {}
  for (const [id, action] of Object.entries(actions)) {
    inputs[id as PlayerId] = { moveX: 0, moveY: 0, action }
  }
  return tick(state, inputs, config)
}

function run(state: GameState, ticks: number, config = NO_ARRIVALS): GameState {
  let s = state
  for (let i = 0; i < ticks; i++) s = tick(s, {}, config)
  return s
}

const SKY_BLUE_MATTE = orderItemPrice(item('BLU-02'))

describe('delivering a can straight to the customer', () => {
  it('pays for it once, closes the order, tips and sends the customer off happy', () => {
    const start = shop({ p1: AT_CUSTOMER_1, cans: [finished('can-1', HELD())] })
    expect(SKY_BLUE_MATTE).toBe(26)
    expect(findFocus(start, 'p1', NO_ARRIVALS)).toEqual({
      stationId: 'customer-1',
      slot: null,
      action: 'deliver',
    })
    const done = act(start, { p1: 'interact' })
    // Patience 1500 of 1900 is over 75% left: a 10% tip, $2.60 rounded to $3. Walking out to the
    // customer adds 5%, $1.30 rounded to $1.
    const tip = 3
    const extra = 1
    expect(done.cans).toEqual([])
    expect(done.cash).toBe(CONFIG.pricing.startingCash + SKY_BLUE_MATTE + tip + extra)
    // The can's material cost is the cost of goods sold: $3 for the can, 4 scoops of powder for
    // Matte ($4), 1 oz of resin ($1), 1.5 oz of White ($1.50) and 0.5 oz of Blue ($1), $10.50 so
    // $11 (8.1). 100 ticks since the order was placed; 1500 of 1900 patience left is over three
    // quarters (happy), so full satisfaction (kept in basis points).
    expect(start.cans[0].cost).toBe(11)
    expect(done.stats).toEqual({
      ...zeroStats(),
      cansSold: 1,
      sales: SKY_BLUE_MATTE,
      tips: tip + extra,
      walkOutTips: extra,
      customersServed: 1,
      customersLost: 0,
      materialCost: 11,
      waste: 0,
      fulfilmentTicks: 100,
      satisfaction: 10_000,
    })
    expect(done.orders).toEqual([])
    expect(done.customers[0]).toMatchObject({ phase: 'leaving', exit: 'happy', waitSpot: null })
    expect(done.moneyEvents.map((e) => [e.kind, e.amount])).toEqual([
      ['sale', SKY_BLUE_MATTE],
      ['tip', tip],
      ['walkOut', extra],
    ])
    expect(isPlainJson(done)).toBe(true)
    // Pressing again pays nothing more: the can is gone and so is the order.
    const again = act(done, { p1: 'interact' })
    expect(again.cash).toBe(done.cash)
    expect(again.stats).toEqual(done.stats)
  })

  it('credits only one of two players handing over the same paint in one tick', () => {
    const start = shop({
      p1: AT_CUSTOMER_1,
      p2: { x: center(4), y: center(8) + 300 },
      cans: [finished('can-1', HELD('p1')), finished('can-2', HELD('p2'))],
    })
    expect(findFocus(start, 'p2', NO_ARRIVALS)?.action).toBe('deliver')
    const done = act(start, { p1: 'interact', p2: 'interact' })
    expect(done.stats.cansSold).toBe(1)
    // The sale, the $3 tip and the $1 walk-out tip, once.
    expect(done.cash).toBe(CONFIG.pricing.startingCash + SKY_BLUE_MATTE + 3 + 1)
    // p1 went first; p2 keeps their can.
    expect(done.cans.map((c) => c.id)).toEqual(['can-2'])
  })

  it('refuses the wrong paint with a clear reason, and changes nothing', () => {
    const cases: [Can, string][] = [
      [finished('can-1', HELD(), 'BLU-02', 'semiGloss'), 'Wrong sheen: Matte needed.'],
      [finished('can-1', HELD(), 'WHT-01'), 'Wrong color: Sky Blue needed.'],
      [
        paintCan('can-1', HELD(), { water: 1, resin: 1, white: 1, yellow: 1 }),
        "Custom mixes can't be sold.",
      ],
      // 8.1: a mixed base with no pigments in it yet.
      [
        testCan('can-1', HELD(), mixedBaseContents('matte')),
        "That's only a base: it still needs pigments, a lid, hammering and shaking.",
      ],
      [
        testCan('can-1', HELD(), {
          ...finishedCanContents('BLU-02', 'matte'),
          state: 'sealed',
          shakeTicks: 0,
        }),
        'Not finished: shake it first.',
      ],
      [testCan('can-1', HELD()), 'That can is empty.'],
    ]
    for (const [can, reason] of cases) {
      const state = shop({ p1: AT_CUSTOMER_1, cans: [can] })
      const focus = findFocus(state, 'p1', NO_ARRIVALS)
      expect(focus).toEqual({ stationId: 'customer-1', slot: null, action: 'unavailable' })
      expect(unavailableReason(state, 'p1', focus, NO_ARRIVALS)).toBe(reason)
      const after = act(state, { p1: 'interact' })
      expect(after.cans).toEqual(state.cans)
      expect(after.cash).toBe(state.cash)
      expect(after.orders.map((o) => o.items.map((i) => i.status === 'delivered'))).toEqual([
        [false],
      ])
    }
  })

  it('names every color still wanted, and refuses a guest press aimed at another customer', () => {
    const state = shop({
      p1: AT_CUSTOMER_1,
      cans: [finished('can-1', HELD(), 'YLW-02')],
      orders: [order(1, [item('BLU-02'), item('WHT-01')])],
    })
    expect(unavailableReason(state, 'p1', findFocus(state, 'p1', NO_ARRIVALS), NO_ARRIVALS)).toBe(
      'Wrong color: Sky Blue or White needed.'
    )
    const ok = shop({ p1: AT_CUSTOMER_1, cans: [finished('can-1', HELD())] })
    const stale = tick(
      ok,
      {
        p1: {
          moveX: 0,
          moveY: 0,
          action: 'interact',
          seenFocus: { stationId: 'customer-2', slot: null, action: 'deliver' },
        },
      },
      NO_ARRIVALS
    )
    expect(stale.cash).toBe(ok.cash)
    expect(stale.cans).toHaveLength(1)
  })

  it('has nothing to offer empty-handed, or for a customer who has not ordered', () => {
    expect(findFocus(shop({ p1: AT_CUSTOMER_1 }), 'p1', NO_ARRIVALS)).toBeNull()
    const queueing: Customer = {
      ...waiting(1, 4),
      phase: 'queueing',
      orderNumber: null,
      waitSpot: null,
      collectSpot: null,
    }
    const state = shop({
      p1: AT_CUSTOMER_1,
      cans: [finished('can-1', HELD())],
      orders: [],
      customers: [queueing],
    })
    expect(findFocus(state, 'p1', NO_ARRIVALS)).toBeNull()
  })
})

describe('tips', () => {
  it('pays 10% above 75% patience left, 5% from 50%, none below, rounded once half up', () => {
    const share = (left: number) => ({ patience: left, patienceTotal: 100 })
    expect(tipFor(40, share(100))).toBe(4)
    expect(tipFor(40, share(75))).toBe(4)
    expect(tipFor(40, share(74))).toBe(2)
    expect(tipFor(40, share(50))).toBe(2)
    expect(tipFor(40, share(49))).toBe(0)
    // 5% of $30 is $1.50, rounded up; 5% of $25 is $1.25, rounded down.
    expect(tipFor(30, share(60))).toBe(2)
    expect(tipFor(25, share(60))).toBe(1)
    expect(tipFor(25, share(80))).toBe(3)
  })

  it('pays no tip to a customer who waited too long, but still pays for the paint', () => {
    const state = shop({
      p1: AT_CUSTOMER_1,
      cans: [finished('can-1', HELD())],
      customers: [waiting(1, 4, 500, 1900)],
    })
    const done = act(state, { p1: 'interact' })
    // Only the walk-out tip ($1), which doesn't depend on patience.
    expect(done.cash).toBe(state.cash + SKY_BLUE_MATTE + 1)
    expect(done.stats.tips).toBe(1)
    expect(done.moneyEvents.map((e) => e.kind)).toEqual(['sale', 'walkOut'])
  })
})

describe('the pickup area', () => {
  it('sets a finished can aside for the oldest order it matches and shows it ready', () => {
    const state = shop({
      p1: AT_PICKUP_0,
      cans: [finished('can-1', HELD())],
      orders: [order(1, [item('WHT-01')]), order(2, [item('BLU-02')]), order(3, [item('BLU-02')])],
      customers: [waiting(1, 4), waiting(2, 5), waiting(3, 10)],
    })
    expect(findFocus(state, 'p1', NO_ARRIVALS)).toEqual({
      stationId: 'pickup-area',
      slot: 0,
      action: 'place',
    })
    const placed = act(state, { p1: 'interact' })
    expect(placed.cans[0]).toMatchObject({
      state: 'ready',
      assignment: { order: 2, item: 0 },
      location: PICKUP(0),
    })
    expect(placed.orders.map((o) => o.items[0].status)).toEqual(['toDo', 'ready', 'toDo'])
  })

  it('refuses paint no open order needs, and unfinished paint', () => {
    const none = shop({ p1: AT_PICKUP_0, cans: [finished('can-1', HELD(), 'YLW-02')] })
    expect(unavailableReason(none, 'p1', findFocus(none, 'p1', NO_ARRIVALS), NO_ARRIVALS)).toBe(
      'No open order needs this paint.'
    )
    expect(act(none, { p1: 'interact' }).cans).toEqual(none.cans)
    const wet = shop({
      p1: AT_PICKUP_0,
      cans: [
        testCan('can-1', HELD(), {
          ...finishedCanContents('BLU-02', 'matte'),
          state: 'sealed',
          shakeTicks: 0,
        }),
      ],
    })
    expect(unavailableReason(wet, 'p1', findFocus(wet, 'p1', NO_ARRIVALS), NO_ARRIVALS)).toBe(
      'Only finished paint goes in the pickup area.'
    )
  })

  it('bundles a multi-can order in one slot, picks the bundle up whole and delivers it', () => {
    const items = [item('BLU-02'), item('WHT-01', 'semiGloss'), item('BLU-02')]
    let state = shop({
      p1: AT_PICKUP_0,
      cans: [
        finished('can-1', HELD(), 'WHT-01', 'semiGloss'),
        finished('can-2', { kind: 'slot', stationId: 'front-counter', slot: 0 }),
        finished('can-3', { kind: 'slot', stationId: 'front-counter', slot: 1 }),
      ],
      orders: [order(1, items)],
    })
    state = act(state, { p1: 'interact' })
    expect(state.cans[0]).toMatchObject({ location: PICKUP(0), assignment: { order: 1, item: 1 } })

    // Fetch the next can; at an empty slot it's sent to the bundle's slot instead.
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_COUNTER_0 } : p)),
    }
    state = act(state, { p1: 'interact' })
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_PICKUP_2 } : p)),
    }
    expect(findFocus(state, 'p1', NO_ARRIVALS)?.action).toBe('unavailable')
    expect(unavailableReason(state, 'p1', findFocus(state, 'p1', NO_ARRIVALS), NO_ARRIVALS)).toBe(
      "Add it to customer #1's bundle."
    )
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_PICKUP_0 } : p)),
    }
    state = act(state, { p1: 'interact' })
    expect(state.cans.filter((c) => c.state === 'ready').map((c) => c.assignment)).toEqual([
      { order: 1, item: 1 },
      { order: 1, item: 0 },
    ])
    expect(state.orders[0].items.map((i) => i.status)).toEqual(['ready', 'ready', 'inProgress'])

    // Empty-handed, Space takes the whole bundle (still set aside for the order).
    state = act(state, { p1: 'interact' })
    const carried = state.cans.filter((c) => c.location.kind === 'player')
    expect(carried.map((c) => c.id)).toEqual(['can-1', 'can-2'])
    expect(carried.every((c) => c.state === 'ready')).toBe(true)
    expect(state.orders[0].items.map((i) => i.status)).toEqual(['ready', 'ready', 'inProgress'])

    // A bundle won't go on the counter.
    const atCounter = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_COUNTER_0 } : p)),
    }
    const counterFocus = findFocus(atCounter, 'p1', NO_ARRIVALS)
    expect(counterFocus?.action).toBe('unavailable')
    expect(unavailableReason(atCounter, 'p1', counterFocus, NO_ARRIVALS)).toBe(
      'Put the cans in the pickup area, or give them to the customer.'
    )

    // Handed over: both paid at once, the order stays open for the last can.
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_CUSTOMER_1 } : p)),
    }
    const before = state.cash
    state = act(state, { p1: 'interact' })
    const paid = orderItemPrice(items[0]) + orderItemPrice(items[1])
    expect(state.cash).toBe(before + paid)
    expect(state.moneyEvents.map((e) => e.amount)).toEqual([
      orderItemPrice(items[1]),
      orderItemPrice(items[0]),
    ])
    expect(state.orders[0].items.map((i) => i.status)).toEqual([
      'delivered',
      'delivered',
      'inProgress',
    ])
    expect(state.customers[0].phase).toBe('waiting')

    // The last can, straight from the counter: the order completes with a tip on the whole order.
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, x: 5500, y: 5600 } : p)),
    }
    state = act(state, { p1: 'interact' })
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_CUSTOMER_1 } : p)),
    }
    const beforeLast = state.cash
    state = act(state, { p1: 'interact' })
    const total = items.reduce((sum, i) => sum + orderItemPrice(i), 0)
    // The tip and the walk-out tip are on the whole order, paid once it completes.
    expect(state.cash).toBe(
      beforeLast +
        orderItemPrice(items[2]) +
        Math.floor(total * 0.1 + 0.5) +
        Math.floor(total * 0.05 + 0.5)
    )
    expect(state.stats).toMatchObject({ cansSold: 3, sales: total, customersServed: 1 })
    expect(state.orders).toEqual([])
    expect(state.cans).toEqual([])
  })

  it('refuses a bundle for someone else, and throws a bundle away whole', () => {
    const bundle = [
      { ...finished('can-1', HELD()), state: 'ready' as const, assignment: { order: 1, item: 0 } },
    ]
    const other = shop({
      p1: AT_CUSTOMER_2,
      cans: bundle,
      orders: [order(1, [item('BLU-02')]), order(2, [item('BLU-02')])],
      customers: [waiting(1, 4), waiting(2, 10)],
    })
    expect(unavailableReason(other, 'p1', findFocus(other, 'p1', NO_ARRIVALS), NO_ARRIVALS)).toBe(
      'This bundle is for customer #1.'
    )
    const two = [
      ...bundle,
      { ...finished('can-2', HELD()), state: 'ready' as const, assignment: { order: 1, item: 1 } },
    ]
    let state = shop({
      p1: AT_BIN,
      cans: two,
      orders: [order(1, [item('BLU-02'), item('BLU-02')])],
    })
    state = act(state, { p1: 'interact' })
    state = act(state, { p1: 'interact' })
    expect(state.cans).toEqual([])
    expect(state.orders[0].items.map((i) => i.status)).toEqual(['toDo', 'toDo'])
  })
})

describe('one bundle per order', () => {
  const ready = (id: string, location: CanLocation, itemIndex: number): Can => ({
    ...testCan(id, location, { ...finishedCanContents('BLU-02', 'matte'), state: 'ready' }),
    assignment: { order: 1, item: itemIndex },
  })
  const twoBlue = [order(1, [item('BLU-02'), item('BLU-02')])]
  /** The pickup slots holding order 1's cans. */
  const slotsOf = (state: GameState) =>
    new Set(
      state.cans
        .filter((c) => c.assignment?.order === 1 && c.location.kind === 'slot')
        .map((c) => (c.location.kind === 'slot' ? c.location.slot : -1))
    )

  it('refuses to start a second bundle while the first is carried', () => {
    let state = shop({
      p1: AT_PICKUP_0,
      p2: AT_PICKUP_2,
      cans: [ready('can-1', PICKUP(0), 0), finished('can-2', HELD('p2'))],
      orders: twoBlue,
    })
    state = act(state, { p1: 'interact' })
    expect(state.cans[0].location).toEqual(HELD('p1'))
    const focus = findFocus(state, 'p2', NO_ARRIVALS)
    expect(focus).toMatchObject({ action: 'unavailable', slot: 2 })
    expect(unavailableReason(state, 'p2', focus, NO_ARRIVALS)).toBe(
      "Customer #1's bundle is being carried."
    )
    const after = act(state, { p2: 'interact' })
    expect(after.cans).toEqual(state.cans)
  })

  it.each([
    ['p1', 'p2'],
    ['p2', 'p1'],
  ] as const)(
    'keeps the bundle whole when %s picks it up as %s adds a can in the same tick',
    (taker, adder) => {
      const at = { [taker]: AT_PICKUP_0, [adder]: AT_PICKUP_2 } as Record<PlayerId, typeof AWAY>
      const start = shop({
        p1: at.p1,
        p2: at.p2,
        cans: [ready('can-1', PICKUP(0), 0), finished('can-2', HELD(adder))],
        orders: twoBlue,
      })
      const state = act(start, { [taker]: 'interact', [adder]: 'interact' })
      expect(slotsOf(state).size).toBe(0)
      expect(state.cans.find((c) => c.id === 'can-1')?.location).toEqual(HELD(taker))
      expect(state.cans.find((c) => c.id === 'can-2')).toMatchObject({
        location: HELD(adder),
        state: 'finished',
        assignment: null,
      })
    }
  )

  it('puts a carried part of a bundle back with the rest of its order, and nowhere else', () => {
    const start = shop({
      p1: AT_PICKUP_2,
      cans: [ready('can-1', PICKUP(0), 0), ready('can-2', HELD(), 1)],
      orders: [order(1, [item('BLU-02'), item('BLU-02')])],
    })
    const elsewhere = findFocus(start, 'p1', NO_ARRIVALS)
    expect(elsewhere).toMatchObject({ action: 'unavailable', slot: 2 })
    expect(unavailableReason(start, 'p1', elsewhere, NO_ARRIVALS)).toBe(
      "Add it to customer #1's bundle."
    )
    const home = {
      ...start,
      players: start.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_PICKUP_0 } : p)),
    }
    expect(findFocus(home, 'p1', NO_ARRIVALS)).toMatchObject({ action: 'place', slot: 0 })
    const merged = act(home, { p1: 'interact' })
    expect(merged.cans.map((c) => c.location)).toEqual([PICKUP(0), PICKUP(0)])
    expect(slotsOf(merged)).toEqual(new Set([0]))
    // Picked up again, it comes up whole.
    expect(act(merged, { p1: 'interact' }).cans.map((c) => c.location)).toEqual([HELD(), HELD()])
  })
})

describe('floating amounts are capped', () => {
  it('keeps the newest, within what snapshots carry', () => {
    const config: Config = {
      ...NO_ARRIVALS,
      delivery: { ...NO_ARRIVALS.delivery, maxMoneyEvents: 2 },
    }
    const state = act(
      shop({
        p1: AT_CUSTOMER_1,
        cans: [finished('can-1', HELD()), finished('can-2', HELD())],
        orders: [order(1, [item('BLU-02'), item('BLU-02')])],
      }),
      { p1: 'interact' },
      config
    )
    // Two sales, a tip and the walk-out tip: the sales' amounts have gone.
    expect(state.moneyEvents.map((e) => e.kind)).toEqual(['tip', 'walkOut'])
    expect(state.stats.cansSold).toBe(2)
  })
})

describe('customers who give up', () => {
  it('leave angry when patience runs out; the order is lost and its paint stays put', () => {
    const state = shop({
      cans: [
        { ...finished('can-1', PICKUP(1)), state: 'ready', assignment: { order: 1, item: 0 } },
        { ...finished('can-2', HELD('p2')), state: 'ready', assignment: { order: 1, item: 1 } },
      ],
      orders: [order(1, [item('BLU-02'), item('BLU-02')])],
      customers: [waiting(1, 4, 1)],
    })
    const after = run(state, 1)
    expect(after.customers[0]).toMatchObject({ phase: 'leaving', exit: 'angry', patience: 0 })
    expect(after.orders).toEqual([])
    expect(after.stats.customersLost).toBe(1)
    expect(after.cash).toBe(state.cash)
    // The paint stays where it was, as plain finished paint.
    expect(after.cans.map((c) => [c.id, c.state, c.assignment, c.location])).toEqual([
      ['can-1', 'finished', null, PICKUP(1)],
      ['can-2', 'finished', null, HELD('p2')],
    ])
  })

  it('count queueing customers who give up as lost too', () => {
    let state = shop({ orders: [], customers: [] })
    state = { ...state, customers: [] }
    const spawned = spawnCustomer(state, NO_ARRIVALS)
    if (!spawned.ok) throw new Error(spawned.reason)
    state = run(spawned.value, secondsToTicks(CONFIG.customers.queuePatienceSeconds) + 1)
    expect(state.stats.customersLost).toBe(1)
    expect(customerQueue(state)).toEqual([])
  })

  it('walk out of the entrance and are gone', () => {
    let state = run(shop({ customers: [waiting(1, 4, 1)] }), 1)
    expect(state.customers).toHaveLength(1)
    let left = -1
    for (let i = 0; i < 400 && left < 0; i++) {
      state = run(state, 1)
      if (state.customers.length === 0) left = i
    }
    expect(left).toBeGreaterThan(0)
  })

  it('leave paint that can go to an identical order, onto the shelf or in the bin', () => {
    // Left behind in the pickup area by a customer who gave up: two cans of Sky Blue Matte.
    const leftovers = [finished('can-1', PICKUP(0)), finished('can-2', PICKUP(0))]
    let state = shop({ p1: AT_PICKUP_0, cans: leftovers, orders: [], customers: [] })
    expect(canGroupProblem(state.cans, 'pickup')).toBeNull()
    // Space takes one at a time.
    state = act(state, { p1: 'interact' })
    expect(state.cans.map((c) => c.location)).toEqual([PICKUP(0), HELD()])
    // Onto the shelf.
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_SHELF_0 } : p)),
    }
    state = act(state, { p1: 'interact' })
    expect(state.cans[1].location).toEqual({ kind: 'slot', stationId: 'shelf-1', slot: 0 })
    // The other one, to a new customer wanting the same.
    state = {
      ...state,
      orders: [order(2, [item('BLU-02')])],
      customers: [waiting(2, 4)],
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_PICKUP_0 } : p)),
    }
    state = act(state, { p1: 'interact' })
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_CUSTOMER_1 } : p)),
    }
    state = act(state, { p1: 'interact' })
    expect(state.stats.cansSold).toBe(1)
    // And the shelf can into the bin.
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_SHELF_0 } : p)),
    }
    state = act(state, { p1: 'interact' })
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_BIN } : p)),
    }
    state = act(state, { p1: 'interact' })
    state = act(state, { p1: 'interact' })
    expect(state.cans).toEqual([])
  })
})

describe('how close the mix is (5.4)', () => {
  /** Finished Matte paint of exactly these pigments (ounces), on a full can's base (8.1). */
  const mixed = (paint: Partial<PaintOunces>) =>
    paintCan('can-1', HELD(), { water: 1, resin: 1, ...paint })
  const deliver = (can: Can, orders = [order(1, [item('BLU-02')])]) => {
    const start = shop({ p1: AT_CUSTOMER_1, cans: [can], orders })
    return { start, done: act(start, { p1: 'interact' }, WITH_BONUS) }
  }
  // $26 Sky Blue: a 10% tip ($3), $1 for walking out; a perfect mix adds 10% ($2.60, so $3).
  const paid = 26 + 3 + 1
  // Sky Blue in a full can (8.1): Water 1, Resin 1, White 1.5, Blue 0.5.

  it('pays a bonus tip for a perfect mix (every part within ±0.125 oz)', () => {
    const { start, done } = deliver(mixed({ white: 1.6, blue: 0.4, resin: 1.1 }))
    expect(done.cans).toEqual([])
    expect(done.cash).toBe(start.cash + paid + 3)
    expect(done.stats).toMatchObject({
      cansSold: 1,
      tips: 3 + 1 + 3,
      perfectMixes: 1,
      mixBonuses: 3,
    })
    expect(done.moneyEvents.map((e) => [e.kind, e.amount])).toContainEqual(['perfect', 3])
  })

  it('sells a mix within ±0.375 oz at the normal price, with no bonus', () => {
    for (const paint of [{ white: 1.8 }, { water: 1.3 }, { resin: 0.7 }]) {
      const { start, done } = deliver(mixed({ white: 1.5, blue: 0.5, ...paint }))
      expect(done.cans).toEqual([])
      expect(done.cash).toBe(start.cash + paid)
      expect(done.stats).toMatchObject({ cansSold: 1, perfectMixes: 0, mixBonuses: 0 })
      expect(done.moneyEvents.map((e) => e.kind)).not.toContain('perfect')
    }
  })

  it('is refused when any part is further off: they won’t pay, and keep waiting', () => {
    const cases: [Partial<PaintOunces>, string][] = [
      [{ white: 1.9, blue: 0.5 }, 'White 1.9 oz (needs 1.5)'],
      // 8.1: the base counts as much as the pigments, and comes first.
      [{ white: 1.5, blue: 0.5, resin: 1.6 }, 'Resin 1.6 oz (needs 1)'],
      [{ white: 1.9, blue: 0.5, water: 0.5 }, 'Water 0.5 oz (needs 1), White 1.9 oz (needs 1.5)'],
    ]
    for (const [paint, off] of cases) {
      const { start, done } = deliver(mixed(paint))
      const focus = findFocus(start, 'p1', WITH_BONUS)
      expect(focus?.action).toBe('unavailable')
      expect(unavailableReason(start, 'p1', focus, WITH_BONUS)).toBe(
        `Too far off Sky Blue to sell: ${off}. They won't pay for it.`
      )
      expect(done.cans).toEqual(start.cans)
      expect(done.cash).toBe(start.cash)
      expect(done.customers.map((c) => [c.id, c.phase])).toEqual([['customer-1', 'waiting']])
      expect(done.orders[0].items[0].status).not.toBe('delivered')
    }
  })

  it('sells paint as the closest color in the catalog, a tie counting for either', () => {
    const whiteOrder = [order(1, [item('WHT-01')])]
    // Within 0.375 oz of White (W2), but nearer Sky Blue: that's what it is.
    const nearer = deliver(mixed({ white: 1.7, blue: 0.3 }), whiteOrder)
    expect(
      unavailableReason(nearer.start, 'p1', findFocus(nearer.start, 'p1', WITH_BONUS), WITH_BONUS)
    ).toBe('Wrong color: White needed.')
    expect(nearer.done.cash).toBe(nearer.start.cash)
    const halfway = deliver(mixed({ white: 1.75, blue: 0.25 }), whiteOrder)
    expect(halfway.done.cans).toEqual([])
    expect(halfway.done.stats.cansSold).toBe(1)
  })
})

describe('orders in any size (7.2)', () => {
  /** A can of these parts (ounces), in p1's hands. */
  const small = (paint: PaintOunces) => paintCan('can-1', HELD(), paint)
  /** Sky Blue made right at `amount` (hundredths of an ounce), in p1's hands. */
  const skyBlue = (amount: number) =>
    testCan('can-1', HELD(), finishedCanContents('BLU-02', 'matte', CONFIG, amount))
  const twoOunces: OrderItem = { color: 'BLU-02', sheen: 'matte', amount: 200, status: 'toDo' }

  it('completes a 2 oz order with a 2 oz can, paid once', () => {
    const start = shop({
      p1: AT_CUSTOMER_1,
      cans: [skyBlue(200)],
      orders: [order(1, [twoOunces])],
    })
    expect(findFocus(start, 'p1', NO_ARRIVALS)?.action).toBe('deliver')
    const done = act(start, { p1: 'interact' })
    expect(done.cans).toEqual([])
    expect(done.orders).toEqual([])
    expect(done.stats).toMatchObject({ cansSold: 1, customersServed: 1 })
    // 7.3: $8 a can plus half the other $18, $17; a 10% tip ($1.70, so $2) and 5% for walking
    // out ($0.85, so $1), both of the order's $17.
    expect(SKY_BLUE_MATTE).toBe(26)
    expect(orderItemPrice(twoOunces)).toBe(17)
    expect(done.cash).toBe(start.cash + 17 + 2 + 1)
    expect(done.stats).toMatchObject({ sales: 17, tips: 3, walkOutTips: 1 })
    expect(done.moneyEvents.map((e) => [e.kind, e.amount])).toEqual([
      ['sale', 17],
      ['tip', 2],
      ['walkOut', 1],
    ])
    expect(done.customers[0]).toMatchObject({ phase: 'leaving', exit: 'happy' })
    expect(act(done, { p1: 'interact' }).cash).toBe(done.cash)
  })

  it('pays a small can its own price, with a perfect-mix bonus of 10% of that (7.3)', () => {
    const oneOunce: OrderItem = { ...twoOunces, amount: 100 }
    const threeOunces: OrderItem = { ...twoOunces, amount: 300 }
    // $8 + $18 × ¼ = $12.50, so $13; $8 + $18 × ¾ = $21.50, so $22.
    expect(orderItemPrice(oneOunce)).toBe(13)
    expect(orderItemPrice(threeOunces)).toBe(22)
    const cases: [Can, OrderItem, number, number, number, number][] = [
      // [can, item, price, patience tip, perfect bonus, walk-out tip]
      // 1 oz: 10% of $13 is $1.30 for the tip and the bonus; 5% is $0.65, so $1.
      [skyBlue(100), oneOunce, 13, 1, 1, 1],
      // 3 oz: 10% of $22 is $2.20, so $2 each; 5% is $1.10, so $1.
      [skyBlue(300), threeOunces, 22, 2, 2, 1],
      // 2 oz, sold but not perfect (Blue 0.15 oz over, beyond the ±0.08 oz at 2 oz): no bonus.
      [small({ water: 0.5, resin: 0.5, white: 0.75, blue: 0.4 }), twoOunces, 17, 2, 0, 1],
    ]
    for (const [can, orderItem, price, tip, bonus, walkOut] of cases) {
      const start = shop({ p1: AT_CUSTOMER_1, cans: [can], orders: [order(1, [orderItem])] })
      const done = act(start, { p1: 'interact' }, WITH_BONUS)
      const label = `${orderItem.amount / 100} oz`
      expect(done.orders, label).toEqual([])
      expect(done.cash, label).toBe(start.cash + price + tip + bonus + walkOut)
      expect(done.stats, label).toMatchObject({
        sales: price,
        tips: tip + bonus + walkOut,
        mixBonuses: bonus,
        walkOutTips: walkOut,
      })
    }
    // The bonus is at least `pricing.minPerfectMixBonus`.
    const generous: Config = {
      ...WITH_BONUS,
      pricing: { ...WITH_BONUS.pricing, minPerfectMixBonus: 5 },
    }
    const start = shop({
      p1: AT_CUSTOMER_1,
      cans: [skyBlue(100)],
      orders: [order(1, [oneOunce])],
    })
    expect(act(start, { p1: 'interact' }, generous).stats.mixBonuses).toBe(5)
  })

  it('refuses a full can for a 2 oz order, and a 2 oz can for a full one, saying so', () => {
    const cases: [Can, OrderItem, string][] = [
      [skyBlue(400), twoOunces, 'Wrong amount: they asked for 2 oz of Sky Blue, this can is 4 oz.'],
      [
        skyBlue(200),
        item('BLU-02'),
        'Wrong amount: they asked for 4 oz of Sky Blue, this can is 2 oz.',
      ],
      // 2.4 oz in all, so nearer 2 oz, but White is 0.25 oz over 2 oz's W0.75 (past ±0.19 oz):
      // it sells as Sky Blue only at 3 oz (within ±0.29 oz of everything in W1.13 B0.38 on
      // Water 0.75 and Resin 0.75).
      [
        small({ water: 0.55, resin: 0.55, white: 1, blue: 0.3 }),
        twoOunces,
        'Wrong amount: they asked for 2 oz of Sky Blue, this can is 3 oz.',
      ],
      // 2 oz of Sky Blue too far off (Water past ±0.19 oz) and no other amount either: how it's
      // off at the amount they want.
      [
        small({ water: 0.8, resin: 0.5, white: 0.75, blue: 0.25 }),
        twoOunces,
        "Too far off Sky Blue to sell: Water 0.8 oz (needs 0.5). They won't pay for it.",
      ],
    ]
    for (const [can, wanted, reason] of cases) {
      const state = shop({ p1: AT_CUSTOMER_1, cans: [can], orders: [order(1, [wanted])] })
      const focus = findFocus(state, 'p1', NO_ARRIVALS)
      expect(focus?.action).toBe('unavailable')
      expect(unavailableReason(state, 'p1', focus, NO_ARRIVALS)).toBe(reason)
      const after = act(state, { p1: 'interact' })
      expect(after.cans).toEqual(state.cans)
      expect(after.cash).toBe(state.cash)
    }
  })

  it('sets a small can aside in the pickup area only for an item of its amount', () => {
    const start = shop({
      p1: AT_PICKUP_0,
      cans: [skyBlue(200)],
      orders: [order(1, [item('BLU-02')]), order(2, [twoOunces])],
      customers: [waiting(1, 4), waiting(2, 10)],
    })
    const placed = act(start, { p1: 'interact' })
    expect(placed.cans[0]).toMatchObject({ state: 'ready', assignment: { order: 2, item: 0 } })
  })

  it('refuses the right color and sheen in the wrong amount at the pickup area, saying so', () => {
    const state = shop({
      p1: AT_PICKUP_0,
      cans: [skyBlue(200)],
      orders: [order(1, [item('BLU-02')])],
      customers: [waiting(1, 4)],
    })
    const focus = findFocus(state, 'p1', NO_ARRIVALS)
    expect(unavailableReason(state, 'p1', focus, NO_ARRIVALS)).toBe(
      'Wrong amount: they asked for 4 oz of Sky Blue, this can is 2 oz.'
    )
    expect(act(state, { p1: 'interact' }).cans).toEqual(state.cans)
    // The wrong sheen isn't an amount problem.
    const glossy = shop({
      p1: AT_PICKUP_0,
      cans: [skyBlue(200)],
      orders: [order(1, [item('BLU-02', 'semiGloss')])],
      customers: [waiting(1, 4)],
    })
    expect(unavailableReason(glossy, 'p1', findFocus(glossy, 'p1', NO_ARRIVALS), NO_ARRIVALS)).toBe(
      'No open order needs this paint.'
    )
  })
  describe('a can that sells at two amounts', () => {
    const can = (id: string, paint: PaintOunces, location: CanLocation) =>
      paintCan(id, location, paint)
    const amount = (oz: number): OrderItem => ({ ...twoOunces, amount: oz * 100 })
    const SHELF: CanLocation = { kind: 'slot', stationId: 'shelf-1', slot: 0 }
    // Sky Blue at 3 oz is Water 0.75, Resin 0.75, W1.13 B0.38 (±0.29 oz); at 4 oz Water 1,
    // Resin 1, W1.5 B0.5 (±0.375 oz). Sky Blue at 3 and 4 oz, shown as 4 oz (3.6 oz in all)...
    const both = (location: CanLocation) =>
      can('can-1', { water: 0.9, resin: 0.9, white: 1.35, blue: 0.45 }, location)
    // ...at 3 oz only (Water and Resin 0.28 short of 4 oz's)...
    const threeOnly = (location: CanLocation) =>
      can('can-2', { water: 0.72, resin: 0.72, white: 1.1, blue: 0.37 }, location)
    // ...and at 3 and 4 oz but shown as 3 oz (3.45 oz in all).
    const shownThree = (location: CanLocation) =>
      can('can-1', { water: 0.85, resin: 0.85, white: 1.3, blue: 0.45 }, location)

    function handTwo(first: Can, second: Can) {
      const start = shop({
        p1: AT_CUSTOMER_1,
        cans: [first, second],
        orders: [order(1, [amount(3), amount(4)])],
      })
      const once = act(start, { p1: 'interact' })
      expect(once.orders[0].items.map((i) => i.status)).toEqual(['inProgress', 'delivered'])
      const held = once.cans.map((c) => (c.id === 'can-2' ? { ...c, location: HELD() } : c))
      const twice = act({ ...once, cans: held }, { p1: 'interact' })
      expect(twice.orders).toEqual([])
      expect(twice.stats).toMatchObject({ cansSold: 2, customersServed: 1 })
    }

    it('hands it over for the item of the amount it is shown as, leaving the other for the next can', () => {
      handTwo(both(HELD()), threeOnly(SHELF))
    })

    it('hands it over for the item the store matched it to when another can needs the nearer one', () => {
      handTwo(shownThree(HELD()), threeOnly(SHELF))
      // Alone, it fills the 3 oz item it's shown as.
      const alone = shop({
        p1: AT_CUSTOMER_1,
        cans: [shownThree(HELD())],
        orders: [order(1, [amount(3), amount(4)])],
      })
      expect(planDelivery(alone, 'p1', alone.customers[0], NO_ARRIVALS)).toEqual({
        ok: true,
        value: [{ canId: 'can-1', item: 0 }],
      })
    })

    it('sets it aside in the pickup area for the item the other can can’t fill', () => {
      for (const first of [both(HELD()), shownThree(HELD())]) {
        const start = shop({
          p1: AT_PICKUP_0,
          cans: [first, threeOnly(SHELF)],
          orders: [order(1, [amount(3), amount(4)])],
        })
        const placed = act(start, { p1: 'interact' })
        expect(placed.cans.find((c) => c.id === 'can-1')).toMatchObject({
          state: 'ready',
          assignment: { order: 1, item: 1 },
        })
      }
    })

    it('pays the perfect-mix bonus by the item it fills', () => {
      // Perfect as 4 oz of Sky Blue (within ±0.125 oz of everything), only good as 3 oz (Water
      // and Resin 0.2 oz over, White 0.27).
      const perfectAtFour = can(
        'can-1',
        { water: 0.95, resin: 0.95, white: 1.4, blue: 0.45 },
        HELD()
      )
      const deliver = (items: OrderItem[]) => {
        const start = shop({ p1: AT_CUSTOMER_1, cans: [perfectAtFour], orders: [order(1, items)] })
        return act(start, { p1: 'interact' }, WITH_BONUS).moneyEvents.map((e) => e.kind)
      }
      expect(deliver([amount(3), amount(4)])).toContain('perfect')
      expect(deliver([amount(3)])).not.toContain('perfect')
    })
  })
})

describe('floating amounts', () => {
  it('stay for the configured time, then go', () => {
    let state = act(shop({ p1: AT_CUSTOMER_1, cans: [finished('can-1', HELD())] }), {
      p1: 'interact',
    })
    expect(state.moneyEvents).toHaveLength(3)
    const life = secondsToTicks(CONFIG.delivery.moneyFloatSeconds)
    state = run(state, life - 1)
    expect(state.moneyEvents).toHaveLength(3)
    state = run(state, 1)
    expect(state.moneyEvents).toEqual([])
    expect(state.nextMoneyEventId).toBe(4)
  })
})

describe('multi-can orders (forced through config)', () => {
  it('orders 2 to 3 cans when the config says so, with more patience per can', () => {
    const config: Config = {
      ...NO_ARRIVALS,
      customers: { ...NO_ARRIVALS.customers, orderSize: { min: 2, max: 3 } },
    }
    const sizes = new Set<number>()
    for (let seed = 1; seed <= 12; seed++) {
      let state: GameState = { ...createGame(seed, config), day: openDay(seed) }
      const front = queueSpots(state.layout)[0]
      const spawned = spawnCustomer(state, config)
      if (!spawned.ok) throw new Error(spawned.reason)
      state = spawned.value
      state = {
        ...state,
        players: state.players.map((p) =>
          p.id === 'p1' ? { ...p, x: center(front.x), y: 5600 } : p
        ),
      }
      for (let i = 0; i < 200 && state.orders.length === 0; i++) {
        state = tick(state, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, config)
      }
      expect(state.orders).toHaveLength(1)
      sizes.add(state.orders[0].items.length)
    }
    expect([...sizes].sort()).toEqual([2, 3])
  })
})
