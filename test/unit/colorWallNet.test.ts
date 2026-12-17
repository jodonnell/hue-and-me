import { describe, expect, it } from 'vitest'
import { NET_CONFIG, PROTOCOL_VERSION, decodeHostMessage, decodeSnapshotState } from '@/src/net'
import { createGuestGame } from '@/src/session'
import {
  CONFIG,
  createGame,
  finishedCanContents,
  type Can,
  type CanLocation,
  type Customer,
  type GameState,
  type Order,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openDay, testCan } from './simHelpers'

/* The wall of colours (characters 9.2) in snapshots and in networked play. */

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>
const PICKUP: CanLocation = { kind: 'slot', stationId: 'pickup-area', slot: 0 }
const ALL = CONFIG.colors.map((c) => c.code)

function waiting(): Customer {
  return {
    id: 'customer-1',
    look: 0,
    x: center(10),
    y: center(9),
    tile: { x: 10, y: 9 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 2000,
    patienceTotal: 2200,
    ordering: null,
    orderNumber: 1,
    waitSpot: { x: 10, y: 9 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(colors: string[]): Order {
  return {
    number: 1,
    customerId: 'customer-1',
    items: colors.map((color) => ({ color, sheen: 'matte', amount: 800, status: 'ready' })),
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

const ready = (id: string, color: string, item: number): Can => ({
  ...testCan(id, PICKUP, { ...finishedCanContents(color, 'matte'), state: 'ready' }),
  assignment: { order: 1, item },
})

/** A quiet store with a bundle of Green Light and White waiting in the pickup area. */
function store(colorsSold: string[]): GameState {
  const game = createGame(3)
  return {
    ...game,
    tick: 10,
    nextCanId: 10,
    nextCustomerId: 5,
    nextOrderNumber: 5,
    day: openDay(),
    players: game.players.map((p) => ({
      ...p,
      ...(p.id === 'p1' ? { x: 11500, y: 3500 } : { x: 2333, y: 5600 }),
    })),
    cans: [ready('can-1', 'GRN-01', 0), ready('can-2', 'WHT-01', 1)],
    customers: [waiting()],
    orders: [order(['GRN-01', 'WHT-01'])],
    colorsSold,
  }
}

describe('the wall of colours in snapshots', () => {
  it('uses protocol 40 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(40)
  })

  it('carries the wall, empty or full', () => {
    for (const colorsSold of [[], ['WHT-01', 'BLU-02'], ALL]) {
      const { layout, ...rest } = store(colorsSold)
      expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    }
  })

  it('keeps a snapshot with a full wall well within the message cap', () => {
    const { layout, ...state } = store([...ALL].reverse())
    const message = JSON.stringify({ t: 'snapshot', ack: 1, layout, state })
    expect(message.length).toBeLessThan(NET_CONFIG.maxMessageChars / 4)
  })

  it('refuses a wall the sim could not have kept, without throwing', () => {
    const { layout, ...rest } = store([])
    const tooMany = [...ALL, ...Array(CONFIG.colorWall.maxColors).fill('WHT-01')]
    for (const colorsSold of [
      undefined,
      null,
      'WHT-01',
      ['NOPE-01'],
      ['WHT-01', 'WHT-01'],
      [7],
      tooMany,
    ]) {
      const state = json({ ...rest, colorsSold })
      expect(() => decodeSnapshotState(state, layout)).not.toThrow()
      expect(decodeSnapshotState(state, layout)).toBeNull()
    }
  })
})

describe('the wall of colours in networked play', () => {
  it('both screens show the same wall, and a guest joining later gets all of it', async () => {
    const pair = await netGamePair({ initialState: store(['BLU-02']) })
    await pair.run(200)
    expect(pair.guest.getFrame().current.colorsSold).toEqual(['BLU-02'])
    // The customer comes to the desk and takes their bundle: a sale, two colours.
    await pair.run(6000)
    const host = pair.host.state
    expect(host.stats.cansSold).toBe(2)
    expect(host.colorsSold).toEqual(['BLU-02', 'GRN-01', 'WHT-01'])
    expect(pair.guest.getFrame().current.colorsSold).toEqual(host.colorsSold)
    expect(pair.guest.latestState().colorsSold).toEqual(host.colorsSold)

    // A guest who comes back starts from whatever snapshot comes next: it holds the whole wall.
    pair.guest.stop()
    const layout = pair.guest.layout
    let next: Parameters<typeof createGuestGame>[0]['first'] | null = null
    pair.guestEnd.onMessage((data) => {
      const message = decodeHostMessage(data, CONFIG, layout)
      if (message?.t === 'snapshot' && !next) next = { ...message, layout }
    })
    await pair.run(100)
    if (!next) throw new Error('no snapshot')
    const rejoined = createGuestGame({
      connection: pair.guestEnd,
      selfId: 'p2',
      first: next,
      timers: pair.clock.timers,
      now: pair.clock.now,
      config: CONFIG,
    })
    expect(rejoined.latestState().colorsSold).toEqual(host.colorsSold)
  })
})
