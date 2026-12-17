import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  collectionSpots,
  createGame,
  findFocus,
  finishedCanContents,
  orderItemPrice,
  queueSpots,
  tick,
  waitSpots,
  walkOutTipFor,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type OrderItem,
  type PlayerId,
  type TickInputs,
  type TilePoint,
} from '@/src/sim'
import { selectPlayerHud } from '@/src/session/hud'
import { promptText } from '@/src/ui/prompts'
import { isPlainJson, testCan, openDay } from './simHelpers'

/*
 * Serving across the desk (2.12): customers whose paint is ready walk up to a collection spot in
 * front of the pickup area or front counter, a player behind the desk hands it over with
 * interact, and walking out to the customer instead earns the walk-out tip, once per order.
 */

/** No arrivals, and no perfect-mix bonus (5.4, tested in `delivery.test.ts`). */
const NO_ARRIVALS: Config = {
  ...CONFIG,
  customers: { ...CONFIG.customers, arrivals: false },
  pricing: { ...CONFIG.pricing, perfectMixBonusPercent: 0 },
}
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

/** Behind the desk at pickup slots 0 and 2, behind the front counter, and out of the way. */
const AT_PICKUP_0 = { x: 2333, y: 5600 }
const AT_PICKUP_2 = { x: 3500, y: 5600 }
const BEHIND = (x: number) => ({ x: center(x), y: 5600 })
const AWAY = { x: 11500, y: 3500 }
const AWAY_2 = { x: 10500, y: 3500 }

const HELD = (playerId: PlayerId = 'p1'): CanLocation => ({ kind: 'player', playerId })
const PICKUP = (slot: number): CanLocation => ({ kind: 'slot', stationId: 'pickup-area', slot })
const COUNTER = (slot: number): CanLocation => ({ kind: 'slot', stationId: 'front-counter', slot })

const SKY_BLUE: OrderItem = { color: 'BLU-02', sheen: 'matte', amount: 800, status: 'toDo' }
const PRICE = orderItemPrice(SKY_BLUE)

function finished(id: string, location: CanLocation): Can {
  return testCan(id, location, finishedCanContents('BLU-02', 'matte'))
}

function ready(id: string, location: CanLocation, order: number, item: number): Can {
  return { ...finished(id, location), state: 'ready', assignment: { order, item } }
}

/** A waiting customer with order `number` at wait spot `spot` (standing on it). */
function waiting(number: number, spot: TilePoint, patience = 1850): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(spot.x),
    y: center(spot.y),
    tile: { ...spot },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience,
    patienceTotal: 1900,
    ordering: null,
    orderNumber: number,
    waitSpot: { ...spot },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number, cans = 1): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items: Array.from({ length: cans }, () => ({ ...SKY_BLUE })),
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

function shop({
  p1 = AWAY,
  p2 = AWAY_2,
  cans = [] as Can[],
  orders = [order(1)],
  customers = [waiting(1, { x: 10, y: 9 })],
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

function press(state: GameState, playerId: PlayerId = 'p1'): GameState {
  const inputs: TickInputs = { [playerId]: { moveX: 0, moveY: 0, action: 'interact' } }
  return tick(state, inputs, NO_ARRIVALS)
}

function run(state: GameState, ticks: number): GameState {
  let s = state
  for (let i = 0; i < ticks; i++) s = tick(s, {}, NO_ARRIVALS)
  return s
}

function customer(state: GameState, number = 1): Customer {
  const found = state.customers.find((c) => c.id === `customer-${number}`)
  if (!found) throw new Error(`no customer-${number}`)
  return found
}

/** Ticks until `done` holds (at most `limit`). */
function runUntil(state: GameState, done: (s: GameState) => boolean, limit = 600): GameState {
  let s = state
  for (let i = 0; i < limit; i++) {
    if (done(s)) return s
    s = tick(s, {}, NO_ARRIVALS)
  }
  throw new Error('never happened')
}

const leaving =
  (number = 1) =>
  (s: GameState) =>
    s.customers.some((c) => c.id === `customer-${number}` && c.phase === 'leaving')

/** Ticks until the customer stands still on `tile` (at most `limit`). */
function walkUntilAt(state: GameState, tile: TilePoint, number = 1, limit = 400): GameState {
  let s = state
  for (let i = 0; i < limit; i++) {
    const c = customer(s, number)
    if (c.tile.x === tile.x && c.tile.y === tile.y && !c.moving && c.x === center(tile.x)) {
      return s
    }
    s = tick(s, {}, NO_ARRIVALS)
  }
  throw new Error(`customer-${number} never got to ${tile.x},${tile.y}`)
}

describe('collection spots', () => {
  it('are the customer tiles in front of the pickup area and front counter, not beside the queue', () => {
    const layout = createGame(1).layout
    // (2, 7) is in front of the pickup area too, but beside the front of the queue at (1, 7).
    expect(collectionSpots(layout)).toEqual([
      { tile: { x: 3, y: 7 }, stationId: 'pickup-area' },
      { tile: { x: 4, y: 7 }, stationId: 'front-counter' },
      { tile: { x: 5, y: 7 }, stationId: 'front-counter' },
      { tile: { x: 6, y: 7 }, stationId: 'front-counter' },
      { tile: { x: 7, y: 7 }, stationId: 'front-counter' },
    ])
  })

  it('never block the queue or the entrance, and are never wait spots', () => {
    const layout = createGame(1).layout
    const spots = collectionSpots(layout).map((s) => `${s.tile.x},${s.tile.y}`)
    const queue = queueSpots(layout).map((t) => `${t.x},${t.y}`)
    const { browse, side } = waitSpots(layout)
    const waits = [...browse, ...side].map((t) => `${t.x},${t.y}`)
    for (const spot of spots) {
      expect(queue).not.toContain(spot)
      expect(waits).not.toContain(spot)
    }
    expect(spots.every((s) => !s.endsWith(',12'))).toBe(true)
    // None is next to a queue place, so the customer who just ordered can always step out.
    for (const spot of collectionSpots(layout)) {
      for (const q of queueSpots(layout)) {
        expect(Math.abs(spot.tile.x - q.x) + Math.abs(spot.tile.y - q.y)).toBeGreaterThan(1)
      }
    }
  })
})

describe('a customer walks up when their paint is ready', () => {
  it('comes to the pickup area for their bundle, and nobody else moves', () => {
    const start = shop({
      cans: [ready('can-1', PICKUP(0), 1, 0)],
      orders: [order(1), order(2)],
      customers: [waiting(1, { x: 10, y: 9 }), waiting(2, { x: 8, y: 9 })],
    })
    const next = run(start, 1)
    // Slot 0 is at the west end of the pickup area: the west collection spot is nearest.
    expect(customer(next, 1).collectSpot).toEqual({ x: 3, y: 7 })
    expect(customer(next, 2).collectSpot).toBeNull()
    // There they take it by themselves (4.4).
    const there = runUntil(next, leaving(1))
    expect(customer(there, 1).tile).toEqual({ x: 3, y: 7 })
    expect(there.cans).toEqual([])
    expect(customer(there, 2).tile).toEqual({ x: 8, y: 9 })
    expect(isPlainJson(there)).toBe(true)
  })

  it('comes to the desk when a player behind it carries their paint, not when one walks out', () => {
    // Behind the front counter near its east end: the nearest spot is in front of it.
    const behind = run(shop({ p1: BEHIND(7), cans: [finished('can-1', HELD())] }), 1)
    expect(customer(behind).collectSpot).toEqual({ x: 7, y: 7 })
    // On the customer floor: they stay put.
    const out = run(
      shop({ p1: { x: center(11), y: center(9) }, cans: [finished('can-1', HELD())] }),
      1
    )
    expect(customer(out).collectSpot).toBeNull()
  })

  it('calls only the oldest customer the carried paint is for', () => {
    const state = run(
      shop({
        p1: BEHIND(7),
        cans: [finished('can-1', HELD())],
        orders: [order(1), order(2)],
        customers: [waiting(1, { x: 10, y: 9 }), waiting(2, { x: 8, y: 9 })],
      }),
      1
    )
    expect(customer(state, 1).collectSpot).not.toBeNull()
    expect(customer(state, 2).collectSpot).toBeNull()
  })

  it('calls the next customer the carried paint fits when the oldest is already called', () => {
    const state = run(
      shop({
        p1: BEHIND(7),
        cans: [ready('can-1', PICKUP(0), 1, 0), finished('can-2', HELD())],
        orders: [order(1, 2), order(2)],
        customers: [waiting(1, { x: 10, y: 9 }), waiting(2, { x: 8, y: 9 })],
      }),
      1
    )
    // Customer 1 comes for their bundle; p1's can calls customer 2, nearest p1.
    expect(customer(state, 1).collectSpot).toEqual({ x: 3, y: 7 })
    expect(customer(state, 2).collectSpot).toEqual({ x: 7, y: 7 })
  })

  it('takes turns when there are more bundles than spots at the pickup area', () => {
    let state = shop({
      cans: [
        ready('can-1', PICKUP(0), 1, 0),
        ready('can-2', PICKUP(1), 2, 0),
        ready('can-3', PICKUP(2), 3, 0),
      ],
      orders: [order(1), order(2), order(3)],
      customers: [
        waiting(1, { x: 10, y: 9 }),
        waiting(2, { x: 8, y: 9 }),
        waiting(3, { x: 5, y: 9 }),
      ],
    })
    state = run(state, 1)
    // The pickup area has one collection spot: oldest order first; the others keep waiting.
    expect(customer(state, 1).collectSpot).toEqual({ x: 3, y: 7 })
    expect(customer(state, 2).collectSpot).toBeNull()
    expect(customer(state, 3).collectSpot).toBeNull()
    // Customer 1 takes the bundle from slot 0; once they've stepped off it, the spot goes to
    // customer 2, then 3.
    state = runUntil(state, leaving(1))
    state = runUntil(state, (s) => customer(s, 2).collectSpot !== null, 60)
    expect(customer(state, 2).collectSpot).toEqual({ x: 3, y: 7 })
    expect(customer(state, 1).tile).not.toEqual({ x: 3, y: 7 })
    expect(customer(state, 3).collectSpot).toBeNull()
  })

  it('keeps losing patience while collecting, and gives up from the spot', () => {
    let state = shop({
      cans: [ready('can-1', PICKUP(0), 1, 0)],
      customers: [waiting(1, { x: 10, y: 9 }, 40)],
    })
    state = run(state, 10)
    expect(customer(state).collectSpot).not.toBeNull()
    expect(customer(state).patience).toBe(30)
    state = run(state, 30)
    expect(customer(state)).toMatchObject({ phase: 'leaving', exit: 'angry', collectSpot: null })
    // The bundle is plain finished paint again.
    expect(state.cans[0]).toMatchObject({ state: 'finished', assignment: null })
  })
})

describe('handing over across the desk', () => {
  it('lets the customer take a single-can bundle from its pickup slot: paid once, no walk-out tip', () => {
    let state = shop({ p1: AT_PICKUP_0, cans: [ready('can-1', PICKUP(0), 1, 0)] })
    // Until the customer is there, interact picks the bundle up.
    expect(findFocus(state, 'p1', NO_ARRIVALS)?.action).toBe('pickUp')
    const before = state.cash
    state = runUntil(run(state, 1), (s) => s.cans.length === 0)
    const tip = Math.floor(PRICE * 0.1 + 0.5)
    expect(state.cash).toBe(before + PRICE + tip)
    expect(state.moneyEvents.map((e) => e.kind)).toEqual(['sale', 'tip'])
    expect(state.stats).toMatchObject({ cansSold: 1, sales: PRICE, tips: tip, customersServed: 1 })
    expect(customer(state)).toMatchObject({
      phase: 'leaving',
      exit: 'happy',
      collectSpot: null,
      tile: { x: 3, y: 7 },
    })
    expect(state.orders).toEqual([])
    // Nothing more, however often interact is pressed.
    const again = run(press(state), 5)
    expect(again.cash).toBe(state.cash)
  })

  it('lets the customer take a whole bundle at once and leave', () => {
    let state = shop({
      p1: AT_PICKUP_2,
      cans: [ready('can-1', PICKUP(2), 1, 0), ready('can-2', PICKUP(2), 1, 1)],
      orders: [order(1, 2)],
    })
    state = run(state, 1)
    expect(customer(state).collectSpot).toEqual({ x: 3, y: 7 })
    const before = state.cash
    const done = runUntil(state, leaving())
    expect(done.cans).toEqual([])
    expect(done.stats.cansSold).toBe(2)
    expect(done.cash).toBe(before + 2 * PRICE + Math.floor(2 * PRICE * 0.1 + 0.5))
  })

  it('sends the customer back to their wait spot after part of an order', () => {
    let state = shop({
      p1: AT_PICKUP_0,
      cans: [ready('can-1', PICKUP(0), 1, 0)],
      orders: [order(1, 2)],
    })
    state = runUntil(run(state, 1), (s) => s.cans.length === 0)
    expect(state.stats.cansSold).toBe(1)
    expect(state.orders[0].items.map((i) => i.status)).toEqual(['delivered', 'toDo'])
    expect(customer(state)).toMatchObject({ phase: 'waiting', collectSpot: null })
    state = walkUntilAt(state, { x: 10, y: 9 })
    expect(customer(state).phase).toBe('waiting')
  })

  it('takes a carried can across the desk, ahead of setting it aside', () => {
    let state = shop({ p1: AT_PICKUP_2, cans: [finished('can-1', HELD())] })
    // Before the customer comes up, interact sets the can aside in the pickup area.
    expect(findFocus(state, 'p1', NO_ARRIVALS)?.action).toBe('place')
    state = run(state, 1)
    expect(customer(state).collectSpot).toEqual({ x: 3, y: 7 })
    state = walkUntilAt(state, { x: 3, y: 7 })
    expect(findFocus(state, 'p1', NO_ARRIVALS)).toEqual({
      stationId: 'customer-1',
      slot: null,
      action: 'deliver',
    })
    const before = state.cash
    const done = press(state)
    expect(done.cans).toEqual([])
    expect(done.cash).toBe(before + PRICE + Math.floor(PRICE * 0.1 + 0.5))
    expect(done.moneyEvents.some((e) => e.kind === 'walkOut')).toBe(false)
  })

  it('takes a carried can across the front counter', () => {
    let state = run(shop({ p1: BEHIND(7), cans: [finished('can-1', HELD())] }), 1)
    state = walkUntilAt(state, { x: 7, y: 7 })
    expect(findFocus(state, 'p1', NO_ARRIVALS)?.action).toBe('deliver')
    // Out of reach from two tiles along the desk.
    const far = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...BEHIND(5) } : p)),
    }
    expect(findFocus(far, 'p1', NO_ARRIVALS)?.action).not.toBe('deliver')
    const done = press(state)
    expect(done.stats.cansSold).toBe(1)
    expect(customer(done).phase).toBe('leaving')
  })

  it('serves first only at its own station or when it is no farther than the alternative', () => {
    // The customer collects at the front counter's west spot; p1 carries their paint.
    const atSpot: Customer = {
      ...waiting(1, { x: 10, y: 9 }),
      x: center(4),
      y: center(7),
      tile: { x: 4, y: 7 },
      collectSpot: { x: 4, y: 7 },
    }
    const at = (x: number) =>
      shop({ p1: { x, y: 5600 }, cans: [finished('can-1', HELD())], customers: [atSpot] })
    // Nearer the pickup area's slot 2 than the counter: setting the can aside there wins.
    expect(findFocus(at(3800), 'p1', NO_ARRIVALS)).toEqual({
      stationId: 'pickup-area',
      slot: 2,
      action: 'place',
    })
    // Nearer the customer: handing it across the counter wins (over the counter's own slot too).
    expect(findFocus(at(4300), 'p1', NO_ARRIVALS)).toEqual({
      stationId: 'customer-1',
      slot: null,
      action: 'deliver',
    })
    expect(findFocus(at(4500), 'p1', NO_ARRIVALS)?.action).toBe('deliver')
  })

  it('goes back to waiting if the paint leaves the desk', () => {
    let state = run(shop({ p1: BEHIND(7), cans: [finished('can-1', HELD())] }), 1)
    expect(customer(state).collectSpot).not.toBeNull()
    // The can goes into the bin instead: nobody carries their paint any more.
    state = { ...state, cans: [] }
    state = run(state, 1)
    expect(customer(state).collectSpot).toBeNull()
    expect(walkUntilAt(state, { x: 10, y: 9 })).toBeTruthy()
  })
})

describe('setting paint out on the counter (4.4)', () => {
  it('calls the customer it is for, who takes it by themselves: paid once, no walk-out tip', () => {
    let state = shop({ p1: BEHIND(7), cans: [finished('can-1', HELD())] })
    const focus = findFocus(state, 'p1', NO_ARRIVALS)
    expect(focus).toEqual({ stationId: 'front-counter', slot: 3, action: 'place' })
    const hud = selectPlayerHud(state, 'p1', NO_ARRIVALS).focus
    expect(hud && promptText(hud.action, hud.stationType, hud.detail)).toMatch(
      /^Set .+ out for customer #1$/
    )
    state = press(state)
    expect(state.cans[0].location).toEqual(COUNTER(3))
    // The player walks off; the customer still comes for it, to the spot in front of it.
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AWAY } : p)),
    }
    state = run(state, 1)
    expect(customer(state).collectSpot).toEqual({ x: 7, y: 7 })
    const before = state.cash
    const done = runUntil(state, leaving())
    const tip = Math.floor(PRICE * 0.1 + 0.5)
    expect(customer(done)).toMatchObject({ tile: { x: 7, y: 7 }, exit: 'happy' })
    expect(done.cans).toEqual([])
    expect(done.orders).toEqual([])
    expect(done.cash).toBe(before + PRICE + tip)
    expect(done.stats).toMatchObject({ cansSold: 1, sales: PRICE, tips: tip, customersServed: 1 })
    expect(done.moneyEvents.some((e) => e.kind === 'walkOut')).toBe(false)
    // Paid once.
    expect(run(done, 30).cash).toBe(done.cash)
  })

  it('works from a pickup slot too, for a finished can set there without a bundle', () => {
    const state = run(shop({ cans: [finished('can-1', PICKUP(1))] }), 1)
    expect(customer(state).collectSpot).toEqual({ x: 3, y: 7 })
    const done = runUntil(state, leaving())
    expect(done.cans).toEqual([])
    expect(done.stats.cansSold).toBe(1)
  })

  it('lets a multi-can order take each can as it arrives', () => {
    let state = shop({ cans: [finished('can-1', COUNTER(0))], orders: [order(1, 2)] })
    state = runUntil(run(state, 1), (s) => s.cans.length === 0)
    expect(state.orders[0].items.map((i) => i.status)).toEqual(['delivered', 'toDo'])
    expect(customer(state)).toMatchObject({ phase: 'waiting', collectSpot: null })
    // The second can, a while later at the other end of the counter.
    state = run(state, 20)
    state = { ...state, cans: [finished('can-2', COUNTER(3))] }
    state = run(state, 1)
    expect(customer(state).collectSpot).toEqual({ x: 7, y: 7 })
    const done = runUntil(state, leaving())
    expect(done.orders).toEqual([])
    expect(done.stats).toMatchObject({ cansSold: 2, customersServed: 1 })
    expect(done.moneyEvents.some((e) => e.kind === 'walkOut')).toBe(false)
  })

  it('goes to the oldest of two customers it matches; a second can goes to the other', () => {
    let state = shop({
      cans: [finished('can-1', COUNTER(1))],
      orders: [order(1), order(2)],
      customers: [waiting(1, { x: 10, y: 9 }), waiting(2, { x: 8, y: 9 })],
    })
    state = run(state, 1)
    expect(customer(state, 1).collectSpot).toEqual({ x: 5, y: 7 })
    expect(customer(state, 2).collectSpot).toBeNull()
    state = { ...state, cans: [...state.cans, finished('can-2', COUNTER(2))] }
    state = run(state, 1)
    expect(customer(state, 2).collectSpot).toEqual({ x: 6, y: 7 })
    state = runUntil(state, (s) => s.stats.customersServed === 2)
    expect(state.cans).toEqual([])
    expect(state.stats).toMatchObject({ cansSold: 2, customersServed: 2 })
  })

  it('sends the customer back when the can is picked back up before they get there', () => {
    let state = run(shop({ p1: BEHIND(5), cans: [finished('can-1', COUNTER(1))] }), 1)
    expect(customer(state).collectSpot).toEqual({ x: 5, y: 7 })
    state = run(state, 5)
    expect(findFocus(state, 'p1', NO_ARRIVALS)).toEqual({
      stationId: 'front-counter',
      slot: 1,
      action: 'pickUp',
    })
    // Picked up, then carried out onto the shop floor (behind the desk it would still call them).
    state = press(state)
    expect(state.cans[0].location).toEqual(HELD())
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === 'p1' ? { ...p, x: center(12), y: center(10) } : p
      ),
    }
    state = run(state, 1)
    expect(customer(state).collectSpot).toBeNull()
    state = walkUntilAt(state, { x: 10, y: 9 })
    expect(state.stats.cansSold).toBe(0)
    expect(state.cans).toHaveLength(1)
  })

  it('takes only the cans at the station they stand in front of, then goes to the other', () => {
    // A two-can order: one can on the counter's east end, one loose in the pickup area.
    let state = shop({
      cans: [finished('can-1', COUNTER(3)), finished('can-2', PICKUP(1))],
      orders: [order(1, 2)],
    })
    state = run(state, 1)
    expect(customer(state).collectSpot).toEqual({ x: 7, y: 7 })
    state = runUntil(state, (s) => s.stats.cansSold === 1)
    expect(customer(state).tile).toEqual({ x: 7, y: 7 })
    expect(state.cans.map((c) => c.id)).toEqual(['can-2'])
    // Then over to the pickup area for the other.
    expect(customer(state).collectSpot).toEqual({ x: 3, y: 7 })
    const done = runUntil(state, leaving())
    expect(customer(done).tile).toEqual({ x: 3, y: 7 })
    expect(done.stats).toMatchObject({ cansSold: 2, customersServed: 1 })
  })

  it('keeps the spot a collector already stands on, and never sends one to an occupied spot', () => {
    // Customer 2 stands on the counter's west spot; customer 1's can is in front of it.
    const there: Customer = {
      ...waiting(2, { x: 8, y: 9 }),
      x: center(4),
      y: center(7),
      tile: { x: 4, y: 7 },
    }
    const state = run(
      shop({
        cans: [finished('can-1', COUNTER(0))],
        orders: [order(1), { ...order(2), items: [{ ...SKY_BLUE, sheen: 'semiGloss' }] }],
        customers: [waiting(1, { x: 10, y: 9 }), there],
      }),
      1
    )
    expect(customer(state, 1).collectSpot).toEqual({ x: 5, y: 7 })
    // A customer already on a counter spot collects from there rather than walking to the nearest.
    const onSpot: Customer = {
      ...waiting(1, { x: 10, y: 9 }),
      x: center(6),
      y: center(7),
      tile: { x: 6, y: 7 },
    }
    const stays = run(shop({ cans: [finished('can-1', COUNTER(0))], customers: [onSpot] }), 1)
    // Sent to where they stand, so they take it at once.
    expect(stays.stats.cansSold).toBe(1)
    expect(customer(stays)).toMatchObject({ phase: 'leaving', tile: { x: 6, y: 7 } })
  })

  it('leaves paint nobody ordered on the counter', () => {
    const other = testCan('can-1', COUNTER(0), finishedCanContents('BLU-02', 'semiGloss'))
    const state = run(shop({ cans: [other] }), 200)
    expect(customer(state)).toMatchObject({ phase: 'waiting', collectSpot: null })
    expect(state.cans).toEqual([other])
  })
})

describe('the walk-out tip', () => {
  const OUT = { x: center(10), y: center(9) - 400 }

  it('is 5% of the order total, rounded once to whole dollars', () => {
    expect(CONFIG.pricing.walkOutTipPercent).toBe(5)
    expect(walkOutTipFor(26)).toBe(1)
    expect(walkOutTipFor(30)).toBe(2)
    expect(walkOutTipFor(52)).toBe(3)
    expect(
      walkOutTipFor(20, { ...CONFIG, pricing: { ...CONFIG.pricing, walkOutTipPercent: 0 } })
    ).toBe(0)
  })

  it('is paid once, when walking out completes the order, with its own floating amount', () => {
    const items = [{ ...SKY_BLUE }, { ...SKY_BLUE }]
    let state = shop({
      p1: OUT,
      cans: [finished('can-1', HELD())],
      orders: [{ ...order(1), items }],
    })
    // The first can: paid, no tips yet.
    state = press(state)
    expect(state.moneyEvents.map((e) => e.kind)).toEqual(['sale'])
    // The second completes the order: the tip and the walk-out tip on the whole order.
    state = { ...state, cans: [finished('can-2', HELD())] }
    const before = state.cash
    const done = press(state)
    const total = 2 * PRICE
    const extra = walkOutTipFor(total)
    expect(extra).toBe(3)
    expect(done.cash).toBe(before + PRICE + Math.floor(total * 0.1 + 0.5) + extra)
    const events = done.moneyEvents.filter((e) => e.tick === state.tick)
    expect(events.map((e) => [e.kind, e.amount])).toEqual([
      ['sale', PRICE],
      ['tip', Math.floor(total * 0.1 + 0.5)],
      ['walkOut', extra],
    ])
    expect(done.stats.tips).toBe(Math.floor(total * 0.1 + 0.5) + extra)
    // Nothing more, however often interact is pressed.
    const again = run(press(press(done)), 3)
    expect(again.cash).toBe(done.cash)
    expect(again.stats).toEqual(done.stats)
  })

  it('is not paid when the order is completed across the desk', () => {
    let state = shop({ p1: OUT, cans: [finished('can-1', HELD())], orders: [order(1, 2)] })
    state = press(state)
    expect(state.stats.cansSold).toBe(1)
    // The second can is handed across the desk from the pickup area.
    state = {
      ...state,
      cans: [ready('can-2', PICKUP(0), 1, 1)],
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_PICKUP_0 } : p)),
    }
    const done = runUntil(run(state, 1), (s) => s.orders.length === 0)
    expect(done.stats.cansSold).toBe(2)
    expect(done.moneyEvents.some((e) => e.kind === 'walkOut')).toBe(false)
  })

  it('is not paid from the employee opening, which is behind the desk', () => {
    const state = shop({
      p1: { x: center(12), y: center(6) },
      cans: [finished('can-1', HELD())],
      customers: [{ ...waiting(1, { x: 12, y: 7 }) }],
    })
    expect(findFocus(state, 'p1', NO_ARRIVALS)?.action).toBe('deliver')
    const done = press(state)
    expect(done.stats.cansSold).toBe(1)
    expect(done.moneyEvents.some((e) => e.kind === 'walkOut')).toBe(false)
  })
})
