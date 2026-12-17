// @vitest-environment node
import { NET_CONFIG, PROTOCOL_VERSION } from '../../src/net/config'
import { decodeSnapshotState } from '../../src/net/gameCodec'
import { encodeMessage } from '../../src/net/protocol'
import { decodeHostMessage } from '../../src/net'
import {
  CONFIG,
  createGame,
  secondsToTicks,
  spawnCustomer,
  type Config,
  type Customer,
  type GameState,
} from '../../src/sim'
import { netGamePair } from './netGameHelpers'
import { openDay } from './simHelpers'

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const TICK_MS = 1000 / CONFIG.tickRate
const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }

/** A game with one customer standing at the front of the queue and one waiting with an order. */
function stateWithCustomers(): GameState {
  const game = { ...createGame(3, NO_ARRIVALS), day: openDay() }
  const first: Customer = {
    id: 'customer-1',
    look: 2,
    x: center(3),
    y: center(7),
    tile: { x: 3, y: 7 },
    facingX: 0,
    facingY: -1,
    moving: false,
    phase: 'queueing',
    patience: 500,
    patienceTotal: 900,
    ordering: null,
    orderNumber: null,
    waitSpot: null,
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
  const second: Customer = {
    ...first,
    id: 'customer-2',
    x: center(5),
    y: center(8) + 300,
    tile: { x: 5, y: 8 },
    moving: true,
    phase: 'waiting',
    patience: 1200,
    patienceTotal: 1900,
    orderNumber: 1,
    waitSpot: { x: 5, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
  return {
    ...game,
    customers: [first, second],
    orders: [
      {
        number: 1,
        customerId: 'customer-2',
        items: [{ color: 'BLU-02', sheen: 'matte', amount: 400, status: 'toDo' }],
        placedTick: 0,
        status: 'open',
        claims: [],
        takenBy: null,
      },
    ],
    nextCustomerId: 3,
    nextOrderNumber: 2,
    tick: 10,
  }
}

/** A new game where nobody arrives on their own (the host ticks with the default config). */
function quietGame(): GameState {
  return { ...createGame(7, NO_ARRIVALS), day: openDay() }
}

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

describe('customers in snapshots', () => {
  it('uses protocol 10 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(10)
  })

  it('keeps the sim within the snapshot limits', () => {
    expect(CONFIG.customers.maxOrders).toBeLessThanOrEqual(NET_CONFIG.maxOrders)
    expect(CONFIG.customers.maxInStore).toBeLessThanOrEqual(NET_CONFIG.maxCustomers)
    expect(CONFIG.customers.orderSize.max).toBeLessThanOrEqual(NET_CONFIG.maxOrderItems)
  })

  it('carries customers and orders', () => {
    const { layout, ...rest } = stateWithCustomers()
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    // Ordering, with who is taking the order.
    const ordering = {
      ...rest,
      customers: [
        { ...rest.customers[0], phase: 'ordering', ordering: { playerId: 'p2', doneTick: 30 } },
        rest.customers[1],
      ],
    }
    expect(decodeSnapshotState(json(ordering), layout)).toEqual(ordering)
  })

  it('refuses broken customers and orders without throwing', () => {
    const { layout, ...rest } = stateWithCustomers()
    const [first, second] = rest.customers
    const order = rest.orders[0]
    const withCustomer = (patch: Record<string, unknown>) => ({
      ...rest,
      customers: [{ ...first, ...patch }, second],
    })
    const broken: unknown[] = [
      { ...rest, customers: undefined },
      { ...rest, orders: 'none' },
      { ...rest, nextCustomerId: 0 },
      { ...rest, day: { ...rest.day, number: 0 } },
      { ...rest, customers: rest.customers.map((c) => ({ ...c, orderSize: 0 })) },
      withCustomer({ id: 'customer-3' }),
      withCustomer({ id: 'shopper-1' }),
      withCustomer({ tile: { x: 3, y: 5 }, x: center(3), y: center(5) }),
      withCustomer({ tile: { x: 5, y: 8 }, x: center(5), y: center(8) }),
      withCustomer({ x: center(3) + 2 * SCALE }),
      withCustomer({ patience: 901 }),
      withCustomer({ patienceTotal: 0, patience: 0 }),
      withCustomer({ look: CONFIG.customers.looks }),
      withCustomer({ phase: 'leaving' }),
      withCustomer({ phase: 'ordering' }),
      withCustomer({ ordering: { playerId: 'p1', doneTick: 4 } }),
      withCustomer({ orderNumber: 1 }),
      withCustomer({ waitSpot: { x: 1, y: 1 } }),
      { ...rest, customers: [first, { ...second, orderNumber: 5 }] },
      { ...rest, customers: [first, { ...second, waitSpot: null }] },
      { ...rest, orders: [{ ...order, customerId: 'customer-1' }] },
      { ...rest, orders: [{ ...order, items: [] }] },
      { ...rest, orders: [{ ...order, items: [{ ...order.items[0], color: 'XXX-99' }] }] },
      { ...rest, orders: [{ ...order, items: [{ ...order.items[0], sheen: 'glitter' }] }] },
      { ...rest, orders: [{ ...order, items: [{ ...order.items[0], status: 'lost' }] }] },
      { ...rest, orders: [{ ...order, number: 2 }] },
      { ...rest, orders: [{ ...order, placedTick: 11 }] },
      { ...rest, orders: [order, order] },
      { ...rest, customers: [first, { ...first, id: 'customer-2', tile: { x: 4, y: 7 } }, first] },
      { ...rest, customers: Array.from({ length: 65 }, () => first) },
    ]
    for (const bad of broken) {
      expect(() => decodeSnapshotState(json(bad), layout)).not.toThrow()
      expect(decodeSnapshotState(json(bad), layout)).toBeNull()
    }
  })

  it('round-trips through a snapshot message', () => {
    const { layout, ...state } = stateWithCustomers()
    const message = decodeHostMessage(
      encodeMessage({ t: 'snapshot', ack: 0, layout, state }),
      CONFIG,
      null
    )
    expect(message?.t === 'snapshot' && message.state).toEqual(state)
  })
})

describe('customers in networked play', () => {
  it('shows the guest the customers the host spawns, walking smoothly', async () => {
    const pair = await netGamePair({ initialState: quietGame() })
    await pair.run(200)
    expect(pair.host.spawnCustomer()).toBeNull()
    await pair.run(1000)
    const hostCustomers = pair.host.state.customers
    expect(hostCustomers).toHaveLength(1)
    const frame = pair.guest.getFrame()
    expect(frame.current.customers.map((c) => c.id)).toEqual(['customer-1'])
    // Drawn between two snapshots, like the partner.
    expect(frame.customerAlpha).toBeGreaterThanOrEqual(0)
    expect(frame.customerAlpha).toBeLessThanOrEqual(1)
    // A little behind the host, never ahead of it.
    const drawn = frame.current.customers[0]
    expect(Math.abs(drawn.y - hostCustomers[0].y)).toBeLessThan(SCALE)
    await pair.run(5000)
    // Settled at the front of the queue on both sides (the guest draws 2 ticks behind).
    const [guestSide] = pair.guest.getFrame().current.customers
    const [hostSide] = pair.host.state.customers
    expect({ ...guestSide, patience: 0 }).toEqual({ ...hostSide, patience: 0 })
    expect(hostSide.tile).toEqual({ x: 1, y: 7 })
    expect(hostSide.patience - guestSide.patience).toBeLessThanOrEqual(
      2 + NET_CONFIG.interpolationDelayTicks
    )
  })

  it('lets the guest take an order, and shows it the order number', async () => {
    const start = quietGame()
    const spawned = spawnCustomer(start, NO_ARRIVALS)
    if (!spawned.ok) throw new Error(spawned.reason)
    const initialState: GameState = {
      ...spawned.value,
      players: spawned.value.players.map((p) =>
        p.id === 'p2' ? { ...p, x: center(1), y: center(5) } : p
      ),
      customers: spawned.value.customers.map((c) => ({
        ...c,
        x: center(1),
        y: center(7),
        tile: { x: 1, y: 7 },
      })),
    }
    const pair = await netGamePair({ initialState })
    await pair.run(300)
    expect(pair.guest.getHud().focus?.action).toBe('takeOrder')
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(pair.host.state.customers[0].phase).toBe('ordering')
    expect(pair.host.state.customers[0].ordering?.playerId).toBe('p2')
    expect(pair.guest.getHud().focus?.reason).toBe('Taking the order…')
    await pair.run(secondsToTicks(CONFIG.customers.orderSeconds) * TICK_MS + 500)
    expect(pair.host.state.orders).toHaveLength(1)
    const frame = pair.guest.getFrame()
    expect(frame.current.orders).toEqual(pair.host.state.orders)
    expect(frame.current.customers[0].orderNumber).toBe(1)
  })
})
