import type { ConnectionDiagnostics } from './diagnostics'

/*
 * The transport: how two browsers reach each other and exchange messages. The session layer
 * talks only to these interfaces; `createPeerTransport` implements them over PeerJS (WebRTC data
 * channels) and `createFakeNetwork` in memory for tests.
 *
 * Messages are strings, delivered reliably and in order on each connection. Whatever arrives is
 * untrusted: receivers get `unknown` and decode it with `src/net/protocol.ts`.
 */

/** Removes a listener. */
export type Unsubscribe = () => void

/** Why the transport couldn't listen or connect. */
export type TransportErrorCode =
  /** Another peer already holds the id (e.g. a room with this code is open). */
  | 'idTaken'
  /** No peer is listening on the id the guest tried to reach. */
  | 'peerUnavailable'
  /** The signaling broker couldn't be reached, or the network dropped. */
  | 'network'
  /** The broker refused us (bad API key, no TLS where it was asked for, ...): a settings problem. */
  | 'server'
  /**
   * The broker introduced the two browsers but they couldn't open a direct link (WebRTC's ICE
   * negotiation failed): usually networks that block peer-to-peer traffic, with no TURN relay.
   */
  | 'negotiationFailed'
  /** This browser lacks WebRTC data channels. */
  | 'unsupported'
  /** Anything else (bad id, a WebRTC failure, ...). */
  | 'other'

export class TransportError extends Error {
  readonly code: TransportErrorCode

  constructor(code: TransportErrorCode, message: string) {
    super(message)
    this.name = 'TransportError'
    this.code = code
  }
}

/** Why a connection closed, as far as this side knows. */
export type CloseReason =
  /** This side called `close()`. */
  | 'local'
  /** The other side closed it, or the link was lost. */
  | 'remote'

/** One open, reliable, ordered link to another peer. */
export interface Connection {
  /** The other peer's id. */
  readonly remoteId: string
  /** True until the connection closes; then it stays false for good. */
  readonly open: boolean
  /**
   * Bytes (roughly: UTF-16 characters for the fake) sent but not yet handed to the network, so a
   * sender can skip messages that would only add to a backlog. 0 once closed.
   */
  readonly bufferedAmount: number
  /** Sends one message. Ignored once the connection has closed. */
  send(message: string): void
  /** Calls `listener` with each message received. Data is untrusted and may not even be a string. */
  onMessage(listener: (data: unknown) => void): Unsubscribe
  /** Calls `listener` once when the connection closes (either side, or a lost link). */
  onClose(listener: (reason: CloseReason) => void): Unsubscribe
  /** Closes the connection. Safe to call more than once. */
  close(): void
}

/** A peer registered under a fixed id, accepting incoming connections (the host). */
export interface Listener {
  readonly id: string
  /** Calls `listener` with each new incoming connection, once it's open. */
  onConnection(listener: (connection: Connection) => void): Unsubscribe
  /** Calls `listener` with problems after listening started (e.g. the broker dropped). */
  onError(listener: (error: TransportError) => void): Unsubscribe
  /**
   * Calls `listener` when the link to the signaling broker drops (`false`) and when it is back
   * (`true`). Connections already accepted stay open meanwhile, but nobody new can reach this
   * listener until it is back. The listener keeps trying to get back by itself under the same id.
   */
  onBrokerChange(listener: (connected: boolean) => void): Unsubscribe
  /** Stops listening and closes every connection it accepted. Safe to call more than once. */
  close(): void
}

export interface Transport {
  /** Registers `id` and starts accepting connections. Rejects with a `TransportError`. */
  listen(id: string): Promise<Listener>
  /**
   * Connects to the peer listening on `id`. Rejects with a `TransportError`; aborting `signal`
   * gives up (and closes the connection if it opens later).
   */
  connect(id: string, options?: { signal?: AbortSignal }): Promise<Connection>
  /**
   * What this transport recorded about its latest tries at connecting (incoming ones too), for
   * "Copy connection details". Plain data with no addresses in it. Optional, so a stand-in
   * transport in a test needn't have it.
   */
  diagnostics?(): ConnectionDiagnostics
}

/** A `TransportError` for anything thrown, keeping its code if it already has one. */
export function toTransportError(error: unknown): TransportError {
  if (error instanceof TransportError) return error
  const message = error instanceof Error ? error.message : String(error)
  return new TransportError('other', message)
}
