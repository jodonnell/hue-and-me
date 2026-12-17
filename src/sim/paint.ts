import { CONFIG, OUNCE_UNITS, type CatalogColor, type Config } from './config'
import type { BaseLiquidId, IngredientId, Ounces, SheenId } from './types'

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
 *
 * Amounts (7.2): orders ask for a can of 2, 4, 6 or 8 oz (`orderAmountsOunces`). Every rule above
 * is read at an amount: the recipe scaled to it, with both tolerances scaled with it
 * (`tolerancesAt`). A can fills an order item when it sells as the item's color at the item's
 * amount (`sellsAs` with that amount), so a full can never fills a 4 oz order and two 4 oz cans
 * never make an 8 oz one. A mix may sell at two neighbouring amounts (7 oz of Butter Up is
 * within the tolerances of both 6 and 8 oz) and then fills either. What a can is shown as
 * (`matchMix`, the shelf card and other labels) is the amount nearest its total ounces that it
 * sells at.
 *
 * The base (8.1): a can is a base of water and resin with the pigments on top (`Mix`). Every rule
 * reads all three together: a can's amount is everything poured (matting powder takes no room),
 * and a color at an amount is water and resin each a quarter of it and the recipe scaled to the
 * other half (`mixing.baseParts`, `paintTarget`). Each of them, water and resin included, must be
 * within the tolerances. The sheen isn't part of the mix: it comes from the base's scoops of
 * matting powder (`sheenForScoops`).
 */

/** Every ingredient, in display order. */
export const INGREDIENT_IDS: readonly IngredientId[] = ['white', 'yellow', 'blue', 'red', 'black']

/** The base's liquids (8.1), in display order. */
export const BASE_LIQUID_IDS: readonly BaseLiquidId[] = ['water', 'resin']

/**
 * What's poured into a can (8.1): the pigments by ingredient (`ounces`) and the base's `water`
 * and `resin`, all in hundredths of an ounce. A can is one (`CanContents`).
 */
export interface Mix {
  ounces: Ounces
  water: number
  resin: number
}

/** A mix of pigments alone, with no base (for amounts and swatches). */
export function pigmentsOnly(ounces: Readonly<Ounces>): Mix {
  return { ounces: { ...ounces }, water: 0, resin: 0 }
}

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

/** Total ounces of pigments. */
export function totalOunces(ounces: Readonly<Ounces>): number {
  return INGREDIENT_IDS.reduce((sum, id) => sum + ounces[id], 0)
}

/** Everything poured into a can (8.1): water, resin and pigments (powder takes no room). */
export function mixTotal(mix: Readonly<Mix>): number {
  return mix.water + mix.resin + totalOunces(mix.ounces)
}

/**
 * An amount split into the base's water and resin and the pigments (8.1, `mixing.baseParts`), in
 * hundredths of an ounce, adding up to exactly `amount` (the pigments take what rounding leaves):
 * 8 oz is 2 oz of water, 2 oz of resin and 4 oz of pigments.
 */
export function amountParts(
  amount: number,
  config: Config = CONFIG
): { water: number; resin: number; pigments: number } {
  const units = Math.max(0, Math.round(amount))
  const parts = config.mixing.baseParts
  const total = parts.water + parts.resin + parts.pigments
  if (!(total > 0)) return { water: 0, resin: 0, pigments: units }
  const water = Math.round((units * parts.water) / total)
  const resin = Math.round((units * parts.resin) / total)
  return { water, resin, pigments: Math.max(0, units - water - resin) }
}

/**
 * What a can of `color` at `amount` holds (8.1): the base's water and resin (`amountParts`) and
 * the recipe scaled to the pigments' share. Every rule compares paint with this.
 */
export function paintTarget(
  color: Readonly<CatalogColor>,
  amount: number,
  config: Config = CONFIG
): Mix {
  const target = sharedTarget(color, amount, config)
  // A copy: callers may keep (or change) what they're given.
  return { ounces: { ...target.ounces }, water: target.water, resin: target.resin }
}

/**
 * `paintTarget` without the copy, for the checks in this file that only read it: they compare a
 * mix with every color's target, many times a tick.
 */
function sharedTarget(
  color: Readonly<CatalogColor>,
  amount: number,
  config: Config
): Readonly<Mix> {
  let byConfig = targetCache.get(color)
  if (!byConfig) {
    byConfig = new Map()
    targetCache.set(color, byConfig)
  }
  let byAmount = byConfig.get(config)
  if (!byAmount) {
    byAmount = new Map()
    byConfig.set(config, byAmount)
  }
  let target = byAmount.get(amount)
  if (!target) {
    const parts = amountParts(amount, config)
    target = {
      ounces: recipeForAmount(color, parts.pigments),
      water: parts.water,
      resin: parts.resin,
    }
    byAmount.set(amount, target)
  }
  return target
}

/**
 * Targets already worked out, per color, config and amount: every check of a mix compares it
 * with every color's target, many times a tick.
 */
const targetCache = new WeakMap<Readonly<CatalogColor>, Map<Config, Map<number, Mix>>>()

/** A sheen's scoops of matting powder (8.1). */
export function scoopsForSheen(sheen: SheenId, config: Config = CONFIG): number {
  return sheenDefinition(sheen, config).scoops
}

/** The sheen a base with `scoops` scoops of powder makes (8.1), or `null` if none does. */
export function sheenForScoops(scoops: number, config: Config = CONFIG): SheenId | null {
  return config.sheens.find((s) => s.scoops === scoops)?.id ?? null
}

/** The most scoops a base takes: the most any sheen needs (8.1). */
export function maxScoops(config: Config = CONFIG): number {
  return Math.max(0, ...config.sheens.map((s) => s.scoops))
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
 * 4 oz is 3 oz White and 1 oz Yellow; at 2 oz, 1.5 oz and 0.5 oz (the pigments of an 8 oz can
 * and a 4 oz one).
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
 * A catalog color's recipe in parts scaled to a full can (`canSizeOunces`): what prices read (8.1:
 * a can's pigments are only half of it, see `paintTarget`; the ratio is the same).
 */
export function recipeOunces(color: Readonly<CatalogColor>, config: Config = CONFIG): Ounces {
  return recipeForAmount(color, recipeUnits(config))
}

/**
 * The amounts an order may ask for (`orderAmountsOunces`, and always a full can), in hundredths of
 * an ounce, ascending.
 */
export function orderAmounts(config: Config = CONFIG): number[] {
  const amounts = config.orderAmountsOunces.map(toUnits).filter((a) => a > 0)
  // A full can is always one of them.
  return [...new Set([...amounts, recipeUnits(config)])].sort((a, b) => a - b)
}

/**
 * The order amount nearest a can's total ounces, the larger of two equally near (hundredths of an
 * ounce): only what it's shown as (see `matchMix`), never whether it sells.
 */
export function canAmount(mix: Readonly<Mix>, config: Config = CONFIG): number {
  return amountsByNearness(mixTotal(mix), config)[0]
}

/** The order amounts, nearest `total` first (of two equally near, the larger first). */
function amountsByNearness(total: number, config: Config): number[] {
  return orderAmounts(config).sort((a, b) => Math.abs(total - a) - Math.abs(total - b) || b - a)
}

/** How close a mix is to a recipe: per ingredient errors, in hundredths of an ounce. */
export interface MixError {
  /** The largest error of any one ingredient. */
  max: number
  /** All the errors added up (how far off the mix is as a whole). */
  total: number
}

/** How far `mix` is from `target` (both in hundredths of an ounce), water and resin included. */
function mixError(mix: Readonly<Mix>, target: Readonly<Mix>): MixError {
  let max = Math.max(Math.abs(mix.water - target.water), Math.abs(mix.resin - target.resin))
  let total = Math.abs(mix.water - target.water) + Math.abs(mix.resin - target.resin)
  for (const id of INGREDIENT_IDS) {
    const off = Math.abs(mix.ounces[id] - target.ounces[id])
    max = Math.max(max, off)
    total += off
  }
  return { max, total }
}

/** How well a mix matches a color: `perfect` (bonus), `good` (sells), `off` (nobody pays). */
export type MixAccuracy = 'perfect' | 'good' | 'off'

/**
 * The tolerances at an amount (7.2), in hundredths of an ounce: the full can's
 * (`mixing.perfectToleranceOunces`, `mixing.saleToleranceOunces`) scaled by `amount / full can`,
 * but never below `mixing.minPerfectToleranceOunces` / `mixing.minSaleToleranceOunces` (nor above
 * the full can's).
 */
export function tolerancesAt(
  amount: number,
  config: Config = CONFIG
): { perfect: number; sale: number } {
  const full = recipeUnits(config)
  const share = full > 0 ? Math.min(1, Math.max(0, amount / full)) : 1
  const scaled = (ounces: number, min: number) => {
    const top = toUnits(ounces)
    return Math.min(top, Math.max(toUnits(min), Math.round(top * share)))
  }
  const { mixing } = config
  return {
    perfect: scaled(mixing.perfectToleranceOunces, mixing.minPerfectToleranceOunces),
    sale: scaled(mixing.saleToleranceOunces, mixing.minSaleToleranceOunces),
  }
}

/**
 * How well `ounces` matches `color`'s recipe at `amount` (default a full can), by the largest
 * error of any one ingredient against the recipe scaled to it.
 */
export function mixAccuracy(
  mix: Readonly<Mix>,
  color: Readonly<CatalogColor>,
  config: Config = CONFIG,
  amount: number = recipeUnits(config)
): MixAccuracy {
  const { max } = mixError(mix, sharedTarget(color, amount, config))
  const limits = tolerancesAt(amount, config)
  return max <= limits.perfect ? 'perfect' : max <= limits.sale ? 'good' : 'off'
}

/**
 * The catalog colors nearest to a mix (smallest total error) at `amount`, in catalog order, and
 * that error; with `sellable`, only among the colors it's within the sale tolerance of on every
 * ingredient.
 */
function nearestColors(
  mix: Readonly<Mix>,
  config: Config,
  sellable: boolean,
  amount: number
): { colors: CatalogColor[]; total: number } {
  const { sale } = tolerancesAt(amount, config)
  let best = Infinity
  let colors: CatalogColor[] = []
  for (const color of config.colors) {
    const { max, total } = mixError(mix, sharedTarget(color, amount, config))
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
 * True if a mix sells as `color` at `amount` (7.2; default a full can): every ingredient within
 * the sale tolerance at that amount of the recipe scaled to it, and no other color it's within
 * the tolerance of at that amount is nearer (smaller total error; a tie counts for `color`). A
 * color nearer overall but out of tolerance doesn't count. Never checks the can's state.
 */
export function sellsAs(
  mix: Readonly<Mix>,
  color: Readonly<CatalogColor>,
  config: Config = CONFIG,
  amount: number = recipeUnits(config)
): boolean {
  if (mixAccuracy(mix, color, config, amount) === 'off') return false
  const { total } = mixError(mix, sharedTarget(color, amount, config))
  return total <= nearestColors(mix, config, true, amount).total
}

/**
 * The catalog color nearest a mix at the amount nearest its total, whatever the tolerance
 * (catalog order breaks a tie).
 */
export function closestColor(
  mix: Readonly<Mix>,
  config: Config = CONFIG
): CatalogColor | undefined {
  return nearestColors(mix, config, false, canAmount(mix, config)).colors[0]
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
  /**
   * Sells as `color` (see `sellsAs`) at `amount` (hundredths of an ounce: of the amounts it
   * sells at, the nearest its total); `accuracy` is `perfect` or `good` at that amount.
   */
  | {
      kind: 'color'
      color: CatalogColor
      accuracy: Exclude<MixAccuracy, 'off'>
      amount: number
    }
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
 * say, whatever is unlocked): the color it sells as, else the colors it can still become (at any
 * order amount). Of the `amounts` (default every order amount) it sells at, the one nearest its
 * total ounces is the one it's shown as (7.2).
 */
export function matchMix(
  mix: Readonly<Mix>,
  config: Config = CONFIG,
  amounts: readonly number[] = orderAmounts(config)
): MixMatch {
  const whole = (units: number) => Number.isSafeInteger(units) && units >= 0
  const valid =
    INGREDIENT_IDS.every((id) => whole(mix.ounces[id])) && whole(mix.water) && whole(mix.resin)
  const total = valid ? mixTotal(mix) : -1
  if (!valid || total > canCapacityUnits(config)) return { kind: 'invalid' }
  if (total === 0) return { kind: 'empty' }
  for (const amount of amountsByNearness(total, config)) {
    if (!amounts.includes(amount)) continue
    const color = nearestColors(mix, config, true, amount).colors[0]
    if (!color) continue
    const accuracy = mixAccuracy(mix, color, config, amount) as Exclude<MixAccuracy, 'off'>
    return { kind: 'color', color, accuracy, amount }
  }
  const candidates = canStillBecome(mix, config)
  return candidates.length > 0 ? { kind: 'partial', candidates } : { kind: 'custom' }
}

/**
 * The catalog colors a mix can still become by adding paint, at `amount` (7.2), or at any order
 * amount if none is given: no ingredient already over the recipe scaled to the amount by more
 * than its sale tolerance, and room left in the can for what's missing. In catalog order.
 */
export function canStillBecome(
  mix: Readonly<Mix>,
  config: Config = CONFIG,
  amount?: number
): CatalogColor[] {
  const room = canCapacityUnits(config) - mixTotal(mix)
  const amounts = amount === undefined ? orderAmounts(config) : [amount]
  const reachable = (color: Readonly<CatalogColor>, at: number) => {
    const { sale } = tolerancesAt(at, config)
    const target = sharedTarget(color, at, config)
    let missing = 0
    const pairs: [number, number][] = [
      [mix.water, target.water],
      [mix.resin, target.resin],
      ...INGREDIENT_IDS.map((id): [number, number] => [mix.ounces[id], target.ounces[id]]),
    ]
    for (const [have, want] of pairs) {
      if (have > want + sale) return false
      missing += Math.max(0, want - sale - have)
    }
    return missing <= room
  }
  return config.colors.filter((color) => amounts.some((at) => reachable(color, at)))
}

/** The catalog color a mix sells as, or `undefined` (custom, partial, empty, invalid). */
export function matchColor(mix: Readonly<Mix>, config: Config = CONFIG): CatalogColor | undefined {
  const match = matchMix(mix, config)
  return match.kind === 'color' ? match.color : undefined
}

function sheenDefinition(sheen: SheenId, config: Config) {
  const found = config.sheens.find((s) => s.id === sheen)
  if (!found) throw new Error(`Unknown sheen ${sheen}`)
  return found
}

/** An ingredient's display name (its id if it isn't in the config). */
export function ingredientName(id: IngredientId, config: Config): string {
  return config.ingredients.find((i) => i.id === id)?.name ?? id
}

function ingredientDefinition(id: IngredientId, config: Config) {
  const found = config.ingredients.find((i) => i.id === id)
  if (!found) throw new Error(`Unknown ingredient ${id}`)
  return found
}

/**
 * Selling price of a catalog color, in whole dollars (the Pricing spec): base price + sheen
 * premium + the ingredients' per-ounce prices (non-White) + complexity premium, all from the
 * full can's recipe (a hand-poured can sells at its color's price, however close). 7.3: a can of
 * `amount` hundredths of an ounce (default a full can) sells for a fixed part,
 * `pricing.canBasePrice` (the can, its sheen and the work), plus the rest of the full can's
 * price scaled by `amount` ÷ full can, rounded once to the nearest dollar (half up). A full can
 * is the full price; 2 oz of a $26 color is $8 + $18 × ½ = $17, 1 oz $12.50, so $13. (A full
 * price under the fixed part isn't scaled at all.)
 */
export function colorPrice(
  color: Readonly<CatalogColor>,
  sheen: SheenId,
  config: Config = CONFIG,
  amount: number = recipeUnits(config)
): number {
  const { pricing } = config
  const recipe = recipeOunces(color, config)
  const premiums = pricing.complexityPremiums
  const premium = premiums[Math.min(complexity(recipe), premiums.length) - 1] ?? 0
  const perOunce = INGREDIENT_IDS.reduce(
    (sum, id) => sum + recipe[id] * ingredientDefinition(id, config).pricePerOunce,
    0
  )
  const full = recipeUnits(config)
  const share = full > 0 && Number.isFinite(amount) ? Math.max(0, amount) / full : 1
  const fullPrice =
    pricing.basePrice +
    sheenDefinition(sheen, config).pricePremium +
    perOunce / OUNCE_UNITS +
    premium
  const fixed = Math.min(Math.max(0, pricing.canBasePrice), fullPrice)
  return roundDollars(fixed + (fullPrice - fixed) * share)
}

/**
 * Selling price of a can, in whole dollars: its color's price (`colorPrice`) if the mix sells as
 * a catalog color (`matchColor`), else `null`: custom mixes can't be sold.
 */
export function sellingPrice(
  mix: Readonly<Mix>,
  sheen: SheenId,
  config: Config = CONFIG
): number | null {
  const color = matchColor(mix, config)
  return color ? colorPrice(color, sheen, config) : null
}

/**
 * Material cost of a can's contents, in whole dollars (the Pricing spec): the empty can (lid
 * included), the base's resin by the ounce and matting powder by the scoop (8.1; water is free),
 * and the pigments by the ounce (fractions of an ounce at the same rate), rounded once. Defined
 * for any contents, finished or not, catalog or custom.
 */
export function materialCost(
  contents: Readonly<{ ounces: Ounces; resin: number; scoops: number }>,
  config: Config = CONFIG
): number {
  const { pricing } = config
  const ingredients = INGREDIENT_IDS.reduce(
    (sum, id) => sum + contents.ounces[id] * ingredientDefinition(id, config).costPerOunce,
    0
  )
  const resin = contents.resin * pricing.resinCostPerOunce
  const powder = contents.scoops * pricing.powderCostPerScoop
  return roundDollars(pricing.canCost + powder + (ingredients + resin) / OUNCE_UNITS)
}

/** A sheen's price premium, in whole dollars (the Pricing spec). */
export function sheenPremium(sheen: SheenId, config: Config = CONFIG): number {
  return sheenDefinition(sheen, config).pricePremium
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
 * poured, so paint that isn't a color yet is a custom mix. 7.2: while it's still open (being
 * mixed) it's only called a color as a full can: on the way to 4 oz of Butter Up, 1 oz of White
 * is 1 oz of White, but saying so would only mislead; a smaller amount shows as what's been
 * poured until the lid goes on.
 */
export function matchCan(
  can: Readonly<Mix & { state: string }>,
  config: Config = CONFIG
): MixMatch {
  const open = OPEN_STATES.has(can.state)
  const match = matchMix(can, config, open ? [recipeUnits(config)] : undefined)
  return match.kind === 'partial' && !open ? { kind: 'custom' } : match
}

/** Can states with no lid on (8.1: the base's states too). */
const OPEN_STATES: ReadonlySet<string> = new Set([
  'empty',
  'base',
  'baseShaking',
  'baseMixed',
  'mixing',
])

/**
 * A mix for people to read (8.1): the base's water and resin, then the pigments by short id:
 * "Water 1 · Resin 1 · W1.5 Y0.5" (parts with none left out; empty for nothing).
 */
export function mixText(mix: Readonly<Mix>, config: Config = CONFIG): string {
  const base = [
    mix.water > 0 ? `Water ${formatOunces(mix.water)}` : '',
    mix.resin > 0 ? `Resin ${formatOunces(mix.resin)}` : '',
  ]
  return [...base, ouncesText(mix.ounces, config)].filter((part) => part !== '').join(' · ')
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
