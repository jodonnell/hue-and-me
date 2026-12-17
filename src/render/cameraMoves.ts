import { secondsToTicks, type Config, type DayState } from '@/src/sim'
import type { Camera, Rect } from './camera'
import type { ScreenPoint } from './iso'

/*
 * The camera's two moments in the day (characters 8.1 and 8.2), worked out without PixiJS or WebGL
 * so they can be tested. At lights out the camera slowly pulls back from the store as the lamps go
 * out, and stays back through the results and the next morning; during the countdown before the
 * doors open it slowly pushes in again, settling on the play view before they open. Both go by the
 * game's time and the shared day, so both screens, and a screen that joins part way, show the same
 * point in them. Never while the store is open, and never with reduced motion or in high contrast.
 *
 * A move only zooms the camera the game would have anyway (fitting the store, or following the
 * player, as the zoom key has it), so the labels drawn through it stay on the store throughout.
 */

export const CAMERA_MOVES = {
  /** How much smaller the store is drawn when the camera is furthest back (a tenth). */
  back: 0.1,
  /** The push in is over this far into the countdown, so it has settled as the doors open. */
  pushEnds: 0.8,
  /** The pull back takes at least this long (ms), however few lamps there are to go out. */
  leastPullMs: 2400,
} as const

/** How the camera's move is timed, for the day as drawn (see `cameraPull`). */
export interface PullTimes {
  /** The game's time drawn, in ms (`tick * 1000 / tickRate`, fractional between ticks). */
  gameMs: number
  /**
   * When the lights last went out, in the same ms: today's, or the day before's through the next
   * morning (`createLightsOutMemory`); `null` if not known.
   */
  lightsOutMs: number | null
  /** How long the pull back takes (`pullBackMs`). */
  pullMs: number
  /** No moves at all: reduced motion, high contrast, or the tutorial. */
  off: boolean
}

/** Slow at both ends: 0 to 1 as `t` goes 0 to 1. */
function easeInOut(t: number): number {
  const k = Math.min(1, Math.max(0, t))
  return (1 - Math.cos(Math.PI * k)) / 2
}

/**
 * How long the pull back takes at lights out (ms), from when the last lamp is out (`lampsEndMs`, as
 * `lampsOutEnd`) and how long the store stays dark after it (`darkMs`): it ends as the results' light
 * comes up, so the camera moves while the lamps go out one by one, and at least
 * `CAMERA_MOVES.leastPullMs`.
 */
export function pullBackMs(lampsEndMs: number, darkMs: number): number {
  return Math.max(CAMERA_MOVES.leastPullMs, lampsEndMs + darkMs)
}

/**
 * How far back the camera is (0 the play view, 1 furthest back) for the day drawn, `day` being the
 * state at `tick`:
 * - open and after hours: 0, so the camera never moves while the doors are open or work goes on;
 * - lights out, the results and the next morning: easing back from lights out over `pullMs` (as the
 *   lamps go out), and held there; already back if when the lights went out isn't known (a screen
 *   that joined at the results or in the morning). The pull goes on into the morning, so going on
 *   from the results before it's over doesn't cut it short;
 * - the countdown: easing in to 0 by `CAMERA_MOVES.pushEnds` of it, timed from the countdown's own
 *   timer, so a screen that joins part way sees that point; never further back than the pull has
 *   got, so a countdown that starts before the pull is over goes on from where it is.
 * Always 0 with `off`.
 */
export function cameraPull(
  day: Pick<DayState, 'phase' | 'ticksLeft'>,
  tick: number,
  { gameMs, lightsOutMs, pullMs, off }: Readonly<PullTimes>,
  config: Config
): number {
  if (off) return 0
  switch (day.phase) {
    case 'open':
    case 'afterHours':
      return 0
    case 'lightsOut':
    case 'results':
      return pulledBack(gameMs, lightsOutMs, pullMs)
    case 'beforeOpening': {
      const back = pulledBack(gameMs, lightsOutMs, pullMs)
      if (day.ticksLeft === null) return back
      const ticks = secondsToTicks(config.days.countdownSeconds, config)
      const startMs = ((tick - (ticks - day.ticksLeft)) * 1000) / config.tickRate
      const pushMs = config.days.countdownSeconds * 1000 * CAMERA_MOVES.pushEnds
      return Math.min(back, 1 - easeInOut((gameMs - startMs) / pushMs))
    }
  }
}

/** How far the pull back from lights out (at `lightsOutMs`, or long ago if `null`) has got. */
function pulledBack(gameMs: number, lightsOutMs: number | null, pullMs: number): number {
  if (lightsOutMs === null || pullMs <= 0) return 1
  return easeInOut((gameMs - lightsOutMs) / pullMs)
}

/** Keeps when the lights last went out through the next morning (see `createLightsOutMemory`). */
export interface LightsOutMemory {
  update(
    state: { day: Pick<DayState, 'number' | 'phase'> },
    lightsOutMs: number | null,
    gameMs: number
  ): number | null
}

/**
 * When the lights last went out, for `cameraPull`: the closing clock's (`createClosingClock`), which
 * only knows it at lights out and the results, kept on through that day's results and the next
 * morning, so a pull back that's cut short there (the results going on at once, an early start)
 * carries on where it was. Forgotten once the store opens, at another day, or if the game's time goes
 * back (a new game).
 */
export function createLightsOutMemory(): LightsOutMemory {
  let kept: { ms: number; day: number } | null = null
  return {
    update({ day }, lightsOutMs, gameMs) {
      if (lightsOutMs !== null) {
        kept = { ms: lightsOutMs, day: day.number }
        return lightsOutMs
      }
      const sameDay =
        kept !== null &&
        kept.day === day.number &&
        (day.phase === 'lightsOut' || day.phase === 'results')
      const nextMorning =
        kept !== null && kept.day + 1 === day.number && day.phase === 'beforeOpening'
      // (A little before is fine: a guest draws a moment older than the state that said it.)
      if (!kept || !(sameDay || nextMorning) || gameMs < kept.ms - LEEWAY_MS) kept = null
      return kept?.ms ?? null
    },
  }
}

/** How far the game's time may be behind the lights going out before it's taken as a new game. */
const LEEWAY_MS = 5000

/**
 * Where the camera pulls back towards, on the canvas: the middle of the store's play area (`play`,
 * world pixels) as `fitted` shows it while the whole store shows, so it stays centred; while the
 * camera follows the player, the player (`focus`, world pixels), who stays where they are on screen.
 */
export function pullCentre(
  fitted: Camera,
  play: Rect,
  focus: ScreenPoint | null,
  following: boolean,
  out: ScreenPoint = { x: 0, y: 0 }
): ScreenPoint {
  const x = following && focus ? focus.x : play.x + play.width / 2
  const y = following && focus ? focus.y : play.y + play.height / 2
  out.x = x * fitted.scale + fitted.offsetX
  out.y = y * fitted.scale + fitted.offsetY
  return out
}

/**
 * `camera` pulled back by `pull` (0 to 1, `cameraPull`): drawn `CAMERA_MOVES.back * pull` smaller
 * about `centre` (canvas pixels), which stays put on screen. Into `out`, so nothing is made each
 * frame. Every point it shows moves straight towards `centre`, so the labels, drawn through the same
 * camera, keep to the store.
 */
export function pullCamera(
  camera: Camera,
  pull: number,
  centre: ScreenPoint,
  out: Camera = { scale: 1, offsetX: 0, offsetY: 0 }
): Camera {
  const k = 1 - CAMERA_MOVES.back * Math.min(1, Math.max(0, pull))
  out.scale = camera.scale * k
  out.offsetX = centre.x - (centre.x - camera.offsetX) * k
  out.offsetY = centre.y - (centre.y - camera.offsetY) * k
  return out
}
