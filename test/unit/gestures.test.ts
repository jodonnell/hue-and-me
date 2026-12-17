// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  createGestureTracker,
  gestureCut,
  gestureEvents,
  gestureLength,
  type Gesture,
} from '@/src/render/three/gestures'
import { NOD_MS, REACH } from '@/src/render/three/acting'
import { slotSpot } from '@/src/render/scene'
import {
  CONFIG,
  collectionSpots,
  createGame,
  finishedCanContents,
  findFocus,
  queueSpots,
  tick,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type PlayerAction,
  type PlayerId,
  type TickInputs,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openDay, testCan } from './simHelpers'

/* The players' reaches and nods, from the change between two states drawn. */

const QUIET: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const AWAY = { x: 11500, y: 4500 }
const AT_SHELF_0 = { x: 8500, y: 2400 }
const AT_SUPPLY = { x: 1500, y: 2400 }
const AT_BIN = { x: 12500, y: 2400 }
const AT_CASES = { x: 15000, y: 2400 }
const AT_REGISTER = { x: 1500, y: 5600 }

const station = (state: GameState, id: string) => state.layout.stations.find((s) => s.id === id)!
const HELD: CanLocation = { kind: 'player', playerId: 'p1' }
const sealed = (id: string, location: CanLocation) =>
  testCan(id, location, finishedCanContents('BLU-02', 'matte'))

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

const order = (number: number): Order => ({
  number,
  customerId: `customer-${number}`,
  items: [{ color: 'BLU-02', sheen: 'matte', amount: 800, status: 'toDo' }],
  placedTick: 0,
  status: 'open',
  claims: [],
  takenBy: null,
})

/** A quiet store, with p1 at `at` and p2 out of the way. */
function shop(
  at: { x: number; y: number },
  patch: Partial<GameState> = {},
  p1: Partial<GameState['players'][number]> = {}
): GameState {
  const game = createGame(5, QUIET)
  return {
    ...game,
    players: game.players.map((p) => (p.id === 'p1' ? { ...p, ...at, ...p1 } : { ...p, ...AWAY })),
    nextCanId: 100,
    nextCustomerId: 10,
    nextOrderNumber: 10,
    day: openDay(),
    tick: 100,
    ...patch,
  }
}

const act = (state: GameState, action: PlayerAction, extra: Partial<TickInputs['p1']> = {}) =>
  tick(state, { p1: { moveX: 0, moveY: 0, action, ...extra } }, QUIET)

/** The gestures from `state` to the state after p1 does `action`. */
function after(state: GameState, action: PlayerAction = 'interact') {
  const next = act(state, action)
  return { next, gestures: gestureEvents(state, next, QUIET) }
}

const only = (kind: Gesture['kind'], spot: Gesture['spot'], playerId: PlayerId = 'p1') => [
  { kind, playerId, spot, stationId: null },
]

describe('reaching', () => {
  it('goes to the shelf slot a can is picked up from, and put back on', () => {
    const start = shop(AT_SHELF_0, {
      cans: [sealed('can-1', { kind: 'slot', stationId: 'shelf-1', slot: 0 })],
    })
    const spot = slotSpot(station(start, 'shelf-1'), 0)
    const up = after(start)
    expect(up.next.cans[0].location).toEqual(HELD)
    expect(up.gestures).toEqual(only('pickUp', spot))
    const down = after(up.next)
    expect(down.next.cans[0].location).toMatchObject({ stationId: 'shelf-1', slot: 0 })
    expect(down.gestures).toEqual(only('putDown', spot))
  })

  it('goes to the can supply for a new can, and the bin for one thrown away', () => {
    const start = shop(AT_SUPPLY)
    const taken = after(start)
    expect(taken.next.cans).toHaveLength(1)
    expect(taken.gestures).toEqual(only('pickUp', slotSpot(station(start, 'can-supply'), null)))
    const atBin = shop(AT_BIN, { cans: [sealed('can-1', HELD)] })
    const asked = after(atBin)
    expect(asked.gestures).toEqual([])
    const gone = after(asked.next)
    expect(gone.next.cans).toEqual([])
    expect(gone.gestures).toEqual(only('putDown', slotSpot(station(atBin, 'disposal-bin'), null)))
  })

  it('goes to a shelf for a case, and to where it is unloaded', () => {
    const start = shop(AT_CASES)
    const taken = after(start)
    expect(taken.next.players[0].carrying).toBe('emptyCans')
    expect(taken.gestures).toEqual(only('pickUp', slotSpot(station(start, 'can-cases'), null)))
    // (An empty can supply, so the case goes in.)
    const atSupply = {
      ...taken.next,
      front: { ...taken.next.front, emptyCans: 0 },
      players: taken.next.players.map((p) => ({ ...p, ...(p.id === 'p1' ? AT_SUPPLY : {}) })),
    }
    const unloaded = after(atSupply)
    expect(unloaded.next.players[0].carrying).toBeNull()
    expect(unloaded.gestures).toEqual(only('putDown', slotSpot(station(start, 'can-supply'), null)))
  })

  it('goes to the customer handed their paint, carried or across the desk', () => {
    const customer = waitingCustomer(1, { x: 4, y: 8 })
    const walkedOut = shop(
      { x: customer.x, y: customer.y - 400 },
      { cans: [sealed('can-1', HELD)], orders: [order(1)], customers: [customer] }
    )
    const handed = after(walkedOut)
    expect(handed.next.cans).toEqual([])
    expect(handed.gestures).toEqual(
      only('putDown', { x: customer.x / SCALE, y: customer.y / SCALE, z: 36 })
    )

    const spot = collectionSpots(walkedOut.layout).find((s) => s.stationId === 'pickup-area')!
    const collecting = { ...waitingCustomer(1, spot.tile), collectSpot: spot.tile }
    const bundle: Can = {
      ...sealed('can-1', { kind: 'slot', stationId: 'pickup-area', slot: 0 }),
      state: 'ready',
      assignment: { order: 1, item: 0 },
    }
    const desk = shop(
      { x: 2333, y: 5600 },
      { cans: [bundle], orders: [order(1)], customers: [collecting] }
    )
    expect(findFocus(desk, 'p1', QUIET)?.action).toBe('handOver')
    const across = after(desk)
    expect(across.next.cans).toEqual([])
    expect(across.gestures).toEqual(
      only('putDown', { x: collecting.x / SCALE, y: collecting.y / SCALE, z: 36 })
    )
  })

  it("is one player's for a hand-over across the desk, however many stand at it", () => {
    const spot = collectionSpots(createGame(5, QUIET).layout).find(
      (s) => s.stationId === 'pickup-area'
    )!
    const collecting = { ...waitingCustomer(1, spot.tile), collectSpot: spot.tile }
    const bundle = (id: string): Can => ({
      ...sealed(id, { kind: 'slot', stationId: 'pickup-area', slot: 0 }),
      state: 'ready',
      assignment: { order: 1, item: 0 },
    })
    const twoCans = { ...order(1), items: [...order(1).items, ...order(1).items] }
    const desk = shop(
      { x: 2333, y: 5600 },
      {
        cans: [bundle('can-1'), { ...bundle('can-2'), assignment: { order: 1, item: 1 } }],
        orders: [twoCans],
        customers: [collecting],
      }
    )
    const both = {
      ...desk,
      players: desk.players.map((p) => (p.id === 'p2' ? { ...p, x: 2433, y: 5650 } : p)),
    }
    for (const id of ['p1', 'p2'] as const) {
      expect(findFocus(both, id, QUIET)?.action).toBe('handOver')
    }
    // Whoever presses, it's the first of them in the players' order on every screen: nothing says
    // whose hands it was.
    for (const presser of ['p1', 'p2'] as const) {
      const next = tick(both, { [presser]: { moveX: 0, moveY: 0, action: 'interact' } }, QUIET)
      expect(next.cans).toEqual([])
      expect(gestureEvents(both, next, QUIET).map((g) => [g.kind, g.playerId])).toEqual([
        ['putDown', 'p1'],
      ])
    }
  })

  it('is one gesture per player, and none for anyone who did nothing', () => {
    const start = shop(AT_SHELF_0, {
      cans: [
        sealed('can-1', { kind: 'slot', stationId: 'shelf-1', slot: 0 }),
        sealed('can-2', { kind: 'slot', stationId: 'shelf-1', slot: 1 }),
      ],
    })
    const { gestures } = after(start)
    expect(gestures.map((g) => g.playerId)).toEqual(['p1'])
    expect(gestureEvents(start, act(start, 'none'), QUIET)).toEqual([])
    // Not back in time, nor across days.
    expect(gestureEvents(after(start).next, start, QUIET)).toEqual([])
  })
})

describe('nodding', () => {
  /** p1 at the register, with a customer at the front of the queue ready to order. */
  function register(): GameState {
    const game = shop(AT_REGISTER)
    const front = queueSpots(game.layout)[0]
    return {
      ...game,
      customers: [
        { ...waitingCustomer(0, front), phase: 'queueing', orderNumber: null, waitSpot: null },
      ],
    }
  }

  it('comes as the order is revealed, at the customer, from the register', () => {
    let state = register()
    const taken = after(state)
    expect(taken.next.customers[0].phase).toBe('ordering')
    expect(taken.gestures).toEqual([])
    state = taken.next
    // Where they stood to order.
    const customer = state.customers[0]
    const seen: Gesture[] = []
    for (let i = 0; i < 20; i++) {
      const next = act(state, 'none')
      seen.push(...gestureEvents(state, next, QUIET))
      state = next
    }
    expect(state.customers[0].phase).toBe('waiting')
    expect(seen).toEqual([
      {
        kind: 'nod',
        playerId: 'p1',
        spot: { x: customer.x / SCALE, y: customer.y / SCALE, z: 90 },
        stationId: 'register',
        key: 'nod:customer-0',
      },
    ])
  })
})

describe('the tracker', () => {
  const start = shop(AT_SHELF_0, {
    cans: [sealed('can-1', { kind: 'slot', stationId: 'shelf-1', slot: 0 })],
  })
  const up = act(start, 'interact')

  it('plays each for its length, from the frame its change is drawn', () => {
    const tracker = createGestureTracker(QUIET)
    expect(tracker.update(start, 0).size).toBe(0)
    expect(tracker.update(up, 10).get('p1')).toMatchObject({
      startMs: 10,
      gesture: { kind: 'pickUp' },
    })
    // The same state again, frame after frame.
    expect(tracker.update(up, 10 + REACH.ms - 1).get('p1')?.startMs).toBe(10)
    expect(tracker.update(up, 10 + REACH.ms).size).toBe(0)
    expect(gestureLength('nod')).toBe(NOD_MS)
  })

  it('ends a reach for good when they walk, even if they stop again before it would be over', () => {
    const tracker = createGestureTracker(QUIET)
    tracker.update(start, 0)
    const frame = (nowMs: number, moving: boolean) => {
      const playing = tracker.update(up, nowMs).get('p1')
      // As the 3D store does each frame.
      if (playing && gestureCut(playing.gesture.kind, { moving, still: false, pose: 'rest' })) {
        tracker.end('p1')
      }
      return tracker.update(up, nowMs).get('p1')
    }
    expect(frame(0, false)?.gesture.kind).toBe('pickUp')
    expect(frame(60, false)).toBeDefined()
    // A step or two, then standing again well within the reach's time.
    expect(frame(110, true)).toBeUndefined()
    expect(frame(160, false)).toBeUndefined()
    expect(frame(200, false)).toBeUndefined()
  })

  it('cuts any gesture on walking or reduced motion, a reach at a tool, and a nod not shown', () => {
    const at = (
      moving: boolean,
      still: boolean,
      pose: 'rest' | 'hammer' | 'nod' | 'takeOrder'
    ) => ({
      moving,
      still,
      pose,
    })
    for (const kind of ['pickUp', 'putDown', 'nod'] as const) {
      expect(gestureCut(kind, at(true, false, kind === 'nod' ? 'nod' : 'rest'))).toBe(true)
      expect(gestureCut(kind, at(false, true, kind === 'nod' ? 'nod' : 'rest'))).toBe(true)
    }
    expect(gestureCut('pickUp', at(false, false, 'rest'))).toBe(false)
    expect(gestureCut('putDown', at(false, false, 'hammer'))).toBe(true)
    expect(gestureCut('nod', at(false, false, 'nod'))).toBe(false)
    expect(gestureCut('nod', at(false, false, 'takeOrder'))).toBe(true)
    expect(gestureCut('nod', at(false, false, 'rest'))).toBe(true)
  })

  it('gives a new one in place of the last', () => {
    const tracker = createGestureTracker(QUIET)
    tracker.update(start, 0)
    tracker.update(up, 0)
    const down = act(up, 'interact')
    expect(tracker.update(down, 50).get('p1')).toMatchObject({
      startMs: 50,
      gesture: { kind: 'putDown' },
    })
  })

  it('takes a long gap, or an older state, in silently', () => {
    const tracker = createGestureTracker(QUIET)
    tracker.update(start, 0)
    expect(tracker.update({ ...up, tick: start.tick + 100 }, 0).size).toBe(0)
    const again = createGestureTracker(QUIET)
    again.update(up, 0)
    expect(again.update(start, 0).size).toBe(0)
  })

  it('nods once for each order, however the states come', () => {
    const tracker = createGestureTracker(QUIET)
    const ordering: Customer = {
      ...waitingCustomer(1, { x: 1, y: 7 }),
      phase: 'ordering',
      ordering: { playerId: 'p1', doneTick: 101 },
      orderNumber: null,
    }
    const before = shop(AT_REGISTER, { customers: [ordering] })
    const revealed = { ...before, tick: 101, customers: [waitingCustomer(1, { x: 1, y: 7 })] }
    tracker.update(before, 0)
    expect(tracker.update(revealed, 0).get('p1')?.gesture.kind).toBe('nod')
    // A guest's re-sent pair of states.
    tracker.update({ ...before, tick: 102 }, NOD_MS * 2)
    expect(tracker.update({ ...revealed, tick: 103 }, NOD_MS * 2).size).toBe(0)
  })
})

describe.each([
  [20, 0],
  [80, 20],
  [200, 40],
])(
  'online, %i ms away with %i ms jitter, where a guest draws itself now',
  (latencyMs, jitterMs) => {
    it.each(['p1', 'p2'] as const)(
      'both screens reach where %s picks up and puts down, once each',
      async (id) => {
        const can = sealed('can-1', { kind: 'slot', stationId: 'shelf-1', slot: 0 })
        const game = createGame(5, QUIET)
        const start: GameState = {
          ...game,
          players: game.players.map((p) => ({ ...p, ...(p.id === id ? AT_SHELF_0 : AWAY) })),
          cans: [can],
          nextCanId: 100,
          day: openDay(),
          tick: 100,
        }
        const pair = await netGamePair({ initialState: start, conditions: { latencyMs, jitterMs } })
        const trackers = { host: createGestureTracker(), guest: createGestureTracker() }
        const seen = { host: [] as string[], guest: [] as string[] }
        let nowMs = 0
        const look = () => {
          nowMs += 5
          for (const side of ['host', 'guest'] as const) {
            const { current } = pair[side].getFrame()
            const playing = trackers[side].update(current, nowMs).get(id)
            const shown =
              playing && `${playing.gesture.kind}@${JSON.stringify(playing.gesture.spot)}`
            if (playing?.startMs === nowMs && shown) seen[side].push(shown)
          }
        }
        await pair.run(1500)
        const keys = { p1: pair.hostKeys, p2: pair.guestKeys }
        await pair.run(200, 5, look)
        keys[id].press('interact')
        await pair.run(400 + latencyMs * 2, 5, look)
        keys[id].press('interact')
        await pair.run(400 + latencyMs * 2, 5, look)
        const spot = JSON.stringify(slotSpot(station(start, 'shelf-1'), 0))
        expect(pair.host.state.cans[0].location).toMatchObject({ stationId: 'shelf-1' })
        for (const side of ['host', 'guest'] as const) {
          expect(seen[side]).toEqual([`pickUp@${spot}`, `putDown@${spot}`])
        }
      }
    )
  }
)
