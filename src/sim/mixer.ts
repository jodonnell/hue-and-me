import { canInSlot, pourIngredient, pourOut, type Outcome } from './cans'
import { CONFIG, type Config } from './config'
import { pourRate } from './equipment'
import { recordWaste } from './ledger'
import { log } from './log'
import { canCapacityUnits, noOunces, totalOunces } from './paint'
import { canistersOf } from './restocking'
import type {
  Can,
  CanContents,
  GameState,
  IngredientId,
  MixerLock,
  Player,
  PlayerId,
  PlayerInput,
} from './types'

/*
 * The mixer (Mixing spec step 2), a dispenser since 5.4. Putting a can with a sheen and room for
 * more paint into the mixer (interact) opens that player's mixer panel at once, and interact on
 * such a can in the mixer opens it again, however it's going (it may pass through another color on
 * the way to its own); a can filled to the brim is picked up instead, as is any can taken with
 * the panel's Take the can (see `actionsAt` in `interaction.ts`). The panel holds the player in place (`Player.mixerLock`);
 * nobody else can use or empty that mixer, or take its can, meanwhile.
 *
 * Pouring is held input, not a command: each tick a player at the panel holds a canister's key
 * (`PlayerInput.pour`), the mixer pours that ingredient into the can at its rate (`pourRate`,
 * hundredths of an ounce a tick) from that mixer's canister of it (5.10: each mixer has its own,
 * refilled with cartridges from the warehouse, see `restocking.ts`), and stops by itself when the
 * key is let go, the canister runs dry, the can is full (`mixing.canCapacityOunces`), the panel
 * closes, or production stops. One ingredient at a time. `MixerLock.pouring` records what went in
 * on the last tick. "Take the can" (`mixerTake`) hands the can over as it is, Cancel leaves it in
 * the mixer, Empty pours it away (waste).
 */

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

function findPlayer(state: GameState, playerId: PlayerId): Player | undefined {
  return state.players.find((p) => p.id === playerId)
}

function setLock(state: GameState, playerId: PlayerId, mixerLock: MixerLock | null): GameState {
  return {
    ...state,
    players: state.players.map((p) => (p.id === playerId ? { ...p, mixerLock } : p)),
  }
}

/** The mixer panel a player has open, or `null`. */
export function mixerLockOf(state: GameState, playerId: PlayerId): MixerLock | null {
  return findPlayer(state, playerId)?.mixerLock ?? null
}

/** True if a player's movement is ignored this tick (they're at the mixer panel). */
export function heldInPlace(player: Readonly<Player>): boolean {
  return player.mixerLock !== null
}

/** The input a player actually moves with: no movement while held in place. */
export function movementInput(player: Readonly<Player>, input: PlayerInput): PlayerInput {
  return heldInPlace(player) ? { ...input, moveX: 0, moveY: 0 } : input
}

/** What a mixer slot poured on the last tick: the can, the ingredient and who held the key. */
export interface ActivePour {
  stationId: string
  slot: number
  canId: string
  ingredient: IngredientId
  playerId: PlayerId
}

/** The pour running at a mixer slot (a canister's key held on the last tick), if any. */
export function pourAt(state: GameState, stationId: string, slot: number): ActivePour | undefined {
  return activePours(state).find((p) => p.stationId === stationId && p.slot === slot)
}

/** Every mixer pouring on the last tick (one per player at a panel holding a key). */
export function activePours(state: Pick<GameState, 'players'>): ActivePour[] {
  return state.players.flatMap((p) =>
    p.mixerLock?.pouring
      ? [
          {
            stationId: p.mixerLock.stationId,
            slot: p.mixerLock.slot,
            canId: p.mixerLock.canId,
            ingredient: p.mixerLock.pouring,
            playerId: p.id,
          },
        ]
      : []
  )
}

/** The player with the panel open at a mixer slot, if any. */
export function mixerUser(state: GameState, stationId: string, slot: number): Player | undefined {
  return state.players.find(
    (p) => p.mixerLock !== null && p.mixerLock.stationId === stationId && p.mixerLock.slot === slot
  )
}

/**
 * Why nobody but `playerId` may touch the can in this slot right now (someone else has the mixer
 * panel open), or `null` if it's free.
 */
export function slotBusyReason(
  state: GameState,
  stationId: string,
  slot: number,
  playerId: PlayerId
): string | null {
  const user = mixerUser(state, stationId, slot)
  if (user && user.id !== playerId) return 'Your partner is using the mixer.'
  return null
}

/** True if the can can go through the mixer panel (it has a sheen and no lid). */
export function canBeMixed(can: Readonly<Pick<CanContents, 'sheen' | 'state'>>): boolean {
  return can.sheen !== null && (can.state === 'empty' || can.state === 'mixing')
}

/**
 * True if the can in the mixer could take more paint through the panel (see `canBeMixed`): below
 * the can's capacity.
 */
export function canTakeMorePaint(
  can: Readonly<Pick<CanContents, 'sheen' | 'state' | 'ounces'>>,
  config: Config = CONFIG
): boolean {
  return canBeMixed(can) && totalOunces(can.ounces) < canCapacityUnits(config)
}

/** Opens the mixer panel for the can in a mixer slot and holds the player there. */
export function openMixer(
  state: GameState,
  playerId: PlayerId,
  stationId: string,
  slot: number
): Outcome<GameState> {
  const player = findPlayer(state, playerId)
  const station = state.layout.stations.find((s) => s.id === stationId)
  if (!player || !station || station.type !== 'mixer') return refuse('No mixer here.')
  if (player.mixerLock) return refuse('The mixer panel is already open.')
  if (state.cans.some((c) => c.location.kind === 'player' && c.location.playerId === playerId)) {
    return refuse('Put the can down first.')
  }
  const can = canInSlot(state, stationId, slot)
  if (!can) return refuse('The mixer is empty.')
  const busy = slotBusyReason(state, stationId, slot, playerId)
  if (busy) return refuse(busy)
  if (can.sheen === null) return refuse('Choose a sheen first.')
  if (!canBeMixed(can)) return refuse('The lid is already on.')
  return ok(setLock(state, playerId, { stationId, slot, canId: can.id, pouring: null }))
}

/** Closes the player's mixer panel (the can stays in the mixer as it is). */
export function releaseMixerLock(state: GameState, playerId: PlayerId): GameState {
  return mixerLockOf(state, playerId) ? setLock(state, playerId, null) : state
}

/** Lets every player go from the mixer panel (e.g. when a game is carried on from a save). */
export function releaseAllMixerLocks(state: GameState): GameState {
  if (state.players.every((p) => p.mixerLock === null)) return state
  return { ...state, players: state.players.map((p) => ({ ...p, mixerLock: null })) }
}

/** The locked player's can, if it's still in the mixer slot they're held at. */
function lockedCan(state: GameState, lock: MixerLock): Can | undefined {
  const can = canInSlot(state, lock.stationId, lock.slot)
  return can && can.id === lock.canId ? can : undefined
}

/** Pours the paint out of the can at the player's open mixer panel (wasted). */
export function emptyMixerCan(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): Outcome<GameState> {
  const lock = mixerLockOf(state, playerId)
  if (!lock) return refuse('The mixer panel is not open.')
  const can = lockedCan(state, lock)
  if (!can) return refuse('The can is gone.')
  const result = pourOut(can, config)
  if (!result.ok) return result
  log.info('Paint poured out', { playerId, canId: can.id, wasted: result.value.wasted })
  return ok(
    recordWaste(
      { ...state, cans: state.cans.map((c) => (c.id === can.id ? result.value.can : c)) },
      result.value.wasted
    )
  )
}

/**
 * "Take the can": closes the player's mixer panel and puts its can in their hands, as it is.
 * Refused if the can is gone or their hands are full.
 */
export function takeFromMixer(state: GameState, playerId: PlayerId): Outcome<GameState> {
  const lock = mixerLockOf(state, playerId)
  if (!lock) return refuse('The mixer panel is not open.')
  const can = lockedCan(state, lock)
  if (!can) return refuse('The can is gone.')
  if (state.cans.some((c) => c.location.kind === 'player' && c.location.playerId === playerId)) {
    return refuse('Your hands are full.')
  }
  log.info('Can taken from the mixer', { playerId, canId: can.id })
  const taken: Can = { ...can, location: { kind: 'player', playerId } }
  return ok({
    ...setLock(state, playerId, null),
    cans: state.cans.map((c) => (c.id === can.id ? taken : c)),
  })
}

function ingredientName(id: IngredientId, config: Config): string {
  return config.ingredients.find((i) => i.id === id)?.name ?? id
}

/** What can be poured into a can: what's in it, and the unlocked ingredients with their stock. */
export interface PourLimits {
  /** Hundredths of an ounce already in the can. */
  ounces: Readonly<Can['ounces']>
  sheen: Can['sheen']
  /** The unlocked ingredients, in display order, with the hundredths of an ounce in stock. */
  ingredients: readonly { id: IngredientId; available: number }[]
}

/**
 * The limits for pouring into a can in this game: the unlocked ingredients and what's left in
 * each of their canisters at the mixer the can is in (5.10; none if it isn't in one).
 */
export function pourLimits(state: GameState, can: Readonly<Can>): PourLimits {
  const where = can.location
  const canisters = where.kind === 'slot' ? canistersOf(state.front, where.stationId) : noOunces()
  return {
    ounces: can.ounces,
    sheen: can.sheen,
    ingredients: state.unlocks.ingredients.map((id) => ({
      id,
      available: Math.max(0, canisters[id]),
    })),
  }
}

/**
 * Why holding `ingredient`'s key at the panel would pour nothing now (no sheen, the can full, the
 * ingredient locked or out of stock), or `null` if it would pour. Shared by the sim and the panel.
 */
export function pourProblem(
  limits: Readonly<PourLimits>,
  ingredient: IngredientId,
  config: Config = CONFIG
): string | null {
  if (limits.sheen === null) return 'Choose a sheen first.'
  if (totalOunces(limits.ounces) >= canCapacityUnits(config)) return 'The can is full.'
  const entry = limits.ingredients.find((i) => i.id === ingredient)
  if (!entry) return `${ingredientName(ingredient, config)} is locked.`
  if (entry.available < 1) return `The ${ingredientName(ingredient, config)} canister is empty.`
  return null
}

/**
 * One tick of a player's canister key at the mixer panel: pours `ingredient` (or nothing, with
 * `null`) into the can at their panel at the mixer's rate, as much as the stock and the can allow,
 * and records what went in (`MixerLock.pouring`). Without an open panel, nothing happens.
 */
export function pourAtPanel(
  state: GameState,
  playerId: PlayerId,
  ingredient: IngredientId | null,
  config: Config = CONFIG
): GameState {
  const lock = mixerLockOf(state, playerId)
  if (!lock) return state
  const stopped =
    lock.pouring === null ? state : setLock(state, playerId, { ...lock, pouring: null })
  if (ingredient === null) return stopped
  const can = lockedCan(state, lock)
  const station = state.layout.stations.find((s) => s.id === lock.stationId)
  if (!can || !station || !canBeMixed(can)) return stopped
  const result = pourIngredient(stopped, can.id, ingredient, pourRate(station, config), config)
  if (!result.ok) {
    if (lock.pouring !== null) {
      log.debug('Pour stopped', { playerId, canId: can.id, reason: result.reason })
    }
    return stopped
  }
  return setLock(result.value.state, playerId, { ...lock, pouring: ingredient })
}

/**
 * Runs a mixer panel command (`mixerCancel`, `mixerEmpty`, `mixerTake`) for a player, or returns
 * `state` if it's refused. Cancel and Take always let the player go, even when refused, so the
 * panel never stays stuck.
 */
export function applyMixerCommand(
  state: GameState,
  playerId: PlayerId,
  input: Readonly<PlayerInput>,
  config: Config = CONFIG
): GameState {
  if (!mixerLockOf(state, playerId)) {
    log.debug('Command rejected', {
      playerId,
      action: input.action ?? 'none',
      reason: 'panel not open',
    })
    return state
  }
  switch (input.action) {
    case 'mixerCancel':
      return releaseMixerLock(state, playerId)
    case 'mixerEmpty': {
      const result = emptyMixerCan(state, playerId, config)
      if (result.ok) return result.value
      log.debug('Command rejected', { playerId, action: input.action, reason: result.reason })
      return state
    }
    case 'mixerTake': {
      const result = takeFromMixer(state, playerId)
      if (result.ok) return result.value
      log.debug('Command rejected', { playerId, action: input.action, reason: result.reason })
      return releaseMixerLock(state, playerId)
    }
    default:
      return state
  }
}

/** Lets go of players whose mixer panel's can is no longer in that mixer. */
export function expireMixerLocks(state: GameState): GameState {
  if (state.players.every((p) => p.mixerLock === null)) return state
  const players = state.players.map((p) =>
    p.mixerLock && !lockedCan(state, p.mixerLock) ? { ...p, mixerLock: null } : p
  )
  return players.some((p, i) => p !== state.players[i]) ? { ...state, players } : state
}
