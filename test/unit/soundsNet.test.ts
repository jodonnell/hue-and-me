import { decodeHostMessage, type Snapshot } from '@/src/net'
import {
  createGuestGame,
  createSoundDirector,
  type GuestGame,
  type SignalFeed,
  type SoundCueKind,
  type SoundOutput,
} from '@/src/session'
import {
  CONFIG,
  hammerTicks,
  materialCost,
  secondsToTicks,
  shakeTicks,
  type Config,
  type GameState,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openGame, testCan } from './simHelpers'

/** Short queue patience, so customers get impatient and walk out within the test. */
const CONFIG_FAST: Config = {
  ...CONFIG,
  customers: { ...CONFIG.customers, queuePatienceSeconds: 4 },
}

const NO_PAINT = { white: 0, yellow: 0, blue: 0, red: 0, black: 0 }
const WHITE = { ...NO_PAINT, white: 400 }

/** The store open for 8 more seconds: two customers due, a can in the mixer, one nearly shaken. */
function busyState(): GameState {
  const game = openGame(7, CONFIG_FAST)
  const tick = 200
  return {
    ...game,
    tick,
    day: {
      ...game.day,
      ticksLeft: secondsToTicks(8, CONFIG_FAST),
      arrivals: [
        { tick: tick + 10, cans: 1 },
        { tick: tick + 30, cans: 1 },
      ],
    },
    cans: [
      testCan(
        'can-1',
        { kind: 'slot', stationId: 'mixer-1', slot: 0 },
        {
          sheen: 'matte',
          cost: materialCost(NO_PAINT, 'matte'),
        }
      ),
      testCan(
        'can-2',
        { kind: 'slot', stationId: 'shaker-1', slot: 0 },
        {
          sheen: 'matte',
          state: 'shaking',
          ounces: WHITE,
          cost: materialCost(WHITE, 'matte'),
          hammerTicks: hammerTicks(CONFIG_FAST),
          shakeTicks: shakeTicks(CONFIG_FAST) - 30,
        }
      ),
    ],
    nextCanId: 3,
    // The host stands at the mixer, to open its panel and hold a canister.
    players: game.players.map((p) => (p.id === 'p1' ? { ...p, x: 4500, y: 2400 } : p)),
  }
}

function recorder() {
  const played: SoundCueKind[] = []
  const output: SoundOutput = { setVolume: () => {}, play: (kind) => played.push(kind) }
  return { output, played }
}

const NO_SIGNALS: SignalFeed = { entries: [], note: null }

describe('sounds online', () => {
  it('lets the guest hear the same shared events as the host, each once', async () => {
    const pair = await netGamePair({ initialState: busyState(), config: CONFIG_FAST })
    pair.hostKeys.press('interact')
    await pair.run(200)
    expect(pair.host.getHud().mixer).not.toBeNull()
    const host = recorder()
    const guest = recorder()
    const hostSounds = createSoundDirector({
      output: host.output,
      selfId: 'p1',
      config: CONFIG_FAST,
    })
    const guestSounds = createSoundDirector({
      output: guest.output,
      selfId: 'p2',
      config: CONFIG_FAST,
    })
    // The host holds White for 0.8 s (1.6 oz).
    const pourFrom = pair.clock.now()
    pair.host.setPour('white')
    // Animation frames on both screens, about 60 a second.
    await pair.run(16_000, 16, () => {
      const now = pair.clock.now()
      if (now - pourFrom >= 800) pair.host.setPour(null)
      hostSounds.update({ state: pair.host.latestState(), signals: NO_SIGNALS, gain: 1, now })
      guestSounds.update({ state: pair.guest.latestState(), signals: NO_SIGNALS, gain: 1, now })
    })

    const count = (list: SoundCueKind[]) => {
      const counts: Partial<Record<SoundCueKind, number>> = {}
      for (const kind of list) counts[kind] = (counts[kind] ?? 0) + 1
      return counts
    }
    const heard = count(host.played)
    expect(heard).toMatchObject({
      doorBell: 2,
      // Pouring for 0.8 s and its tail (5.11: 0.35 s more): glugs are kept to about three
      // a second.
      pour: 4,
      shakerDone: 1,
      // Two customers a second apart: their grumbles fall within one rate limit.
      impatience: 1,
      customerLeft: 2,
      closing: 1,
    })
    expect(count(guest.played)).toEqual(heard)
  })

  it('is quiet when a guest rejoins (a new game screen starts from the state it gets)', async () => {
    const pair = await netGamePair({ initialState: busyState(), config: CONFIG_FAST })
    await pair.run(3000)
    // The game is under way: a customer in, paint poured. A director made now hears none of it.
    const late = recorder()
    const sounds = createSoundDirector({ output: late.output, selfId: 'p2', config: CONFIG_FAST })
    const state = pair.guest.latestState()
    expect(state.customers.length).toBeGreaterThan(0)
    sounds.update({ state, signals: NO_SIGNALS, gain: 1, now: pair.clock.now() })
    sounds.update({ state, signals: NO_SIGNALS, gain: 1, now: pair.clock.now() + 16 })
    expect(late.played).toEqual([])
  })

  it('replays nothing when the guest reconnects as a new game from an older snapshot', async () => {
    const pair = await netGamePair({ initialState: busyState(), config: CONFIG_FAST })
    // Every snapshot the guest end receives, to restart from one of them later.
    const snapshots: { at: number; snapshot: Snapshot }[] = []
    let rejoined: GuestGame | null = null
    pair.guestEnd.onMessage((data) => {
      const message = decodeHostMessage(data, CONFIG_FAST, pair.guest.layout)
      if (message?.t !== 'snapshot') return
      snapshots.push({ at: pair.clock.now(), snapshot: message })
      rejoined?.receive(message)
    })
    await pair.run(200)
    const host = recorder()
    const guest = recorder()
    const hostSounds = createSoundDirector({
      output: host.output,
      selfId: 'p1',
      config: CONFIG_FAST,
    })
    // One director for the guest's screen across both of its game objects.
    const guestSounds = createSoundDirector({
      output: guest.output,
      selfId: 'p2',
      config: CONFIG_FAST,
    })
    let current: GuestGame = pair.guest
    const frame = () => {
      const now = pair.clock.now()
      hostSounds.update({ state: pair.host.latestState(), signals: NO_SIGNALS, gain: 1, now })
      guestSounds.update({ state: current.latestState(), signals: NO_SIGNALS, gain: 1, now })
    }
    await pair.run(3000, 16, frame)
    expect(guest.played).toContain('doorBell')
    expect(guest.played).toContain('shakerDone')

    // The link drops; the guest comes back as a new game, starting from a snapshot 2.5 s old
    // (further back than the director takes in as a gap), so the customers' arrivals and the
    // shaker's ding come round again in what it gets next.
    pair.guest.stop()
    const stale = snapshots.filter((s) => s.at <= pair.clock.now() - 2500).at(-1)
    if (!stale) throw new Error('no older snapshot')
    rejoined = createGuestGame({
      connection: pair.guestEnd,
      selfId: 'p2',
      first: { ...stale.snapshot, layout: pair.guest.layout },
      timers: pair.clock.timers,
      now: pair.clock.now,
      config: CONFIG_FAST,
    })
    rejoined.start()
    current = rejoined
    await pair.run(13_000, 16, frame)

    const count = (list: SoundCueKind[], kind: SoundCueKind) =>
      list.filter((k) => k === kind).length
    for (const kind of [
      'doorBell',
      'orderTaken',
      'shakerDone',
      'customerLeft',
      'closing',
    ] as const) {
      expect(count(guest.played, kind), kind).toBe(count(host.played, kind))
    }
    expect(count(guest.played, 'doorBell')).toBe(2)
    expect(count(guest.played, 'shakerDone')).toBe(1)
  })
})
