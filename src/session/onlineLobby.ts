import {
  BUILD_VERSION,
  NO_DIAGNOSTICS,
  PROTOCOL_VERSION,
  currentBrowser,
  formatConnectionReport,
  type RefusalReason,
  type Transport,
  type TransportErrorCode,
} from '@/src/net'
import type { CampaignSave, PutResult } from '@/src/save'
import type {
  Apron,
  Config,
  LobbyError,
  LobbyState,
  MenuScreen,
  PauseState,
  PlayerId,
} from '@/src/sim'
import type { NetGame } from './gameFrame'
import type { Clock, Timers } from './timers'

/*
 * Online rooms and the lobby, for both sides of a connection: what the two sides share. The
 * host's side is in `hostLobby.ts`, the guest's in `guestLobby.ts`.
 *
 * The host is authoritative: it keeps the lobby, applies its own changes and the guest's requests
 * with the sim's lobby rules, and sends every new lobby to the guest. The guest only asks; what
 * it shows is always the host's latest lobby. React reads either side through the same
 * `getView`/`subscribe` store (`useSyncExternalStore`).
 *
 * Once the game runs, a dropped link pauses it for both (the host owns the pause). The guest
 * keeps trying to get back for a while, and the host gives its place back only to the guest
 * holding the token it handed out (see `rejoinTokens.ts`). The game carries on once both players
 * are back and have said they are ready.
 */

export type LobbyPhase =
  /** Opening the room (host) or reaching it and saying hello (guest). */
  | 'connecting'
  /** In the lobby, picking names and aprons. */
  | 'lobby'
  /** The host started the game; `game` is set once it is running on this side. */
  | 'started'
  /** The room closed, couldn't open, or turned the guest away; `error` says why. */
  | 'ended'

/**
 * The guest's link to the host once in the room: `connected`; `reconnecting`, trying to get back
 * after it dropped mid-game; or `lost`, given up on (`retry()` tries again). Always `connected`
 * for the host.
 */
export type LinkState = 'connected' | 'reconnecting' | 'lost'

/** A saved campaign this room is continuing (host only). */
export interface ContinuedCampaign {
  label: string
  /** The partner's name, as saved. */
  partnerName: string
  /**
   * The room code the campaign was last played under, if this room couldn't have it (still in
   * use) and opened under a new one; `null` otherwise.
   */
  previousCode: string | null
}

/** The last save made (host) or received from the host (guest) in this room. */
export interface SavedCampaign {
  save: CampaignSave
  /** Its save code, once made (host only); `null` until then, and for the guest. */
  code: string | null
  /** What became of it in this browser's Continue list. */
  outcome: PutResult
  /** Host: whether the guest has been sent its copy (it is sent when they are back). */
  delivered: boolean
}

export interface LobbyView {
  role: 'host' | 'guest'
  phase: LobbyPhase
  /** Known from the start for a guest; for the host once the room is open. */
  roomCode: string | null
  /** This player's id once in the room. */
  selfId: PlayerId | null
  lobby: LobbyState | null
  /** Both players are in, wear different aprons and are ready. */
  canStart: boolean
  /** Why the room ended, for the player; `null` if they left themselves. */
  error: string | null
  /** Set when the host turned this guest away, with why. */
  refused: RefusalReason | null
  /** Set when the room ended because the room couldn't be opened or reached, with why. */
  connectError: TransportErrorCode | null
  /** A passing message (partner left, an apron is taken, the link dropped, ...). */
  notice: string | null
  /**
   * The game, once started (for the guest, once the host's first snapshot is in). Kept after it
   * stops (the room ended, or the guest is getting back in) so its last frame can stay on screen.
   */
  game: NetGame | null
  /** While the game is paused: who is away, who is ready, the countdown. `null` while it runs. */
  pause: PauseState | null
  link: LinkState
  /** The campaign this room continues (host), or `null` for a new one. */
  campaign: ContinuedCampaign | null
  /** The last save in this room, or `null`. */
  saved: SavedCampaign | null
}

export interface OnlineLobby {
  /** The current view. The same object until something changes. */
  getView(): LobbyView
  /** Calls `listener` whenever the view changes; returns a function that unsubscribes. */
  subscribe(listener: () => void): () => void
  setName(name: string): void
  /** Puts on an apron, or takes it off (`null`) so the partner can have it. */
  pickApron(apron: Apron | null): void
  setReady(ready: boolean): void
  /** While the game is paused with both players in: this player is ready to carry on (or not). */
  setResumeReady(ready: boolean): void
  /**
   * During the game: opens this player's game menu (`menu`, the default) or moves it to Settings
   * (`settings`), which pauses the game for both players with the reason shown to the partner.
   * The host owns the pause: the guest asks, and its menu shows once the host's pause has it.
   */
  openMenu(screen?: MenuScreen): void
  /**
   * Closes this player's game menu. Once neither player has one open, the game carries on after
   * the countdown (once nobody is away).
   */
  closeMenu(): void
  /** After the guest gave up getting back to the game (`link: 'lost'`): tries again. */
  retry(): void
  /** Leaves the room and closes every connection. Safe to call more than once. */
  leave(): void
  /**
   * A short plain-text report of this side's connection: build, browser, and what WebRTC tried
   * on the latest attempts (candidate types and counts, states, where it failed). No addresses.
   * For "Copy connection details"; works in every phase, including after the room ended.
   */
  connectionReport(): string
}

export interface HostLobby extends OnlineLobby {
  /** Starts the game if both players are ready. Returns whether it started. */
  start(): boolean
  /**
   * In the lobby: play the tutorial (5.5) rather than a campaign, or not. The guest sees the
   * choice, and both ready marks clear. Not for a continued campaign.
   */
  setTutorial(tutorial: boolean): void
  /**
   * During the game: saves the campaign in this browser's Continue list and sends the guest a
   * copy. The result shows in the view's `saved`. Returns false if there was nothing to save.
   */
  save(): boolean
}

/** What a client tells the other side about itself in the handshake. */
export interface ClientVersion {
  /** Must match for two clients to play together. */
  protocol: number
  /** Shown to players when the protocols don't match. */
  build: string
}

export const CLIENT_VERSION: ClientVersion = { protocol: PROTOCOL_VERSION, build: BUILD_VERSION }

/** Two clients can play together only with the same protocol and the same build. */
export function sameVersion(a: ClientVersion, b: ClientVersion): boolean {
  return a.protocol === b.protocol && a.build === b.build
}

export const LOBBY_ERROR_NOTICES: Record<LobbyError, string | null> = {
  unknownPlayer: null,
  emptyName: 'Type a name first.',
  apronTaken: 'Your partner is wearing that apron.',
  noApron: 'Put on an apron before you get ready.',
}

/** The message shown when the host turned this guest away. */
export function refusalMessage(
  reason: RefusalReason,
  host: ClientVersion,
  own: ClientVersion = CLIENT_VERSION
): string {
  if (reason === 'full') return 'That room already has two players.'
  if (reason === 'held') {
    return (
      'This place is being held for the player who left. Rejoin from the same browser they ' +
      'played in, or ask the host to start a new room.'
    )
  }
  return (
    `Your game is a different version from the host's (host: ${host.build}, protocol ` +
    `${host.protocol}; you: ${own.build}, protocol ${own.protocol}). Both players should ` +
    'refresh the page to get the latest version, and make sure you both opened the same address.'
  )
}

export function createViewStore(initial: LobbyView) {
  let view = initial
  const listeners = new Set<() => void>()
  return {
    get: () => view,
    set(change: Partial<LobbyView>) {
      const next = { ...view, ...change }
      const keys = Object.keys(change) as (keyof LobbyView)[]
      if (keys.every((key) => next[key] === view[key])) return
      view = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** The report behind `OnlineLobby.connectionReport`, for either side. */
export function lobbyConnectionReport(
  transport: Transport,
  view: LobbyView,
  {
    browser = currentBrowser(),
    now = Date.now,
    version = CLIENT_VERSION,
  }: { browser?: string; now?: () => number; version?: ClientVersion } = {}
): string {
  return formatConnectionReport(transport.diagnostics?.() ?? NO_DIAGNOSTICS, {
    build: version.build,
    protocol: version.protocol,
    browser,
    role: view.role,
    roomCode: view.roomCode,
    phase: view.phase,
    connectError: view.connectError,
    generatedAt: now(),
  })
}

/** Options both sides share. */
export interface LobbyOptions {
  /** For timeouts, and (unless `loopTimers` is given) the game loop. Default: real timers. */
  timers?: Timers
  /**
   * Drives the game loop, the link's heartbeat, the pause countdown and the guest's tries at
   * getting back. Default: `timers` if given, otherwise background timers, which keep going
   * while the tab is hidden.
   */
  loopTimers?: Timers
  /** The game loop's clock. Default `performance.now`. */
  now?: Clock
  config?: Config
}

/** Calls `listener` when the page goes away; returns a function that stops. */
export type OnPageHide = (listener: () => void) => () => void

/** The window's `pagehide` event (nothing outside a browser). */
export const windowPageHide: OnPageHide = (listener) => {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('pagehide', listener)
  return () => window.removeEventListener('pagehide', listener)
}

/** The other player's id. */
export function partnerOf(id: PlayerId): PlayerId {
  return id === 'p1' ? 'p2' : 'p1'
}

/** A player's name in the lobby, or `fallback`. */
export function playerName(lobby: LobbyState | null, id: PlayerId, fallback: string): string {
  return lobby?.players.find((p) => p.id === id)?.name ?? fallback
}
