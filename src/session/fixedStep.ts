/**
 * Fixed-step clock. Real time is fed in with `advance(now)`; it runs `step` once per elapsed
 * `stepMs`, carrying the remainder over, and reports how far (0..1) the current moment lies
 * between the last two steps so the renderer can interpolate.
 *
 * After a long stall (a background tab, a breakpoint) it runs at most `maxCatchUpSteps` steps and
 * drops the rest of the backlog, so the game resumes instead of fast-forwarding.
 */
export interface FixedStepClock {
  /** Runs every step due by `now` (milliseconds); returns how many ran. */
  advance(now: number): number
  /** Fraction of a step elapsed since the last step, at `now`, clamped to 0..1. */
  alpha(now: number): number
  /**
   * Starts counting from `now` with `backlogMs` of a step already elapsed (default none), e.g. on
   * start, or on resume carrying over the part-step a pause froze.
   */
  reset(now: number, backlogMs?: number): void
}

export interface FixedStepOptions {
  stepMs: number
  step: () => void
  maxCatchUpSteps?: number
}

export function createFixedStepClock({
  stepMs,
  step,
  maxCatchUpSteps = 5,
}: FixedStepOptions): FixedStepClock {
  if (!(stepMs > 0)) throw new RangeError(`stepMs must be positive (got ${stepMs})`)
  let last: number | null = null
  let backlog = 0

  return {
    advance(now) {
      if (last === null) {
        last = now
        return 0
      }
      backlog += Math.max(0, now - last)
      last = now
      let ran = 0
      while (backlog >= stepMs && ran < maxCatchUpSteps) {
        step()
        backlog -= stepMs
        ran++
      }
      if (backlog >= stepMs) backlog %= stepMs
      return ran
    },
    alpha(now) {
      if (last === null) return 0
      const pending = backlog + Math.max(0, now - last)
      return Math.min(1, pending / stepMs)
    },
    reset(now, backlogMs = 0) {
      last = now
      backlog = Math.min(Math.max(0, backlogMs), stepMs - Number.EPSILON)
    },
  }
}
