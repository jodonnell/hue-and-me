import { createListenerSet, type ListenerSet } from '@/src/net'

/*
 * Change notification for the stores React reads through `useSyncExternalStore`.
 */

/**
 * Listeners told when a store changes. A listener that throws stops the notification and the
 * error reaches the caller, as a plain loop over the listeners would.
 */
export function createNotifier(): ListenerSet<[]> {
  return createListenerSet<[]>((error) => {
    throw error
  })
}

/** A value React reads, changed by patches. */
export interface ViewStore<T> {
  get(): T
  /** Applies `change`; tells the listeners only if one of its fields differs (by `===`). */
  set(change: Partial<T>): void
  subscribe(listener: () => void): () => void
}

export function createStore<T extends object>(initial: T): ViewStore<T> {
  let value = initial
  const listeners = createNotifier()
  return {
    get: () => value,
    set(change) {
      const next = { ...value, ...change }
      const keys = Object.keys(change) as (keyof T)[]
      if (keys.every((key) => next[key] === value[key])) return
      value = next
      listeners.emit()
    },
    subscribe: (listener) => listeners.add(listener),
  }
}
