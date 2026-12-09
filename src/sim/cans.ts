import { CONFIG, hammerTicks, shakeTicks, type Config } from './config'
import { MACHINE_KINDS } from './machineKinds'
import { canistersOf, fullFrontForFree, withCanisters } from './restocking'
import {
  INGREDIENT_IDS,
  SHEEN_IDS,
  canCapacityUnits,
  materialCost,
  noOunces,
  recipeOunces,
  sheenCost,
  toOunces,
  toUnits,
  totalOunces,
} from './paint'
import type {
  Can,
  CanContents,
  CanLocation,
  CanState,
  FrontStock,
  GameState,
  IngredientId,
  MixerCanisters,
  Ounces,
  PlayerId,
  SheenId,
  Stock,
  UnlockGroup,
  Unlocks,
} from './types'
import { upgradedConfig } from './upgrades'

/*
 * The can model (the Mixing spec): every production step is a validated transition here, and the shared
 * stock and unlocks that production checks and uses up.
 *
 * Can transitions take a can's contents and return the changed contents, or a refusal with a
 * reason a player can read ("Pour some paint first."). They never change the input. Steps that
 * use up stock (taking a can, choosing a sheen, pouring) work on the whole `GameState`, so the
 * stock and the can change together or not at all.
 */

/** A transition's outcome: the new value, or why it was refused. */
export type Outcome<T> = { ok: true; value: T } | { ok: false; reason: string }

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

/** Every can state, in production order. */
export const CAN_STATES: readonly CanState[] = [
  'empty',
  'mixing',
  'looseLid',
  'hammering',
  'sealed',
  'shaking',
  'finished',
  'ready',
  'stored',
]

/** The contents of a new empty can: no sheen, no paint, costing one empty can. */
export function emptyCanContents(config: Config = CONFIG): CanContents {
  return {
    sheen: null,
    ounces: noOunces(),
    state: 'empty',
    hammerTicks: 0,
    shakeTicks: 0,
    cost: config.pricing.canCost,
  }
}

/** A sealed, shaken can of a catalog color: what production makes (for tests and restores). */
export function finishedCanContents(
  code: string,
  sheen: SheenId,
  config: Config = CONFIG
): CanContents {
  const color = config.colors.find((c) => c.code === code)
  if (!color) throw new Error(`Unknown color ${code}`)
  const ounces = recipeOunces(color, config)
  return {
    sheen,
    ounces,
    state: 'finished',
    hammerTicks: hammerTicks(config),
    shakeTicks: shakeTicks(config),
    cost: materialCost(ounces, sheen, config),
  }
}

/** Just the contents of a can (or stored can), copied: no id, location or slot. */
export function contentsOf(can: Readonly<CanContents>): CanContents {
  return {
    sheen: can.sheen,
    ounces: { ...can.ounces },
    state: can.state,
    hammerTicks: can.hammerTicks,
    shakeTicks: can.shakeTicks,
    cost: can.cost,
  }
}

/** True if there's paint in the can (a lid goes on any can with paint, 5.4). */
export function hasPaint(can: Readonly<Pick<CanContents, 'ounces'>>): boolean {
  return totalOunces(can.ounces) > 0
}

/** States in which the lid has been hammered shut. */
export const SEALED_STATES: ReadonlySet<CanState> = new Set([
  'sealed',
  'shaking',
  'finished',
  'ready',
  'stored',
])

/** States with a lid on that isn't hammered shut yet. */
export const LOOSE_LID_STATES: ReadonlySet<CanState> = new Set(['looseLid', 'hammering'])

/** True if the can's lid is on but not yet hammered shut. */
export function canBeHammered(can: Readonly<Pick<CanContents, 'state'>>): boolean {
  return LOOSE_LID_STATES.has(can.state)
}

/** States after shaking. */
const SHAKEN_STATES: ReadonlySet<CanState> = new Set(['finished', 'ready', 'stored'])

/**
 * Why a can's contents can't exist, or `null` if they could: the sim only ever makes contents
 * that pass, so snapshots and saves are checked with this. Whole, non-negative hundredths of an
 * ounce totalling at most the can's capacity; paint only with a sheen; a lid only on a can with
 * paint; hammer and shake progress
 * that fit the state; and a cost equal to the material cost of the contents (`materialCost`):
 * a can's cost is always what's in it now, at current prices.
 */
export function canContentsProblem(
  can: Readonly<CanContents>,
  config: Config = CONFIG
): string | null {
  const problem = progressProblem(can, config)
  if (problem !== null) return problem
  return can.cost === materialCost(can.ounces, can.sheen, config) ? null : 'wrong cost'
}

/** `canContentsProblem` without the cost check. */
function progressProblem(can: Readonly<CanContents>, config: Config): string | null {
  if (!CAN_STATES.includes(can.state)) return 'unknown state'
  if (can.sheen !== null && !SHEEN_IDS.includes(can.sheen)) return 'unknown sheen'
  for (const id of INGREDIENT_IDS) {
    const oz = can.ounces[id]
    if (!Number.isSafeInteger(oz) || oz < 0) return 'bad ounces'
  }
  const total = totalOunces(can.ounces)
  if (total > canCapacityUnits(config)) return 'overfilled'
  const hammer = can.hammerTicks
  const shake = can.shakeTicks
  const hammerTotal = hammerTicks(config)
  const shakeTotal = shakeTicks(config)
  if (!Number.isSafeInteger(hammer) || hammer < 0 || hammer > hammerTotal) return 'bad hammering'
  if (!Number.isSafeInteger(shake) || shake < 0 || shake > shakeTotal) return 'bad shaking'

  if (can.state === 'empty') {
    return total === 0 && hammer === 0 && shake === 0 ? null : 'empty can with paint or a lid'
  }
  if (can.sheen === null) return 'paint without a sheen'
  if (can.state === 'mixing') {
    return total > 0 && hammer === 0 && shake === 0 ? null : 'bad mixing can'
  }
  if (total === 0) return 'lid on a can with no paint'
  switch (can.state) {
    case 'looseLid':
      return hammer === 0 && shake === 0 ? null : 'bad loose lid'
    case 'hammering':
      return hammer > 0 && hammer < hammerTotal && shake === 0 ? null : 'bad hammering'
  }
  if (hammer !== hammerTotal) return 'sealed can not fully hammered'
  if (can.state === 'sealed') return shake === 0 ? null : 'sealed can already shaken'
  if (can.state === 'shaking') return null
  return shake === shakeTotal ? null : 'finished can not fully shaken'
}

/**
 * Brings saved progress in line with the current config, so retuning the hammer or shaker time
 * doesn't break saved cans: sealed cans count as fully hammered, finished ones as fully shaken,
 * and part-done progress is kept inside the new limits. Everything else is left as it is.
 */
export function normalizeCanProgress<T extends CanContents>(can: T, config: Config = CONFIG): T {
  const hammerTotal = hammerTicks(config)
  const shakeTotal = shakeTicks(config)
  const clamp = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) ? Math.min(max, Math.max(min, v)) : v
  let { hammerTicks: hammer, shakeTicks: shake } = can
  if (SEALED_STATES.has(can.state)) hammer = hammerTotal
  else if (can.state === 'hammering') hammer = clamp(hammer, 1, hammerTotal - 1)
  if (SHAKEN_STATES.has(can.state)) shake = shakeTotal
  else if (can.state === 'shaking') shake = clamp(shake, 0, shakeTotal)
  return { ...can, hammerTicks: hammer, shakeTicks: shake }
}

// ---------------------------------------------------------------------------------------------
// Reading untrusted can data (snapshots and saves)

type Fields = Record<string, unknown>

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** An own field (never one inherited through the prototype). */
function ownField(fields: Fields, key: string): unknown {
  return Object.hasOwn(fields, key) ? fields[key] : undefined
}

function wholeNumber(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
    ? value
    : null
}

/** Hundredths of an ounce of every ingredient, each a whole number from 0 to `max`, from untrusted data. */
export function readOunces(value: unknown, max: number): Ounces | null {
  if (!isFields(value)) return null
  const ounces = noOunces()
  for (const id of INGREDIENT_IDS) {
    const oz = wholeNumber(ownField(value, id), max)
    if (oz === null) return null
    ounces[id] = oz
  }
  return ounces
}

/** Stock from untrusted data: every amount a whole number from 0 to `max`. */
export function readStock(value: unknown, max: number): Stock | null {
  if (!isFields(value)) return null
  const emptyCans = wholeNumber(ownField(value, 'emptyCans'), max)
  const ounces = readOunces(ownField(value, 'ounces'), max)
  const rawSheens = ownField(value, 'sheens')
  if (emptyCans === null || !ounces || !isFields(rawSheens)) return null
  const sheens = {} as Record<SheenId, number>
  for (const id of SHEEN_IDS) {
    const units = wholeNumber(ownField(rawSheens, id), max)
    if (units === null) return null
    sheens[id] = units
  }
  return { emptyCans, sheens, ounces }
}

/**
 * The supplies up front (5.10) from untrusted data, or `null`: the can supply and each sheen within
 * their limits (`CONFIG.front`, or `limits`: saves read wider ones and fit them on load), and at
 * most `maxMixers` mixers' canisters with different station ids (a short, non-empty string each)
 * and each canister within a cartridge. Whether those mixers stand in the store is checked where
 * the layout is known.
 */
export function readFront(
  value: unknown,
  maxMixers: number,
  maxIdChars: number,
  config: Config = CONFIG,
  limits: { emptyCans: number; sheenUnits: number; canisterUnits: number } = {
    emptyCans: config.front.emptyCans,
    sheenUnits: config.front.sheenUnits,
    canisterUnits: toUnits(config.front.canisterOunces),
  }
): FrontStock | null {
  if (!isFields(value)) return null
  const emptyCans = wholeNumber(ownField(value, 'emptyCans'), limits.emptyCans)
  const rawSheens = ownField(value, 'sheens')
  const rawCanisters = ownField(value, 'canisters')
  if (emptyCans === null || !isFields(rawSheens) || !Array.isArray(rawCanisters)) return null
  if (rawCanisters.length > maxMixers) return null
  const sheens = {} as Record<SheenId, number>
  for (const id of SHEEN_IDS) {
    const units = wholeNumber(ownField(rawSheens, id), limits.sheenUnits)
    if (units === null) return null
    sheens[id] = units
  }
  const canisters: MixerCanisters[] = []
  for (const entry of rawCanisters as unknown[]) {
    if (!isFields(entry)) return null
    const stationId = ownField(entry, 'stationId')
    const ounces = readOunces(ownField(entry, 'ounces'), limits.canisterUnits)
    if (typeof stationId !== 'string' || stationId.length === 0) return null
    if (stationId.length > maxIdChars || !ounces) return null
    if (canisters.some((c) => c.stationId === stationId)) return null
    canisters.push({ stationId, ounces })
  }
  return { emptyCans, sheens, canisters }
}

/**
 * A can's contents from untrusted data (only the content fields are copied), or `null` unless
 * they pass `canContentsProblem`. With `fitToConfig` (saves, which may come from before a
 * retune), progress is fitted with `normalizeCanProgress` and the cost recomputed at current
 * prices first; without it (snapshots from the same build) they must already match.
 */
export function readCanContents(
  value: unknown,
  config: Config = CONFIG,
  { fitToConfig = false }: { fitToConfig?: boolean } = {}
): CanContents | null {
  if (!isFields(value)) return null
  const rawSheen = ownField(value, 'sheen')
  const sheen = rawSheen === null ? null : SHEEN_IDS.find((s) => s === rawSheen)
  const state = CAN_STATES.find((s) => s === ownField(value, 'state'))
  const ounces = readOunces(ownField(value, 'ounces'), canCapacityUnits(config))
  const hammer = wholeNumber(ownField(value, 'hammerTicks'), Number.MAX_SAFE_INTEGER)
  const shake = wholeNumber(ownField(value, 'shakeTicks'), Number.MAX_SAFE_INTEGER)
  const cost = wholeNumber(ownField(value, 'cost'), Number.MAX_SAFE_INTEGER)
  if (sheen === undefined || !state || !ounces) return null
  if (hammer === null || shake === null || cost === null) return null
  let contents: CanContents = { sheen, ounces, state, hammerTicks: hammer, shakeTicks: shake, cost }
  if (fitToConfig) {
    contents = normalizeCanProgress(contents, config)
    if (progressProblem(contents, config) !== null) return null
    contents = { ...contents, cost: materialCost(ounces, sheen, config) }
  }
  return canContentsProblem(contents, config) === null ? contents : null
}

// ---------------------------------------------------------------------------------------------
// Can transitions (no stock involved)

/** Choose a sheen for an empty can (Mixing spec step 1). Stock is handled by `applySheen`. */
export function setSheen<T extends CanContents>(
  can: T,
  sheen: SheenId,
  config: Config = CONFIG
): Outcome<T> {
  if (can.state !== 'empty') return refuse('Sheen goes in before the paint.')
  if (can.sheen !== null) return refuse('This can already has a sheen.')
  if (!SHEEN_IDS.includes(sheen)) return refuse('Unknown sheen.')
  return ok({ ...can, sheen, cost: can.cost + sheenCost(sheen, config) })
}

/**
 * Pour `units` hundredths of an ounce of an ingredient into a can (Mixing spec step 2), at most
 * what fits under the can's capacity (`mixing.canCapacityOunces`); refused when nothing fits.
 * The cost follows the contents. Stock is handled by `pourIngredient`.
 */
export function pourInto<T extends CanContents>(
  can: T,
  ingredient: IngredientId,
  units: number,
  config: Config = CONFIG
): Outcome<T> {
  if (!INGREDIENT_IDS.includes(ingredient)) return refuse('Unknown ingredient.')
  if (can.state !== 'empty' && can.state !== 'mixing') return refuse('The lid is already on.')
  if (can.sheen === null) return refuse('Choose a sheen first.')
  if (!Number.isSafeInteger(units) || units < 1) return refuse('Nothing to pour.')
  const room = canCapacityUnits(config) - totalOunces(can.ounces)
  if (room <= 0) return refuse('The can is full.')
  const ounces = { ...can.ounces, [ingredient]: can.ounces[ingredient] + Math.min(units, room) }
  return ok({ ...can, state: 'mixing', ounces, cost: materialCost(ounces, can.sheen, config) })
}

/**
 * Pour the paint out of a can being mixed (the mixer's Empty button): the paint is wasted, the
 * can and its sheen are kept, and it's empty again. Its cost drops back to the can and sheen;
 * `wasted` is the material cost poured away.
 */
export function pourOut<T extends CanContents>(
  can: T,
  config: Config = CONFIG
): Outcome<{ can: T; wasted: number }> {
  if (can.state !== 'mixing') return refuse('There is no paint to pour out.')
  const cost = materialCost(noOunces(), can.sheen, config)
  return ok({
    can: { ...can, state: 'empty', ounces: noOunces(), cost },
    wasted: Math.max(0, can.cost - cost),
  })
}

/**
 * Put a loose lid on a can with paint (Mixing spec step 3). Since 5.4 the can is whatever was
 * poured: how close it is to a color is checked when it's sold.
 */
export function putLid<T extends CanContents>(can: T): Outcome<T> {
  if (can.state !== 'empty' && can.state !== 'mixing') return refuse('The can already has a lid.')
  if (can.sheen === null) return refuse('Choose a sheen first.')
  if (!hasPaint(can)) return refuse('Pour some paint first.')
  return ok({ ...can, state: 'looseLid' })
}

/**
 * Hammer a loose lid for `ticks` ticks (Mixing spec step 4). Progress is kept between goes; reaching
 * `hammerTicks(config)` seals the can.
 */
export function hammerLid<T extends CanContents>(
  can: T,
  ticks: number,
  config: Config = CONFIG
): Outcome<T> {
  if (!Number.isSafeInteger(ticks) || ticks < 1) return refuse('Nothing to hammer.')
  if (can.state !== 'looseLid' && can.state !== 'hammering') {
    return refuse(SEALED_STATES.has(can.state) ? 'Already sealed.' : 'Put a lid on first.')
  }
  const total = hammerTicks(config)
  const progress = Math.min(total, can.hammerTicks + ticks)
  return ok({ ...can, hammerTicks: progress, state: progress >= total ? 'sealed' : 'hammering' })
}

/** Load a sealed can into the shaker (Mixing spec step 5). Unsealed cans are refused. */
export function startShaking<T extends CanContents>(can: T): Outcome<T> {
  if (can.state !== 'sealed') {
    return refuse(can.state === 'shaking' ? 'Already shaking.' : 'Only sealed cans can be shaken.')
  }
  return ok({ ...can, state: 'shaking', shakeTicks: 0 })
}

/** Shake for `ticks` ticks; progress stops at `shakeTicks(config)`. */
export function shakeCan<T extends CanContents>(
  can: T,
  ticks: number,
  config: Config = CONFIG
): Outcome<T> {
  if (!Number.isSafeInteger(ticks) || ticks < 1) return refuse('Nothing to shake.')
  if (can.state !== 'shaking') return refuse('The can is not in the shaker.')
  const total = shakeTicks(config)
  if (can.shakeTicks >= total) return refuse('Already done.')
  return ok({ ...can, shakeTicks: Math.min(total, can.shakeTicks + ticks) })
}

/** True when a shaking can has been shaken for the full time. */
export function shakingDone(can: Readonly<CanContents>, config: Config = CONFIG): boolean {
  return can.state === 'shaking' && can.shakeTicks >= shakeTicks(config)
}

/** Take a fully shaken can out of the shaker: it's finished (Mixing spec step 6). */
export function finishShaking<T extends CanContents>(can: T, config: Config = CONFIG): Outcome<T> {
  if (can.state !== 'shaking') return refuse('The can is not in the shaker.')
  if (!shakingDone(can, config)) return refuse('Still shaking.')
  return ok({ ...can, state: 'finished' })
}

/** A finished can joins an order's bundle in the pickup area. */
export function markReady<T extends CanContents>(can: T): Outcome<T> {
  if (can.state !== 'finished') return refuse('Only finished paint goes in the pickup area.')
  return ok({ ...can, state: 'ready' })
}

/** A finished can goes on the completed-paint shelf. */
export function markStored<T extends CanContents>(can: T): Outcome<T> {
  if (can.state !== 'finished') return refuse('Only finished paint goes on the shelf.')
  return ok({ ...can, state: 'stored' })
}

/** A ready or stored can is taken back out: it's plain finished paint again. */
export function unmarkFinished<T extends CanContents>(can: T): Outcome<T> {
  if (can.state !== 'ready' && can.state !== 'stored') return refuse('The can is not put away.')
  return ok({ ...can, state: 'finished' })
}

// ---------------------------------------------------------------------------------------------
// Stock and unlocks

/** No supplies at all. */
export function emptyStock(): Stock {
  const sheens = {} as Record<SheenId, number>
  for (const id of SHEEN_IDS) sheens[id] = 0
  return { emptyCans: 0, sheens, ounces: noOunces() }
}

/** The campaign's starting supplies (the Inventory spec). */
export function startingStock(config: Config = CONFIG): Stock {
  const sheens = {} as Record<SheenId, number>
  for (const id of SHEEN_IDS) sheens[id] = config.startingStock.sheens[id] ?? 0
  return {
    emptyCans: config.startingStock.emptyCans,
    sheens,
    ounces: toOunces(config.startingStock.ounces),
  }
}

/** Nothing unlocked yet: no ingredients, sheens, colors, machines or expansions; one-can orders. */
export function noUnlocks(): Unlocks {
  return { ingredients: [], sheens: [], colors: [], orderSize: 1, machines: [], expansions: [] }
}

/**
 * Every ingredient, sheen and color unlocked, and the largest order any progression rule allows
 * (the debug "unlock everything").
 */
export function allUnlocks(config: Config = CONFIG): Unlocks {
  const open = new Set<UnlockGroup>(config.unlockGroups)
  return {
    ingredients: config.ingredients.filter((i) => open.has(i.unlockGroup)).map((i) => i.id),
    sheens: [...SHEEN_IDS],
    colors: config.colors.filter((c) => open.has(c.unlockGroup)).map((c) => c.code),
    orderSize: Math.max(1, ...config.unlocks.map((rule) => rule.orderSize ?? 1)),
    machines: [...MACHINE_KINDS],
    expansions: config.expansions.map((e) => e.id),
  }
}

/** `unlocks` with an unlock group's ingredients and colors added (config order kept). */
export function unlockGroup(
  unlocks: Readonly<Unlocks>,
  group: UnlockGroup,
  config: Config = CONFIG
): Unlocks {
  const ingredients = new Set<IngredientId>(unlocks.ingredients)
  const colors = new Set(unlocks.colors)
  for (const i of config.ingredients) if (i.unlockGroup === group) ingredients.add(i.id)
  for (const c of config.colors) if (c.unlockGroup === group) colors.add(c.code)
  return {
    ingredients: INGREDIENT_IDS.filter((id) => ingredients.has(id)),
    sheens: [...unlocks.sheens],
    colors: config.colors.map((c) => c.code).filter((code) => colors.has(code)),
    orderSize: unlocks.orderSize,
    machines: [...unlocks.machines],
    expansions: [...unlocks.expansions],
  }
}

/** `unlocks` with a sheen added (config order kept). */
export function unlockSheen(unlocks: Readonly<Unlocks>, sheen: SheenId): Unlocks {
  return {
    ingredients: [...unlocks.ingredients],
    sheens: SHEEN_IDS.filter((s) => s === sheen || unlocks.sheens.includes(s)),
    colors: [...unlocks.colors],
    orderSize: unlocks.orderSize,
    machines: [...unlocks.machines],
    expansions: [...unlocks.expansions],
  }
}

/** The debug toggle: unlocks everything in a running game. */
export function unlockEverything(state: GameState, config: Config = CONFIG): GameState {
  return { ...state, unlocks: allUnlocks(config) }
}

// ---------------------------------------------------------------------------------------------
// Production steps that use stock

/** Id of the n-th can created in a game. */
export function canId(n: number): string {
  return `can-${n}`
}

/** The can a player is holding, if any (the first of a carried bundle; see `carriedCans`). */
export function carriedCan(state: GameState, playerId: PlayerId): Can | undefined {
  return state.cans.find((c) => c.location.kind === 'player' && c.location.playerId === playerId)
}

/** The can in a station's slot, if any (the first of a pickup area group; see `cansInSlot`). */
export function canInSlot(state: GameState, stationId: string, slot: number): Can | undefined {
  return state.cans.find(
    (c) =>
      c.location.kind === 'slot' && c.location.stationId === stationId && c.location.slot === slot
  )
}

function findCan(state: GameState, id: string): Can | undefined {
  return state.cans.find((c) => c.id === id)
}

function replaceCan(state: GameState, can: Can): GameState {
  return { ...state, cans: state.cans.map((c) => (c.id === can.id ? can : c)) }
}

/**
 * Applies a can transition that uses no stock to the can with `canId` in the game, or refuses.
 */
export function updateCan(
  state: GameState,
  canId: string,
  transition: (can: Can) => Outcome<Can>
): Outcome<GameState> {
  const can = findCan(state, canId)
  if (!can) return refuse('No such can.')
  const result = transition(can)
  return result.ok ? ok(replaceCan(state, result.value)) : result
}

/**
 * Creates a new empty can at `location` using one empty can from stock (Mixing spec step 1). Refused
 * when out of empty cans. Doesn't check that the location is free; the caller does.
 */
export function takeEmptyCan(
  state: GameState,
  location: CanLocation,
  config: Config = CONFIG
): Outcome<{ state: GameState; can: Can }> {
  if (state.front.emptyCans < 1) return refuse('Out of empty cans.')
  const can: Can = {
    id: canId(state.nextCanId),
    ...emptyCanContents(config),
    location,
    assignment: null,
  }
  return ok({
    can,
    state: {
      ...state,
      cans: [...state.cans, can],
      nextCanId: state.nextCanId + 1,
      front: { ...state.front, emptyCans: state.front.emptyCans - 1 },
    },
  })
}

/** Chooses an unlocked sheen for an empty can, using one sheen unit from stock. */
export function applySheen(
  state: GameState,
  canId: string,
  sheen: SheenId,
  config: Config = CONFIG
): Outcome<GameState> {
  const can = findCan(state, canId)
  if (!can) return refuse('No such can.')
  if (!state.unlocks.sheens.includes(sheen)) return refuse('That sheen is still locked.')
  const result = setSheen(can, sheen, config)
  if (!result.ok) return result
  if (state.front.sheens[sheen] < 1) return refuse(`Out of ${sheenName(sheen, config)}.`)
  const next = replaceCan(state, result.value)
  return ok({
    ...next,
    front: {
      ...state.front,
      sheens: { ...state.front.sheens, [sheen]: state.front.sheens[sheen] - 1 },
    },
  })
}

/**
 * Pours up to `units` hundredths of an ounce of an unlocked ingredient into a can in a mixer, from
 * that mixer's canister (5.10): as much as the canister and the can's room allow (`poured`).
 * Refused when nothing can go in (the canister empty, the can full or not in a mixer, locked, a
 * lid on).
 */
export function pourIngredient(
  state: GameState,
  canId: string,
  ingredient: IngredientId,
  units: number,
  config: Config = CONFIG
): Outcome<{ state: GameState; poured: number }> {
  const can = findCan(state, canId)
  if (!can) return refuse('No such can.')
  if (!state.unlocks.ingredients.includes(ingredient)) return refuse('That ingredient is locked.')
  const where = can.location
  const mixer =
    where.kind === 'slot'
      ? state.layout.stations.find((s) => s.id === where.stationId && s.type === 'mixer')
      : undefined
  if (!mixer) return refuse('Put the can in a mixer first.')
  const canisters = canistersOf(state.front, mixer.id)
  const inCanister = canisters[ingredient]
  if (inCanister < 1) return refuse(`The ${ingredientName(ingredient, config)} canister is empty.`)
  const result = pourInto(can, ingredient, Math.min(units, inCanister), config)
  if (!result.ok) return result
  const poured = result.value.ounces[ingredient] - can.ounces[ingredient]
  const next = replaceCan(state, result.value)
  return ok({
    poured,
    state: {
      ...next,
      front: withCanisters(state.front, state.layout, mixer.id, {
        ...canisters,
        [ingredient]: inCanister - poured,
      }),
    },
  })
}

function sheenName(sheen: SheenId, config: Config): string {
  return config.sheens.find((s) => s.id === sheen)?.name ?? sheen
}

function ingredientName(ingredient: IngredientId, config: Config): string {
  return config.ingredients.find((i) => i.id === ingredient)?.name ?? ingredient
}

/**
 * The debug restock (`CONFIG.debug.restock`, dev builds only): every supply in the warehouse goes
 * back up to at least its starting amount, and the front is filled (5.10). Never part of normal
 * play, and not a purchase: it charges no cash and records nothing in the totals (buying goes
 * through `recordPurchase`, 3.4). The front is filled to the limits the store's upgrades give.
 */
export function restock(state: GameState, base: Config = CONFIG): GameState {
  // 6.9: the front up to the limits the store's upgrades give (8 or 10 cans, 12 oz canisters).
  const config = upgradedConfig(base, state.upgrades)
  const start = startingStock(config)
  const sheens = { ...state.stock.sheens }
  for (const id of SHEEN_IDS) sheens[id] = Math.max(sheens[id], start.sheens[id])
  const ounces = { ...state.stock.ounces }
  for (const id of INGREDIENT_IDS) ounces[id] = Math.max(ounces[id], start.ounces[id])
  return {
    ...state,
    stock: { emptyCans: Math.max(state.stock.emptyCans, start.emptyCans), sheens, ounces },
    front: fullFrontForFree(state.front, state.layout, state.unlocks, config),
  }
}
