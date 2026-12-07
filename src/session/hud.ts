import {
  CONFIG,
  FOCUS_ACTION_COMMAND,
  carriedCan,
  findFocus,
  sameOunces,
  type CanState,
  type Config,
  type FocusAction,
  type GameState,
  type Ounces,
  type PlayerAction,
  type PlayerId,
  type SheenId,
  type StationType,
} from '@/src/sim'

/*
 * What the HUD shows for one player, picked out of sim state. React reads it through a store
 * (`useSyncExternalStore`), so it's rebuilt every tick but only replaced, and only re-renders the
 * HUD, when something it shows changes (`playerHudEqual`).
 */

/** What the HUD shows of a carried can. */
export interface CarriedCanHud {
  id: string
  sheen: SheenId | null
  ounces: Ounces
  state: CanState
}

export interface PlayerHud {
  playerId: PlayerId
  /** The can in the player's hands, or `null`. */
  carrying: CarriedCanHud | null
  /** What the player's command keys would do right now (the sim's focus), or `null`. */
  focus: {
    stationId: string
    stationType: StationType
    slot: number | null
    action: FocusAction
    command: Exclude<PlayerAction, 'none'>
  } | null
}

export function selectPlayerHud(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): PlayerHud {
  const can = carriedCan(state, playerId)
  const focus = findFocus(state, playerId, config)
  const station = focus && state.layout.stations.find((s) => s.id === focus.stationId)
  return {
    playerId,
    carrying: can
      ? { id: can.id, sheen: can.sheen, ounces: { ...can.ounces }, state: can.state }
      : null,
    focus:
      focus && station
        ? {
            stationId: focus.stationId,
            stationType: station.type,
            slot: focus.slot,
            action: focus.action,
            command: FOCUS_ACTION_COMMAND[focus.action],
          }
        : null,
  }
}

/** True if two HUD values show the same thing. */
export function playerHudEqual(a: PlayerHud, b: PlayerHud): boolean {
  const sameCan =
    a.carrying === b.carrying ||
    (a.carrying !== null &&
      b.carrying !== null &&
      a.carrying.id === b.carrying.id &&
      a.carrying.sheen === b.carrying.sheen &&
      sameOunces(a.carrying.ounces, b.carrying.ounces) &&
      a.carrying.state === b.carrying.state)
  const sameFocus =
    a.focus === b.focus ||
    (a.focus !== null &&
      b.focus !== null &&
      a.focus.stationId === b.focus.stationId &&
      a.focus.slot === b.focus.slot &&
      a.focus.action === b.focus.action)
  return a.playerId === b.playerId && sameCan && sameFocus
}
