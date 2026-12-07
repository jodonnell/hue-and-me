import type { DataConnection, Peer, PeerError, PeerOptions as PeerJsOptions } from 'peerjs'
import { NET_CONFIG } from './config'
import {
  createDiagnosticsLog,
  iceServerUrls,
  type AttemptRecorder,
  type DiagnosticsLog,
  type WatchedPeerConnection,
} from './diagnostics'
import { createListenerSet } from './listeners'
import { readPeerOptions, type PeerOptions } from './peerOptions'
import {
  TransportError,
  type CloseReason,
  type Connection,
  type Listener,
  type Transport,
  type TransportErrorCode,
  toTransportError,
} from './transport'

/*
 * The real transport: PeerJS over WebRTC data channels. The broker (PeerJS server) only
 * introduces the two browsers; messages then go peer to peer. Data channels are reliable and
 * ordered, with 'raw' serialization: we send our own JSON strings, so the receiver can check a
 * message's size before parsing it.
 *
 * PeerJS is loaded on first use, so the menu and tests that never go online don't fetch it.
 */

/** PeerJS's error types (on the peer and on its connections) and what they mean for us. */
const PEER_ERROR_CODES: Partial<Record<string, TransportErrorCode>> = {
  'unavailable-id': 'idTaken',
  'peer-unavailable': 'peerUnavailable',
  network: 'network',
  // "Unable to reach the server" (PeerJS's id request failed).
  'server-error': 'network',
  'socket-error': 'network',
  'socket-closed': 'network',
  disconnected: 'network',
  'invalid-key': 'server',
  'ssl-unavailable': 'server',
  'browser-incompatible': 'unsupported',
  // ICE found no route between the two browsers (no TURN relay, or one that doesn't work).
  'negotiation-failed': 'negotiationFailed',
}

/** Our error code for a PeerJS error type (`other` for types we don't single out). */
export function peerErrorCode(type: string): TransportErrorCode {
  return (Object.hasOwn(PEER_ERROR_CODES, type) && PEER_ERROR_CODES[type]) || 'other'
}

function fromPeerError(error: PeerError<string> | Error): TransportError {
  const type = 'type' in error ? String(error.type) : ''
  return new TransportError(peerErrorCode(type), error.message || type)
}

function toPeerJsOptions(options: PeerOptions): PeerJsOptions {
  const peerOptions: PeerJsOptions = {
    host: options.host,
    port: options.port,
    path: options.path,
    secure: options.secure,
    key: options.key,
    debug: 0,
  }
  // Only set `config` when overriding: PeerJS spreads options over its defaults.
  if (options.iceServers) peerOptions.config = { iceServers: options.iceServers }
  return peerOptions
}

/** Wraps an open PeerJS data connection. `onClosed` runs once when it closes. */
function wrapConnection(dc: DataConnection, onClosed?: () => void): Connection {
  const messages = createListenerSet<[unknown]>()
  const closes = createListenerSet<[CloseReason]>()
  let open = true
  let closingLocally = false

  const finish = () => {
    if (!open) return
    open = false
    closes.emit(closingLocally ? 'local' : 'remote')
    messages.clear()
    closes.clear()
    // Closing ourselves: `onClosed` runs once the channel is really closed (see `close`).
    if (!closingLocally) onClosed?.()
  }

  dc.on('data', (data) => {
    if (open) messages.emit(data)
  })
  dc.on('close', finish)
  // Send errors (e.g. a message too big) are not fatal; a broken link also fires 'close'.
  dc.on('error', (error) => console.warn('Hue And Me: connection problem:', error.message))

  return {
    remoteId: dc.peer,
    get open() {
      return open
    },
    get bufferedAmount() {
      if (!open) return 0
      // PeerJS keeps its own queue only once the data channel holds over 8 MB: count that as full.
      // (`bufferSize` is on PeerJS's buffered connections, which 'raw' serialization uses.)
      const peerQueue = (dc as { bufferSize?: unknown }).bufferSize
      if (typeof peerQueue === 'number' && peerQueue > 0) return Number.MAX_SAFE_INTEGER
      return dc.dataChannel?.bufferedAmount ?? 0
    },
    send(message) {
      if (open) dc.send(message)
    },
    onMessage: (listener) => messages.add(listener),
    onClose: (listener) => closes.add(listener),
    close() {
      if (!open) return
      closingLocally = true
      finish()
      // Closing tears the WebRTC connection down at once, dropping whatever was just sent (such
      // as the host's "room closed"). Give the last messages a moment to leave first.
      setTimeout(() => {
        dc.close()
        onClosed?.()
      }, NET_CONFIG.closeGraceMs)
    },
  }
}

function cancelled(): TransportError {
  return new TransportError('other', 'Connecting was cancelled.')
}

/** Why `signal` was aborted, for the report: the reason if it is a short text, else "cancelled". */
function abortNote(signal: AbortSignal | undefined): string {
  const reason: unknown = signal?.reason
  return typeof reason === 'string' && reason ? reason : 'cancelled'
}

/** Starts the diagnostics watching a data connection's WebRTC peer connection, if it has one. */
function watchDataConnection(dc: DataConnection | undefined, attempt: AttemptRecorder) {
  const pc = dc?.peerConnection as WatchedPeerConnection | null | undefined
  if (pc) attempt.watch(pc)
}

function createLog(options: PeerOptions): DiagnosticsLog {
  return createDiagnosticsLog({
    transport: 'peerjs',
    broker: `${options.host}:${options.port}${options.path}`,
    iceServers: options.iceServers ? iceServerUrls(options.iceServers) : ['PeerJS defaults'],
  })
}

/** Creates a PeerJS peer and waits until the broker has registered it. */
async function openPeer(
  id: string | null,
  options: PeerOptions,
  signal?: AbortSignal
): Promise<Peer> {
  let PeerClass: typeof Peer
  try {
    PeerClass = (await import('peerjs')).Peer
  } catch (error) {
    throw new TransportError('network', `Could not load the networking code (${String(error)}).`)
  }
  if (signal?.aborted) throw cancelled()
  const peerOptions = toPeerJsOptions(options)
  let peer: Peer
  try {
    peer = id === null ? new PeerClass(peerOptions) : new PeerClass(id, peerOptions)
  } catch (error) {
    throw new TransportError('unsupported', error instanceof Error ? error.message : String(error))
  }
  return new Promise<Peer>((resolve, reject) => {
    const cleanup = () => {
      peer.off('open', onOpen)
      peer.off('error', onError)
      signal?.removeEventListener('abort', onAbort)
    }
    const onOpen = () => {
      cleanup()
      resolve(peer)
    }
    const fail = (error: TransportError) => {
      cleanup()
      peer.destroy()
      reject(error)
    }
    const onError = (error: PeerError<string>) => fail(fromPeerError(error))
    // Giving up while the broker is still registering us must not leave the peer behind.
    const onAbort = () => fail(cancelled())
    peer.once('open', onOpen)
    peer.once('error', onError)
    signal?.addEventListener('abort', onAbort)
  })
}

/**
 * The PeerJS transport. Options default to the Vite env vars (see `readPeerOptions` and
 * README.md); unparseable values fall back to the defaults with a console warning.
 */
export function createPeerTransport(options?: PeerOptions): Transport {
  let resolved = options
  const getOptions = () => {
    if (!resolved) {
      const env = import.meta.env
      const read = readPeerOptions({
        VITE_PEER_HOST: env.VITE_PEER_HOST,
        VITE_PEER_PORT: env.VITE_PEER_PORT,
        VITE_PEER_PATH: env.VITE_PEER_PATH,
        VITE_PEER_SECURE: env.VITE_PEER_SECURE,
        VITE_PEER_KEY: env.VITE_PEER_KEY,
        VITE_ICE_SERVERS: env.VITE_ICE_SERVERS,
      })
      for (const problem of read.problems) console.warn(`Hue And Me: ${problem}`)
      resolved = read.options
    }
    return resolved
  }
  let diagnosticsLog: DiagnosticsLog | null = null
  const log = (): DiagnosticsLog => (diagnosticsLog ??= createLog(getOptions()))

  return {
    diagnostics: () => log().snapshot(),

    async listen(id) {
      log().brokerEvent('registering the room')
      let peer: Peer
      try {
        peer = await openPeer(id, getOptions())
      } catch (error) {
        log().brokerEvent(`could not register: ${toTransportError(error).code}`)
        throw error
      }
      log().brokerEvent('registered')
      const connections = createListenerSet<[Connection]>()
      const errors = createListenerSet<[TransportError]>()
      const brokerChanges = createListenerSet<[boolean]>()
      const accepted = new Set<Connection>()
      /** Incoming connections' attempts that haven't opened or failed yet. */
      const pendingAttempts = new Set<AttemptRecorder>()
      let closed = false
      /** Getting back to the broker: the pending try, and the wait before the next one. */
      let reconnectTimer: ReturnType<typeof setTimeout> | null = null
      let reconnectWaitMs: number = NET_CONFIG.brokerReconnectMs

      peer.on('connection', (dc) => {
        // Only accept what our own guests open: reliable, ordered channels with 'raw'
        // serialization. PeerJS's binary serializations reassemble chunked messages in memory
        // before we see them, so a hostile client could grow that buffer without limit before
        // our size check runs; refuse those channels outright.
        const attempt = log().startAttempt('incoming')
        watchDataConnection(dc, attempt)
        if (closed || dc.serialization !== 'raw' || !dc.reliable) {
          attempt.cancel(closed ? 'room closed' : 'refused: not a reliable raw channel')
          dc.close()
          return
        }
        // Before it opens, a connection's errors say why it couldn't (e.g. 'negotiation-failed').
        // After, `fail` does nothing: the wrapped connection reports problems by closing.
        pendingAttempts.add(attempt)
        dc.on('error', (error) => {
          const failure = fromPeerError(error)
          pendingAttempts.delete(attempt)
          attempt.fail(failure.code, failure.message)
        })
        dc.on('close', () => {
          pendingAttempts.delete(attempt)
          attempt.fail('other', 'The connection closed before it opened.')
        })
        dc.once('open', () => {
          pendingAttempts.delete(attempt)
          if (closed) {
            attempt.cancel('room closed')
            dc.close()
            return
          }
          attempt.open()
          const connection = wrapConnection(dc, () => {
            attempt.closed()
            accepted.delete(connection)
          })
          accepted.add(connection)
          connections.emit(connection)
        })
      })
      peer.on('error', (error) => errors.emit(fromPeerError(error)))
      // Losing the broker (its socket closed, the network dropped, the laptop slept) leaves the
      // open data connections alone, but nobody new can reach us. Get back under the same id,
      // waiting longer after each failed try. A failed try ends in 'disconnected' again.
      peer.on('disconnected', () => {
        if (closed || peer.destroyed) return
        log().brokerEvent('lost')
        errors.emit(new TransportError('network', 'Lost touch with the signaling server.'))
        brokerChanges.emit(false)
        if (reconnectTimer !== null) return
        const wait = reconnectWaitMs
        reconnectWaitMs = Math.min(reconnectWaitMs * 2, NET_CONFIG.brokerReconnectMaxMs)
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null
          if (closed || peer.destroyed || !peer.disconnected) return
          try {
            peer.reconnect()
          } catch (error) {
            errors.emit(fromPeerError(error instanceof Error ? error : new Error(String(error))))
          }
        }, wait)
      })
      peer.on('open', () => {
        if (closed) return
        log().brokerEvent('back')
        reconnectWaitMs = NET_CONFIG.brokerReconnectMs
        brokerChanges.emit(true)
      })

      const listener: Listener = {
        id,
        onConnection: (callback) => connections.add(callback),
        onError: (callback) => errors.add(callback),
        onBrokerChange: (callback) => brokerChanges.add(callback),
        close() {
          if (closed) return
          closed = true
          if (reconnectTimer !== null) clearTimeout(reconnectTimer)
          reconnectTimer = null
          for (const connection of [...accepted]) connection.close()
          for (const attempt of pendingAttempts) attempt.cancel('room closed')
          pendingAttempts.clear()
          connections.clear()
          errors.clear()
          brokerChanges.clear()
          // After the connections' last messages have had their moment (see `close` above).
          setTimeout(() => peer.destroy(), NET_CONFIG.closeGraceMs)
        },
      }
      return listener
    },

    async connect(id, { signal } = {}) {
      const attempt = log().startAttempt('connect')
      attempt.event('broker: registering')
      let peer: Peer
      try {
        peer = await openPeer(null, getOptions(), signal)
      } catch (error) {
        const failure = toTransportError(error)
        if (signal?.aborted) attempt.cancel(abortNote(signal))
        else attempt.fail(failure.code, failure.message)
        throw failure
      }
      attempt.brokerOpen()
      if (signal?.aborted) {
        attempt.cancel(abortNote(signal))
        peer.destroy()
        throw cancelled()
      }
      let dc: DataConnection | undefined
      try {
        // Undefined if the peer lost the broker meanwhile (PeerJS then reports an error too).
        dc = peer.connect(id, { reliable: true, serialization: 'raw' })
      } catch (error) {
        dc = undefined
        attempt.event(`connect threw: ${toTransportError(error).code}`)
      }
      if (!dc) {
        const failure = new TransportError('network', 'Could not start the connection.')
        attempt.fail(failure.code, failure.message)
        peer.destroy()
        throw failure
      }
      const channel = dc
      return new Promise<Connection>((resolve, reject) => {
        const dc = channel
        watchDataConnection(dc, attempt)
        const fail = (error: TransportError) => {
          if (signal?.aborted) attempt.cancel(abortNote(signal))
          else attempt.fail(error.code, error.message)
          cleanup()
          peer.destroy()
          reject(error)
        }
        const onPeerError = (error: PeerError<string>) => fail(fromPeerError(error))
        // Before it opens, a connection's errors say why it couldn't (e.g. 'negotiation-failed').
        const onDcError = (error: PeerError<string> | Error) => fail(fromPeerError(error))
        const onOpen = () => {
          cleanup()
          // Errors from here on are reported by the connection closing.
          peer.on('error', () => {})
          attempt.open()
          resolve(
            wrapConnection(dc, () => {
              attempt.closed()
              peer.destroy()
            })
          )
        }
        const onAbort = () => fail(cancelled())
        // Closed before it opened without saying why (its error, if any, comes first).
        const onDcClose = () =>
          fail(new TransportError('other', 'The connection closed before it opened.'))
        const cleanup = () => {
          peer.off('error', onPeerError)
          dc.off('error', onDcError)
          dc.off('open', onOpen)
          dc.off('close', onDcClose)
          signal?.removeEventListener('abort', onAbort)
        }
        signal?.addEventListener('abort', onAbort)
        peer.on('error', onPeerError)
        dc.on('error', onDcError)
        dc.on('open', onOpen)
        dc.on('close', onDcClose)
      })
    },
  }
}
