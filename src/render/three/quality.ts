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

/** The steps the graphics setting's choices stay at, whatever the frames do (auto goes by them). */
export const GRAPHICS_STEPS = { auto: null, high: 0, medium: 2, low: PLAINEST } as const

/**
 * Whether a step's picture is stretched with care (`upscale.ts`) on a screen of `screenRatio`. Not at
 * the first step, nor a
 * small stretch: it gains little, and makes thin slanting lines look dotted. Nor at the plainest,
 * where the time it takes (about a fifth more on the graphics card) matters most.
 */
export function stretchesCrisply(step: number, screenRatio: number): boolean {
  return step > 0 && step < PLAINEST && screenRatio / QUALITY_STEPS[step].ratio >= 1.75
}

/** Frames are judged a second at a time (ms), and at least this many of them. */
const WINDOW_MS = 1000
const FEWEST_FRAMES = 10
/** The first windows aren't judged: the store is still loading and its shaders compiling. */
const SETTLING = 2
/**
 * A window whose frames took longer than this on average is slow (ms): just short of a steady 60 fps
 * while all there is to lose is some sharpness, and about 42 fps before effects go.
 */
const SLOW_MS = { sharpness: 19, effects: 24 } as const
/** The share of a window's slowest frames left out of its average: hitches pass. */
const HITCHES = 0.05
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
/**
 * ...but only if it got there within this many windows of leaving the first step: later on, the store
 * may simply be busier than it was.
 */
const COMPARABLE = 48

/** Whether two steps look the same on a screen with `screenRatio` device pixels per CSS pixel. */
function sameOn(screenRatio: number, a: Quality, b: Quality): boolean {
  return (
    Math.min(screenRatio, a.ratio) === Math.min(screenRatio, b.ratio) &&
    a.shade === b.shade &&
    a.reflections === b.reflections &&
    a.glow === b.glow
  )
}

/** Whether the next step down only draws fewer pixels, on a screen with `screenRatio`. */
function givesSharpness(step: number, screenRatio: number): boolean {
  const [now, next] = [QUALITY_STEPS[step], QUALITY_STEPS[step + 1]]
  return next !== undefined && next.ratio < Math.min(now.ratio, screenRatio)
}

export interface QualityWatch {
  /**
   * Counts a frame at `nowMs`; returns the step of `QUALITY_STEPS` to draw at. `resting` is between
   * days: before opening and at the results. `screenRatio` is the screen's device pixels per CSS
   * pixel: steps that would change nothing on it are passed over.
   */
  frame(nowMs: number, resting: boolean, screenRatio?: number): number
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
  /** The latest windows' average frames at this step, and their average when it left the first. */
  let recent: number[] = []
  let before = 0
  let leftFirst = 0
  /** Whether being at the plainest has been found to help or not, since getting there. */
  let compared = false
  /** Where it was before everything was tried again, to go straight back to. */
  let fallback: number | null = null
  /** Rests to let pass before the next try, and how many after that one if it fails. */
  let wait = 0
  let nextWait = 1
  /** Fewer effects made no difference: something else holds the frames up. */
  let pointless = false

  const average = () => recent.reduce((sum, ms) => sum + ms, 0) / recent.length

  function goTo(next: number): void {
    step = next
    slow = 0
    good = 0
    recent = []
    compared = false
  }

  function stepDown(screenRatio: number): void {
    if (step === 0) {
      before = average()
      leftFirst = windows
    }
    if (fallback !== null) {
      goTo(fallback)
      fallback = null
      wait = nextWait
      nextWait *= 2
      return
    }
    let next = step + 1
    while (next < PLAINEST && sameOn(screenRatio, QUALITY_STEPS[step], QUALITY_STEPS[next])) next++
    goTo(next)
  }

  function judge(frameMs: number, resting: boolean, screenRatio: number): void {
    if (++windows <= SETTLING) return
    recent.push(frameMs)
    if (recent.length > PATIENCE.playing) recent.shift()
    const limit = givesSharpness(step, screenRatio) ? SLOW_MS.sharpness : SLOW_MS.effects
    if (frameMs <= limit) {
      slow = Math.max(0, slow - 1)
      good++
      // Whatever held the frames up has gone.
      if (good >= RECOVERED) pointless = false
      return
    }
    slow += frameMs > VERY_SLOW_MS ? 2 : 1
    good = Math.max(0, good - 1)
    if (pointless || slow < (resting ? PATIENCE.resting : PATIENCE.playing)) return
    if (step < PLAINEST) return stepDown(screenRatio)
    if (!compared) {
      compared = true
      pointless = windows - leftFirst <= COMPARABLE && average() > before * NO_HELP
    }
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
    frame(nowMs, resting, screenRatio = Infinity) {
      const gap = last === null ? 0 : nowMs - last
      last = nowMs
      if (resting && !wasResting) rest()
      wasResting = resting
      if (gap <= 0) return step
      gaps.push(gap)
      windowMs += gap
      // The average, since late frames among quick ones are what looks jerky; but without the slowest few,
      // so a hitch or a while in a hidden tab doesn't count.
      if (windowMs >= WINDOW_MS && gaps.length >= FEWEST_FRAMES) {
        const kept = gaps.sort((a, b) => a - b).slice(0, -Math.ceil(gaps.length * HITCHES))
        const average = kept.reduce((sum, ms) => sum + ms, 0) / kept.length
        gaps = []
        windowMs = 0
        judge(average, resting, screenRatio)
      }
      return step
    },
  }
}
