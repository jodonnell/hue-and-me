import type { GameState } from '@/src/sim'

/*
 * The guest's buffer of host snapshots, for drawing everything it doesn't predict (its partner)
 * smoothly. Snapshots arrive unevenly (network jitter, skipped snapshots on a slow link), so the
 * guest draws a little in the past: a render clock runs `delayTicks` behind the newest snapshot,
 * and each frame picks the two snapshots either side of it and how far between them it is.
 *
 * The render clock advances with real time. If it drifts from where it should be it runs up to
 * `maxRateChange` faster or slower to ease back, and if it is more than `snapTicks` off (after a
 * stall, or at the start) it jumps. It never runs past the newest snapshot.
 */

export interface SnapshotTimeline {
  /** Adds a snapshot. Returns false (and ignores it) if it is no newer than the newest one. */
  add(state: GameState): boolean
  /** The two snapshots to draw between at `now` (ms) and how far (0..1) between them. */
  sample(now: number): { from: GameState; to: GameState; alpha: number }
  /** The current render clock, in (fractional) host ticks. */
  readonly renderTick: number
}

export interface SnapshotTimelineOptions {
  first: GameState
  stepMs: number
  delayTicks: number
  snapTicks: number
  bufferSize: number
  /** Largest speed-up or slow-down while easing back (0.2 = 20%). Default 0.2. */
  maxRateChange?: number
}

export function createSnapshotTimeline({
  first,
  stepMs,
  delayTicks,
  snapTicks,
  bufferSize,
  maxRateChange = 0.2,
}: SnapshotTimelineOptions): SnapshotTimeline {
  const buffer: GameState[] = [first]
  let renderTick = first.tick - delayTicks
  let lastNow: number | null = null

  const newest = () => buffer[buffer.length - 1]

  const advance = (now: number) => {
    const elapsed = lastNow === null ? 0 : Math.max(0, now - lastNow)
    lastNow = now
    const target = newest().tick - delayTicks
    const ticks = elapsed / stepMs
    const error = target - Math.min(renderTick + ticks, newest().tick)
    if (Math.abs(error) > snapTicks) {
      renderTick = target
    } else {
      // Ease towards the target by running a little fast or slow (10% per tick of error).
      const change = Math.max(-maxRateChange, Math.min(maxRateChange, error * 0.1))
      renderTick += ticks * (1 + change)
    }
    renderTick = Math.min(renderTick, newest().tick)
  }

  return {
    add(state) {
      if (state.tick <= newest().tick) return false
      buffer.push(state)
      if (buffer.length > bufferSize) buffer.splice(0, buffer.length - bufferSize)
      return true
    },
    sample(now) {
      advance(now)
      let index = buffer.length - 1
      while (index > 0 && buffer[index].tick > renderTick) index--
      const from = buffer[index]
      const to = buffer[Math.min(index + 1, buffer.length - 1)]
      if (to === from || renderTick <= from.tick) return { from, to: from, alpha: 1 }
      const alpha = (renderTick - from.tick) / (to.tick - from.tick)
      return { from, to, alpha: Math.min(1, Math.max(0, alpha)) }
    },
    get renderTick() {
      return renderTick
    },
  }
}
