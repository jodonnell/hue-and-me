/** Schedules callbacks. Injected so tests can drive time by hand. */
export interface Timers {
  /** Runs `callback` after `ms` milliseconds; returns a function that cancels it. */
  setTimeout(callback: () => void, ms: number): () => void
}

export const realTimers: Timers = {
  setTimeout(callback, ms) {
    const id = setTimeout(callback, ms)
    return () => clearTimeout(id)
  },
}
