// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { decodeSnapshotState } from '@/src/net'
import { orderBubbles } from '@/src/render/orderBubbles'
import { selectPlayerHud, selectTickets } from '@/src/session'
import {
  CONFIG,
  createGame,
  orderVisibleTo,
  recipeUnits,
  secondsToTicks,
  spawnCustomer,
  tick,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type PlayerId,
} from '@/src/sim'
import { openDay } from './simHelpers'

/*
 * From the user: a customer's order shows only to the player who took it at the register (its
 * ticket, its bubble over the customer and the mixer and base station's targets), though either
 * player may make and hand over its paint.
 */

const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const AT_REGISTER = { x: center(1), y: center(5) }
const ORDER_TICKS = secondsToTicks(CONFIG.customers.orderSeconds)
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

function waiting(number: number): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(3 + number),
    y: center(8),
    tile: { x: 3 + number, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 1500,
    patienceTotal: 2000,
    ordering: null,
    orderNumber: number,
    waitSpot: { x: 3 + number, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number, takenBy: PlayerId | null): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items: [{ color: 'BLU-02', sheen: 'matte', amount: recipeUnits(), status: 'toDo' }],
    placedTick: 10,
    status: 'open',
    claims: [],
    takenBy,
  }
}

/** An open store with order 1 taken by p1, order 2 by p2, and order 3 by nobody. */
function store(): GameState {
  const game = createGame(1, NO_ARRIVALS)
  const orders = [order(1, 'p1'), order(2, 'p2'), order(3, null)]
  return {
    ...game,
    tick: 100,
    day: openDay(),
    customers: orders.map((o) => waiting(o.number)),
    orders,
    nextOrderNumber: 4,
    nextCustomerId: 4,
  }
}

/** A quiet open store after `playerId` took the first customer's order at the register. */
function takenAtRegister(playerId: PlayerId): GameState {
  const game = { ...createGame(1, NO_ARRIVALS), day: openDay() }
  const placed = {
    ...game,
    players: game.players.map((p) => (p.id === playerId ? { ...p, ...AT_REGISTER } : p)),
  }
  const spawned = spawnCustomer(placed, NO_ARRIVALS)
  if (!spawned.ok) throw new Error(spawned.reason)
  let s = spawned.value
  for (let i = 0; i < 600 && !(i > 0 && s.customers.every((c) => !c.moving)); i++) {
    s = tick(s, {}, NO_ARRIVALS)
  }
  s = tick(s, {}, NO_ARRIVALS)
  s = tick(s, { [playerId]: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
  for (let i = 0; i < ORDER_TICKS; i++) s = tick(s, {}, NO_ARRIVALS)
  return s
}

describe('who sees an order', () => {
  it('is the player who took it, or both if nobody did', () => {
    expect(orderVisibleTo({ takenBy: 'p1' }, 'p1')).toBe(true)
    expect(orderVisibleTo({ takenBy: 'p1' }, 'p2')).toBe(false)
    expect(orderVisibleTo({ takenBy: null }, 'p1')).toBe(true)
    expect(orderVisibleTo({ takenBy: null }, 'p2')).toBe(true)
  })

  it('records the player who pressed Interact at the register', () => {
    const s = takenAtRegister('p2')
    expect(s.orders).toHaveLength(1)
    expect(s.orders[0].takenBy).toBe('p2')
    expect(selectTickets(s, 'p2').map((t) => t.orderNumber)).toEqual([1])
    expect(selectTickets(s, 'p1')).toEqual([])
  })

  it('shows each player only their own tickets and the ones nobody took', () => {
    const s = store()
    expect(selectTickets(s, 'p1').map((t) => t.orderNumber)).toEqual([1, 3])
    expect(selectTickets(s, 'p2').map((t) => t.orderNumber)).toEqual([2, 3])
    expect(selectPlayerHud(s, 'p1').tickets.map((t) => t.orderNumber)).toEqual([1, 3])
  })

  it('shows the bubble over a customer only to the player who took their order', () => {
    const s = store()
    expect(orderBubbles(s, 'p1').map((b) => b.orderNumber)).toEqual([1, 3])
    expect(orderBubbles(s, 'p2').map((b) => b.orderNumber)).toEqual([2, 3])
    // No player (nobody's screen in particular): every bubble.
    expect(orderBubbles(s, null).map((b) => b.orderNumber)).toEqual([1, 2, 3])
  })

  it('reaches the guest in snapshots, and an unknown taker is refused', () => {
    const { layout, ...rest } = takenAtRegister('p1')
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const bad = { ...rest, orders: [{ ...rest.orders[0], takenBy: 'p3' }, ...rest.orders.slice(1)] }
    expect(decodeSnapshotState(json(bad), layout)).toBeNull()
    const missing = json(rest)
    delete (missing.orders as Record<string, unknown>[])[0].takenBy
    expect(decodeSnapshotState(missing, layout)).toBeNull()
  })
})
