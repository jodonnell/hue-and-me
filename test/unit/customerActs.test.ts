// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  BUSY_CUSTOMERS,
  NOTICE,
  calmForThunder,
  comingWith,
  createCustomerTracker,
  customerMoments,
  handedPaint,
  hopArm,
  momentLength,
  paintBearers,
  planOrdering,
} from '@/src/render/three/customerActs'
import { HOP, STAMP } from '@/src/render/three/acting'
import { dabColor } from '@/src/render/lidDab'
import { newPlan } from '@/src/render/three/work'
import {
  CONFIG,
  collectionSpots,
  createGame,
  finishedCanContents,
  tick,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openDay, testCan } from './simHelpers'

/* What customers do besides waiting (3.3 to 3.6 of the characters plan), from the game state. */

const QUIET: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const AWAY = { x: 11500, y: 4500 }
const HELD: CanLocation = { kind: 'player', playerId: 'p1' }
const can = (id: string, location: CanLocation, color = 'BLU-02') =>
  testCan(id, location, finishedCanContents(color, 'matte'))

function waitingCustomer(number: number, tile: { x: number; y: number }): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: tile.x * SCALE + SCALE / 2,
    y: tile.y * SCALE + SCALE / 2,
    tile,
    facingX: 0,
    facingY: -1,
    moving: false,
    phase: 'waiting',
    patience: 1500,
    patienceTotal: 1900,
    ordering: null,
    orderNumber: number,
    waitSpot: tile,
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

const order = (number: number, colors = ['BLU-02']): Order => ({
  number,
  customerId: `customer-${number}`,
  items: colors.map((color) => ({ color, sheen: 'matte', amount: 800, status: 'toDo' })),
  placedTick: 0,
  status: 'open',
  claims: [],
  takenBy: null,
})

/** A quiet store, with p1 at `at` and p2 out of the way. */
function shop(at: { x: number; y: number }, patch: Partial<GameState> = {}): GameState {
  const game = createGame(5, QUIET)
  return {
    ...game,
    players: game.players.map((p) => (p.id === 'p1' ? { ...p, ...at } : { ...p, ...AWAY })),
    nextCanId: 100,
    nextCustomerId: 10,
    nextOrderNumber: 10,
    day: openDay(),
    tick: 100,
    ...patch,
  }
}

const interact = (state: GameState) =>
  tick(state, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, QUIET)
const wait = (state: GameState) =>
  tick(state, { p1: { moveX: 0, moveY: 0, action: 'none' } }, QUIET)

/** p1 just north of a waiting customer, with `held` in hand. */
function walkedOut(held: Can[], wanted = order(1)): GameState {
  const customer = { ...waitingCustomer(1, { x: 4, y: 8 }), orderSize: wanted.items.length }
  return shop(
    { x: customer.x, y: customer.y - 400 },
    { cans: held, orders: [wanted], customers: [customer] }
  )
}

const colorOf = (c: Can) => dabColor(c, CONFIG)

describe('served and giving up', () => {
  it('hops as a customer is handed the last of their paint', () => {
    const start = walkedOut([can('can-1', HELD)])
    const next = interact(start)
    expect(next.customers[0]).toMatchObject({ phase: 'leaving', exit: 'happy' })
    expect(customerMoments(start, next)).toEqual([
      { kind: 'hop', customerId: 'customer-1', key: 'served:customer-1' },
    ])
    // Once: they're leaving after that.
    expect(customerMoments(next, wait(next))).toEqual([])
  })

  it('stamps as one gives up, but not when the lights go out on them', () => {
    const start = walkedOut([])
    const tired = {
      ...start,
      players: start.players.map((p) => ({ ...p, ...AWAY })),
      customers: [{ ...start.customers[0], patience: 1 }],
    }
    const gaveUp = wait(tired)
    expect(gaveUp.customers[0]).toMatchObject({ phase: 'leaving', exit: 'angry' })
    expect(customerMoments(tired, gaveUp)).toEqual([
      { kind: 'stamp', customerId: 'customer-1', key: 'gaveUp:customer-1' },
    ])
    // Sent out at lights out with patience left, they only walk.
    const closed = {
      ...tired,
      tick: tired.tick + 1,
      customers: [{ ...tired.customers[0], phase: 'leaving' as const, exit: 'angry' as const }],
    }
    expect(customerMoments(tired, closed)).toEqual([])
  })

  it('has nothing back in time, across days, or for the same state', () => {
    const start = walkedOut([can('can-1', HELD)])
    const next = interact(start)
    expect(customerMoments(next, start)).toEqual([])
    expect(customerMoments(start, start)).toEqual([])
    const tomorrow = { ...next, day: { ...next.day, number: next.day.number + 1 } }
    expect(customerMoments(start, tomorrow)).toEqual([])
    expect(momentLength('hop')).toBe(HOP.ms)
    expect(momentLength('stamp')).toBe(STAMP.ms)
  })
})

describe('the paint they carry out', () => {
  it('is the colour of each can handed over, carried out to them', () => {
    const held = can('can-1', HELD)
    const start = walkedOut([held])
    expect(handedPaint(start, interact(start), QUIET)).toEqual([
      { customerId: 'customer-1', colors: [colorOf(held)] },
    ])
  })

  it('is the colour of a bundle handed across the desk', () => {
    const start = shop({ x: 2333, y: 5600 })
    const spot = collectionSpots(start.layout).find((s) => s.stationId === 'pickup-area')!
    const collecting = { ...waitingCustomer(1, spot.tile), collectSpot: spot.tile }
    const bundle: Can = {
      ...can('can-1', { kind: 'slot', stationId: 'pickup-area', slot: 0 }, 'BLU-02'),
      state: 'ready',
      assignment: { order: 1, item: 0 },
    }
    const desk = { ...start, cans: [bundle], orders: [order(1)], customers: [collecting] }
    const next = interact(desk)
    expect(next.cans).toEqual([])
    expect(handedPaint(desk, next, QUIET)).toEqual([
      { customerId: 'customer-1', colors: [colorOf(bundle)] },
    ])
  })

  it('is nobody’s when a can is thrown away', () => {
    const atBin = shop({ x: 12500, y: 2400 }, { cans: [can('can-1', HELD)] })
    const asked = interact(atBin)
    const gone = interact(asked)
    expect(gone.cans).toEqual([])
    expect(handedPaint(asked, gone, QUIET)).toEqual([])
  })

  it('adds up over a delivery in parts, to all of an order', () => {
    const blue = can('can-1', HELD, 'BLU-02')
    const start = walkedOut([blue], order(1, ['BLU-02', 'BLU-02']))
    const first = interact(start)
    expect(first.customers[0].phase).toBe('waiting')
    const tracker = createCustomerTracker(QUIET)
    tracker.update(start, 0)
    expect(tracker.update(first, 10).paint.get('customer-1')).toEqual([colorOf(blue)])
    // The second can, carried out the same way.
    const second = can('can-2', HELD, 'BLU-02')
    const again = { ...first, cans: [second], tick: first.tick + 1 }
    tracker.update(again, 20)
    const served = interact(again)
    expect(served.customers[0]).toMatchObject({ phase: 'leaving', exit: 'happy' })
    const seen = tracker.update(served, 30)
    expect(seen.paint.get('customer-1')).toEqual([colorOf(blue), colorOf(second)])
    expect(seen.moments.get('customer-1')).toEqual({ kind: 'hop', startMs: 30 })
  })
})

describe('the tracker', () => {
  const start = walkedOut([can('can-1', HELD)])
  const served = interact(start)

  it('plays a moment for its length, from the frame its change is drawn, once', () => {
    const tracker = createCustomerTracker(QUIET)
    expect(tracker.update(start, 0).moments.size).toBe(0)
    expect(tracker.update(served, 100).moments.get('customer-1')?.startMs).toBe(100)
    expect(tracker.update(served, 100 + HOP.ms - 1).moments.size).toBe(1)
    expect(tracker.update(served, 100 + HOP.ms).moments.size).toBe(0)
    // A guest's re-sent pair of states.
    tracker.update({ ...start, tick: served.tick + 1 }, 2000)
    expect(tracker.update({ ...served, tick: served.tick + 2 }, 2000).moments.size).toBe(0)
  })

  it('takes a long gap in silently, and forgets whoever has gone', () => {
    const tracker = createCustomerTracker(QUIET)
    tracker.update(start, 0)
    const late = tracker.update({ ...served, tick: start.tick + 100 }, 0)
    expect(late.moments.size).toBe(0)
    expect(late.paint.size).toBe(0)

    const again = createCustomerTracker(QUIET)
    again.update(start, 0)
    expect(again.update(served, 0).paint.size).toBe(1)
    const out = { ...served, tick: served.tick + 1, customers: [] }
    const after = again.update(out, 10)
    expect(after.paint.size).toBe(0)
    expect(after.moments.size).toBe(0)
  })

  it('ends a moment for good when asked', () => {
    const tracker = createCustomerTracker(QUIET)
    tracker.update(start, 0)
    tracker.update(served, 0)
    tracker.end('customer-1')
    expect(tracker.update(served, 10).moments.size).toBe(0)
  })
})

describe('online, where a guest draws customers between snapshots', () => {
  it('walks a served customer off, with the hop and their paint, all by the host’s states', () => {
    const held = can('can-1', HELD)
    const start = walkedOut([held])
    const served = interact(start)
    const tracker = createCustomerTracker(QUIET)
    tracker.update(start, 0)
    // A guest's frame: its newest state has them leaving, the host's last one not yet. Fed the host's,
    // as the store is, nothing about their going shows yet: no bounce with empty hands.
    const mixed = { current: served, hostState: start }
    let seen = tracker.update(mixed.hostState ?? mixed.current, 10)
    expect(mixed.current.customers[0].phase).toBe('leaving')
    expect([seen.leaving.size, seen.moments.size, seen.paint.size]).toEqual([0, 0, 0])
    // Then the host's state catches up: they go, hop and carry their paint from the same frame.
    seen = tracker.update(served, 60)
    expect(seen.leaving.get('customer-1')).toBe('happy')
    expect(seen.moments.get('customer-1')?.kind).toBe('hop')
    expect(seen.paint.get('customer-1')).toEqual([colorOf(held)])
  })

  it('knows who leaves heavily, having given up', () => {
    const start = walkedOut([])
    const tired = {
      ...start,
      players: start.players.map((p) => ({ ...p, ...AWAY })),
      customers: [{ ...start.customers[0], patience: 1 }],
    }
    const tracker = createCustomerTracker(QUIET)
    tracker.update(tired, 0)
    const seen = tracker.update(wait(tired), 50)
    expect(seen.leaving.get('customer-1')).toBe('angry')
    expect(seen.paint.size).toBe(0)
  })

  it.each([
    [20, 0],
    [120, 30],
  ])('both screens see one hop, and the same paint, %i ms away', async (latencyMs, jitterMs) => {
    const held = can('can-1', HELD)
    const initialState = walkedOut([held])
    const pair = await netGamePair({ initialState, conditions: { latencyMs, jitterMs } })
    const trackers = { host: createCustomerTracker(), guest: createCustomerTracker() }
    const hops = { host: 0, guest: 0 }
    const paint = { host: [] as number[], guest: [] as number[] }
    let nowMs = 0
    const look = () => {
      nowMs += 5
      for (const side of ['host', 'guest'] as const) {
        const frame = pair[side].getFrame()
        const seen = trackers[side].update(frame.hostState ?? frame.current, nowMs)
        if (seen.moments.get('customer-1')?.startMs === nowMs) hops[side]++
        paint[side] = [...(seen.paint.get('customer-1') ?? paint[side])]
      }
    }
    await pair.run(1500)
    await pair.run(300, 5, look)
    pair.hostKeys.press('interact')
    await pair.run(500 + latencyMs * 2, 5, look)
    expect(pair.host.state.customers[0]).toMatchObject({ phase: 'leaving', exit: 'happy' })
    expect(hops).toEqual({ host: 1, guest: 1 })
    expect(paint).toEqual({ host: [colorOf(held)], guest: [colorOf(held)] })
  })
})

describe('ordering', () => {
  const register = { x: 2, y: 4, width: 1, height: 1 }

  it('faces the register and points past it, up, with the arm nearer the camera', () => {
    const plan = newPlan()
    const customer = { x: 2.5, y: 7.5 }
    planOrdering(customer, register, { x: 2.5, y: 3.4 }, plan)
    // Facing north: the register is straight ahead.
    expect(Math.abs(Math.abs(plan.heading) - Math.PI)).toBeLessThan(1e-9)
    // Seen from the south-east, a customer facing north has their right on the camera's side.
    expect(plan.aim.side).toBe('right')
    expect(hopArm(plan.heading, 2)).toBe('right')
    expect(hopArm(plan.heading, 1)).toBe('left')
    // Further than the register, above head height, and to the pointing arm's side.
    expect(plan.aim.at.z).toBeGreaterThan(3)
    expect(plan.aim.at.x).toBeLessThan(0)
    expect(plan.aim.at.y).toBeGreaterThan(plan.aim.look.y * 0.8)
    // Looking at the player taking it, straight ahead.
    expect(plan.aim.look.z).toBeCloseTo(4.1)
    expect(plan.aim.look.x).toBeCloseTo(0)
  })
})

describe('noticing', () => {
  const customer = { x: 5, y: 8 }
  const player = (x: number, y: number, facingX: number, facingY: number, moving = true) => ({
    x,
    y,
    facingX,
    facingY,
    moving,
  })

  it('turns to a player who comes their way, or is close, within reach', () => {
    expect(comingWith(customer, player(5, 5, 0, 1))).toBe(true)
    expect(comingWith(customer, player(5, 5, 0, -1))).toBe(false)
    expect(comingWith(customer, player(5, 5, 0, 1, false))).toBe(false)
    expect(comingWith(customer, player(5, 8 - NOTICE.near + 0.1, 0, -1, false))).toBe(true)
    expect(comingWith(customer, player(5, 8 - NOTICE.far - 0.1, 0, 1))).toBe(false)
  })

  it('knows who carries paint each customer would take', () => {
    const start = walkedOut([can('can-1', HELD)])
    expect([...paintBearers(start, QUIET)]).toEqual([['customer-1', ['p1']]])
    const wrong = walkedOut([can('can-1', HELD, 'YLW-02')])
    expect(paintBearers(wrong, QUIET).size).toBe(0)
    expect(paintBearers(walkedOut([]), QUIET).size).toBe(0)
  })

  it('is too busy for thunder with a full store, or someone hopping or stamping', () => {
    expect(calmForThunder(3, 0)).toBe(true)
    expect(calmForThunder(BUSY_CUSTOMERS, 0)).toBe(false)
    expect(calmForThunder(3, 1)).toBe(false)
  })
})
