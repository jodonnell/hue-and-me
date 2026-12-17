// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  HOLD_TICKS,
  createWorkTracker,
  type Doing,
  type WorkTracker,
} from '@/src/render/three/doing'
import {
  CONFIG,
  finishedCanContents,
  interactionPoint,
  tick,
  type Can,
  type CanContents,
  type GameState,
  type Player,
  type PlayerId,
  type TickInputs,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openGame, testCan } from './simHelpers'

/* Which player is doing what, from the states drawn: the 3D store's people act by it. */

const LID = 'lid-station-1'
const AT_LID = { x: 5500, y: 2400 }
/** In reach too, farther off, and clear of whoever stands at `AT_LID`. */
const NEAR_LID = { x: 6150, y: 2400 }
const ASIDE = { x: 11500, y: 4500 }
const TICK_MS = 1000 / CONFIG.tickRate
const STILL = { moveX: 0, moveY: 0 } as const

const lidded = (extra: Partial<CanContents> = {}): Can =>
  testCan(
    'can-1',
    { kind: 'slot', stationId: LID, slot: 0 },
    {
      ...finishedCanContents('WHT-01', 'matte'),
      state: 'looseLid',
      hammerTicks: 0,
      shakeTicks: 0,
      ...extra,
    }
  )

function game(p1: Partial<Player>, p2: Partial<Player>, cans: Can[] = [lidded()]): GameState {
  const state = openGame(1)
  return {
    ...state,
    tick: 100,
    players: state.players.map((p) => ({ ...p, ...(p.id === 'p1' ? p1 : p2) })),
    cans,
    nextCanId: cans.length + 1,
  }
}

/** Plays `ticks` ticks with the same inputs, each state drawn three times as on a 60 Hz screen. */
function play(tracker: WorkTracker, from: GameState, inputs: TickInputs, ticks: number) {
  let state = from
  const seen: Record<PlayerId, Doing[]> = { p1: [], p2: [] }
  for (let i = 0; i < ticks; i++) {
    state = tick(state, inputs)
    for (let frame = 0; frame < 3; frame++) {
      const works = tracker.update(state)
      for (const id of ['p1', 'p2'] as const) seen[id].push(works.get(id)?.doing ?? 'nothing')
    }
  }
  return { state, seen, p1: new Set(seen.p1), p2: new Set(seen.p2) }
}

const only = (...doing: Doing[]) => new Set(doing)
const hammering = { ...STILL, hold: true }

/** `state` a tick later, by hand. */
const next = (state: GameState, patch: Partial<GameState> = {}, ticks = 1): GameState => ({
  ...state,
  ...patch,
  tick: state.tick + ticks,
})
const moved = (state: GameState, id: PlayerId, patch: Partial<Player>) =>
  state.players.map((p) => (p.id === id ? { ...p, ...patch } : p))

describe('hammering', () => {
  it('is the player at the station, from the first blow to the last, then nobody', () => {
    const tracker = createWorkTracker()
    const start = game(ASIDE, AT_LID)
    tracker.update(start)
    const during = play(tracker, start, { p2: hammering }, 40)
    expect(during.p2).toEqual(only('hammering'))
    expect(during.p1).toEqual(only('nothing'))
    expect(tracker.update(during.state).get('p2')).toEqual({
      doing: 'hammering',
      stationId: LID,
      canId: 'can-1',
    })
    const sealed = play(tracker, during.state, { p2: hammering }, 10)
    expect(sealed.state.cans[0].state).toBe('sealed')
    expect(play(tracker, sealed.state, {}, HOLD_TICKS + 1).seen.p2.at(-1)).toBe('nothing')
  })

  it('is one player only with both at the station: whoever put the can down', () => {
    for (const id of ['p1', 'p2'] as const) {
      const tracker = createWorkTracker()
      // The other one stands nearer.
      const places = id === 'p1' ? [NEAR_LID, AT_LID] : [AT_LID, NEAR_LID]
      const can = { ...lidded({ state: 'mixing' }), location: { kind: 'player', playerId: id } }
      const start = game(places[0], places[1], [can as Can])
      tracker.update(start)
      const put = play(tracker, start, { [id]: { ...hammering, action: 'interact' } }, 1)
      expect(put.state.cans[0].location).toMatchObject({ stationId: LID })
      const during = play(tracker, put.state, { [id]: hammering }, 20)
      expect(during.seen[id].at(-1)).toBe('hammering')
      expect(during[id === 'p1' ? 'p2' : 'p1']).toEqual(only('nothing'))
    }
  })

  it('is the nearer one if nobody saw how it began', () => {
    const tracker = createWorkTracker()
    const start = game(NEAR_LID, AT_LID, [lidded({ state: 'hammering', hammerTicks: 5 })])
    tracker.update(start)
    const during = play(tracker, start, { p1: hammering, p2: hammering }, 10)
    expect(during.p2).toEqual(only('hammering'))
    expect(during.p1).toEqual(only('nothing'))
  })

  it('stays with whoever was there alone when a partner comes to stand nearer', () => {
    const tracker = createWorkTracker()
    const start = game(NEAR_LID, { x: 5500, y: 3600 })
    tracker.update(start)
    const walkUp = { p1: hammering, p2: { moveX: 0, moveY: -1 } as const }
    const during = play(tracker, start, walkUp, 45)
    expect(during.state.players[1].y).toBeLessThan(2400)
    expect(during.p1).toEqual(only('hammering'))
    expect(during.p2).toEqual(only('nothing'))
  })

  it('does not swap over when the first blow lands as a partner walks up', () => {
    const tracker = createWorkTracker()
    const start = game(NEAR_LID, { x: 5500, y: 3100 })
    tracker.update(start)
    // In reach by the first blow, but still the farther one.
    const { state } = play(tracker, start, { p2: { moveX: 0, moveY: -1 } }, 1)
    const during = play(tracker, state, { p1: hammering, p2: { moveX: 0, moveY: -1 } }, 20)
    expect(during.state.players[1].y).toBeLessThan(2400)
    expect(during.p1).toEqual(only('hammering'))
    expect(during.p2).toEqual(only('nothing'))
  })

  it('stays with a hammerer who shuffles about in reach, shown only while they stand', () => {
    for (const [p1, p2] of [
      [AT_LID, NEAR_LID],
      [NEAR_LID, { x: 5100, y: 2300 }],
    ]) {
      const tracker = createWorkTracker()
      // (The hammerer is there first: the partner steps in after a few blows.)
      const start = game(p1, ASIDE)
      tracker.update(start)
      let { state } = play(tracker, start, { p1: hammering }, 3)
      state = { ...state, players: moved(state, 'p2', p2) }
      for (let i = 0; i < 42; i++) {
        const moveX = i % 6 < 4 ? ([-1, -1, 1, 1] as const)[i % 6] : 0
        const from = state.cans[0].hammerTicks
        state = tick(state, { p1: { moveX, moveY: 0, hold: true } })
        expect(state.cans[0].hammerTicks).toBe(from + 1)
        const works = tracker.update(state)
        expect(state.players[0].moving).toBe(moveX !== 0)
        expect(works.get('p1')?.doing).toBe(moveX === 0 ? 'hammering' : 'nothing')
        expect(works.get('p2')?.doing).toBe('nothing')
      }
    }
  })

  it('is nobody at an auto-lid hammer, whoever stands there', () => {
    const tracker = createWorkTracker()
    const start = game(AT_LID, NEAR_LID)
    const stations = start.layout.stations.map((s) =>
      s.id === LID ? { ...s, machine: 'autoLidHammer' as const } : s
    )
    const auto = { ...start, layout: { ...start.layout, stations } }
    tracker.update(auto)
    const during = play(tracker, auto, { p1: hammering }, 70)
    expect(during.state.cans[0].state).toBe('sealed')
    expect(during.p1).toEqual(only('nothing'))
    expect(during.p2).toEqual(only('nothing'))
  })

  it('stops the moment the player walks off, and passes to a partner who carries on', () => {
    const tracker = createWorkTracker()
    const start = game(NEAR_LID, AT_LID)
    tracker.update(start)
    const { state } = play(tracker, start, { p2: hammering }, 10)
    const leaving = play(tracker, state, { p2: { moveX: 0, moveY: 1 } }, 12)
    expect(leaving.state.players[1].y).toBeGreaterThan(4000)
    expect(leaving.p1).toEqual(only('nothing'))
    expect(leaving.p2).toEqual(only('nothing'))
    const taken = play(tracker, leaving.state, { p1: hammering }, 5)
    expect(taken.p1).toEqual(only('hammering'))
    expect(taken.p2).toEqual(only('nothing'))
  })

  it('rides out gaps between blows and late snapshots, but not letting go', () => {
    const tracker = createWorkTracker()
    const start = game(ASIDE, AT_LID)
    tracker.update(start)
    let { state } = play(tracker, start, { p2: hammering }, 5)
    const progress = (ticks: number) => [
      lidded({ state: 'hammering', hammerTicks: state.cans[0].hammerTicks + ticks }),
    ]
    const doing = () => tracker.update(state).get('p2')?.doing
    for (let round = 0; round < 4; round++) {
      for (let quiet = 0; quiet < HOLD_TICKS; quiet++) {
        state = next(state)
        expect(doing()).toBe('hammering')
      }
      state = next(state, { cans: progress(1) })
      expect(doing()).toBe('hammering')
    }
    // Ten ticks skipped, with their blows.
    state = next(state, { cans: progress(10) }, 10)
    expect(doing()).toBe('hammering')
    expect(play(tracker, state, {}, HOLD_TICKS + 1).seen.p2.at(-1)).toBe('nothing')
  })

  it('freezes with a paused game, and stops dead at lights out and on a new day', () => {
    const tracker = createWorkTracker()
    const start = game(ASIDE, AT_LID)
    tracker.update(start)
    const { state } = play(tracker, start, { p2: hammering }, 5)
    // Paused: the same state, drawn over and over.
    for (let i = 0; i < 200; i++) {
      expect(tracker.update(state).get('p2')?.doing).toBe('hammering')
    }
    const dark = next(state, { day: { ...state.day, phase: 'lightsOut' } })
    expect(tracker.update(dark).get('p2')).toEqual({
      doing: 'nothing',
      stationId: null,
      canId: null,
    })
    const tomorrow = next(dark, { day: { ...state.day, number: state.day.number + 1 } })
    expect(tracker.update(tomorrow).get('p2')?.doing).toBe('nothing')
  })
})

describe('pouring and taking an order', () => {
  const mixer = {
    stationId: 'mixer-1',
    slot: 0,
    canId: 'can-1',
    pouring: 'blue',
    flow: { ingredient: 'blue', level: 500 },
  } as const

  it('is pouring while paint runs, at that mixer', () => {
    const tracker = createWorkTracker()
    const state = game({ ...ASIDE, mixerLock: { ...mixer } }, ASIDE, [])
    expect(tracker.update(state).get('p1')).toEqual({
      doing: 'pouring',
      stationId: 'mixer-1',
      canId: 'can-1',
    })
    const players = moved(state, 'p1', { mixerLock: { ...mixer, pouring: null, flow: null } })
    expect(tracker.update(next(state, { players })).get('p1')?.doing).toBe('nothing')
    // A pour left waiting by lights out.
    const day = { ...state.day, phase: 'lightsOut' as const }
    expect(tracker.update(next(state, { day })).get('p1')?.doing).toBe('nothing')
  })

  it('is taking an order at the register until it is revealed, or the player walks off', () => {
    const tracker = createWorkTracker()
    const start = game(ASIDE, ASIDE, [])
    const register = start.layout.stations.find((s) => s.type === 'register')
    if (!register) throw new Error('no register')
    const spot = interactionPoint(register, null)
    const customer = {
      id: 'customer-1',
      phase: 'ordering',
      ordering: { playerId: 'p2', doneTick: 999 },
    } as GameState['customers'][number]
    const state = { ...start, customers: [customer], players: moved(start, 'p2', spot) }
    const works = tracker.update(state)
    expect(works.get('p2')).toEqual({
      doing: 'takingOrder',
      stationId: register.id,
      canId: null,
    })
    expect(works.get('p1')?.doing).toBe('nothing')
    const walking = next(state, { players: moved(state, 'p2', { moving: true }) })
    expect(tracker.update(walking).get('p2')?.doing).toBe('nothing')
    const gone = next(walking, { players: moved(state, 'p2', ASIDE) })
    expect(tracker.update(gone).get('p2')?.doing).toBe('nothing')
    expect(tracker.update(next(gone, { customers: [] })).get('p2')?.doing).toBe('nothing')
  })
})

describe('online, where a guest draws itself now and the rest a little ago', () => {
  interface Screen {
    name: string
    tracker: WorkTracker
    side: 'host' | 'guest'
    /** Each change of who does what, as "p1/p2". */
    changes: string[]
  }
  const screen = (name: string, side: Screen['side']): Screen => ({
    name,
    tracker: createWorkTracker(),
    side,
    changes: [],
  })

  /** Follows what both screens draw (and any added to `screens` later). */
  async function watched(start: GameState, latencyMs: number, jitterMs = 0) {
    const pair = await netGamePair({ initialState: start, conditions: { latencyMs, jitterMs } })
    const screens = [screen('host', 'host'), screen('guest', 'guest')]
    const look = ({ side, tracker, changes }: Screen) => {
      const { current, hostState } = pair[side].getFrame()
      const works = tracker.update(current, hostState)
      const now = `${works.get('p1')?.doing}/${works.get('p2')?.doing}`
      if (changes.at(-1) !== now) changes.push(now)
      return works
    }
    const run = (ms: number) => pair.run(ms, 5, () => screens.forEach(look))
    // (The guest has no game to draw before its first snapshot, and takes a while to settle.)
    await pair.run(1000 + latencyMs * 3)
    await run(200)
    const keys = { p1: pair.hostKeys, p2: pair.guestKeys }
    return { pair, screens, look, run, keys }
  }
  const links = [
    [20, 0],
    [60, 30],
    [100, 0],
    [150, 0],
    [150, 40],
    [200, 0],
  ] as const
  const both = ['p1', 'p2'] as const
  const NOBODY = 'nothing/nothing'
  const at = (id: PlayerId, mine: typeof AT_LID, theirs: typeof AT_LID) =>
    id === 'p1' ? game(mine, theirs) : game(theirs, mine)
  const shown = (id: PlayerId) => (id === 'p1' ? 'hammering/nothing' : 'nothing/hammering')

  describe.each(links)('%i ms away, with %i ms jitter', (latencyMs, jitterMs) => {
    it.each(both)('%s walks off, and an idle partner never takes the hammer up', async (id) => {
      const { pair, screens, look, run, keys } = await watched(
        at(id, AT_LID, NEAR_LID),
        latencyMs,
        jitterMs
      )
      keys[id].holdInteract(true)
      await run(TICK_MS * 25)
      const mine = screens[id === 'p1' ? 0 : 1]
      expect(mine.changes).toEqual([NOBODY, shown(id)])
      keys[id].holdInteract(false)
      keys[id].walk(0, 1)
      // On their own screen, the very first frame that has them walking.
      const self = () => pair[mine.side].getFrame().current.players.find((p) => p.id === id)
      let frames = 0
      while (!self()?.moving && frames++ < 100) await pair.run(1, 1)
      expect(self()?.moving).toBe(true)
      expect(look(mine).get(id)?.doing).toBe('nothing')
      // Stopping again close by doesn't take it back up either, out of reach.
      await run(TICK_MS * 8)
      keys[id].walk(0, 0)
      await run(TICK_MS * 30)
      const { players } = pair.host.state
      expect(players.find((p) => p.id === id)?.y).toBeGreaterThan(AT_LID.y + 1000)
      for (const { changes } of screens) expect(changes).toEqual([NOBODY, shown(id), NOBODY])
    })

    it.each(both)('%s hammers, and a partner stops nearer a moment later', async (id) => {
      const walker = id === 'p1' ? 'p2' : 'p1'
      for (const before of [2, 3, 4]) {
        const { pair, screens, run, keys } = await watched(
          at(id, NEAR_LID, { x: 5500, y: 4400 }),
          latencyMs
        )
        // The host has the walker in reach 7 ticks after they set off, and the first blow `before`
        // ticks earlier; what the guest presses gets there later.
        const guestWalks = walker === 'p2'
        const start = (7 - before) * TICK_MS + (guestWalks ? latencyMs : -latencyMs)
        const walkAt = Math.max(0, -start)
        const hammerAt = Math.max(0, start)
        const events = [
          { ms: walkAt, go: () => keys[walker].walk(0, -1) },
          { ms: hammerAt, go: () => keys[id].holdInteract(true) },
          { ms: walkAt + 10 * TICK_MS, go: () => keys[walker].walk(0, 0) },
        ].sort((a, b) => a.ms - b.ms)
        let now = 0
        for (const { ms, go } of events) {
          await run(ms - now)
          now = ms
          go()
        }
        await run(TICK_MS * 14 + latencyMs)
        expect(pair.host.state.players.find((p) => p.id === walker)?.y).toBeLessThan(2700)
        for (const { changes } of screens) expect(changes).toEqual([NOBODY, shown(id)])
      }
    })
  })

  it.each(both)(
    'a screen that comes back partway is right again by the next lid (%s hammers)',
    async (id) => {
      // They bring the can, with an idle partner nearer: only who saw that knows.
      const start = at(id, NEAR_LID, AT_LID)
      const held = { ...lidded({ state: 'mixing' }), location: { kind: 'player', playerId: id } }
      const { pair, screens, run, keys } = await watched({ ...start, cans: [held as Can] }, 60)
      keys[id].press('interact')
      keys[id].holdInteract(true)
      await run(TICK_MS * 12)
      const late = [screen('host, late', 'host'), screen('guest, late', 'guest')]
      screens.push(...late)
      await run(TICK_MS * 6)
      for (const { changes } of screens.slice(0, 2)) expect(changes).toEqual([NOBODY, shown(id)])
      // Those who saw it begin stay right to the end, and nobody's mistake outlives the lid.
      await run(TICK_MS * 50)
      expect(pair.host.state.cans[0].state).toBe('sealed')
      for (const { changes } of screens.slice(0, 2)) {
        expect(changes).toEqual([NOBODY, shown(id), NOBODY])
      }
      for (const { changes } of screens) expect(changes.at(-1)).toBe(NOBODY)
    }
  )

  it('a screen that comes back while one player is in reach is right at the next blow', async () => {
    const { screens, run, keys } = await watched(at('p2', AT_LID, ASIDE), 150, 40)
    keys.p2.holdInteract(true)
    await run(TICK_MS * 15)
    screens.push(screen('host, late', 'host'), screen('guest, late', 'guest'))
    await run(TICK_MS * 10)
    for (const { changes } of screens) expect(changes).toEqual([NOBODY, shown('p2')])
  })
})
