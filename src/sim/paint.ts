import { CONFIG, OUNCE_UNITS, type CatalogColor, type Config } from './config'
import type { IngredientId, Ounces, SheenId } from './types'

/*
 * Paint by volume (the Mixing spec) and its prices (the Pricing spec): ounces per ingredient, matching them to the
 * catalog, complexity, selling price, material cost and a display swatch. Validation is always
 * numeric (ounces per ingredient, within the mixing tolerances); the swatch is for looks only.
 *
 * Amounts (`Ounces`) are whole hundredths of an ounce (`OUNCE_UNITS`, 5.4): `toOunces` turns
 * ounces as people write them (config, tests) into them, `ouncesOf` back. Recipes are ratios in
 * parts (7.1): `recipeForAmount` scales one to an amount, `recipeOunces` to a full can.
 *
 * Matching (5.4): a mix's error against a recipe is, per ingredient, how far it is off in ounces.
 * A mix sells as a color when every ingredient is within `mixing.saleToleranceOunces` of that
 * color's recipe and no other catalog color is closer (the sum of the errors); it's a perfect mix
 * when every ingredient is within `mixing.perfectToleranceOunces`. The color a mix is shown as is
 * the closest such color (catalog order breaks a tie); a customer whose color ties for closest
 * takes it.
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

/** Hundredths of an ounce in `ounces` ounces (rounded to the nearest). */
export function toUnits(ounces: number): number {
  return Math.round(ounces * OUNCE_UNITS)
}

/** Ounces in `units` hundredths of an ounce. */
export function ouncesOf(units: number): number {
  return units / OUNCE_UNITS
}

/**
 * Full amounts (hundredths of an ounce) from ounces per ingredient as people write them, e.g.
 * `toOunces({ white: 3, yellow: 1 })` (missing ingredients are 0; fractions like 3.1 are fine).
 */
export function toOunces(partial: Readonly<Partial<Record<IngredientId, number>>>): Ounces {
  const ounces = noOunces()
  for (const id of INGREDIENT_IDS) ounces[id] = toUnits(partial[id] ?? 0)
  return ounces
}

/**
 * An amount for people to read, in ounces with at most one decimal: "3", "3.1", "0.05" stays
 * "0.1" (rounded half up to a tenth; never "0" for a trace above nothing).
 */
export function formatOunces(units: number): string {
  if (!Number.isFinite(units)) return '0'
  const tenths = Math.floor((units * 10) / OUNCE_UNITS + 0.5)
  const shown = units > 0 && tenths === 0 ? 1 : tenths
  return Number.isInteger(shown / 10) ? String(shown / 10) : (shown / 10).toFixed(1)
}

/** Total ounces in a mix. */
export function totalOunces(ounces: Readonly<Ounces>): number {
  return INGREDIENT_IDS.reduce((sum, id) => sum + ounces[id], 0)
}

/** True if both mixes have exactly the same amount of every ingredient. */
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

/** A catalog color's recipe as parts of every ingredient (0 for ingredients not used). */
export function recipeParts(color: Readonly<CatalogColor>): Record<IngredientId, number> {
  const parts = noOunces()
  for (const id of INGREDIENT_IDS) parts[id] = color.recipe[id] ?? 0
  return parts
}

/** All of a recipe's parts added up (3 parts White + 1 part Yellow is 4). */
export function totalParts(color: Readonly<CatalogColor>): number {
  return INGREDIENT_IDS.reduce((sum, id) => sum + (color.recipe[id] ?? 0), 0)
}

/**
 * A recipe scaled to an amount (7.1): `amount` hundredths of an ounce split between the
 * ingredients by their parts, each `parts / total parts × amount`. The result always adds up to
 * exactly `amount`: where a share isn't a whole hundredth, the leftover hundredths go to the
 * largest fractions (ingredient order breaks a tie). Butter Up (3 parts White, 1 part Yellow) at
 * 4 oz is 3 oz White and 1 oz Yellow; at 2 oz, 1.5 oz and 0.5 oz.
 */
export function recipeForAmount(color: Readonly<CatalogColor>, amount: number): Ounces {
  const ounces = noOunces()
  const parts = recipeParts(color)
  const total = totalParts(color)
  const units = Math.max(0, Math.round(amount))
  if (!(total > 0)) return ounces
  const remainders: { id: IngredientId; rest: number }[] = []
  let left = units
  for (const id of INGREDIENT_IDS) {
    const share = parts[id] * units
    ounces[id] = Math.floor(share / total)
    left -= ounces[id]
    remainders.push({ id, rest: share - ounces[id] * total })
  }
  if (left === 0) return ounces
  remainders.sort((a, b) => b.rest - a.rest)
  for (const { id, rest } of remainders) {
    if (left <= 0) break
    if (rest <= 0) continue
    ounces[id] += 1
    left -= 1
  }
  return ounces
}

/**
 * A catalog color's recipe as the ounces of a full can (`canSizeOunces`): every rule that
 * compares paint with a recipe (matching, perfect mix, prices) reads it this way.
 */
export function recipeOunces(color: Readonly<CatalogColor>, config: Config = CONFIG): Ounces {
  return recipeForAmount(color, recipeUnits(config))
}

/** How close a mix is to a recipe: per ingredient errors, in hundredths of an ounce. */
export interface MixError {
  /** The largest error of any one ingredient. */
  max: number
  /** All the errors added up (how far off the mix is as a whole). */
  total: number
}

/** How far `ounces` is from `recipe` (both in hundredths of an ounce). */
export function mixError(ounces: Readonly<Ounces>, recipe: Readonly<Ounces>): MixError {
  let max = 0
  let total = 0
  for (const id of INGREDIENT_IDS) {
    const off = Math.abs(ounces[id] - recipe[id])
    max = Math.max(max, off)
    total += off
  }
  return { max, total }
}

/** How well a mix matches a color: `perfect` (bonus), `good` (sells), `off` (nobody pays). */
export type MixAccuracy = 'perfect' | 'good' | 'off'

/** The tolerances in hundredths of an ounce. */
function tolerances(config: Config): { perfect: number; sale: number } {
  return {
    perfect: toUnits(config.mixing.perfectToleranceOunces),
    sale: toUnits(config.mixing.saleToleranceOunces),
  }
}

/** How well `ounces` matches `color`'s recipe, by the largest error of any one ingredient. */
export function mixAccuracy(
  ounces: Readonly<Ounces>,
  color: Readonly<CatalogColor>,
  config: Config = CONFIG
): MixAccuracy {
  const { max } = mixError(ounces, recipeOunces(color, config))
  const limits = tolerances(config)
  return max <= limits.perfect ? 'perfect' : max <= limits.sale ? 'good' : 'off'
}

/**
 * The catalog colors nearest to a mix (smallest total error), in catalog order, and that error;
 * with `sellable`, only among the colors it's within the sale tolerance of on every ingredient.
 */
function nearestColors(
  ounces: Readonly<Ounces>,
  config: Config,
  sellable: boolean
): { colors: CatalogColor[]; total: number } {
  const { sale } = tolerances(config)
  let best = Infinity
  let colors: CatalogColor[] = []
  for (const color of config.colors) {
    const { max, total } = mixError(ounces, recipeOunces(color, config))
    if (sellable && max > sale) continue
    if (total < best) {
      best = total
      colors = [color]
    } else if (total === best) {
      colors.push(color)
    }
  }
  return { colors, total: best }
}

/**
 * True if a mix sells as `color`: every ingredient within the sale tolerance of its recipe, and
 * no other color it's within the tolerance of is nearer (smaller total error; a tie counts for
 * `color`). A color nearer overall but out of tolerance doesn't count. Never checks the can's
 * total or state.
 */
export function sellsAs(
  ounces: Readonly<Ounces>,
  color: Readonly<CatalogColor>,
  config: Config = CONFIG
): boolean {
  if (mixAccuracy(ounces, color, config) === 'off') return false
  const { total } = mixError(ounces, recipeOunces(color, config))
  return total <= nearestColors(ounces, config, true).total
}

/** The catalog color nearest a mix, whatever the tolerance (catalog order breaks a tie). */
export function closestColor(
  ounces: Readonly<Ounces>,
  config: Config = CONFIG
): CatalogColor | undefined {
  return nearestColors(ounces, config, false).colors[0]
}

/** What a mix is, as far as the catalog is concerned. */
export type MixMatch =
  /** No paint yet. */
  | { kind: 'empty' }
  /**
   * Not a color yet. `candidates` are the catalog colors the mix can still become by adding
   * paint (no ingredient over the recipe by more than the sale tolerance), in catalog order.
   */
  | { kind: 'partial'; candidates: CatalogColor[] }
  /** Sells as `color` (see `sellsAs`); `accuracy` is `perfect` or `good`. */
  | { kind: 'color'; color: CatalogColor; accuracy: Exclude<MixAccuracy, 'off'> }
  /** Sells as no color and can't become one by adding paint: a custom mix. Can't be sold. */
  | { kind: 'custom' }
  /** More than a can holds, or not whole hundredths: never a valid mix. */
  | { kind: 'invalid' }

/** Hundredths of an ounce a can holds (`mixing.canCapacityOunces`). */
export function canCapacityUnits(config: Config = CONFIG): number {
  return toUnits(config.mixing.canCapacityOunces)
}

/** Hundredths of an ounce in a recipe (`canSizeOunces`, the fill line). */
export function recipeUnits(config: Config = CONFIG): number {
  return toUnits(config.canSizeOunces)
}

/**
 * Matches a mix against the whole catalog (locked colors included: a color is what its ounces
 * say, whatever is unlocked): the color it sells as, else the colors it can still become.
 */
export function matchMix(ounces: Readonly<Ounces>, config: Config = CONFIG): MixMatch {
  const valid = INGREDIENT_IDS.every((id) => Number.isSafeInteger(ounces[id]) && ounces[id] >= 0)
  const total = valid ? totalOunces(ounces) : -1
  if (!valid || total > canCapacityUnits(config)) return { kind: 'invalid' }
  if (total === 0) return { kind: 'empty' }
  const color = nearestColors(ounces, config, true).colors[0]
  if (color) {
    const accuracy = mixAccuracy(ounces, color, config) as Exclude<MixAccuracy, 'off'>
    return { kind: 'color', color, accuracy }
  }
  const candidates = canStillBecome(ounces, config)
  return candidates.length > 0 ? { kind: 'partial', candidates } : { kind: 'custom' }
}

/**
 * The catalog colors a mix can still become by adding paint: no ingredient already over the
 * recipe by more than the sale tolerance, and room left in the can for what's missing.
 */
export function canStillBecome(ounces: Readonly<Ounces>, config: Config = CONFIG): CatalogColor[] {
  const { sale } = tolerances(config)
  const room = canCapacityUnits(config) - totalOunces(ounces)
  return config.colors.filter((color) => {
    const recipe = recipeOunces(color, config)
    let missing = 0
    for (const id of INGREDIENT_IDS) {
      if (ounces[id] > recipe[id] + sale) return false
      missing += Math.max(0, recipe[id] - sale - ounces[id])
    }
    return missing <= room
  })
}

/** The catalog color a mix sells as, or `undefined` (custom, partial, empty, invalid). */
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
 * Selling price of a catalog color, in whole dollars (the Pricing spec): base price + sheen
 * premium + the ingredients' per-ounce prices (non-White) + complexity premium, all from the
 * recipe (a hand-poured can sells at its color's price, however close).
 */
export function colorPrice(
  color: Readonly<CatalogColor>,
  sheen: SheenId,
  config: Config = CONFIG
): number {
  const { pricing } = config
  const recipe = recipeOunces(color, config)
  const premiums = pricing.complexityPremiums
  const premium = premiums[Math.min(complexity(recipe), premiums.length) - 1] ?? 0
  const perOunce = INGREDIENT_IDS.reduce(
    (sum, id) => sum + recipe[id] * ingredientDefinition(id, config).pricePerOunce,
    0
  )
  return roundDollars(
    pricing.basePrice +
      sheenDefinition(sheen, config).pricePremium +
      perOunce / OUNCE_UNITS +
      premium
  )
}

/**
 * Selling price of a can, in whole dollars: its color's price (`colorPrice`) if the mix sells as
 * a catalog color (`matchColor`), else `null`: custom mixes can't be sold.
 */
export function sellingPrice(
  ounces: Readonly<Ounces>,
  sheen: SheenId,
  config: Config = CONFIG
): number | null {
  const color = matchColor(ounces, config)
  return color ? colorPrice(color, sheen, config) : null
}

/**
 * Material cost of a can's contents, in whole dollars (the Pricing spec): the empty can (lid included),
 * the sheen if chosen, and the ingredients by the ounce (fractions of an ounce at the same rate),
 * rounded once. Defined for any contents, finished or not, catalog or custom.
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
  return roundDollars(config.pricing.canCost + sheenCost + ingredients / OUNCE_UNITS)
}

/** A sheen's price premium, in whole dollars (the Pricing spec). */
export function sheenPremium(sheen: SheenId, config: Config = CONFIG): number {
  return sheenDefinition(sheen, config).pricePremium
}

/** Material cost of one sheen unit, in whole dollars. */
export function sheenCost(sheen: SheenId, config: Config = CONFIG): number {
  return sheenDefinition(sheen, config).materialCost
}

/** Material cost of one ounce of an ingredient, in dollars (a whole number in the config). */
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

/**
 * What a can's paint is (`matchMix`), counting its lid: once the lid is on nothing more can be
 * poured, so paint that isn't a color yet is a custom mix.
 */
export function matchCan(
  can: Readonly<{ ounces: Ounces; state: string }>,
  config: Config = CONFIG
): MixMatch {
  const match = matchMix(can.ounces, config)
  const open = can.state === 'empty' || can.state === 'mixing'
  return match.kind === 'partial' && !open ? { kind: 'custom' } : match
}

/**
 * Paint amounts for people to read, by short ingredient id: "W3.1 Y0.9" (ingredients with none
 * left out; empty for no paint).
 */
export function ouncesText(ounces: Readonly<Ounces>, config: Config = CONFIG): string {
  return INGREDIENT_IDS.filter((id) => ounces[id] > 0)
    .map((id) => {
      const shortId = config.ingredients.find((i) => i.id === id)?.shortId ?? id
      return `${shortId}${formatOunces(ounces[id])}`
    })
    .join(' ')
}
