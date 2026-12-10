import { NET_CONFIG } from './config'
import { recordAttempts } from './diagnostics'
import { createListenerSet } from './listeners'
import {
  TransportError,
  type CloseReason,
  type Connection,
  type Listener,
  type Transport,
  type Unsubscribe,
} from './transport'

/*
 * A transport between tabs of one browser, over a `BroadcastChannel`: no PeerJS, broker or
 * network needed. Used by the `?seat=1` / `?seat=2` test shortcut.
 *
 * Every tab on the channel hears every post, so each post is an envelope naming who it is for:
 * a listener's id (the host's peer id) or a guest endpoint id made up for each `connect`, plus a
 * random id per connection. A tab acts only on envelopes addressed to one of its own endpoints
 * and connections, so posts meant for another pair are ignored. A channel delivers one tab's
 * posts in order and doesn't lose them, so connections are reliable and ordered like the PeerJS
 * ones.
 *
 * Handshake: `listen` asks whether any tab already holds the id (`probe`, with a random nonce; a
 * holder answers `taken`) and claims it if nobody answers within `broadcastListenProbeMs`. Two
 * tabs probing the same id at once hear each other's probes: the higher nonce wins and answers
 * `taken`, the other gives up, so exactly one of them listens. `connect` posts
 * `open` to the id and waits for `accept`; with no answer within `broadcastConnectTimeoutMs`,
 * nobody is listening. Closing posts `close`, and so does the page going away (`pagehide`), so
 * the other tab sees a closed connection when this one is closed or reloaded.
 *
 * The addressing only keeps stray posts apart; it is not authentication. Any script of this
 * origin can post on the channel and forge an envelope. Envelopes are checked for shape before
 * use, the message inside is untrusted like any other and goes through the protocol decoders,
 * and the host still validates everything.
 */

/** The bit of `BroadcastChannel` this transport uses (tests pass an in-memory stand-in). */
export interface BroadcastChannelLike {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  close(): void
}

/** The same-browser transport. `dispose` closes everything and the channel for good. */
export interface BroadcastTransport extends Transport {
  dispose(): void
}

/** Schedules callbacks; returns a function that cancels. */
export interface TransportTimers {
  setTimeout(callback: () => void, ms: number): () => void
}

export interface BroadcastTransportOptions {
  /** Opens the channel. Default: `new BroadcastChannel(name)`. */
  createChannel?: (name: string) => BroadcastChannelLike
  /** Default: `NET_CONFIG.broadcastChannelName`. */
  channelName?: string
  /** Default: the page's timers. */
  timers?: TransportTimers
  /** A fresh random id for a guest endpoint or connection. Default: 16 hex digits from `crypto`. */
  randomId?: () => string
  /**
   * Calls `listener` when the page is going away, so open connections can say goodbye. Default:
   * the window's `pagehide` event.
   */
  onPageHide?: (listener: () => void) => Unsubscribe
}

/** Envelope tag, so stray posts on the channel are ignored. */
const TAG = 'hue-and-me/tabs/1'

type Envelope =
  | { kind: 'probe' | 'taken'; id: string; nonce: string }
  | { kind: 'open' | 'accept' | 'close'; to: string; from: string; conn: string }
  | { kind: 'data'; to: string; from: string; conn: string; data: unknown }

const defaultTimers: TransportTimers = {
  setTimeout(callback, ms) {
    const id = setTimeout(callback, ms)
    return () => clearTimeout(id)
  },
}

function cryptoId(): string {
  const bytes = new Uint8Array(NET_CONFIG.broadcastIdBytes)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function windowPageHide(listener: () => void): Unsubscribe {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('pagehide', listener)
  return () => window.removeEventListener('pagehide', listener)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= NET_CONFIG.maxFieldChars
}

/** Reads an envelope off the channel, or `null` if it isn't one of ours or is malformed. */
export function decodeEnvelope(raw: unknown): Envelope | null {
  if (typeof raw !== 'object' || raw === null) return null
  const value = raw as Record<string, unknown>
  if (value.tag !== TAG) return null
  switch (value.kind) {
    case 'probe':
    case 'taken':
      return isId(value.id) && isId(value.nonce)
        ? { kind: value.kind, id: value.id, nonce: value.nonce }
        : null
    case 'open':
    case 'accept':
    case 'close':
    case 'data': {
      if (!isId(value.to) || !isId(value.from) || !isId(value.conn)) return null
      const base = { to: value.to, from: value.from, conn: value.conn }
      if (value.kind === 'data') return { kind: 'data', ...base, data: value.data }
      return { kind: value.kind, ...base }
    }
    default:
      return null
  }
}

/** One end of a connection, with the hooks the channel calls. */
interface TabEnd extends Connection {
  readonly localId: string
  receive(data: unknown): void
  shut(reason: CloseReason): void
}

/** The same-browser transport. One per tab is enough; it opens its channel on first use. */
export function createBroadcastTransport({
  createChannel = (name) => new BroadcastChannel(name),
  channelName = NET_CONFIG.broadcastChannelName,
  timers = defaultTimers,
  randomId = cryptoId,
  onPageHide = windowPageHide,
}: BroadcastTransportOptions = {}): BroadcastTransport {
  let channel: BroadcastChannelLike | null = null
  let stopPageHide: Unsubscribe | null = null
  let disposed = false
  /** Listeners in this tab, by id. */
  const listeners = new Map<string, TabListener>()
  /** Ids this tab is still probing before it listens: the probe's nonce, and how to give up. */
  const probing = new Map<string, { nonce: string; lose: (error?: TransportError) => void }>()
  /** Open connection ends in this tab, by connection id. */
  const ends = new Map<string, TabEnd>()
  /** Connections this tab asked for and is waiting on. */
  const pendingConnects = new Map<
    string,
    { guestId: string; hostId: string; resolve: (end: TabEnd) => void; fail: () => void }
  >()
  /** Guest endpoint ids of connects this tab gave up on lately, to close a late `accept`. */
  const givenUpGuestIds: string[] = []
  const gaveUp = (guestId: string) => {
    givenUpGuestIds.push(guestId)
    if (givenUpGuestIds.length > NET_CONFIG.broadcastGivenUpIds) givenUpGuestIds.shift()
  }

  const post = (envelope: Envelope) => channel?.postMessage({ tag: TAG, ...envelope })

  class TabListener implements Listener {
    readonly id: string
    readonly accepted = new Set<TabEnd>()
    readonly connectionListeners = createListenerSet<[Connection]>()
    readonly errorListeners = createListenerSet<[TransportError]>()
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

    /** There is no broker between tabs to lose. */
    onBrokerChange(): Unsubscribe {
      return () => {}
    }

    close() {
      if (this.closed) return
      this.closed = true
      listeners.delete(this.id)
      for (const end of [...this.accepted]) end.close()
      this.connectionListeners.clear()
      this.errorListeners.clear()
    }
  }

  function createEnd(conn: string, localId: string, remoteId: string, onClosed?: () => void) {
    const messages = createListenerSet<[unknown]>()
    const closes = createListenerSet<[CloseReason]>()
    let open = true
    const end: TabEnd = {
      localId,
      remoteId,
      get open() {
        return open
      },
      // Posting hands the message straight to the browser; nothing waits in this tab.
      bufferedAmount: 0,
      send(message: string) {
        if (open) post({ kind: 'data', to: remoteId, from: localId, conn, data: message })
      },
      receive(data: unknown) {
        // Too long to be one of ours: drop it unread, as the PeerJS side's decoders would.
        if (typeof data === 'string' && data.length > NET_CONFIG.maxMessageChars) return
        if (open) messages.emit(data)
      },
      shut(reason: CloseReason) {
        if (!open) return
        open = false
        ends.delete(conn)
        closes.emit(reason)
        messages.clear()
        closes.clear()
        onClosed?.()
      },
      onMessage: (listener) => messages.add(listener),
      onClose: (listener) => closes.add(listener),
      close() {
        if (!open) return
        end.shut('local')
        post({ kind: 'close', to: remoteId, from: localId, conn })
      },
    }
    ends.set(conn, end)
    return end
  }

  const onEnvelope = (envelope: Envelope) => {
    switch (envelope.kind) {
      case 'probe': {
        const mine = probing.get(envelope.id)
        if (mine && mine.nonce === envelope.nonce) return
        if (listeners.has(envelope.id) || (mine && mine.nonce > envelope.nonce)) {
          post({ kind: 'taken', id: envelope.id, nonce: envelope.nonce })
        } else if (mine) {
          // Another tab is probing the same id and wins the tie.
          mine.lose()
        }
        return
      }
      case 'taken': {
        const mine = probing.get(envelope.id)
        if (mine && mine.nonce === envelope.nonce) mine.lose()
        return
      }
      case 'open': {
        const listener = listeners.get(envelope.to)
        if (!listener || listener.closed || ends.has(envelope.conn)) return
        const end = createEnd(envelope.conn, envelope.to, envelope.from, () =>
          listener.accepted.delete(end)
        )
        listener.accepted.add(end)
        post({ kind: 'accept', to: envelope.from, from: envelope.to, conn: envelope.conn })
        listener.connectionListeners.emit(end)
        return
      }
      case 'accept': {
        const pending = pendingConnects.get(envelope.conn)
        if (pending && pending.guestId === envelope.to && pending.hostId === envelope.from) {
          pendingConnects.delete(envelope.conn)
          pending.resolve(createEnd(envelope.conn, envelope.to, envelope.from))
        } else if (givenUpGuestIds.includes(envelope.to) && !ends.has(envelope.conn)) {
          // Given up on (or a second tab answered too): tell the listener it's closed.
          post({ kind: 'close', to: envelope.from, from: envelope.to, conn: envelope.conn })
        }
        return
      }
      case 'data':
      case 'close': {
        const end = ends.get(envelope.conn)
        if (!end || end.localId !== envelope.to || end.remoteId !== envelope.from) return
        if (envelope.kind === 'data') end.receive(envelope.data)
        else end.shut('remote')
        return
      }
    }
  }

  const ensureChannel = (): void => {
    if (disposed) throw new TransportError('other', 'This transport was closed.')
    if (channel) return
    let opened: BroadcastChannelLike
    try {
      opened = createChannel(channelName)
    } catch (error) {
      throw new TransportError(
        'unsupported',
        `This browser can't talk between tabs (${error instanceof Error ? error.message : String(error)}).`
      )
    }
    channel = opened
    opened.addEventListener('message', (event) => {
      const envelope = decodeEnvelope(event.data)
      if (envelope) onEnvelope(envelope)
    })
    // Say goodbye when the page goes away, so the other tab sees the connection close.
    stopPageHide = onPageHide(closeAll)
  }

  const closeAll = () => {
    for (const end of [...ends.values()]) end.close()
    for (const listener of [...listeners.values()]) listener.close()
  }

  const transport: BroadcastTransport = {
    dispose() {
      if (disposed) return
      closeAll()
      for (const { lose } of [...probing.values()]) {
        lose(new TransportError('other', 'This transport was closed.'))
      }
      for (const conn of [...pendingConnects.keys()]) pendingConnects.get(conn)?.fail()
      disposed = true
      stopPageHide?.()
      stopPageHide = null
      channel?.close()
      channel = null
    },

    listen(id) {
      return new Promise<Listener>((resolve, reject) => {
        ensureChannel()
        if (listeners.has(id) || probing.has(id)) {
          reject(new TransportError('idTaken', `The id ${id} is taken.`))
          return
        }
        const finish = () => {
          cancelTimer()
          probing.delete(id)
        }
        const cancelTimer = timers.setTimeout(() => {
          finish()
          const listener = new TabListener(id)
          listeners.set(id, listener)
          resolve(listener)
        }, NET_CONFIG.broadcastListenProbeMs)
        const nonce = randomId()
        probing.set(id, {
          nonce,
          lose: (error) => {
            finish()
            reject(
              error ?? new TransportError('idTaken', `Another tab is already listening on ${id}.`)
            )
          },
        })
        post({ kind: 'probe', id, nonce })
      })
    },

    connect(id, { signal } = {}) {
      return new Promise<Connection>((resolve, reject) => {
        ensureChannel()
        if (signal?.aborted) {
          reject(new TransportError('other', 'Connecting was cancelled.'))
          return
        }
        const guestId = `tab-${randomId()}`
        const conn = randomId()
        const cleanup = () => {
          pendingConnects.delete(conn)
          cancelTimer()
          signal?.removeEventListener('abort', onAbort)
        }
        const giveUp = (error: TransportError) => {
          cleanup()
          gaveUp(guestId)
          reject(error)
        }
        const onAbort = () => giveUp(new TransportError('other', 'Connecting was cancelled.'))
        const cancelTimer = timers.setTimeout(
          () => giveUp(new TransportError('peerUnavailable', `No tab is listening on ${id}.`)),
          NET_CONFIG.broadcastConnectTimeoutMs
        )
        signal?.addEventListener('abort', onAbort)
        pendingConnects.set(conn, {
          guestId,
          hostId: id,
          resolve: (end) => {
            cleanup()
            resolve(end)
          },
          fail: () => giveUp(new TransportError('other', 'This transport was closed.')),
        })
        post({ kind: 'open', to: id, from: guestId, conn })
      })
    },
  }
  return recordAttempts(transport, 'tabs')
}
