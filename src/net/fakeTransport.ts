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
 */

export interface FakeConnection extends Connection {
  /** Sends anything at all, bypassing the string-only `send` (for testing bad input). */
  sendRaw(data: unknown): void
  /** Breaks the link without either side calling `close()`: both see a 'remote' close. */
  drop(): void
}

export interface FakeNetwork {
  /** A new peer on this network (one per simulated browser). */
  transport(): Transport
  /**
   * Delivers everything queued, including whatever that delivery queues, until nothing is left.
   * Rethrows the first error a listener threw meanwhile.
   */
  flush(): Promise<void>
  /** Ids currently listening. */
  listeningIds(): string[]
  /** Every connection opened so far, in pairs: [guest side, host side]. */
  connections(): [FakeConnection, FakeConnection][]
}

type Task = () => void

/** One end of a fake connection, with the hooks its partner end calls. */
interface FakeEnd extends FakeConnection {
  receive(data: unknown): void
  shut(reason: CloseReason): void
}

export function createFakeNetwork(): FakeNetwork {
  const queue: Task[] = []
  const listeners = new Map<string, FakeListener>()
  const pairs: [FakeConnection, FakeConnection][] = []
  let nextGuestId = 1
  /** Errors thrown by listeners; `flush()` rethrows the first so tests notice. */
  const listenerErrors: unknown[] = []
  const report = (error: unknown) => listenerErrors.push(error)

  const enqueue = (task: Task) => queue.push(task)

  class FakeListener implements Listener {
    readonly id: string
    readonly accepted = new Set<FakeConnection>()
    readonly connectionListeners = createListenerSet<[Connection]>(report)
    readonly errorListeners = createListenerSet<[TransportError]>(report)
    closed = false

    constructor(id: string) {
      this.id = id
    }

    onConnection(listener: (connection: Connection) => void) {
      return this.connectionListeners.add(listener)
    }

    onError(listener: (error: TransportError) => void) {
      return this.errorListeners.add(listener)
    }

    close() {
      if (this.closed) return
      this.closed = true
      listeners.delete(this.id)
      for (const connection of this.accepted) connection.close()
      this.connectionListeners.clear()
      this.errorListeners.clear()
    }
  }

  function createPair(guestId: string, hostId: string): [FakeConnection, FakeConnection] {
    const ends: FakeEnd[] = []
    const make = (remoteId: string, index: 0 | 1): FakeEnd => {
      const messages = createListenerSet<[unknown]>(report)
      const closes = createListenerSet<[CloseReason]>(report)
      let open = true
      const other = () => ends[1 - index]
      const end: FakeEnd = {
        remoteId,
        get open() {
          return open
        },
        send(message: string) {
          end.sendRaw(message)
        },
        sendRaw(data: unknown) {
          if (!open) return
          enqueue(() => other().receive(data))
        },
        receive(data: unknown) {
          if (open) messages.emit(data)
        },
        shut(reason: CloseReason) {
          if (!open) return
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
          enqueue(() => other().shut('remote'))
        },
        drop() {
          end.shut('remote')
          other().shut('remote')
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

  return {
    transport(): Transport {
      return {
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
              if (!listener || listener.closed) {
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
      }
    },
    async flush() {
      await settle()
      for (let guard = 0; guard < 100000; guard++) {
        const task = queue.shift()
        if (!task) {
          await settle()
          if (queue.length === 0) break
          continue
        }
        task()
        await settle()
        if (guard === 99999) throw new Error('The fake network never went quiet.')
      }
      if (listenerErrors.length > 0) {
        const [first] = listenerErrors.splice(0)
        throw first
      }
    },
    listeningIds: () => [...listeners.keys()],
    connections: () => [...pairs],
  }
}
