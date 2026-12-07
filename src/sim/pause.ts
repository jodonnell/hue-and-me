import { CONFIG, type Config } from './config'
import { PLAYER_IDS } from './game'
import type { PlayerId } from './types'

/*
 * Pausing an online game. When a player's connection drops, the game pauses for both: the host
 * stops running `tick` (nobody moves, no timer runs, a started disposal waits), and it only
 * carries on once nobody is away and every player has said they are ready again, after a short
 * countdown (`resumeCountdownSeconds`).
 *
 * The host can also pause for both by opening its game menu (to save or leave). While the menu
 * is open nobody can mark ready; closing it (Resume) starts the countdown straight away when
 * nobody is away, since the host has just chosen to carry on.
 *
 * Pure functions over plain data. The host owns the pause and sends it to the guest whenever it
 * changes; the guest only asks to be marked ready. `null` means the game is running.
 */

export interface PauseState {
  /** Players whose connection is gone, in id order. The game can't resume while any are. */
  away: PlayerId[]
  /** Players who have said they are ready to carry on, in id order. Never an away player. */
  ready: PlayerId[]
  /**
   * Whole seconds left before the game carries on, counting down once nobody is away and
   * everyone is ready; `null` until then.
   */
  countdown: number | null
  /** The host has its game menu open. The game can't resume until the host closes it. */
  menu: boolean
}

const NOT_PAUSED: PauseState = { away: [], ready: [], countdown: null, menu: false }

function inOrder(ids: Iterable<PlayerId>): PlayerId[] {
  const set = new Set(ids)
  return PLAYER_IDS.filter((id) => set.has(id))
}

/**
 * A player's connection is gone: the game pauses (or stays paused), and everyone's ready mark is
 * taken off, so the game only carries on once both players have agreed again.
 */
export function pauseForAway(pause: PauseState | null, id: PlayerId): PauseState {
  return {
    away: inOrder([...(pause?.away ?? []), id]),
    ready: [],
    countdown: null,
    menu: pause?.menu ?? false,
  }
}

/** A player is back. The game stays paused until everyone is ready. */
export function pauseForReturn(pause: PauseState | null, id: PlayerId): PauseState {
  const base = pause ?? NOT_PAUSED
  return {
    away: base.away.filter((p) => p !== id),
    ready: base.ready.filter((p) => p !== id),
    countdown: null,
    menu: base.menu,
  }
}

/**
 * The host opened its game menu: the game pauses (or stays paused) and any countdown stops.
 * Opened during play (or a countdown), everyone there counts as ready, so closing the menu carries
 * on at once; opened during a pause, the ready marks stay as they were.
 */
export function pauseForMenu(pause: PauseState | null): PauseState {
  const base = pause ?? NOT_PAUSED
  if (base.menu && base.countdown === null) return base
  const playing = pause === null || pause.countdown !== null
  const ready = playing ? PLAYER_IDS.filter((id) => !base.away.includes(id)) : base.ready
  return { ...base, ready, countdown: null, menu: true }
}

/**
 * `closer` (the host) closed its game menu to carry on, and counts as ready. With nobody away and
 * everyone ready (they were all playing when the menu opened, and nobody dropped meanwhile), the
 * countdown starts (or, with no countdown configured, the game carries on at once: `null`).
 * Otherwise the game stays paused until everyone is back and has said they are ready (a player
 * who dropped and came back while the menu was open must press Ready).
 */
export function closePauseMenu(
  pause: PauseState | null,
  closer: PlayerId,
  config: Config = CONFIG
): PauseState | null {
  if (!pause?.menu) return pause
  if (pause.away.length > 0) return { ...pause, menu: false }
  const ready = inOrder([...pause.ready, closer])
  const everyone = ready.length === PLAYER_IDS.length
  if (everyone && config.resumeCountdownSeconds <= 0) return null
  return {
    away: [],
    ready,
    countdown: everyone ? config.resumeCountdownSeconds : null,
    menu: false,
  }
}

/**
 * Marks a player ready to carry on (or not). Ignored when nothing is paused, while anyone is
 * away (their return takes every mark off anyway) and while the host's menu is open. Once
 * everyone is ready the countdown starts (or, with no countdown configured, the game carries on
 * at once: `null`); taking a mark off stops it.
 */
export function setPauseReady(
  pause: PauseState | null,
  id: PlayerId,
  ready: boolean,
  config: Config = CONFIG
): PauseState | null {
  if (!pause || pause.away.length > 0 || pause.menu) return pause
  if (pause.ready.includes(id) === ready) return pause
  const marks = inOrder(ready ? [...pause.ready, id] : pause.ready.filter((p) => p !== id))
  const everyone = marks.length === PLAYER_IDS.length
  if (everyone && config.resumeCountdownSeconds <= 0) return null
  return {
    away: [],
    ready: marks,
    countdown: everyone ? config.resumeCountdownSeconds : null,
    menu: false,
  }
}

/** One second of the countdown has passed. Returns `null` once it runs out (play on). */
export function countDownPause(pause: PauseState | null): PauseState | null {
  if (!pause || pause.countdown === null) return pause
  return pause.countdown <= 1 ? null : { ...pause, countdown: pause.countdown - 1 }
}
