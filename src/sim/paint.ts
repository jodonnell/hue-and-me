import { CONFIG, type CatalogColor, type Config } from './config'
import type { IngredientId, Ounces, SheenId } from './types'

/*
 * Paint by volume (the Mixing spec) and its prices (the Pricing spec): ounces per ingredient, matching them to the
 * catalog, complexity, selling price, material cost and a display swatch. Validation is always
 * numeric (exact ounces per ingredient); the swatch is for looks only.
 */

/** Every ingredient, in display order. */
export const INGREDIENT_IDS: readonly IngredientId[] = ['white', 'yellow', 'blue', 'red', 'black']

/** Every sheen, in display order. */
export const SHEEN_IDS: readonly SheenId[] = [
  'matte',
  'semiGloss',
  'eggshell',
  'satin',
  'highGloss',
]

/** Zero ounces of everything. */
export function noOunces(): Ounces {
  return { white: 0, yellow: 0, blue: 0, red: 0, black: 0 }
}

/** Full ounces from a partial list (missing ingredients are 0). */
export function toOunces(partial: Readonly<Partial<Ounces>>): Ounces {
  const ounces = noOunces()
  for (const id of INGREDIENT_IDS) ounces[id] = partial[id] ?? 0
  return ounces
}

/** Total ounces in a mix. */
export function totalOunces(ounces: Readonly<Ounces>): number {
  return INGREDIENT_IDS.reduce((sum, id) => sum + ounces[id], 0)
}

/** True if both mixes have the same ounces of every ingredient. */
export function sameOunces(a: Readonly<Ounces>, b: Readonly<Ounces>): boolean {
  return INGREDIENT_IDS.every((id) => a[id] === b[id])
}

/** Complexity: the number of different ingredients used (the Mixing spec). */
export function complexity(ounces: Readonly<Ounces>): number {
  return INGREDIENT_IDS.filter((id) => ounces[id] > 0).length
}

/** Rounds dollars to a whole number, half up (the Pricing spec: round once, at the end). */
export function roundDollars(amount: number): number {
  return Math.floor(amount + 0.5)
}

/** The catalog color with this code, if any. */
export function colorByCode(code: string, config: Config = CONFIG): CatalogColor | undefined {
  return config.colors.find((c) => c.code === code)
}

/** A catalog color's recipe as full ounces. */
export function recipeOunces(color: Readonly<CatalogColor>): Ounces {
  return toOunces(color.recipe)
}

/** What a mix is, as far as the catalog is concerned. */
export type MixMatch =
  /** No paint yet. */
  | { kind: 'empty' }
  /**
   * Partly filled. `candidates` are the catalog colors the mix can still become by adding
   * ounces (in catalog order); none means it can only end up a custom mix.
   */
  | { kind: 'partial'; candidates: CatalogColor[] }
  /** A full can with exactly a catalog color's ounces. */
  | { kind: 'color'; color: CatalogColor }
  /** A full can that matches no catalog color. Can't be sold. */
  | { kind: 'custom' }
  /** More than a can holds (or not whole ounces): never a valid mix. */
  | { kind: 'invalid' }

/**
 * Matches ounces against the whole catalog (locked colors included: a color is what its ounces
 * say, whatever is unlocked).
 */
export function matchMix(ounces: Readonly<Ounces>, config: Config = CONFIG): MixMatch {
  const valid = INGREDIENT_IDS.every((id) => Number.isSafeInteger(ounces[id]) && ounces[id] >= 0)
  const total = valid ? totalOunces(ounces) : -1
  if (!valid || total > config.canSizeOunces) return { kind: 'invalid' }
  if (total === 0) return { kind: 'empty' }
  if (total < config.canSizeOunces) {
    const candidates = config.colors.filter((color) => {
      const recipe = recipeOunces(color)
      return INGREDIENT_IDS.every((id) => ounces[id] <= recipe[id])
    })
    return { kind: 'partial', candidates }
  }
  const color = config.colors.find((c) => sameOunces(recipeOunces(c), ounces))
  return color ? { kind: 'color', color } : { kind: 'custom' }
}

/** The catalog color a full can's ounces make, or `undefined` (custom, partial, empty, invalid). */
export function matchColor(
  ounces: Readonly<Ounces>,
  config: Config = CONFIG
): CatalogColor | undefined {
  const match = matchMix(ounces, config)
  return match.kind === 'color' ? match.color : undefined
}

function sheenDefinition(sheen: SheenId, config: Config) {
  const found = config.sheens.find((s) => s.id === sheen)
  if (!found) throw new Error(`Unknown sheen ${sheen}`)
  return found
}

function ingredientDefinition(id: IngredientId, config: Config) {
  const found = config.ingredients.find((i) => i.id === id)
  if (!found) throw new Error(`Unknown ingredient ${id}`)
  return found
}

/**
 * Selling price of a can, in whole dollars (the Pricing spec): base price + sheen premium + the
 * ingredients' per-ounce prices (non-White) + complexity premium. `null` unless the ounces are a
 * catalog color: custom mixes can't be sold.
 */
export function sellingPrice(
  ounces: Readonly<Ounces>,
  sheen: SheenId,
  config: Config = CONFIG
): number | null {
  if (!matchColor(ounces, config)) return null
  const { pricing } = config
  const premiums = pricing.complexityPremiums
  const premium = premiums[Math.min(complexity(ounces), premiums.length) - 1] ?? 0
  const perOunce = INGREDIENT_IDS.reduce(
    (sum, id) => sum + ounces[id] * ingredientDefinition(id, config).pricePerOunce,
    0
  )
  return roundDollars(
    pricing.basePrice + sheenDefinition(sheen, config).pricePremium + perOunce + premium
  )
}

/**
 * Material cost of a can's contents, in whole dollars (the Pricing spec): the empty can (lid included),
 * the sheen if chosen, and the ingredients by the ounce. Defined for any contents, finished or
 * not, catalog or custom.
 */
export function materialCost(
  ounces: Readonly<Ounces>,
  sheen: SheenId | null,
  config: Config = CONFIG
): number {
  const ingredients = INGREDIENT_IDS.reduce(
    (sum, id) => sum + ounces[id] * ingredientDefinition(id, config).costPerOunce,
    0
  )
  const sheenCost = sheen === null ? 0 : sheenDefinition(sheen, config).materialCost
  return roundDollars(config.pricing.canCost + sheenCost + ingredients)
}

/** A sheen's price premium, in whole dollars (the Pricing spec). */
export function sheenPremium(sheen: SheenId, config: Config = CONFIG): number {
  return sheenDefinition(sheen, config).pricePremium
}

/** Material cost of one sheen unit, in whole dollars. */
export function sheenCost(sheen: SheenId, config: Config = CONFIG): number {
  return sheenDefinition(sheen, config).materialCost
}

/** Material cost of one ounce of an ingredient, in whole dollars. */
export function ounceCost(ingredient: IngredientId, config: Config = CONFIG): number {
  return ingredientDefinition(ingredient, config).costPerOunce
}

/** Linear-light value of an sRGB channel (0–255). */
function toLinear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function fromLinear(value: number): number {
  const c = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
  return Math.min(255, Math.max(0, Math.round(c * 255)))
}

/**
 * A display color (0xRRGGBB) for a mix, or `null` with no paint. Mixed like pigments: a weighted
 * geometric mean of the ingredients' reflectance per channel, so Yellow and Blue make green and
 * White lightens. Looks only; never used to validate.
 */
export function swatchColor(ounces: Readonly<Ounces>, config: Config = CONFIG): number | null {
  const total = totalOunces(ounces)
  if (!(total > 0)) return null
  const logs = [0, 0, 0]
  for (const id of INGREDIENT_IDS) {
    const weight = ounces[id] / total
    if (weight <= 0) continue
    const rgb = ingredientDefinition(id, config).swatch
    const channels = [(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff]
    channels.forEach((channel, i) => {
      logs[i] += weight * Math.log(Math.max(toLinear(channel), 1e-4))
    })
  }
  const [r, g, b] = logs.map((l) => fromLinear(Math.exp(l)))
  return (r << 16) | (g << 8) | b
}
