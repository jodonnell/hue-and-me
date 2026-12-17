import { describe, expect, it } from 'vitest'
import {
  NET_CONFIG,
  PROTOCOL_VERSION,
  decodeGuestMessage,
  decodeHostMessage,
  decodeSignal,
  encodeMessage,
} from '@/src/net'
import {
  SIGNAL_CONFIG,
  SIGNAL_LIMIT_NOTE,
  createLocalGame,
  createRateLimiter,
  createSignalChannel,
  signalFromRequest,
  type SignalRequest,
} from '@/src/session'
import {
  CONFIG,
  QUICK_MESSAGE_IDS,
  createGame,
  type Axis,
  type Customer,
  type GameState,
  type Order,
  type Signal,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openDay } from './simHelpers'

/*
 * 4.5: pings and quick messages in a running game: sending each kind, the partner's screen
 * showing them (as text and as markers), the rate limit, and the host checking the guest's.
 */

const SCALE = CONFIG.positionScale
const at = (t: number) => Math.round(t * SCALE)

function standing(state: GameState, id: 'p1' | 'p2', x: number, y: number, fy: Axis = -1) {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === id ? { ...p, x: at(x), y: at(y), facingX: 0 as Axis, facingY: fy } : p
    ),
  }
}

function customer(n: number, x: number, y: number): Customer {
  return {
    id: `customer-${n}`,
    look: 0,
    x: at(x),
    y: at(y),
    tile: { x: Math.floor(x), y: Math.floor(y) },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 50_000,
    patienceTotal: 50_000,
    ordering: null,
    orderNumber: n,
    waitSpot: { x: Math.floor(x), y: Math.floor(y) },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(n: number): Order {
  return {
    number: n,
    customerId: `customer-${n}`,
    items: [{ color: 'BLU-02', sheen: 'matte', amount: 400, status: 'toDo' }],
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

/** Day 1 open, p1 at the lid station, p2 at the spawn facing north, one waiting customer. */
function scene(): GameState {
  const game = createGame(3)
  const placed = standing(standing(game, 'p1', 5.5, 2.5), 'p2', 7.5, 5.5)
  return {
    ...placed,
    day: openDay(),
    customers: [customer(1, 10.5, 9.5)],
    orders: [order(1)],
    nextCustomerId: 2,
    nextOrderNumber: 2,
    stock: { ...placed.stock, emptyCans: 0 },
  }
}

describe('requests into signals', () => {
  const state = scene()

  it.each<[SignalRequest, Signal | null]>([
    [
      { kind: 'ping' },
      { kind: 'ping', target: { kind: 'station', stationId: 'lid-station-1', slot: null } },
    ],
    [
      { kind: 'pingOrder', orderNumber: 1 },
      { kind: 'ping', target: { kind: 'order', orderNumber: 1 } },
    ],
    [{ kind: 'pingOrder', orderNumber: 5 }, null],
    [
      { kind: 'pingShortage', product: 'emptyCans' },
      { kind: 'ping', target: { kind: 'shortage', product: 'emptyCans' } },
    ],
    [{ kind: 'pingShortage', product: 'black' }, null],
  ])('%j → %j', (request, signal) => {
    expect(signalFromRequest(state, 'p1', request)).toEqual(signal)
  })

  it('makes every quick message', () => {
    for (const message of QUICK_MESSAGE_IDS) {
      const signal = signalFromRequest(state, 'p2', { kind: 'message', message })
      expect(signal).toMatchObject({ kind: 'message', message })
    }
    // From the spawn, "Need help" says where; "Out of stock" names the supply that's out.
    expect(signalFromRequest(state, 'p2', { kind: 'message', message: 'needHelp' })).toEqual({
      kind: 'message',
      message: 'needHelp',
      target: { kind: 'location', x: 7, y: 5 },
    })
    expect(signalFromRequest(state, 'p2', { kind: 'message', message: 'outOfStock' })).toEqual({
      kind: 'message',
      message: 'outOfStock',
      target: { kind: 'shortage', product: 'emptyCans' },
    })
  })
})

describe('the rate limit', () => {
  it('allows the limit within a window, then again once the oldest falls out of it', () => {
    const limiter = createRateLimiter(3, 1000)
    expect([0, 100, 200, 300].map((t) => limiter.allow(t))).toEqual([true, true, true, false])
    // Refused sends don't count: at 1000 the first has gone.
    expect(limiter.allow(999)).toBe(false)
    expect(limiter.allow(1000)).toBe(true)
    expect(limiter.allow(1001)).toBe(false)
    limiter.reset()
    expect(limiter.allow(1002)).toBe(true)
  })

  it('refuses a player’s own signals past the limit, with a note, and lets them go later', () => {
    let now = 0
    const channel = createSignalChannel({ selfId: 'p1', now: () => now })
    const state = scene()
    for (let i = 0; i < NET_CONFIG.signalLimit; i++) {
      expect(channel.send({ kind: 'ping' }, state)).not.toBeNull()
      now += 10
    }
    expect(channel.send({ kind: 'ping' }, state)).toBeNull()
    expect(channel.board.getFeed().note).toBe(SIGNAL_LIMIT_NOTE)
    expect(channel.board.getFeed().entries).toHaveLength(NET_CONFIG.signalLimit)
    now = NET_CONFIG.signalWindowMs + 10
    expect(channel.send({ kind: 'message', message: 'needHelp' }, state)).not.toBeNull()
    // Sending again clears the note; time clears the rest.
    expect(channel.board.getFeed().note).toBeNull()
  })
})

describe('the board', () => {
  it('lists signals with what they point at, fades markers and forgets them in time', () => {
    let now = 1000
    const channel = createSignalChannel({ selfId: 'p1', now: () => now })
    const board = channel.board
    const state = scene()
    let changes = 0
    board.subscribe(() => changes++)
    channel.send({ kind: 'ping' }, state)
    channel.receive({ kind: 'message', message: 'checkWarehouse', target: null }, state, false)
    expect(changes).toBe(2)
    expect(board.getFeed().entries).toMatchObject([
      { from: 'p1', self: true, subject: 'the lid station', at: 1000 },
      { from: 'p2', self: false, subject: null },
    ])
    // Only signals that point at something get a marker.
    expect(board.markers()).toEqual([
      {
        id: 1,
        from: 'p1',
        self: true,
        target: { kind: 'station', stationId: 'lid-station-1', slot: null },
        message: null,
        alpha: 1,
      },
    ])
    now += SIGNAL_CONFIG.showMs - SIGNAL_CONFIG.fadeMs / 2
    expect(board.markers()[0].alpha).toBeCloseTo(0.5)
    board.prune()
    expect(board.getFeed().entries).toHaveLength(2)
    now += SIGNAL_CONFIG.fadeMs
    expect(board.markers()).toEqual([])
    board.prune()
    expect(board.getFeed().entries).toEqual([])
  })

  it('keeps at most the newest few', () => {
    const channel = createSignalChannel({ selfId: 'p1', now: () => 0 })
    const state = scene()
    for (let i = 0; i < SIGNAL_CONFIG.maxShown + 3; i++) {
      channel.receive({ kind: 'message', message: 'needHelp', target: null }, state, false)
    }
    const ids = channel.board.getFeed().entries.map((e) => e.id)
    expect(ids).toHaveLength(SIGNAL_CONFIG.maxShown)
    expect(ids[ids.length - 1]).toBe(SIGNAL_CONFIG.maxShown + 3)
  })

  it('checks a partner’s signal when asked to: target and rate limit', () => {
    let now = 0
    const channel = createSignalChannel({ selfId: 'p1', now: () => now })
    const state = scene()
    const ghost: Signal = { kind: 'ping', target: { kind: 'customer', customerId: 'customer-9' } }
    expect(channel.receive(ghost, state, true)).toBe(false)
    const help: Signal = { kind: 'message', message: 'needHelp', target: null }
    const results = Array.from({ length: NET_CONFIG.signalLimit + 2 }, () => {
      now += 1
      return channel.receive(help, state, true)
    })
    expect(results.filter(Boolean)).toHaveLength(NET_CONFIG.signalLimit)
    // The host's window for the guest is a little shorter, so link bunching isn't refused.
    now += NET_CONFIG.signalWindowMs - NET_CONFIG.signalHostSlackMs
    expect(channel.receive(help, state, true)).toBe(true)
  })
})

describe('solo', () => {
  it('shows your own pings (there is no one to send them to)', () => {
    let now = 0
    const game = createLocalGame({
      readInput: () => ({ moveX: 0, moveY: 0, action: 'none' }),
      initialState: scene(),
      now: () => now,
      scheduleFrame: () => () => {},
    })
    game.sendSignal({ kind: 'ping' })
    game.sendSignal({ kind: 'message', message: 'paintReady' })
    expect(game.signals.getFeed().entries.map((e) => e.signal.kind)).toEqual(['ping', 'message'])
    expect(game.signals.markers()).toHaveLength(2)
    now += SIGNAL_CONFIG.showMs
    expect(game.signals.markers()).toEqual([])
  })
})

describe('signals on the wire', () => {
  it('uses protocol 25 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(25)
  })

  const good: Signal[] = [
    { kind: 'ping', target: { kind: 'customer', customerId: 'customer-1' } },
    { kind: 'ping', target: { kind: 'station', stationId: 'shelf-1', slot: 1 } },
    { kind: 'ping', target: { kind: 'station', stationId: 'shaker-1', slot: null } },
    { kind: 'ping', target: { kind: 'order', orderNumber: 3 } },
    { kind: 'ping', target: { kind: 'shortage', product: 'powder' } },
    { kind: 'ping', target: { kind: 'location', x: 0, y: 12 } },
    ...QUICK_MESSAGE_IDS.map((message): Signal => ({ kind: 'message', message, target: null })),
    {
      kind: 'message',
      message: 'takeCustomer',
      target: { kind: 'customer', customerId: 'customer-2' },
    },
  ]

  it.each(good)('round-trips %j both ways', (signal) => {
    expect(decodeGuestMessage(encodeMessage({ t: 'signal', signal }))).toEqual({
      t: 'signal',
      signal,
    })
    expect(decodeHostMessage(encodeMessage({ t: 'signal', signal }))).toEqual({
      t: 'signal',
      signal,
    })
  })

  it.each([
    null,
    'ping',
    [],
    {},
    { kind: 'wave' },
    { kind: 'ping' },
    { kind: 'ping', target: null },
    { kind: 'ping', target: { kind: 'customer' } },
    { kind: 'ping', target: { kind: 'customer', customerId: '' } },
    { kind: 'ping', target: { kind: 'customer', customerId: 'x'.repeat(65) } },
    { kind: 'ping', target: { kind: 'station', stationId: 'shelf-1' } },
    { kind: 'ping', target: { kind: 'station', stationId: 'shelf-1', slot: -1 } },
    { kind: 'ping', target: { kind: 'station', stationId: 'shelf-1', slot: 99 } },
    { kind: 'ping', target: { kind: 'order', orderNumber: 0 } },
    { kind: 'ping', target: { kind: 'order', orderNumber: 1.5 } },
    { kind: 'ping', target: { kind: 'shortage', product: 'gold' } },
    { kind: 'ping', target: { kind: 'location', x: -1, y: 0 } },
    { kind: 'ping', target: { kind: 'location', x: 0, y: 1e9 } },
    { kind: 'message', message: 'hello', target: null },
    { kind: 'message', message: 'needHelp' },
    { kind: 'message', message: 'needHelp', target: { kind: 'order' } },
    { kind: 'message', message: '__proto__', target: null },
  ])('refuses %j', (signal) => {
    expect(decodeSignal(signal)).toBeNull()
    expect(decodeGuestMessage(JSON.stringify({ t: 'signal', signal }))).toBeNull()
    expect(decodeHostMessage(JSON.stringify({ t: 'signal', signal }))).toBeNull()
  })

  it('never throws on junk', () => {
    const junk = [
      '{"t":"signal","signal":{"kind":"ping","target":{"kind":"station","stationId":{},"slot":"1"}}}',
      '{"t":"signal","signal":{"__proto__":{"kind":"ping"}}}',
      '{"t":"signal"}',
      '{"t":"signal","signal":[1,2]}',
      'not json',
    ]
    for (const data of junk) {
      expect(() => decodeGuestMessage(data)).not.toThrow()
      expect(decodeGuestMessage(data)).toBeNull()
      expect(decodeHostMessage(data)).toBeNull()
    }
  })

  it('drops unknown fields', () => {
    const data = JSON.stringify({
      t: 'signal',
      signal: { kind: 'ping', extra: 1, target: { kind: 'order', orderNumber: 2, more: true } },
    })
    expect(decodeGuestMessage(data)).toEqual({
      t: 'signal',
      signal: { kind: 'ping', target: { kind: 'order', orderNumber: 2 } },
    })
  })
})

describe('pings in networked play', () => {
  it('a guest’s ping and quick message show on the host’s screen, and on its own', async () => {
    const pair = await netGamePair({ initialState: scene() })
    await pair.run(100)
    pair.guest.sendSignal({ kind: 'ping' })
    pair.guest.sendSignal({ kind: 'message', message: 'needHelp' })
    // Its own confirmation straight away.
    expect(pair.guest.signals.getFeed().entries.map((e) => e.self)).toEqual([true, true])
    await pair.run(100)
    expect(pair.host.signals.getFeed().entries).toMatchObject([
      {
        from: 'p2',
        self: false,
        signal: { kind: 'ping', target: { kind: 'location', x: 7, y: 5 } },
        subject: 'a spot',
      },
      { from: 'p2', signal: { kind: 'message', message: 'needHelp' } },
    ])
    expect(pair.host.signals.markers().map((m) => m.from)).toEqual(['p2', 'p2'])
  })

  it('a host’s pings show on the guest’s screen', async () => {
    const pair = await netGamePair({ initialState: scene() })
    await pair.run(100)
    pair.host.sendSignal({ kind: 'ping' })
    pair.host.sendSignal({ kind: 'pingOrder', orderNumber: 1 })
    pair.host.sendSignal({ kind: 'pingShortage', product: 'emptyCans' })
    pair.host.sendSignal({ kind: 'message', message: 'paintReady' })
    await pair.run(100)
    expect(pair.guest.signals.getFeed().entries).toMatchObject([
      { from: 'p1', self: false, subject: 'the lid station' },
      { from: 'p1', subject: 'order #1' },
      { from: 'p1', subject: 'the Empty cans shortage' },
      {
        from: 'p1',
        subject: 'the lid station',
        signal: { kind: 'message', message: 'paintReady' },
      },
    ])
    expect(pair.host.signals.getFeed().entries.every((e) => e.self)).toBe(true)
  })

  it('the host drops a guest’s signal for something that isn’t there', async () => {
    const pair = await netGamePair({ initialState: scene() })
    await pair.run(100)
    const bad: Signal[] = [
      { kind: 'ping', target: { kind: 'customer', customerId: 'customer-8' } },
      { kind: 'ping', target: { kind: 'station', stationId: 'shaker-9', slot: null } },
      { kind: 'ping', target: { kind: 'order', orderNumber: 7 } },
      { kind: 'ping', target: { kind: 'location', x: 60, y: 60 } },
    ]
    for (const signal of bad) pair.guestEnd.send(encodeMessage({ t: 'signal', signal }))
    pair.guestEnd.send(JSON.stringify({ t: 'signal', signal: { kind: 'ping' } }))
    await pair.run(100)
    expect(pair.host.signals.getFeed().entries).toEqual([])
  })

  it('a guest taking its place back doesn’t reset its rate limit', async () => {
    const pair = await netGamePair({ initialState: scene() })
    await pair.run(100)
    const signal: Signal = { kind: 'message', message: 'needHelp', target: null }
    for (let i = 0; i < 10; i++) pair.guestEnd.send(encodeMessage({ t: 'signal', signal }))
    await pair.run(50)
    pair.host.detach()
    pair.host.attach(pair.hostEnd)
    for (let i = 0; i < 10; i++) pair.guestEnd.send(encodeMessage({ t: 'signal', signal }))
    await pair.run(50)
    expect(pair.host.signals.getFeed().entries).toHaveLength(NET_CONFIG.signalLimit)
  })

  it('the host holds a flooding guest to the rate limit', async () => {
    const pair = await netGamePair({ initialState: scene() })
    await pair.run(100)
    const signal: Signal = { kind: 'message', message: 'needHelp', target: null }
    for (let i = 0; i < 20; i++) pair.guestEnd.send(encodeMessage({ t: 'signal', signal }))
    await pair.run(100)
    expect(pair.host.signals.getFeed().entries).toHaveLength(NET_CONFIG.signalLimit)
    // An honest guest is held back at home, with a note.
    for (let i = 0; i < NET_CONFIG.signalLimit + 1; i++) {
      pair.guest.sendSignal({ kind: 'message', message: 'needHelp' })
    }
    expect(pair.guest.signals.getFeed().note).toBe(SIGNAL_LIMIT_NOTE)
    await pair.run(NET_CONFIG.signalWindowMs + 100)
    const before = pair.host.signals.getFeed().entries.at(-1)?.id ?? 0
    pair.guest.sendSignal({ kind: 'message', message: 'needHelp' })
    await pair.run(100)
    expect(pair.host.signals.getFeed().entries.at(-1)?.id).toBe(before + 1)
    expect(pair.guest.signals.getFeed().note).toBeNull()
  })
})
