import {
  NET_CONFIG,
  TransportError,
  createBroadcastTransport,
  createFakeNetwork,
  parseRoomCode,
  peerIdForRoom,
  type Transport,
} from '../../src/net'
import {
  CLIENT_VERSION,
  createSeatSession,
  readSeatRoom,
  writeSeatRoom,
  type ClaimSeat,
  type Seat,
  type SeatNet,
  type SeatSession,
  type SeatStorage,
} from '../../src/session'
import { CONFIG } from '../../src/sim'
import { manualTimers, scriptedBytes } from './netHelpers'

function memoryStorage(): SeatStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  }
}

/** Seat tabs on one fake network, sharing storage and seat claims like tabs of one browser. */
function browser(net: SeatNet = 'tabs', codes = ['PEER23', 'PEER45', 'PEER67']) {
  const network = createFakeNetwork()
  /** Connects made by seat tabs, by room id. */
  const connects: string[] = []
  const hides: (() => void)[] = []
  const clock = manualTimers()
  const storage = memoryStorage()
  const held = new Set<Seat>()
  const claimSeat: ClaimSeat = (seat) => {
    if (held.has(seat)) return Promise.resolve(null)
    held.add(seat)
    return Promise.resolve(() => held.delete(seat))
  }
  const randomBytes = scriptedBytes(NET_CONFIG.roomCodeAlphabet, codes)
  const counted = (): Transport => {
    const transport = network.transport()
    return {
      listen: (id) => transport.listen(id),
      connect: (id, options) => {
        connects.push(id)
        return transport.connect(id, options)
      },
    }
  }
  const open = (seat: Seat, version = CLIENT_VERSION, transport: Transport = counted()) =>
    createSeatSession({
      seat,
      net,
      transport,
      storage,
      claimSeat,
      onPageHide: (listener) => {
        hides.push(listener)
        return () => hides.splice(hides.indexOf(listener), 1)
      },
      timers: clock.timers,
      now: clock.now,
      randomBytes,
      version,
    })
  /** Moves time on, delivering messages as it goes. */
  const run = async (ms = 0) => {
    await network.flush()
    for (let t = 0; t < ms; t += 50) {
      clock.advance(50)
      await network.flush()
    }
  }
  return { network, clock, storage, held, connects, hides, open, run }
}

function summary(session: SeatSession) {
  const view = session.getView()
  return {
    phase: view.phase,
    players: view.room?.lobby?.players.map((p) => `${p.id}:${p.name}:${p.apron}:${p.ready}`),
    role: view.room?.game?.role ?? null,
  }
}

const PLAYING_HOST = {
  phase: 'playing',
  players: ['p1:Seat 1:teal:true', 'p2:Seat 2:orange:true'],
  role: 'host',
}
const PLAYING_GUEST = { ...PLAYING_HOST, role: 'guest' }

describe('seat tabs', () => {
  it('start a game by themselves once both seats are open (seat 1 first)', async () => {
    const b = browser()
    const one = b.open(1)
    await b.run()
    expect(one.getView()).toMatchObject({ phase: 'waiting', message: 'Waiting for seat 2…' })
    expect(b.network.listeningIds()).toEqual([peerIdForRoom(NET_CONFIG.seatRoomCode)])
    const two = b.open(2)
    await b.run()
    expect(summary(one)).toEqual(PLAYING_HOST)
    expect(summary(two)).toEqual(PLAYING_GUEST)
  })

  it('start a game when seat 2 opens first and keeps trying', async () => {
    const b = browser()
    const two = b.open(2)
    await b.run(NET_CONFIG.seatRetryMs * 3)
    expect(two.getView()).toMatchObject({ phase: 'waiting', message: 'Waiting for seat 1…' })
    const one = b.open(1)
    await b.run(NET_CONFIG.seatRetryMs * 2)
    expect(summary(one)).toEqual(PLAYING_HOST)
    expect(summary(two)).toEqual(PLAYING_GUEST)
  })

  it('refuse a second tab for a taken seat', async () => {
    const b = browser()
    const one = b.open(1)
    await b.run()
    const again = b.open(1)
    await b.run()
    expect(again.getView()).toMatchObject({
      phase: 'failed',
      message: expect.stringMatching(/Seat 1 is already open in another tab/),
    })
    expect(one.getView().phase).toBe('waiting')
  })

  it('explain when seat 1 cannot open its room', async () => {
    const b = browser()
    // Another tab (with no seat claim) already listens on the seat room.
    await b.network.transport().listen(peerIdForRoom(NET_CONFIG.seatRoomCode))
    const one = b.open(1)
    await b.run()
    expect(one.getView()).toMatchObject({
      phase: 'failed',
      message: `Room ${NET_CONFIG.seatRoomCode} is already open in another tab or window.`,
    })
  })

  it('put seat 2 back into the same game when it reloads, and carry on', async () => {
    const b = browser()
    const one = b.open(1)
    const two = b.open(2)
    await b.run(NET_CONFIG.seatRetryMs)
    const firstGame = one.getView().room?.game
    expect(summary(two)).toEqual(PLAYING_GUEST)
    two.leave()
    expect(b.held.has(2)).toBe(false)
    await b.run()
    // Seat 1 keeps its game, paused until seat 2 is back.
    expect(firstGame?.running).toBe(true)
    expect(one.getView()).toMatchObject({ phase: 'playing' })
    expect(one.getView().room?.pause).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    const twoAgain = b.open(2)
    await b.run(NET_CONFIG.seatRetryMs)
    expect(summary(one)).toEqual(PLAYING_HOST)
    expect(summary(twoAgain)).toEqual(PLAYING_GUEST)
    expect(one.getView().room?.game).toBe(firstGame)
    // Both seats mark themselves ready, and the game carries on after the countdown.
    expect(one.getView().room?.pause?.countdown).not.toBeNull()
    await b.run(CONFIG.resumeCountdownSeconds * 1000)
    expect(one.getView().room?.pause).toBeNull()
    expect(twoAgain.getView().room?.pause).toBeNull()
  })

  it('start a fresh game for both when seat 1 reloads', async () => {
    const b = browser()
    const one = b.open(1)
    const two = b.open(2)
    await b.run(NET_CONFIG.seatRetryMs)
    one.leave()
    await b.run()
    expect(two.getView()).toMatchObject({
      phase: 'waiting',
      message: 'Seat 1 closed the game. Waiting for it to come back…',
    })
    const oneAgain = b.open(1)
    await b.run(NET_CONFIG.seatRetryMs * 2)
    expect(summary(oneAgain)).toEqual(PLAYING_HOST)
    expect(summary(two)).toEqual(PLAYING_GUEST)
  })

  it('stop trying when the versions differ', async () => {
    const b = browser()
    b.open(1)
    const two = b.open(2, { ...CLIENT_VERSION, build: 'other' })
    await b.run(NET_CONFIG.seatRetryMs * 3)
    expect(two.getView()).toMatchObject({
      phase: 'failed',
      message: expect.stringMatching(/different version/),
    })
    expect(b.clock.pending()).toBe(0)
  })

  it('give the seat back and stop retrying on leave', async () => {
    const b = browser()
    const two = b.open(2)
    await b.run(NET_CONFIG.seatRetryMs)
    two.leave()
    two.leave()
    expect(two.getView().phase).toBe('left')
    expect(b.held.size).toBe(0)
    await b.run(NET_CONFIG.seatRetryMs * 3)
    expect(b.clock.pending()).toBe(0)
  })
})

describe('seat tabs over PeerJS', () => {
  it('pass the room code through storage, past a stale code from an old tab', async () => {
    const b = browser('peer')
    expect(parseRoomCode('STAYE3')).toBe('STAYE3')
    writeSeatRoom(b.storage, 'STAYE3', 1)
    const two = b.open(2)
    await b.run(NET_CONFIG.seatPeerRetryMs * 2)
    expect(two.getView().phase).toBe('waiting')
    const one = b.open(1)
    await b.run()
    expect(one.getView().room?.roomCode).toBe('PEER23')
    expect(readSeatRoom(b.storage)).toBe('PEER23')
    await b.run(NET_CONFIG.seatPeerRetryMs * 2)
    expect(summary(one)).toEqual(PLAYING_HOST)
    expect(summary(two)).toEqual(PLAYING_GUEST)
    expect(two.getView().room?.roomCode).toBe('PEER23')
  })

  it('put seat 2 back into the same room after it reloads, and tidy the code away on leaving', async () => {
    const b = browser('peer')
    const one = b.open(1)
    const two = b.open(2)
    await b.run(NET_CONFIG.seatPeerRetryMs * 2)
    expect(summary(two)).toEqual(PLAYING_GUEST)
    const game = one.getView().room?.game
    two.leave()
    await b.run()
    expect(one.getView().room?.roomCode).toBe('PEER23')
    const twoAgain = b.open(2)
    await b.run(NET_CONFIG.seatPeerRetryMs * 2)
    expect(summary(twoAgain)).toEqual(PLAYING_GUEST)
    expect(twoAgain.getView().room?.roomCode).toBe('PEER23')
    expect(one.getView().room?.game).toBe(game)
    one.leave()
    expect(readSeatRoom(b.storage)).toBeNull()
  })

  it('send seat 2 to the new room when seat 1 reloads mid-game', async () => {
    const b = browser('peer')
    const one = b.open(1)
    const two = b.open(2)
    await b.run(NET_CONFIG.seatPeerRetryMs * 2)
    expect(summary(two)).toEqual(PLAYING_GUEST)
    // Seat 1's tab dies without a word: no "room closed" gets out, and its code stays published.
    const published = b.storage.data.get(NET_CONFIG.seatRoomStorageKey)!
    b.network.connections()[0][1].cut()
    b.network.connections()[0][0].cut()
    one.leave()
    b.storage.data.set(NET_CONFIG.seatRoomStorageKey, published)
    await b.run(NET_CONFIG.linkTimeoutMs + 1000)
    expect(two.getView().room?.link).toBe('reconnecting')
    const oneAgain = b.open(1)
    await b.run(NET_CONFIG.seatPeerRetryMs * 3)
    const newCode = oneAgain.getView().room?.roomCode
    expect(newCode).not.toBe('PEER23')
    expect(summary(oneAgain)).toEqual(PLAYING_HOST)
    expect(summary(two)).toEqual(PLAYING_GUEST)
    expect(two.getView().room?.roomCode).toBe(newCode)
  })

  it('wait while no code has been published', async () => {
    const b = browser('peer')
    const two = b.open(2)
    await b.run(NET_CONFIG.seatPeerRetryMs * 3)
    expect(two.getView()).toMatchObject({ phase: 'waiting', room: null })
  })
})

describe('the published seat room', () => {
  it('reads back what was written, and nothing else', () => {
    const storage = memoryStorage()
    expect(readSeatRoom(storage)).toBeNull()
    expect(readSeatRoom(null)).toBeNull()
    writeSeatRoom(storage, 'ABC234', 5)
    expect(JSON.parse(storage.data.get(NET_CONFIG.seatRoomStorageKey)!)).toEqual({
      code: 'ABC234',
      at: 5,
    })
    expect(readSeatRoom(storage)).toBe('ABC234')
    for (const bad of ['nope', '{"code":"bad"}', '[]', 'null', '{"code":5}']) {
      storage.setItem(NET_CONFIG.seatRoomStorageKey, bad)
      expect(readSeatRoom(storage)).toBeNull()
    }
    const throwing: SeatStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
      removeItem: () => {},
    }
    expect(readSeatRoom(throwing)).toBeNull()
    expect(() => writeSeatRoom(throwing, 'ABC234')).not.toThrow()
  })
})

describe('seat 2 over PeerJS, sparing the broker', () => {
  it('tries a dead code once, then waits for a new one without connecting', async () => {
    const b = browser('peer')
    writeSeatRoom(b.storage, 'STAYE3', 1)
    const two = b.open(2)
    await b.run(5 * 60 * 1000)
    expect(b.connects).toEqual([peerIdForRoom('STAYE3')])
    expect(two.getView().phase).toBe('waiting')
    // The same code published again (a new value) is worth one more try.
    writeSeatRoom(b.storage, 'STAYE3', 2)
    await b.run(60 * 1000)
    expect(b.connects).toHaveLength(2)
  })

  it('backs off while the broker is unreachable', async () => {
    const b = browser('peer')
    writeSeatRoom(b.storage, 'PEER23', 1)
    const calls: number[] = []
    const unreachable: Transport = {
      listen: () => Promise.reject(new TransportError('network', 'down')),
      connect: () => {
        calls.push(b.clock.now())
        return Promise.reject(new TransportError('network', 'down'))
      },
    }
    const two = b.open(2, CLIENT_VERSION, unreachable)
    await b.run(5 * 60 * 1000)
    const gaps = calls.slice(1).map((at, i) => at - calls[i])
    // Each wait is longer than the last, up to the cap (plus one storage look).
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1])
    expect(gaps[0]).toBeGreaterThanOrEqual(NET_CONFIG.seatPeerRetryMs)
    expect(Math.max(...gaps)).toBeLessThanOrEqual(
      NET_CONFIG.seatPeerRetryMaxMs + NET_CONFIG.seatRetryMs
    )
    expect(calls.length).toBeGreaterThanOrEqual(5)
    expect(calls.length).toBeLessThan(20)
    expect(two.getView().phase).toBe('waiting')
  })

  it('gives up after a while, lets the seat go, and can try again', async () => {
    const b = browser('peer')
    const two = b.open(2)
    await b.run(NET_CONFIG.seatGiveUpMs)
    expect(two.getView()).toMatchObject({
      phase: 'failed',
      message: expect.stringMatching(/Seat 1 didn't turn up/),
    })
    expect(b.held.size).toBe(0)
    expect(b.clock.pending()).toBe(0)
    two.retry()
    await b.run()
    expect(two.getView().phase).toBe('waiting')
    expect(b.held.has(2)).toBe(true)
    b.open(1)
    await b.run(NET_CONFIG.seatRetryMs * 2)
    expect(summary(two)).toEqual(PLAYING_GUEST)
  })

  it('takes the published code back when seat 1 goes away', async () => {
    const b = browser('peer')
    b.open(1)
    await b.run()
    expect(readSeatRoom(b.storage)).toBe('PEER23')
    for (const hide of [...b.hides]) hide()
    expect(readSeatRoom(b.storage)).toBeNull()
  })
})

describe('seat tabs without BroadcastChannel', () => {
  it('say so on both seats, instead of waiting', async () => {
    const b = browser()
    const broken = () =>
      createBroadcastTransport({
        createChannel: () => {
          throw new Error('BroadcastChannel is not defined')
        },
      })
    const one = b.open(1, CLIENT_VERSION, broken())
    const two = b.open(2, CLIENT_VERSION, broken())
    await b.run(NET_CONFIG.seatRetryMs * 3)
    for (const session of [one, two]) {
      expect(session.getView()).toMatchObject({
        phase: 'failed',
        message: expect.stringMatching(/can't pass messages between its tabs/),
      })
    }
    expect(b.held.size).toBe(0)
  })
})

describe('leaving a seat', () => {
  it('disposes the transport', async () => {
    const b = browser()
    const dispose = vi.fn()
    const transport = { ...b.network.transport(), dispose }
    const one = b.open(1, CLIENT_VERSION, transport)
    await b.run()
    one.leave()
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it('lets a failed seat go, so another tab can take it', async () => {
    const b = browser()
    await b.network.transport().listen(peerIdForRoom(NET_CONFIG.seatRoomCode))
    const one = b.open(1)
    await b.run()
    expect(one.getView().phase).toBe('failed')
    expect(b.held.size).toBe(0)
  })
})
