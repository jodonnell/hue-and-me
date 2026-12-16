/*
 * Keeps the 3D store smooth on slow graphics cards: watches how long frames take, and draws fewer
 * pixels and then fewer effects while they stay slow. Pure, so it can be tested.
 *
 * Frames also come late because the computer is busy with something else, which passes. So only
 * slowness that lasts counts, and a change for the better waits until the players are between days:
 * effects that come and go in the middle of play are worse than a few late frames.
 */

export interface Quality {
  /** Most device pixels drawn per CSS pixel. */
  ratio: number
  shade: boolean
  reflections: boolean
  glow: boolean
}

/** From everything to the plain store: sharpness goes first, since it's missed least. */
export const QUALITY_STEPS: readonly Quality[] = [
  { ratio: 1.5, shade: true, reflections: true, glow: true },
  { ratio: 1.25, shade: true, reflections: true, glow: true },
  { ratio: 1, shade: true, reflections: true, glow: true },
  { ratio: 1, shade: false, reflections: true, glow: true },
  { ratio: 1, shade: false, reflections: false, glow: false },
]
const PLAINEST = QUALITY_STEPS.length - 1

/** Frames are judged a second at a time (ms), and at least this many of them. */
const WINDOW_MS = 1000
const FEWEST_FRAMES = 10
/** The first windows aren't judged: the store is still loading and its shaders compiling. */
const SETTLING = 2
/** A window whose middle frame took longer than this (ms, about 42 fps) is slow... */
const SLOW_MS = 24
/** ...and one slower than this (about 21 fps) counts twice. */
const VERY_SLOW_MS = 48
/**
 * Slow windows, less the good ones among them, before a step down: in play, where a busy spell
 * should pass unnoticed, and between days, when a change hardly shows.
 */
const PATIENCE = { playing: 8, resting: 3 } as const
/** Good windows, less the slow ones among them, before everything is worth another try. */
const RECOVERED = 20
/** At the plainest, frames this share of what they were before mean it didn't help. */
const NO_HELP = 0.9

export interface QualityWatch {
  /**
   * Counts a frame at `nowMs`; returns the step of `QUALITY_STEPS` to draw at. `resting` is between
   * days: before opening and at the results.
   */
  frame(nowMs: number, resting: boolean): number
}

export function createQualityWatch(): QualityWatch {
  let step = 0
  let last: number | null = null
  let gaps: number[] = []
  let windowMs = 0
  let windows = 0
  let slow = 0
  let good = 0
  let wasResting = true
  /** The latest windows' middle frames at this step, and their average when it left the first. */
  let recent: number[] = []
  let before = 0
  /** Where it was before everything was tried again, to go straight back to. */
  let fallback: number | null = null
  /** Rests to let pass before the next try, and how many after that one if it fails. */
  let wait = 0
  let nextWait = 1
  /** Fewer effects made no difference: something else holds the frames up. */
  let pointless = false

  const average = () => recent.reduce((sum, middle) => sum + middle, 0) / recent.length

  function goTo(next: number): void {
    step = next
    slow = 0
    good = 0
    recent = []
  }

  function stepDown(): void {
    if (step === 0) before = average()
    if (fallback !== null) {
      goTo(fallback)
      fallback = null
      wait = nextWait
      nextWait *= 2
    } else goTo(step + 1)
  }

  function judge(middle: number, resting: boolean): void {
    if (++windows <= SETTLING) return
    recent.push(middle)
    if (recent.length > PATIENCE.playing) recent.shift()
    if (middle <= SLOW_MS) {
      slow = Math.max(0, slow - 1)
      good++
      return
    }
    slow += middle > VERY_SLOW_MS ? 2 : 1
    good = Math.max(0, good - 1)
    if (pointless || slow < (resting ? PATIENCE.resting : PATIENCE.playing)) return
    if (step < PLAINEST) return stepDown()
    pointless = average() > before * NO_HELP
    if (pointless && resting) goTo(0)
    else slow = 0
  }

  /** The day is over: the time to bring everything back, if it's worth trying. */
  function rest(): void {
    if (step === 0) {
      // A whole day with everything on: it holds.
      fallback = null
      return
    }
    if (wait > 0) wait--
    else if (pointless || good >= RECOVERED) {
      if (!pointless) fallback = step
      goTo(0)
    }
  }

  return {
    frame(nowMs, resting) {
      const gap = last === null ? 0 : nowMs - last
      last = nowMs
      if (resting && !wasResting) rest()
      wasResting = resting
      if (gap <= 0) return step
      gaps.push(gap)
      windowMs += gap
      // The middle frame, so a hitch or a while in a hidden tab doesn't count.
      if (windowMs >= WINDOW_MS && gaps.length >= FEWEST_FRAMES) {
        const middle = gaps.sort((a, b) => a - b)[gaps.length >> 1]
        gaps = []
        windowMs = 0
        judge(middle, resting)
      }
      return step
    },
  }
}
