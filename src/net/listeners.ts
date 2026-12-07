import type { Unsubscribe } from './transport'

/** A set of listeners for one event. A listener that throws is reported and skipped. */
export interface ListenerSet<T extends unknown[]> {
  add(listener: (...args: T) => void): Unsubscribe
  emit(...args: T): void
  clear(): void
}

export function createListenerSet<T extends unknown[]>(
  onListenerError: (error: unknown) => void = (error) => console.error(error)
): ListenerSet<T> {
  const listeners = new Set<(...args: T) => void>()
  return {
    add(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    emit(...args) {
      for (const listener of [...listeners]) {
        try {
          listener(...args)
        } catch (error) {
          onListenerError(error)
        }
      }
    },
    clear() {
      listeners.clear()
    },
  }
}
