import { describe, expect, it } from 'vitest'
import { decodeSnapshotState } from '../../src/net'
import {
  CONFIG,
  createGame,
  finishedCanContents,
  orderItemPrice,
  type Can,
  type CanLocation,
  type Customer,
  type GameState,
  type Order,
} from '../../src/sim'
import { netGamePair } from './netGameHelpers'
import { testCan, openDay } from './simHelpers'

/* Serving across the desk (2.12) in snapshots and in networked play. */

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>
const PICKUP = (slot: number): CanLocation => ({ kind: 'slot', stationId: 'pickup-area', slot })

function waiting(number: number, x: number, y: number): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(x),
    y: center(y),
    tile: { x, y },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 2000,
    patienceTotal: 2200,
    ordering: null,
    orderNumber: number,
    waitSpot: { x: 10, y: 9 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number, cans = 1): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items: Array.from({ length: cans }, () => ({
      color: 'BLU-02',
      sheen: 'matte' as const,
      amount: 800,
      status: 'ready' as const,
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

/** A quiet store (no arrivals) with these players, cans, orders and customers. */
function store(
  patch: Partial<GameState>,
  p1: { x: number; y: number },
  p2: { x: number; y: number }
) {
  const game = createGame(3)
  return {
    ...game,
    tick: 10,
    nextCanId: 10,
    nextCustomerId: 5,
    nextOrderNumber: 5,
    day: openDay(),
    players: game.players.map((p) => ({ ...p, ...(p.id === 'p1' ? p1 : p2) })),
    ...patch,
  }
}

describe('collection in snapshots', () => {
  it('carries a customer collecting at the desk and the walk-out tip', () => {
    const { layout, ...rest } = store(
      {
        cans: [ready('can-1', PICKUP(0), 0)],
        customers: [{ ...waiting(1, 3, 7), collectSpot: { x: 3, y: 7 } }],
        orders: [order(1)],
        moneyEvents: [{ id: 1, tick: 9, amount: 1, kind: 'walkOut', x: 4500, y: 8500 }],
        nextMoneyEventId: 2,
      },
      { x: 11500, y: 3500 },
      { x: 10500, y: 3500 }
    )
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
  })

  it('refuses impossible collection spots without throwing', () => {
    const { layout, ...rest } = store(
      {
        cans: [],
        customers: [waiting(1, 10, 9)],
        orders: [
          {
            ...order(1),
            items: [{ color: 'BLU-02', sheen: 'matte', amount: 800, status: 'toDo' }],
          },
        ],
      },
      { x: 11500, y: 3500 },
      { x: 10500, y: 3500 }
    )
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const broken = [
      // Not a collection spot (a wait spot, the queue front, the tile beside it, outside the grid).
      { ...waiting(1, 10, 9), collectSpot: { x: 10, y: 9 } },
      { ...waiting(1, 10, 9), collectSpot: { x: 1, y: 7 } },
      { ...waiting(1, 10, 9), collectSpot: { x: 2, y: 7 } },
      { ...waiting(1, 10, 9), collectSpot: { x: 40, y: 7 } },
      { ...waiting(1, 10, 9), collectSpot: 'pickup' },
      // Missing, or while not waiting.
      { ...waiting(1, 10, 9), collectSpot: undefined },
      {
        ...waiting(1, 10, 9),
        phase: 'leaving',
        waitSpot: null,
        exit: 'happy',
        collectSpot: { x: 3, y: 7 },
      },
    ]
    for (const customer of broken) {
      const state = json({ ...rest, customers: [customer] })
      expect(() => decodeSnapshotState(state, layout)).not.toThrow()
      expect(decodeSnapshotState(state, layout)).toBeNull()
    }
    // Two customers sent to the same collection spot.
    const toDo = { color: 'BLU-02', sheen: 'matte', amount: 800, status: 'toDo' } as const
    const two = {
      ...rest,
      customers: [
        { ...waiting(1, 10, 9), collectSpot: { x: 5, y: 7 } },
        { ...waiting(2, 8, 9), waitSpot: { x: 8, y: 9 }, collectSpot: { x: 6, y: 7 } },
      ],
      orders: [
        { ...order(1), items: [toDo] },
        { ...order(2), items: [toDo] },
      ],
    }
    expect(decodeSnapshotState(json(two), layout)).toEqual(two)
    const shared = {
      ...two,
      customers: two.customers.map((c) => ({ ...c, collectSpot: { x: 5, y: 7 } })),
    }
    expect(() => decodeSnapshotState(json(shared), layout)).not.toThrow()
    expect(decodeSnapshotState(json(shared), layout)).toBeNull()
  })
})

describe('serving across the desk in networked play', () => {
  it('the customer takes a bundle from the pickup area by themselves; both see one payment', async () => {
    // A two-can bundle waits in pickup slot 0; the guest stands behind it.
    const initialState = store(
      {
        cans: [ready('can-1', PICKUP(0), 0), ready('can-2', PICKUP(0), 1)],
        customers: [waiting(1, 10, 9)],
        orders: [order(1, 2)],
      },
      { x: 11500, y: 3500 },
      { x: 2333, y: 5600 }
    )
    const pair = await netGamePair({ initialState })
    await pair.run(200)
    // The customer is on their way: until they're there, interact would pick the bundle up.
    expect(pair.host.state.customers[0].collectSpot).toEqual({ x: 3, y: 7 })
    expect(pair.guest.getHud().focus).toMatchObject({ stationId: 'pickup-area', action: 'pickUp' })
    const before = pair.host.state.cash
    await pair.run(6000)
    const host = pair.host.state
    const price = orderItemPrice(order(1).items[0])
    expect(host.cans).toEqual([])
    expect(host.orders).toEqual([])
    expect(host.stats).toMatchObject({ cansSold: 2, sales: 2 * price, customersServed: 1 })
    // The tip, but no walk-out tip.
    expect(host.cash).toBe(before + 2 * price + host.stats.tips)
    expect(host.moneyEvents.some((e) => e.kind === 'walkOut')).toBe(false)
    expect(host.customers.every((c) => c.phase === 'leaving')).toBe(true)
    expect(pair.guest.getHud().cash).toBe(host.cash)
  })

  it('the guest sets a can out on the front counter and the customer takes it, paid once', async () => {
    const initialState = store(
      {
        cans: [
          testCan(
            'can-1',
            { kind: 'player', playerId: 'p2' },
            finishedCanContents('BLU-02', 'matte')
          ),
        ],
        customers: [waiting(1, 10, 9)],
        orders: [
          {
            ...order(1),
            items: [{ color: 'BLU-02', sheen: 'matte', amount: 800, status: 'inProgress' }],
          },
        ],
      },
      { x: 11500, y: 3500 },
      { x: center(7), y: 5600 }
    )
    const pair = await netGamePair({ initialState })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({
      stationId: 'front-counter',
      action: 'place',
      detail: { orderNumber: 1 },
    })
    pair.guestKeys.press('interact')
    await pair.run(200)
    expect(pair.host.state.cans[0]?.location).toMatchObject({ stationId: 'front-counter' })
    // The guest walks off to the west; the customer still comes for the can.
    pair.guestKeys.walk(-1, 0)
    await pair.run(300)
    pair.guestKeys.walk(0, 0)
    const before = pair.host.state.cash
    await pair.run(6000)
    const host = pair.host.state
    const price = orderItemPrice(order(1).items[0])
    expect(host.cans).toEqual([])
    expect(host.stats).toMatchObject({ cansSold: 1, sales: price, customersServed: 1 })
    expect(host.cash).toBe(before + price + host.stats.tips)
    expect(host.moneyEvents.some((e) => e.kind === 'walkOut')).toBe(false)
    // Both sides agree: the same cash and stats, and the can is gone for the guest too.
    expect(pair.guest.getHud().cash).toBe(host.cash)
    const seen = pair.guest.getFrame().current
    expect(seen.cans).toEqual([])
    expect(seen.stats).toEqual(host.stats)
    expect(pair.guest.getHud().tickets).toEqual([])
  })

  it('the host hands a carried can across the front counter; the guest sees it', async () => {
    const initialState = store(
      {
        cans: [
          testCan(
            'can-1',
            { kind: 'player', playerId: 'p1' },
            finishedCanContents('BLU-02', 'matte')
          ),
        ],
        customers: [waiting(1, 10, 9)],
        orders: [
          {
            ...order(1),
            items: [{ color: 'BLU-02', sheen: 'matte', amount: 800, status: 'inProgress' }],
          },
        ],
      },
      { x: center(7), y: 5600 },
      { x: 10500, y: 3500 }
    )
    const pair = await netGamePair({ initialState })
    await pair.run(6000)
    expect(pair.host.state.customers[0].tile).toEqual({ x: 7, y: 7 })
    expect(pair.host.getHud().focus).toMatchObject({ stationId: 'customer-1', action: 'deliver' })
    const before = pair.host.state.cash
    pair.hostKeys.press('interact')
    await pair.run(400)
    const host = pair.host.state
    expect(host.stats.cansSold).toBe(1)
    expect(host.cash).toBe(before + orderItemPrice(order(1).items[0]) + host.stats.tips)
    expect(host.moneyEvents.some((e) => e.kind === 'walkOut')).toBe(false)
    expect(pair.guest.getHud().cash).toBe(host.cash)
    expect(pair.guest.getHud().tickets).toEqual([])
  })
})
