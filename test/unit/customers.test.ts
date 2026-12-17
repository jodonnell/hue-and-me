// @vitest-environment node
import {
  CONFIG,
  allUnlocks,
  colorByCode,
  colorWeight,
  complexity,
  createGame,
  customerMood,
  customerSettings,
  customerQueue,
  daySchedule,
  findFocus,
  openStore,
  nextStep,
  orderItemAmount,
  queueSpots,
  recipeOunces,
  registerStatus,
  secondsToTicks,
  spawnCustomer,
  tick,
  tileAt,
  unavailableReason,
  waitSpots,
  type Config,
  type Customer,
  type GameState,
  type TickInputs,
} from '@/src/sim'
import { configWithStore, gameWithPlayers, openDay } from './simHelpers'

const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
/** Where a player stands to use the register (north of it, in the starting store). */
const AT_REGISTER = { x: center(1), y: center(5) }
const ASIDE = { x: center(11), y: center(3) }
const ORDER_TICKS = secondsToTicks(CONFIG.customers.orderSeconds)

function run(state: GameState, ticks: number, config: Config = CONFIG, inputs: TickInputs = {}) {
  let s = state
  for (let i = 0; i < ticks; i++) s = tick(s, inputs, config)
  return s
}

/** A store without automatic arrivals, players placed where given. */
function quietGame(
  p1: { x: number; y: number } = ASIDE,
  p2: { x: number; y: number } = { x: center(9), y: center(3) }
): GameState {
  const game = createGame(1, NO_ARRIVALS)
  return {
    ...game,
    day: openDay(),
    players: game.players.map((p) => ({ ...p, ...(p.id === 'p1' ? p1 : p2) })),
  }
}

function spawn(state: GameState, config: Config = NO_ARRIVALS): GameState {
  const result = spawnCustomer(state, config)
  if (!result.ok) throw new Error(result.reason)
  return result.value
}

/** Spawns `count` customers, letting each clear the entrance first. */
function spawnSeveral(state: GameState, count: number): GameState {
  let s = state
  for (let i = 0; i < count; i++) s = run(spawn(s), 20, NO_ARRIVALS)
  return s
}

/** Ticks until nobody moves (at most `limit` ticks). */
function settle(state: GameState, config: Config = NO_ARRIVALS, limit = 600): GameState {
  let s = state
  for (let i = 0; i < limit; i++) {
    s = tick(s, {}, config)
    if (s.customers.every((c) => !c.moving)) return tick(s, {}, config)
  }
  throw new Error('customers never settled')
}

function customer(state: GameState, id: string): Customer {
  const found = state.customers.find((c) => c.id === id)
  if (!found) throw new Error(`missing ${id}`)
  return found
}

/** The first `ticks` arrival ticks (tick, customer id) from a seed. */
function arrivals(seed: number, ticks: number, config: Config = CONFIG) {
  let s = openStore(createGame(seed, config), config)
  // Players out of the way of the entrance, as at the start.
  const seen: { tick: number; id: string }[] = []
  for (let i = 0; i < ticks; i++) {
    const before = s.customers.length
    s = tick(s, {}, config)
    if (s.customers.length > before) seen.push({ tick: s.tick, id: s.customers.at(-1)!.id })
  }
  return { seen, state: s }
}

describe('customer arrivals', () => {
  /** Customers who never give up, so nobody leaves while arrivals are checked. */
  const patient: Config = {
    ...CONFIG,
    customers: { ...CONFIG.customers, queuePatienceSeconds: 1e4 },
  }

  it('starts before opening with no customers and nobody scheduled', () => {
    const game = createGame(5)
    expect(game.day.phase).toBe('beforeOpening')
    expect(game.customers).toEqual([])
    expect(game.orders).toEqual([])
    expect(game.day.arrivals).toEqual([])
    expect(run(game, 20 * 60).customers).toEqual([])
  })

  it("brings the first customer in from outside the entrance on the day's schedule", () => {
    const opened = openStore(createGame(5))
    const first = opened.day.arrivals[0].tick
    const before = run(opened, first - opened.tick - 1)
    expect(before.customers).toEqual([])
    const after = tick(before, {})
    expect(after.customers).toHaveLength(1)
    const c = after.customers[0]
    expect(c.id).toBe('customer-1')
    expect(tileAt(after.layout, c.tile.x, c.tile.y)?.kind).toBe('entrance')
    // Starts outside the store (south of the entrance row), walking in.
    expect(c.y).toBeGreaterThan(after.layout.height * SCALE - SCALE / 2)
    expect(c.phase).toBe('queueing')
    expect(c.orderSize).toBe(opened.day.arrivals[0].cans)
    expect(c.look).toBeGreaterThanOrEqual(0)
    expect(c.look).toBeLessThan(CONFIG.customers.looks)
    expect(after.day.arrivals).toEqual(opened.day.arrivals.slice(1))
  })

  it('brings every scheduled customer in on time, the same way for the same seed', () => {
    const ticks = secondsToTicks(CONFIG.days.openSeconds)
    const a = arrivals(42, ticks, patient)
    const b = arrivals(42, ticks, patient)
    expect(a.seen).toEqual(b.seen)
    expect(a.state).toEqual(b.state)
    // Nobody takes orders here, so once the queue is full the rest wait for room.
    const schedule = daySchedule(createGame(42).day.seed, 1, createGame(42).unlocks).map(
      (s) => s.tick
    )
    const queue = queueSpots(a.state.layout).length
    expect(a.seen.length).toBeGreaterThanOrEqual(Math.min(queue, schedule.length))
    expect(a.seen.map((s) => s.tick)).toEqual(schedule.slice(0, a.seen.length))
    // Ids in order, never reused.
    expect(a.seen.map((s) => s.id)).toEqual(a.seen.map((_, i) => `customer-${i + 1}`))
  })

  it('differs between seeds', () => {
    const ticks = secondsToTicks(CONFIG.days.openSeconds)
    const results = [1, 2, 3, 4].map((seed) => JSON.stringify(arrivals(seed, ticks).seen))
    expect(new Set(results).size).toBeGreaterThan(1)
  })

  it('stops arrivals when the queue is full and never exceeds maxInStore', () => {
    const busy: Config = {
      ...patient,
      days: {
        ...patient.days,
        demand: [{ fromDay: 1, cans: { min: 40, max: 40 } }],
      },
    }
    let s = openStore(createGame(9, busy), busy)
    for (let i = 0; i < secondsToTicks(CONFIG.days.openSeconds); i++) {
      s = tick(s, {}, busy)
      expect(s.customers.length).toBeLessThanOrEqual(CONFIG.customers.maxInStore)
      expect(customerQueue(s).length).toBeLessThanOrEqual(queueSpots(s.layout).length)
    }
    expect(customerQueue(s)).toHaveLength(queueSpots(s.layout).length)
  })

  it('refuses a spawn while the store is closed', () => {
    expect(spawnCustomer(createGame(1), NO_ARRIVALS)).toEqual({
      ok: false,
      reason: 'The store is closed.',
    })
  })

  it('refuses a spawn when the queue is full or the entrance is blocked', () => {
    let s = spawnSeveral(quietGame(), queueSpots(quietGame().layout).length)
    expect(spawnCustomer(s, NO_ARRIVALS)).toEqual({ ok: false, reason: 'The queue is full.' })
    s = quietGame({ x: center(6), y: center(12) }, { x: center(7), y: center(12) })
    expect(spawnCustomer(s, NO_ARRIVALS)).toEqual({
      ok: false,
      reason: 'The entrance is blocked.',
    })
  })

  it('survives a JSON round trip mid-walk and carries on identically', () => {
    const s = run(spawnSeveral(quietGame(), 2), 7, NO_ARRIVALS)
    const copy = JSON.parse(JSON.stringify(s)) as GameState
    expect(run(copy, 50, NO_ARRIVALS)).toEqual(run(s, 50, NO_ARRIVALS))
  })
})

describe('the queue', () => {
  it('lines customers up on the queue spots in arrival order, front at the register', () => {
    const s = settle(spawnSeveral(quietGame(), 3))
    const spots = queueSpots(s.layout)
    expect(spots[0]).toEqual({ x: 1, y: 7 })
    expect(s.customers.map((c) => c.tile)).toEqual(spots.slice(0, 3))
    expect(customerQueue(s).map((c) => c.id)).toEqual(['customer-1', 'customer-2', 'customer-3'])
    for (const c of s.customers) {
      expect(c.x).toBe(center(c.tile.x))
      expect(c.y).toBe(center(c.tile.y))
    }
  })

  it('moves everyone up when the front customer has ordered', () => {
    let s = settle(spawnSeveral(quietGame(AT_REGISTER), 3))
    s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    s = settle(run(s, ORDER_TICKS, NO_ARRIVALS))
    expect(customer(s, 'customer-1').phase).toBe('waiting')
    const spots = queueSpots(s.layout)
    expect(customer(s, 'customer-2').tile).toEqual(spots[0])
    expect(customer(s, 'customer-3').tile).toEqual(spots[1])
  })
})

describe('taking orders', () => {
  it('offers the order of the first customer once they stand at the register', () => {
    let s = spawn(quietGame(AT_REGISTER))
    // On the way: the register says so and does nothing.
    s = run(s, 10, NO_ARRIVALS)
    expect(registerStatus(s).kind).toBe('onTheWay')
    const waiting = findFocus(s, 'p1', NO_ARRIVALS)
    expect(waiting).toEqual({ stationId: 'register', slot: null, action: 'unavailable' })
    expect(unavailableReason(s, 'p1', waiting)).toBe('The next customer is still on the way.')
    const pressedEarly = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    expect(pressedEarly.customers[0].phase).toBe('queueing')

    s = settle(s)
    expect(findFocus(s, 'p1', NO_ARRIVALS)).toEqual({
      stationId: 'register',
      slot: null,
      action: 'takeOrder',
    })
  })

  it('offers nothing at the register with nobody queueing', () => {
    const s = quietGame(AT_REGISTER)
    expect(findFocus(s, 'p1', NO_ARRIVALS)).toBeNull()
  })

  it('reveals a one-can order of unlocked paint shortly after Interact', () => {
    let s = settle(spawn(quietGame(AT_REGISTER)))
    s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    const c = s.customers[0]
    expect(c.phase).toBe('ordering')
    expect(c.ordering?.playerId).toBe('p1')
    expect(s.orders).toEqual([])
    // Patience is paused while ordering; the player is free to walk.
    const ordering = run(s, ORDER_TICKS - 2, NO_ARRIVALS, { p1: { moveX: 1, moveY: 0 } })
    expect(ordering.customers[0].patience).toBe(c.patience)
    expect(ordering.customers[0].phase).toBe('ordering')
    expect(ordering.orders).toEqual([])

    s = run(s, ORDER_TICKS - 1, NO_ARRIVALS)
    expect(s.orders).toHaveLength(1)
    const [order] = s.orders
    expect(order.number).toBe(1)
    expect(order.customerId).toBe('customer-1')
    expect(order.items).toHaveLength(1)
    expect(s.unlocks.colors).toContain(order.items[0].color)
    expect(s.unlocks.sheens).toContain(order.items[0].sheen)
    expect(order.items[0].status).toBe('toDo')
    expect(s.nextOrderNumber).toBe(2)

    const after = s.customers[0]
    expect(after.phase).toBe('waiting')
    expect(after.orderNumber).toBe(1)
    expect(after.ordering).toBeNull()
    // Production patience by complexity, within the variation.
    const color = colorByCode(order.items[0].color)!
    const base =
      CONFIG.customers.productionPatienceSeconds[complexity(recipeOunces(color)) - 1] * 20
    const spread = CONFIG.customers.patienceVariationSeconds * 20
    expect(after.patienceTotal).toBe(after.patience)
    expect(Math.abs(after.patienceTotal - base)).toBeLessThanOrEqual(spread)
    // Off to browse an aisle.
    expect(waitSpots(s.layout).browse).toContainEqual(after.waitSpot)
  })

  it('makes order sizes come from config', () => {
    const config: Config = {
      ...NO_ARRIVALS,
      customers: { ...NO_ARRIVALS.customers, orderSize: { min: 3, max: 3 } },
    }
    let s = settle(spawn(quietGame(AT_REGISTER), config), config)
    s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, config)
    s = run(s, ORDER_TICKS, config)
    expect(s.orders[0].items).toHaveLength(3)
  })

  it('asks for each can’s amount by the day’s weights (7.2)', () => {
    const config: Config = {
      ...NO_ARRIVALS,
      customers: { ...NO_ARRIVALS.customers, orderSize: { min: 8, max: 8 } },
    }
    const place = (c: Config) => {
      let s = settle(spawn(quietGame(AT_REGISTER), c), c)
      s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, c)
      return run(s, ORDER_TICKS, c)
    }
    const s = place(config)
    const [order] = s.orders
    // Each item's amount is drawn from the seed, the order number and the item alone.
    expect(order.items.map((i) => i.amount)).toEqual(
      order.items.map((_, i) => orderItemAmount(s.day.seed, s.day.number, order.number, i, config))
    )
    for (const i of order.items) expect([200, 400, 600, 800]).toContain(i.amount)
    // Only 4 oz cans when the weights say so.
    const halves: Config = {
      ...config,
      customers: { ...config.customers, amountWeights: [{ fromDay: 1, byOunces: { 4: 1 } }] },
    }
    expect(place(halves).orders[0].items.map((i) => i.amount)).toEqual(Array(8).fill(400))
    // Drawing amounts leaves the colors and sheens as they were.
    expect(place(halves).orders[0].items.map((i) => [i.color, i.sheen])).toEqual(
      order.items.map((i) => [i.color, i.sheen])
    )
  })

  it('picks colors by the weights for their complexity from the day the weights start', () => {
    // 5.6: the late game favours harder colors (`customers.colorWeights`).
    const config: Config = {
      ...NO_ARRIVALS,
      customers: {
        ...NO_ARRIVALS.customers,
        orderSize: { min: 8, max: 8 },
        colorWeights: [{ fromDay: 21, byComplexity: [0, 0, 0, 1] }],
      },
    }
    const orderOn = (day: number) => {
      const game = quietGame(AT_REGISTER)
      let s: GameState = {
        ...game,
        unlocks: allUnlocks(config),
        day: { ...game.day, number: day },
      }
      s = settle(spawn(s, config), config)
      s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, config)
      s = run(s, ORDER_TICKS, config)
      return s.orders[0].items.map((item) => complexity(recipeOunces(colorByCode(item.color)!)))
    }
    expect(orderOn(21)).toEqual(Array(8).fill(4))
    expect(orderOn(20).some((c) => c < 4)).toBe(true)
  })

  it('weighs colors evenly until day 21, then favours harder ones', () => {
    const byCode = (code: string) => colorByCode(code)!
    for (const code of ['WHT-01', 'BLU-02', 'GRN-02', 'PUR-05']) {
      expect(colorWeight(byCode(code), 20)).toBe(1)
    }
    expect(colorWeight(byCode('WHT-01'), 21)).toBe(1)
    expect(colorWeight(byCode('BLU-02'), 21)).toBe(2)
    expect(colorWeight(byCode('GRN-02'), 30)).toBe(3)
    expect(colorWeight(byCode('PUR-05'), 30)).toBe(3)
    // A complexity the row leaves out weighs 1; negative or broken weights never count.
    const odd: Config = {
      ...CONFIG,
      customers: {
        ...CONFIG.customers,
        colorWeights: [{ fromDay: 1, byComplexity: [-2, Number.NaN] }],
      },
    }
    expect(colorWeight(byCode('WHT-01'), 1, odd)).toBe(0)
    expect(colorWeight(byCode('BLU-02'), 1, odd)).toBe(1)
    expect(colorWeight(byCode('GRN-02'), 1, odd)).toBe(1)
  })

  it('serves only the first customer, and only one player at a time', () => {
    let s = settle(spawnSeveral(quietGame(AT_REGISTER, { x: center(4), y: center(5) }), 2))
    s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    // p2 stands next to p1 at the register: the partner is busy with this order.
    const moved = {
      ...s,
      players: s.players.map((p) =>
        p.id === 'p2' ? { ...p, x: AT_REGISTER.x + 400, y: AT_REGISTER.y } : p
      ),
    }
    const p2Focus = findFocus(moved, 'p2', NO_ARRIVALS)
    expect(p2Focus?.action).toBe('unavailable')
    expect(unavailableReason(moved, 'p2', p2Focus)).toBe('Your partner is taking this order.')
    expect(unavailableReason(moved, 'p1', findFocus(moved, 'p1', NO_ARRIVALS))).toBe(
      'Taking the order…'
    )
    // A second press changes nothing.
    const again = tick(moved, { p2: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    expect(again.customers.map((c) => c.phase)).toEqual(['ordering', 'queueing'])
    expect(again.customers[0].ordering?.playerId).toBe('p1')
  })

  it('refuses a stale seen focus', () => {
    const s = settle(spawn(quietGame(AT_REGISTER)))
    const next = tick(
      s,
      {
        p1: {
          moveX: 0,
          moveY: 0,
          action: 'interact',
          seenFocus: { stationId: 'register', slot: null, action: 'unavailable' },
        },
      },
      NO_ARRIVALS
    )
    expect(next.customers[0].phase).toBe('queueing')
  })

  it('gives each order the next number', () => {
    let s = settle(spawnSeveral(quietGame(AT_REGISTER), 2))
    for (let i = 0; i < 2; i++) {
      s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
      s = settle(run(s, ORDER_TICKS, NO_ARRIVALS))
    }
    expect(s.orders.map((o) => [o.number, o.customerId])).toEqual([
      [1, 'customer-1'],
      [2, 'customer-2'],
    ])
    expect(s.customers.map((c) => c.orderNumber)).toEqual([1, 2])
    const [a, b] = s.customers
    expect(a.waitSpot).not.toEqual(b.waitSpot)
    expect(a.tile).toEqual(a.waitSpot)
    expect(b.tile).toEqual(b.waitSpot)
  })
})

describe('patience and mood', () => {
  it('runs queue patience down one tick at a time from 45 s, never below 0', () => {
    let s = spawn(quietGame())
    const total = secondsToTicks(CONFIG.customers.queuePatienceSeconds)
    expect(s.customers[0].patience).toBe(total)
    expect(s.customers[0].patienceTotal).toBe(total)
    s = run(s, 100, NO_ARRIVALS)
    expect(s.customers[0].patience).toBe(total - 100)
    s = run(s, total - 100, NO_ARRIVALS)
    expect(s.customers[0].patience).toBe(0)
    // At zero they give up and walk out, angry.
    expect(s.customers[0].phase).toBe('leaving')
    expect(s.customers[0].exit).toBe('angry')
    expect(customerMood(s.customers[0])).toBe('angry')
    s = run(s, 10, NO_ARRIVALS)
    expect(s.customers[0].patience).toBe(0)
  })

  it('goes from happy to neutral, impatient and angry', () => {
    const mood = (share: number) => customerMood({ patience: share * 1000, patienceTotal: 1000 })
    expect(mood(1)).toBe('happy')
    expect(mood(0.75)).toBe('happy')
    expect(mood(0.74)).toBe('neutral')
    expect(mood(0.5)).toBe('neutral')
    expect(mood(0.49)).toBe('impatient')
    expect(mood(0.25)).toBe('impatient')
    expect(mood(0.24)).toBe('angry')
    expect(mood(0)).toBe('angry')
  })

  it('runs production patience down while waiting', () => {
    let s = settle(spawn(quietGame(AT_REGISTER)))
    s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    s = run(s, ORDER_TICKS, NO_ARRIVALS)
    const start = s.customers[0].patience
    s = run(s, 200, NO_ARRIVALS)
    expect(s.customers[0].patience).toBe(start - 200)
  })
})

describe('customer pathfinding', () => {
  // Employee floor along the top; a customer area with pillars; the entrance at the bottom.
  const rows = ['#######', '#,,,,,#', '#.....#', '#.#.#.#', '#.....#', '###E###']
  const config = configWithStore(rows)
  const layout = gameWithPlayers(config, {
    p1: { x: 1500, y: 1500 },
    p2: { x: 2500, y: 1500 },
  }).layout

  it('steps along a shortest path over customer tiles', () => {
    expect(nextStep(layout, { x: 1, y: 2 }, { x: 5, y: 2 })).toEqual({ x: 2, y: 2 })
    expect(nextStep(layout, { x: 3, y: 4 }, { x: 3, y: 2 })).toEqual({ x: 3, y: 3 })
    expect(nextStep(layout, { x: 3, y: 2 }, { x: 3, y: 2 })).toBeNull()
  })

  it('goes around blocked tiles and never onto employee tiles', () => {
    // (2, 2) blocked: round by the bottom row, not through the employee row above.
    expect(nextStep(layout, { x: 1, y: 2 }, { x: 5, y: 2 }, new Set(['2,2']))).toEqual({
      x: 1,
      y: 3,
    })
    // Never to an employee tile, even as the goal.
    expect(nextStep(layout, { x: 1, y: 2 }, { x: 1, y: 1 })).toBeNull()
    // No way through: wait.
    expect(nextStep(layout, { x: 1, y: 2 }, { x: 5, y: 2 }, new Set(['2,2', '1,3']))).toBeNull()
  })

  it('walks the store without entering employee tiles or walking into a player', () => {
    // A player stands in the middle of the customer area, in the way.
    const blocker = { x: center(4), y: center(9) }
    let s = spawnSeveral(quietGame(blocker), 4)
    for (let i = 0; i < 400; i++) {
      s = tick(s, {}, NO_ARRIVALS)
      for (const c of s.customers) {
        const tile = tileAt(s.layout, c.tile.x, c.tile.y)
        expect(tile?.zone).toBe('customer')
        const overlapX = Math.abs(c.x - blocker.x) < 2 * CONFIG.playerHalfSize
        const overlapY = Math.abs(c.y - blocker.y) < 2 * CONFIG.playerHalfSize
        expect(overlapX && overlapY).toBe(false)
      }
    }
    // They still got to their places.
    expect(s.customers.map((c) => c.tile)).toEqual(queueSpots(s.layout).slice(0, 4))
  })

  it('waits for a player standing on its spot, then steps in once they leave', () => {
    const onSpot = { x: center(1), y: center(7) }
    let s = settle(spawn(quietGame(onSpot)))
    const c = s.customers[0]
    expect(c.tile).not.toEqual({ x: 1, y: 7 })
    expect(Math.abs(c.tile.x - 1) + Math.abs(c.tile.y - 7)).toBe(1)
    // The player walks off east.
    s = run(s, 15, NO_ARRIVALS, { p1: { moveX: 1, moveY: 0 } })
    s = settle(s)
    expect(s.customers[0].tile).toEqual({ x: 1, y: 7 })
  })

  it('stops mid-step when a player walks into the tile it is stepping onto', () => {
    let s = spawn(quietGame())
    s = run(s, 3, NO_ARRIVALS)
    const c = s.customers[0]
    const frozen = {
      ...s,
      players: s.players.map((p) =>
        p.id === 'p1' ? { ...p, x: center(c.tile.x), y: center(c.tile.y) } : p
      ),
    }
    const next = run(frozen, 5, NO_ARRIVALS)
    expect(next.customers[0].x).toBe(c.x)
    expect(next.customers[0].y).toBe(c.y)
    expect(next.customers[0].moving).toBe(false)
  })

  it("lets two customers who each want the other one's tile pass each other", () => {
    // One stands where the other wants to go, and wants to go where the other stands (as when
    // one walks up to collect while the other walks back to wait): without passing they'd wait
    // for each other forever.
    let s = spawnSeveral(quietGame(), 2)
    const [a, b] = s.customers
    const place = (c: Customer, at: { x: number; y: number }, goal: { x: number; y: number }) => ({
      ...c,
      phase: 'waiting' as const,
      orderNumber: null,
      collectSpot: null,
      tile: at,
      x: center(at.x),
      y: center(at.y),
      waitSpot: goal,
      moving: false,
    })
    const left = { x: 3, y: 10 }
    const right = { x: 4, y: 10 }
    s = { ...s, customers: [place(a, left, right), place(b, right, left)] }
    s = settle(s)
    expect(customer(s, a.id).tile).toEqual(right)
    expect(customer(s, b.id).tile).toEqual(left)
  })

  it("doesn't block players: a player can walk through a customer", () => {
    let s = settle(spawn(quietGame({ x: center(1), y: center(8) })))
    // The customer is at (1, 7); p1 walks north up the queue column through them.
    expect(s.customers[0].tile).toEqual({ x: 1, y: 7 })
    s = run(s, 8, NO_ARRIVALS, { p1: { moveX: 0, moveY: -1 } })
    const p1 = s.players.find((p) => p.id === 'p1')!
    expect(p1.y).toBeLessThan(center(7))
  })
})

describe('room for customers', () => {
  it('keeps side spots away from the queue and the entrance', () => {
    const { browse, side } = waitSpots(quietGame().layout)
    const layout = quietGame().layout
    for (const t of [...browse, ...side]) {
      const tile = tileAt(layout, t.x, t.y)
      expect(tile?.area).not.toBe('queue')
      expect(tile?.kind).not.toBe('entrance')
    }
    for (const t of side) {
      const besideDoor = [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ].some(([dx, dy]) => tileAt(layout, t.x + dx, t.y + dy)?.kind === 'entrance')
      expect(besideDoor).toBe(false)
    }
  })

  it('lets nobody in without somewhere to wait, so no one waits in the queue or doorway', () => {
    // Customer floor: a queue column and two other tiles, one of them beside the door.
    const rows = ['#####', '#,,,#', '#,,,#', '#q..#', '#q..#', '##E##']
    const config: Config = {
      ...configWithStore(rows, {
        stations: [
          {
            id: 'register',
            type: 'register',
            x: 1,
            y: 2,
            width: 1,
            height: 1,
            facing: 'north',
            customerFacing: 'south',
            interactive: true,
            slots: 0,
            machine: null,
          },
        ],
        spawns: [
          { x: 3, y: 1 },
          { x: 2, y: 1 },
        ],
      }),
      // Nobody gives up waiting, so the wait spots stay taken.
      customers: { ...NO_ARRIVALS.customers, maxInStore: 10, productionPatienceSeconds: [1e4] },
    }
    const layout = createGame(1, config).layout
    const spots = waitSpots(layout)
    expect([...spots.browse, ...spots.side]).toEqual([
      { x: 2, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 4 },
    ])
    let s = { ...createGame(1, config), day: openDay() }
    s = {
      ...s,
      players: s.players.map((p) => ({ ...p, x: center(p.id === 'p1' ? 1 : 3), y: center(1) })),
    }
    // Serve everyone who comes, as fast as possible.
    for (let i = 0; i < 2000; i++) {
      const spawned = spawnCustomer(s, config)
      if (spawned.ok) s = spawned.value
      s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, config)
      for (const c of s.customers) {
        if (c.waitSpot) {
          expect(tileAt(s.layout, c.waitSpot.x, c.waitSpot.y)?.area).not.toBe('queue')
          expect(tileAt(s.layout, c.waitSpot.x, c.waitSpot.y)?.kind).not.toBe('entrance')
        }
      }
    }
    expect(s.customers.length).toBeLessThanOrEqual(3)
    expect(s.customers.filter((c) => c.phase === 'waiting')).toHaveLength(3)
    expect(spawnCustomer(s, config)).toEqual({
      ok: false,
      reason: 'There is nowhere for another customer to wait.',
    })
  })

  it('says when a player stands in the customer spot at the register', () => {
    let s = spawn(quietGame(AT_REGISTER, { x: center(1), y: center(7) }))
    s = run(s, 60, NO_ARRIVALS)
    expect(registerStatus(s).kind).toBe('blocked')
    expect(unavailableReason(s, 'p1', findFocus(s, 'p1', NO_ARRIVALS))).toBe(
      "Someone's standing in the customer's spot."
    )
  })
})

describe('order cap', () => {
  it('keeps orders (and customers yet to order) within maxOrders', () => {
    const config: Config = {
      ...NO_ARRIVALS,
      customers: { ...NO_ARRIVALS.customers, maxOrders: 2 },
    }
    let s = settle(spawnSeveral(quietGame(AT_REGISTER), 2), config)
    expect(spawnCustomer(s, config)).toEqual({ ok: false, reason: 'Too many open orders.' })
    for (let i = 0; i < 2; i++) {
      s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, config)
      s = settle(run(s, ORDER_TICKS, config), config)
    }
    expect(s.orders).toHaveLength(2)
    expect(spawnCustomer(s, config)).toEqual({ ok: false, reason: 'Too many open orders.' })
    // Arrivals wait too.
    const open: Config = { ...config, customers: { ...config.customers, arrivals: true } }
    s = run({ ...s, day: { ...s.day, arrivals: [{ tick: s.tick, cans: 1 }] } }, 200, open)
    expect(s.customers).toHaveLength(2)
  })

  it('does not count customers leaving without ordering', () => {
    const config: Config = {
      ...NO_ARRIVALS,
      customers: { ...NO_ARRIVALS.customers, maxOrders: 2 },
    }
    const s = settle(spawnSeveral(quietGame(AT_REGISTER), 2), config)
    expect(spawnCustomer(s, config)).toEqual({ ok: false, reason: 'Too many open orders.' })
    const gaveUp = {
      ...s,
      customers: s.customers.map((c, i) =>
        i === 0 ? { ...c, phase: 'leaving' as const, exit: 'angry' as const, waitSpot: null } : c
      ),
    }
    expect(spawnCustomer(gaveUp, config).ok).toBe(true)
  })
})

describe('customer settings', () => {
  const broken: Config = {
    ...CONFIG,
    customers: {
      ...CONFIG.customers,
      orderSize: { min: 0, max: -3 },
      productionPatienceSeconds: [],
      patienceVariationSeconds: 2.5,
      looks: 0,
      maxInStore: Number.NaN,
    },
  }

  it('rounds and orders ranges, with at least one can per order', () => {
    const settings = customerSettings(broken)
    expect(settings.orderSize).toEqual({ min: 1, max: 1 })
    expect(settings.productionPatienceSeconds.length).toBeGreaterThan(0)
    expect(settings.patienceVariationSeconds).toBe(3)
    expect(settings.looks).toBe(1)
    expect(settings.maxInStore).toBe(0)
    expect(customerSettings(CONFIG).orderSize).toEqual(CONFIG.customers.orderSize)
  })

  it("can't break a tick or make empty orders", () => {
    const config: Config = { ...broken, customers: { ...broken.customers, maxInStore: 3 } }
    let s = openStore(createGame(4, config), config)
    s = { ...s, players: s.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_REGISTER } : p)) }
    expect(() => {
      for (let i = 0; i < 20 * 60; i++) {
        s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, config)
      }
    }).not.toThrow()
    expect(s.orders.length).toBeGreaterThan(0)
    for (const order of s.orders) expect(order.items.length).toBeGreaterThanOrEqual(1)
  })
})
