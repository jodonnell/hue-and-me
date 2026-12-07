import type { Timers } from '../../src/session/timers'

/** Timers that only fire when the test advances time. */
export function manualTimers() {
  let now = 0
  let nextId = 0
  const tasks = new Map<number, { at: number; callback: () => void }>()
  const timers: Timers = {
    setTimeout(callback, ms) {
      const id = nextId++
      tasks.set(id, { at: now + ms, callback })
      return () => tasks.delete(id)
    },
  }
  return {
    timers,
    /** Moves time forward, running every timer that comes due, in order. */
    advance(ms: number) {
      const end = now + ms
      for (;;) {
        const due = [...tasks.entries()]
          .filter(([, task]) => task.at <= end)
          .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
        if (!due) break
        tasks.delete(due[0])
        now = due[1].at
        due[1].callback()
      }
      now = end
    },
    /** Moves time to the next timer and runs it (and any others due then). False if none. */
    runNext() {
      const next = Math.min(...[...tasks.values()].map((task) => task.at))
      if (!Number.isFinite(next)) return false
      this.advance(next - now)
      return true
    },
    pending: () => tasks.size,
    /** The current time, in ms. */
    now: () => now,
  }
}

/** Random bytes that spell out the given codes in turn (each byte indexes the room alphabet). */
export function scriptedBytes(alphabet: string, codes: string[]) {
  let index = 0
  return (bytes: Uint8Array<ArrayBuffer>) => {
    const code = codes[Math.min(index++, codes.length - 1)]
    bytes.fill(0)
    for (let i = 0; i < code.length; i++) {
      const value = alphabet.indexOf(code[i])
      if (value < 0) throw new Error(`${code[i]} is not a room-code character`)
      bytes[i] = value
    }
  }
}

/** A `localStorage` stand-in (one per simulated browser). */
export function memoryStorage() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}
