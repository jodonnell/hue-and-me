import { CONFIG, type Config } from './config'
import { INGREDIENT_IDS, SHEEN_IDS, ounceCost, ouncesOf, roundDollars, sheenCost } from './paint'
import type { CartProduct, IngredientId, ProductId, SheenId, Stock, Unlocks } from './types'

/*
 * The supplies the shop sells (the Inventory spec): products, their kinds, their one package
 * size, prices and bulk discounts, whether they're unlocked and how much of each is in stock. Used by the shared cart
 * (`purchasing.ts`) and the supplier credit (`credit.ts`).
 */

/** Every product, in shop order: empty cans, then sheens and ingredients in display order. */
export const PRODUCT_IDS: readonly ProductId[] = ['emptyCans', ...SHEEN_IDS, ...INGREDIENT_IDS]

/** What kind of product it is (which tab of the shop, which purchase category). */
export type ProductKind = 'emptyCans' | 'sheen' | 'ingredient'

/** True if `value` names a product. */
export function isProductId(value: unknown): value is ProductId {
  return typeof value === 'string' && PRODUCT_IDS.includes(value as ProductId)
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

/**
 * Units in a package of `product`: each product comes in one package (`pack` 0), 1 empty can, 1
 * sheen unit or 8 oz of an ingredient (4.4: the shop used to sell three sizes); 0 for any other
 * `pack`.
 */
export function packUnits(product: ProductId, pack = 0, config: Config = CONFIG): number {
  return pack === 0 ? Math.max(0, config.purchasing.packUnits[productKind(product)]) : 0
}

/** Material cost of one unit (an empty can, a sheen unit, an ounce), in whole dollars. */
export function unitCost(product: ProductId, config: Config = CONFIG): number {
  if (product === 'emptyCans') return config.pricing.canCost
  return isSheenProduct(product) ? sheenCost(product, config) : ounceCost(product, config)
}

/** A bulk discount: `percent` off a line once it holds at least `minUnits` units. */
export interface BulkDiscount {
  minUnits: number
  percent: number
}

/** The bulk discounts on `product`, smallest first (`CONFIG.purchasing.bulkDiscounts`). */
export function bulkDiscounts(
  product: ProductId,
  config: Config = CONFIG
): readonly BulkDiscount[] {
  return config.purchasing.bulkDiscounts[productKind(product)]
}

/**
 * The discount on a line holding `units` units of `product`, in whole percent: the largest bulk
 * discount whose threshold it reaches, 0 below them all.
 */
export function bulkDiscountPercent(
  product: ProductId,
  units: number,
  config: Config = CONFIG
): number {
  let percent = 0
  for (const tier of bulkDiscounts(product, config)) {
    if (units >= tier.minUnits) percent = Math.max(percent, tier.percent)
  }
  return Math.min(100, Math.max(0, percent))
}

/** Price of one package before any discount, in whole dollars. */
export function packPrice(product: ProductId, config: Config = CONFIG): number {
  return unitCost(product, config) * packUnits(product, 0, config)
}

/**
 * What `count` packages of `product` cost in one cart line, in whole dollars: their units at
 * material cost, less the bulk discount the line reaches (`bulkDiscountPercent`), rounded once,
 * half up.
 */
export function supplyLinePrice(
  product: ProductId,
  count: number,
  config: Config = CONFIG
): number {
  const units = packUnits(product, 0, config) * Math.max(0, count)
  const full = unitCost(product, config) * units
  return roundDollars((full * (100 - bulkDiscountPercent(product, units, config))) / 100)
}

/**
 * True if the players may buy `product`: empty cans, shelf upgrades, store upgrades (each tier
 * from its day) and the supplier credit (when offered) always, sheens and ingredients once unlocked, machines and expansions once any is
 * (which one is checked by the cart, see `machineUnlocked` and `expansionUnlocked`).
 */
export function productUnlocked(unlocks: Readonly<Unlocks>, product: CartProduct): boolean {
  if (product === 'machine') return unlocks.machines.length > 0
  if (product === 'expansion') return unlocks.expansions.length > 0
  if (product === 'emptyCans' || product === 'shelf' || product === 'credit') return true
  // 6.9: store upgrades are sold by tier, each from its day (see `upgrades.ts`).
  if (product === 'upgrade') return true
  return isSheenProduct(product)
    ? unlocks.sheens.includes(product)
    : unlocks.ingredients.includes(product as IngredientId)
}

/**
 * One supply's amount in `stock`, in its product's units: empty cans, sheen units, or ounces of
 * an ingredient (which may be fractional: stock keeps hundredths of an ounce, 5.4).
 */
export function stockAmount(stock: Readonly<Stock>, product: ProductId): number {
  if (product === 'emptyCans') return stock.emptyCans
  return isSheenProduct(product)
    ? stock.sheens[product]
    : ouncesOf(stock.ounces[product as IngredientId])
}
