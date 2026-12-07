import {
  CONFIG,
  createGame,
  tick,
  tickDurationMs,
  type Config,
  type GameState,
  type PlayerId,
  type PlayerInput,
} from '@/src/sim'
import { createFixedStepClock } from './fixedStep'

/*
 * Local test play: runs the simulation in this browser, with no networking, for one
 * keyboard-controlled player (the other player stands still). The sim ticks at the configured
 * fixed rate; the renderer reads `getFrame()` every animation frame and draws between the last
 * two states.
 */

/**
 * The two latest states and how far (0..1) the present lies between them.
 *
 * Must stay structurally identical to `RenderFrame` in `src/render/interpolate.ts`: session may
 * not import render, so the UI hands a `LocalGame` to the renderer as its `FrameSource` by shape.
 * `test/unit/frameTypes.test.ts` fails the type check if the two drift apart.
 */
export interface LocalGameFrame {
  previous: GameState
  current: GameState
  alpha: number
}

/** Schedules a callback for the next animation frame; returns a function that cancels it. */
export type FrameScheduler = (callback: () => void) => () => void

export interface LocalGameOptions {
  /** Read once per tick: the controlled player's movement. */
  readInput: () => PlayerInput
  /** Which player the keyboard drives. Default `p1`. */
  playerId?: PlayerId
  seed?: number
  config?: Config
  /** Clock in milliseconds. Default `performance.now`. */
  now?: () => number
  /** Default `requestAnimationFrame`. */
  scheduleFrame?: FrameScheduler
}

export interface LocalGame {
  getFrame(): LocalGameFrame
  /** Starts (or resumes) ticking. */
  start(): void
  /** Pauses ticking; the frame stays readable. Call before throwing the game away. */
  stop(): void
  readonly running: boolean
}

const animationFrame: FrameScheduler = (callback) => {
  const id = requestAnimationFrame(callback)
  return () => cancelAnimationFrame(id)
}

export function createLocalGame({
  readInput,
  playerId = 'p1',
  seed = 1,
  config = CONFIG,
  now = () => performance.now(),
  scheduleFrame = animationFrame,
}: LocalGameOptions): LocalGame {
  let current = createGame(seed, config)
  let previous = current
  let cancelFrame: (() => void) | null = null

  const clock = createFixedStepClock({
    stepMs: tickDurationMs(config),
    step: () => {
      previous = current
      current = tick(current, { [playerId]: readInput() }, config)
    },
  })

  const loop = () => {
    clock.advance(now())
    cancelFrame = scheduleFrame(loop)
  }

  return {
    getFrame() {
      // Catch up first, so a renderer frame never lands past the latest tick.
      if (cancelFrame) clock.advance(now())
      return { previous, current, alpha: cancelFrame ? clock.alpha(now()) : 1 }
    },
    start() {
      if (cancelFrame) return
      clock.reset(now())
      cancelFrame = scheduleFrame(loop)
    },
    stop() {
      cancelFrame?.()
      cancelFrame = null
    },
    get running() {
      return cancelFrame !== null
    },
  }
}
