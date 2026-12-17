import { describe, expect, it } from 'vitest'
import { NET_CONFIG, PROTOCOL_VERSION, decodeSnapshotState } from '../../src/net'
import {
  CONFIG,
  createGame,
  finishedCanContents,
  orderItemPrice,
  queueSpots,
  spawnCustomer,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
} from '../../src/sim'
import { netGamePair, positionOf } from './netGameHelpers'
import { testCan, openDay } from './simHelpers'

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>
const PICKUP = (slot: number): CanLocation => ({ kind: 'slot', stationId: 'pickup-area', slot })

function waiting(number: number, x: number): Customer {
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
    patience: 1500,
    patienceTotal: 1900,
    ordering: null,
    orderNumber: number,
    waitSpot: { x, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number, count = 1, status: 'toDo' | 'ready' = 'toDo'): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items: Array.from({ length: count }, () => ({
      color: 'BLU-02',
      sheen: 'matte' as const,
      amount: 800,
      status,
    })),
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

const ready = (id: string, location: CanLocation, item: number, orderNumber = 1): Can => ({
  ...testCan(id, location, { ...finishedCanContents('BLU-02', 'matte'), state: 'ready' }),
  assignment: { order: orderNumber, item },
})

/** A snapshot-shaped state with a two-can bundle in the pickup area. */
function withBundle(): Omit<GameState, 'layout'> & { layout: GameState['layout'] } {
  const game = { ...createGame(3), day: openDay() }
  return {
    ...game,
    tick: 10,
    cans: [ready('can-1', PICKUP(0), 0), ready('can-2', PICKUP(0), 1)],
    nextCanId: 3,
    customers: [waiting(1, 4)],
    orders: [order(1, 2, 'ready')],
    nextCustomerId: 2,
    nextOrderNumber: 2,
    cash: 176,
    stats: {
      cansSold: 1,
      sales: 26,
      tips: 0,
      customersServed: 0,
      customersLost: 1,
      materialCost: 0,
      waste: 0,
      walkOutTips: 0,
      spentOnCans: 0,
      spentOnBase: 0,
      spentOnIngredients: 0,
      spentOnStorage: 0,
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
      perfectMixes: 0,
      mixBonuses: 0,
    },
    moneyEvents: [{ id: 4, tick: 9, amount: 26, kind: 'sale', x: center(4), y: center(8) }],
    nextMoneyEventId: 5,
  }
}

describe('delivery in snapshots', () => {
  it('uses protocol 12 or later (serving across the desk, the walk-out tip)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(12)
  })

  it('never holds more floating amounts than a snapshot may carry', () => {
    expect(CONFIG.delivery.maxMoneyEvents).toBeLessThanOrEqual(NET_CONFIG.maxMoneyEvents)
  })

  it('carries bundles, cash, totals, floating amounts and leaving customers', () => {
    const { layout, ...rest } = withBundle()
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const leaving = {
      ...rest,
      cans: [],
      orders: [],
      customers: [{ ...waiting(1, 4), phase: 'leaving', waitSpot: null, exit: 'happy' }],
    }
    expect(decodeSnapshotState(json(leaving), layout)).toEqual(leaving)
    // Left-over paint: plain finished cans may share a pickup slot or hands.
    const leftovers = {
      ...rest,
      cans: [
        testCan('can-1', PICKUP(1), finishedCanContents('BLU-02', 'matte')),
        testCan('can-2', PICKUP(1), finishedCanContents('WHT-01', 'matte')),
      ],
      orders: [order(1)],
    }
    expect(decodeSnapshotState(json(leftovers), layout)).toEqual(leftovers)
  })

  it('refuses impossible groups, assignments and money without throwing', () => {
    const { layout, ...rest } = withBundle()
    const counter: CanLocation = { kind: 'slot', stationId: 'front-counter', slot: 0 }
    const finished = (id: string, location: CanLocation) =>
      testCan(id, location, finishedCanContents('BLU-02', 'matte'))
    const broken = [
      // Two cans in a counter slot; a ready can on the counter.
      { cans: [finished('can-1', counter), finished('can-2', counter)], orders: [order(1, 2)] },
      { cans: [ready('can-1', counter, 0), ready('can-2', PICKUP(0), 1)] },
      // A bundle mixed with left-over paint.
      { cans: [ready('can-1', PICKUP(0), 0), finished('can-2', PICKUP(0))] },
      // A ready can with no assignment, or set aside for an order that isn't there.
      {
        cans: [{ ...ready('can-1', PICKUP(0), 0), assignment: null }, ready('can-2', PICKUP(0), 1)],
      },
      { cans: [ready('can-1', PICKUP(0), 0, 7), ready('can-2', PICKUP(0), 1, 7)] },
      // Two cans for one item; an item past the end.
      { cans: [ready('can-1', PICKUP(0), 0), ready('can-2', PICKUP(0), 0)] },
      { cans: [ready('can-1', PICKUP(0), 0), ready('can-2', PICKUP(0), 5)] },
      // A finished can that claims an assignment.
      { cans: [{ ...finished('can-1', PICKUP(1)), assignment: { order: 1, item: 0 } }] },
      { cash: -1 },
      { cash: 1.5 },
      { stats: { ...rest.stats, tips: -2 } },
      { stats: undefined },
      { moneyEvents: [{ ...rest.moneyEvents[0], amount: 0 }] },
      { moneyEvents: [{ ...rest.moneyEvents[0], id: 5 }] },
      { moneyEvents: [{ ...rest.moneyEvents[0], tick: 11 }] },
      { moneyEvents: [{ ...rest.moneyEvents[0], kind: 'refund' }] },
      {
        moneyEvents: Array.from({ length: 65 }, (_, i) => ({ ...rest.moneyEvents[0], id: i + 1 })),
      },
      // An open order with nothing left to deliver; one whose customer has gone or is leaving.
      {
        cans: [],
        orders: [
          {
            ...order(1, 1),
            items: [{ color: 'BLU-02', sheen: 'matte', amount: 800, status: 'delivered' }],
          },
        ],
      },
      { cans: [], customers: [] },
      {
        cans: [],
        customers: [{ ...waiting(1, 4), phase: 'leaving', waitSpot: null, exit: 'angry' }],
      },
      // A waiting customer with an exit, a leaving one without.
      { customers: [{ ...waiting(1, 4), exit: 'happy' }] },
      { customers: [{ ...waiting(1, 4), phase: 'leaving', waitSpot: null }] },
    ]
    for (const change of broken) {
      const state = json({ ...rest, ...change })
      expect(() => decodeSnapshotState(state, layout)).not.toThrow()
      expect(decodeSnapshotState(state, layout)).toBeNull()
    }
  })
})

describe('a full order in networked play', () => {
  it('the guest takes the order and walks the can out to the customer; both see one payment', async () => {
    // Only White Matte can be ordered, so the order is known. The guest holds a finished can of
    // it at the register, where a customer is waiting.
    const config: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
    let start = createGame(11, config)
    start = {
      ...start,
      unlocks: { ...start.unlocks, colors: ['WHT-01'], sheens: ['matte'] },
      day: openDay(),
    }
    const spawned = spawnCustomer(start, config)
    if (!spawned.ok) throw new Error(spawned.reason)
    const front = queueSpots(start.layout)[0]
    const initialState: GameState = {
      ...spawned.value,
      players: spawned.value.players.map((p) =>
        p.id === 'p1' ? { ...p, x: 5500, y: 3500 } : { ...p, x: center(front.x), y: 5600 }
      ),
      cans: [
        testCan(
          'can-1',
          { kind: 'player', playerId: 'p2' },
          finishedCanContents('WHT-01', 'matte')
        ),
      ],
      nextCanId: 2,
    }
    const pair = await netGamePair({ initialState })
    // The customer walks up to the register; the guest takes their order.
    await pair.run(5000)
    expect(pair.guest.getHud().focus?.action).toBe('takeOrder')
    pair.guestKeys.press('interact')
    await pair.run(1500)
    expect(pair.host.state.orders).toHaveLength(1)
    const placed = pair.host.state.orders[0]
    expect(placed.items).toEqual([
      { color: 'WHT-01', sheen: 'matte', amount: 800, status: 'inProgress' },
    ])
    expect(pair.guest.getHud().tickets[0]).toMatchObject({ orderNumber: placed.number })

    const customer = pair.host.state.customers[0]
    expect(customer.phase).toBe('waiting')
    // The guest behind the desk holds their paint, so they've come to the desk to collect it.
    expect(customer.collectSpot).not.toBeNull()
    // Out through the employee opening at the east end of the desk, then to the customer, who
    // heads back to their wait spot once the paint has left the desk.
    const walkTo = async (target: { x?: number; y?: number }) => {
      for (let i = 0; i < 400; i++) {
        const at = positionOf(pair.host.state, 'p2')
        const dx = target.x === undefined ? 0 : target.x - at.x
        const dy = target.y === undefined ? 0 : target.y - at.y
        if (Math.abs(dx) < 150 && Math.abs(dy) < 150) break
        pair.guestKeys.walk(
          Math.abs(dx) < 150 ? 0 : dx > 0 ? 1 : -1,
          Math.abs(dy) < 150 ? 0 : dy > 0 ? 1 : -1
        )
        await pair.run(25)
      }
      pair.guestKeys.walk(0, 0)
      await pair.run(200)
    }
    await walkTo({ x: center(12) })
    await walkTo({ y: center(7) })
    // Wait at their wait spot: they come back to it (and stop next to the player on it).
    const spot = customer.waitSpot!
    for (let i = 0; i < 400; i++) {
      const them = pair.host.state.customers[0]
      if (pair.guest.getHud().focus?.action === 'deliver' && !them.moving) break
      const at = positionOf(pair.host.state, 'p2')
      // Once they've stopped next to the player on their spot, step towards them.
      const near = Math.abs(center(spot.x) - at.x) < 400 && Math.abs(center(spot.y) - at.y) < 400
      const dx = (near && !them.moving ? them.x : center(spot.x)) - at.x
      const dy = (near && !them.moving ? them.y : center(spot.y)) - at.y
      pair.guestKeys.walk(
        Math.abs(dx) < 150 ? 0 : dx > 0 ? 1 : -1,
        // Along the row in front of the desk (clear of it) first.
        Math.abs(dy) < 150 || Math.abs(dx) >= 150 ? 0 : dy > 0 ? 1 : -1
      )
      await pair.run(25)
    }
    pair.guestKeys.walk(0, 0)
    await pair.run(100)
    expect(pair.host.state.customers[0].collectSpot).toBeNull()
    expect(pair.guest.getHud().focus).toMatchObject({ stationId: customer.id, action: 'deliver' })
    expect(pair.guest.getHud().focus?.detail).toEqual({
      orderNumber: placed.number,
      color: 'WHT-01',
      cans: 1,
    })

    // Handed over: paid once, tipped (with the walk-out tip, 5% of $20), ticket gone, customer
    // off home happy, on both screens.
    const before = pair.host.state.cash
    pair.guestKeys.press('interact')
    await pair.run(400)
    const price = orderItemPrice(placed.items[0])
    const host = pair.host.state
    expect(host.cans).toEqual([])
    expect(host.orders).toEqual([])
    expect(host.stats).toMatchObject({ cansSold: 1, sales: price, customersServed: 1 })
    expect(host.cash).toBe(before + price + host.stats.tips)
    expect(host.moneyEvents.filter((e) => e.kind === 'walkOut').map((e) => e.amount)).toEqual([1])
    expect(host.stats.tips).toBeGreaterThanOrEqual(1)
    expect(host.customers[0]).toMatchObject({ phase: 'leaving', exit: 'happy' })
    expect(pair.guest.getHud().cash).toBe(host.cash)
    expect(pair.guest.getHud().tickets).toEqual([])
    expect(pair.guest.getFrame().current.stats).toEqual(host.stats)
    // A second press pays nothing more.
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(pair.host.state.cash).toBe(host.cash)
    // The floating amounts reach the guest too.
    expect(pair.hostSent.some((m) => m?.t === 'snapshot' && m.state.moneyEvents.length > 0)).toBe(
      true
    )
  })
})
