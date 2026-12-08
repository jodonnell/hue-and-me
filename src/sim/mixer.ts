import { canInSlot, pourIngredient, pourOut, type Outcome } from './cans'
import { CONFIG, pourTicks, type Config } from './config'
import { ouncesPerPour } from './equipment'
import { recordWaste } from './ledger'
import { log } from './log'
import { INGREDIENT_IDS, toOunces, totalOunces } from './paint'
import type {
  Can,
  CanContents,
  GameState,
  IngredientId,
  MixerLock,
  MixerPour,
  Ounces,
  Player,
  PlayerId,
  PlayerInput,
  SheenId,
} from './types'

/*
 * The mixer (Mixing spec step 2). Putting a can with a sheen that isn't full into the mixer
 * (interact) opens that player's mixer panel at once, and interact on such a can in the mixer
 * opens it again; a full can is picked up instead (see `actionsAt` in `interaction.ts`). The
 * panel holds the player in place (`Player.mixerLock`); nobody else can use or empty that
 * mixer, or take its can, meanwhile. The panel's "Take the can" (`mixerTake`) hands a partly
 * filled can back. The pours the player enters stay on their own machine (the
 * session and UI), never in `GameState`, until Dispense sends them all in one command. The sim
 * checks them (unlocked ingredients, enough stock, no overfill, can still there) and pours one
 * ounce every `pourTicks(config)` ticks (`GameState.pours`); the can can't be taken out until it
 * is done. Dispense and Cancel let the player go at once.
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

/** The pour running at a mixer slot, if any. */
export function pourAt(state: GameState, stationId: string, slot: number): MixerPour | undefined {
  return state.pours.find((p) => p.stationId === stationId && p.slot === slot)
}

/** The player with the panel open at a mixer slot, if any. */
export function mixerUser(state: GameState, stationId: string, slot: number): Player | undefined {
  return state.players.find(
    (p) => p.mixerLock !== null && p.mixerLock.stationId === stationId && p.mixerLock.slot === slot
  )
}

/**
 * Why nobody but `playerId` may touch the can in this slot right now (it's pouring, or someone
 * else has the mixer panel open), or `null` if it's free.
 */
export function slotBusyReason(
  state: GameState,
  stationId: string,
  slot: number,
  playerId: PlayerId
): string | null {
  if (pourAt(state, stationId, slot)) return 'The mixer is pouring.'
  const user = mixerUser(state, stationId, slot)
  if (user && user.id !== playerId) return 'Your partner is using the mixer.'
  return null
}

/** True if the can can go through the mixer panel (it has a sheen and no lid). */
export function canBeMixed(can: Readonly<Pick<CanContents, 'sheen' | 'state'>>): boolean {
  return can.sheen !== null && (can.state === 'empty' || can.state === 'mixing')
}

/** True if the can in the mixer could take more paint through the panel (see `canBeMixed`). */
export function canTakeMorePaint(
  can: Readonly<Pick<CanContents, 'sheen' | 'state' | 'ounces'>>,
  config: Config = CONFIG
): boolean {
  return canBeMixed(can) && totalOunces(can.ounces) < config.canSizeOunces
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
  return ok(setLock(state, playerId, { stationId, slot, canId: can.id }))
}

/** Closes the player's mixer panel without pouring anything. */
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
  if (pourAt(state, lock.stationId, lock.slot)) return refuse('The mixer is pouring.')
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
 * "Take the can": closes the player's mixer panel and puts its can in their hands (whatever was
 * entered and not dispensed is forgotten). Refused while it pours or if the can is gone.
 */
export function takeFromMixer(state: GameState, playerId: PlayerId): Outcome<GameState> {
  const lock = mixerLockOf(state, playerId)
  if (!lock) return refuse('The mixer panel is not open.')
  const can = lockedCan(state, lock)
  if (!can) return refuse('The can is gone.')
  if (pourAt(state, lock.stationId, lock.slot)) return refuse('The mixer is pouring.')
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

/** Ounces of each ingredient still to be poured by every running mixer. */
export function queuedOunces(state: GameState): Ounces {
  const queued = toOunces({})
  for (const pour of state.pours) for (const id of pour.queue) queued[id]++
  return queued
}

function ingredientName(id: IngredientId, config: Config): string {
  return config.ingredients.find((i) => i.id === id)?.name ?? id
}

/** What a list of pours is checked against: the can and what may still be poured into it. */
export interface PourLimits {
  /** Ounces already in the can. */
  ounces: Readonly<Ounces>
  sheen: SheenId | null
  /** The unlocked ingredients with the ounces in stock not yet promised to a running mixer. */
  ingredients: readonly { id: IngredientId; available: number }[]
}

/**
 * Why these pours can't go into a can with these limits (no sheen, nothing to pour, overfill,
 * a locked ingredient, not enough left), or `null` if they can. Shared by the sim's Dispense
 * check and the mixer panel, which checks entries before sending them.
 */
export function poursProblem(
  limits: Readonly<PourLimits>,
  pours: readonly IngredientId[],
  config: Config = CONFIG
): string | null {
  if (limits.sheen === null) return 'Choose a sheen first.'
  if (pours.length === 0) return 'Add some paint first.'
  if (totalOunces(limits.ounces) + pours.length > config.canSizeOunces) {
    return 'That would overfill the can.'
  }
  const wanted = toOunces({})
  for (const id of pours) {
    if (!INGREDIENT_IDS.includes(id)) return 'Unknown ingredient.'
    if (!limits.ingredients.some((i) => i.id === id)) {
      return `${ingredientName(id, config)} is locked.`
    }
    wanted[id]++
  }
  for (const entry of limits.ingredients) {
    if (wanted[entry.id] > entry.available) {
      return `Not enough ${ingredientName(entry.id, config)} left.`
    }
  }
  return null
}

/** The limits for pouring into a can in this game: unlocked ingredients, stock less promised. */
export function pourLimits(state: GameState, can: Readonly<Can>): PourLimits {
  const queued = queuedOunces(state)
  return {
    ounces: can.ounces,
    sheen: can.sheen,
    ingredients: state.unlocks.ingredients.map((id) => ({
      id,
      available: Math.max(0, state.stock.ounces[id] - queued[id]),
    })),
  }
}

/**
 * Why Dispense with these pours would be refused for this player, or `null` if it would start
 * pouring: the panel must be open, the can still in the mixer and not pouring or lidded, and the
 * pours must pass `poursProblem`.
 */
export function dispenseProblem(
  state: GameState,
  playerId: PlayerId,
  pours: readonly IngredientId[],
  config: Config = CONFIG
): string | null {
  const lock = mixerLockOf(state, playerId)
  if (!lock) return 'The mixer panel is not open.'
  const can = lockedCan(state, lock)
  if (!can) return 'The can is gone.'
  if (pourAt(state, lock.stationId, lock.slot)) return 'The mixer is pouring.'
  if (!canBeMixed(can)) return can.sheen === null ? 'Choose a sheen first.' : 'The lid is on.'
  return poursProblem(pourLimits(state, can), pours, config)
}

/**
 * Dispense: starts pouring `pours` into the can at the player's mixer panel, one ounce every
 * `pourTicks` ticks from now, and lets the player go. Refused (nothing poured) if
 * `dispenseProblem` finds a reason; the caller decides whether to let the player go anyway.
 */
export function dispense(
  state: GameState,
  playerId: PlayerId,
  pours: readonly IngredientId[],
  config: Config = CONFIG
): Outcome<GameState> {
  const problem = dispenseProblem(state, playerId, pours, config)
  if (problem) return refuse(problem)
  const lock = mixerLockOf(state, playerId) as MixerLock
  const pour: MixerPour = {
    stationId: lock.stationId,
    slot: lock.slot,
    canId: lock.canId,
    queue: [...pours],
    nextPourTick: state.tick + pourTicks(config),
  }
  log.info('Mixer pouring', { playerId, canId: lock.canId, ounces: pours.length })
  return ok({ ...setLock(state, playerId, null), pours: [...state.pours, pour] })
}

/**
 * Runs a mixer panel command (`mixerCancel`, `mixerEmpty`, `mixerDispense`, `mixerTake`) for a
 * player, or returns `state` if it's refused. Cancel, Dispense and Take always let the player go,
 * even when refused, so the panel never stays stuck.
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
    case 'mixerDispense': {
      const result = dispense(state, playerId, input.pours ?? [], config)
      if (result.ok) return result.value
      log.debug('Command rejected', { playerId, action: input.action, reason: result.reason })
      return releaseMixerLock(state, playerId)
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

/**
 * Pours the next ounce at every mixer whose time has come (`state.tick` is the tick just
 * reached; an advanced mixer pours more than one at a time, see `ouncesPerPour`) and drops pours
 * that are done. A pour whose can went missing, or that can't go on (which the checks at
 * Dispense should rule out), stops and is logged.
 */
export function advancePours(state: GameState, config: Config = CONFIG): GameState {
  if (state.pours.length === 0) return state
  let next = state
  const pours: MixerPour[] = []
  for (const pour of state.pours) {
    if (state.tick < pour.nextPourTick) {
      pours.push(pour)
      continue
    }
    const station = state.layout.stations.find((s) => s.id === pour.stationId)
    const count = station ? ouncesPerPour(station, config) : 1
    let queue = pour.queue
    let stopped = false
    for (let i = 0; i < count && queue.length > 0 && !stopped; i++) {
      const can = canInSlot(next, pour.stationId, pour.slot)
      const [ingredient, ...rest] = queue
      if (!can || can.id !== pour.canId || ingredient === undefined) {
        log.warn('Mixer pour stopped: can missing', { canId: pour.canId })
        stopped = true
        break
      }
      const result = pourIngredient(next, can.id, ingredient, config)
      if (!result.ok) {
        log.warn('Mixer pour stopped', { canId: can.id, reason: result.reason })
        stopped = true
        break
      }
      next = result.value
      queue = rest
    }
    if (!stopped && queue.length > 0) {
      pours.push({ ...pour, queue, nextPourTick: pour.nextPourTick + pourTicks(config) })
    }
  }
  return { ...next, pours }
}

/** Lets go of players whose mixer panel's can is no longer in that mixer. */
export function expireMixerLocks(state: GameState): GameState {
  if (state.players.every((p) => p.mixerLock === null)) return state
  const players = state.players.map((p) =>
    p.mixerLock && !lockedCan(state, p.mixerLock) ? { ...p, mixerLock: null } : p
  )
  return players.some((p, i) => p !== state.players[i]) ? { ...state, players } : state
}

/**
 * What a mixer slot's can will hold once its pour is done (its ounces now plus what's still to
 * pour), or `null` with no can there. The icon above the mixer shows this.
 */
export function mixerTargetOunces(
  state: GameState,
  stationId: string,
  slot: number
): Ounces | null {
  const can = canInSlot(state, stationId, slot)
  if (!can) return null
  const target = { ...can.ounces }
  const pour = pourAt(state, stationId, slot)
  if (pour && pour.canId === can.id) for (const id of pour.queue) target[id]++
  return target
}
