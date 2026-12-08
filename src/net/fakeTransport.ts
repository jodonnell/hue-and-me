import { recordAttempts } from './diagnostics'
import { createListenerSet } from './listeners'
import {
  TransportError,
  type CloseReason,
  type Connection,
  type Listener,
  type Transport,
} from './transport'

/*
 * An in-memory network for tests. Every `transport()` stands for one browser. Nothing is
 * delivered until the test calls `flush()`, which runs queued deliveries (connections opening,
 * messages, closes) in order until the network is quiet. Messages on a connection arrive in the
 * order they were sent, like a reliable WebRTC data channel.
 *
 * Time: by default everything is due at once. Give the network a clock (`now`) and link
 * conditions (`setConditions`) to simulate latency, jitter and a slow link: each message then
 * arrives at a time worked out from those, `flush()` only delivers what is due by `now()`, and
 * `bufferedAmount` counts the characters still waiting to go out. Nothing is ever lost (the
 * channel is reliable); `stall` holds deliveries back and then lets them through in one burst.
 */

export interface FakeConnection extends Connection {
  /** Sends anything at all, bypassing the string-only `send` (for testing bad input). */
  sendRaw(data: unknown): void
  /** Breaks the link without either side calling `close()`: both see a 'remote' close. */
  drop(): void
  /**
   * Kills the link silently (a crash, a lost Wi-Fi, a sleeping laptop): from now on nothing sent
   * either way arrives, including a close, and neither side is told.
   */
  cut(): void
}

/** How the fake links behave for messages sent from now on (both directions). */
export interface LinkConditions {
  /** One-way delay, in ms. Default 0. */
  latencyMs?: number
  /** Up to this much extra random delay per message, in ms (order is still kept). Default 0. */
  jitterMs?: number
  /** How fast a sender's messages leave, in characters per ms. Default: instantly. */
  charsPerMs?: number
  /** Seed for the jitter. */
  seed?: number
}

export interface FakeNetworkOptions {
  /** The current time in ms. Default: always 0 (everything is due at once). */
  now?: () => number
}

export interface FakeNetwork {
  /** A new peer on this network (one per simulated browser). */
  transport(): Transport
  /**
   * Delivers everything queued and due by `now()`, including whatever that delivery queues, until
   * nothing due is left. Rethrows the first error a listener threw meanwhile.
   */
  flush(): Promise<void>
  /** Changes the link conditions for messages sent from now on. */
  setConditions(conditions: LinkConditions): void
  /** Holds every delivery back until `untilMs`, then lets the backlog through at once. */
  stall(untilMs: number): void
  /**
   * Takes a listener off the broker (`false`) or puts it back (`true`): its `onBrokerChange`
   * listeners hear it, and while it is off, connecting to its id fails as if nobody listened.
   * Connections it already has stay up.
   */
  setBrokerUp(id: string, up: boolean): void
  /** Ids currently listening. */
  listeningIds(): string[]
  /** Every connection opened so far, in pairs: [guest side, host side]. */
  connections(): [FakeConnection, FakeConnection][]
}

interface Task {
  /** Due time, in ms. */
  at: number
  /** Queue order, for tasks due at the same time. */
  order: number
  run: () => void
}

/** One end of a fake connection, with the hooks its partner end calls. */
interface FakeEnd extends FakeConnection {
  receive(data: unknown): void
  shut(reason: CloseReason): void
}

export function createFakeNetwork({ now = () => 0 }: FakeNetworkOptions = {}): FakeNetwork {
  const queue: Task[] = []
  let nextOrder = 0
  let conditions: Required<Omit<LinkConditions, 'seed'>> = {
    latencyMs: 0,
    jitterMs: 0,
    charsPerMs: Infinity,
  }
  let jitterState = 1
  let stallUntil = -Infinity
  const listeners = new Map<string, FakeListener>()
  const pairs: [FakeConnection, FakeConnection][] = []
  let nextGuestId = 1
  /** Errors thrown by listeners; `flush()` rethrows the first so tests notice. */
  const listenerErrors: unknown[] = []
  const report = (error: unknown) => listenerErrors.push(error)

  const enqueue = (run: () => void, at = now()) => queue.push({ at, order: nextOrder++, run })

  /** A deterministic pseudo-random number in [0, 1) for jitter. */
  const random = () => {
    jitterState = (Math.imul(jitterState, 1103515245) + 12345) >>> 0
    return jitterState / 2 ** 32
  }

  class FakeListener implements Listener {
    readonly id: string
    readonly accepted = new Set<FakeConnection>()
    readonly connectionListeners = createListenerSet<[Connection]>(report)
    readonly errorListeners = createListenerSet<[TransportError]>(report)
    readonly brokerListeners = createListenerSet<[boolean]>(report)
    closed = false
    brokerUp = true

    constructor(id: string) {
      this.id = id
    }

    onConnection(listener: (connection: Connection) => void) {
      return this.connectionListeners.add(listener)
    }

    onError(listener: (error: TransportError) => void) {
      return this.errorListeners.add(listener)
    }

    onBrokerChange(listener: (connected: boolean) => void) {
      return this.brokerListeners.add(listener)
    }

    close() {
      if (this.closed) return
      this.closed = true
      listeners.delete(this.id)
      for (const connection of this.accepted) connection.close()
      this.connectionListeners.clear()
      this.errorListeners.clear()
      this.brokerListeners.clear()
    }
  }

  function createPair(guestId: string, hostId: string): [FakeConnection, FakeConnection] {
    const ends: FakeEnd[] = []
    /** The link died silently: nothing more arrives at either end. */
    let dead = false
    const make = (remoteId: string, index: 0 | 1): FakeEnd => {
      const messages = createListenerSet<[unknown]>(report)
      const closes = createListenerSet<[CloseReason]>(report)
      let open = true
      const other = () => ends[1 - index]
      /** When this end's link is free to send the next message, and the last arrival time. */
      let wireFreeAt = -Infinity
      let lastArrival = -Infinity
      /** Messages still leaving: when each finishes and its size. */
      let leaving: { doneAt: number; chars: number }[] = []
      /** Queues a delivery to the other end, after everything this end sent before it. */
      const transmit = (chars: number, deliver: () => void) => {
        const time = now()
        const start = Math.max(time, wireFreeAt)
        const doneAt = start + chars / conditions.charsPerMs
        wireFreeAt = doneAt
        if (doneAt > time) leaving.push({ doneAt, chars })
        const delay = conditions.latencyMs + conditions.jitterMs * random()
        lastArrival = Math.max(lastArrival, doneAt + delay, stallUntil)
        enqueue(deliver, lastArrival)
      }
      const end: FakeEnd = {
        remoteId,
        get open() {
          return open
        },
        get bufferedAmount() {
          if (!open) return 0
          const time = now()
          leaving = leaving.filter((m) => m.doneAt > time)
          return leaving.reduce((sum, m) => sum + m.chars, 0)
        },
        send(message: string) {
          end.sendRaw(message)
        },
        sendRaw(data: unknown) {
          if (!open) return
          transmit(typeof data === 'string' ? data.length : 1, () => other().receive(data))
        },
        receive(data: unknown) {
          if (open && !dead) messages.emit(data)
        },
        shut(reason: CloseReason) {
          if (!open || (dead && reason === 'remote')) return
          open = false
          closes.emit(reason)
          messages.clear()
          closes.clear()
        },
        onMessage: (listener) => messages.add(listener),
        onClose: (listener) => closes.add(listener),
        close() {
          if (!open) return
          end.shut('local')
          // The close travels behind the messages already sent.
          transmit(0, () => other().shut('remote'))
        },
        drop() {
          end.shut('remote')
          other().shut('remote')
        },
        cut() {
          dead = true
        },
      }
      return end
    }
    ends.push(make(hostId, 0), make(guestId, 1))
    return [ends[0], ends[1]]
  }

  async function settle() {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }

  /** One simulated browser's transport, before diagnostics are added. */
  const transportFor = (): Transport => ({
    async listen(id) {
      if (listeners.has(id)) throw new TransportError('idTaken', `The id ${id} is taken.`)
      const listener = new FakeListener(id)
      listeners.set(id, listener)
      return listener
    },
    connect(id, { signal } = {}) {
      const guestId = `fake-guest-${nextGuestId++}`
      return new Promise<Connection>((resolve, reject) => {
        enqueue(() => {
          if (signal?.aborted) {
            reject(new TransportError('other', 'Connecting was cancelled.'))
            return
          }
          const listener = listeners.get(id)
          if (!listener || listener.closed || !listener.brokerUp) {
            reject(new TransportError('peerUnavailable', `No peer is listening on ${id}.`))
            return
          }
          const [guestEnd, hostEnd] = createPair(guestId, id)
          pairs.push([guestEnd, hostEnd])
          listener.accepted.add(hostEnd)
          hostEnd.onClose(() => listener.accepted.delete(hostEnd))
          listener.connectionListeners.emit(hostEnd)
          resolve(guestEnd)
        })
      })
    },
  })

  return {
    transport(): Transport {
      // The report's times follow the network's clock, so tests see exact, repeatable times.
      return recordAttempts(transportFor(), 'memory', now)
    },
    async flush() {
      await settle()
      for (let guard = 0; guard < 100000; guard++) {
        const time = now()
        let next = -1
        queue.forEach((task, i) => {
          if (task.at > time) return
          const best = queue[next]
          if (next < 0 || task.at < best.at || (task.at === best.at && task.order < best.order)) {
            next = i
          }
        })
        if (next < 0) {
          await settle()
          if (!queue.some((task) => task.at <= now())) break
          continue
        }
        const [task] = queue.splice(next, 1)
        task.run()
        await settle()
        if (guard === 99999) throw new Error('The fake network never went quiet.')
      }
      if (listenerErrors.length > 0) {
        const [first] = listenerErrors.splice(0)
        throw first
      }
    },
    setConditions(next) {
      conditions = {
        latencyMs: Math.max(0, next.latencyMs ?? 0),
        jitterMs: Math.max(0, next.jitterMs ?? 0),
        charsPerMs:
          next.charsPerMs !== undefined && next.charsPerMs > 0 ? next.charsPerMs : Infinity,
      }
      if (next.seed !== undefined) jitterState = next.seed >>> 0 || 1
    },
    stall(untilMs) {
      stallUntil = untilMs
      for (const task of queue) task.at = Math.max(task.at, untilMs)
    },
    setBrokerUp(id, up) {
      const listener = listeners.get(id)
      if (!listener || listener.brokerUp === up) return
      listener.brokerUp = up
      listener.brokerListeners.emit(up)
    },
    listeningIds: () => [...listeners.keys()],
    connections: () => [...pairs],
  }
}
