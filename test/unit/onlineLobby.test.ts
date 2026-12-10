// @vitest-environment node
import {
  NET_CONFIG,
  PROTOCOL_VERSION,
  TransportError,
  createFakeNetwork,
  decodeHostMessage,
  encodeMessage,
  peerIdForRoom,
  type FakeNetwork,
} from '../../src/net'
import {
  CLIENT_VERSION,
  createGuestLobby,
  createHostLobby,
  createRejoinTokens,
  type ClientVersion,
  type RejoinTokens,
  type HostLobby,
  type OnlineLobby,
} from '../../src/session'
import { createGame } from '../../src/sim'
import { manualTimers, memoryStorage, scriptedBytes } from './netHelpers'
import { SIMULATION_TIMEOUT_MS } from './simHelpers'

const ALPHABET = NET_CONFIG.roomCodeAlphabet

function setup(codes = ['HUE234']) {
  const network = createFakeNetwork()
  const clock = manualTimers()
  const host = createHostLobby({
    transport: network.transport(),
    name: 'Rosa',
    randomBytes: scriptedBytes(ALPHABET, codes),
    timers: clock.timers,
    now: clock.now,
  })
  return { network, clock, host }
}

/** A guest joining HUE234 from its own browser (or, given `tokens`, from that one's). */
function join(
  network: FakeNetwork,
  clock: ReturnType<typeof manualTimers>,
  name = 'Theo',
  version: ClientVersion = CLIENT_VERSION,
  tokens: RejoinTokens = createRejoinTokens(memoryStorage())
) {
  return createGuestLobby({
    transport: network.transport(),
    roomCode: 'HUE234',
    name,
    timers: clock.timers,
    now: clock.now,
    version,
    tokens,
  })
}

async function joined() {
  const ctx = setup()
  await ctx.network.flush()
  const guest = join(ctx.network, ctx.clock)
  await ctx.network.flush()
  return { ...ctx, guest }
}

function names(lobby: OnlineLobby | HostLobby) {
  return lobby.getView().lobby?.players.map((p) => `${p.id}:${p.name}:${p.apron}:${p.ready}`)
}

describe('hosting a room', () => {
  it('opens a room under hue-and-me-<CODE> and shows the host alone in the lobby', async () => {
    const { network, host } = setup()
    expect(host.getView().phase).toBe('connecting')
    await network.flush()
    const view = host.getView()
    expect(view).toMatchObject({ role: 'host', phase: 'lobby', roomCode: 'HUE234', selfId: 'p1' })
    expect(network.listeningIds()).toEqual(['hue-and-me-HUE234'])
    expect(names(host)).toEqual(['p1:Rosa:teal:false'])
    expect(view.canStart).toBe(false)
  })

  it('picks a new code when the peer id is taken', async () => {
    const network = createFakeNetwork()
    await network.transport().listen(peerIdForRoom('HUE234'))
    const host = createHostLobby({
      transport: network.transport(),
      randomBytes: scriptedBytes(ALPHABET, ['HUE234', 'DRYCAN']),
      timers: manualTimers().timers,
    })
    await network.flush()
    expect(host.getView()).toMatchObject({ phase: 'lobby', roomCode: 'DRYCAN' })
  })

  it('gives up with a clear message after too many taken codes', async () => {
    const network = createFakeNetwork()
    await network.transport().listen(peerIdForRoom('HUE234'))
    const host = createHostLobby({
      transport: network.transport(),
      randomBytes: scriptedBytes(ALPHABET, ['HUE234']),
      timers: manualTimers().timers,
    })
    await network.flush()
    expect(host.getView().phase).toBe('ended')
    expect(host.getView().error).toMatch(/free room code/)
  })

  it('reports a broker it cannot reach', async () => {
    const host = createHostLobby({
      transport: {
        listen: () => Promise.reject(new TransportError('network', 'down')),
        connect: () => Promise.reject(new TransportError('network', 'down')),
      },
      timers: manualTimers().timers,
    })
    await createFakeNetwork().flush()
    expect(host.getView().phase).toBe('ended')
    expect(host.getView().error).toMatch(/matchmaking server/)
  })

  it('stops listening when the host leaves', async () => {
    const { network, host } = setup()
    await network.flush()
    host.leave()
    expect(host.getView().phase).toBe('ended')
    expect(host.getView().error).toBeNull()
    expect(network.listeningIds()).toEqual([])
  })
})

describe('joining a room', () => {
  it('welcomes the guest as p2 in the free apron, and both see the same lobby', async () => {
    const { host, guest } = await joined()
    expect(guest.getView()).toMatchObject({
      role: 'guest',
      phase: 'lobby',
      selfId: 'p2',
      roomCode: 'HUE234',
    })
    expect(names(host)).toEqual(['p1:Rosa:teal:false', 'p2:Theo:orange:false'])
    expect(guest.getView().lobby).toEqual(host.getView().lobby)
  })

  it('tells the guest when no room has that code', async () => {
    const network = createFakeNetwork()
    const guest = join(network, manualTimers())
    await network.flush()
    expect(guest.getView().phase).toBe('ended')
    expect(guest.getView().error).toMatch(/No room with code HUE234/)
  })

  it('gives up when the host never answers the hello', async () => {
    const network = createFakeNetwork()
    const clock = manualTimers()
    const silent = await network.transport().listen(peerIdForRoom('HUE234'))
    silent.onConnection(() => {})
    const guest = join(network, clock)
    await network.flush()
    expect(guest.getView().phase).toBe('connecting')
    clock.advance(NET_CONFIG.handshakeTimeoutMs)
    expect(guest.getView().phase).toBe('ended')
    expect(guest.getView().error).toMatch(/didn't answer/)
  })

  it('gives up when connecting takes too long', async () => {
    const network = createFakeNetwork()
    const clock = manualTimers()
    await network.transport().listen(peerIdForRoom('HUE234'))
    const guest = join(network, clock)
    // The connection never gets delivered before the timeout.
    clock.advance(NET_CONFIG.connectTimeoutMs)
    expect(guest.getView().error).toMatch(/in time/)
    await network.flush()
    expect(guest.getView().phase).toBe('ended')
    expect(network.connections()).toEqual([])
  })

  it('closes a connection that never says hello', async () => {
    const { network, clock, host } = setup()
    await network.flush()
    const connection = await connectRaw(network)
    clock.advance(NET_CONFIG.handshakeTimeoutMs)
    await network.flush()
    expect(connection.open).toBe(false)
    expect(host.getView().lobby?.players).toHaveLength(1)
  })

  it('closes a connection whose first message is not a hello', async () => {
    const { network, host } = setup()
    await network.flush()
    const connection = await connectRaw(network)
    connection.sendRaw('{"t":"lobby","request":{"kind":"setReady","ready":true}}')
    await network.flush()
    expect(connection.open).toBe(false)
    expect(host.getView().lobby?.players).toHaveLength(1)
  })
})

/** A bare connection to the room, for sending hand-made messages. */
async function connectRaw(network: FakeNetwork) {
  const pending = network.transport().connect(peerIdForRoom('HUE234'))
  await network.flush()
  await pending
  const pairs = network.connections()
  const [guestEnd] = pairs[pairs.length - 1]
  const received: unknown[] = []
  guestEnd.onMessage((data) => received.push(decodeHostMessage(data)))
  return Object.assign(guestEnd, { received })
}

describe('version check', () => {
  it('refuses a guest with a different protocol, with both versions in the message', async () => {
    const { network, clock, host } = setup()
    await network.flush()
    const guest = join(network, clock, 'Theo', {
      ...CLIENT_VERSION,
      protocol: PROTOCOL_VERSION + 1,
    })
    await network.flush()
    const view = guest.getView()
    expect(view.phase).toBe('ended')
    expect(view.error).toMatch(/different version from the host's/)
    expect(view.error).toMatch(/refresh the page/)
    expect(view.error).toContain(`protocol ${PROTOCOL_VERSION}`)
    expect(view.error).toContain(`protocol ${PROTOCOL_VERSION + 1}`)
    expect(host.getView().lobby?.players).toHaveLength(1)
  })

  it('refuses a guest from a different build even with the same protocol', async () => {
    const { network, clock, host } = setup()
    await network.flush()
    const guest = join(network, clock, 'Theo', {
      protocol: PROTOCOL_VERSION,
      build: '0.0.0+abc1234',
    })
    await network.flush()
    const view = guest.getView()
    expect(view.phase).toBe('ended')
    expect(view.error).toContain(`host: ${CLIENT_VERSION.build}`)
    expect(view.error).toContain('you: 0.0.0+abc1234')
    expect(view.error).toMatch(/refresh the page/)
    expect(host.getView().lobby?.players).toHaveLength(1)
  })

  it('uses "dev" as the build id outside production builds', () => {
    expect(CLIENT_VERSION).toEqual({ protocol: PROTOCOL_VERSION, build: 'dev' })
  })

  it('closes the refused connection itself if the guest does not', async () => {
    const { network, clock } = setup()
    await network.flush()
    const connection = await connectRaw(network)
    connection.send(encodeMessage({ t: 'hello', protocol: 999, build: 'future', name: 'X' }))
    await network.flush()
    expect(connection.received).toEqual([
      { t: 'refused', reason: 'version', protocol: PROTOCOL_VERSION, build: expect.any(String) },
    ])
    expect(connection.open).toBe(true)
    clock.advance(NET_CONFIG.refusalCloseDelayMs)
    await network.flush()
    expect(connection.open).toBe(false)
  })

  it('refuses a welcome from a host with a different protocol', async () => {
    const network = createFakeNetwork()
    const fakeHost = await network.transport().listen(peerIdForRoom('HUE234'))
    fakeHost.onConnection((connection) =>
      connection.onMessage(() =>
        connection.send(
          encodeMessage({
            t: 'welcome',
            protocol: PROTOCOL_VERSION + 5,
            build: '9.9.9',
            playerId: 'p2',
            lobby: {
              players: [
                { id: 'p1', name: 'A', apron: 'teal', ready: false },
                { id: 'p2', name: 'B', apron: 'orange', ready: false },
              ],
            },
            token: 'ab'.repeat(NET_CONFIG.rejoinTokenBytes),
            inGame: false,
          })
        )
      )
    )
    const guest = join(network, manualTimers())
    await network.flush()
    expect(guest.getView().phase).toBe('ended')
    expect(guest.getView().error).toContain('9.9.9')
  })
})

describe('full room', () => {
  it('refuses a third peer and leaves the two players alone', async () => {
    const { network, clock, host, guest } = await joined()
    const third = join(network, clock, 'Mallory')
    await network.flush()
    expect(third.getView().phase).toBe('ended')
    expect(third.getView().error).toBe('That room already has two players.')
    expect(names(host)).toEqual(['p1:Rosa:teal:false', 'p2:Theo:orange:false'])
    expect(guest.getView().phase).toBe('lobby')
  })

  it('lets someone new in after the guest leaves', async () => {
    const { network, clock, host, guest } = await joined()
    guest.leave()
    await network.flush()
    expect(host.getView().lobby?.players).toHaveLength(1)
    expect(host.getView().notice).toMatch(/partner left/)
    const next = join(network, clock, 'Ivy')
    await network.flush()
    expect(next.getView().phase).toBe('lobby')
    expect(names(host)).toEqual(['p1:Rosa:teal:false', 'p2:Ivy:orange:false'])
  })
})

describe('lobby changes', () => {
  it('applies guest requests on the host and sends the result back', async () => {
    const { network, host, guest } = await joined()
    guest.setName('  Theodora  the‮ Great ')
    guest.setReady(true)
    await network.flush()
    expect(names(host)).toEqual(['p1:Rosa:teal:false', 'p2:Theodora the Gre:orange:true'])
    expect(guest.getView().lobby).toEqual(host.getView().lobby)
  })

  it('resyncs the guest when the host refuses a request (both grab a free apron at once)', async () => {
    const { network, host, guest } = await joined()
    host.pickApron(null)
    await network.flush()
    guest.pickApron(null)
    await network.flush()
    // Both see teal free and grab it before hearing from each other; the host goes first.
    host.pickApron('teal')
    guest.pickApron('teal')
    expect(guest.getView().notice).toBeNull()
    await network.flush()
    expect(names(host)).toEqual(['p1:Rosa:teal:false', 'p2:Theo:null:false'])
    expect(guest.getView().lobby).toEqual(host.getView().lobby)
    expect(guest.getView().notice).toMatch(/partner is wearing/)
  })

  it("refuses the partner's apron, and lets the players swap through 'no apron'", async () => {
    const { network, host, guest } = await joined()
    guest.pickApron('teal')
    expect(guest.getView().notice).toMatch(/partner is wearing/)
    await network.flush()
    expect(names(guest)).toEqual(['p1:Rosa:teal:false', 'p2:Theo:orange:false'])

    host.pickApron(null)
    await network.flush()
    guest.pickApron('teal')
    await network.flush()
    host.pickApron('orange')
    await network.flush()
    expect(names(guest)).toEqual(['p1:Rosa:orange:false', 'p2:Theo:teal:false'])
  })

  it('ignores junk from the guest without breaking the connection', async () => {
    const { network, host, guest } = await joined()
    const [guestEnd] = network.connections()[0]
    const junk = [
      42,
      null,
      'not json',
      '[]',
      '{"t":"nope"}',
      '{"t":"lobby","request":{"kind":"setName","name":5}}',
      '{"t":"lobby","request":{"kind":"pickApron","apron":"purple"}}',
      `{"t":"lobby","request":{"kind":"setName","name":"${'x'.repeat(NET_CONFIG.maxFieldChars + 1)}"}}`,
      '{"__proto__":{"t":"lobby"},"t":"lobby","request":{"kind":"setReady","ready":"yes"}}',
      'x'.repeat(NET_CONFIG.maxMessageChars + 1),
      new ArrayBuffer(8),
    ]
    for (const data of junk) guestEnd.sendRaw(data)
    await network.flush()
    expect(names(host)).toEqual(['p1:Rosa:teal:false', 'p2:Theo:orange:false'])
    expect(guestEnd.open).toBe(true)
    guest.setReady(true)
    await network.flush()
    expect(names(host)?.[1]).toBe('p2:Theo:orange:true')
  })

  it('ignores junk from the host', async () => {
    const { network, guest } = await joined()
    const [, hostEnd] = network.connections()[0]
    hostEnd.sendRaw('{"t":"lobbyState","lobby":{"players":[{"id":"p3"}]}}')
    hostEnd.sendRaw('{"t":"start"}')
    hostEnd.sendRaw({ t: 'start' })
    await network.flush()
    expect(guest.getView().phase).toBe('lobby')
    expect(guest.getView().lobby?.players).toHaveLength(2)
  })

  it('tells the host when the guest disconnects', async () => {
    const { network, host } = await joined()
    network.connections()[0][0].drop()
    await network.flush()
    expect(host.getView().lobby?.players).toHaveLength(1)
    expect(host.getView().notice).toMatch(/partner left/)
  })

  it('tells the guest when the host leaves', async () => {
    const { network, host, guest } = await joined()
    host.leave()
    await network.flush()
    expect(guest.getView().phase).toBe('ended')
    expect(guest.getView().error).toBe('The host closed the room.')
  })
})

describe('starting the game', () => {
  it('starts only when both players are ready, and both sides move to started', async () => {
    const { network, host, guest } = await joined()
    expect(host.start()).toBe(false)
    host.setReady(true)
    await network.flush()
    expect(host.getView().canStart).toBe(false)
    expect(host.start()).toBe(false)
    guest.setReady(true)
    await network.flush()
    expect(host.getView().canStart).toBe(true)
    expect(guest.getView().canStart).toBe(true)
    expect(host.start()).toBe(true)
    await network.flush()
    expect(host.getView().phase).toBe('started')
    expect(guest.getView().phase).toBe('started')
    expect(guest.getView().lobby).toEqual(host.getView().lobby)
  })

  it('takes the ready mark off when a player changes their name or apron', async () => {
    const { network, host, guest } = await joined()
    host.setReady(true)
    guest.setReady(true)
    await network.flush()
    guest.setName('Theo 2')
    await network.flush()
    expect(host.getView().canStart).toBe(false)
    expect(host.start()).toBe(false)
  })

  it('ignores lobby requests after the start', async () => {
    const { network, host, guest } = await joined()
    host.setReady(true)
    guest.setReady(true)
    await network.flush()
    host.start()
    await network.flush()
    guest.setName('Late')
    host.setName('Late too')
    await network.flush()
    expect(names(host)).toEqual(['p1:Rosa:teal:true', 'p2:Theo:orange:true'])
  })

  it('refuses newcomers after the start', async () => {
    const { network, clock, host, guest } = await joined()
    host.setReady(true)
    guest.setReady(true)
    await network.flush()
    host.start()
    await network.flush()
    const late = join(network, clock, 'Late')
    await network.flush()
    expect(late.getView().error).toBe('That room already has two players.')
  })
})

describe('playing online', { timeout: SIMULATION_TIMEOUT_MS }, () => {
  async function started() {
    const ctx = await joined()
    ctx.host.setReady(true)
    ctx.guest.setReady(true)
    await ctx.network.flush()
    ctx.host.start()
    await ctx.network.flush()
    return ctx
  }

  /** Moves time on in ticks, delivering messages after each. */
  async function run(ctx: Awaited<ReturnType<typeof started>>, ms: number) {
    for (let t = 0; t < ms; t += 10) {
      ctx.clock.advance(10)
      await ctx.network.flush()
    }
  }

  it('starts a game on both sides: the host at once, the guest with the first snapshot', async () => {
    const ctx = await joined()
    ctx.host.setReady(true)
    ctx.guest.setReady(true)
    await ctx.network.flush()
    ctx.host.start()
    const hostGame = ctx.host.getView().game
    expect(hostGame).toMatchObject({ role: 'host', selfId: 'p1', running: true })
    expect(ctx.guest.getView().game).toBeNull()
    await ctx.network.flush()
    const guestGame = ctx.guest.getView().game
    expect(guestGame).toMatchObject({ role: 'guest', selfId: 'p2', running: true })
    expect(guestGame?.getFrame().current).toEqual(hostGame?.getFrame().current)
  })

  it("runs the guest's movement on the host", async () => {
    const ctx = await started()
    const guestGame = ctx.guest.getView().game!
    const hostGame = ctx.host.getView().game!
    const before = hostGame.getFrame().current.players[1]
    guestGame.input.plug({
      direction: () => ({ x: -1, y: -1 }), // up the screen
      takeCommand: () => 'none',
      dispose() {},
    })
    await run(ctx, 500)
    const after = hostGame.getFrame().current.players[1]
    expect(after.x).toBeLessThan(before.x)
    expect(hostGame.getFrame().current.tick).toBeGreaterThanOrEqual(9)
  })

  it('pauses the game and tells the host when the guest disconnects (see reconnect.test.ts)', async () => {
    const ctx = await started()
    const hostGame = ctx.host.getView().game!
    ctx.guest.leave()
    await ctx.network.flush()
    expect(hostGame.running).toBe(true)
    expect(ctx.host.getView().pause).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(ctx.host.getView().notice).toMatch(/Theo lost the connection/)
    // The last frame stays on screen, and nothing moves.
    expect(ctx.host.getView().game).toBe(hostGame)
    const tickNow = hostGame.getFrame().current.tick
    await run(ctx, 500)
    expect(hostGame.getFrame().current.tick).toBe(tickNow)
  })

  it('stops the game and tells the guest when the host leaves', async () => {
    const ctx = await started()
    const guestGame = ctx.guest.getView().game!
    ctx.host.leave()
    await ctx.network.flush()
    expect(guestGame.running).toBe(false)
    expect(ctx.guest.getView()).toMatchObject({
      phase: 'ended',
      error: 'The host closed the room.',
    })
    expect(ctx.clock.pending()).toBe(0)
  })

  it('ignores snapshots before the start and inputs from a lobby', async () => {
    const ctx = await joined()
    const [, hostEnd] = ctx.network.connections()[0]
    const { layout, ...state } = createGame(1)
    hostEnd.sendRaw(JSON.stringify({ t: 'snapshot', ack: 0, layout, state }))
    await ctx.network.flush()
    expect(ctx.guest.getView().game).toBeNull()
    expect(ctx.guest.getView().phase).toBe('lobby')
  })

  it('gives up with a clear error if no snapshot arrives after the start', async () => {
    const ctx = await joined()
    ctx.host.setReady(true)
    ctx.guest.setReady(true)
    await ctx.network.flush()
    // A host that starts but never sends a game.
    const [, hostEnd] = ctx.network.connections()[0]
    hostEnd.sendRaw(JSON.stringify({ t: 'start', lobby: ctx.host.getView().lobby }))
    await ctx.network.flush()
    expect(ctx.guest.getView().phase).toBe('started')
    // (In steps, delivering the pings that keep the link alive meanwhile.)
    await run(ctx, NET_CONFIG.firstSnapshotTimeoutMs - 10)
    expect(ctx.guest.getView().phase).toBe('started')
    await run(ctx, 10)
    expect(ctx.guest.getView()).toMatchObject({
      phase: 'ended',
      error: expect.stringMatching(/didn't arrive or couldn't be read/),
    })
  })

  it('gives up after too many unreadable snapshots in a row', async () => {
    const ctx = await joined()
    ctx.host.setReady(true)
    ctx.guest.setReady(true)
    await ctx.network.flush()
    const [, hostEnd] = ctx.network.connections()[0]
    hostEnd.sendRaw(JSON.stringify({ t: 'start', lobby: ctx.host.getView().lobby }))
    const { layout, ...state } = createGame(1)
    const broken = JSON.stringify({ t: 'snapshot', ack: 0, layout, state: { ...state, tick: -1 } })
    for (let i = 0; i < NET_CONFIG.maxBadSnapshots - 1; i++) hostEnd.sendRaw(broken)
    await ctx.network.flush()
    expect(ctx.guest.getView().phase).toBe('started')
    hostEnd.sendRaw(broken)
    await ctx.network.flush()
    expect(ctx.guest.getView().phase).toBe('ended')
    expect(ctx.guest.getView().game).toBeNull()
  })

  it('cancels the wait once the first snapshot arrives', async () => {
    const ctx = await started()
    const game = ctx.guest.getView().game
    // Just past the timeout is enough to show it was cancelled; this runs the
    // whole game a tick at a time (hence the describe's timeout).
    await run(ctx, NET_CONFIG.firstSnapshotTimeoutMs + 500)
    expect(ctx.guest.getView().phase).toBe('started')
    expect(ctx.guest.getView().game).toBe(game)
    expect(game?.running).toBe(true)
  })
})
