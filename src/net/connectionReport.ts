import type { AttemptReport, AttemptStage, ConnectionDiagnostics } from './diagnostics'
import { candidateKey, scrubAddresses } from './scrub'
import type { TransportErrorCode } from './transport'

/*
 * The connection report (see `diagnostics.ts`).
 */

const ATTEMPT_STAGE_LABELS: Record<AttemptStage, string> = {
  broker: 'broker',
  offerAnswer: 'offer/answer',
  ice: 'ICE',
  dataChannel: 'data channel',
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
