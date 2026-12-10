import { NET_CONFIG } from './config'
import type {
  AttemptEvent,
  AttemptReport,
  AttemptStage,
  CandidateInfo,
  ConnectionDiagnostics,
} from './diagnostics'
import { candidateInfo, candidateKey, iceServerLabel, iceServerUrls, scrubText } from './scrub'
import { toTransportError, type Transport, type TransportErrorCode } from './transport'

/*
 * Recording the connection diagnostics (see `diagnostics.ts`): each try at connecting, as it goes.
 */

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
