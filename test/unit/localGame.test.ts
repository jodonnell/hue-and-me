import { createLocalGame, type FrameScheduler } from '@/src/session/localGame'
import { CONFIG, createGame, tick, tickDurationMs } from '@/src/sim'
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
    expect(frame.current).toEqual(createGame(1))
    expect(frame.previous).toBe(frame.current)
    expect(h.game.running).toBe(false)
    expect(h.hasPendingFrame()).toBe(false)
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
    const expected = tick(tick(createGame(1), { p1: { moveX: 0, moveY: 1 } }), {
      p1: { moveX: 0, moveY: 1 },
    })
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
