/*
 * Keeps the 3D store smooth on slow graphics cards: watches how long frames take, draws fewer pixels
 * and then fewer effects while they're slow, and tries the better picture again once they've been
 * quick for a while. Pure, so it can be tested.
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

/** Frames averaged at a time. */
const WINDOW = 60
/** The first windows aren't judged: the store is still loading and its shaders compiling. */
const SETTLING = 2
/** Slower than this on average (ms, about 42 fps) is slow; quicker than `QUICK_MS` has room. */
const SLOW_MS = 24
const QUICK_MS = 18
/** Quick windows in a row before trying a step up; doubled each time that turns out too much. */
const PATIENCE = 8
/** A gap this long is a hidden tab or a hitch, not a slow graphics card. */
const HITCH_MS = 250

export interface QualityWatch {
  /** Counts a frame at `nowMs`; returns the step of `QUALITY_STEPS` to draw at. */
  frame(nowMs: number): number
}

export function createQualityWatch(): QualityWatch {
  let step = 0
  let last: number | null = null
  let count = 0
  let total = 0
  let windows = 0
  let quick = 0
  let patience = PATIENCE
  let climbed = false

  function judge(average: number): void {
    if (++windows <= SETTLING) return
    if (average > SLOW_MS) {
      if (climbed) patience *= 2
      step = Math.min(step + 1, QUALITY_STEPS.length - 1)
      climbed = false
      quick = 0
    } else if (average < QUICK_MS && step > 0) {
      if (++quick < patience) return
      step--
      climbed = true
      quick = 0
    } else quick = 0
  }

  return {
    frame(nowMs) {
      const gap = last === null ? 0 : nowMs - last
      last = nowMs
      if (gap <= 0 || gap > HITCH_MS) return step
      total += gap
      if (++count === WINDOW) {
        judge(total / count)
        count = total = 0
      }
      return step
    },
  }
}
