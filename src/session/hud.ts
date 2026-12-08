import {
  CONFIG,
  FOCUS_ACTION_COMMAND,
  carriedCan,
  findFocusOptions,
  pourLimits,
  sameOunces,
  unavailableReason,
  type CanState,
  type Config,
  type Focus,
  type FocusAction,
  type GameState,
  type IngredientId,
  type KeyCommand,
  type Ounces,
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

/** One thing a command key would do right now (from the sim's focus). */
export interface FocusHud {
  stationId: string
  stationType: StationType
  slot: number | null
  action: FocusAction
  command: KeyCommand
  /** For `unavailable`: why nothing can be done here (e.g. "Out of empty cans."). */
  reason: string | null
}

/** The mixer panel this player has open (the sim holds them at the mixer). */
export interface MixerPanelHud {
  stationId: string
  canId: string
  sheen: SheenId | null
  /** Ounces already in the can. */
  ounces: Ounces
  /** The unlocked ingredients, in display order, with the ounces in stock not yet promised. */
  ingredients: { id: IngredientId; available: number }[]
}

/** The sheen picker this player has open at the sheen supply. */
export interface SheenPickerHud {
  /** The unlocked sheens, in display order, with the units in stock. */
  options: { id: SheenId; stock: number }[]
}

export interface PlayerHud {
  playerId: PlayerId
  /** The can in the player's hands, or `null`. */
  carrying: CarriedCanHud | null
  /** What the player's command keys would do right now (the sim's main focus), or `null`. */
  focus: FocusHud | null
  /** What the other command key would do at the same place, if anything (e.g. pick up). */
  otherFocus: FocusHud | null
  /** The open mixer panel, or `null`. */
  mixer: MixerPanelHud | null
  /** The open sheen picker, or `null`. */
  sheenPicker: SheenPickerHud | null
  /** A short-lived message for this player (e.g. why Dispense was refused), or `null`. */
  notice: string | null
  /** What's unlocked, for the color book: color codes and sheens, in config order. */
  unlocks: UnlocksHud
}

/** The unlocked colors and sheens (the color book marks the rest as locked). */
export interface UnlocksHud {
  colors: readonly string[]
  sheens: readonly SheenId[]
}

export interface HudOptions {
  /** Whether this player opened the sheen picker (it's local; the sim doesn't know). */
  sheenPickerOpen?: boolean
  /** A short-lived message from this player's session (see `ProductionPanels.notice`). */
  notice?: string | null
}

function focusHud(
  state: GameState,
  playerId: PlayerId,
  focus: Focus | undefined,
  config: Config
): FocusHud | null {
  const station = focus && state.layout.stations.find((s) => s.id === focus.stationId)
  if (!focus || !station) return null
  return {
    stationId: focus.stationId,
    stationType: station.type,
    slot: focus.slot,
    action: focus.action,
    command: FOCUS_ACTION_COMMAND[focus.action],
    reason: unavailableReason(state, playerId, focus, config),
  }
}

function mixerHud(state: GameState, playerId: PlayerId): MixerPanelHud | null {
  const lock = state.players.find((p) => p.id === playerId)?.mixerLock
  if (!lock) return null
  const can = state.cans.find((c) => c.id === lock.canId)
  if (!can) return null
  const limits = pourLimits(state, can)
  return {
    stationId: lock.stationId,
    canId: can.id,
    sheen: can.sheen,
    ounces: { ...can.ounces },
    ingredients: limits.ingredients.map((i) => ({ ...i })),
  }
}

export function selectPlayerHud(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG,
  { sheenPickerOpen = false, notice = null }: HudOptions = {}
): PlayerHud {
  const can = carriedCan(state, playerId)
  const options = findFocusOptions(state, playerId, config)
  const picking = sheenPickerOpen && options.some((f) => f.action === 'chooseSheen')
  return {
    playerId,
    carrying: can
      ? { id: can.id, sheen: can.sheen, ounces: { ...can.ounces }, state: can.state }
      : null,
    focus: focusHud(state, playerId, options[0], config),
    otherFocus: focusHud(state, playerId, options[1], config),
    mixer: mixerHud(state, playerId),
    sheenPicker: picking
      ? { options: state.unlocks.sheens.map((id) => ({ id, stock: state.stock.sheens[id] })) }
      : null,
    notice,
    unlocks: { colors: [...state.unlocks.colors], sheens: [...state.unlocks.sheens] },
  }
}

function sameFocusHud(a: FocusHud | null, b: FocusHud | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.stationId === b.stationId &&
      a.slot === b.slot &&
      a.action === b.action &&
      a.reason === b.reason)
  )
}

function sameList<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean {
  return a.length === b.length && a.every((x, i) => same(x, b[i]))
}

function sameMixer(a: MixerPanelHud | null, b: MixerPanelHud | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.stationId === b.stationId &&
      a.canId === b.canId &&
      a.sheen === b.sheen &&
      sameOunces(a.ounces, b.ounces) &&
      sameList(
        a.ingredients,
        b.ingredients,
        (x, y) => x.id === y.id && x.available === y.available
      ))
  )
}

function samePicker(a: SheenPickerHud | null, b: SheenPickerHud | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      sameList(a.options, b.options, (x, y) => x.id === y.id && x.stock === y.stock))
  )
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
  return (
    a.playerId === b.playerId &&
    sameCan &&
    sameFocusHud(a.focus, b.focus) &&
    sameFocusHud(a.otherFocus, b.otherFocus) &&
    sameMixer(a.mixer, b.mixer) &&
    samePicker(a.sheenPicker, b.sheenPicker) &&
    a.notice === b.notice &&
    sameList(a.unlocks.colors, b.unlocks.colors, (x, y) => x === y) &&
    sameList(a.unlocks.sheens, b.unlocks.sheens, (x, y) => x === y)
  )
}
