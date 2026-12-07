import type { DataConnection, Peer, PeerError, PeerOptions as PeerJsOptions } from 'peerjs'
import { createListenerSet } from './listeners'
import { readPeerOptions, type PeerOptions } from './peerOptions'
import {
  TransportError,
  type CloseReason,
  type Connection,
  type Listener,
  type Transport,
  type TransportErrorCode,
} from './transport'

/*
 * The real transport: PeerJS over WebRTC data channels. The broker (PeerJS server) only
 * introduces the two browsers; messages then go peer to peer. Data channels are reliable and
 * ordered, with 'raw' serialization: we send our own JSON strings, so the receiver can check a
 * message's size before parsing it.
 *
 * PeerJS is loaded on first use, so the menu and tests that never go online don't fetch it.
 */

const PEER_ERROR_CODES: Partial<Record<string, TransportErrorCode>> = {
  'unavailable-id': 'idTaken',
  'peer-unavailable': 'peerUnavailable',
  network: 'network',
  'server-error': 'network',
  'socket-error': 'network',
  'socket-closed': 'network',
  disconnected: 'network',
  'browser-incompatible': 'unsupported',
}

function fromPeerError(error: PeerError<string> | Error): TransportError {
  const type = 'type' in error ? String(error.type) : ''
  return new TransportError(PEER_ERROR_CODES[type] ?? 'other', error.message || type)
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
    onClosed?.()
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
      dc.close()
      finish()
    },
  }
}

function cancelled(): TransportError {
  return new TransportError('other', 'Connecting was cancelled.')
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

  return {
    async listen(id) {
      const peer = await openPeer(id, getOptions())
      const connections = createListenerSet<[Connection]>()
      const errors = createListenerSet<[TransportError]>()
      const accepted = new Set<Connection>()
      let closed = false

      peer.on('connection', (dc) => {
        // Only accept what our own guests open: reliable, ordered channels with 'raw'
        // serialization. PeerJS's binary serializations reassemble chunked messages in memory
        // before we see them, so a hostile client could grow that buffer without limit before
        // our size check runs; refuse those channels outright.
        if (closed || dc.serialization !== 'raw' || !dc.reliable) {
          dc.close()
          return
        }
        dc.once('open', () => {
          if (closed) {
            dc.close()
            return
          }
          const connection = wrapConnection(dc, () => accepted.delete(connection))
          accepted.add(connection)
          connections.emit(connection)
        })
      })
      peer.on('error', (error) => errors.emit(fromPeerError(error)))
      peer.on('disconnected', () => {
        if (!closed) {
          errors.emit(new TransportError('network', 'Lost touch with the signaling server.'))
        }
      })

      const listener: Listener = {
        id,
        onConnection: (callback) => connections.add(callback),
        onError: (callback) => errors.add(callback),
        close() {
          if (closed) return
          closed = true
          for (const connection of [...accepted]) connection.close()
          connections.clear()
          errors.clear()
          peer.destroy()
        },
      }
      return listener
    },

    async connect(id, { signal } = {}) {
      const peer = await openPeer(null, getOptions(), signal)
      if (signal?.aborted) {
        peer.destroy()
        throw cancelled()
      }
      return new Promise<Connection>((resolve, reject) => {
        const dc = peer.connect(id, { reliable: true, serialization: 'raw' })
        const fail = (error: TransportError) => {
          cleanup()
          peer.destroy()
          reject(error)
        }
        const onPeerError = (error: PeerError<string>) => fail(fromPeerError(error))
        const onDcError = (error: Error) => fail(new TransportError('other', error.message))
        const onOpen = () => {
          cleanup()
          // Errors from here on are reported by the connection closing.
          peer.on('error', () => {})
          resolve(wrapConnection(dc, () => peer.destroy()))
        }
        const onAbort = () => fail(cancelled())
        const cleanup = () => {
          peer.off('error', onPeerError)
          dc.off('error', onDcError)
          dc.off('open', onOpen)
          signal?.removeEventListener('abort', onAbort)
        }
        signal?.addEventListener('abort', onAbort)
        peer.on('error', onPeerError)
        dc.on('error', onDcError)
        dc.on('open', onOpen)
      })
    },
  }
}
