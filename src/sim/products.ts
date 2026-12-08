import { CONFIG, type Config } from './config'
import { INGREDIENT_IDS, SHEEN_IDS, ounceCost, roundDollars, sheenCost } from './paint'
import type { CartProduct, IngredientId, ProductId, SheenId, Stock, Unlocks } from './types'

/*
 * The supplies the shop sells (the Inventory spec): products, their kinds, package sizes and
 * prices, whether they're unlocked and how much of each is in stock. Used by the shared cart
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

/** A product's package sizes, small to large: cans or sheen units, or ounces. */
export function packSizes(product: ProductId, config: Config = CONFIG): readonly number[] {
  return config.purchasing.packs[productKind(product)]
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
 * True if the players may buy `product`: empty cans, shelf upgrades and the supplier credit (when
 * offered) always, sheens and ingredients once unlocked, machines and expansions once any is
 * (which one is checked by the cart, see `machineUnlocked` and `expansionUnlocked`).
 */
export function productUnlocked(unlocks: Readonly<Unlocks>, product: CartProduct): boolean {
  if (product === 'machine') return unlocks.machines.length > 0
  if (product === 'expansion') return unlocks.expansions.length > 0
  if (product === 'emptyCans' || product === 'shelf' || product === 'credit') return true
  return isSheenProduct(product)
    ? unlocks.sheens.includes(product)
    : unlocks.ingredients.includes(product as IngredientId)
}

/** One supply's amount in `stock`. */
export function stockAmount(stock: Readonly<Stock>, product: ProductId): number {
  if (product === 'emptyCans') return stock.emptyCans
  return isSheenProduct(product) ? stock.sheens[product] : stock.ounces[product as IngredientId]
}
