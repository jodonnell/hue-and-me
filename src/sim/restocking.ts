import type { Outcome } from './cans'
import { CONFIG, OUNCE_UNITS, type Config } from './config'
import { recordWaste } from './ledger'
import { log } from './log'
import {
  INGREDIENT_IDS,
  SHEEN_IDS,
  noOunces,
  ounceCost,
  ouncesOf,
  roundDollars,
  toUnits,
} from './paint'
import { isIngredientProduct, isSheenProduct, productUnlocked, stockAmount } from './products'
import type {
  FrontStock,
  GameState,
  IngredientId,
  MixerCanisters,
  Ounces,
  PlayerId,
  ProductId,
  SheenId,
  Station,
  StationType,
  Stock,
  StoreLayout,
  Unlocks,
} from './types'

/*
 * Physical restocking (5.10, from the user: "you can only have 6 empty cans up front … you can
 * refill them from the back like you carry them over. you carry a case so it resets the stock up
 * front. likewise the paint machine can't hold much of the base colors … if you top off an almost
 * full one it uses the whole cartridge").
 *
 * What. Bought stock is kept in the warehouse (`GameState.stock`); production uses the supplies up
 * front (`GameState.front`): empty cans at the can supply (at most `CONFIG.front.emptyCans`),
 * sheen units at the sheen supply (at most `CONFIG.front.sheenUnits` of each), and each mixer's
 * canisters (at most `CONFIG.front.canisterOunces` of each ingredient). A player takes a case (of
 * empty cans, or of one sheen) or a cartridge (of one ingredient) from a warehouse shelf and
 * carries it (`Player.carrying`; one thing in hand at a time, so no can meanwhile):
 *
 * - unloading a case at its front supply fills that supply up to its limit, taking exactly what's
 *   missing from the warehouse (all there is, if that's less);
 * - installing a cartridge in a mixer fills that ingredient's canister with a whole cartridge
 *   (`canisterOunces`, or what the warehouse has left if that's less), taken from the warehouse;
 *   whatever was left in the canister is lost, recorded as waste at cost;
 * - a case or cartridge can be put back on its shelf.
 *
 * The stock a carried case or cartridge stands for stays in the warehouse until it's unloaded or
 * installed, so it's never counted twice and nothing is lost if it's put back, a day ends, or the
 * game is saved (a save drops it from the player's hands). Everything is checked by the host's
 * sim when it happens, so two players fetching the same last units can't both get them.
 */

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

/** The warehouse shelf each kind of carried supply comes from. */
export function shelfTypeFor(product: ProductId): StationType {
  if (product === 'emptyCans') return 'canCases'
  return isSheenProduct(product) ? 'sheenCases' : 'cartridgeRack'
}

/** True for the warehouse shelves cases and cartridges are taken from. */
export function isWarehouseShelf(type: StationType): boolean {
  return type === 'canCases' || type === 'sheenCases' || type === 'cartridgeRack'
}

/** True if the carried supply is a cartridge (an ingredient), false for a case. */
export function isCartridge(product: ProductId): product is IngredientId {
  return isIngredientProduct(product)
}

/** What a warehouse shelf offers, in shop order: unlocked products of its kind. */
export function shelfProducts(type: StationType, unlocks: Readonly<Unlocks>): ProductId[] {
  if (type === 'canCases') return ['emptyCans']
  if (type === 'sheenCases') return SHEEN_IDS.filter((s) => unlocks.sheens.includes(s))
  if (type === 'cartridgeRack') return INGREDIENT_IDS.filter((i) => unlocks.ingredients.includes(i))
  return []
}

/** No supplies up front, every canister empty. */
export function emptyFront(): FrontStock {
  const sheens = {} as Record<SheenId, number>
  for (const id of SHEEN_IDS) sheens[id] = 0
  return { emptyCans: 0, sheens, canisters: [] }
}

/** The most a front supply holds: empty cans or units of one sheen (an ingredient: a canister). */
export function frontLimit(product: ProductId, config: Config = CONFIG): number {
  if (product === 'emptyCans') return config.front.emptyCans
  if (isSheenProduct(product)) return config.front.sheenUnits
  return canisterUnits(config)
}

/** Hundredths of an ounce a full canister (and a whole cartridge) holds. */
export function canisterUnits(config: Config = CONFIG): number {
  return toUnits(config.front.canisterOunces)
}

/** The canisters of a mixer (all empty if it has none recorded). */
export function canistersOf(front: Readonly<FrontStock>, stationId: string): Ounces {
  return front.canisters.find((c) => c.stationId === stationId)?.ounces ?? noOunces()
}

/** `front` with a mixer's canisters set (kept in layout order; all-empty ones left out). */
export function withCanisters(
  front: Readonly<FrontStock>,
  layout: Readonly<StoreLayout>,
  stationId: string,
  ounces: Readonly<Ounces>
): FrontStock {
  const others = front.canisters.filter((c) => c.stationId !== stationId)
  const empty = INGREDIENT_IDS.every((id) => ounces[id] <= 0)
  const list: MixerCanisters[] = empty ? others : [...others, { stationId, ounces: { ...ounces } }]
  const order = (id: string) => layout.stations.findIndex((s) => s.id === id)
  return { ...front, canisters: list.sort((a, b) => order(a.stationId) - order(b.stationId)) }
}

/** How much of a product is up front: empty cans, units of a sheen, or ounces in every mixer. */
export function frontAmount(front: Readonly<FrontStock>, product: ProductId): number {
  if (product === 'emptyCans') return front.emptyCans
  if (isSheenProduct(product)) return front.sheens[product]
  return ouncesOf(front.canisters.reduce((sum, c) => sum + c.ounces[product], 0))
}

/** The mixers in a layout (starting and bought). */
export function mixerStations(layout: Readonly<StoreLayout>): Station[] {
  return layout.stations.filter((s) => s.type === 'mixer')
}

/**
 * Fills the front from the warehouse's stock: the can supply and each sheen up to their limits,
 * and every mixer's canister of each unlocked ingredient up to a whole cartridge, taking what
 * goes up front from `stock` (as much as it has). A new game starts this way, and so does a save
 * from before 5.10 (its stock was all in one place).
 */
export function fillFront(
  stock: Readonly<Stock>,
  front: Readonly<FrontStock>,
  layout: Readonly<StoreLayout>,
  unlocks: Readonly<Unlocks>,
  config: Config = CONFIG
): { stock: Stock; front: FrontStock } {
  const left: Stock = { ...stock, sheens: { ...stock.sheens }, ounces: { ...stock.ounces } }
  const take = (have: number, want: number) => Math.max(0, Math.min(have, want))
  const cans = take(left.emptyCans, config.front.emptyCans - front.emptyCans)
  left.emptyCans -= cans
  const sheens = { ...front.sheens }
  for (const id of SHEEN_IDS) {
    if (!unlocks.sheens.includes(id)) continue
    const n = take(left.sheens[id], config.front.sheenUnits - sheens[id])
    sheens[id] += n
    left.sheens[id] -= n
  }
  let next: FrontStock = { ...front, emptyCans: front.emptyCans + cans, sheens }
  for (const mixer of mixerStations(layout)) {
    const ounces = { ...canistersOf(next, mixer.id) }
    for (const id of INGREDIENT_IDS) {
      if (!unlocks.ingredients.includes(id)) continue
      const n = take(left.ounces[id], canisterUnits(config) - ounces[id])
      ounces[id] += n
      left.ounces[id] -= n
    }
    next = withCanisters(next, layout, mixer.id, ounces)
  }
  return { stock: left, front: next }
}

/**
 * The front with only the canisters of mixers still in the layout; the rest (a mixer that no
 * longer exists) and what they held, as material cost in whole dollars.
 */
export function keepStandingCanisters(
  front: Readonly<FrontStock>,
  layout: Readonly<StoreLayout>,
  config: Config = CONFIG
): { front: FrontStock; lost: number } {
  const mixers = new Set(mixerStations(layout).map((s) => s.id))
  const gone = front.canisters.filter((c) => !mixers.has(c.stationId))
  if (gone.length === 0) return { front: front as FrontStock, lost: 0 }
  const lost = gone.reduce((sum, c) => sum + ouncesCost(c.ounces, config), 0)
  return {
    front: { ...front, canisters: front.canisters.filter((c) => mixers.has(c.stationId)) },
    lost,
  }
}

/** The material cost of ingredient amounts, in whole dollars (rounded once). */
export function ouncesCost(ounces: Readonly<Ounces>, config: Config = CONFIG): number {
  const cost = INGREDIENT_IDS.reduce((sum, id) => sum + ounces[id] * ounceCost(id, config), 0)
  return roundDollars(cost / OUNCE_UNITS)
}

function productName(product: ProductId, config: Config): string {
  if (product === 'emptyCans') return 'empty cans'
  if (isSheenProduct(product)) return config.sheens.find((s) => s.id === product)?.name ?? product
  return config.ingredients.find((i) => i.id === product)?.name ?? product
}

/**
 * What a carried supply is called: "a case of empty cans", "a case of Matte", "a White cartridge".
 */
export function carriedName(product: ProductId, config: Config = CONFIG): string {
  if (isCartridge(product)) return `${productName(product, config)} cartridge`
  return `case of ${productName(product, config)}`
}

function playerOf(state: GameState, playerId: PlayerId) {
  return state.players.find((p) => p.id === playerId)
}

function setCarrying(state: GameState, playerId: PlayerId, carrying: ProductId | null): GameState {
  return {
    ...state,
    players: state.players.map((p) => (p.id === playerId ? { ...p, carrying } : p)),
  }
}

/** True if the player holds anything: a can (or bundle), a case or a cartridge. */
export function handsFull(state: GameState, playerId: PlayerId): boolean {
  if (playerOf(state, playerId)?.carrying) return true
  return state.cans.some((c) => c.location.kind === 'player' && c.location.playerId === playerId)
}

/**
 * Why a player can't take `product` from `station` now (not a warehouse shelf of its kind, locked,
 * hands full, none left in the warehouse), or `null` if they can.
 */
export function takeSupplyProblem(
  state: GameState,
  playerId: PlayerId,
  station: Readonly<Station>,
  product: ProductId,
  config: Config = CONFIG
): string | null {
  if (!isWarehouseShelf(station.type) || shelfTypeFor(product) !== station.type) {
    return 'That is not kept here.'
  }
  if (!productUnlocked(state.unlocks, product)) return `${productName(product, config)} is locked.`
  if (handsFull(state, playerId)) return 'Your hands are full.'
  if (stockAmount(state.stock, product) <= 0) {
    return `The warehouse is out of ${productName(product, config)}. Buy more between days.`
  }
  return null
}

/** Takes a case or cartridge from a warehouse shelf into the player's hands. */
export function takeSupply(
  state: GameState,
  playerId: PlayerId,
  station: Readonly<Station>,
  product: ProductId,
  config: Config = CONFIG
): Outcome<GameState> {
  const problem = takeSupplyProblem(state, playerId, station, product, config)
  if (problem) return refuse(problem)
  log.info('Supply taken', { playerId, product })
  return ok(setCarrying(state, playerId, product))
}

/** Puts the carried case or cartridge back on its shelf (the stock never left it). */
export function returnSupply(state: GameState, playerId: PlayerId): Outcome<GameState> {
  if (!playerOf(state, playerId)?.carrying) return refuse('You are not carrying anything back.')
  return ok(setCarrying(state, playerId, null))
}

/** The front station a carried supply goes to: the can supply, sheen supply or a mixer. */
export function supplyDestination(product: ProductId): StationType {
  if (product === 'emptyCans') return 'canSupply'
  return isSheenProduct(product) ? 'sheenSupply' : 'mixer'
}

/**
 * Why the carried supply can't be unloaded or installed at `station` now (the wrong place, the
 * supply or canister already full, the warehouse ran out meanwhile), or `null` if it can.
 */
export function deliverSupplyProblem(
  state: GameState,
  product: ProductId,
  station: Readonly<Station>,
  config: Config = CONFIG
): string | null {
  const name = productName(product, config)
  if (station.type !== supplyDestination(product)) {
    if (isCartridge(product)) return 'Cartridges go in a mixer.'
    return product === 'emptyCans'
      ? 'This case goes on the can supply.'
      : 'This case goes on the sheen supply.'
  }
  if (isCartridge(product)) {
    if (canistersOf(state.front, station.id)[product] >= canisterUnits(config)) {
      return `The ${name} canister is already full.`
    }
  } else if (frontAmount(state.front, product) >= frontLimit(product, config)) {
    return product === 'emptyCans' ? 'The can supply is full.' : `The ${name} shelf is full.`
  }
  if (stockAmount(state.stock, product) <= 0) {
    return `The warehouse is out of ${name}. Buy more between days.`
  }
  // A cartridge from a warehouse running low holds what's left there (under a canister's worth):
  // never one that would leave the canister lower than it is now.
  if (
    isCartridge(product) &&
    cartridgeUnits(state, product, config) < canistersOf(state.front, station.id)[product]
  ) {
    return 'The cartridge holds less than the canister.'
  }
  return null
}

/**
 * What a cartridge of this ingredient holds (hundredths of an ounce): a canister's worth, or
 * what's left in the warehouse if that's less.
 */
function cartridgeUnits(state: GameState, product: IngredientId, config: Config): number {
  return Math.min(canisterUnits(config), state.stock.ounces[product])
}

/**
 * Unloads the carried case at its front supply (fills it up from the warehouse) or installs the
 * carried cartridge in a mixer (a whole cartridge from the warehouse; what was left in that
 * canister is lost, recorded as waste). The player's hands are empty afterwards.
 */
export function deliverSupply(
  state: GameState,
  playerId: PlayerId,
  station: Readonly<Station>,
  config: Config = CONFIG
): Outcome<GameState> {
  const product = playerOf(state, playerId)?.carrying
  if (!product) return refuse('You are not carrying a case or cartridge.')
  const problem = deliverSupplyProblem(state, product, station, config)
  if (problem) return refuse(problem)
  const emptied = setCarrying(state, playerId, null)
  if (isCartridge(product)) {
    // In hundredths of an ounce (`stockAmount` gives an ingredient in ounces).
    const have = state.stock.ounces[product]
    const before = canistersOf(state.front, station.id)
    const amount = cartridgeUnits(state, product, config)
    const lostUnits = before[product]
    const lost = noOunces()
    lost[product] = lostUnits
    const front = withCanisters(state.front, state.layout, station.id, {
      ...before,
      [product]: amount,
    })
    const stock = { ...state.stock, ounces: { ...state.stock.ounces, [product]: have - amount } }
    log.info('Cartridge installed', { playerId, stationId: station.id, product, amount, lostUnits })
    return ok(recordWaste({ ...emptied, front, stock }, ouncesCost(lost, config)))
  }
  const have = stockAmount(state.stock, product)
  const missing = frontLimit(product, config) - frontAmount(state.front, product)
  const amount = Math.min(missing, have)
  log.info('Case unloaded', { playerId, product, amount })
  if (product === 'emptyCans') {
    return ok({
      ...emptied,
      front: { ...state.front, emptyCans: state.front.emptyCans + amount },
      stock: { ...state.stock, emptyCans: have - amount },
    })
  }
  const sheen = product as SheenId
  return ok({
    ...emptied,
    front: {
      ...state.front,
      sheens: { ...state.front.sheens, [sheen]: state.front.sheens[sheen] + amount },
    },
    stock: { ...state.stock, sheens: { ...state.stock.sheens, [sheen]: have - amount } },
  })
}

/**
 * The debug restock's front (dev builds only): the can supply, sheen supply and every mixer's
 * canisters of unlocked ingredients full, for free (like the debug restock itself, never a
 * purchase).
 */
export function fullFrontForFree(
  front: Readonly<FrontStock>,
  layout: Readonly<StoreLayout>,
  unlocks: Readonly<Unlocks>,
  config: Config = CONFIG
): FrontStock {
  const sheens = { ...front.sheens }
  for (const id of unlocks.sheens) sheens[id] = Math.max(sheens[id], config.front.sheenUnits)
  let next: FrontStock = {
    ...front,
    emptyCans: Math.max(front.emptyCans, config.front.emptyCans),
    sheens,
  }
  for (const mixer of mixerStations(layout)) {
    const ounces = { ...canistersOf(next, mixer.id) }
    for (const id of unlocks.ingredients) ounces[id] = Math.max(ounces[id], canisterUnits(config))
    next = withCanisters(next, layout, mixer.id, ounces)
  }
  return next
}

/**
 * Everything the store has to make paint with (5.10): the warehouse's stock plus the front's (the
 * can and sheen supplies, and every mixer's canisters added up). What "Restock" counts, and what
 * the supplier credit checks the players can still make paint from.
 */
export function suppliesOnHand(state: Pick<GameState, 'stock' | 'front'>): Stock {
  const { stock, front } = state
  const sheens = { ...stock.sheens }
  for (const id of SHEEN_IDS) sheens[id] += front.sheens[id]
  const ounces = { ...stock.ounces }
  for (const c of front.canisters) for (const id of INGREDIENT_IDS) ounces[id] += c.ounces[id]
  return { emptyCans: stock.emptyCans + front.emptyCans, sheens, ounces }
}

/**
 * A front supply running low or out (5.10, `CONFIG.front.low`): the can supply, an unlocked
 * sheen at the sheen supply, or an unlocked ingredient's canister in a mixer (`stationId`).
 * `inWarehouse` is how much of it the warehouse has to refill it with.
 */
export interface FrontWarning {
  product: ProductId
  /** The mixer, for a canister; `null` for the can and sheen supplies. */
  stationId: string | null
  /** Empty cans or sheen units up front, or hundredths of an ounce in the canister. */
  amount: number
  level: 'low' | 'out'
  inWarehouse: number
}

/**
 * The front supplies running low or out, in shop order: the can supply, each unlocked sheen, then
 * each mixer's unlocked ingredients (mixers in layout order).
 */
export function frontWarnings(
  state: Pick<GameState, 'stock' | 'front' | 'unlocks' | 'layout'>,
  config: Config = CONFIG
): FrontWarning[] {
  const warnings: FrontWarning[] = []
  const check = (product: ProductId, stationId: string | null, amount: number, low: number) => {
    const inWarehouse = stockAmount(state.stock, product)
    if (amount <= 0) warnings.push({ product, stationId, amount, level: 'out', inWarehouse })
    else if (amount <= low) warnings.push({ product, stationId, amount, level: 'low', inWarehouse })
  }
  check('emptyCans', null, state.front.emptyCans, config.front.low.emptyCans)
  for (const id of state.unlocks.sheens) {
    check(id, null, state.front.sheens[id], config.front.low.sheenUnits)
  }
  for (const mixer of mixerStations(state.layout)) {
    const canisters = canistersOf(state.front, mixer.id)
    for (const id of state.unlocks.ingredients) {
      check(id, mixer.id, canisters[id], toUnits(config.front.low.canisterOunces))
    }
  }
  return warnings
}

/**
 * A saved front fitted to the store it's loaded into: anything above today's limits (they may
 * have been retuned since) goes back to the warehouse, and the canisters of a mixer that no
 * longer stands in the store are lost (`lost`, their material cost in whole dollars, is waste).
 */
export function fitFront(
  stock: Readonly<Stock>,
  front: Readonly<FrontStock>,
  layout: Readonly<StoreLayout>,
  config: Config = CONFIG
): { stock: Stock; front: FrontStock; lost: number } {
  const kept = keepStandingCanisters(front, layout, config)
  const next: Stock = { ...stock, sheens: { ...stock.sheens }, ounces: { ...stock.ounces } }
  const cans = Math.min(kept.front.emptyCans, config.front.emptyCans)
  next.emptyCans += kept.front.emptyCans - cans
  const sheens = { ...kept.front.sheens }
  for (const id of SHEEN_IDS) {
    const fitted = Math.min(sheens[id], config.front.sheenUnits)
    next.sheens[id] += sheens[id] - fitted
    sheens[id] = fitted
  }
  const canisters = kept.front.canisters.map((c) => {
    const ounces = { ...c.ounces }
    for (const id of INGREDIENT_IDS) {
      const fitted = Math.min(ounces[id], canisterUnits(config))
      next.ounces[id] += ounces[id] - fitted
      ounces[id] = fitted
    }
    return { stationId: c.stationId, ounces }
  })
  return { stock: next, front: { emptyCans: cans, sheens, canisters }, lost: kept.lost }
}
