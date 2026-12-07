import type { BroadcastChannelLike } from '../../src/net'

/**
 * An in-memory stand-in for `BroadcastChannel` (jsdom has none). Every `channel(name)` is one
 * channel object, as if in its own tab; a post reaches every other open channel with the same
 * name, as a structured clone, in the order posted, but only when the test calls `deliver()`.
 */
export function createMemoryBroadcast() {
  const channels = new Set<MemoryChannel>()
  const queue: { from: MemoryChannel; name: string; data: unknown }[] = []

  class MemoryChannel implements BroadcastChannelLike {
    readonly name: string
    closed = false
    private readonly listeners: ((event: MessageEvent) => void)[] = []

    constructor(name: string) {
      this.name = name
      channels.add(this)
    }

    postMessage(message: unknown) {
      if (this.closed) throw new Error('The channel is closed.')
      queue.push({ from: this, name: this.name, data: structuredClone(message) })
    }

    addEventListener(_type: 'message', listener: (event: MessageEvent) => void) {
      this.listeners.push(listener)
    }

    close() {
      this.closed = true
      channels.delete(this)
    }

    receive(data: unknown) {
      const event = new MessageEvent('message', { data })
      for (const listener of [...this.listeners]) listener(event)
    }
  }

  return {
    /** Opens a channel (pass as `createChannel`). */
    channel: (name: string): MemoryChannel => new MemoryChannel(name),
    /** Delivers everything posted so far, including what delivering posts. Returns the count. */
    deliver() {
      let count = 0
      while (queue.length > 0) {
        const { from, name, data } = queue.shift()!
        for (const channel of [...channels]) {
          if (channel !== from && channel.name === name && !channel.closed) channel.receive(data)
        }
        count++
      }
      return count
    },
    /** Posts anything on a channel name, as a hostile or unrelated script might. */
    inject(name: string, data: unknown) {
      const intruder = new MemoryChannel(name)
      intruder.postMessage(data)
      intruder.close()
    },
    pending: () => queue.length,
  }
}
