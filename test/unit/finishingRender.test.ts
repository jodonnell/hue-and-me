import {
  HAMMER_BLOW_SECONDS,
  hammerBlowTicks,
  createProgressSmoother,
  hammerBlows,
  lidGauges,
  shakerGauges,
} from '../../src/render/machineIcons'
import { selectPlayerHud } from '../../src/session'
import {
  CONFIG,
  baseShakeTicks,
  finishedCanContents,
  mixedBaseContents,
  shakerRunTicks,
  hammerTicks,
  shakeTicks,
  type Can,
  type CanContents,
  type GameState,
} from '../../src/sim'
import { hudPrompt, promptText } from '../../src/ui/prompts'
import { DEFAULT_KEY_BINDINGS } from '../../src/session'
import { openGame } from './simHelpers'

/** The HUD prompt as a list (empty with nothing to do). */
const allPrompts = (...args: Parameters<typeof hudPrompt>) => [hudPrompt(...args)].filter(Boolean)

const HAMMER = hammerTicks(CONFIG)
const SHAKE = shakeTicks(CONFIG)

function can(location: Can['location'], extra: Partial<CanContents>): Can {
  return {
    id: 'can-1',
    ...finishedCanContents('WHT-01', 'matte'),
    state: 'mixing',
    hammerTicks: 0,
    shakeTicks: 0,
    location,
    assignment: null,
    ...extra,
  }
}

function withCans(cans: Can[], p1 = { x: 11500, y: 4500 }): GameState {
  const game = openGame(1)
  return {
    ...game,
    players: game.players.map((p) => (p.id === 'p1' ? { ...p, ...p1 } : p)),
    cans,
  }
}

const LID_SLOT = { kind: 'slot', stationId: 'lid-station-1', slot: 0 } as const
const SHAKER_SLOT = { kind: 'slot', stationId: 'shaker-1', slot: 0 } as const

describe('lid and shaker gauges', () => {
  it('show a bar for a loose or part-hammered lid only', () => {
    expect(lidGauges(withCans([can(LID_SLOT, {})]))).toEqual([])
    expect(lidGauges(withCans([can(LID_SLOT, { state: 'looseLid' })]))).toEqual([
      { stationId: 'lid-station-1', slot: 0, canId: 'can-1', auto: false, ticks: 0, total: HAMMER },
    ])
    expect(lidGauges(withCans([can(LID_SLOT, { state: 'hammering', hammerTicks: 12 })]))).toEqual([
      {
        stationId: 'lid-station-1',
        slot: 0,
        canId: 'can-1',
        auto: false,
        ticks: 12,
        total: HAMMER,
      },
    ])
    const sealed = can(LID_SLOT, { state: 'sealed', hammerTicks: HAMMER })
    expect(lidGauges(withCans([sealed]))).toEqual([])
  })

  it('count a blow every few ticks of hammering', () => {
    const per = hammerBlowTicks()
    expect(per).toBe(HAMMER_BLOW_SECONDS * CONFIG.tickRate)
    expect(hammerBlows(0)).toBe(0)
    expect(hammerBlows(per - 1)).toBe(0)
    expect(hammerBlows(per)).toBe(1)
    expect(hammerBlows(HAMMER)).toBe(HAMMER / per)
    // At another tick rate a blow still takes the same time.
    const fast = { ...CONFIG, tickRate: 60 }
    expect(hammerBlowTicks(fast)).toBe(HAMMER_BLOW_SECONDS * 60)
    expect(hammerBlows(hammerBlowTicks(fast), fast)).toBe(1)
  })

  it('show a clock while shaking and done once shaken', () => {
    const running = can(SHAKER_SLOT, { state: 'shaking', hammerTicks: HAMMER, shakeTicks: 100 })
    expect(shakerGauges(withCans([running]))).toEqual([
      {
        stationId: 'shaker-1',
        slot: 0,
        canId: 'can-1',
        ticks: 100,
        total: SHAKE,
        done: false,
        paused: false,
        run: 'paint',
      },
    ])
    const done = { ...running, shakeTicks: SHAKE }
    expect(shakerGauges(withCans([done]))[0].done).toBe(true)
    expect(shakerGauges(withCans([]))).toEqual([])
    // Outside working hours an unfinished shake is held: the clock shows it paused.
    const closed = (state: GameState): GameState => ({
      ...state,
      day: { ...state.day, phase: 'lightsOut', ticksLeft: 10 },
    })
    expect(shakerGauges(closed(withCans([running])))[0]).toMatchObject({ paused: true })
    expect(shakerGauges(closed(withCans([done])))[0]).toMatchObject({ done: true, paused: false })
  })
})

describe('the shaker’s two runs (8.3)', () => {
  const BASE_SHAKE = baseShakeTicks(CONFIG)
  const base = (extra: Partial<CanContents>) =>
    can(SHAKER_SLOT, { ...mixedBaseContents('matte'), state: 'baseShaking', ...extra })

  it('show a clock for a base’s short mix too, apart from the paint’s full shake', () => {
    expect(BASE_SHAKE).toBeLessThan(SHAKE)
    expect(shakerGauges(withCans([base({ shakeTicks: 30 })]))).toEqual([
      {
        stationId: 'shaker-1',
        slot: 0,
        canId: 'can-1',
        ticks: 30,
        total: BASE_SHAKE,
        done: false,
        paused: false,
        run: 'base',
      },
    ])
    expect(shakerGauges(withCans([base({ shakeTicks: BASE_SHAKE })]))[0]).toMatchObject({
      run: 'base',
      done: true,
      ticks: BASE_SHAKE,
    })
    // A mixed base out of the shaker's run (taken out, or not in yet) has no clock.
    expect(shakerGauges(withCans([base({ state: 'baseMixed' })]))).toEqual([])
  })

  it('count a faster shaker’s own time for the base run, as the sim shakes it', () => {
    const state = withCans([base({ shakeTicks: 60 })])
    const express: GameState = {
      ...state,
      layout: {
        ...state.layout,
        stations: state.layout.stations.map((s) =>
          s.id === 'shaker-1' ? { ...s, machine: 'expressShaker' as const } : s
        ),
      },
    }
    const shaker = express.layout.stations.find((s) => s.id === 'shaker-1')!
    // 6 s at the standard 15 s is 4 s at the express shaker's 10 s.
    const total = shakerRunTicks(express.cans[0], shaker)
    expect(total).toBe(Math.round((BASE_SHAKE * 10) / 15))
    expect(shakerGauges(express)[0]).toMatchObject({ run: 'base', total, ticks: 40 })
    // The paint's full run in the same machine: 10 s.
    const paint = { ...express, cans: [can(SHAKER_SLOT, { state: 'shaking' })] }
    expect(shakerGauges(paint)[0]).toMatchObject({ run: 'paint', total: 10 * CONFIG.tickRate })
  })
})

describe('createProgressSmoother', () => {
  it('moves a running machine on smoothly between ticks, at most one tick ahead', () => {
    const smoother = createProgressSmoother(50)
    expect(smoother.sample('s', 'can-1', 10, 300, 0, true)).toBe(10)
    expect(smoother.sample('s', 'can-1', 10, 300, 25, true)).toBeCloseTo(10.5)
    // A late tick: it waits one tick ahead rather than running away.
    expect(smoother.sample('s', 'can-1', 10, 300, 200, true)).toBe(11)
    expect(smoother.sample('s', 'can-1', 11, 300, 210, true)).toBe(11)
    expect(smoother.sample('s', 'can-1', 11, 300, 220, true)).toBeCloseTo(11.2)
  })

  it('never goes backwards for the same can, and starts over for a new one', () => {
    const smoother = createProgressSmoother(50)
    smoother.sample('s', 'can-1', 10, 300, 0, true)
    expect(smoother.sample('s', 'can-1', 10, 300, 50, true)).toBe(11)
    smoother.sample('s', 'can-1', 10, 300, 60, true)
    // 11 arrives while 11 is already drawn: no step back, and it moves on from there.
    expect(smoother.sample('s', 'can-1', 11, 300, 70, true)).toBe(11)
    expect(smoother.sample('s', 'can-1', 11, 300, 95, true)).toBeCloseTo(11.5)
    expect(smoother.sample('s', 'can-2', 0, 300, 60, true)).toBe(0)
  })

  it('stops at the total, and draws a paused machine as it is', () => {
    const smoother = createProgressSmoother(50)
    expect(smoother.sample('s', 'can-1', 300, 300, 0, true)).toBe(300)
    expect(smoother.sample('s', 'can-1', 300, 300, 40, true)).toBe(300)
    expect(smoother.sample('l', 'can-1', 20, 50, 0, false)).toBe(20)
    expect(smoother.sample('l', 'can-1', 20, 50, 500, false)).toBe(20)
  })
})

describe('lid and shaker prompts', () => {
  it('describe putting the lid on and hammering', () => {
    expect(promptText('putLid', 'lidStation')).toBe('Put the lid on (hold to hammer it shut)')
    expect(promptText('hammer', 'lidStation')).toBe('Hold to hammer the lid shut')
    const hud = selectPlayerHud(
      withCans([can(LID_SLOT, { state: 'looseLid' })], { x: 5500, y: 2400 }),
      'p1'
    )
    expect(allPrompts(hud, DEFAULT_KEY_BINDINGS)).toEqual([
      { key: 'E', text: 'Hold to hammer the lid shut' },
    ])
  })

  it('say why the shaker is busy or still shaking', () => {
    const running = can(SHAKER_SLOT, { state: 'shaking', hammerTicks: HAMMER, shakeTicks: 5 })
    const at = { x: 7500, y: 2400 }
    expect(
      allPrompts(selectPlayerHud(withCans([running], at), 'p1'), DEFAULT_KEY_BINDINGS)
    ).toEqual([{ key: null, text: 'Still shaking.' }])
    const carried = { ...can({ kind: 'player', playerId: 'p1' }, {}), id: 'can-2' }
    expect(
      allPrompts(selectPlayerHud(withCans([running, carried], at), 'p1'), DEFAULT_KEY_BINDINGS)
    ).toEqual([{ key: null, text: 'Shaker is busy.' }])
  })
})
