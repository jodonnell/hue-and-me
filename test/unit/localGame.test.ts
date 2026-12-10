// @vitest-environment node
import { createLocalGame, type FrameScheduler } from '@/src/session/localGame'
import { CONFIG, createGame, setDayReady, tick, tickDurationMs } from '@/src/sim'
import { openGame } from './simHelpers'
import type { PlayerInput } from '@/src/sim/types'

/** A manual clock and frame scheduler. */
function harness(input: PlayerInput = { moveX: 1, moveY: 0 }) {
  let time = 0
  let pending: (() => void) | null = null
  const scheduleFrame: FrameScheduler = (callback) => {
    pending = callback
    return () => {
      if (pending === callback) pending = null
    }
  }
  let reads = 0
  const game = createLocalGame({
    readInput: () => {
      reads++
      return input
    },
    now: () => time,
    scheduleFrame,
  })
  return {
    game,
    reads: () => reads,
    /** Moves time on and runs the pending animation frame. */
    frame(ms: number) {
      time += ms
      const run = pending
      pending = null
      run?.()
    },
    setTime(ms: number) {
      time = ms
    },
    hasPendingFrame: () => pending !== null,
  }
}

const step = tickDurationMs(CONFIG)

describe('local game', () => {
  it('starts from a fresh game and does nothing until started', () => {
    const h = harness()
    const frame = h.game.getFrame()
    // Before opening, with the idle partner already ready.
    expect(frame.current).toEqual(setDayReady(createGame(1), 'p2', true))
    expect(frame.previous).toBe(frame.current)
    expect(h.game.running).toBe(false)
    expect(h.hasPendingFrame()).toBe(false)
  })

  it('stops ticking while paused (the game menu) and carries on from the present', () => {
    const h = harness()
    h.game.start()
    h.frame(step * 3)
    const at = h.game.getFrame().current.tick
    h.game.setPaused(true)
    expect(h.game.paused).toBe(true)
    for (let i = 0; i < 10; i++) h.frame(step)
    expect(h.game.getFrame().current.tick).toBe(at)
    h.game.setPaused(false)
    // No catching up on the time spent paused.
    h.frame(step)
    expect(h.game.getFrame().current.tick).toBe(at + 1)
  })

  it('freezes the picture where it was when paused, and carries on from there', () => {
    const h = harness()
    h.game.start()
    h.frame(step * 2 + step / 4)
    expect(h.game.getFrame().alpha).toBeCloseTo(0.25)
    h.game.setPaused(true)
    h.frame(step * 7 + step / 2)
    // No snap to the newest state while paused.
    expect(h.game.getFrame().alpha).toBeCloseTo(0.25)
    h.game.setPaused(false)
    expect(h.game.getFrame().alpha).toBeCloseTo(0.25)
    const at = h.game.getFrame().current.tick
    h.frame(step / 2)
    expect(h.game.getFrame().alpha).toBeCloseTo(0.75)
    h.frame(step / 2)
    expect(h.game.getFrame().current.tick).toBe(at + 1)
  })

  it('ticks at the configured rate, reading input once per tick', () => {
    const h = harness()
    h.game.start()
    for (let i = 0; i < 10; i++) h.frame(step / 2)
    expect(h.game.getFrame().current.tick).toBe(5)
    expect(h.reads()).toBe(5)
  })

  it('applies the input to the controlled player only, like the sim would', () => {
    const h = harness({ moveX: 0, moveY: 1 })
    h.game.start()
    h.frame(step)
    h.frame(step)
    const expected = tick(
      tick(setDayReady(createGame(1), 'p2', true), { p1: { moveX: 0, moveY: 1 } }),
      {
        p1: { moveX: 0, moveY: 1 },
      }
    )
    const frame = h.game.getFrame()
    expect(frame.current).toEqual(expected)
    expect(frame.previous.tick).toBe(1)
  })

  it('reports interpolation progress between ticks', () => {
    const h = harness()
    h.game.start()
    h.frame(step)
    h.setTime(step * 1.25)
    const frame = h.game.getFrame()
    expect(frame.current.tick).toBe(1)
    expect(frame.alpha).toBeCloseTo(0.25)
  })

  it('catches up when read before its own frame callback runs', () => {
    const h = harness()
    h.game.start()
    h.setTime(step * 2.5)
    const frame = h.game.getFrame()
    expect(frame.current.tick).toBe(2)
    expect(frame.alpha).toBeCloseTo(0.5)
  })

  it('stops ticking when stopped, and resumes without a jump', () => {
    const h = harness()
    h.game.start()
    h.frame(step)
    h.game.stop()
    expect(h.game.running).toBe(false)
    expect(h.hasPendingFrame()).toBe(false)
    h.setTime(step * 100)
    expect(h.game.getFrame().current.tick).toBe(1)
    expect(h.game.getFrame().alpha).toBe(1)
    h.game.start()
    h.frame(step)
    expect(h.game.getFrame().current.tick).toBe(2)
  })

  it('ignores a second start', () => {
    const h = harness()
    h.game.start()
    h.game.start()
    h.frame(step)
    expect(h.game.getFrame().current.tick).toBe(1)
  })
})

describe('local game commands and HUD', () => {
  // p1 spawns right in front of the can supply.
  const config = {
    ...CONFIG,
    store: {
      ...CONFIG.store,
      spawns: [
        { x: 1, y: 2 },
        { x: 7, y: 5 },
      ],
    },
  }

  function commandHarness(actions: PlayerInput['action'][]) {
    let time = 0
    let pending: (() => void) | null = null
    const game = createLocalGame({
      readInput: () => ({ moveX: 0, moveY: 0, action: actions.shift() ?? 'none' }),
      config,
      initialState: openGame(1, config),
      now: () => time,
      scheduleFrame: (callback) => {
        pending = callback
        return () => {}
      },
    })
    return {
      game,
      frame() {
        time += step
        const run = pending
        pending = null
        run?.()
      },
    }
  }

  it('passes each command to the sim once and updates the HUD', () => {
    const h = commandHarness(['interact'])
    expect(h.game.getHud().focus).toMatchObject({ action: 'takeCan' })
    expect(h.game.getHud().carrying).toBeNull()
    const listener = vi.fn()
    h.game.subscribe(listener)
    h.game.start()
    h.frame()
    expect(h.game.getFrame().current.cans).toHaveLength(1)
    expect(h.game.getHud().carrying).toEqual({
      id: 'can-1',
      sheen: null,
      ounces: { white: 0, yellow: 0, blue: 0, red: 0, black: 0 },
      water: 0,
      resin: 0,
      state: 'empty',
      count: 1,
      orderNumber: null,
    })
    expect(h.game.getHud().focus).toBeNull()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('keeps the same HUD object, without notifying, while nothing on it changes', () => {
    const h = commandHarness([])
    const listener = vi.fn()
    const unsubscribe = h.game.subscribe(listener)
    const before = h.game.getHud()
    h.game.start()
    for (let i = 0; i < 5; i++) h.frame()
    expect(h.game.getHud()).toBe(before)
    expect(listener).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('stops notifying after unsubscribing', () => {
    const h = commandHarness(['interact'])
    const listener = vi.fn()
    h.game.subscribe(listener)()
    h.game.start()
    h.frame()
    expect(listener).not.toHaveBeenCalled()
  })
})
