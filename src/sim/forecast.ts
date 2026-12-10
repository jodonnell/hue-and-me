import { CONFIG, type Config } from './config'
import { averageAmountShare, colorWeight, dayDemand } from './demand'
import { amountParts, ouncesOf, paintTarget, recipeUnits, scoopsForSheen } from './paint'
import { PRODUCT_IDS, productUnlocked, stockAmount } from './products'
import type { DayState, GameState, IngredientId, ProductId, Unlocks } from './types'
import { earnUnlocks, orderSizes } from './unlocks'

/*
 * The demand forecast that helps decide what to buy (see `purchasing.ts`), what "Restock" aims
 * for, and the low-stock warnings.
 *
 * The forecast (`dayForecast`) gives the next day's demand as a range of cans (the Days spec's
 * table) and, from what's unlocked, roughly how much resin, matting powder (by the sheens'
 * scoops) and ounces of each ingredient it takes on average: customers pick unlocked sheens evenly
 * and colors by the day's weights (5.6, `colorWeight`). It's worked out from the day number and
 * the unlocks alone, never the day's seeded schedule, so it can't give away the actual orders.
 */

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
function forecastUnlocks(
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
