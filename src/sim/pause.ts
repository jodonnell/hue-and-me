import { CONFIG, type Config } from './config'
import { PLAYER_IDS } from './game'
import type { PlayerId } from './types'

/*
 * Pausing an online game. When a player's connection drops, the game pauses for both: the host
 * stops running `tick` (nobody moves, no timer runs, a started disposal waits), and it only
 * carries on once nobody is away and every player has said they are ready again, after a short
 * countdown (`resumeCountdownSeconds`).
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
}

function inOrder(ids: Iterable<PlayerId>): PlayerId[] {
  const set = new Set(ids)
  return PLAYER_IDS.filter((id) => set.has(id))
}

/**
 * A player's connection is gone: the game pauses (or stays paused), and everyone's ready mark is
 * taken off, so the game only carries on once both players have agreed again.
 */
export function pauseForAway(pause: PauseState | null, id: PlayerId): PauseState {
  return { away: inOrder([...(pause?.away ?? []), id]), ready: [], countdown: null }
}

/** A player is back. The game stays paused until everyone is ready. */
export function pauseForReturn(pause: PauseState | null, id: PlayerId): PauseState {
  const base = pause ?? { away: [], ready: [], countdown: null }
  return {
    away: base.away.filter((p) => p !== id),
    ready: base.ready.filter((p) => p !== id),
    countdown: null,
  }
}

/**
 * Marks a player ready to carry on (or not). Ignored when nothing is paused and while anyone is
 * away (their return takes every mark off anyway). Once everyone is ready the countdown starts
 * (or, with no countdown configured, the game carries on at once: `null`); taking a mark off
 * stops it.
 */
export function setPauseReady(
  pause: PauseState | null,
  id: PlayerId,
  ready: boolean,
  config: Config = CONFIG
): PauseState | null {
  if (!pause || pause.away.length > 0) return pause
  if (pause.ready.includes(id) === ready) return pause
  const marks = inOrder(ready ? [...pause.ready, id] : pause.ready.filter((p) => p !== id))
  const everyone = marks.length === PLAYER_IDS.length
  if (everyone && config.resumeCountdownSeconds <= 0) return null
  return {
    away: [],
    ready: marks,
    countdown: everyone ? config.resumeCountdownSeconds : null,
  }
}

/** One second of the countdown has passed. Returns `null` once it runs out (play on). */
export function countDownPause(pause: PauseState | null): PauseState | null {
  if (!pause || pause.countdown === null) return pause
  return pause.countdown <= 1 ? null : { ...pause, countdown: pause.countdown - 1 }
}
