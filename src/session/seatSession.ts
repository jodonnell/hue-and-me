import { NET_CONFIG, parseRoomCode, type RandomBytes, type Transport } from '@/src/net'
import { CONFIG, type Config } from '@/src/sim'
import { createGuestLobby } from './guestLobby'
import { createHostLobby } from './hostLobby'
import {
  windowPageHide,
  type ClientVersion,
  type HostLobby,
  type LobbyView,
  type OnlineLobby,
} from './onlineLobby'
import { createRejoinTokens } from './rejoinTokens'
import { realTimers, type Clock, type Timers } from './timers'

/*
 * The `?seat=1` / `?seat=2` test shortcut: two tabs go straight into a game together, with
 * default names and aprons, ready marks and the start pressed for them. Underneath it is an
 * ordinary online room: seat 1 hosts it with `createHostLobby`, seat 2 joins with
 * `createGuestLobby`, and the host still checks versions and validates everything.
 *
 * Either tab may open first: seat 2 keeps trying to reach seat 1 until it gets in. When seat 2
 * reloads, it takes its place back in the running game with its rejoin token (kept in the same
 * storage), and both seats mark themselves ready to carry on. When seat 1 reloads or closes, its
 * game is gone (games aren't saved yet), so the game restarts for both: seat 1 opens a fresh room,
 * and seat 2 goes back to looking for seat 1.
 *
 * Over `BroadcastChannel` seat 1 always opens the room `NET_CONFIG.seatRoomCode`. Over PeerJS it
 * opens a fresh room and publishes the code in `localStorage` for seat 2 (and takes it away when
 * the tab goes). Seat 2 tries a code once; if nobody answers on it (a code left over from an
 * older seat 1 tab), it doesn't try it again, and only looks in `localStorage` (no network) until
 * a new code appears. If the broker can't be reached it tries again less and less often. After
 * `seatGiveUpMs` without getting in, seat 2 stops and offers to try again.
 *
 * A seat belongs to one tab at a time (a Web Lock), so a second `?seat=1` says so instead of
 * fighting over the room.
 */

export type Seat = 1 | 2

/** How the seats talk: `BroadcastChannel` between tabs, or PeerJS. */
export type SeatNet = 'tabs' | 'peer'

export type SeatPhase =
  /** Making sure no other tab holds this seat. */
  | 'claiming'
  /** Opening the room, or waiting for the other seat to arrive. */
  | 'waiting'
  /** In a running game (`view.room.game`). */
  | 'playing'
  /** Can't go on (the seat is taken, the versions differ, ...); `message` says why. */
  | 'failed'
  /** Left with `leave()`. */
  | 'left'

export interface SeatView {
  seat: Seat
  net: SeatNet
  phase: SeatPhase
  /** The room's own view, while there is a room. Its `game` is the running game. */
  room: LobbyView | null
  /** What's going on, for the player. */
  message: string | null
}

export interface SeatSession {
  getView(): SeatView
  /** The current room, if any (seat 1's is a `HostLobby`, with the game menu and Save). */
  room(): OnlineLobby | HostLobby | null
  subscribe(listener: () => void): () => void
  /** After a failure: claims the seat again and starts over. */
  retry(): void
  /** Leaves the room and gives the seat up. Safe to call more than once. */
  leave(): void
}

/** A transport, possibly with a `dispose` the session calls when it ends. */
export type SeatTransport = Transport & { dispose?: () => void }

/** The bit of `localStorage` seats use to pass on a PeerJS room code. */
export interface SeatStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * Takes the seat for this tab. Resolves with a function that gives it back, or `null` if another
 * tab holds it.
 */
export type ClaimSeat = (seat: Seat) => Promise<(() => void) | null>

/** Names and aprons seats play with (aprons: the host wears teal, the guest gets orange). */
export const SEAT_NAMES: Readonly<Record<Seat, string>> = { 1: 'Seat 1', 2: 'Seat 2' }

/**
 * Holds the seat with a Web Lock, which the browser lets go of when the tab closes or reloads.
 * Waits up to `seatClaimWaitMs` for it, since a reloading tab may hold it a moment longer.
 * Without Web Locks every claim succeeds.
 */
export const claimSeatWithLocks: ClaimSeat = (seat) => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks) return Promise.resolve(() => {})
  return new Promise((resolve) => {
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    // A plain controller and timer: `AbortSignal.timeout` is missing from some browsers.
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), NET_CONFIG.seatClaimWaitMs)
    locks
      .request(`${NET_CONFIG.seatLockPrefix}${seat}`, { signal: abort.signal }, () => {
        clearTimeout(timer)
        resolve(release)
        return held
      })
      .catch(() => {
        clearTimeout(timer)
        resolve(null)
      })
  })
}

/** `localStorage`, or `null` where it can't be used. */
function pageStorage(): SeatStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** What seat 1 published, as stored (a new value for every publish), or `null`. */
function readSeatRoomRaw(storage: SeatStorage | null): string | null {
  try {
    return storage?.getItem(NET_CONFIG.seatRoomStorageKey) ?? null
  } catch {
    return null
  }
}

/** Reads the room code seat 1 published, or `null`. */
export function readSeatRoom(storage: SeatStorage | null): string | null {
  return seatRoomFromRaw(readSeatRoomRaw(storage))
}

function seatRoomFromRaw(raw: string | null): string | null {
  if (!raw || raw.length > NET_CONFIG.maxFieldChars) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const code = (value as { code?: unknown }).code
    return typeof code === 'string' ? parseRoomCode(code) : null
  } catch {
    return null
  }
}

/** Publishes seat 1's room code (with the time, so every publish is a new value). */
export function writeSeatRoom(storage: SeatStorage | null, code: string, at = Date.now()) {
  try {
    storage?.setItem(NET_CONFIG.seatRoomStorageKey, JSON.stringify({ code, at }))
  } catch {
    // Storage full or blocked: seat 2 just won't find the room.
  }
}

export interface SeatSessionOptions {
  seat: Seat
  net: SeatNet
  /** Used for every room of the session; its `dispose`, if any, is called on `leave`. */
  transport: SeatTransport
  /** Where a PeerJS room code is passed on. Default: `localStorage`. */
  storage?: SeatStorage | null
  /** Default: `claimSeatWithLocks`. */
  claimSeat?: ClaimSeat
  /**
   * Calls `listener` when the page goes away (seat 1 then takes its PeerJS room code back).
   * Default: the window's `pagehide` event.
   */
  onPageHide?: (listener: () => void) => () => void
  /** For retries and the rooms' timeouts. Default: real timers. */
  timers?: Timers
  /** Drives the game loop (see `createHostLobby`). */
  loopTimers?: Timers
  now?: Clock
  config?: Config
  randomBytes?: RandomBytes
  version?: ClientVersion
  /** Seat 1 hosts the tutorial (5.5, `&tutorial`) rather than a campaign. */
  tutorial?: boolean
}

const TAKEN_MESSAGE = (seat: Seat) =>
  `Seat ${seat} is already open in another tab of this browser. Use that tab, or close it and ` +
  'try again.'

const NO_TABS_MESSAGE =
  "This browser can't pass messages between its tabs (BroadcastChannel is unavailable). Try " +
  'adding &net=peer to both addresses.'

/** Starts a seat: claims it, then hosts (seat 1) or joins (seat 2) and starts the game. */
export function createSeatSession({
  seat,
  net,
  transport,
  storage = pageStorage(),
  claimSeat = claimSeatWithLocks,
  onPageHide = windowPageHide,
  timers,
  loopTimers,
  now,
  config = CONFIG,
  randomBytes,
  version,
  tutorial = false,
}: SeatSessionOptions): SeatSession {
  const timeouts = timers ?? realTimers
  const other = seat === 1 ? 2 : 1
  let view: SeatView = { seat, net, phase: 'claiming', room: null, message: null }
  const listeners = new Set<() => void>()
  let release: (() => void) | null = null
  let room: OnlineLobby | HostLobby | null = null
  let unsubscribeRoom: (() => void) | null = null
  let cancelRetry: (() => void) | null = null
  let cancelGiveUp: (() => void) | null = null
  /** Seat 2 over PeerJS, while getting back into a game: looks for a newer published code. */
  let cancelWatch: (() => void) | null = null
  /** The PeerJS room code this tab published, to take it back on leaving. */
  let published: string | null = null
  let closed = false

  // Seat 2 over PeerJS: what it last found in storage, and whether that is worth trying (again).
  /** The stored value the last try used. */
  let triedRaw: string | null = null
  /** Nobody answered on that code: wait for a new one. */
  let deadCode = false
  /** How long to wait before trying the same code again, and how long it has waited. */
  let backoffMs = 0
  let waitedMs = 0

  const set = (change: Partial<SeatView>) => {
    const next = { ...view, ...change }
    const keys = Object.keys(change) as (keyof SeatView)[]
    if (keys.every((key) => next[key] === view[key])) return
    view = next
    for (const listener of [...listeners]) listener()
  }

  /** Takes the published PeerJS room code away, if it is still this tab's. */
  const unpublish = () => {
    if (published && readSeatRoom(storage) === published) {
      try {
        storage?.removeItem(NET_CONFIG.seatRoomStorageKey)
      } catch {
        // Nothing to tidy.
      }
    }
    published = null
  }
  const stopPageHide = seat === 1 && net === 'peer' ? onPageHide(unpublish) : () => {}

  /** Leaves the current room without reporting its end. */
  const dropRoom = () => {
    cancelWatch?.()
    cancelWatch = null
    unsubscribeRoom?.()
    unsubscribeRoom = null
    room?.leave()
    room = null
  }

  /**
   * Seat 2 over PeerJS, while it tries to get back into seat 1's game: if seat 1 publishes a new
   * room code meanwhile (it was reloaded, so its game is gone), go there instead.
   */
  const watchForNewRoom = () => {
    if (cancelWatch) return
    cancelWatch = timeouts.setTimeout(() => {
      cancelWatch = null
      if (closed || !room) return
      if (readSeatRoomRaw(storage) !== triedRaw) {
        restart('Seat 1 closed the game. Waiting for it to come back…')
        return
      }
      if (room.getView().link === 'reconnecting') watchForNewRoom()
    }, NET_CONFIG.seatRetryMs)
  }

  const stopTimers = () => {
    cancelRetry?.()
    cancelRetry = null
    cancelGiveUp?.()
    cancelGiveUp = null
    cancelWatch?.()
    cancelWatch = null
  }

  /** Stops for good (until `retry`), and lets another tab have the seat. */
  const fail = (message: string) => {
    dropRoom()
    stopTimers()
    unpublish()
    release?.()
    release = null
    set({ phase: 'failed', room: null, message })
  }

  /** The message for a room that couldn't be opened or reached at all, or `null` to go on. */
  const fatal = (roomView: LobbyView): string | null => {
    if (roomView.connectError === 'unsupported') {
      return net === 'tabs' ? NO_TABS_MESSAGE : roomView.error
    }
    if (roomView.refused === 'version') return roomView.error
    return null
  }

  const waitingFor = `Waiting for seat ${other}…`

  /** Follows the room: presses ready and start, and starts over when the partner goes. */
  const follow = (
    lobby: OnlineLobby | HostLobby,
    onEnded: (roomView: LobbyView, reached: boolean) => void
  ) => {
    room = lobby
    /** Whether this side got into the room (so the code worked). */
    let reached = false
    const update = () => {
      if (room !== lobby) return
      const roomView = lobby.getView()
      if (roomView.phase === 'ended') {
        onEnded(roomView, reached)
        return
      }
      if (roomView.phase !== 'connecting') reached = true
      const me = roomView.lobby?.players.find((p) => p.id === roomView.selfId)
      if (roomView.phase === 'lobby' && me && !me.ready && me.apron) lobby.setReady(true)
      if (roomView.phase === 'lobby' && roomView.canStart && 'start' in lobby) lobby.start()
      // Paused with both seats in: carry on (the pause only takes ready marks while nobody is
      // away, so this goes through once the partner is back).
      const { pause } = roomView
      if (
        roomView.phase === 'started' &&
        me &&
        pause &&
        pause.away.length === 0 &&
        !pause.ready.includes(me.id)
      ) {
        lobby.setResumeReady(true)
      }
      // `start` and the ready marks may have changed the view; read it again.
      const latest = lobby.getView()
      if (room !== lobby) return
      if (latest.link === 'lost') {
        // Seat 2 gave up getting back into the game: look for seat 1 again.
        deadCode = true
        restart('Seat 1 closed the game. Waiting for it to come back…')
        return
      }
      if (seat === 2 && net === 'peer' && latest.link === 'reconnecting') watchForNewRoom()
      const playing = latest.phase === 'started' && latest.game !== null
      if (playing) {
        cancelGiveUp?.()
        cancelGiveUp = null
      }
      set({
        room: latest,
        phase: playing ? 'playing' : 'waiting',
        message: playing ? null : latest.phase === 'started' ? 'Starting…' : view.message,
      })
      if (seat === 1 && net === 'peer' && latest.roomCode && published !== latest.roomCode) {
        published = latest.roomCode
        writeSeatRoom(storage, latest.roomCode)
      }
    }
    unsubscribeRoom = lobby.subscribe(update)
    update()
  }

  const lobbyOptions = { timers, loopTimers, now, config, version }
  /** Seat 2's rejoin tokens, in the same storage as the published room code. */
  const tokens = createRejoinTokens(storage)

  const host = (message: string) => {
    set({ phase: 'waiting', room: null, message })
    const lobby = createHostLobby({
      ...lobbyOptions,
      transport,
      name: SEAT_NAMES[1],
      roomCode: net === 'tabs' ? NET_CONFIG.seatRoomCode : undefined,
      // Between tabs a taken code means another tab really has it (no broker to wait for).
      fixedCodeAttempts: 1,
      randomBytes,
      onPageHide,
      tutorial,
    })
    follow(lobby, (roomView) =>
      fail(fatal(roomView) ?? roomView.error ?? "Couldn't open the room.")
    )
  }

  /** Seat 2 looks for seat 1, for at most `seatGiveUpMs` from now. */
  const search = (message: string) => {
    if (!cancelGiveUp) {
      cancelGiveUp = timeouts.setTimeout(() => {
        cancelGiveUp = null
        fail(
          `Seat ${other} didn't turn up. Check it is open in another tab of this browser, ` +
            'then try again.'
        )
      }, NET_CONFIG.seatGiveUpMs)
    }
    attempt(message)
  }

  const later = (message: string) => {
    set({ phase: 'waiting', room: null, message })
    cancelRetry?.()
    cancelRetry = timeouts.setTimeout(() => {
      cancelRetry = null
      if (!closed) attempt(message)
    }, NET_CONFIG.seatRetryMs)
  }

  /** One try at joining seat 1's room, or a look in storage when there is nothing to try. */
  const attempt = (message: string) => {
    let code: string | null = NET_CONFIG.seatRoomCode
    if (net === 'peer') {
      const raw = readSeatRoomRaw(storage)
      if (raw !== triedRaw) {
        // Something new (or gone): worth a try straight away.
        triedRaw = raw
        deadCode = false
        backoffMs = 0
        waitedMs = 0
      }
      code = seatRoomFromRaw(raw)
      if (!code || deadCode || waitedMs < backoffMs) {
        waitedMs += NET_CONFIG.seatRetryMs
        later(message)
        return
      }
    }
    set({ phase: 'waiting', room: null, message })
    const lobby = createGuestLobby({
      ...lobbyOptions,
      transport,
      roomCode: code,
      name: SEAT_NAMES[2],
      tokens,
    })
    follow(lobby, (roomView, reached) => {
      const problem = fatal(roomView)
      if (problem) {
        fail(problem)
        return
      }
      const wasPlaying = view.phase === 'playing'
      dropRoom()
      if (net === 'peer') {
        if (
          reached ||
          roomView.connectError === 'peerUnavailable' ||
          roomView.refused === 'full' ||
          roomView.refused === 'held'
        ) {
          // Nobody there, or that room is over or busy with an old seat 2: seat 1 publishes a
          // new code when it opens a new room.
          deadCode = true
        } else {
          // The broker couldn't be reached, or the try failed some other way: back off.
          backoffMs = backoffMs
            ? Math.min(backoffMs * 2, NET_CONFIG.seatPeerRetryMaxMs)
            : NET_CONFIG.seatPeerRetryMs
          waitedMs = 0
        }
      }
      if (wasPlaying) {
        search('Seat 1 closed the game. Waiting for it to come back…')
        return
      }
      later(message)
    })
  }

  const restart = (message: string) => {
    dropRoom()
    if (seat === 1) host(message)
    else search(message)
  }

  const begin = async () => {
    set({ phase: 'claiming', room: null, message: null })
    let claimed: (() => void) | null
    try {
      claimed = await claimSeat(seat)
    } catch {
      claimed = null
    }
    if (closed) {
      claimed?.()
      return
    }
    if (!claimed) {
      fail(TAKEN_MESSAGE(seat))
      return
    }
    release = claimed
    if (seat === 1) host(waitingFor)
    else search(waitingFor)
  }

  void begin()

  return {
    getView: () => view,
    room: () => room,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    retry() {
      if (closed || view.phase !== 'failed') return
      triedRaw = null
      deadCode = false
      backoffMs = 0
      waitedMs = 0
      void begin()
    },
    leave() {
      if (closed) return
      closed = true
      stopTimers()
      dropRoom()
      release?.()
      release = null
      unpublish()
      stopPageHide()
      transport.dispose?.()
      set({ phase: 'left', room: null, message: null })
    },
  }
}
