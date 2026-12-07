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

/** The current time in milliseconds (default `performance.now`). */
export type Clock = () => number

export const realClock: Clock = () => performance.now()

/** Runs in a worker: a timeout per message, answered with its id when it fires. */
const WORKER_SOURCE = `
const timeouts = new Map()
onmessage = (event) => {
  const [kind, id, ms] = event.data
  if (kind === 'set') {
    timeouts.set(id, setTimeout(() => { timeouts.delete(id); postMessage(id) }, ms))
  } else {
    clearTimeout(timeouts.get(id))
    timeouts.delete(id)
  }
}
`

/**
 * Timers that keep their pace in a hidden tab. Browsers hold back a hidden page's own timers (to
 * once a second, or less), which would slow the host's game for the guest; a worker's timers
 * aren't held back, so these run in a small worker and post back to the page. Falls back to
 * plain timers where workers aren't available, or if the worker fails.
 */
export function createBackgroundTimers(): Timers {
  if (
    typeof Worker === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return realTimers
  }
  let worker: Worker
  try {
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }))
    worker = new Worker(url)
  } catch {
    return realTimers
  }
  const callbacks = new Map<number, () => void>()
  let nextId = 1
  let broken = false
  worker.onmessage = (event: MessageEvent<number>) => {
    const callback = callbacks.get(event.data)
    callbacks.delete(event.data)
    callback?.()
  }
  worker.onerror = () => {
    // The worker didn't load (e.g. a strict content security policy): carry on with plain timers.
    broken = true
    worker.terminate()
    const pending = [...callbacks.values()]
    callbacks.clear()
    for (const callback of pending) realTimers.setTimeout(callback, 0)
  }
  return {
    setTimeout(callback, ms) {
      if (broken) return realTimers.setTimeout(callback, ms)
      const id = nextId++
      callbacks.set(id, callback)
      worker.postMessage(['set', id, ms])
      return () => {
        if (callbacks.delete(id) && !broken) worker.postMessage(['clear', id])
      }
    },
  }
}

let sharedBackgroundTimers: Timers | null = null

/** One shared set of background timers for the page, made on first use. */
export function backgroundTimers(): Timers {
  sharedBackgroundTimers ??= createBackgroundTimers()
  return sharedBackgroundTimers
}
