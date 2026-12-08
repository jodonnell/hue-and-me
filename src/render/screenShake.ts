import type { GameState } from '@/src/sim'

/*
 * Screen shake (the UI spec's accessibility list: an option, off with reduced motion): a short,
 * small shake of the view for the moments that go wrong, worked out from two successive states so
 * both players see it for the same things, the guest included:
 * - `customerLost`: a customer walks out without their paint while the store is working;
 * - `lightsOut`: lights out sends customers who were still waiting home.
 * Nothing else shakes. Pure, so it can be tested without PixiJS.
 */

export type ShakeEvent = 'customerLost' | 'lightsOut'

/** How far the view moves (canvas pixels) and for how long (ms), by event. */
export const SHAKES: Readonly<Record<ShakeEvent, { amplitude: number; durationMs: number }>> = {
  customerLost: { amplitude: 5, durationMs: 320 },
  lightsOut: { amplitude: 8, durationMs: 480 },
}

type ShakeState = Pick<GameState, 'day'>

/**
 * What happened between `prev` and `next` worth a shake: at most one event (lights out wins).
 * Nothing across days, or when there's no previous state.
 */
export function shakeEvent(prev: ShakeState | null, next: ShakeState): ShakeEvent | null {
  if (!prev || prev.day.number !== next.day.number) return null
  const lost = next.day.stats.customersLost > prev.day.stats.customersLost
  if (!lost) return null
  if (next.day.phase === 'lightsOut' && prev.day.phase !== 'lightsOut') return 'lightsOut'
  return next.day.phase === 'open' || next.day.phase === 'afterHours' ? 'customerLost' : null
}

/**
 * The view's offset `elapsedMs` into a shake: a quick wobble that dies away, the same every
 * time (no randomness), and zero once it's over.
 */
export function shakeOffset(event: ShakeEvent, elapsedMs: number): { x: number; y: number } {
  const { amplitude, durationMs } = SHAKES[event]
  if (elapsedMs < 0 || elapsedMs >= durationMs) return { x: 0, y: 0 }
  const fade = (1 - elapsedMs / durationMs) ** 2
  return {
    x: amplitude * fade * Math.sin(elapsedMs * 0.09),
    y: amplitude * 0.6 * fade * Math.sin(elapsedMs * 0.071 + 1),
  }
}

/** Keeps the shake going: one at a time, a new event restarting it (the bigger one wins). */
export interface Shaker {
  /** Feeds the state drawn this frame at time `nowMs`; `enabled` false stops any shake. */
  update(state: ShakeState, nowMs: number, enabled: boolean): { x: number; y: number }
}

export function createShaker(): Shaker {
  let last: ShakeState | null = null
  let current: { event: ShakeEvent; at: number } | null = null
  return {
    update(state, nowMs, enabled) {
      if (state !== last) {
        const event = shakeEvent(last, state)
        last = state
        const running =
          current !== null && nowMs - current.at < SHAKES[current.event].durationMs ? current : null
        if (
          event &&
          enabled &&
          (!running || SHAKES[event].amplitude >= SHAKES[running.event].amplitude)
        ) {
          current = { event, at: nowMs }
        }
      }
      if (!enabled || !current) {
        current = null
        return { x: 0, y: 0 }
      }
      const offset = shakeOffset(current.event, nowMs - current.at)
      if (nowMs - current.at >= SHAKES[current.event].durationMs) current = null
      return offset
    },
  }
}
