// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  NET_CONFIG,
  PROTOCOL_VERSION,
  createFakeNetwork,
  decodeGuestMessage,
  decodeHostMessage,
  decodeSnapshotState,
  encodeMessage,
} from '@/src/net'
import { createSaveStore } from '@/src/save'
import {
  createGuestLobby,
  createHostLobby,
  createRejoinTokens,
  type HostLobby,
  type OnlineLobby,
} from '@/src/session'
import { CONFIG, createTutorialGame, setLobbyTutorial, type GameState } from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { manualTimers, memoryStorage, scriptedBytes } from './netHelpers'
import { sampleSave } from './saveHelpers'
import { createDriver, doTutorialStep, playTutorialUntil } from './tutorialDriver'

/*
 * The tutorial online (5.5): its state in snapshots, the guest's tutorial commands, the host's
 * choice in the lobby, a tutorial played to the end by both players, and that it never touches
 * a saved campaign.
 */

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>
const step = (state: GameState) => state.tutorial?.step

describe('the tutorial on the wire', () => {
  it('uses protocol 38 or later (8.5: the base and bag steps)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(38)
  })

  it('carries the tutorial in snapshots, and refuses a broken one without throwing', () => {
    const { layout, ...rest } = playTutorialUntil('storage', ['p1', 'p2']).state
    expect(rest.tutorial?.customers).toHaveLength(1)
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const t = rest.tutorial!
    const broken: unknown[] = [
      { ...rest, tutorial: undefined },
      { ...rest, tutorial: 'yes' },
      { ...rest, tutorial: { ...t, step: 'nap' } },
      { ...rest, tutorial: { ...t, players: [] } },
      { ...rest, tutorial: { ...t, players: ['p2', 'p1'] } },
      { ...rest, tutorial: { ...t, moveTicks: [1] } },
      { ...rest, tutorial: { ...t, moveTicks: [-1, 0] } },
      { ...rest, tutorial: { ...t, booked: ['p1', 'p1'] } },
      { ...rest, tutorial: { ...t, reached: ['ordered', 'ordered'] } },
      { ...rest, tutorial: { ...t, reached: ['flying'] } },
      { ...rest, tutorial: { ...t, stepTick: rest.tick + 1 } },
      { ...rest, tutorial: { ...t, skippedAll: 'no' } },
      {
        ...rest,
        tutorial: { ...t, customers: [{ customerId: 'x', color: 'WHT-01', sheen: 'matte' }] },
      },
      { ...rest, tutorial: { ...t, customers: [{ ...t.customers[0], color: 'NOPE-1' }] } },
    ]
    for (const value of broken) {
      expect(() => decodeSnapshotState(json(value), layout)).not.toThrow()
      expect(decodeSnapshotState(json(value), layout)).toBeNull()
    }
  })

  it('reads the guest’s tutorial commands, and nothing malformed', () => {
    const input = (extra: Record<string, unknown>) =>
      decodeGuestMessage(
        encodeMessage({
          t: 'input',
          input: { seq: 1, moveX: 0, moveY: 0, action: 'tutorial', seenFocus: null, ...extra },
        } as never)
      )
    expect(input({ tutorial: { kind: 'book', step: 'colorBook' } })).toEqual({
      t: 'input',
      input: {
        seq: 1,
        moveX: 0,
        moveY: 0,
        action: 'tutorial',
        seenFocus: null,
        tutorial: { kind: 'book', step: 'colorBook' },
      },
    })
    expect(input({})).toBeNull()
    expect(input({ tutorial: { kind: 'win', step: 'move' } })).toBeNull()
    expect(
      input({ tutorial: { kind: 'skip', step: 'move' }, seenFocus: { stationId: 'x' } })
    ).toBeNull()
  })

  it('carries the host’s choice of the tutorial in the lobby', () => {
    const lobby = {
      players: [{ id: 'p1' as const, name: 'Rosa', apron: 'teal' as const, ready: true }],
    }
    const chosen = setLobbyTutorial(lobby, true)
    expect(chosen).toEqual({ players: [{ ...lobby.players[0], ready: false }], tutorial: true })
    expect(setLobbyTutorial(chosen, false)).toEqual({
      players: [{ ...lobby.players[0], ready: false }],
    })
    const decode = (value: unknown) =>
      decodeHostMessage(JSON.stringify({ t: 'lobbyState', lobby: value }), CONFIG, null)
    expect(decode(chosen)).toEqual({ t: 'lobbyState', lobby: chosen })
    expect(decode(lobby)).toEqual({ t: 'lobbyState', lobby })
    expect(decode({ ...lobby, tutorial: false })).toBeNull()
    expect(decode({ ...lobby, tutorial: 'yes' })).toBeNull()
  })
})

describe('the tutorial played online', () => {
  it('waits for both to walk and open their books; either can skip; the host opens after the shop', async () => {
    const pair = await netGamePair({ initialState: createTutorialGame(7, ['p1', 'p2']) })
    await pair.run(100)
    expect(step(pair.guest.latestState())).toBe('move')

    // The host walks: still waiting for the guest.
    pair.hostKeys.walk(-1, 0)
    await pair.run(1500)
    pair.hostKeys.walk(0, 0)
    await pair.run(100)
    expect(step(pair.host.state)).toBe('move')
    expect(pair.guest.getHud().tutorial).toMatchObject({
      step: 'move',
      forEach: true,
      selfDone: false,
      partnerDone: true,
      partnerTakesPart: true,
    })
    pair.guestKeys.walk(1, 0)
    await pair.run(1500)
    pair.guestKeys.walk(0, 0)
    await pair.run(200)
    expect(step(pair.host.state)).toBe('takeOrder')
    expect(step(pair.guest.latestState())).toBe('takeOrder')

    // The guest skips taking the order.
    pair.guest.sendPanel({ kind: 'tutorial', command: { kind: 'skip', step: 'takeOrder' } })
    await pair.run(200)
    expect(step(pair.host.state)).toBe('colorBook')
    expect(pair.host.state.tutorial?.skipped).toEqual(['takeOrder'])

    // Each opens their book.
    pair.guest.sendPanel({ kind: 'tutorial', command: { kind: 'book', step: 'colorBook' } })
    await pair.run(200)
    expect(pair.host.state.tutorial?.booked).toEqual(['p2'])
    expect(pair.host.getHud().tutorial).toMatchObject({ selfDone: false, partnerDone: true })
    pair.host.sendPanel({ kind: 'tutorial', command: { kind: 'book', step: 'colorBook' } })
    await pair.run(200)
    expect(step(pair.guest.latestState())).toBe('base')

    for (const id of ['base', 'baseShake', 'pour', 'lid', 'shake', 'deliver', 'storage'] as const) {
      const game = id === 'pour' || id === 'shake' ? pair.host : pair.guest
      game.sendPanel({ kind: 'tutorial', command: { kind: 'skip', step: id } })
      await pair.run(150)
      expect(step(pair.host.state)).not.toBe(id)
    }
    expect(step(pair.host.state)).toBe('shop')
    await pair.run(200)
    expect(pair.guest.latestState().day.phase).toBe('beforeOpening')

    // The shop: the guest fills the cart, both get ready, only the host opens.
    const readyFor = { day: 1, step: 'open' as const }
    pair.guest.sendPanel({ kind: 'dayReady', ready: true, readyFor })
    pair.host.sendPanel({ kind: 'dayReady', ready: true, readyFor })
    await pair.run(200)
    expect(pair.host.confirmDay()).toBe('Put something in the cart first.')
    pair.guest.sendPanel({
      kind: 'cartChange',
      step: readyFor,
      product: 'emptyCans',
      pack: 0,
      delta: 1,
    })
    await pair.run(200)
    pair.guest.sendPanel({ kind: 'dayReady', ready: true, readyFor })
    pair.host.sendPanel({ kind: 'dayReady', ready: true, readyFor })
    await pair.run(200)
    expect(pair.host.confirmDay()).toBeNull()
    await pair.run(200)
    // 5.10: then a case, a bag of powder (8.5) and a cartridge from the warehouse (skipped
    // here, either can).
    expect(step(pair.host.state)).toBe('case')
    pair.guest.sendPanel({ kind: 'tutorial', command: { kind: 'skip', step: 'case' } })
    await pair.run(200)
    pair.guest.sendPanel({ kind: 'tutorial', command: { kind: 'skip', step: 'bag' } })
    await pair.run(200)
    pair.host.sendPanel({ kind: 'tutorial', command: { kind: 'skip', step: 'cartridge' } })
    await pair.run(200)
    expect(step(pair.host.state)).toBe('mixing')
    await pair.run(4000)
    expect(pair.guest.latestState().day.phase).toBe('open')
    expect(pair.guest.latestState().unlocks.ingredients).toEqual(['white', 'yellow'])
    expect(pair.guest.latestState().customers).toHaveLength(1)
  })

  it('is finished by the guest setting the last can on the counter', async () => {
    // Played up to the last customer, whose Butter Up the guest made and holds at the counter.
    const d = playTutorialUntil('mixing', ['p1', 'p2'])
    d.until((s) => s.day.phase === 'open' && s.customers.length === 1, 'the last customer')
    d.takeOrder('p1')
    d.makePaint('p2', 'semiGloss', { white: 1.5, yellow: 0.5 })
    d.standAt('p2', 'frontCounter', 1)
    d.standAt('p1', 'shelf')
    const pair = await netGamePair({ initialState: d.state })
    await pair.run(200)
    expect(step(pair.guest.latestState())).toBe('mixing')
    pair.guestKeys.press('interact')
    for (let i = 0; i < 40 && step(pair.host.state) !== 'done'; i++) await pair.run(250)
    expect(pair.host.state.tutorial).toMatchObject({ step: 'done', skippedAll: false })
    await pair.run(200)
    expect(pair.guest.getHud().tutorial).toMatchObject({ step: 'done', skippedAll: false })
  })

  it('skipping the whole tutorial ends it for both', async () => {
    const pair = await netGamePair({ initialState: createTutorialGame(7, ['p1', 'p2']) })
    await pair.run(100)
    pair.guest.sendPanel({ kind: 'tutorial', command: { kind: 'skipAll', step: 'move' } })
    await pair.run(200)
    expect(pair.host.getHud().tutorial).toMatchObject({ step: 'done', skippedAll: true })
    expect(pair.guest.getHud().tutorial).toMatchObject({ step: 'done', skippedAll: true })
  })
})

/** A browser with its own saves and rejoin tokens. */
function browser() {
  const storage = memoryStorage()
  return { storage, saves: createSaveStore(storage), tokens: createRejoinTokens(storage) }
}

async function tutorialRoom() {
  const network = createFakeNetwork()
  const clock = manualTimers()
  const rosa = browser()
  const theo = browser()
  // Both already have the same saved campaign (Rosa's, and Theo's copy).
  rosa.saves.put(sampleSave())
  theo.saves.put(sampleSave({ selfId: 'p2', fromPartner: true }))
  const host: HostLobby = createHostLobby({
    transport: network.transport(),
    name: 'Rosa',
    randomBytes: scriptedBytes(NET_CONFIG.roomCodeAlphabet, ['HUE234']),
    timers: clock.timers,
    now: clock.now,
    onPageHide: () => () => {},
    saves: rosa.saves,
    tutorial: true,
  })
  await network.flush()
  const guest: OnlineLobby = createGuestLobby({
    transport: network.transport(),
    roomCode: 'HUE234',
    name: 'Theo',
    timers: clock.timers,
    now: clock.now,
    tokens: theo.tokens,
    saves: theo.saves,
  })
  await network.flush()
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += 10) {
      clock.advance(10)
      await network.flush()
    }
  }
  return { host, guest, rosa, theo, run, network }
}

describe('choosing the tutorial in the lobby', () => {
  it('the host chooses it, the guest sees it, and changing it clears both ready marks', async () => {
    const { host, guest, network } = await tutorialRoom()
    expect(guest.getView().lobby?.tutorial).toBe(true)
    host.setReady(true)
    guest.setReady(true)
    await network.flush()
    host.setTutorial(false)
    await network.flush()
    expect(guest.getView().lobby?.tutorial).toBeUndefined()
    expect(guest.getView().lobby?.players.map((p) => p.ready)).toEqual([false, false])
    host.setTutorial(true)
    await network.flush()
    expect(guest.getView().lobby?.tutorial).toBe(true)
  })

  it('starts a tutorial for both, which never saves and leaves saved campaigns as they were', async () => {
    const { host, guest, rosa, theo, run, network } = await tutorialRoom()
    const before = { rosa: json(rosa.saves.list()), theo: json(theo.saves.list()) }
    host.setReady(true)
    guest.setReady(true)
    await network.flush()
    expect(host.start()).toBe(true)
    await run(200)
    const hostGame = host.getView().game!
    const guestGame = guest.getView().game!
    expect(hostGame.latestState().tutorial?.players).toEqual(['p1', 'p2'])
    expect(guestGame.getHud().tutorial?.step).toBe('move')

    // Skip to the shop, buy something, open: cash changes in the tutorial only.
    for (const id of [
      'move',
      'takeOrder',
      'colorBook',
      'base',
      'baseShake',
      'pour',
      'lid',
    ] as const) {
      hostGame.sendPanel({ kind: 'tutorial', command: { kind: 'skip', step: id } })
      await run(100)
    }
    for (const id of ['shake', 'deliver', 'storage'] as const) {
      guestGame.sendPanel({ kind: 'tutorial', command: { kind: 'skip', step: id } })
      await run(100)
    }
    expect(hostGame.latestState().day.phase).toBe('beforeOpening')
    const readyFor = { day: 1, step: 'open' as const }
    hostGame.sendPanel({ kind: 'cartChange', step: readyFor, product: 'white', pack: 0, delta: 2 })
    await run(100)
    hostGame.sendPanel({ kind: 'dayReady', ready: true, readyFor })
    guestGame.sendPanel({ kind: 'dayReady', ready: true, readyFor })
    await run(200)
    expect(hostGame.confirmDay?.()).toBeNull()
    await run(4000)
    expect(hostGame.latestState().cash).toBeLessThan(CONFIG.pricing.startingCash)

    // Saving is refused, by hand or at the end.
    expect(host.save()).toBe(false)
    hostGame.sendPanel({ kind: 'tutorial', command: { kind: 'skipAll', step: 'case' } })
    await run(500)
    expect(guestGame.getHud().tutorial?.step).toBe('done')
    expect(host.save()).toBe(false)
    host.leave()
    await run(200)
    expect(json(rosa.saves.list())).toEqual(before.rosa)
    expect(json(theo.saves.list())).toEqual(before.theo)
    expect(host.getView().saved).toBeNull()
  })

  it('a continued campaign is never a tutorial', async () => {
    const network = createFakeNetwork()
    const clock = manualTimers()
    const rosa = browser()
    const host = createHostLobby({
      transport: network.transport(),
      randomBytes: scriptedBytes(NET_CONFIG.roomCodeAlphabet, ['HUE234']),
      timers: clock.timers,
      now: clock.now,
      onPageHide: () => () => {},
      saves: rosa.saves,
      resume: sampleSave(),
      tutorial: true,
    })
    await network.flush()
    expect(host.getView().lobby?.tutorial).toBeUndefined()
    host.setTutorial(true)
    expect(host.getView().lobby?.tutorial).toBeUndefined()
  })
})

describe('a whole tutorial by the scripted players', () => {
  it('reaches the end with every step done (both players taking part)', () => {
    const d = createDriver(createTutorialGame(11, ['p1', 'p2']))
    for (const id of [
      'move',
      'takeOrder',
      'colorBook',
      'base',
      'baseShake',
      'pour',
      'lid',
      'shake',
      'deliver',
      'storage',
      'shop',
      'case',
      'bag',
      'cartridge',
      'mixing',
    ] as const) {
      expect(step(d.state)).toBe(id)
      doTutorialStep(d, id, ['p1', 'p2'])
      d.until((s) => step(s) !== id, `leaving ${id}`, 20)
    }
    expect(d.state.tutorial).toMatchObject({ step: 'done', skipped: [] })
  })
})
