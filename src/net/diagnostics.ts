import { NET_CONFIG } from './config'
import { toTransportError, type Transport, type TransportErrorCode } from './transport'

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

export const ATTEMPT_STAGE_LABELS: Record<AttemptStage, string> = {
  broker: 'broker',
  offerAnswer: 'offer/answer',
  ice: 'ICE',
  dataChannel: 'data channel',
}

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

// Scrubbing: nothing that could be an address leaves this module.

// SDP lines that carry addresses or ICE credentials, scrubbed whole.
const SDP_LINE = /\b(?:a=(?:ice-ufrag|ice-pwd|fingerprint|rtcp|remote-candidates)|c=IN)\b[^\n]*/gi
const CANDIDATE_LINE = /(?:a=)?candidate:[^\n]*/gi
// Bracketed IPv6 (with an optional %zone and :port), e.g. [fe80::1%en0]:5678.
const IPV6_BRACKETED = /\[[0-9a-f:.]*:[0-9a-f:.]*(?:%[\w.-]+)?\](?::\d{1,5})?/gi
// IPv4 with an optional :port.
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?\b/g
// IPv6: the full form (eight groups), or any run of hex groups with a '::' in it; then any %zone.
const IPV6 =
  /(?:\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b|(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?)(?:%[\w.-]+)?/gi
// mDNS host names (browsers hide local addresses behind `<uuid>.local`), and any other .local name.
const MDNS = /\b[\w-]+\.local\b/gi
// ICE credentials in any form: `ufrag X`, `ufrag=X`, `ice-ufrag:X`, `pwd: Y`.
const UFRAG = /\b(?:ice-)?(ufrag|pwd)[\s:=]+\S+/gi

/** Removes anything that looks like an address, a candidate line or a ufrag from `text`. */
export function scrubText(text: string): string {
  return scrubAddresses(text).slice(0, NET_CONFIG.diagnosticsMaxTextChars)
}

function scrubAddresses(text: string): string {
  return text
    .replace(SDP_LINE, '[sdp]')
    .replace(CANDIDATE_LINE, '[candidate]')
    .replace(UFRAG, '$1 [hidden]')
    .replace(MDNS, '[address]')
    .replace(IPV6_BRACKETED, '[address]')
    .replace(IPV4, '[address]')
    .replace(IPV6, '[address]')
}

/**
 * A STUN/TURN URL reduced to scheme, host, port and transport. Any `user[:password]@` before the
 * host is dropped; anything else that doesn't fit the pattern exactly is not shown at all.
 */
export function iceServerLabel(url: unknown): string {
  if (typeof url !== 'string') return ''
  const match =
    /^(stuns?|turns?):(?:[^@/?#\s]*@)?([A-Za-z0-9.-]+|\[[0-9a-fA-F:]+\])(:\d{1,5})?(\?transport=(?:udp|tcp))?$/i.exec(
      url.trim()
    )
  return match
    ? `${match[1].toLowerCase()}:${match[2]}${match[3] ?? ''}${match[4] ?? ''}`
    : '(unreadable url)'
}

/** The URLs of a list of ICE servers, without usernames or credentials. */
export function iceServerUrls(servers: readonly RTCIceServer[] | null | undefined): string[] {
  const urls: string[] = []
  for (const server of servers ?? []) {
    if (!server || !server.urls) continue
    const list = Array.isArray(server.urls) ? server.urls : [server.urls]
    for (const url of list) urls.push(iceServerLabel(url))
  }
  return urls
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value.toLowerCase())
    ? (value.toLowerCase() as T)
    : null
}

const CANDIDATE_TYPES = ['host', 'srflx', 'prflx', 'relay'] as const
const PROTOCOLS = ['udp', 'tcp'] as const
const RELAY_PROTOCOLS = ['udp', 'tcp', 'tls'] as const

/**
 * The type and protocols of a candidate: an `RTCIceCandidate`, the plain object PeerJS sends
 * through the broker (`{ candidate: 'candidate:… typ srflx …' }`), or a stats entry. Only values
 * from fixed lists are kept, so a hostile remote candidate can't smuggle text into the report.
 */
export function candidateInfo(candidate: unknown): CandidateInfo {
  const c = (typeof candidate === 'object' && candidate !== null ? candidate : {}) as Record<
    string,
    unknown
  >
  // Stats entries name it `candidateType` (their `type` is e.g. 'local-candidate').
  let type = oneOf(c.candidateType, CANDIDATE_TYPES) ?? oneOf(c.type, CANDIDATE_TYPES)
  let protocol = oneOf(c.protocol, PROTOCOLS)
  const line = typeof c.candidate === 'string' ? c.candidate : ''
  if (line) {
    // candidate:<foundation> <component> <protocol> <priority> <address> <port> typ <type> …
    const fields = line.replace(/^a=/, '').split(/\s+/)
    protocol ??= oneOf(fields[2], PROTOCOLS)
    const typ = fields.indexOf('typ')
    if (typ >= 0) type ??= oneOf(fields[typ + 1], CANDIDATE_TYPES)
  }
  const resolvedType = type ?? 'unknown'
  return {
    type: resolvedType,
    protocol: protocol ?? 'unknown',
    relayProtocol: resolvedType === 'relay' ? oneOf(c.relayProtocol, RELAY_PROTOCOLS) : null,
  }
}

/** `relay/udp via tcp`, `srflx/udp`, …: how candidates are counted and shown. */
export function candidateKey(info: CandidateInfo): string {
  return `${info.type}/${info.protocol}${info.relayProtocol ? ` via ${info.relayProtocol}` : ''}`
}

/** A browser state name, kept only if it is a plain word (it always is). */
function stateWord(value: unknown): string {
  return typeof value === 'string' && /^[a-z-]{1,24}$/.test(value) ? value : 'unknown'
}

/** The parts of an `RTCPeerConnection` the diagnostics read (tests pass a fake). */
export interface WatchedPeerConnection {
  readonly iceConnectionState: string
  readonly iceGatheringState: string
  readonly connectionState?: string
  readonly signalingState: string
  addEventListener(type: string, listener: (event: Event) => void): void
  removeEventListener(type: string, listener: (event: Event) => void): void
  addIceCandidate(candidate?: unknown): Promise<void>
  getStats(): Promise<{ forEach(callback: (value: unknown) => void): void }>
  getConfiguration?(): { iceServers?: RTCIceServer[] }
}

/** Records one attempt. Methods are safe to call in any order and after it is over. */
export interface AttemptRecorder {
  /** Adds a line to the timeline (fixed text from our code only, never data from outside). */
  event(text: string): void
  /**
   * The broker registered this browser (the attempt is past the broker stage). `text` is the
   * timeline line (transports without a broker say so).
   */
  brokerOpen(text?: string): void
  /** Starts watching the attempt's peer connection. */
  watch(pc: WatchedPeerConnection): void
  /** The data channel opened. */
  open(): void
  /** It failed with this error. */
  fail(code: TransportErrorCode, message: string): void
  /** This side gave up on it (`reason`: e.g. "timed out", "left"). */
  cancel(reason: string): void
  /** An open connection closed. */
  closed(): void
  /**
   * Takes a stats sample now (also done every `diagnosticsStatsIntervalMs` while trying, for at
   * most `connectTimeoutMs`).
   */
  sample(): Promise<void>
  /** Stops all watching and sampling (the log forgot this attempt). */
  dispose(): void
  report(): AttemptReport
}

export interface DiagnosticsLog {
  /** Starts recording an attempt; the oldest is forgotten past the cap. */
  startAttempt(kind: AttemptReport['kind']): AttemptRecorder
  /** A broker event (host): registered, lost, back. */
  brokerEvent(text: string): void
  snapshot(): ConnectionDiagnostics
}

export interface DiagnosticsLogOptions {
  transport: ConnectionDiagnostics['transport']
  broker?: string | null
  iceServers?: string[]
  /** Ms since 1970. Default `Date.now`. */
  now?: () => number
  /** Timers for the periodic stats sample. Default: the global ones. */
  setInterval?: (callback: () => void, ms: number) => unknown
  clearInterval?: (handle: unknown) => void
}

export function createDiagnosticsLog({
  transport,
  broker = null,
  iceServers = [],
  now = Date.now,
  setInterval: startInterval = (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: stopInterval = (handle) =>
    globalThis.clearInterval(handle as ReturnType<typeof globalThis.setInterval>),
}: DiagnosticsLogOptions): DiagnosticsLog {
  const attempts: AttemptRecorder[] = []
  const brokerEvents: AttemptEvent[] = []
  const startedAt = now()

  return {
    startAttempt(kind) {
      const recorder = createAttemptRecorder(kind, now, startInterval, stopInterval)
      attempts.push(recorder)
      while (attempts.length > NET_CONFIG.diagnosticsMaxAttempts) attempts.shift()?.dispose()
      return recorder
    },
    brokerEvent(text) {
      if (brokerEvents.length >= NET_CONFIG.diagnosticsMaxEvents) brokerEvents.shift()
      brokerEvents.push({ atMs: now() - startedAt, text })
    },
    snapshot: () => ({
      transport,
      broker,
      iceServers: [...iceServers],
      brokerEvents: [...brokerEvents],
      attempts: attempts.map((a) => a.report()),
    }),
  }
}

function createAttemptRecorder(
  kind: AttemptReport['kind'],
  now: () => number,
  startInterval: (callback: () => void, ms: number) => unknown,
  stopInterval: (handle: unknown) => void
): AttemptRecorder {
  const startedAt = now()
  const state: AttemptReport = {
    kind,
    startedAt,
    outcome: 'pending',
    stoppedAt: null,
    errorCode: null,
    note: null,
    iceServers: [],
    localCandidates: {},
    remoteCandidates: {},
    candidateErrors: [],
    pairs: null,
    selectedPair: null,
    openedAtMs: null,
    closedAtMs: null,
    events: [],
    droppedEvents: 0,
  }
  // An incoming connection is already past the broker: the offer came through it.
  let brokerUp = kind === 'incoming'
  /** An offer and answer were both applied (signaling went back to 'stable'). */
  let negotiated = false
  let iceConnected = false
  let pc: WatchedPeerConnection | null = null
  let unwatch: (() => void) | null = null
  let sampler: unknown = null

  const elapsed = () => now() - startedAt
  const event = (text: string) => {
    if (state.events.length >= NET_CONFIG.diagnosticsMaxEvents) {
      state.droppedEvents++
      return
    }
    state.events.push({ atMs: elapsed(), text })
  }
  const count = (into: Record<string, number>, info: CandidateInfo) => {
    const key = candidateKey(info)
    into[key] = (into[key] ?? 0) + 1
  }
  const stage = (): AttemptStage | null => {
    if (!brokerUp) return 'broker'
    if (!negotiated) return 'offerAnswer'
    if (!iceConnected) return 'ice'
    if (state.openedAtMs === null) return 'dataChannel'
    return null
  }
  const stopSampling = () => {
    if (sampler !== null) stopInterval(sampler)
    sampler = null
  }
  /** Removes our listeners from the peer connection, if it lets us. */
  const stopWatching = () => {
    const remove = unwatch
    unwatch = null
    try {
      remove?.()
    } catch {
      // A peer connection without removeEventListener: nothing was added either.
    }
  }
  /** Stops listening to the peer connection (after one last stats sample). */
  const finish = () => {
    stopSampling()
    const last = recorder.sample()
    void last.finally(() => {
      stopWatching()
    })
  }

  /** Listens to the peer connection's events and counts remote candidates (see `watch`). */
  const watchConnection = (connection: WatchedPeerConnection) => {
    pc = connection
    try {
      state.iceServers = iceServerUrls(connection.getConfiguration?.().iceServers)
    } catch {
      state.iceServers = []
    }
    const listeners: [string, (event: Event) => void][] = [
      [
        'icecandidate',
        (e) => {
          const candidate = (e as RTCPeerConnectionIceEvent).candidate
          if (!candidate || !candidate.candidate) {
            event('gathering: last local candidate')
            return
          }
          count(state.localCandidates, candidateInfo(candidate))
        },
      ],
      [
        'icegatheringstatechange',
        () => event(`gathering: ${stateWord(connection.iceGatheringState)}`),
      ],
      [
        'signalingstatechange',
        () => {
          const signaling = stateWord(connection.signalingState)
          if (signaling === 'stable') negotiated = true
          event(`signaling: ${signaling}`)
        },
      ],
      [
        'iceconnectionstatechange',
        () => {
          const ice = stateWord(connection.iceConnectionState)
          if (ice === 'connected' || ice === 'completed') iceConnected = true
          event(`ICE: ${ice}`)
          void recorder.sample()
        },
      ],
      [
        'connectionstatechange',
        () => {
          const link = stateWord(connection.connectionState)
          if (link === 'connected') iceConnected = true
          event(`connection: ${link}`)
        },
      ],
      [
        'icecandidateerror',
        (e) => {
          const error = e as RTCPeerConnectionIceErrorEvent
          const code = typeof error.errorCode === 'number' ? error.errorCode : 0
          const server = error.url ? iceServerLabel(error.url) : ''
          const text = scrubText(typeof error.errorText === 'string' ? error.errorText : '')
          const known = state.candidateErrors.find(
            (c) => c.code === code && c.server === server && c.text === text
          )
          if (known) known.count++
          else if (state.candidateErrors.length < NET_CONFIG.diagnosticsMaxEvents) {
            state.candidateErrors.push({ code, server, text, count: 1 })
          }
        },
      ],
    ]
    unwatch = () => {
      for (const [type, listener] of listeners) connection.removeEventListener(type, listener)
    }
    for (const [type, listener] of listeners) connection.addEventListener(type, listener)
    // PeerJS adds the candidates the other side sends with `addIceCandidate`: count them on
    // the way through (this instance only), keeping just their type.
    const addIceCandidate: unknown = connection.addIceCandidate
    if (typeof addIceCandidate === 'function') {
      const counting = function (this: unknown, candidate?: unknown) {
        if (candidate && (candidate as { candidate?: unknown }).candidate) {
          count(state.remoteCandidates, candidateInfo(candidate))
        }
        return (addIceCandidate as (c?: unknown) => Promise<void>).call(connection, candidate)
      }
      Object.defineProperty(connection, 'addIceCandidate', {
        value: counting,
        configurable: true,
        writable: true,
      })
    }
    if (state.outcome === 'pending') {
      // Sample while trying, but not for ever: a guest gives up after `connectTimeoutMs` anyway.
      let samplesLeft = Math.ceil(
        NET_CONFIG.connectTimeoutMs / NET_CONFIG.diagnosticsStatsIntervalMs
      )
      sampler = startInterval(() => {
        if (--samplesLeft <= 0) stopSampling()
        void recorder.sample()
      }, NET_CONFIG.diagnosticsStatsIntervalMs)
    }
  }

  const recorder: AttemptRecorder = {
    event,
    brokerOpen(text = 'broker: registered') {
      if (brokerUp) return
      brokerUp = true
      event(text)
    },
    watch(connection) {
      if (pc || state.outcome === 'failed' || state.outcome === 'cancelled') return
      // Diagnostics must never break a connection: if the peer connection isn't what we expect,
      // record what we can and carry on.
      try {
        watchConnection(connection)
      } catch {
        stopWatching()
        stopSampling()
        event('diagnostics: could not watch this connection')
      }
    },
    open() {
      if (state.outcome !== 'pending') return
      // A channel only opens over a working ICE link.
      brokerUp = negotiated = iceConnected = true
      state.outcome = 'open'
      state.openedAtMs = elapsed()
      event('data channel: open')
      stopSampling()
      void recorder.sample()
    },
    fail(code, message) {
      if (state.outcome !== 'pending') return
      state.outcome = 'failed'
      state.stoppedAt = stage()
      state.errorCode = code
      state.note = scrubText(message)
      event(`failed: ${code}`)
      finish()
    },
    cancel(reason) {
      if (state.outcome !== 'pending') return
      state.outcome = 'cancelled'
      state.stoppedAt = stage()
      state.note = scrubText(reason)
      event(`gave up: ${state.note}`)
      finish()
    },
    closed() {
      if (state.outcome !== 'open' || state.closedAtMs !== null) return
      state.closedAtMs = elapsed()
      event('data channel: closed')
      finish()
    },
    dispose() {
      stopSampling()
      stopWatching()
    },
    async sample() {
      const connection = pc
      if (!connection) return
      let stats: Awaited<ReturnType<WatchedPeerConnection['getStats']>>
      try {
        stats = await connection.getStats()
      } catch {
        return
      }
      const byId = new Map<string, Record<string, unknown>>()
      const pairs: Record<string, unknown>[] = []
      let selectedId: string | null = null
      stats.forEach((value) => {
        if (typeof value !== 'object' || value === null) return
        const entry = value as Record<string, unknown>
        if (typeof entry.id === 'string') byId.set(entry.id, entry)
        if (entry.type === 'candidate-pair') pairs.push(entry)
        if (entry.type === 'transport' && typeof entry.selectedCandidatePairId === 'string') {
          selectedId = entry.selectedCandidatePairId
        }
      })
      const counts: Record<string, number> = {}
      for (const pair of pairs) {
        const pairState = stateWord(pair.state)
        counts[pairState] = (counts[pairState] ?? 0) + 1
      }
      // Chrome names the pair on the transport; Firefox marks it `selected`.
      const selected =
        (selectedId !== null ? byId.get(selectedId) : undefined) ??
        pairs.find((p) => p.selected === true) ??
        null
      state.pairs = counts
      if (selected) {
        const local = byId.get(String(selected.localCandidateId))
        const remote = byId.get(String(selected.remoteCandidateId))
        if (local && remote) {
          state.selectedPair = { local: candidateInfo(local), remote: candidateInfo(remote) }
        }
      }
    },
    report: () => ({
      ...state,
      iceServers: [...state.iceServers],
      localCandidates: { ...state.localCandidates },
      remoteCandidates: { ...state.remoteCandidates },
      candidateErrors: state.candidateErrors.map((c) => ({ ...c })),
      pairs: state.pairs && { ...state.pairs },
      selectedPair: state.selectedPair && {
        local: { ...state.selectedPair.local },
        remote: { ...state.selectedPair.remote },
      },
      events: state.events.map((e) => ({ ...e })),
    }),
  }
  return recorder
}

/**
 * Adds diagnostics to a transport without WebRTC underneath (same-browser tabs, the in-memory
 * fake): each connect and each incoming connection is an attempt with no candidates, which opens
 * or fails as the transport says.
 */
export function recordAttempts<T extends Transport>(
  transport: T,
  kind: 'tabs' | 'memory',
  now: () => number = Date.now
): T {
  const log = createDiagnosticsLog({ transport: kind, now })
  const noBroker = kind === 'tabs' ? 'no broker: asking the other tab' : 'no broker: in memory'
  return {
    ...transport,
    diagnostics: () => log.snapshot(),
    async listen(id) {
      const listener = await transport.listen(id)
      log.brokerEvent('listening')
      listener.onConnection((connection) => {
        const attempt = log.startAttempt('incoming')
        attempt.open()
        connection.onClose(() => attempt.closed())
      })
      return listener
    },
    async connect(id, options) {
      const attempt = log.startAttempt('connect')
      attempt.brokerOpen(noBroker)
      try {
        const connection = await transport.connect(id, options)
        attempt.open()
        connection.onClose(() => attempt.closed())
        return connection
      } catch (error) {
        const failure = toTransportError(error)
        const signal = options?.signal
        if (signal?.aborted) {
          attempt.cancel(typeof signal.reason === 'string' ? signal.reason : 'cancelled')
        } else attempt.fail(failure.code, failure.message)
        throw error
      }
    },
  }
}

// The report: short plain text a player can paste into a message.

/** What the report says about where it came from, besides the transport's diagnostics. */
export interface ReportContext {
  build: string
  protocol: number
  /** E.g. "Chrome 131 on macOS" (see `describeBrowser`). */
  browser: string
  role: 'host' | 'guest'
  roomCode: string | null
  /** The room's phase, e.g. "lobby" or "ended". */
  phase: string
  /** Why the room couldn't be opened or reached, if that's how it ended. */
  connectError: TransportErrorCode | null
  /** When the report was made, in ms since 1970. */
  generatedAt: number
}

const TRANSPORT_LABELS: Record<ConnectionDiagnostics['transport'], string> = {
  peerjs: 'PeerJS (WebRTC)',
  tabs: 'same-browser tabs (BroadcastChannel)',
  memory: 'in-memory (tests)',
  unknown: 'unknown (records no details)',
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`
}

function counts(record: Record<string, number>): string {
  const entries = Object.entries(record)
  if (entries.length === 0) return 'none'
  return entries
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, n]) => `${n} ${key}`)
    .join(', ')
}

function utc(ms: number): string {
  const date = new Date(ms)
  return Number.isNaN(date.getTime()) ? '?' : date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

function describeAttempt(attempt: AttemptReport, index: number): string[] {
  const kind = attempt.kind === 'connect' ? 'join' : 'incoming guest'
  let outcome: string
  if (attempt.outcome === 'open') {
    outcome = `opened after ${seconds(attempt.openedAtMs ?? 0)}`
    if (attempt.closedAtMs !== null) outcome += `, closed at ${seconds(attempt.closedAtMs)}`
  } else if (attempt.outcome === 'failed') {
    const where = attempt.stoppedAt ? ATTEMPT_STAGE_LABELS[attempt.stoppedAt] : 'unknown stage'
    outcome = `failed at ${where} (${attempt.errorCode ?? 'other'}: ${attempt.note ?? ''})`
  } else if (attempt.outcome === 'cancelled') {
    const where = attempt.stoppedAt ? ATTEMPT_STAGE_LABELS[attempt.stoppedAt] : 'unknown stage'
    outcome = `given up at ${where} (${attempt.note ?? ''})`
  } else {
    outcome = 'still trying'
  }
  const lines = [`Attempt ${index + 1} (${kind}, started ${utc(attempt.startedAt)}): ${outcome}`]
  lines.push(
    `  ICE servers: ${attempt.iceServers.length ? attempt.iceServers.join(', ') : 'unknown'}`
  )
  lines.push(`  Local candidates: ${counts(attempt.localCandidates)}`)
  lines.push(`  Remote candidates: ${counts(attempt.remoteCandidates)}`)
  if (attempt.candidateErrors.length > 0) {
    const errors = attempt.candidateErrors.map(
      (c) =>
        `${c.code}${c.server ? ` ${c.server}` : ''}${c.text ? ` "${c.text}"` : ''}` +
        (c.count > 1 ? ` x${c.count}` : '')
    )
    lines.push(`  Candidate errors: ${errors.join('; ')}`)
  }
  lines.push(`  Candidate pairs: ${attempt.pairs ? counts(attempt.pairs) : 'no sample'}`)
  const gathered = Object.keys(attempt.localCandidates)
  if (gathered.length > 0 && !gathered.some((key) => key.startsWith('relay/'))) {
    // The most useful single fact when two networks can't link directly.
    lines.push('  Note: no relay (TURN) candidates here, so no fallback if a direct link fails')
  }
  const pair = attempt.selectedPair
  lines.push(
    `  Selected pair: ${pair ? `${candidateKey(pair.local)} -> ${candidateKey(pair.remote)}` : 'none'}`
  )
  lines.push('  Timeline:')
  for (const e of attempt.events) lines.push(`    +${seconds(e.atMs)} ${e.text}`)
  if (attempt.droppedEvents > 0) lines.push(`    (${attempt.droppedEvents} later events left out)`)
  return lines
}

/** What a transport without `diagnostics` reports. */
export const NO_DIAGNOSTICS: ConnectionDiagnostics = {
  transport: 'unknown',
  broker: null,
  iceServers: [],
  brokerEvents: [],
  attempts: [],
}

/** The plain-text report behind "Copy connection details". Holds no addresses. */
export function formatConnectionReport(
  diagnostics: ConnectionDiagnostics,
  context: ReportContext
): string {
  const lines = [
    'Hue And Me connection details',
    `Made: ${utc(context.generatedAt)}`,
    `Build: ${context.build} (protocol ${context.protocol})`,
    `Browser: ${context.browser}`,
    `Role: ${context.role}, room ${context.roomCode ?? '(none yet)'}, ${context.phase}` +
      (context.connectError ? ` (${context.connectError})` : ''),
    `Transport: ${TRANSPORT_LABELS[diagnostics.transport]}` +
      (diagnostics.broker ? `, broker ${diagnostics.broker}` : ''),
    `ICE servers: ${diagnostics.iceServers.length ? diagnostics.iceServers.join(', ') : 'none'}`,
  ]
  if (diagnostics.brokerEvents.length > 0) {
    lines.push('Broker:')
    for (const e of diagnostics.brokerEvents) lines.push(`  +${seconds(e.atMs)} ${e.text}`)
  }
  if (diagnostics.attempts.length === 0) {
    lines.push(context.role === 'host' ? 'No guest has tried to connect yet.' : 'No attempts yet.')
  }
  diagnostics.attempts.forEach((attempt, i) => lines.push(...describeAttempt(attempt, i)))
  // Belt and braces: everything above is built from fixed lists and scrubbed text already.
  return lines.map(scrubAddresses).join('\n')
}

/** "Chrome 131 on macOS", from a user agent string: browser, major version and OS only. */
export function describeBrowser(userAgent: string | null | undefined): string {
  const ua = userAgent ?? ''
  if (!ua) return 'unknown browser'
  const version = (pattern: RegExp) => pattern.exec(ua)?.[1] ?? '?'
  let browser: string
  if (/Edg\//.test(ua)) browser = `Edge ${version(/Edg\/(\d+)/)}`
  else if (/OPR\//.test(ua)) browser = `Opera ${version(/OPR\/(\d+)/)}`
  else if (/Firefox\//.test(ua)) browser = `Firefox ${version(/Firefox\/(\d+)/)}`
  else if (/CriOS\//.test(ua)) browser = `Chrome ${version(/CriOS\/(\d+)/)}`
  else if (/Chrome\//.test(ua)) browser = `Chrome ${version(/Chrome\/(\d+)/)}`
  else if (/Safari\//.test(ua)) browser = `Safari ${version(/Version\/(\d+)/)}`
  else browser = 'other browser'
  let os: string
  if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS'
  else if (/Android/.test(ua)) os = 'Android'
  else if (/CrOS/.test(ua)) os = 'ChromeOS'
  else if (/Windows/.test(ua)) os = 'Windows'
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS'
  else if (/Linux/.test(ua)) os = 'Linux'
  else os = 'other OS'
  return `${browser} on ${os}`
}

/** This browser, described by `describeBrowser` (or "unknown browser" outside one). */
export function currentBrowser(): string {
  return describeBrowser(typeof navigator === 'undefined' ? null : navigator.userAgent)
}
