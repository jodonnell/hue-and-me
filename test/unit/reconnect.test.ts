import {
  NET_CONFIG,
  createFakeNetwork,
  decodeHostMessage,
  encodeMessage,
  peerIdForRoom,
  type FakeConnection,
} from '../../src/net'
import {
  createGuestLobby,
  createHostLobby,
  createRejoinTokens,
  type HostLobby,
  type OnlineLobby,
  type RejoinTokens,
} from '../../src/session'
import { CONFIG } from '../../src/sim'
import { manualTimers, memoryStorage, scriptedBytes } from './netHelpers'

/*
 * Chunk 1.7: a dropped link pauses the game for both, the guest gets back in with its rejoin
 * token, and the game carries on once both players are ready again.
 */

const CODE = 'HUE234'

/** A browser: its own rejoin-token storage. */
function browser() {
  const storage = memoryStorage()
  return { storage, tokens: createRejoinTokens(storage) }
}

/** Spells out the room code first, then real random bytes (for seeds and tokens). */
function codeThenRandom(code: string) {
  const spell = scriptedBytes(NET_CONFIG.roomCodeAlphabet, [code])
  let first = true
  return (bytes: Uint8Array<ArrayBuffer>) => {
    if (first) spell(bytes)
    else crypto.getRandomValues(bytes)
    first = false
  }
}

function setup() {
  const network = createFakeNetwork()
  const clock = manualTimers()
  const host = createHostLobby({
    transport: network.transport(),
    name: 'Rosa',
    randomBytes: codeThenRandom(CODE),
    timers: clock.timers,
    now: clock.now,
    onPageHide: () => () => {},
  })
  const join = (tokens: RejoinTokens, name = 'Theo') =>
    createGuestLobby({
      transport: network.transport(),
      roomCode: CODE,
      name,
      timers: clock.timers,
      now: clock.now,
      tokens,
    })
  /** Moves time on in 10 ms steps, delivering messages after each. */
  const run = async (ms: number) => {
    await network.flush()
    for (let t = 0; t < ms; t += 10) {
      clock.advance(10)
      await network.flush()
    }
  }
  return { network, clock, host, join, run }
}

type Ctx = ReturnType<typeof setup>

/** Host and guest in a running game; `theo` is the guest's browser. */
async function playing() {
  const ctx = setup()
  await ctx.network.flush()
  const theo = browser()
  const guest = ctx.join(theo.tokens)
  await ctx.network.flush()
  ctx.host.setReady(true)
  guest.setReady(true)
  await ctx.network.flush()
  expect(ctx.host.start()).toBe(true)
  await ctx.run(100)
  expect(guest.getView().game?.running).toBe(true)
  return { ...ctx, theo, guest }
}

/** The connection pair (guest end, host end) the host is using for its guest right now. */
function liveLink(ctx: Ctx): [FakeConnection, FakeConnection] {
  const open = ctx.network.connections().filter(([g, h]) => g.open && h.open)
  expect(open).toHaveLength(1)
  return open[0]
}

function hostTick(host: HostLobby) {
  return host.getView().game!.getFrame().current.tick
}

/** Both players say they're ready to carry on, and the countdown runs out. */
async function resume(ctx: Ctx, guest: OnlineLobby) {
  ctx.host.setResumeReady(true)
  guest.setResumeReady(true)
  await ctx.network.flush()
  expect(ctx.host.getView().pause?.countdown).toBe(CONFIG.resumeCountdownSeconds)
  await ctx.run(CONFIG.resumeCountdownSeconds * 1000)
  expect(ctx.host.getView().pause).toBeNull()
  expect(guest.getView().pause).toBeNull()
}

describe('a guest whose link drops mid-game', () => {
  it('pauses the game for both, gets back in with its token, and carries on once both are ready', async () => {
    const ctx = await playing()
    const hostGame = ctx.host.getView().game!
    const oldGuestGame = ctx.guest.getView().game!
    const p2Before = hostGame.getFrame().current.players[1]

    liveLink(ctx)[0].drop()
    // The host notices at once; the guest starts trying to get back.
    expect(ctx.host.getView().pause).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(ctx.host.getView().notice).toMatch(/Theo lost the connection.*room HUE234/)
    expect(ctx.guest.getView()).toMatchObject({
      phase: 'started',
      link: 'reconnecting',
      pause: { away: ['p1'], ready: [], countdown: null, menu: [], settings: [] },
      notice: expect.stringMatching(/Lost the connection to Rosa/),
    })
    // The last frame stays on screen meanwhile.
    expect(ctx.guest.getView().game).toBe(oldGuestGame)
    expect(oldGuestGame.running).toBe(false)

    await ctx.network.flush()
    // Back in: same place, same game, still paused (nobody ready yet).
    expect(ctx.guest.getView()).toMatchObject({ phase: 'started', link: 'connected', selfId: 'p2' })
    expect(ctx.host.getView().pause).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(ctx.guest.getView().pause).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(ctx.host.getView().game).toBe(hostGame)
    const newGuestGame = ctx.guest.getView().game!
    expect(newGuestGame).not.toBe(oldGuestGame)
    expect(newGuestGame.getFrame().current.players[1]).toMatchObject({
      x: p2Before.x,
      y: p2Before.y,
    })
    expect(ctx.host.getView().lobby?.players.map((p) => `${p.name}:${p.apron}`)).toEqual([
      'Rosa:teal',
      'Theo:orange',
    ])

    // Nothing moves until both are ready.
    const frozen = hostTick(ctx.host)
    await ctx.run(1000)
    expect(hostTick(ctx.host)).toBe(frozen)
    await resume(ctx, ctx.guest)
    await ctx.run(500)
    expect(hostTick(ctx.host)).toBeGreaterThan(frozen)

    // The guest's keys reach the host again.
    newGuestGame.input.plug({
      direction: () => ({ x: -1, y: -1 }),
      takeCommand: () => 'none',
      dispose() {},
    })
    const before = hostGame.getFrame().current.players[1].x
    await ctx.run(500)
    expect(hostGame.getFrame().current.players[1].x).toBeLessThan(before)
  })

  it('takes its place back from a reopened tab in the same browser', async () => {
    const ctx = await playing()
    const hostGame = ctx.host.getView().game!
    ctx.guest.leave()
    await ctx.run(100)
    expect(ctx.host.getView().pause?.away).toEqual(['p2'])

    const again = ctx.join(ctx.theo.tokens, 'Someone else')
    await ctx.run(100)
    expect(again.getView()).toMatchObject({ phase: 'started', selfId: 'p2', link: 'connected' })
    expect(again.getView().game?.role).toBe('guest')
    expect(ctx.host.getView().game).toBe(hostGame)
    // The place comes back as it was (name included).
    expect(ctx.host.getView().lobby?.players[1]).toMatchObject({ name: 'Theo', apron: 'orange' })
    expect(ctx.host.getView().notice).toBeNull()
    await resume(ctx, again)
  })

  it('refuses a stale or foreign token, or none, while the place is empty', async () => {
    const ctx = setup()
    await ctx.network.flush()
    // Ann joins, leaves the lobby; Theo takes the place and starts a game with the host.
    const ann = browser()
    const first = ctx.join(ann.tokens, 'Ann')
    await ctx.network.flush()
    const annToken = ann.tokens.get(CODE)
    expect(annToken).toMatch(/^[0-9a-f]{32}$/)
    first.leave()
    await ctx.network.flush()
    const theo = browser()
    const guest = ctx.join(theo.tokens)
    await ctx.network.flush()
    expect(theo.tokens.get(CODE)).not.toBe(annToken)
    ctx.host.setReady(true)
    guest.setReady(true)
    await ctx.network.flush()
    ctx.host.start()
    await ctx.run(100)
    guest.leave()
    await ctx.network.flush()
    expect(ctx.host.getView().pause?.away).toEqual(['p2'])

    // Ann's old token, someone else's made-up token, and no token at all are all turned away:
    // the place is held for Theo.
    const stale = ctx.join(ann.tokens, 'Ann')
    const foreign = browser()
    foreign.tokens.set(CODE, 'ab'.repeat(NET_CONFIG.rejoinTokenBytes))
    const forged = ctx.join(foreign.tokens, 'Mallory')
    const none = ctx.join(browser().tokens, 'Nobody')
    await ctx.network.flush()
    for (const lobby of [stale, forged, none]) {
      expect(lobby.getView()).toMatchObject({
        phase: 'ended',
        refused: 'held',
        error: expect.stringMatching(/being held for the player who left.*same browser/),
      })
    }
    // A refused token is forgotten.
    expect(ann.tokens.get(CODE)).toBeNull()
    expect(ctx.host.getView().pause?.away).toEqual(['p2'])

    // Theo still can.
    const back = ctx.join(theo.tokens)
    await ctx.run(100)
    expect(back.getView()).toMatchObject({ phase: 'started', link: 'connected' })
    expect(ctx.host.getView().pause?.away).toEqual([])
  })

  it('lets the newest connection with the token win over one that only looks alive', async () => {
    const ctx = await playing()
    const [oldGuestEnd, oldHostEnd] = liveLink(ctx)
    // The old link stays "open" on the host's side (nobody told it otherwise).
    const again = ctx.join(ctx.theo.tokens)
    await ctx.run(100)
    expect(oldHostEnd.open).toBe(false)
    expect(oldGuestEnd.open).toBe(false)
    const [newGuestEnd] = liveLink(ctx)
    expect(newGuestEnd).not.toBe(oldGuestEnd)
    // The old one is told, and doesn't fight back for the place.
    expect(ctx.guest.getView()).toMatchObject({
      phase: 'ended',
      error: expect.stringMatching(/another tab or window/),
    })
    expect(again.getView()).toMatchObject({ phase: 'started', link: 'connected' })
    expect(ctx.theo.tokens.get(CODE)).not.toBeNull()
    await ctx.run(1000)
    liveLink(ctx)
    await resume(ctx, again)
  })

  it('notices a link that died silently, and pauses', async () => {
    const ctx = await playing()
    const [guestEnd, hostEnd] = liveLink(ctx)
    guestEnd.cut()
    hostEnd.cut()
    await ctx.run(NET_CONFIG.linkTimeoutMs - 500)
    expect(ctx.host.getView().pause).toBeNull()
    // (Keep the guest from getting straight back in, to see the pause.)
    ctx.network.setBrokerUp(peerIdForRoom(CODE), false)
    await ctx.run(1000)
    // Both sides gave up on it: the host paused and the guest went looking for a new link.
    expect(hostEnd.open).toBe(false)
    expect(guestEnd.open).toBe(false)
    expect(ctx.host.getView().pause).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(ctx.guest.getView().link).toBe('reconnecting')
    ctx.network.setBrokerUp(peerIdForRoom(CODE), true)
    await ctx.run(NET_CONFIG.rejoinRetryMaxMs)
    expect(ctx.guest.getView().link).toBe('connected')
    expect(ctx.host.getView().pause).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
  })

  it('pings while nothing else flows, so a paused game keeps its link', async () => {
    const ctx = await playing()
    ctx.host.getView().game!.input.plug(null)
    liveLink(ctx)[0].drop()
    await ctx.run(100)
    // Paused (nobody ready): no snapshots or inputs flow, only pings.
    await ctx.run(NET_CONFIG.linkTimeoutMs * 3)
    expect(ctx.guest.getView().link).toBe('connected')
    expect(ctx.network.connections().filter(([g]) => g.open)).toHaveLength(1)
  })
})

describe('pause and resume', () => {
  it('needs both players ready; taking a mark off stops the countdown', async () => {
    const ctx = await playing()
    liveLink(ctx)[0].drop()
    await ctx.run(100)
    const frozen = hostTick(ctx.host)
    ctx.host.setResumeReady(true)
    await ctx.network.flush()
    expect(ctx.guest.getView().pause).toEqual({
      away: [],
      ready: ['p1'],
      countdown: null,
      menu: [],
      settings: [],
    })
    ctx.guest.setResumeReady(true)
    await ctx.network.flush()
    expect(ctx.host.getView().pause?.countdown).toBe(3)
    await ctx.run(1000)
    expect(ctx.guest.getView().pause?.countdown).toBe(2)
    ctx.guest.setResumeReady(false)
    await ctx.network.flush()
    expect(ctx.host.getView().pause).toEqual({
      away: [],
      ready: ['p1'],
      countdown: null,
      menu: [],
      settings: [],
    })
    await ctx.run(5000)
    expect(hostTick(ctx.host)).toBe(frozen)
    await resume(ctx, ctx.guest)
  })

  it("ignores ready marks while a player is away, and the partner's drop takes them off", async () => {
    const ctx = await playing()
    liveLink(ctx)[0].drop()
    ctx.host.setResumeReady(true)
    expect(ctx.host.getView().pause).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    await ctx.run(100)
    ctx.host.setResumeReady(true)
    ctx.guest.setResumeReady(true)
    await ctx.network.flush()
    expect(ctx.host.getView().pause?.countdown).toBe(3)
    // The guest drops during the countdown: paused again, every mark gone.
    liveLink(ctx)[0].drop()
    expect(ctx.host.getView().pause).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    await ctx.run(CONFIG.resumeCountdownSeconds * 1000)
    expect(ctx.host.getView().pause).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
  })

  it('drops key presses made while paused', async () => {
    const ctx = await playing()
    const hostGame = ctx.host.getView().game!
    const presses: string[] = ['interact', 'interact']
    hostGame.input.plug({
      direction: () => ({ x: 0, y: 0 }),
      takeCommand: () => (presses.shift() as 'interact' | undefined) ?? 'none',
      dispose() {},
    })
    liveLink(ctx)[0].drop()
    await ctx.run(100)
    await resume(ctx, ctx.guest)
    expect(presses).toEqual([])
  })
})

describe('the host', () => {
  it('tells the guest when it leaves; the guest forgets its token', async () => {
    const ctx = await playing()
    ctx.host.leave()
    await ctx.network.flush()
    expect(ctx.guest.getView()).toMatchObject({
      phase: 'ended',
      error: 'The host closed the room.',
    })
    expect(ctx.theo.tokens.get(CODE)).toBeNull()
    expect(ctx.clock.pending()).toBe(0)
  })

  it('gets back in after losing the broker and its link, and the guest rejoins', async () => {
    const ctx = await playing()
    const hostGame = ctx.host.getView().game!
    // The host's network drops: the broker loses it, and the link to the guest breaks.
    ctx.network.setBrokerUp(peerIdForRoom(CODE), false)
    liveLink(ctx)[0].drop()
    expect(ctx.host.getView().notice).toMatch(/matchmaking server/)
    await ctx.run(5000)
    // The guest keeps trying (nobody answers on the code meanwhile).
    expect(ctx.guest.getView()).toMatchObject({ phase: 'started', link: 'reconnecting' })
    expect(ctx.host.getView().pause?.away).toEqual(['p2'])
    // The broker is back (the transport got back under the same code by itself).
    ctx.network.setBrokerUp(peerIdForRoom(CODE), true)
    expect(ctx.host.getView().notice).toMatch(/Theo lost the connection/)
    await ctx.run(NET_CONFIG.rejoinRetryMaxMs)
    expect(ctx.guest.getView()).toMatchObject({ phase: 'started', link: 'connected' })
    expect(ctx.host.getView().game).toBe(hostGame)
    expect(ctx.host.getView().notice).toBeNull()
    await resume(ctx, ctx.guest)
  })

  it('can open a room under a given code, and a guest joins it as usual', async () => {
    const network = createFakeNetwork()
    const clock = manualTimers()
    const host = createHostLobby({
      transport: network.transport(),
      roomCode: 'AGAIN2',
      timers: clock.timers,
      now: clock.now,
      onPageHide: () => () => {},
    })
    await network.flush()
    expect(host.getView()).toMatchObject({ phase: 'lobby', roomCode: 'AGAIN2' })
    expect(network.listeningIds()).toEqual([peerIdForRoom('AGAIN2')])
  })

  it('treats a token from an earlier room under the same code as a new guest in the lobby', async () => {
    const ctx = await playing()
    ctx.host.leave()
    await ctx.network.flush()
    // A token kept from before (say the "room closed" never arrived).
    ctx.theo.tokens.set(CODE, 'cd'.repeat(NET_CONFIG.rejoinTokenBytes))
    const host = createHostLobby({
      transport: ctx.network.transport(),
      name: 'Rosa',
      roomCode: CODE,
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      onPageHide: () => () => {},
    })
    await ctx.network.flush()
    const guest = ctx.join(ctx.theo.tokens)
    await ctx.network.flush()
    expect(guest.getView()).toMatchObject({ phase: 'lobby', selfId: 'p2' })
    expect(host.getView().lobby?.players).toHaveLength(2)
  })

  it('says the room closed when the page goes away', async () => {
    const ctx = setup()
    let hide = () => {}
    const host = createHostLobby({
      transport: ctx.network.transport(),
      roomCode: 'PAGE23',
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      onPageHide: (listener) => {
        hide = listener
        return () => {}
      },
    })
    await ctx.network.flush()
    const guest = createGuestLobby({
      transport: ctx.network.transport(),
      roomCode: 'PAGE23',
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      tokens: browser().tokens,
    })
    await ctx.network.flush()
    hide()
    await ctx.network.flush()
    expect(host.getView().phase).toBe('ended')
    expect(guest.getView().error).toBe('The host closed the room.')
  })
})

describe('a guest that cannot get back', () => {
  it('stops after a while and offers to try again', async () => {
    const ctx = await playing()
    // The host vanishes without a word.
    const [guestEnd, hostEnd] = liveLink(ctx)
    guestEnd.cut()
    hostEnd.cut()
    ctx.host.leave()
    await ctx.run(NET_CONFIG.linkTimeoutMs + 100)
    expect(ctx.guest.getView().link).toBe('reconnecting')
    await ctx.run(NET_CONFIG.rejoinGiveUpMs + NET_CONFIG.rejoinRetryMaxMs)
    expect(ctx.guest.getView()).toMatchObject({
      phase: 'started',
      link: 'lost',
      notice: expect.stringMatching(/Couldn't get back to Rosa.*No room with code HUE234/),
    })
    // Nothing left running.
    expect(ctx.clock.pending()).toBe(0)

    // The host comes back under the same code with a new lobby; the guest tries again.
    const host = createHostLobby({
      transport: ctx.network.transport(),
      roomCode: CODE,
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      onPageHide: () => () => {},
    })
    await ctx.network.flush()
    ctx.guest.retry()
    expect(ctx.guest.getView().link).toBe('reconnecting')
    await ctx.network.flush()
    // That host has no game: the guest is in its lobby.
    expect(ctx.guest.getView()).toMatchObject({
      phase: 'lobby',
      link: 'connected',
      game: null,
      pause: null,
    })
    expect(host.getView().lobby?.players).toHaveLength(2)
  })

  it('waits longer after each failed try', async () => {
    const ctx = setup()
    await ctx.network.flush()
    const transport = ctx.network.transport()
    const tries: number[] = []
    const guest = createGuestLobby({
      transport: {
        listen: (id) => transport.listen(id),
        connect: (id, options) => {
          tries.push(ctx.clock.now())
          return transport.connect(id, options)
        },
      },
      roomCode: CODE,
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      tokens: browser().tokens,
    })
    await ctx.network.flush()
    ctx.host.setReady(true)
    guest.setReady(true)
    await ctx.network.flush()
    ctx.host.start()
    await ctx.run(100)
    ctx.network.setBrokerUp(peerIdForRoom(CODE), false)
    liveLink(ctx)[0].drop()
    const dropped = ctx.clock.now()
    await ctx.run(NET_CONFIG.rejoinGiveUpMs + NET_CONFIG.rejoinRetryMaxMs)
    const gaps = tries.slice(1).map((at) => at - dropped)
    // Straight away, then after 1, 2, 4 and 8 s, then every 8 s until giving up.
    const expected = [0, 1000, 3000, 7000]
    for (let at = 15000; at < NET_CONFIG.rejoinGiveUpMs + NET_CONFIG.rejoinRetryMaxMs; at += 8000) {
      expected.push(at)
    }
    expect(gaps).toEqual(expected)
    expect(guest.getView().link).toBe('lost')
  })
})

describe('a guest whose link drops before the game reached it', () => {
  it('ends plainly, keeping its token, and joining again takes the place back', async () => {
    const ctx = setup()
    await ctx.network.flush()
    const theo = browser()
    const guest = ctx.join(theo.tokens)
    await ctx.network.flush()
    ctx.host.setReady(true)
    guest.setReady(true)
    await ctx.network.flush()
    // A start arrives (sent by hand here), but the link breaks before any snapshot does.
    const [guestEnd, hostEnd] = liveLink(ctx)
    hostEnd.send(encodeMessage({ t: 'start', lobby: ctx.host.getView().lobby! }))
    await ctx.network.flush()
    expect(guest.getView()).toMatchObject({ phase: 'started', game: null })
    guestEnd.drop()
    await ctx.run(100)
    expect(guest.getView()).toMatchObject({
      phase: 'ended',
      game: null,
      link: 'connected',
      error: expect.stringMatching(/before the game reached you.*Join again/),
    })
    // The token stays, for joining again.
    expect(theo.tokens.get(CODE)).not.toBeNull()
    expect(ctx.clock.pending()).toBe(0)
  })
})

describe('reconnect timing', () => {
  /** When tries happen: at 0, then `first`, doubling up to `max` between tries. */
  function schedule(first: number, max: number, until: number) {
    const tries = [0]
    for (let wait = first; tries[tries.length - 1] < until; wait = Math.min(wait * 2, max)) {
      tries.push(tries[tries.length - 1] + wait)
    }
    return tries
  }

  it('lets a guest get back in by itself after a 20 s outage of the host', () => {
    const outageMs = 20000
    // The host's tries at getting back to the broker; the first after the outage succeeds.
    const hostBack = schedule(
      NET_CONFIG.brokerReconnectMs,
      NET_CONFIG.brokerReconnectMaxMs,
      outageMs
    ).find((at) => at >= outageMs)!
    // The guest's tries (each failing fast while the host is away) before it gives up.
    const guestTries = schedule(
      NET_CONFIG.rejoinRetryMs,
      NET_CONFIG.rejoinRetryMaxMs,
      NET_CONFIG.rejoinGiveUpMs
    ).filter((at) => at < NET_CONFIG.rejoinGiveUpMs + NET_CONFIG.rejoinRetryMaxMs)
    // A try comes after the host is back, while the guest is still trying.
    const success = guestTries.find((at) => at >= hostBack)
    expect(success).toBeDefined()
    expect(success!).toBeLessThan(NET_CONFIG.rejoinGiveUpMs)
  })
})

describe('a guest whose link drops in the lobby', () => {
  it('leaves the room, as before', async () => {
    const ctx = setup()
    await ctx.network.flush()
    const guest = ctx.join(browser().tokens)
    await ctx.network.flush()
    liveLink(ctx)[0].drop()
    await ctx.network.flush()
    expect(guest.getView()).toMatchObject({
      phase: 'ended',
      error: expect.stringMatching(/Lost the connection to the host/),
    })
    expect(ctx.host.getView().lobby?.players).toHaveLength(1)
    expect(ctx.host.getView().notice).toMatch(/partner left/)
  })
})

describe('message validation on the guest', () => {
  it('ignores pauses before the start', async () => {
    const ctx = setup()
    await ctx.network.flush()
    const guest = ctx.join(browser().tokens)
    await ctx.network.flush()
    liveLink(ctx)[1].send(
      encodeMessage({
        t: 'pause',
        pause: { away: [], ready: [], countdown: null, menu: [], settings: [] },
      })
    )
    await ctx.network.flush()
    expect(guest.getView().pause).toBeNull()
    expect(decodeHostMessage('{"t":"pause"}')).toBeNull()
  })
})
