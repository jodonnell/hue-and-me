import { NET_CONFIG } from '@/src/net'
import {
  CONFIG,
  describePingTarget,
  pingTargetFor,
  pingTargetProblem,
  quickMessageTarget,
  signalValid,
  type Config,
  type GameState,
  type PingTarget,
  type PlayerId,
  type ProductId,
  type QuickMessageId,
  type Signal,
} from '@/src/sim'

/*
 * Pings and quick messages in a running game (the UI spec's cooperation tools). They are
 * communication, not game state: they never go through the sim, snapshots or saves. Each side
 * keeps its own board of what's been said lately; a player's own signal goes on their board at
 * once (their confirmation) and to the partner as a `signal` message, which the host checks
 * (known kind, the target exists, the guest's rate limit) before putting it on its board. The
 * screen lists the board as text and the renderer draws a marker for each ping, fading out.
 */

/** How pings and quick messages show on screen (display only; the rate limit is `NET_CONFIG`'s). */
export const SIGNAL_CONFIG = {
  /** How long a ping or quick message stays on screen (marker and text), in ms. */
  showMs: 6000,
  /** The last part of `showMs` over which a ping's marker fades out, in ms. */
  fadeMs: 1500,
  /** Most pings and quick messages listed on screen at once (the oldest go first). */
  maxShown: 6,
  /** How long "Slow down" stays up after a ping or message was refused, in ms. */
  noteMs: 2500,
} as const

/** What the player asked to send (the game works out the target from its own state). */
export type SignalRequest =
  /** The ping key: whatever the player is focused on or facing, else their spot. */
  | { kind: 'ping' }
  /** An order ticket, from the order list. */
  | { kind: 'pingOrder'; orderNumber: number }
  /** A stock warning, from the stock warnings. */
  | { kind: 'pingShortage'; product: ProductId }
  /** A quick message (pointing at whatever makes sense for it, see `quickMessageTarget`). */
  | { kind: 'message'; message: QuickMessageId }

/** One ping or quick message on a board. */
export interface SignalEntry {
  /** Unique on this board (not shared with the partner's). */
  id: number
  from: PlayerId
  /** This browser's player sent it. */
  self: boolean
  signal: Signal
  /** What its target is called ("the shaker"), as of when it arrived, or `null` with none. */
  subject: string | null
  /** When it arrived, on this board's clock (ms). */
  at: number
}

/** What the screen lists: the latest signals (oldest first), and why the last one was refused. */
export interface SignalFeed {
  entries: readonly SignalEntry[]
  note: string | null
}

/**
 * A ping's marker for the renderer. Structurally the same as `PingMarker` in
 * `src/render/pingViews.ts` (session can't import render).
 */
export interface PingMarkerView {
  id: number
  from: PlayerId
  self: boolean
  target: PingTarget
  /** The quick message it came with, or `null` for a ping. */
  message: QuickMessageId | null
  /** 1 while fresh, down to 0 as it fades out. */
  alpha: number
}

export interface SignalBoard {
  getFeed(): SignalFeed
  subscribe(listener: () => void): () => void
  /** Markers for the pings (and messages with a target) still showing, oldest first. */
  markers(): PingMarkerView[]
  /** Forgets signals and the note once their time is up. The screen calls it now and then. */
  prune(): void
}

/** A sliding-window limit: at most `limit` events within any `windowMs`. */
export interface RateLimiter {
  /** Counts an event at `now` and says whether it's allowed (refused events don't count). */
  allow(now: number): boolean
  reset(): void
}

export function createRateLimiter(limit: number, windowMs: number): RateLimiter {
  let times: number[] = []
  return {
    allow(now) {
      times = times.filter((t) => now - t < windowMs)
      if (times.length >= limit) return false
      times.push(now)
      return true
    },
    reset() {
      times = []
    },
  }
}

/** What a request sends from `state`, or `null` when there's nothing to send (a closed order). */
export function signalFromRequest(
  state: GameState,
  playerId: PlayerId,
  request: SignalRequest,
  config: Config = CONFIG
): Signal | null {
  switch (request.kind) {
    case 'ping': {
      const target = pingTargetFor(state, playerId, config)
      return target && { kind: 'ping', target }
    }
    case 'pingOrder':
    case 'pingShortage': {
      const target: PingTarget =
        request.kind === 'pingOrder'
          ? { kind: 'order', orderNumber: request.orderNumber }
          : { kind: 'shortage', product: request.product }
      return pingTargetProblem(state, target) === null ? { kind: 'ping', target } : null
    }
    case 'message':
      return {
        kind: 'message',
        message: request.message,
        target: quickMessageTarget(state, playerId, request.message, config),
      }
  }
}

/** Shown to the sender when their rate limit refuses a signal. */
export const SIGNAL_LIMIT_NOTE = 'Slow down: too many pings and messages. Wait a moment.'

export interface SignalChannelOptions {
  selfId: PlayerId
  /** The board's clock, in ms. */
  now: () => number
  config?: Config
}

/** A game's board, with the sending and receiving rules. */
export interface SignalChannel {
  readonly board: SignalBoard
  /**
   * This player's request, worked out against `state`: refused (with the note) past the rate
   * limit; otherwise put on the board and returned, for the game to send to the partner.
   */
  send(request: SignalRequest, state: GameState): Signal | null
  /**
   * A signal from the partner. With `check`, it must be valid in `state` (the host checking the
   * guest) and within the partner's rate limit (a little looser than the sender's own, see
   * `signalHostSlackMs`); without, it's taken as it is (the guest trusting the host).
   */
  receive(signal: Signal, state: GameState, check: boolean): boolean
}

export function createSignalChannel({
  selfId,
  now,
  config = CONFIG,
}: SignalChannelOptions): SignalChannel {
  const partnerId: PlayerId = selfId === 'p1' ? 'p2' : 'p1'
  const own = createRateLimiter(NET_CONFIG.signalLimit, NET_CONFIG.signalWindowMs)
  const partner = createRateLimiter(
    NET_CONFIG.signalLimit,
    NET_CONFIG.signalWindowMs - NET_CONFIG.signalHostSlackMs
  )
  const listeners = new Set<() => void>()
  let feed: SignalFeed = { entries: [], note: null }
  let noteAt = 0
  let nextId = 1

  const set = (next: SignalFeed) => {
    feed = next
    for (const listener of [...listeners]) listener()
  }
  const add = (from: PlayerId, signal: Signal, state: GameState) => {
    const entry: SignalEntry = {
      id: nextId++,
      from,
      self: from === selfId,
      signal,
      subject: signal.target ? describePingTarget(state, signal.target, config) : null,
      at: now(),
    }
    const entries = [...feed.entries, entry].slice(-SIGNAL_CONFIG.maxShown)
    set({ entries, note: from === selfId ? null : feed.note })
  }

  const board: SignalBoard = {
    getFeed: () => feed,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    markers() {
      const at = now()
      const list: PingMarkerView[] = []
      for (const entry of feed.entries) {
        const { target } = entry.signal
        const left = SIGNAL_CONFIG.showMs - (at - entry.at)
        if (!target || left <= 0) continue
        list.push({
          id: entry.id,
          from: entry.from,
          self: entry.self,
          target,
          message: entry.signal.kind === 'message' ? entry.signal.message : null,
          alpha: Math.min(1, left / SIGNAL_CONFIG.fadeMs),
        })
      }
      return list
    },
    prune() {
      const at = now()
      const entries = feed.entries.filter((e) => at - e.at < SIGNAL_CONFIG.showMs)
      const note = feed.note && at - noteAt < SIGNAL_CONFIG.noteMs ? feed.note : null
      if (entries.length !== feed.entries.length || note !== feed.note) set({ entries, note })
    },
  }

  return {
    board,
    send(request, state) {
      const signal = signalFromRequest(state, selfId, request, config)
      if (!signal) return null
      if (!own.allow(now())) {
        noteAt = now()
        set({ ...feed, note: SIGNAL_LIMIT_NOTE })
        return null
      }
      add(selfId, signal, state)
      return signal
    },
    receive(signal, state, check) {
      if (check && (!signalValid(state, signal) || !partner.allow(now()))) return false
      add(partnerId, signal, state)
      return true
    },
  }
}
