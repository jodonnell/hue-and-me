import { CONFIG, secondsToTicks, type Config } from './config'
import { createRng, nextInt, nextUint32 } from './rng'
import type { DayArrival, RngState } from './types'

/*
 * Each day's demand (the Days spec's table, counted in cans) and the arrival schedule drawn
 * from it. The schedule is drawn from the game's seed and the day number alone, so a day plays
 * out the same way whatever happened the day before.
 *
 * Spacing: the day's customers come during the first `arrivalShare` of the open period (from
 * `firstArrivalSeconds` in). That span is cut into one equal slot per customer and each comes
 * at a random tick within their slot, so arrivals are spread over the day with some
 * randomness, but never all at once or all at the end.
 */

/** A day's demand: how many cans its customers order in all, and the largest order. */
export interface DayDemand {
  /** Whole cans, 1 <= min <= max. */
  cans: { min: number; max: number }
  /** Largest order, in cans (at least 1). */
  maxOrderSize: number
}

function whole(value: number, min: number): number {
  return Math.max(min, Math.round(Number.isFinite(value) ? value : min))
}

/** The demand table's row for `day` (the last row whose `fromDay` it has reached). */
export function dayDemand(day: number, config: Config = CONFIG): DayDemand {
  let row = config.days.demand[0]
  for (const entry of config.days.demand) if (day >= entry.fromDay) row = entry
  if (!row) return { cans: { min: 1, max: 1 }, maxOrderSize: 1 }
  const cap = whole(config.days.maxDayCans, 1)
  const min = Math.min(cap, whole(row.cans.min, 1))
  const max = Math.min(cap, Math.max(min, whole(row.cans.max, min)))
  return { cans: { min, max }, maxOrderSize: whole(row.maxOrderSize, 1) }
}

/**
 * The order sizes customers pick from on `day`: `customers.orderSize`, with its largest size
 * raised to what the day's demand allows (multi-can orders unlock with days).
 */
export function dayOrderSize(day: number, config: Config = CONFIG): { min: number; max: number } {
  const base = config.customers.orderSize
  const min = whole(base.min, 1)
  const max = Math.max(min, whole(base.max, min), dayDemand(day, config).maxOrderSize)
  return { min, max }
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
 * is picked from the day's demand range, split into orders of the day's sizes (the last one
 * smaller if that's all that's left), and spread over the open period (see the top of the file).
 */
export function daySchedule(seed: number, day: number, config: Config = CONFIG): DayArrival[] {
  let rng = daySeed(seed, day)
  const draw = (min: number, maxInclusive: number) => {
    const next = nextInt(rng, min, maxInclusive + 1)
    rng = next.rng
    return next.value
  }
  const demand = dayDemand(day, config)
  const sizes = dayOrderSize(day, config)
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
  return orders.map((cans, index) => {
    const from = first + Math.floor((span * index) / orders.length)
    const to = first + Math.floor((span * (index + 1)) / orders.length)
    return { tick: to > from ? draw(from, to - 1) : from, cans }
  })
}
