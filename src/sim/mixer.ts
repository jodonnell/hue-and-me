import {
  baseOpen,
  canInSlot,
  pigmentProblem,
  pourBaseLiquid,
  pourIngredient,
  pourOut,
  readyForPigments,
  scoopPowder,
  type Outcome,
} from './cans'
import { CONFIG, flowUnits, POUR_FLOW_FULL, pourEase, type Config } from './config'
import { pourRate } from './equipment'
import { recordWaste } from './ledger'
import { log } from './log'
import { BASE_LIQUID_IDS, INGREDIENT_IDS, canCapacityUnits, mixTotal, noOunces } from './paint'
import { canistersOf } from './restocking'
import type {
  BaseLiquidId,
  Can,
  CanContents,
  GameState,
  IngredientId,
  MixerLock,
  Player,
  PlayerId,
  PlayerInput,
  PourFlow,
  PourId,
  Station,
} from './types'

/*
 * The mixer (Mixing spec step 2), a dispenser since 5.4. Putting a can with a sheen and room for
 * more paint into the mixer (interact) opens that player's mixer panel at once, and interact on
 * such a can in the mixer opens it again, however it's going (it may pass through another color on
 * the way to its own); a can filled to the brim is picked up instead, as is any can taken with
 * the panel's Take the can (see `actionsAt` in `interaction.ts`). The panel holds the player in place (`Player.mixerLock`);
 *
 * The base station (8.1) works the same way through the same lock: an empty can (or a base not
 * yet mixed) put in it opens its panel, where `water` and `resin` pour like canisters (water
 * without limit, resin from the station's canister, 8.4) and `baseScoop` adds a scoop of matting
 * powder. The mixer only takes a can whose base is mixed ("Prepare a base first", "Mix the base
 * first").
 * nobody else can use or empty that mixer, or take its can, meanwhile.
 *
 * Pouring is held input, not a command: each tick a player at the panel holds a canister's key
 * (`PlayerInput.pour`), the mixer pours that ingredient into the can at its rate (`pourRate`,
 * hundredths of an ounce a tick) from that mixer's canister of it (5.10: each mixer has its own,
 * refilled with cartridges from the warehouse, see `restocking.ts`). The flow eases (5.11,
 * `MixerLock.flow`): it starts slow and speeds up evenly to the full rate while the key is held,
 * and after the key is let go it keeps pouring a moment, slowing evenly to a stop (see
 * `pourEase`). Holding another canister's key meanwhile waits for that tail to run out first. It
 * stops at once when the canister runs dry, the can is full (`mixing.canCapacityOunces`), the
 * panel closes, the can is taken or emptied, or production stops. One ingredient at a time.
 * `MixerLock.pouring` records what went in on the last tick. "Take the can" (`mixerTake`) hands the can over as it is, Cancel leaves it in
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
  ingredient: PourId
  playerId: PlayerId
  /** How fast it pours (5.11): the share of the mixer's full rate, above 0 and up to 1. */
  flow: number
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
            flow: (p.mixerLock.flow?.level ?? POUR_FLOW_FULL) / POUR_FLOW_FULL,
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

/** True if the can can go through the mixer panel (8.1: its base is mixed, and no lid). */
export function canBeMixed(can: Readonly<Pick<CanContents, 'state'>>): boolean {
  return readyForPigments(can)
}

/** True for the stations with a panel the player is held at: mixers and the base station. */
export function hasPanel(station: Readonly<Pick<Station, 'type'>>): boolean {
  return station.type === 'mixer' || station.type === 'baseStation'
}

/**
 * True if `station`'s panel works on the can (8.1): the base station a can whose base isn't mixed
 * yet, a mixer one whose base is (and no lid).
 */
export function panelTakes(
  station: Readonly<Pick<Station, 'type'>>,
  can: Readonly<Pick<CanContents, 'state'>>
): boolean {
  if (station.type === 'baseStation') return baseOpen(can)
  return station.type === 'mixer' && canBeMixed(can)
}

/**
 * True if the can in the mixer (or base station, 8.1) could take more through the panel (see
 * `panelTakes`): below the can's capacity. 8.1: an unmixed base at the base station always can,
 * since a scoop of powder takes no room.
 */
export function canTakeMorePaint(
  can: Readonly<Pick<CanContents, 'state' | 'ounces' | 'water' | 'resin'>>,
  config: Config = CONFIG,
  station: Readonly<Pick<Station, 'type'>> = { type: 'mixer' }
): boolean {
  if (!panelTakes(station, can)) return false
  return station.type === 'baseStation' || mixTotal(can) < canCapacityUnits(config)
}

/** Why the station's panel won't take the can (8.1), or `null` if it will. */
export function panelProblem(
  station: Readonly<Pick<Station, 'type'>>,
  can: Readonly<Pick<CanContents, 'state'>>
): string | null {
  if (station.type === 'mixer') return pigmentProblem(can)
  if (baseOpen(can)) return null
  if (can.state === 'baseShaking') return 'The base is in the shaker.'
  return canBeMixed(can) ? 'The base is already mixed.' : 'The lid is already on.'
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
  if (!player || !station || !hasPanel(station)) return refuse('No mixer here.')
  if (player.mixerLock) return refuse('The mixer panel is already open.')
  if (state.cans.some((c) => c.location.kind === 'player' && c.location.playerId === playerId)) {
    return refuse('Put the can down first.')
  }
  const can = canInSlot(state, stationId, slot)
  if (!can) return refuse('The mixer is empty.')
  const busy = slotBusyReason(state, stationId, slot, playerId)
  if (busy) return refuse(busy)
  const problem = panelProblem(station, can)
  if (problem) return refuse(problem)
  return ok(setLock(state, playerId, { stationId, slot, canId: can.id, pouring: null, flow: null }))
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
  // Emptying cuts the flow: no tail lands in the emptied can.
  const stopped = setLock(state, playerId, { ...lock, pouring: null, flow: null })
  return ok(
    recordWaste(
      { ...stopped, cans: stopped.cans.map((c) => (c.id === can.id ? result.value.can : c)) },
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
  water: number
  resin: number
  state: Can['state']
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
    water: can.water,
    resin: can.resin,
    state: can.state,
    ingredients: state.unlocks.ingredients.map((id) => ({
      id,
      available: Math.max(0, canisters[id]),
    })),
  }
}

/**
 * Why holding `ingredient`'s key at the panel would pour nothing now (no mixed base, the can full,
 * the ingredient locked or out of stock), or `null` if it would pour. Shared by the sim and the
 * panel.
 */
export function pourProblem(
  limits: Readonly<PourLimits>,
  ingredient: IngredientId,
  config: Config = CONFIG
): string | null {
  const pigments = pigmentProblem(limits)
  if (pigments) return pigments
  if (mixTotal(limits) >= canCapacityUnits(config)) return 'The can is full.'
  const entry = limits.ingredients.find((i) => i.id === ingredient)
  if (!entry) return `${ingredientName(ingredient, config)} is locked.`
  if (entry.available < 1) return `The ${ingredientName(ingredient, config)} canister is empty.`
  return null
}

/**
 * The mixer's flow for the next tick (5.11): with `held` (the canister key held this tick, or
 * `null`), the flow speeds up toward the full rate; a flow of another ingredient, or with no key
 * held, slows toward a stop first (a key held for another ingredient starts once it has stopped).
 * `null` when nothing flows.
 */
export function nextPourFlow(
  flow: Readonly<PourFlow> | null,
  held: PourId | null,
  config: Config = CONFIG
): PourFlow | null {
  const ease = pourEase(config)
  if (flow && flow.ingredient !== held) {
    const level = flow.level - ease.down
    if (level > 0) return { ingredient: flow.ingredient, level }
    return held === null ? null : { ingredient: held, level: ease.start }
  }
  if (held === null) return null
  return {
    ingredient: held,
    level: flow ? Math.min(POUR_FLOW_FULL, flow.level + ease.up) : ease.start,
  }
}

/**
 * Hundredths of an ounce a mixer pouring `rate` a tick (at full flow) pours in all from a
 * standing start with a key held for `heldTicks` ticks and then let go, tail included, with
 * nothing in the way (no canister or can limit). A tap is one tick.
 */
export function easedPourUnits(heldTicks: number, rate: number, config: Config = CONFIG): number {
  let flow: PourFlow | null = null
  let total = 0
  for (let tick = 0; tick < heldTicks || flow !== null; tick++) {
    flow = nextPourFlow(flow, tick < heldTicks ? 'white' : null, config)
    total += flowUnits(rate, flow?.level ?? 0)
  }
  return total
}

/**
 * Ticks to hold a canister's key (at least 1) so that the pour, tail included, comes closest to
 * `units` hundredths of an ounce at a mixer pouring `rate` a tick (the fewer ticks on a tie).
 */
export function holdTicksFor(units: number, rate: number, config: Config = CONFIG): number {
  let best = 1
  let bestOff = Math.abs(easedPourUnits(1, rate, config) - units)
  for (let ticks = 2; ; ticks++) {
    const poured = easedPourUnits(ticks, rate, config)
    const off = Math.abs(poured - units)
    if (off < bestOff) {
      best = ticks
      bestOff = off
    }
    if (poured >= units) return best
  }
}

/**
 * One tick of a player's canister key at the mixer panel: eases the mixer's flow (see
 * `nextPourFlow`) with `ingredient` held (or nothing, with `null`), pours what flows this tick
 * into the can at their panel, as much as the canister and the can allow, and records what went
 * in (`MixerLock.pouring`). A pour that can't go on (the canister dry, the can full or gone)
 * stops dead. Without an open panel, nothing happens.
 */
export function pourAtPanel(
  state: GameState,
  playerId: PlayerId,
  ingredient: PourId | null,
  config: Config = CONFIG
): GameState {
  const lock = mixerLockOf(state, playerId)
  if (!lock) return state
  const stopped =
    lock.pouring === null && lock.flow === null
      ? state
      : setLock(state, playerId, { ...lock, pouring: null, flow: null })
  const flow = nextPourFlow(lock.flow, ingredient, config)
  if (flow === null) return stopped
  const can = lockedCan(state, lock)
  const station = state.layout.stations.find((s) => s.id === lock.stationId)
  if (!can || !station || !panelTakes(station, can)) return stopped
  const units = flowUnits(pourRate(station, config), flow.level)
  // 8.1: water and resin pour at the base station, pigments at a mixer; nothing else does.
  const liquid = BASE_LIQUID_IDS.find((id) => id === flow.ingredient)
  const pigment = INGREDIENT_IDS.find((id) => id === flow.ingredient)
  const result =
    station.type === 'baseStation'
      ? liquid
        ? pourBaseLiquid(stopped, can.id, liquid, units, config)
        : refuse<{ state: GameState; poured: number }>('Only water and resin pour here.')
      : pigment
        ? pourIngredient(stopped, can.id, pigment, units, config)
        : refuse<{ state: GameState; poured: number }>('That pours at the base station.')
  if (!result.ok) {
    if (lock.pouring !== null) {
      log.debug('Pour stopped', { playerId, canId: can.id, reason: result.reason })
    }
    return stopped
  }
  return setLock(result.value.state, playerId, { ...lock, pouring: flow.ingredient, flow })
}

/**
 * A tick in which a player's mixer doesn't pour: with `cut`, the flow stops at once (production
 * stopped); without, it waits as it is for their next input (none came this tick, see
 * `PlayerInput.missing`).
 */
export function holdPour(state: GameState, playerId: PlayerId, cut: boolean): GameState {
  const lock = mixerLockOf(state, playerId)
  if (!lock || (lock.pouring === null && (!cut || lock.flow === null))) return state
  return setLock(state, playerId, { ...lock, pouring: null, flow: cut ? null : lock.flow })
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
    case 'baseScoop': {
      const result = scoopAtPanel(state, playerId, config)
      if (result.ok) return result.value
      log.debug('Command rejected', { playerId, action: input.action, reason: result.reason })
      return state
    }
    default:
      return state
  }
}

/** Adds a scoop of matting powder to the can at the player's open base station panel (8.1). */
export function scoopAtPanel(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): Outcome<GameState> {
  const lock = mixerLockOf(state, playerId)
  if (!lock) return refuse('The panel is not open.')
  const station = state.layout.stations.find((s) => s.id === lock.stationId)
  if (!station || station.type !== 'baseStation')
    return refuse('Powder goes in at the base station.')
  const can = lockedCan(state, lock)
  if (!can) return refuse('The can is gone.')
  const result = scoopPowder(state, can.id, config)
  if (result.ok) log.info('Powder scooped', { playerId, canId: can.id, scoops: can.scoops + 1 })
  return result
}

/**
 * Why holding a base liquid's key at the base station's panel would pour nothing now (8.1: the
 * base already mixed, the can full, the station's resin canister empty), or `null` if it would
 * pour. Shared by the sim and the panel.
 */
export function basePourProblem(
  can: Readonly<Pick<CanContents, 'state' | 'ounces' | 'water' | 'resin'>>,
  liquid: BaseLiquidId,
  resinInCanister: number,
  config: Config = CONFIG
): string | null {
  if (!baseOpen(can)) return panelProblem({ type: 'baseStation' }, can)
  if (mixTotal(can) >= canCapacityUnits(config)) return 'The can is full.'
  if (liquid === 'resin' && resinInCanister < 1) return 'The resin canister is empty.'
  return null
}

/** Lets go of players whose mixer panel's can is no longer in that mixer. */
export function expireMixerLocks(state: GameState): GameState {
  if (state.players.every((p) => p.mixerLock === null)) return state
  const players = state.players.map((p) =>
    p.mixerLock && !lockedCan(state, p.mixerLock) ? { ...p, mixerLock: null } : p
  )
  return players.some((p, i) => p !== state.players[i]) ? { ...state, players } : state
}
