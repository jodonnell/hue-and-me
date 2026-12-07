import { NET_CONFIG } from './config'
import { encodeMessage } from './protocol'
import type { Connection } from './transport'

/*
 * Spotting a dead link. A WebRTC data channel whose other end crashed, lost its Wi-Fi or went to
 * sleep may stay "open" for a long time (or for good), so each side sends a small `ping` every
 * `pingIntervalMs` and treats any message from the other side as a sign of life. If nothing at
 * all arrives for `linkTimeoutMs`, the link is taken for dead.
 *
 * The timers should be ones a hidden tab doesn't hold back (the session's worker-backed timers),
 * or a hidden tab would ping too rarely and its partner would think it gone.
 */

/** Schedules callbacks; returns a function that cancels. */
export interface HeartbeatTimers {
  setTimeout(callback: () => void, ms: number): () => void
}

export interface HeartbeatOptions {
  connection: Connection
  timers: HeartbeatTimers
  /** The current time in ms. */
  now: () => number
  /** Called once when the link is taken for dead. Default: closes the connection. */
  onTimeout?: () => void
  /** Default `NET_CONFIG.pingIntervalMs`. */
  intervalMs?: number
  /** Default `NET_CONFIG.linkTimeoutMs`. */
  timeoutMs?: number
}

export interface Heartbeat {
  /** Stops pinging and watching. Safe to call more than once. */
  stop(): void
}

const PING = encodeMessage({ t: 'ping' })

/** Pings over `connection` and watches it for silence, until stopped or the connection closes. */
export function startHeartbeat({
  connection,
  timers,
  now,
  onTimeout = () => connection.close(),
  intervalMs = NET_CONFIG.pingIntervalMs,
  timeoutMs = NET_CONFIG.linkTimeoutMs,
}: HeartbeatOptions): Heartbeat {
  let lastHeard = now()
  let cancel: (() => void) | null = null
  let stopped = false

  const stop = () => {
    if (stopped) return
    stopped = true
    cancel?.()
    cancel = null
    stopMessages()
    stopCloses()
  }

  const beat = () => {
    cancel = null
    if (stopped) return
    if (!connection.open) {
      stop()
      return
    }
    if (now() - lastHeard >= timeoutMs) {
      stop()
      onTimeout()
      return
    }
    connection.send(PING)
    // Check again at the next ping, or when the silence would run out if that comes first.
    const wait = Math.min(intervalMs, Math.max(1, timeoutMs - (now() - lastHeard)))
    cancel = timers.setTimeout(beat, wait)
  }

  const stopMessages = connection.onMessage(() => {
    lastHeard = now()
  })
  const stopCloses = connection.onClose(stop)

  if (connection.open) {
    connection.send(PING)
    cancel = timers.setTimeout(beat, Math.min(intervalMs, timeoutMs))
  } else {
    stop()
  }

  return { stop }
}
