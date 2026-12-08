import { CONFIG, type Config } from './config'
import { PLAYER_IDS } from './game'
import type { PlayerId } from './types'

/*
 * Pausing an online game. When a player's connection drops, the game pauses for both: the host
 * stops running `tick` (nobody moves, no timer runs, a started disposal waits), and it only
 * carries on once nobody is away and every player has said they are ready again, after a short
 * countdown (`resumeCountdownSeconds`).
 *
 * Either player can also pause for both by opening their game menu (Esc: Settings, Resume, Leave,
 * and the host's Save). While any menu is open nobody can mark ready; once the last one is closed
 * (Resume) the countdown starts straight away when nobody is away, since whoever closed it has
 * just chosen to carry on. A player whose connection drops has their menu closed for them: the
 * pause they asked for ends, and the drop's own pause takes over.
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
  /**
   * Players with their game menu open, in id order (never an away player). The game can't resume
   * until every one of them has closed it.
   */
  menu: PlayerId[]
  /** Of those, the players looking at Settings, in id order (shown to the partner as the reason). */
  settings: PlayerId[]
}

/** What a player's game menu shows: the menu itself, or Settings opened from it. */
export type MenuScreen = 'menu' | 'settings'

const NOT_PAUSED: PauseState = { away: [], ready: [], countdown: null, menu: [], settings: [] }

function inOrder(ids: Iterable<PlayerId>): PlayerId[] {
  const set = new Set(ids)
  return PLAYER_IDS.filter((id) => set.has(id))
}

/**
 * A player's connection is gone: the game pauses (or stays paused), everyone's ready mark is
 * taken off, so the game only carries on once both players have agreed again, and the player's
 * own menu is closed (the pause they asked for ends; the partner's menu stays open).
 */
export function pauseForAway(pause: PauseState | null, id: PlayerId): PauseState {
  return {
    away: inOrder([...(pause?.away ?? []), id]),
    ready: [],
    countdown: null,
    menu: (pause?.menu ?? []).filter((p) => p !== id),
    settings: (pause?.settings ?? []).filter((p) => p !== id),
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
    settings: base.settings,
  }
}

/**
 * `id` opened their game menu (`screen` says whether they're in Settings): the game pauses (or
 * stays paused) and any countdown stops. Opened during play (or a countdown), everyone there
 * counts as ready, so closing every menu carries on at once; opened during a pause (a drop, or the
 * partner's menu), the ready marks stay as they were. Moving between the menu and Settings only
 * changes the reason shown. Ignored for an away player.
 */
export function pauseForMenu(
  pause: PauseState | null,
  id: PlayerId,
  screen: MenuScreen = 'menu'
): PauseState {
  const base = pause ?? NOT_PAUSED
  if (base.away.includes(id)) return base
  const settings = inOrder(
    screen === 'settings' ? [...base.settings, id] : base.settings.filter((p) => p !== id)
  )
  if (base.menu.includes(id) && base.countdown === null) {
    return sameIds(settings, base.settings) ? base : { ...base, settings }
  }
  const playing = pause === null || pause.countdown !== null
  const ready = playing ? PLAYER_IDS.filter((p) => !base.away.includes(p)) : base.ready
  return { ...base, ready, countdown: null, menu: inOrder([...base.menu, id]), settings }
}

function sameIds(a: readonly PlayerId[], b: readonly PlayerId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

/**
 * `closer` closed their game menu to carry on, and counts as ready. While the partner's menu is
 * still open the game stays paused. Once no menu is open, with nobody away and everyone ready
 * (they were all playing when the first menu opened, and nobody dropped meanwhile), the countdown
 * starts (or, with no countdown configured, the game carries on at once: `null`). Otherwise the
 * game stays paused until everyone is back and has said they are ready (a player who dropped and
 * came back while a menu was open must press Ready). Ignored if `closer` has no menu open.
 */
export function closePauseMenu(
  pause: PauseState | null,
  closer: PlayerId,
  config: Config = CONFIG
): PauseState | null {
  if (!pause?.menu.includes(closer)) return pause
  const menu = pause.menu.filter((p) => p !== closer)
  const settings = pause.settings.filter((p) => p !== closer)
  if (pause.away.length > 0) return { ...pause, menu, settings }
  const ready = inOrder([...pause.ready, closer])
  if (menu.length > 0) return { ...pause, ready, menu, settings }
  const everyone = ready.length === PLAYER_IDS.length
  if (everyone && config.resumeCountdownSeconds <= 0) return null
  return {
    away: [],
    ready,
    countdown: everyone ? config.resumeCountdownSeconds : null,
    menu: [],
    settings: [],
  }
}

/**
 * Marks a player ready to carry on (or not). Ignored when nothing is paused, while anyone is
 * away (their return takes every mark off anyway) and while anyone's menu is open. Once
 * everyone is ready the countdown starts (or, with no countdown configured, the game carries on
 * at once: `null`); taking a mark off stops it.
 */
export function setPauseReady(
  pause: PauseState | null,
  id: PlayerId,
  ready: boolean,
  config: Config = CONFIG
): PauseState | null {
  if (!pause || pause.away.length > 0 || pause.menu.length > 0) return pause
  if (pause.ready.includes(id) === ready) return pause
  const marks = inOrder(ready ? [...pause.ready, id] : pause.ready.filter((p) => p !== id))
  const everyone = marks.length === PLAYER_IDS.length
  if (everyone && config.resumeCountdownSeconds <= 0) return null
  return {
    away: [],
    ready: marks,
    countdown: everyone ? config.resumeCountdownSeconds : null,
    menu: [],
    settings: [],
  }
}

/** One second of the countdown has passed. Returns `null` once it runs out (play on). */
export function countDownPause(pause: PauseState | null): PauseState | null {
  if (!pause || pause.countdown === null) return pause
  return pause.countdown <= 1 ? null : { ...pause, countdown: pause.countdown - 1 }
}
