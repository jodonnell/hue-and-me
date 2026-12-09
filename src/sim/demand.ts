import { CONFIG, secondsToTicks, type CatalogColor, type Config } from './config'
import { complexity, orderAmounts, ouncesOf, recipeParts, recipeUnits } from './paint'
import { createRng, nextInt, nextUint32 } from './rng'
import type { DayArrival, RngState, Unlocks } from './types'
import { orderSizes } from './unlocks'

/*
 * Each day's demand (the Days spec's table, counted in cans) and the arrival schedule drawn
 * from it. The schedule is drawn from the game's seed and the day number alone, so a day plays
 * out the same way whatever happened the day before.
 *
 * Spacing: the day's customers come during the first `arrivalShare` of the open period (from
 * `firstArrivalSeconds` in). The first customer comes exactly `firstArrivalSeconds` in, so the
 * store is never quiet at opening (4.4: a first customer 40 s in was boring). The span is cut
 * into one equal slot per customer and each of the others comes at a random tick in the middle
 * `arrivalJitter` share of their slot, so arrivals are spread over the day with some randomness,
 * but never all at once, never with long gaps, and never all at the end.
 */

/**
 * A day's demand: how many cans its customers order in all. (How many cans one order may hold
 * comes from the unlocks, see `orderSizes`.)
 */
export interface DayDemand {
  /** Whole cans, 1 <= min <= max. */
  cans: { min: number; max: number }
}

function whole(value: number, min: number): number {
  return Math.max(min, Math.round(Number.isFinite(value) ? value : min))
}

/** The demand table's row for `day` (the last row whose `fromDay` it has reached). */
export function dayDemand(day: number, config: Config = CONFIG): DayDemand {
  let row = config.days.demand[0]
  for (const entry of config.days.demand) if (day >= entry.fromDay) row = entry
  if (!row) return { cans: { min: 1, max: 1 } }
  const cap = whole(config.days.maxDayCans, 1)
  const min = Math.min(cap, whole(row.cans.min, 1))
  const max = Math.min(cap, Math.max(min, whole(row.cans.max, min)))
  return { cans: { min, max } }
}

/**
 * How often customers on day `day` pick `color` compared with the other unlocked colors: the
 * weight for its complexity in the last `customers.colorWeights` row the day has reached (5.6:
 * the late game's "advanced demand" favours harder colors), or 1 (even picks) before the first
 * row or for a complexity the row leaves out. A whole number, never below 0.
 */
export function colorWeight(
  color: Readonly<CatalogColor>,
  day: number,
  config: Config = CONFIG
): number {
  let row: (typeof config.customers.colorWeights)[number] | undefined
  for (const entry of config.customers.colorWeights) if (day >= entry.fromDay) row = entry
  const weight = row?.byComplexity[complexity(recipeParts(color)) - 1] ?? 1
  return Number.isFinite(weight) ? Math.max(0, Math.round(weight)) : 1
}

/**
 * How often a can in an order on day `day` asks for each amount (7.2): for each order amount
 * (`orderAmounts`, ascending), the whole, non-negative weight the last `customers.amountWeights`
 * row the day has reached gives its ounces (0 if the row leaves it out; a weight for ounces no
 * order may ask for is ignored). Before the first row, or if every weight is 0, only full cans.
 */
export function amountWeights(
  day: number,
  config: Config = CONFIG
): { amount: number; weight: number }[] {
  let row: (typeof config.customers.amountWeights)[number] | undefined
  for (const entry of config.customers.amountWeights) if (day >= entry.fromDay) row = entry
  const full = recipeUnits(config)
  const amounts = orderAmounts(config)
  const weights = amounts.map((amount) => {
    const raw = row?.byOunces[ouncesOf(amount)] ?? 0
    return { amount, weight: Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0 }
  })
  if (!row || weights.every((w) => w.weight === 0)) {
    return amounts.map((amount) => ({ amount, weight: amount === full ? 1 : 0 }))
  }
  return weights
}

/**
 * The average amount a can in an order on day `day` asks for, as a share of a full can (7.2: 1 if
 * every can is full; about 0.89 with the starting weights).
 */
export function averageAmountShare(day: number, config: Config = CONFIG): number {
  const weights = amountWeights(day, config)
  const total = weights.reduce((sum, w) => sum + w.weight, 0)
  const full = recipeUnits(config)
  if (total <= 0 || full <= 0) return 1
  return weights.reduce((sum, w) => sum + w.weight * w.amount, 0) / (total * full)
}

/**
 * The amount an order's item asks for (7.2), drawn by the day's weights (`amountWeights`) from
 * the game's seed, the order number and the item's index alone, so drawing it leaves the game's
 * own random sequence (colors, sheens, patience, looks) as it was.
 */
export function orderItemAmount(
  seed: number,
  day: number,
  orderNumber: number,
  item: number,
  config: Config = CONFIG
): number {
  const weights = amountWeights(day, config).filter((w) => w.weight > 0)
  const full = recipeUnits(config)
  if (weights.length === 0) return full
  if (weights.length === 1) return weights[0].amount
  const total = weights.reduce((sum, w) => sum + w.weight, 0)
  const mixed = (seed ^ Math.imul(orderNumber, 0x85ebca6b) ^ Math.imul(item + 1, 0xc2b2ae35)) >>> 0
  let roll = nextInt(nextUint32(createRng(mixed)).rng, 0, total).value
  for (const w of weights) {
    roll -= w.weight
    if (roll < 0) return w.amount
  }
  return weights[weights.length - 1].amount
}

/** A seed for one day's schedule, mixed from the game's seed and the day number. */
function daySeed(seed: number, day: number): RngState {
  const mixed = nextUint32(createRng((seed ^ Math.imul(day, 0x9e3779b1)) >>> 0))
  return createRng(mixed.value)
}

/** Ticks of the open period (at least 1). */
export function openTicks(config: Config = CONFIG): number {
  return secondsToTicks(config.days.openSeconds, config)
}

/**
 * The customers due on `day`, as ticks after the store opens and the cans each orders: the total
 * is picked from the day's demand range, split into orders of the sizes the unlocks allow
 * (`orderSizes`; the last one smaller if that's all that's left), and spread over the open period
 * (see the top of the file).
 */
export function daySchedule(
  seed: number,
  day: number,
  unlocks: Readonly<Pick<Unlocks, 'orderSize'>>,
  config: Config = CONFIG
): DayArrival[] {
  let rng = daySeed(seed, day)
  const draw = (min: number, maxInclusive: number) => {
    const next = nextInt(rng, min, maxInclusive + 1)
    rng = next.rng
    return next.value
  }
  const demand = dayDemand(day, config)
  const sizes = orderSizes(unlocks, config)
  let left = draw(demand.cans.min, demand.cans.max)
  const orders: number[] = []
  while (left > 0) {
    const size = left < sizes.min ? left : draw(sizes.min, Math.min(sizes.max, left))
    orders.push(size)
    left -= size
  }
  const open = openTicks(config)
  const share = Math.min(
    1,
    Math.max(0, Number.isFinite(config.days.arrivalShare) ? config.days.arrivalShare : 1)
  )
  const end = Math.max(1, Math.floor(open * share))
  const first = Math.min(
    secondsToTicks(Math.max(0, config.days.firstArrivalSeconds), config),
    Math.floor(end / 4)
  )
  const span = Math.max(1, end - first)
  const jitter = Math.min(
    1,
    Math.max(0, Number.isFinite(config.days.arrivalJitter) ? config.days.arrivalJitter : 1)
  )
  return orders.map((cans, index) => {
    if (index === 0) return { tick: first, cans }
    const start = first + Math.floor((span * index) / orders.length)
    const stop = first + Math.floor((span * (index + 1)) / orders.length)
    const margin = Math.floor(((stop - start) * (1 - jitter)) / 2)
    const from = start + margin
    const to = stop - margin
    return { tick: to > from ? draw(from, to - 1) : from, cans }
  })
}
