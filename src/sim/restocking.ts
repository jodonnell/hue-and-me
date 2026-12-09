import type { Outcome } from './cans'
import { CONFIG, OUNCE_UNITS, type Config } from './config'
import { recordWaste } from './ledger'
import { log } from './log'
import { INGREDIENT_IDS, noOunces, ounceCost, ouncesOf, roundDollars, toUnits } from './paint'
import { isBaseSupply, isIngredientProduct, productUnlocked, stockAmount } from './products'
import type {
  FrontStock,
  GameState,
  IngredientId,
  MixerCanisters,
  Ounces,
  PlayerId,
  ProductId,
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
 * each mixer's canisters (at most `CONFIG.front.canisterOunces` of each ingredient) and (8.4,
 * from the user: "Resin and matting powder must be purchased and replenished from warehouse
 * inventory") the base station's resin canister (`CONFIG.front.resinOunces`) and matting powder
 * hopper (`CONFIG.front.powderScoops`). A player takes a case of empty cans, a cartridge (of one
 * ingredient, or of resin) or a bag of matting powder from a warehouse shelf and carries it
 * (`Player.carrying`; one thing in hand at a time, so no can meanwhile):
 *
 * - unloading a case at its front supply (or emptying a powder bag into the base station's
 *   hopper) fills it up to its limit, taking exactly what's missing from the warehouse (all there
 *   is, if that's less);
 * - installing a cartridge in a mixer (or a resin cartridge in the base station) fills that
 *   canister with a whole cartridge (its canister's size, or what the warehouse has left if
 *   that's less), taken from the warehouse; whatever was left in the canister is lost, recorded
 *   as waste at cost;
 * - a case, cartridge or bag can be put back on its shelf.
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
  return isBaseSupply(product) ? 'baseShelf' : 'cartridgeRack'
}

/** True for the warehouse shelves cases, cartridges and bags are taken from. */
export function isWarehouseShelf(type: StationType): boolean {
  return type === 'canCases' || type === 'cartridgeRack' || type === 'baseShelf'
}

/** True if the carried supply is an ingredient's cartridge (for a mixer). */
export function isCartridge(product: ProductId): product is IngredientId {
  return isIngredientProduct(product)
}

/**
 * The shape a carried supply comes in: a case (empty cans), a cartridge (an ingredient's, or
 * resin's, 8.4) or a bag (matting powder, 8.4). A cartridge fills a canister whole (the old
 * remainder lost); a case or bag tops its supply up.
 */
export function supplyForm(product: ProductId): 'case' | 'cartridge' | 'bag' {
  if (product === 'emptyCans') return 'case'
  return product === 'powder' ? 'bag' : 'cartridge'
}

/** What a warehouse shelf offers, in shop order: unlocked products of its kind. */
export function shelfProducts(type: StationType, unlocks: Readonly<Unlocks>): ProductId[] {
  if (type === 'canCases') return ['emptyCans']
  if (type === 'cartridgeRack') return INGREDIENT_IDS.filter((i) => unlocks.ingredients.includes(i))
  if (type === 'baseShelf') return ['resin', 'powder']
  return []
}

/** No supplies up front, every canister empty. */
export function emptyFront(): FrontStock {
  return { emptyCans: 0, canisters: [], resin: 0, powder: 0 }
}

/**
 * The most a front supply holds, in stock units: empty cans, hundredths of an ounce in a mixer's
 * canister or the base station's resin canister, scoops in its powder hopper (8.4).
 */
export function frontLimit(product: ProductId, config: Config = CONFIG): number {
  if (product === 'emptyCans') return config.front.emptyCans
  if (product === 'resin') return toUnits(config.front.resinOunces)
  if (product === 'powder') return config.front.powderScoops
  return canisterUnits(config)
}

/** A product's amount in the warehouse in stock units (hundredths of an ounce for liquids). */
function warehouseUnits(stock: Readonly<Stock>, product: ProductId): number {
  if (product === 'emptyCans') return stock.emptyCans
  if (product === 'resin') return stock.resin
  if (product === 'powder') return stock.powder
  return stock.ounces[product]
}

/** `stock` with a product's amount set, in stock units. */
function withWarehouseUnits(stock: Readonly<Stock>, product: ProductId, units: number): Stock {
  if (product === 'emptyCans') return { ...stock, emptyCans: units }
  if (product === 'resin') return { ...stock, resin: units }
  if (product === 'powder') return { ...stock, powder: units }
  return { ...stock, ounces: { ...stock.ounces, [product]: units } }
}

/** True if the layout has a base station (8.4: the front's resin and powder are its). */
export function hasBaseStation(layout: Readonly<StoreLayout>): boolean {
  return layout.stations.some((s) => s.type === 'baseStation')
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

/**
 * How much of a product is up front: empty cans, ounces in every mixer, ounces of resin in the
 * base station's canister or scoops in its hopper (8.4).
 */
export function frontAmount(front: Readonly<FrontStock>, product: ProductId): number {
  if (product === 'emptyCans') return front.emptyCans
  if (product === 'resin') return ouncesOf(front.resin)
  if (product === 'powder') return front.powder
  return ouncesOf(front.canisters.reduce((sum, c) => sum + c.ounces[product], 0))
}

/** The mixers in a layout (starting and bought). */
export function mixerStations(layout: Readonly<StoreLayout>): Station[] {
  return layout.stations.filter((s) => s.type === 'mixer')
}

/**
 * Fills the front from the warehouse's stock: the can supply up to its limit, every mixer's
 * canister of each unlocked ingredient up to a whole cartridge, and the base station's resin
 * canister and powder hopper (8.4), taking what goes up front from `stock` (as much as it has). A
 * new game starts this way, and so does a save from before 5.10 (its stock was all in one place)
 * or 8.4 (resin and powder were all in the warehouse).
 */
export function fillFront(
  stock: Readonly<Stock>,
  front: Readonly<FrontStock>,
  layout: Readonly<StoreLayout>,
  unlocks: Readonly<Unlocks>,
  config: Config = CONFIG
): { stock: Stock; front: FrontStock } {
  const left: Stock = { ...stock, ounces: { ...stock.ounces } }
  const take = (have: number, want: number) => Math.max(0, Math.min(have, want))
  const cans = take(left.emptyCans, config.front.emptyCans - front.emptyCans)
  left.emptyCans -= cans
  let next: FrontStock = { ...front, emptyCans: front.emptyCans + cans }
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
  if (hasBaseStation(layout)) {
    const resin = take(left.resin, toUnits(config.front.resinOunces) - front.resin)
    const powder = take(left.powder, config.front.powderScoops - front.powder)
    left.resin -= resin
    left.powder -= powder
    next = { ...next, resin: front.resin + resin, powder: front.powder + powder }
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
  if (product === 'resin') return 'resin'
  if (product === 'powder') return 'matting powder'
  return config.ingredients.find((i) => i.id === product)?.name ?? product
}

/**
 * What a carried supply is called: "case of empty cans", "White cartridge", "resin cartridge",
 * "bag of matting powder".
 */
export function carriedName(product: ProductId, config: Config = CONFIG): string {
  const form = supplyForm(product)
  if (form === 'cartridge') return `${productName(product, config)} cartridge`
  return `${form} of ${productName(product, config)}`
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

/** True if the player holds anything: a can (or bundle), a case, a cartridge or a bag. */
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

/** Takes a case, cartridge or bag from a warehouse shelf into the player's hands. */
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

/** Puts the carried case, cartridge or bag back on its shelf (the stock never left it). */
export function returnSupply(state: GameState, playerId: PlayerId): Outcome<GameState> {
  if (!playerOf(state, playerId)?.carrying) return refuse('You are not carrying anything back.')
  return ok(setCarrying(state, playerId, null))
}

/** The front station a carried supply goes to: the can supply, a mixer, or (8.4: resin and powder) the base station. */
export function supplyDestination(product: ProductId): StationType {
  if (product === 'emptyCans') return 'canSupply'
  return isIngredientProduct(product) ? 'mixer' : 'baseStation'
}

/** Hundredths of an ounce in the canister a cartridge goes in (a mixer's, or the base station's resin). */
function canisterNow(
  front: Readonly<FrontStock>,
  product: IngredientId | 'resin',
  station: Readonly<Station>
): number {
  return product === 'resin' ? front.resin : canistersOf(front, station.id)[product]
}

/** What a supply's container up front is called: "resin canister", "powder hopper". */
function containerName(product: ProductId, config: Config): string {
  if (product === 'powder') return 'powder hopper'
  return `${productName(product, config)} canister`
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
    if (isBaseSupply(product)) return 'This goes in the base station.'
    return 'This case goes on the can supply.'
  }
  const now = frontUnits(state.front, product, station)
  if (now >= frontLimit(product, config)) {
    if (product === 'emptyCans') return 'The can supply is full.'
    return `The ${containerName(product, config)} is already full.`
  }
  if (warehouseUnits(state.stock, product) <= 0) {
    return `The warehouse is out of ${name}. Buy more between days.`
  }
  // A cartridge from a warehouse running low holds what's left there (under a canister's worth):
  // never one that would leave the canister lower than it is now.
  if (supplyForm(product) === 'cartridge' && cartridgeUnits(state, product, config) < now) {
    return 'The cartridge holds less than the canister.'
  }
  return null
}

/**
 * How much of a product is at `station` up front, in stock units: the can supply's cans, a
 * mixer's canister, the base station's resin or powder.
 */
function frontUnits(
  front: Readonly<FrontStock>,
  product: ProductId,
  station: Readonly<Station>
): number {
  if (product === 'emptyCans') return front.emptyCans
  if (product === 'powder') return front.powder
  return canisterNow(front, product, station)
}

/**
 * What a cartridge holds (hundredths of an ounce): its canister's worth, or what's left in the
 * warehouse if that's less.
 */
function cartridgeUnits(state: GameState, product: ProductId, config: Config): number {
  return Math.min(frontLimit(product, config), warehouseUnits(state.stock, product))
}

/**
 * Unloads the carried case at its front supply (or empties a powder bag into the base station's
 * hopper: fills it up from the warehouse), or installs the carried cartridge in a mixer (or a
 * resin cartridge in the base station: a whole cartridge from the warehouse; what was left in
 * that canister is lost, recorded as waste). The player's hands are empty afterwards.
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
  if (product === 'resin') {
    const amount = cartridgeUnits(state, product, config)
    const lostUnits = state.front.resin
    const lost = roundDollars((lostUnits * config.pricing.resinCostPerOunce) / OUNCE_UNITS)
    log.info('Cartridge installed', { playerId, stationId: station.id, product, amount, lostUnits })
    return ok(
      recordWaste(
        {
          ...emptied,
          front: { ...state.front, resin: amount },
          stock: { ...state.stock, resin: state.stock.resin - amount },
        },
        lost
      )
    )
  }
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
  // A case of empty cans, or a bag of powder (8.4): topped up, taking only what's missing.
  const have = warehouseUnits(state.stock, product)
  const now = frontUnits(state.front, product, station)
  const amount = Math.min(frontLimit(product, config) - now, have)
  log.info(product === 'powder' ? 'Bag emptied' : 'Case unloaded', { playerId, product, amount })
  const front =
    product === 'powder'
      ? { ...state.front, powder: now + amount }
      : { ...state.front, emptyCans: now + amount }
  return ok({ ...emptied, front, stock: withWarehouseUnits(state.stock, product, have - amount) })
}

/**
 * The debug restock's front (dev builds only): the can supply, every mixer's canisters of
 * unlocked ingredients and the base station's resin and powder (8.4) full, for free (like the
 * debug restock itself, never a purchase).
 */
export function fullFrontForFree(
  front: Readonly<FrontStock>,
  layout: Readonly<StoreLayout>,
  unlocks: Readonly<Unlocks>,
  config: Config = CONFIG
): FrontStock {
  let next: FrontStock = {
    ...front,
    emptyCans: Math.max(front.emptyCans, config.front.emptyCans),
  }
  if (hasBaseStation(layout)) {
    next = {
      ...next,
      resin: Math.max(front.resin, toUnits(config.front.resinOunces)),
      powder: Math.max(front.powder, config.front.powderScoops),
    }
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
 * can supply, every mixer's canisters added up, and the base station's resin and powder, 8.4).
 * What "Restock" counts, and what the supplier credit checks the players can still make paint
 * from.
 */
export function suppliesOnHand(state: Pick<GameState, 'stock' | 'front'>): Stock {
  const { stock, front } = state
  const ounces = { ...stock.ounces }
  for (const c of front.canisters) for (const id of INGREDIENT_IDS) ounces[id] += c.ounces[id]
  return {
    ...stock,
    emptyCans: stock.emptyCans + front.emptyCans,
    ounces,
    resin: stock.resin + front.resin,
    powder: stock.powder + front.powder,
  }
}

/**
 * A front supply running low or out (5.10, `CONFIG.front.low`): the can supply, an unlocked
 * ingredient's canister in a mixer (`stationId`), or (8.4) the base station's resin canister or
 * powder hopper. `inWarehouse` is how much of it the warehouse has to refill it with.
 */
export interface FrontWarning {
  product: ProductId
  /** The mixer (or the base station) it's in; `null` for the can supply. */
  stationId: string | null
  /** Empty cans up front, hundredths of an ounce in the canister, or scoops in the hopper. */
  amount: number
  level: 'low' | 'out'
  inWarehouse: number
}

/**
 * The front supplies running low or out, in shop order: the can supply, the base station's resin
 * and powder (8.4), then each mixer's unlocked ingredients (mixers in layout order).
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
  const base = state.layout.stations.find((s) => s.type === 'baseStation')
  if (base) {
    check('resin', base.id, state.front.resin, toUnits(config.front.low.resinOunces))
    check('powder', base.id, state.front.powder, config.front.low.powderScoops)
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
  const next: Stock = { ...stock, ounces: { ...stock.ounces } }
  const cans = Math.min(kept.front.emptyCans, config.front.emptyCans)
  next.emptyCans += kept.front.emptyCans - cans
  const canisters = kept.front.canisters.map((c) => {
    const ounces = { ...c.ounces }
    for (const id of INGREDIENT_IDS) {
      const fitted = Math.min(ounces[id], canisterUnits(config))
      next.ounces[id] += ounces[id] - fitted
      ounces[id] = fitted
    }
    return { stationId: c.stationId, ounces }
  })
  // 8.4: the base station's resin and powder, the same way.
  const resin = Math.min(kept.front.resin, toUnits(config.front.resinOunces))
  const powder = Math.min(kept.front.powder, config.front.powderScoops)
  next.resin += kept.front.resin - resin
  next.powder += kept.front.powder - powder
  return {
    stock: next,
    front: { emptyCans: cans, canisters, resin, powder },
    lost: kept.lost,
  }
}
