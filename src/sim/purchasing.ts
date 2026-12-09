import type { Outcome } from './cans'
import { CONFIG, type Config } from './config'
import {
  cartHasCredit,
  creditKit,
  creditKitTotal,
  creditKitTotals,
  creditOfferProblem,
  creditRepayment,
} from './credit'
import { dayStep, sameDayStep } from './days'
import {
  MACHINE_KINDS,
  machineName,
  machinePrice,
  machineUnlocked,
  withMachines,
} from './equipment'
import { averageAmountShare, colorWeight, dayDemand } from './demand'
import {
  expansionUnlocked,
  expansionsOwned,
  equipmentTileCount,
  hasExpansion,
  storageBonus,
  withExpansions,
} from './expansions'
import { recordCredit, recordPurchase, type PurchaseCategory } from './ledger'
import { log } from './log'
import { suppliesOnHand } from './restocking'
import {
  SHELF_PURCHASES,
  builtShelves,
  clearPlayersFromStations,
  maxShelfPurchases,
  shelfPack,
  shelfPackParts,
  shelfPurchasePrice,
  shelfPurchasesOwned,
  withShelfPurchase,
  withShelves,
  type BuiltShelf,
  type ShelfPurchase,
} from './storage'
import {
  INGREDIENT_IDS,
  amountParts,
  ouncesOf,
  paintTarget,
  recipeUnits,
  scoopsForSheen,
  toUnits,
} from './paint'
import {
  PRODUCT_IDS,
  isIngredientProduct,
  isProductId,
  packUnits,
  productKind,
  productUnlocked,
  stockAmount,
  supplyLinePrice,
  type ProductKind,
} from './products'
import type {
  CartChange,
  CartLine,
  CartProduct,
  DayState,
  DayStep,
  GameState,
  IngredientId,
  MachineKind,
  PlayerId,
  ProductId,
  Stock,
  StoreLayout,
  Unlocks,
} from './types'
import { earnUnlocks, orderSizes } from './unlocks'
import {
  cartUpgradeTiers,
  projectedUpgrades,
  upgradeTierAt,
  upgradeTiers,
  upgradesCartProblem,
} from './upgrades'

/*
 * Buying supplies between days (the Inventory spec), and the demand forecast that helps decide
 * what to buy.
 *
 * The cart. Before opening (until the countdown starts) and at the results, both players share
 * one shopping cart (`DayState.cart`): either adds packages of a product or takes them out
 * (`changeCart`, a player command checked here). Products are empty cans (lids included), resin
 * and matting powder for bases (8.1) and ounces of each ingredient; only unlocked ingredients can
 * be added. Each comes in one package (`CONFIG.purchasing.packUnits`: 1 can, 8 oz, 8 scoops), added
 * or taken out one at a time; a line's price is its units at material cost (the Pricing spec)
 * less the bulk discount its quantity reaches (`CONFIG.purchasing.bulkDiscounts`), rounded once
 * to whole dollars, half up, so every price shown is whole and a cart's total is the sum of its
 * lines. A change that would take the cart over the cash, or the supplies it brings
 * over the store's storage (`CONFIG.stockCapacity`), is refused; taking packages out never is. A
 * change clears both ready marks, so both players agree to the final cart.
 *
 * Buying. When the host confirms (`confirmDay`), the cart is bought once (`buyCart`): each
 * category's total is charged through the ledger (`recordPurchase`) and the supplies are added
 * to the stock at once (delivered before the next day), and the cart empties. The cart is part of
 * the day, never of the campaign: a save holds what was bought, not a cart still open.
 *
 * The forecast (`dayForecast`) gives the next day's demand as a range of cans (the Days spec's
 * table) and, from what's unlocked, roughly how much resin, matting powder (by the sheens'
 * scoops) and ounces of each ingredient it takes on average: customers pick unlocked sheens evenly
 * and colors by the day's
 * weights (5.6, `colorWeight`). It's worked
 * out from the day number and the unlocks alone, never the day's seeded schedule, so it can't
 * give away the actual orders.
 *
 * Shelf purchases (playtest: a front shelf, a warehouse shelf or an upgrade to 4 slots, see
 * `storage.ts`) are in the cart too, as the product `shelf` whose package is the purchase and its
 * place among the store's shelf purchases (`shelfPack`), so each line's price is fixed: one line
 * per purchase, numbered on from those owned with none skipped (the shop adds the next one).
 * Taking one out moves the later ones up a place (each then costs what it would there), dropping
 * any that no longer has a shelf to go to. Each costs its price, charged once with the rest of
 * the cart (category `storage`), and the shelf is built when the cart is bought (`withShelves`):
 * at the results that is after the round-end review, so it holds tomorrow's paint, not tonight's.
 * A player standing where a new shelf unit goes steps aside.
 *
 * The emergency supplier credit's kit is in the cart too, as the product `credit` (pack 0, once),
 * only while it's offered (see `credit.ts`): its supplies count in the projected stock and the
 * storage room, but it costs the cash nothing; buying it records the credit instead.
 *
 * Machines (the shop's equipment tab, see `equipment.ts`) are the product `machine`, whose
 * package is the machine (its index in `MACHINE_KINDS`) and whose count is how many: each costs
 * its price, charged once with the rest of the cart (category `equipment`), and is built when the
 * cart is bought, in the first free spot of the equipment area. Only unlocked machines can be
 * added, and only as many as there's room for (`cartMachines` must all fit, after any shelf
 * upgrade in the cart); a player standing where a machine goes steps aside.
 *
 * Store upgrades (6.9, see `upgrades.ts`) are the product `upgrade`, whose package is a tier
 * (its index in `upgradeTiers`): each tier once, in order, from its day, charged as equipment and
 * owned once the cart is bought.
 */

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

const PURCHASE_CATEGORY: Readonly<Record<ProductKind, PurchaseCategory>> = {
  emptyCans: 'cans',
  resin: 'base',
  powder: 'base',
  ingredient: 'ingredients',
}

/**
 * Everything the cart can hold, in shop order: the supplies, shelf purchases, supplier credit,
 * machines.
 */
export const CART_PRODUCT_IDS: readonly CartProduct[] = [
  ...PRODUCT_IDS,
  'shelf',
  'credit',
  'machine',
  'expansion',
  'upgrade',
]

/** True if `value` names something the cart can hold. */
export function isCartProduct(value: unknown): value is CartProduct {
  return typeof value === 'string' && CART_PRODUCT_IDS.includes(value as CartProduct)
}

/** A product's name: "Empty cans", "Resin", "Matting powder", an ingredient's, or "Shelf". */
export function productName(product: CartProduct, config: Config = CONFIG): string {
  if (product === 'machine') return 'Machine'
  if (product === 'expansion') return 'Expansion'
  if (product === 'upgrade') return 'Upgrade'
  if (product === 'shelf') return 'Shelf'
  if (product === 'credit') return 'Supplier credit'
  if (product === 'emptyCans') return 'Empty cans'
  if (product === 'resin') return 'Resin'
  if (product === 'powder') return 'Matting powder'
  return config.ingredients.find((i) => i.id === product)?.name ?? product
}

/** The most package sizes any cart product comes in (shelf purchases, machines, expansions). */
export function maxPackSizes(config: Config = CONFIG): number {
  return Math.max(
    1,
    maxShelfPurchases(config) * SHELF_PURCHASES.length,
    MACHINE_KINDS.length,
    config.expansions.length,
    upgradeTiers(config).length
  )
}

/**
 * True if `pack` is one of the product's packages: 0 for supplies (one package each) and the
 * supplier credit, for the shelf a purchase and its place in line (`shelfPack`), a
 * machine (`MACHINE_KINDS`) or an expansion (`CONFIG.expansions`).
 */
export function isPack(product: CartProduct, pack: unknown, config: Config = CONFIG): boolean {
  const sizes =
    product === 'shelf'
      ? maxShelfPurchases(config) * SHELF_PURCHASES.length
      : product === 'machine'
        ? MACHINE_KINDS.length
        : product === 'expansion'
          ? config.expansions.length
          : product === 'upgrade'
            ? upgradeTiers(config).length
            : 1
  return typeof pack === 'number' && Number.isSafeInteger(pack) && pack >= 0 && pack < sizes
}

/**
 * Most packages of one size of `product` in the cart: one shelf purchase, credit kit or expansion,
 * as many machines of a kind as the equipment area behind the desk has spots.
 */
export function maxLineCount(product: CartProduct, config: Config = CONFIG): number {
  if (product === 'machine') return equipmentTileCount(config)
  return product === 'shelf' ||
    product === 'credit' ||
    product === 'expansion' ||
    product === 'upgrade'
    ? 1
    : config.purchasing.maxPacksPerLine
}

/**
 * What a cart line costs the cash, in whole dollars: supplies with their bulk discount (see
 * `supplyLinePrice`), a shelf purchase its price at its place in line, the supplier credit's kit
 * 0 (the supplier pays).
 */
export function lineTotal(line: Readonly<CartLine>, config: Config = CONFIG): number {
  if (line.product === 'credit') return 0
  if (line.product === 'machine') {
    const kind = MACHINE_KINDS[line.pack]
    return kind ? machinePrice(kind, config) * line.count : 0
  }
  if (line.product === 'shelf') {
    const { purchase, index } = shelfPackParts(line.pack)
    return shelfPurchasePrice(purchase, index, config) * line.count
  }
  if (line.product === 'expansion') {
    return (config.expansions[line.pack]?.cost ?? 0) * line.count
  }
  if (line.product === 'upgrade') return (upgradeTierAt(line.pack, config)?.cost ?? 0) * line.count
  return line.pack === 0 ? supplyLinePrice(line.product, line.count, config) : 0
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
    if (line.product === 'credit') continue
    const category =
      line.product === 'shelf'
        ? 'storage'
        : line.product === 'machine' || line.product === 'expansion' || line.product === 'upgrade'
          ? 'equipment'
          : PURCHASE_CATEGORY[productKind(line.product)]
    totals[category] = (totals[category] ?? 0) + lineTotal(line, config)
  }
  return totals
}

/** The shelf purchases in the cart, in the order they're made (package order). */
export function cartShelfPurchases(cart: readonly Readonly<CartLine>[]): ShelfPurchase[] {
  return cart
    .filter((line) => line.product === 'shelf')
    .sort((a, b) => a.pack - b.pack)
    .flatMap((line) => Array.from({ length: line.count }, () => shelfPackParts(line.pack).purchase))
}

/**
 * The shelf once `purchases` are made on the shelf `layout` has (in order; one with nowhere to
 * go is left out), and whether each was made.
 */
export function projectedShelves(
  layout: Readonly<StoreLayout>,
  purchases: readonly ShelfPurchase[],
  config: Config = CONFIG
): { shelves: BuiltShelf[]; made: boolean[] } {
  let shelves = builtShelves(layout, config)
  const made: boolean[] = []
  for (const purchase of purchases) {
    const next = withShelfPurchase(shelves, purchase, config)
    made.push(next.ok)
    if (next.ok) shelves = next.shelves
  }
  return { shelves, made }
}

/** The layout's expansions once the cart is bought (its expansions built). */
function expandedLayout(
  state: Pick<GameState, 'layout'>,
  cart: readonly Readonly<CartLine>[],
  config: Config
): StoreLayout {
  const owned = expansionsOwned(state.layout, config)
  const expansions = projectedExpansions(owned, cart)
  return expansions === owned ? state.layout : withExpansions(state.layout, expansions, config)
}

/**
 * Why the cart's shelf purchases can't be bought, or `null`: one per line, numbered on from the
 * purchases owned with none skipped, and each with a shelf to go to.
 */
function shelvesProblem(
  state: Pick<GameState, 'layout'>,
  cart: readonly Readonly<CartLine>[],
  config: Config
): string | null {
  const lines = cart.filter((line) => line.product === 'shelf').sort((a, b) => a.pack - b.pack)
  if (lines.length === 0) return null
  if (lines.some((line) => line.count !== 1)) return 'Each shelf line is one purchase.'
  const owned = shelfPurchasesOwned(state.layout, config)
  if (lines.some((line, i) => shelfPackParts(line.pack).index !== owned + i)) {
    return 'Shelf prices have changed: add it again.'
  }
  const purchases = lines.map((line) => shelfPackParts(line.pack).purchase)
  const { made } = projectedShelves(state.layout, purchases, config)
  const missed = made.indexOf(false)
  if (missed < 0) return null
  const before = projectedShelves(state.layout, purchases.slice(0, missed), config).shelves
  return shelfRefusal(purchases[missed], before, config)
}

/**
 * Why a shelf purchase has nowhere to go with the shelf `shelves`: an upgrade waits for a shelf to
 * be bought while any unit isn't.
 */
function shelfRefusal(
  purchase: ShelfPurchase,
  shelves: readonly BuiltShelf[],
  config: Config
): string {
  if (purchase === 'upgrade') {
    return shelves.length < config.storage.shelves.length
      ? 'Buy a shelf first.'
      : `Every shelf already has ${config.storage.upgradedSlots} slots.`
  }
  if (purchase === 'front') return 'Every front shelf is bought.'
  return 'Every warehouse shelf is bought.'
}

/**
 * The cart's shelf lines once the purchase at `pack` comes out: the later ones move up a place
 * (`index` one less), and any that then has no shelf to go to is dropped.
 */
function withoutShelfPurchase(
  state: Pick<GameState, 'layout'>,
  cart: readonly Readonly<CartLine>[],
  pack: number,
  config: Config
): CartLine[] {
  const others = cart.filter((line) => line.product !== 'shelf').map((line) => ({ ...line }))
  const purchases = cart
    .filter((line) => line.product === 'shelf' && line.pack !== pack)
    .sort((a, b) => a.pack - b.pack)
    .map((line) => shelfPackParts(line.pack).purchase)
  const { made } = projectedShelves(state.layout, purchases, config)
  const owned = shelfPurchasesOwned(state.layout, config)
  const kept = purchases.filter((_, i) => made[i])
  return [
    ...others,
    ...kept.map((purchase, i) => ({
      product: 'shelf' as const,
      pack: shelfPack(purchase, owned + i),
      count: 1,
    })),
  ]
}

/** The expansions in the cart (indexes into `CONFIG.expansions`), in order. */
export function cartExpansions(cart: readonly Readonly<CartLine>[]): number[] {
  return cart.filter((line) => line.product === 'expansion').map((line) => line.pack)
}

/**
 * How many expansions the store has once the cart is bought: the last one in it (they're bought
 * in order), or `owned` without one.
 */
export function projectedExpansions(owned: number, cart: readonly Readonly<CartLine>[]): number {
  const bought = cartExpansions(cart)
  return bought.length > 0 ? Math.max(owned, bought[bought.length - 1] + 1) : owned
}

/**
 * Why the cart's expansions can't be bought, or `null`: each one unlocked, at most once, none
 * already owned, in order from the first not owned yet with none skipped.
 */
function expansionsProblem(
  state: Pick<GameState, 'layout' | 'unlocks'>,
  cart: readonly Readonly<CartLine>[],
  config: Config
): string | null {
  const bought = cartExpansions(cart)
  if (bought.length === 0) return null
  if (cart.some((line) => line.product === 'expansion' && line.count !== 1)) {
    return 'Each expansion is bought once.'
  }
  for (const index of bought) {
    const expansion = config.expansions[index]
    if (!expansion) return 'Unknown expansion.'
    if (!expansionUnlocked(state.unlocks, expansion.id)) {
      return `The ${expansion.name.toLowerCase()} isn't unlocked yet.`
    }
  }
  const owned = expansionsOwned(state.layout, config)
  if (bought.some((e) => e < owned)) return 'The store already has that expansion.'
  if (bought.some((e, i) => e !== owned + i)) return 'Expansions are bought in order.'
  return null
}

/** The machines in the cart, in the order they'll be built (shop order, then count). */
export function cartMachines(cart: readonly Readonly<CartLine>[]): MachineKind[] {
  return cart.flatMap((line) => {
    const kind = line.product === 'machine' ? MACHINE_KINDS[line.pack] : undefined
    return kind ? Array.from({ length: line.count }, () => kind) : []
  })
}

/**
 * The layout once the cart is bought: its expansions built, the shelf built for its upgrades,
 * then its machines in the first free spots (`dropped` lists any with no room left).
 */
export function projectedLayout(
  state: Pick<GameState, 'layout'>,
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): { layout: GameState['layout']; dropped: MachineKind[] } {
  const expanded = expandedLayout(state, cart, config)
  const purchases = cartShelfPurchases(cart)
  const shelved =
    purchases.length === 0
      ? expanded
      : withShelves(expanded, projectedShelves(expanded, purchases, config).shelves, config)
  const machines = cartMachines(cart)
  if (machines.length === 0) return { layout: shelved, dropped: [] }
  return withMachines(shelved, machines, config)
}

/**
 * Why the cart's machines can't be bought, or `null`: each must be unlocked, the store must have
 * (or the cart buy) the expansion it needs, and all must fit on the equipment floor (after the
 * cart's expansions and shelf upgrades).
 */
function machinesProblem(
  state: Pick<GameState, 'layout' | 'unlocks'>,
  cart: readonly Readonly<CartLine>[],
  config: Config
): string | null {
  const machines = cartMachines(cart)
  if (machines.length === 0) return null
  for (const kind of machines) {
    if (!machineUnlocked(state.unlocks, kind)) {
      return `The ${machineName(kind, config).toLowerCase()} isn't unlocked yet.`
    }
  }
  if (cart.some((l) => l.product === 'machine' && !MACHINE_KINDS[l.pack])) return 'Unknown machine.'
  const projected = projectedLayout(state, cart, config)
  for (const kind of machines) {
    const needs = config.machines[kind].requires
    if (needs && !hasExpansion(projected.layout, needs, config)) {
      const expansion = config.expansions.find((e) => e.id === needs)
      return `The ${machineName(kind, config).toLowerCase()} needs the ${
        expansion?.name.toLowerCase() ?? needs
      }.`
    }
  }
  if (projected.dropped.length > 0) {
    return 'No room for another machine.'
  }
  return null
}

/** Units of `product` the cart brings. */
export function cartUnits(
  cart: readonly Readonly<CartLine>[],
  product: ProductId,
  config: Config = CONFIG
): number {
  return cart
    .filter((line) => line.product === product)
    .reduce((sum, line) => sum + packUnits(product, line.pack, config) * line.count, 0)
}

/** The stock once the cart is delivered (the supplier credit's kit included). */
export function projectedStock(
  stock: Readonly<Stock>,
  basket: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): Stock {
  const cart = cartHasCredit(basket) ? [...basket, ...creditKit(stock, config)] : basket
  // Stock keeps hundredths of an ounce; the cart counts ounces.
  const ounces = { ...stock.ounces }
  for (const id of INGREDIENT_IDS) ounces[id] += toUnits(cartUnits(cart, id, config))
  return {
    emptyCans: stock.emptyCans + cartUnits(cart, 'emptyCans', config),
    ounces,
    resin: stock.resin + toUnits(cartUnits(cart, 'resin', config)),
    powder: stock.powder + cartUnits(cart, 'powder', config),
  }
}

/** How much the store can keep (the Inventory spec's starting capacities). */
export interface StockCapacity {
  emptyCans: number
  /** 8.1: ounces of resin, scoops of matting powder. */
  resinOunces: number
  powderScoops: number
  ouncesPerIngredient: number
}

/** A product's amount in `stock` in its stock units (hundredths of an ounce for resin and ingredients). */
export function stockUnits(stock: Readonly<Stock>, product: ProductId): number {
  if (product === 'emptyCans') return stock.emptyCans
  if (product === 'resin') return stock.resin
  if (product === 'powder') return stock.powder
  return stock.ounces[product]
}

/** The most of a product the store keeps, in its stock units. */
export function capacityUnits(capacity: Readonly<StockCapacity>, product: ProductId): number {
  if (product === 'emptyCans') return capacity.emptyCans
  if (product === 'resin') return toUnits(capacity.resinOunces)
  if (product === 'powder') return capacity.powderScoops
  return toUnits(capacity.ouncesPerIngredient)
}

/** True for the products counted in hundredths of an ounce in stock (resin and ingredients). */
function byTheOunce(product: ProductId): boolean {
  return product === 'resin' || isIngredientProduct(product)
}

/**
 * The store's storage limits for supplies: the Inventory spec's starting ones
 * (`CONFIG.stockCapacity`), plus the bulk storage of each expansion and each supply rack bought
 * (`storageBonus`).
 */
export function stockCapacity(
  state: Pick<GameState, 'layout'>,
  config: Config = CONFIG
): StockCapacity {
  const base = config.stockCapacity
  const bonus = storageBonus(state.layout, config)
  return {
    emptyCans: base.emptyCans + bonus.emptyCans,
    resinOunces: base.resinOunces + bonus.resinOunces,
    powderScoops: base.powderScoops + bonus.powderScoops,
    ouncesPerIngredient: base.ouncesPerIngredient + bonus.ouncesPerIngredient,
  }
}

/**
 * The storage limits once the cart is bought: with the expansions and supply racks in it built
 * (so supplies can be bought with the room they bring), otherwise the limits now.
 */
export function cartStockCapacity(
  state: Pick<GameState, 'layout'>,
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): StockCapacity {
  const grows = cart.some(
    (line) =>
      line.product === 'expansion' ||
      (line.product === 'machine' && MACHINE_KINDS[line.pack] === 'supplyRack')
  )
  if (!grows) return stockCapacity(state, config)
  return stockCapacity({ layout: projectedLayout(state, cart, config).layout }, config)
}

/**
 * The most units of `product` there's room for besides what's in stock and already in the cart
 * (0 when full).
 */
export function roomFor(
  state: Pick<GameState, 'layout' | 'stock'>,
  cart: readonly Readonly<CartLine>[],
  product: ProductId,
  config: Config = CONFIG
): number {
  const capacity = cartStockCapacity(state, cart, config)
  const projected = projectedStock(state.stock, cart, config)
  const units = capacityUnits(capacity, product) - stockUnits(projected, product)
  const left = byTheOunce(product) ? Math.floor(ouncesOf(units)) : units
  return Math.max(0, left)
}

type CartState = Pick<
  GameState,
  'layout' | 'stock' | 'front' | 'unlocks' | 'cash' | 'upgrades' | 'day'
>

/**
 * Why `cart` can't be bought, or `null` if it can: a locked product, the supplier credit's kit
 * when the credit isn't offered, more supplies than there's room for (checked only for the kinds
 * the cart brings, so stock already over the limit never blocks buying something else), shelf
 * upgrades out of order or already owned, store upgrade tiers out of order, owned or not on sale
 * yet (6.9), or more than the cash.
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
  if (cartHasCredit(cart)) {
    const offer = creditOfferProblem(state, config)
    if (offer) return offer
  }
  const capacity = cartStockCapacity(state, cart, config)
  const projected = projectedStock(state.stock, cart, config)
  // What the cart brings, the supplier credit's kit included.
  const brought = cartHasCredit(cart) ? [...cart, ...creditKit(state.stock, config)] : cart
  if (cartUnits(brought, 'emptyCans', config) > 0 && projected.emptyCans > capacity.emptyCans) {
    return `No room: the store keeps ${capacity.emptyCans} empty cans.`
  }
  if (cartUnits(brought, 'resin', config) > 0 && projected.resin > toUnits(capacity.resinOunces)) {
    return `No room: the store keeps ${capacity.resinOunces} oz of resin.`
  }
  if (cartUnits(brought, 'powder', config) > 0 && projected.powder > capacity.powderScoops) {
    return `No room: the store keeps ${capacity.powderScoops} scoops of matting powder.`
  }
  for (const id of INGREDIENT_IDS) {
    const room = toUnits(capacity.ouncesPerIngredient)
    if (cartUnits(brought, id, config) > 0 && projected.ounces[id] > room) {
      return `No room: the store keeps ${capacity.ouncesPerIngredient} oz of ${productName(id, config)}.`
    }
  }
  const expansions = expansionsProblem(state, cart, config)
  if (expansions) return expansions
  const shelves = shelvesProblem(state, cart, config)
  if (shelves) return shelves
  const machines = machinesProblem(state, cart, config)
  if (machines) return machines
  const storeUpgrades = upgradesCartProblem(state, cart, config)
  if (storeUpgrades) return storeUpgrades
  if (cartTotal(cart, config) > state.cash) return 'Not enough cash.'
  return null
}

/** The cart in shop order: products in `CART_PRODUCT_IDS` order, then package. */
function sortCart(cart: CartLine[]): CartLine[] {
  const rank = (line: CartLine) => CART_PRODUCT_IDS.indexOf(line.product) * 100 + line.pack
  return cart.sort((a, b) => rank(a) - rank(b))
}

/** True if `cart` is in shop order with one line per product and package. */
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
  const most = maxLineCount(product, config)
  if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > most) {
    return refuse('Invalid amount.')
  }
  const line = day.cart.find((l) => l.product === product && l.pack === pack)
  const count = Math.max(0, (line?.count ?? 0) + delta)
  if (count > most) {
    return refuse(
      product === 'shelf'
        ? 'Each shelf line is one purchase.'
        : product === 'upgrade'
          ? 'That upgrade is in the cart.'
          : product === 'expansion'
            ? 'That expansion is in the cart.'
            : product === 'credit'
              ? 'The supplier credit is in the cart.'
              : product === 'machine'
                ? 'No room for another machine.'
                : `At most ${most} in one line.`
    )
  }
  // Taking an expansion out takes the later ones out too (they're bought in order), and a store
  // upgrade's tier its line's later tiers (6.9). A shelf purchase's later ones move up a place.
  const ordered = product === 'expansion'
  const tier = product === 'upgrade' ? upgradeTierAt(pack, config) : undefined
  const later = (l: Readonly<CartLine>) =>
    l.product === product &&
    l.pack > pack &&
    (ordered || (tier !== undefined && upgradeTierAt(l.pack, config)?.id === tier.id))
  const others = day.cart
    .filter((l) => l !== line && !(count === 0 && later(l)))
    .map((l) => ({ ...l }))
  const changed = sortCart(count > 0 ? [...others, { product, pack, count }] : others)
  // Taking out an expansion or a supply rack can take away what other lines needed: they go too.
  const shrinks =
    delta < 0 &&
    (product === 'expansion' || (product === 'machine' && MACHINE_KINDS[pack] === 'supplyRack'))
  const cart = shrinks
    ? trimmedCart(state, changed, config)
    : product === 'shelf' && count === 0 && line
      ? sortCart(withoutShelfPurchase(state, day.cart, pack, config))
      : changed
  if (delta > 0) {
    const kind = product === 'machine' ? MACHINE_KINDS[pack] : undefined
    if (kind && !machineUnlocked(state.unlocks, kind)) {
      return refuse(`The ${machineName(kind, config).toLowerCase()} isn't unlocked yet.`)
    }
    const expansion = product === 'expansion' ? config.expansions[pack] : undefined
    if (expansion && !expansionUnlocked(state.unlocks, expansion.id)) {
      return refuse(`The ${expansion.name.toLowerCase()} isn't unlocked yet.`)
    }
    if (!productUnlocked(state.unlocks, product)) {
      return refuse(`${productName(product, config)} isn't unlocked yet.`)
    }
    const problem = cartProblem(state, cart, config)
    if (problem) return refuse(problem)
  }
  return ok(cart)
}

/**
 * `cart` without what it can no longer buy after an expansion or supply rack came out: machines
 * needing an expansion that's no longer owned or in the cart, and supply packages (the latest
 * first) until what's left fits the storage.
 */
function trimmedCart(
  state: CartState,
  cart: readonly Readonly<CartLine>[],
  config: Config
): CartLine[] {
  const expanded = projectedLayout(
    state,
    cart.filter((l) => l.product === 'expansion'),
    config
  ).layout
  let lines = cart
    .filter((l) => {
      if (l.product !== 'machine') return true
      const needs = MACHINE_KINDS[l.pack] && config.machines[MACHINE_KINDS[l.pack]].requires
      return !needs || hasExpansion(expanded, needs, config)
    })
    .map((l) => ({ ...l }))
  const capacity = cartStockCapacity(state, lines, config)
  const overflows = (product: ProductId) =>
    stockUnits(projectedStock(state.stock, lines, config), product) >
    capacityUnits(capacity, product)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!isProductId(line.product)) continue
    while (line.count > 0 && overflows(line.product)) line.count -= 1
  }
  lines = lines.filter((l) => l.count > 0)
  return lines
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
 * ledger and the supplies go into the stock in the same step, and the cart empties. The supplier
 * credit's kit, if in the cart, is recorded as credit (`recordCredit`: owed with the surcharge,
 * no cash paid). Refused, changing nothing, if the cart can't be bought (`cartProblem`). An empty
 * cart changes nothing.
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
  if (cartHasCredit(cart)) {
    const kit = creditKit(state.stock, config)
    const amount = creditKitTotal(kit, config)
    const credited = recordCredit(
      next,
      creditKitTotals(kit, config),
      creditRepayment(amount, config)
    )
    // Only refused for amounts that aren't whole dollars, which shop prices always are.
    if (!credited.ok) return refuse(credited.reason)
    next = credited.value
    log.info('Supplier credit taken', { amount, owed: next.creditOwed })
  }
  log.info('Supplies bought', { total: cartTotal(cart, config), lines: cart.length })
  const shelfPurchases = cartShelfPurchases(cart)
  const machines = cartMachines(cart)
  const expansions = cartExpansions(cart)
  // 6.9: store upgrades are owned from now on (see `upgrades.ts`).
  const tiers = cartUpgradeTiers(cart, config)
  for (const tier of tiers) log.info('Upgrade bought', { upgrade: tier.id, tier: tier.tier + 1 })
  const bought: GameState = {
    ...next,
    stock: projectedStock(state.stock, cart, config),
    upgrades: tiers.length > 0 ? projectedUpgrades(state.upgrades, cart, config) : state.upgrades,
    day: { ...next.day, cart: [] },
  }
  if (shelfPurchases.length === 0 && machines.length === 0 && expansions.length === 0) {
    return ok(bought)
  }
  for (const index of expansions) {
    log.info('Expansion bought', { expansion: config.expansions[index]?.id ?? String(index) })
  }
  if (shelfPurchases.length > 0) log.info('Shelf bought', { purchases: shelfPurchases.join(' ') })
  if (machines.length > 0) log.info('Machines bought', { machines: machines.join(' ') })
  // `cartProblem` checked that every machine fits.
  const { layout } = projectedLayout(state, cart, config)
  return ok(clearPlayersFromStations({ ...bought, layout }, config))
}

/** Roughly what a day's customers will ask for (see the top of the file). */
export interface DayForecast {
  /** The day forecast. */
  day: number
  /** Cans ordered in all (the demand table's range). */
  cans: { min: number; max: number }
  /** The largest order, in cans (from the unlocks). */
  maxOrderSize: number
  /** 8.1: about how many ounces of resin (each can's base). */
  resin: { min: number; max: number }
  /** 8.1: about how many scoops of matting powder (unlocked sheens picked evenly). */
  powder: { min: number; max: number }
  /** About how many ounces of each unlocked ingredient the unlocked colors use. */
  ingredients: { id: IngredientId; min: number; max: number }[]
}

/** The day the shop's forecast is for: today before opening, tomorrow at the results. */
export function forecastDayNumber(day: Readonly<Pick<DayState, 'number' | 'phase'>>): number {
  return day.phase === 'results' ? day.number + 1 : day.number
}

/**
 * The forecast for day `day` with these unlocks: the demand table's range of cans, the resin
 * their bases take and the powder (8.1: the unlocked sheens' scoops, picked evenly), and the
 * unlocked colors' average ounces per can of each
 * unlocked ingredient (weighted as customers pick them, see `colorWeight`; the low end also by
 * the amounts they ask for, `averageAmountShare`, the high end for full cans) times it (rounded
 * outwards). Never uses the seeded schedule.
 */
export function dayForecast(
  day: number,
  unlocks: Readonly<Unlocks>,
  config: Config = CONFIG
): DayForecast {
  const demand = dayDemand(day, config)
  const { min, max } = demand.cans
  const full = recipeUnits(config)
  const share = averageAmountShare(day, config)
  const resinPerCan = ouncesOf(amountParts(full, config).resin)
  const resin = { min: Math.floor(min * resinPerCan * share), max: Math.ceil(max * resinPerCan) }
  const scoops = unlocks.sheens.map((id) => scoopsForSheen(id, config))
  const scoopsPerCan = scoops.length > 0 ? scoops.reduce((a, b) => a + b, 0) / scoops.length : 0
  const powder = { min: Math.floor(min * scoopsPerCan), max: Math.ceil(max * scoopsPerCan) }
  const colors = config.colors.filter((c) => unlocks.colors.includes(c.code))
  // Customers pick colors by weight (`colorWeight`), as the day's orders will (evenly if every
  // weight is 0).
  const weighted = colors.some((c) => colorWeight(c, day, config) > 0)
  const weight = (c: (typeof colors)[number]) => (weighted ? colorWeight(c, day, config) : 1)
  const totalWeight = colors.reduce((sum, c) => sum + weight(c), 0)
  const ingredients = unlocks.ingredients.flatMap((id) => {
    const used = colors.reduce(
      (sum, c) => sum + weight(c) * ouncesOf(paintTarget(c, full, config).ounces[id]),
      0
    )
    if (totalWeight <= 0 || used === 0) return []
    // 7.2: cans asking for less than a full can use less of everything. 7.3: only the low end
    // counts on them; the high end is for full cans, as a day may bring few small ones (buying
    // to an average left a fast pair a cartridge of White short on its day 4).
    const perCan = used / totalWeight
    const low = perCan * share
    return [{ id, min: Math.floor(min * low), max: Math.ceil(max * perCan) }]
  })
  return {
    day,
    cans: { min, max },
    maxOrderSize: orderSizes(unlocks, config).max,
    resin,
    powder,
    ingredients,
  }
}

/**
 * The unlocks the forecast day will have as far as is known now: at the results, tomorrow's
 * (today's totals; tonight's purchases aren't made yet), otherwise today's.
 */
export function forecastUnlocks(
  state: Pick<GameState, 'day' | 'unlocks' | 'stats'>,
  config: Config = CONFIG
): Unlocks {
  const { day } = state
  if (day.phase !== 'results') return state.unlocks
  return earnUnlocks(state.unlocks, forecastDayNumber(day), state.stats, config).unlocks
}

/** The forecast for the day the shop buys for: today before opening, tomorrow at the results. */
export function shopForecast(
  state: Pick<GameState, 'day' | 'unlocks' | 'stats'>,
  config: Config = CONFIG
): DayForecast {
  return dayForecast(forecastDayNumber(state.day), forecastUnlocks(state, config), config)
}

/** How much of a supply "Restock" aims to have on hand. */
export interface RestockTarget {
  product: ProductId
  /** Cans, scoops or ounces. */
  units: number
}

/**
 * What "Restock" (5.8) aims to have on hand for the day the shop buys for: the forecast's high
 * estimate (`shopForecast`) of empty cans, resin, powder and each ingredient, for every supply
 * the shop sells now (an ingredient that unlocks tomorrow is bought before opening).
 */
export function restockTargets(
  state: Pick<GameState, 'day' | 'unlocks' | 'stats'>,
  config: Config = CONFIG
): RestockTarget[] {
  const forecast = shopForecast(state, config)
  const units = (product: ProductId): number => {
    if (product === 'emptyCans') return forecast.cans.max
    if (product === 'resin') return forecast.resin.max
    if (product === 'powder') return forecast.powder.max
    return forecast.ingredients.find((i) => i.id === product)?.max ?? 0
  }
  return PRODUCT_IDS.filter((id) => productUnlocked(state.unlocks, id))
    .map((product) => ({ product, units: units(product) }))
    .filter((target) => target.units > 0)
}

/**
 * The cart "Restock" (5.8) makes: the cart as it is, topped up with packages until every supply
 * reaches its target (`restockTargets`) counting the stock (the warehouse's and the front's, 5.10)
 * and what the cart already brings. It
 * never takes anything out. When the cash or the storage room runs short, packages are added one
 * round at a time across the supplies (empty cans, resin, powder, then ingredients), so each gets
 * its share; a supply with no room or cash for another package stops there.
 */
export function restockedCart(state: GameState, config: Config = CONFIG): CartLine[] {
  let cart = state.day.cart.map((line) => ({ ...line }))
  const capacity = cartStockCapacity(state, cart, config)
  // 5.10: what's up front counts as on hand too; the room is the warehouse's.
  const start = projectedStock(suppliesOnHand(state), cart, config)
  const short = new Map<ProductId, number>()
  for (const { product, units } of restockTargets(state, config)) {
    const missing = units - stockAmount(start, product)
    const pack = packUnits(product, 0, config)
    if (missing > 0 && pack > 0) short.set(product, Math.ceil(missing / pack))
  }
  const fits = (next: readonly CartLine[], product: ProductId) =>
    stockUnits(projectedStock(state.stock, next, config), product) <=
    capacityUnits(capacity, product)
  let added = true
  while (added) {
    added = false
    for (const [product, packs] of short) {
      if (packs <= 0) continue
      const line = cart.find((l) => l.product === product && l.pack === 0)
      const next = line
        ? cart.map((l) => (l === line ? { ...l, count: l.count + 1 } : l))
        : sortCart([...cart, { product, pack: 0, count: 1 }])
      if (cartTotal(next, config) > state.cash || !fits(next, product)) {
        short.set(product, 0)
        continue
      }
      cart = next
      short.set(product, packs - 1)
      added = true
    }
  }
  return cart
}

/**
 * A player presses "Restock" (5.8): the shared cart becomes `restockedCart`, at the step it was
 * pressed for (before opening, until the countdown, or the results). Refused when the shop is
 * closed, when there's nothing to add (stocked up, or no cash or room for any of it), or when the
 * cart can't be bought (`cartProblem`). Like any cart change, it clears both ready marks.
 */
export function restockCart(
  state: GameState,
  playerId: PlayerId,
  step: Readonly<DayStep>,
  config: Config = CONFIG
): Outcome<GameState> {
  if (!state.players.some((p) => p.id === playerId)) return refuse('Unknown player.')
  if (!sameDayStep(step, dayStep(state.day))) return refuse('The shop is closed now.')
  const cart = restockedCart(state, config)
  if (cartPackages(cart) === cartPackages(state.day.cart)) return refuse('Nothing to restock.')
  const problem = cartProblem(state, cart, config)
  if (problem) return refuse(problem)
  log.info('Cart restocked', { playerId, total: cartTotal(cart, config) })
  return ok({ ...state, day: { ...state.day, cart, ready: [] } })
}

/** Packages of supplies, shelf upgrades, machines and expansions in `cart` (not the credit). */
export function cartPackages(cart: readonly Readonly<CartLine>[]): number {
  return cart.reduce((sum, l) => sum + (l.product === 'credit' ? 0 : l.count), 0)
}

/** A supply running low (at or below its threshold) or out (none left). */
export interface StockWarning {
  product: ProductId
  amount: number
  level: 'low' | 'out'
}

/**
 * The supplies running low or out (`CONFIG.lowStock`): empty cans, resin and powder (8.1), and
 * each unlocked ingredient, in shop order.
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
  check('resin', config.lowStock.resinOunces)
  check('powder', config.lowStock.powderScoops)
  for (const id of state.unlocks.ingredients) check(id, config.lowStock.ounces)
  return warnings
}
