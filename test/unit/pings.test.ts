import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  QUICK_MESSAGES,
  QUICK_MESSAGE_IDS,
  createGame,
  describePingTarget,
  finishedCanContents,
  pingTargetFor,
  pingTargetPoint,
  pingTargetProblem,
  quickMessageTarget,
  signalValid,
  type Axis,
  type Customer,
  type GameState,
  type Order,
  type PingTarget,
} from '@/src/sim'
import { openGame, testCan } from './simHelpers'

/*
 * 4.5: pings and quick messages, the pure parts (`src/sim/pings.ts`): what the ping key points at,
 * whether a target exists, where its marker goes and what it's called.
 */

const SCALE = CONFIG.positionScale
const at = (t: number) => Math.round(t * SCALE)

/** `state` with p1 standing at tile coordinates (fractions allowed) facing a way. */
function standing(state: GameState, x: number, y: number, facingX: Axis, facingY: Axis) {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === 'p1' ? { ...p, x: at(x), y: at(y), facingX, facingY } : p
    ),
  }
}

function customer(n: number, x: number, y: number, orderNumber: number | null): Customer {
  return {
    id: `customer-${n}`,
    look: 0,
    x: at(x),
    y: at(y),
    tile: { x: Math.floor(x), y: Math.floor(y) },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: orderNumber === null ? 'queueing' : 'waiting',
    patience: 1000,
    patienceTotal: 1000,
    ordering: null,
    orderNumber,
    waitSpot: null,
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(n: number, status: Order['status'] = 'open'): Order {
  return {
    number: n,
    customerId: `customer-${n}`,
    items: [{ color: 'BLU-02', sheen: 'matte', amount: 400, status: 'toDo' }],
    placedTick: 0,
    status,
    claims: [],
    takenBy: null,
  }
}

describe('the quick messages', () => {
  it('are the UI spec list, in order, each with text and an icon', () => {
    expect(QUICK_MESSAGES.map((m) => m.text)).toEqual([
      "I'll take this order",
      'Paint is ready',
      'Need help',
      'Out of stock',
      'Shaker available',
      'Check warehouse',
      'Take this customer',
      'Paint in storage',
    ])
    expect(new Set(QUICK_MESSAGE_IDS).size).toBe(8)
    for (const message of QUICK_MESSAGES) expect(message.icon.length).toBeGreaterThan(0)
  })
})

describe('what the ping key points at', () => {
  it('the slot in focus: a shelved can', () => {
    const game = openGame(1)
    const can = testCan(
      'can-1',
      { kind: 'slot', stationId: 'shelf-1', slot: 1 },
      {
        ...finishedCanContents('BLU-02', 'matte'),
        state: 'ready',
      }
    )
    // In front of the shelf's east slot (x 9..10), facing it.
    const state = standing({ ...game, cans: [can], nextCanId: 2 }, 9.5, 2.5, 0, -1)
    const target = pingTargetFor(state, 'p1')
    expect(target).toEqual({ kind: 'station', stationId: 'shelf-1', slot: 1 })
    expect(describePingTarget(state, target!)).toBe('a can on the shelf')
  })

  it('a machine just ahead when nothing can be done (before opening)', () => {
    const state = standing(createGame(1), 5.5, 2.5, 0, -1)
    const target = pingTargetFor(state, 'p1')
    expect(target).toEqual({ kind: 'station', stationId: 'lid-station-1', slot: null })
    expect(describePingTarget(state, target!)).toBe('the lid station')
  })

  it('a customer ahead, nearer than anything else', () => {
    const state = {
      ...standing(createGame(1), 10.5, 11.5, -1, 0),
      customers: [customer(1, 9.5, 11.5, 1)],
      orders: [order(1)],
    }
    const target = pingTargetFor(state, 'p1')
    expect(target).toEqual({ kind: 'customer', customerId: 'customer-1' })
    expect(describePingTarget(state, target!)).toBe('the customer with order #1')
  })

  it('a customer before a nearer station, a worked station before a nearer decorative one', () => {
    const waiting = {
      ...standing(createGame(1), 10.5, 10.5, -1, 0),
      customers: [customer(1, 9.5, 10.5, 1)],
      orders: [order(1)],
    }
    // The sample aisle's corner is nearer than the customer.
    expect(pingTargetFor(waiting, 'p1')).toEqual({ kind: 'customer', customerId: 'customer-1' })
    // Beside the brush aisle, facing the front counter a little farther off.
    expect(pingTargetFor(standing(createGame(1), 7.5, 8.5, 0, -1), 'p1')).toEqual({
      kind: 'station',
      stationId: 'front-counter',
      slot: null,
    })
    // Facing away from the counter: only the aisle is ahead.
    expect(pingTargetFor(standing(createGame(1), 7.5, 8.5, 0, 1), 'p1')).toEqual({
      kind: 'station',
      stationId: 'brush-aisle',
      slot: null,
    })
  })

  it('never something behind: the spot the player stands on instead', () => {
    // At the spawn facing north: the front counter is just behind, the machines far ahead.
    const state = standing(createGame(1), 5.5, 5.5, 0, -1)
    const target = pingTargetFor(state, 'p1')
    expect(target).toEqual({ kind: 'location', x: 5, y: 5 })
    expect(describePingTarget(state, target!)).toBe('a spot')
    // Turned round, the counter is ahead.
    expect(pingTargetFor(standing(state, 5.5, 5.5, 0, 1), 'p1')).toEqual({
      kind: 'station',
      stationId: 'front-counter',
      slot: null,
    })
  })

  it('nothing for a player who isn’t in the game', () => {
    const state = createGame(1)
    expect(pingTargetFor({ ...state, players: [] }, 'p1')).toBeNull()
  })
})

describe('what a quick message points at', () => {
  const nowhere = standing(createGame(1), 5.5, 5.5, 0, -1)
  const atLid = standing(createGame(1), 5.5, 2.5, 0, -1)
  const lid: PingTarget = { kind: 'station', stationId: 'lid-station-1', slot: null }

  it('a thing in focus, never just the spot (most messages)', () => {
    expect(quickMessageTarget(atLid, 'p1', 'paintReady')).toEqual(lid)
    expect(quickMessageTarget(nowhere, 'p1', 'paintReady')).toBeNull()
    expect(quickMessageTarget(nowhere, 'p1', 'takeCustomer')).toBeNull()
  })

  it('"Need help" points at the sender’s spot', () => {
    expect(quickMessageTarget(nowhere, 'p1', 'needHelp')).toEqual({ kind: 'location', x: 5, y: 5 })
  })

  it('"Check warehouse" points at nothing', () => {
    expect(quickMessageTarget(atLid, 'p1', 'checkWarehouse')).toBeNull()
  })

  it('"Out of stock" points at the first supply that’s out', () => {
    const empty = { ...nowhere, stock: { ...nowhere.stock, emptyCans: 0 } }
    expect(quickMessageTarget(empty, 'p1', 'outOfStock')).toEqual({
      kind: 'shortage',
      product: 'emptyCans',
    })
    expect(quickMessageTarget(nowhere, 'p1', 'outOfStock')).toBeNull()
  })
})

describe('checking a ping target', () => {
  const state: GameState = {
    ...createGame(1),
    customers: [customer(1, 4.5, 8.5, 1)],
    orders: [order(1), order(2, 'complete')],
  }

  it.each<[PingTarget, boolean]>([
    [{ kind: 'customer', customerId: 'customer-1' }, true],
    [{ kind: 'customer', customerId: 'customer-9' }, false],
    [{ kind: 'station', stationId: 'shaker-1', slot: null }, true],
    [{ kind: 'station', stationId: 'shelf-1', slot: 1 }, true],
    [{ kind: 'station', stationId: 'shelf-1', slot: 2 }, false],
    [{ kind: 'station', stationId: 'shelf-1', slot: 0.5 }, false],
    [{ kind: 'station', stationId: 'nope', slot: null }, false],
    [{ kind: 'order', orderNumber: 1 }, true],
    [{ kind: 'order', orderNumber: 2 }, false],
    [{ kind: 'order', orderNumber: 3 }, false],
    [{ kind: 'shortage', product: 'emptyCans' }, true],
    [{ kind: 'shortage', product: 'white' }, true],
    [{ kind: 'shortage', product: 'black' }, false],
    [{ kind: 'location', x: 5, y: 5 }, true],
    [{ kind: 'location', x: 0, y: 0 }, true],
    [{ kind: 'location', x: 40, y: 5 }, false],
  ])('%j exists: %s', (target, ok) => {
    expect(pingTargetProblem(state, target) === null).toBe(ok)
    expect(signalValid(state, { kind: 'ping', target })).toBe(ok)
  })

  it('a quick message with no target, or with a valid one, is fine', () => {
    expect(signalValid(state, { kind: 'message', message: 'needHelp', target: null })).toBe(true)
    expect(
      signalValid(state, {
        kind: 'message',
        message: 'takeCustomer',
        target: { kind: 'customer', customerId: 'customer-7' },
      })
    ).toBe(false)
  })
})

describe('where a ping’s marker goes', () => {
  const state: GameState = {
    ...createGame(1),
    customers: [customer(1, 4.5, 8.5, 1)],
    orders: [order(1), { ...order(2), customerId: 'customer-2' }],
  }

  it('a customer’s feet, an order’s customer, nowhere for a customer who has gone', () => {
    expect(pingTargetPoint(state, { kind: 'customer', customerId: 'customer-1' })).toEqual({
      x: 4.5,
      y: 8.5,
    })
    expect(pingTargetPoint(state, { kind: 'order', orderNumber: 1 })).toEqual({ x: 4.5, y: 8.5 })
    expect(pingTargetPoint(state, { kind: 'order', orderNumber: 2 })).toBeNull()
  })

  it('a station’s middle, or its slot along the working side', () => {
    expect(pingTargetPoint(state, { kind: 'station', stationId: 'shaker-1', slot: 0 })).toEqual({
      x: 7.5,
      y: 1.5,
    })
    expect(pingTargetPoint(state, { kind: 'station', stationId: 'shelf-1', slot: 1 })).toEqual({
      x: 9.5,
      y: 1.5,
    })
    expect(pingTargetPoint(state, { kind: 'station', stationId: 'shelf-1', slot: null })).toEqual({
      x: 9,
      y: 1.5,
    })
  })

  it('the station a short supply is used at, and the middle of a tile', () => {
    expect(pingTargetPoint(state, { kind: 'shortage', product: 'emptyCans' })).toEqual({
      x: 1.5,
      y: 1.5,
    })
    expect(pingTargetPoint(state, { kind: 'shortage', product: 'resin' })).toEqual({
      x: 2.5,
      y: 1.5,
    })
    // The mixer is two tiles long (playtest): the middle of its top.
    expect(pingTargetPoint(state, { kind: 'shortage', product: 'blue' })).toEqual({
      x: 4,
      y: 1.5,
    })
    expect(pingTargetPoint(state, { kind: 'location', x: 3, y: 4 })).toEqual({ x: 3.5, y: 4.5 })
  })
})

describe('what players call a ping’s target', () => {
  const base = createGame(1)
  const shaker = base.layout.stations.find((s) => s.id === 'shaker-1')!
  const twoShakers: GameState = {
    ...base,
    layout: {
      ...base.layout,
      stations: [...base.layout.stations, { ...shaker, id: 'shaker-2', x: 8, y: 3 }],
    },
    customers: [customer(1, 1.5, 9.5, null)],
  }

  it.each<[PingTarget, string]>([
    [{ kind: 'station', stationId: 'shaker-2', slot: 0 }, 'the shaker 2'],
    [{ kind: 'station', stationId: 'disposal-bin', slot: null }, 'the bin'],
    [{ kind: 'customer', customerId: 'customer-1' }, 'a customer in the queue'],
    [{ kind: 'order', orderNumber: 4 }, 'order #4'],
    [{ kind: 'shortage', product: 'powder' }, 'the Matting powder shortage'],
    [{ kind: 'location', x: 15, y: 3 }, 'a spot in the warehouse'],
  ])('%j is "%s"', (target, words) => {
    expect(describePingTarget(twoShakers, target)).toBe(words)
  })
})
