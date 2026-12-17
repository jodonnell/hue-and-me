// @vitest-environment node
import { decodeGuestMessage, decodeHostMessage, encodeMessage, type GuestInput } from '@/src/net'
import { decodeSnapshotState } from '../../src/net/gameCodec'
import { createGuestInputQueue } from '@/src/session'
import {
  CONFIG,
  createGame,
  finishedCanContents,
  materialCost,
  mixedBaseContents,
  toOunces,
  type Config,
  type Customer,
  type GameState,
  type Order,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { testCan, openDay } from './simHelpers'

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

/** A quiet store with two orders whose customers wait by the aisles. */
function storeWithOrders(): GameState {
  const game = createGame(3, NO_ARRIVALS)
  const customer = (n: number, x: number): Customer => ({
    id: `customer-${n}`,
    look: 1,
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
    orderNumber: n,
    waitSpot: { x, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  })
  const order = (n: number, color: string): Order => ({
    number: n,
    customerId: `customer-${n}`,
    items: [{ color, sheen: 'matte', amount: 800, status: 'toDo' }],
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
  })
  return {
    ...game,
    day: openDay(),
    customers: [customer(1, 4), customer(2, 5)],
    orders: [order(1, 'BLU-02'), order(2, 'WHT-01')],
    nextCustomerId: 3,
    nextOrderNumber: 3,
    tick: 10,
  }
}

describe('tickets in the protocol', () => {
  const input = (extra: Record<string, unknown>) => ({
    seq: 4,
    moveX: 0,
    moveY: 1,
    seenFocus: null,
    ...extra,
  })

  it('carries a claim from the guest', () => {
    const claim: GuestInput = {
      seq: 4,
      moveX: 0,
      moveY: 1,
      action: 'claimOrder',
      seenFocus: null,
      claim: { orderNumber: 2, mine: true },
    }
    expect(decodeGuestMessage(encodeMessage({ t: 'input', input: claim }))).toEqual({
      t: 'input',
      input: claim,
    })
  })

  it('refuses malformed claims without throwing', () => {
    const broken = [
      input({ action: 'claimOrder' }),
      input({ action: 'claimOrder', claim: { orderNumber: 0, mine: true } }),
      input({ action: 'claimOrder', claim: { orderNumber: 2, mine: 1 } }),
      input({ action: 'claimOrder', claim: { orderNumber: 2 } }),
      input({ action: 'claimOrder', claim: 'mine' }),
      input({
        action: 'claimOrder',
        claim: { orderNumber: 2, mine: true },
        seenFocus: { stationId: 'register', slot: null, action: 'takeOrder' },
      }),
    ]
    for (const bad of broken) {
      expect(() => decodeGuestMessage(JSON.stringify({ t: 'input', input: bad }))).not.toThrow()
      expect(decodeGuestMessage(JSON.stringify({ t: 'input', input: bad }))).toBeNull()
    }
  })

  it('keeps a claim when the host catches up on a backlog of guest inputs', () => {
    const queue = createGuestInputQueue({
      holdTicks: 0,
      maxQueued: 10,
      drainAfterTicks: 1,
      maxHeld: 20,
    })
    const claim = { orderNumber: 1, mine: true }
    queue.push({ seq: 1, moveX: 0, moveY: 0, action: 'claimOrder', seenFocus: null, claim })
    queue.push({ seq: 2, moveX: 1, moveY: 0, action: 'none', seenFocus: null })
    // Two waiting: both are used in one tick, keeping the claim and the newer movement.
    expect(queue.next()).toMatchObject({ moveX: 1, action: 'claimOrder', claim })
    expect(queue.ack).toBe(2)
  })

  it('carries order status and claims in snapshots, and refuses bad ones', () => {
    const { layout, ...rest } = storeWithOrders()
    const claimed = {
      ...rest,
      orders: [
        { ...rest.orders[0], claims: ['p1', 'p2'] },
        { ...rest.orders[1], items: [{ ...rest.orders[1].items[0], status: 'inProgress' }] },
      ],
    }
    expect(decodeSnapshotState(json(claimed), layout)).toEqual(claimed)
    const message = decodeHostMessage(
      encodeMessage({ t: 'snapshot', ack: 0, layout, state: claimed as typeof rest }),
      CONFIG,
      null
    )
    expect(message?.t === 'snapshot' && message.state).toEqual(claimed)

    const order = rest.orders[0]
    const broken = [
      { ...order, claims: ['p2', 'p1'] },
      { ...order, claims: ['p1', 'p1'] },
      { ...order, claims: ['p3'] },
      { ...order, claims: undefined },
      { ...order, claims: 'p1' },
      { ...order, status: 'closed' },
      { ...order, status: undefined },
      // Closed orders are dropped at once, so a snapshot never holds one.
      { ...order, status: 'lost' },
      { ...order, status: 'complete' },
      // Ready means a can is set aside for it, and there's none.
      { ...order, items: [{ ...order.items[0], status: 'ready' }] },
    ]
    for (const bad of broken) {
      const state = { ...rest, orders: [bad, rest.orders[1]] }
      expect(() => decodeSnapshotState(json(state), layout)).not.toThrow()
      expect(decodeSnapshotState(json(state), layout)).toBeNull()
    }
  })
})

describe('tickets in networked play', () => {
  it('lets the guest and the host claim orders, and both see both claims', async () => {
    const pair = await netGamePair({ initialState: storeWithOrders() })
    await pair.run(300)
    expect(pair.guest.getHud().tickets.map((t) => t.orderNumber)).toEqual([1, 2])
    pair.guest.sendPanel({ kind: 'claimOrder', orderNumber: 2, mine: true })
    await pair.run(300)
    expect(pair.host.state.orders[1].claims).toEqual(['p2'])
    expect(pair.guest.getHud().tickets[1]).toMatchObject({ mine: true, partners: false })
    expect(pair.host.getHud().tickets[1]).toMatchObject({ mine: false, partners: true })

    pair.host.sendPanel({ kind: 'claimOrder', orderNumber: 2, mine: true })
    pair.host.sendPanel({ kind: 'claimOrder', orderNumber: 1, mine: true })
    await pair.run(300)
    expect(pair.host.state.orders.map((o) => o.claims)).toEqual([['p1'], ['p1', 'p2']])
    expect(pair.guest.getHud().tickets[1]).toMatchObject({ mine: true, partners: true })
    expect(pair.guest.getHud().tickets[0]).toMatchObject({ mine: false, partners: true })

    pair.guest.sendPanel({ kind: 'claimOrder', orderNumber: 2, mine: false })
    await pair.run(300)
    expect(pair.host.state.orders[1].claims).toEqual(['p1'])
    expect(pair.guest.getHud().tickets[1]).toMatchObject({ mine: false, partners: true })
    // The guest's tickets match the host's (but for whose claim is "mine").
    const strip = (t: { patienceSeconds: number | null; mine: boolean; partners: boolean }) => ({
      ...t,
      patienceSeconds: 0,
      mine: false,
      partners: false,
    })
    expect(pair.guest.getHud().tickets.map(strip)).toEqual(pair.host.getHud().tickets.map(strip))
  })

  it('keeps item statuses in sync as cans are made and thrown away', async () => {
    const start = storeWithOrders()
    // The host holds a Matte can with an ounce of White on its base at the disposal bin: it
    // counts for #1 (BLU-02 Matte), the oldest order it can still become.
    const initialState: GameState = {
      ...start,
      players: start.players.map((p) => (p.id === 'p1' ? { ...p, x: center(12), y: 2400 } : p)),
      cans: [
        testCan(
          'can-1',
          { kind: 'player', playerId: 'p1' },
          {
            ...mixedBaseContents('matte'),
            state: 'mixing',
            ounces: toOunces({ white: 1 }),
            cost: materialCost({ ...mixedBaseContents('matte'), ounces: toOunces({ white: 1 }) }),
          }
        ),
      ],
      nextCanId: 2,
    }
    const pair = await netGamePair({ initialState })
    await pair.run(300)
    expect(pair.host.state.orders.map((o) => o.items[0].status)).toEqual(['inProgress', 'toDo'])
    expect(pair.guest.getHud().tickets.map((t) => t.status)).toEqual(['inProgress', 'toDo'])
    expect(pair.host.getHud().focus?.action).toBe('dispose')
    pair.hostKeys.press('interact')
    await pair.run(200)
    pair.hostKeys.press('interact')
    await pair.run(300)
    expect(pair.host.state.cans).toEqual([])
    expect(pair.host.state.orders.map((o) => o.items[0].status)).toEqual(['toDo', 'toDo'])
    expect(pair.guest.getHud().tickets.map((t) => t.items[0].status)).toEqual(['toDo', 'toDo'])
    expect(pair.guest.getFrame().current.orders).toEqual(pair.host.state.orders)
  })

  it('carries a 4 oz order to the guest, who completes it with a 4 oz can, paid once (7.2)', async () => {
    const start = storeWithOrders()
    // Customer #1 wants 4 oz of Sky Blue. The host stands by them with a full can, the guest with
    // a 4 oz one.
    const initialState: GameState = {
      ...start,
      orders: start.orders.map((o) =>
        o.number === 1 ? { ...o, items: [{ ...o.items[0], amount: 400 }] } : o
      ),
      players: start.players.map((p) =>
        p.id === 'p2'
          ? { ...p, x: center(4), y: center(8) - 400 }
          : { ...p, x: center(4), y: center(8) + 400 }
      ),
      cans: [
        testCan(
          'can-1',
          { kind: 'player', playerId: 'p1' },
          finishedCanContents('BLU-02', 'matte')
        ),
        testCan(
          'can-2',
          { kind: 'player', playerId: 'p2' },
          finishedCanContents('BLU-02', 'matte', CONFIG, 400)
        ),
      ],
      nextCanId: 3,
    }
    const pair = await netGamePair({ initialState })
    await pair.run(1000)
    expect(pair.guest.getHud().tickets[0].items[0]).toMatchObject({ color: 'BLU-02', amount: 400 })
    expect(pair.guest.getFrame().current.orders).toEqual(pair.host.state.orders)
    // The full can doesn't fill it: refused, nothing paid.
    const cash = pair.host.state.cash
    expect(pair.host.getHud().focus?.action).toBe('unavailable')
    pair.hostKeys.press('interact')
    await pair.run(300)
    expect(pair.host.state.cash).toBe(cash)
    expect(pair.host.state.cans.map((c) => c.id)).toEqual(['can-1', 'can-2'])
    // The guest's 4 oz can is taken and paid for, once.
    expect(pair.guest.getHud().focus?.action).toBe('deliver')
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(pair.host.state.cans.map((c) => c.id)).toEqual(['can-1'])
    expect(pair.host.state.orders.map((o) => o.number)).toEqual([2])
    expect(pair.host.state.stats.cansSold).toBe(1)
    expect(pair.host.state.cash).toBeGreaterThan(cash)
    const paid = pair.host.state.cash
    await pair.run(300)
    expect(pair.host.state.cash).toBe(paid)
    expect(pair.guest.getHud().tickets.map((t) => t.orderNumber)).toEqual([2])
  })

  it('refuses an order item of an amount no order may ask for', () => {
    const { layout, ...rest } = storeWithOrders()
    const order = rest.orders[0]
    const withAmount = (amount: unknown) => ({
      ...rest,
      orders: [{ ...order, items: [{ ...order.items[0], amount }] }, rest.orders[1]],
    })
    const good = withAmount(200)
    expect(decodeSnapshotState(json(good), layout)).toEqual(good)
    for (const amount of [500, 0, 1000, '400', undefined]) {
      const bad = withAmount(amount)
      expect(() => decodeSnapshotState(json(bad), layout)).not.toThrow()
      expect(decodeSnapshotState(json(bad), layout)).toBeNull()
    }
  })
})
