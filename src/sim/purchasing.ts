import type { Outcome } from './cans'
import { CONFIG, type Config } from './config'
import { dayStep, sameDayStep } from './days'
import { dayDemand } from './demand'
import { recordPurchase, type PurchaseCategory } from './ledger'
import { log } from './log'
import { clearPlayersFromStations, upgradesOwned, withShelfCapacity } from './storage'
import { shelfCapacity } from './review'
import {
  INGREDIENT_IDS,
  SHEEN_IDS,
  ounceCost,
  recipeOunces,
  roundDollars,
  sheenCost,
} from './paint'
import type {
  CartChange,
  CartLine,
  CartProduct,
  DayState,
  GameState,
  IngredientId,
  PlayerId,
  ProductId,
  SheenId,
  Stock,
  Unlocks,
} from './types'

/*
 * Buying supplies between days (the Inventory spec), and the demand forecast that helps decide
 * what to buy.
 *
 * The cart. Before opening (until the countdown starts) and at the results, both players share
 * one shopping cart (`DayState.cart`): either adds packages of a product or takes them out
 * (`changeCart`, a player command checked here). Products are empty cans (lids included), units
 * of each sheen and ounces of each ingredient; only unlocked sheens and ingredients can be added.
 * Each comes in three package sizes (`CONFIG.purchasing.packs`) with a discount on the larger
 * ones; a package's price is its units at material cost (the Pricing spec) less the discount,
 * rounded once to whole dollars, half up, so every price shown is whole and a cart's total is the
 * sum of its packages. A change that would take the cart over the cash, or the supplies it brings
 * over the store's storage (`CONFIG.stockCapacity`), is refused; taking packages out never is. A
 * change clears both ready marks, so both players agree to the final cart.
 *
 * Buying. When the host confirms (`confirmDay`), the cart is bought once (`buyCart`): each
 * category's total is charged through the ledger (`recordPurchase`) and the supplies are added
 * to the stock at once (delivered before the next day), and the cart empties. The cart is part of
 * the day, never of the campaign: a save holds what was bought, not a cart still open.
 *
 * The forecast (`dayForecast`) gives the next day's demand as a range of cans (the Days spec's
 * table) and, from what's unlocked, roughly how many cans of each sheen and ounces of each
 * ingredient it takes on average: customers pick unlocked colors and sheens evenly. It's worked
 * out from the day number and the unlocks alone, never the day's seeded schedule, so it can't
 * give away the actual orders.
 *
 * Shelf upgrades (the Leftover paint spec, `CONFIG.storageUpgrades`) are in the cart too, as the
 * product `shelf` whose package is the upgrade: one of each at most, bought in order (the first
 * upgrade not owned yet, then the next, ...; taking one out takes out the later ones too). Each
 * costs its price, charged once with the rest of the cart (category `storage`), and the bigger
 * shelf is built when the cart is bought (`withShelfCapacity`): at the results that is after the
 * round-end review, so it holds tomorrow's paint, not tonight's. A player standing where a new
 * shelf unit goes steps aside.
 */

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

/** Every product, in shop order: empty cans, then sheens and ingredients in display order. */
export const PRODUCT_IDS: readonly ProductId[] = ['emptyCans', ...SHEEN_IDS, ...INGREDIENT_IDS]

/** What kind of product it is (which tab of the shop, which purchase category). */
export type ProductKind = 'emptyCans' | 'sheen' | 'ingredient'

const PURCHASE_CATEGORY: Readonly<Record<ProductKind, PurchaseCategory>> = {
  emptyCans: 'cans',
  sheen: 'sheens',
  ingredient: 'ingredients',
}

/** Everything the cart can hold, in shop order: the supplies, then shelf upgrades. */
export const CART_PRODUCT_IDS: readonly CartProduct[] = [...PRODUCT_IDS, 'shelf']

/** True if `value` names a product. */
export function isProductId(value: unknown): value is ProductId {
  return typeof value === 'string' && PRODUCT_IDS.includes(value as ProductId)
}

/** True if `value` names something the cart can hold. */
export function isCartProduct(value: unknown): value is CartProduct {
  return typeof value === 'string' && CART_PRODUCT_IDS.includes(value as CartProduct)
}

export function isSheenProduct(product: ProductId): product is SheenId {
  return SHEEN_IDS.includes(product as SheenId)
}

export function isIngredientProduct(product: ProductId): product is IngredientId {
  return INGREDIENT_IDS.includes(product as IngredientId)
}

export function productKind(product: ProductId): ProductKind {
  if (product === 'emptyCans') return 'emptyCans'
  return isSheenProduct(product) ? 'sheen' : 'ingredient'
}

/** A product's name: "Empty cans", a sheen's or an ingredient's, or "Shelf upgrade". */
export function productName(product: CartProduct, config: Config = CONFIG): string {
  if (product === 'shelf') return 'Shelf upgrade'
  if (product === 'emptyCans') return 'Empty cans'
  if (isSheenProduct(product)) return config.sheens.find((s) => s.id === product)?.name ?? product
  return config.ingredients.find((i) => i.id === product)?.name ?? product
}

/** A product's package sizes, small to large: cans or sheen units, or ounces. */
export function packSizes(product: ProductId, config: Config = CONFIG): readonly number[] {
  return config.purchasing.packs[productKind(product)]
}

/** The most package sizes any product comes in (shelf upgrades count as the shelf's sizes). */
export function maxPackSizes(config: Config = CONFIG): number {
  return Math.max(
    config.storageUpgrades.length,
    ...Object.values(config.purchasing.packs).map((sizes) => sizes.length)
  )
}

/**
 * True if `pack` is one of the product's package sizes (an index into `packSizes`), or for the
 * shelf one of its upgrades (an index into `CONFIG.storageUpgrades`).
 */
export function isPack(product: CartProduct, pack: unknown, config: Config = CONFIG): boolean {
  const sizes =
    product === 'shelf' ? config.storageUpgrades.length : packSizes(product, config).length
  return typeof pack === 'number' && Number.isSafeInteger(pack) && pack >= 0 && pack < sizes
}

/** Material cost of one unit (an empty can, a sheen unit, an ounce), in whole dollars. */
export function unitCost(product: ProductId, config: Config = CONFIG): number {
  if (product === 'emptyCans') return config.pricing.canCost
  return isSheenProduct(product) ? sheenCost(product, config) : ounceCost(product, config)
}

/** The discount on a package size, in whole percent. */
export function packDiscountPercent(pack: number, config: Config = CONFIG): number {
  return config.purchasing.packDiscountPercent[pack] ?? 0
}

/** Units in one package of `product` in size `pack` (0 for a size it doesn't come in). */
export function packUnits(product: ProductId, pack: number, config: Config = CONFIG): number {
  return packSizes(product, config)[pack] ?? 0
}

/**
 * Price of one package, in whole dollars: its units at material cost, less the size's discount,
 * rounded once, half up.
 */
export function packPrice(product: ProductId, pack: number, config: Config = CONFIG): number {
  const full = unitCost(product, config) * packUnits(product, pack, config)
  return roundDollars((full * (100 - packDiscountPercent(pack, config))) / 100)
}

/**
 * True if the players may buy `product`: empty cans and shelf upgrades always, sheens and
 * ingredients once unlocked.
 */
export function productUnlocked(unlocks: Readonly<Unlocks>, product: CartProduct): boolean {
  if (product === 'emptyCans' || product === 'shelf') return true
  return isSheenProduct(product)
    ? unlocks.sheens.includes(product)
    : unlocks.ingredients.includes(product as IngredientId)
}

/** What a cart line costs, in whole dollars (a shelf upgrade: its price; 0 for an unknown one). */
export function lineTotal(line: Readonly<CartLine>, config: Config = CONFIG): number {
  if (line.product === 'shelf') return (config.storageUpgrades[line.pack]?.cost ?? 0) * line.count
  return packPrice(line.product, line.pack, config) * line.count
}

/** What the whole cart costs, in whole dollars. */
export function cartTotal(cart: readonly Readonly<CartLine>[], config: Config = CONFIG): number {
  return cart.reduce((sum, line) => sum + lineTotal(line, config), 0)
}

/** The cart's cost by purchase category, in whole dollars (categories with nothing left out). */
export function cartCategoryTotals(
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): Partial<Record<PurchaseCategory, number>> {
  const totals: Partial<Record<PurchaseCategory, number>> = {}
  for (const line of cart) {
    const category =
      line.product === 'shelf' ? 'storage' : PURCHASE_CATEGORY[productKind(line.product)]
    totals[category] = (totals[category] ?? 0) + lineTotal(line, config)
  }
  return totals
}

/** The shelf upgrades in the cart (indexes into `CONFIG.storageUpgrades`), in order. */
export function cartUpgrades(cart: readonly Readonly<CartLine>[]): number[] {
  return cart.filter((line) => line.product === 'shelf').map((line) => line.pack)
}

/**
 * The shelf's capacity once the cart is bought: the last upgrade in it, or the capacity now
 * (`capacity`) without one.
 */
export function projectedShelfCapacity(
  capacity: number,
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): number {
  const upgrades = cartUpgrades(cart)
  const last = upgrades[upgrades.length - 1]
  return last === undefined ? capacity : (config.storageUpgrades[last]?.capacity ?? capacity)
}

/**
 * Why the cart's shelf upgrades can't be bought, or `null`: each one at most once, none already
 * owned, in order from the first not owned yet with none skipped.
 */
function upgradesProblem(
  state: Pick<GameState, 'layout'>,
  cart: readonly Readonly<CartLine>[],
  config: Config
): string | null {
  const owned = upgradesOwned(shelfCapacity(state.layout), config)
  const upgrades = cartUpgrades(cart)
  if (cart.some((line) => line.product === 'shelf' && line.count !== 1)) {
    return 'Each shelf upgrade is bought once.'
  }
  if (upgrades.some((u) => u < owned)) return 'The shelf already has that upgrade.'
  if (upgrades.some((u, i) => u !== owned + i)) return 'Shelf upgrades are bought in order.'
  return null
}

/** Units of `product` the cart brings, all package sizes together. */
export function cartUnits(
  cart: readonly Readonly<CartLine>[],
  product: ProductId,
  config: Config = CONFIG
): number {
  return cart
    .filter((line) => line.product === product)
    .reduce((sum, line) => sum + packUnits(product, line.pack, config) * line.count, 0)
}

/** One supply's amount in `stock`. */
export function stockAmount(stock: Readonly<Stock>, product: ProductId): number {
  if (product === 'emptyCans') return stock.emptyCans
  return isSheenProduct(product) ? stock.sheens[product] : stock.ounces[product as IngredientId]
}

/** The stock once the cart is delivered. */
export function projectedStock(
  stock: Readonly<Stock>,
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): Stock {
  const sheens = { ...stock.sheens }
  for (const id of SHEEN_IDS) sheens[id] += cartUnits(cart, id, config)
  const ounces = { ...stock.ounces }
  for (const id of INGREDIENT_IDS) ounces[id] += cartUnits(cart, id, config)
  return { emptyCans: stock.emptyCans + cartUnits(cart, 'emptyCans', config), sheens, ounces }
}

/** How much the store can keep (the Inventory spec's starting capacities). */
export interface StockCapacity {
  emptyCans: number
  /** All sheens together. */
  sheenUnits: number
  ouncesPerIngredient: number
}

/** The store's storage limits for supplies (later tasks add supply racks). */
export function stockCapacity(
  _state: Pick<GameState, 'layout'>,
  config: Config = CONFIG
): StockCapacity {
  return { ...config.stockCapacity }
}

/** Total sheen units in `stock`. */
export function sheenUnits(stock: Readonly<Stock>): number {
  return SHEEN_IDS.reduce((sum, id) => sum + stock.sheens[id], 0)
}

/**
 * The most units of `product` there's room for besides what's in stock and already in the cart
 * (0 when full). Sheens share their room.
 */
export function roomFor(
  state: Pick<GameState, 'layout' | 'stock'>,
  cart: readonly Readonly<CartLine>[],
  product: ProductId,
  config: Config = CONFIG
): number {
  const capacity = stockCapacity(state, config)
  const projected = projectedStock(state.stock, cart, config)
  const left =
    product === 'emptyCans'
      ? capacity.emptyCans - projected.emptyCans
      : isSheenProduct(product)
        ? capacity.sheenUnits - sheenUnits(projected)
        : capacity.ouncesPerIngredient - projected.ounces[product as IngredientId]
  return Math.max(0, left)
}

type CartState = Pick<GameState, 'layout' | 'stock' | 'unlocks' | 'cash'>

/**
 * Why `cart` can't be bought, or `null` if it can: a locked product, more supplies than there's
 * room for (checked only for the kinds the cart brings, so stock already over the limit never
 * blocks buying something else), shelf upgrades out of order or already owned, or more than the
 * cash.
 */
export function cartProblem(
  state: CartState,
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): string | null {
  for (const line of cart) {
    if (!productUnlocked(state.unlocks, line.product)) {
      return `${productName(line.product, config)} isn't unlocked yet.`
    }
  }
  const capacity = stockCapacity(state, config)
  const projected = projectedStock(state.stock, cart, config)
  if (cartUnits(cart, 'emptyCans', config) > 0 && projected.emptyCans > capacity.emptyCans) {
    return `No room: the store keeps ${capacity.emptyCans} empty cans.`
  }
  const buysSheens = SHEEN_IDS.some((id) => cartUnits(cart, id, config) > 0)
  if (buysSheens && sheenUnits(projected) > capacity.sheenUnits) {
    return `No room: the store keeps ${capacity.sheenUnits} sheen units in all.`
  }
  for (const id of INGREDIENT_IDS) {
    if (cartUnits(cart, id, config) > 0 && projected.ounces[id] > capacity.ouncesPerIngredient) {
      return `No room: the store keeps ${capacity.ouncesPerIngredient} oz of ${productName(id, config)}.`
    }
  }
  const upgrades = upgradesProblem(state, cart, config)
  if (upgrades) return upgrades
  if (cartTotal(cart, config) > state.cash) return 'Not enough cash.'
  return null
}

/** The cart in shop order: products in `PRODUCT_IDS` order, then package size. */
function sortCart(cart: CartLine[]): CartLine[] {
  const rank = (line: CartLine) => CART_PRODUCT_IDS.indexOf(line.product) * 100 + line.pack
  return cart.sort((a, b) => rank(a) - rank(b))
}

/** True if `cart` is in shop order with one line per product and package size. */
export function cartInOrder(cart: readonly Readonly<CartLine>[]): boolean {
  const rank = (line: Readonly<CartLine>) =>
    CART_PRODUCT_IDS.indexOf(line.product) * 100 + line.pack
  return cart.every((line, i) => i === 0 || rank(cart[i - 1]) < rank(line))
}

/** The cart with `change` made (lines that reach 0 are dropped), or why it can't be. */
function changedCart(
  state: GameState,
  change: Readonly<CartChange>,
  config: Config
): Outcome<CartLine[]> {
  const { day } = state
  if (!sameDayStep(change.step, dayStep(day))) return refuse('The shop is closed now.')
  const { product, pack, delta } = change
  if (!isCartProduct(product) || !isPack(product, pack, config)) return refuse('Unknown product.')
  const most = product === 'shelf' ? 1 : config.purchasing.maxPacksPerLine
  if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > most) {
    return refuse('Invalid amount.')
  }
  const line = day.cart.find((l) => l.product === product && l.pack === pack)
  const count = Math.max(0, (line?.count ?? 0) + delta)
  if (count > most) {
    return refuse(
      product === 'shelf' ? 'That upgrade is in the cart.' : `At most ${most} of one package.`
    )
  }
  // Taking a shelf upgrade out takes the later ones out too (they're bought in order).
  const others = day.cart
    .filter(
      (l) =>
        l !== line &&
        !(count === 0 && product === 'shelf' && l.product === 'shelf' && l.pack > pack)
    )
    .map((l) => ({ ...l }))
  const cart = sortCart(count > 0 ? [...others, { product, pack, count }] : others)
  if (delta > 0) {
    if (!productUnlocked(state.unlocks, product)) {
      return refuse(`${productName(product, config)} isn't unlocked yet.`)
    }
    const problem = cartProblem(state, cart, config)
    if (problem) return refuse(problem)
  }
  return ok(cart)
}

/**
 * Why `change` would be refused now, or `null` if it would be made (for the shop's buttons; the
 * sim checks again when the command arrives).
 */
export function cartChangeProblem(
  state: GameState,
  change: Readonly<CartChange>,
  config: Config = CONFIG
): string | null {
  const changed = changedCart(state, change, config)
  return changed.ok ? null : changed.reason
}

/**
 * A player adds packages to the shared cart or takes them out (see the top of the file): only at
 * the step the change was made at (before opening, until the countdown, or the results), for a
 * known product and package size. Adding is refused for a locked product, or when the cart would
 * cost more than the cash or bring more than there's room for; taking out is always allowed
 * (down to none). A change clears both ready marks; one that changes nothing changes nothing.
 */
export function changeCart(
  state: GameState,
  playerId: PlayerId,
  change: Readonly<CartChange>,
  config: Config = CONFIG
): Outcome<GameState> {
  if (!state.players.some((p) => p.id === playerId)) return refuse('Unknown player.')
  const changed = changedCart(state, change, config)
  if (!changed.ok) return changed
  const cart = changed.value
  const same =
    cart.length === state.day.cart.length &&
    cart.every((l, i) => {
      const old = state.day.cart[i]
      return l.product === old.product && l.pack === old.pack && l.count === old.count
    })
  if (same) return ok(state)
  log.info('Cart changed', {
    playerId,
    product: change.product,
    pack: change.pack,
    delta: change.delta,
  })
  return ok({ ...state, day: { ...state.day, cart, ready: [] } })
}

/**
 * Buys the cart, once (see the top of the file): each category's total is charged through the
 * ledger and the supplies go into the stock in the same step, and the cart empties. Refused,
 * changing nothing, if the cart can't be bought (`cartProblem`). An empty cart changes nothing.
 */
export function buyCart(state: GameState, config: Config = CONFIG): Outcome<GameState> {
  const { cart } = state.day
  if (cart.length === 0) return ok(state)
  const problem = cartProblem(state, cart, config)
  if (problem) return refuse(problem)
  let next: GameState = state
  const totals = cartCategoryTotals(cart, config)
  for (const category of Object.keys(totals) as PurchaseCategory[]) {
    const charged = recordPurchase(next, { category, amount: totals[category] ?? 0 })
    // `cartProblem` checked the whole total against the cash, so this can't happen.
    if (!charged.ok) return refuse(charged.reason)
    next = charged.value
  }
  log.info('Supplies bought', { total: cartTotal(cart, config), lines: cart.length })
  const capacity = shelfCapacity(state.layout)
  const newCapacity = projectedShelfCapacity(capacity, cart, config)
  const bought: GameState = {
    ...next,
    stock: projectedStock(state.stock, cart, config),
    day: { ...next.day, cart: [] },
  }
  if (newCapacity === capacity) return ok(bought)
  log.info('Shelf upgraded', { capacity: newCapacity })
  return ok(
    clearPlayersFromStations(
      { ...bought, layout: withShelfCapacity(bought.layout, newCapacity, config) },
      config
    )
  )
}

/** Roughly what a day's customers will ask for (see the top of the file). */
export interface DayForecast {
  /** The day forecast. */
  day: number
  /** Cans ordered in all (the demand table's range). */
  cans: { min: number; max: number }
  /** The largest order, in cans. */
  maxOrderSize: number
  /** About how many cans of each unlocked sheen. */
  sheens: { id: SheenId; min: number; max: number }[]
  /** About how many ounces of each unlocked ingredient the unlocked colors use. */
  ingredients: { id: IngredientId; min: number; max: number }[]
}

/** The day the shop's forecast is for: today before opening, tomorrow at the results. */
export function forecastDayNumber(day: Readonly<Pick<DayState, 'number' | 'phase'>>): number {
  return day.phase === 'results' ? day.number + 1 : day.number
}

/**
 * The forecast for day `day` with these unlocks: the demand table's range of cans, and an even
 * share of it for each unlocked sheen, and the unlocked colors' average ounces per can of each
 * unlocked ingredient times it (rounded outwards). Never uses the seeded schedule.
 */
export function dayForecast(
  day: number,
  unlocks: Readonly<Unlocks>,
  config: Config = CONFIG
): DayForecast {
  const demand = dayDemand(day, config)
  const { min, max } = demand.cans
  const sheens = unlocks.sheens.map((id) => ({
    id,
    min: Math.floor(min / unlocks.sheens.length),
    max: Math.ceil(max / unlocks.sheens.length),
  }))
  const colors = config.colors.filter((c) => unlocks.colors.includes(c.code))
  const ingredients = unlocks.ingredients.flatMap((id) => {
    const used = colors.reduce((sum, c) => sum + recipeOunces(c)[id], 0)
    if (colors.length === 0 || used === 0) return []
    const perCan = used / colors.length
    return [{ id, min: Math.floor(min * perCan), max: Math.ceil(max * perCan) }]
  })
  return { day, cans: { min, max }, maxOrderSize: demand.maxOrderSize, sheens, ingredients }
}

/** A supply running low (at or below its threshold) or out (none left). */
export interface StockWarning {
  product: ProductId
  amount: number
  level: 'low' | 'out'
}

/**
 * The supplies running low or out (`CONFIG.lowStock`): empty cans, and each unlocked sheen and
 * ingredient, in shop order.
 */
export function stockWarnings(
  state: Pick<GameState, 'stock' | 'unlocks'>,
  config: Config = CONFIG
): StockWarning[] {
  const warnings: StockWarning[] = []
  const check = (product: ProductId, threshold: number) => {
    const amount = stockAmount(state.stock, product)
    if (amount <= 0) warnings.push({ product, amount, level: 'out' })
    else if (amount <= threshold) warnings.push({ product, amount, level: 'low' })
  }
  check('emptyCans', config.lowStock.emptyCans)
  for (const id of state.unlocks.sheens) check(id, config.lowStock.sheenUnits)
  for (const id of state.unlocks.ingredients) check(id, config.lowStock.ounces)
  return warnings
}
