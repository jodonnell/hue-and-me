import type { TransportErrorCode } from './transport'

/*
 * Connection diagnostics: what WebRTC tried on each try at connecting, so a failed join can be
 * explained from a short report the player copies and sends, instead of guessed at.
 *
 * Recorded per attempt (a guest's join, or a connection arriving at the host): the ICE servers
 * the peer connection was given, the candidate types gathered on each side, ICE, gathering,
 * signaling and connection state changes with times, candidate errors, the candidate pairs'
 * states and the selected pair, and where it stopped (broker, offer/answer, ICE, data channel).
 *
 * No addresses, ports, ufrags or candidate strings are ever stored: a candidate is reduced to its
 * type and protocols (from fixed lists) as soon as it is seen, so nothing personal can reach the
 * report. Free text from the browser or PeerJS (error messages) is scrubbed of anything that looks
 * like an address before it is kept.
 */

/** Where a try at connecting got to, in order. */
export type AttemptStage =
  /** Registering with the signaling broker (PeerJS server). */
  | 'broker'
  /** Sending the offer through the broker and waiting for the answer. */
  | 'offerAnswer'
  /** ICE: trying candidate pairs until one works. */
  | 'ice'
  /** ICE worked; waiting for the data channel to open. */
  | 'dataChannel'

export type CandidateType = 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown'

/** A candidate with everything that could identify a network removed. */
export interface CandidateInfo {
  type: CandidateType
  /** The candidate's own transport: `udp`, `tcp` or `unknown`. */
  protocol: 'udp' | 'tcp' | 'unknown'
  /** For a relay candidate, how this browser reaches the TURN server (when the browser says). */
  relayProtocol: 'udp' | 'tcp' | 'tls' | null
}

export interface CandidateErrorInfo {
  /** The STUN/TURN error code (e.g. 701: server unreachable, 401: bad credentials). */
  code: number
  /** The STUN/TURN server it came from (scheme, host, port, transport), or '' if none. */
  server: string
  /** The browser's text for it, scrubbed. */
  text: string
  /** How many times it happened. */
  count: number
}

export interface AttemptEvent {
  /** Ms since the attempt started. */
  atMs: number
  text: string
}

export type AttemptOutcome =
  /** Still trying. */
  | 'pending'
  /** The data channel opened (it may have closed since: see `closedAtMs`). */
  | 'open'
  /** It failed. */
  | 'failed'
  /** This side gave up (left, or timed out): see `note`. */
  | 'cancelled'

export interface AttemptReport {
  /** `connect`: this browser joining; `incoming`: a guest's connection arriving at the host. */
  kind: 'connect' | 'incoming'
  /** When it started, in ms since 1970. */
  startedAt: number
  outcome: AttemptOutcome
  /** Where it stopped (failed or cancelled), or `null`. */
  stoppedAt: AttemptStage | null
  /** The transport error code, for a failure. */
  errorCode: TransportErrorCode | null
  /** What went wrong or why it was given up, scrubbed. */
  note: string | null
  /** The ICE server URLs the peer connection was given (no credentials). */
  iceServers: string[]
  /** Local candidates gathered, by `type/protocol` key, with counts. */
  localCandidates: Record<string, number>
  /** Remote candidates received from the other side, by key, with counts. */
  remoteCandidates: Record<string, number>
  candidateErrors: CandidateErrorInfo[]
  /** Candidate pairs by state, from the latest stats sample (`null` before any sample). */
  pairs: Record<string, number> | null
  /** The pair ICE picked, from the latest stats sample. */
  selectedPair: { local: CandidateInfo; remote: CandidateInfo } | null
  /** When the data channel opened, in ms since the start. */
  openedAtMs: number | null
  /** When an open connection closed, in ms since the start. */
  closedAtMs: number | null
  events: AttemptEvent[]
  /** Events dropped once `events` was full. */
  droppedEvents: number
}

/** Everything a transport recorded, for the report. */
export interface ConnectionDiagnostics {
  /**
   * `peerjs`: WebRTC through a broker; `tabs`: two tabs of one browser; `memory`: tests;
   * `unknown`: a transport that records nothing.
   */
  transport: 'peerjs' | 'tabs' | 'memory' | 'unknown'
  /** The signaling broker (`host:port/path`), or `null` without one. */
  broker: string | null
  /** The ICE servers configured (URLs only), or the defaults' label. */
  iceServers: string[]
  /** The broker link as the host saw it (registered, lost, back), with times. */
  brokerEvents: AttemptEvent[]
  /** The latest attempts, oldest first (at most `NET_CONFIG.diagnosticsMaxAttempts`). */
  attempts: AttemptReport[]
}

// Recording, scrubbing and the report live in their own files; these are the parts other
// modules use.
export { candidateInfo, iceServerLabel, iceServerUrls, scrubText } from './scrub'
export {
  createDiagnosticsLog,
  recordAttempts,
  type AttemptRecorder,
  type DiagnosticsLog,
  type WatchedPeerConnection,
} from './attemptRecorder'
export {
  NO_DIAGNOSTICS,
  currentBrowser,
  describeBrowser,
  formatConnectionReport,
  type ReportContext,
} from './connectionReport'
