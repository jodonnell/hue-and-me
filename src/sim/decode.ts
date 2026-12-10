/**
 * Decoders shared by the snapshot codec (`src/net`) and the save format (`src/save`): small
 * readers for untrusted values, and the parts of the game state both read. Each side passes its
 * own bounds, and how strict to be with lists (see `readUnlocks`). Like `read.ts`, they never
 * throw and never trust prototypes.
 */
import type { Config } from './config'
import { zeroStats } from './ledger'
import { MACHINE_KINDS } from './machineKinds'
import { INGREDIENT_IDS, SHEEN_IDS } from './paint'
import { isFields, ownField } from './read'
import type { ClosingValue, StoreStats, Unlocks } from './types'

/** `value` if it is a whole number from `min` to `max`, else `null`. */
export function wholeInRange(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : null
}

/** Picks a value out of a fixed set, or `undefined`. */
export function oneOf<T>(options: readonly T[], value: unknown): T | undefined {
  return options.find((option) => option === value)
}

/** Running totals: every total a whole number from 0 to `maxAmount`. */
export function readStats(value: unknown, maxAmount: number): StoreStats | null {
  if (!isFields(value)) return null
  const stats = zeroStats()
  for (const key of Object.keys(stats) as (keyof StoreStats)[]) {
    const amount = wholeInRange(ownField(value, key), 0, maxAmount)
    if (amount === null) return null
    stats[key] = amount
  }
  return stats
}

/**
 * What the last round-end review kept: a day from 0 to `maxDay` and two amounts from 0 to
 * `maxAmount`, all whole numbers.
 */
export function readClosing(
  value: unknown,
  maxDay: number,
  maxAmount: number
): ClosingValue | null {
  if (!isFields(value)) return null
  const day = wholeInRange(ownField(value, 'day'), 0, maxDay)
  const storedValue = wholeInRange(ownField(value, 'storedValue'), 0, maxAmount)
  const workInProgress = wholeInRange(ownField(value, 'workInProgress'), 0, maxAmount)
  if (day === null || storedValue === null || workInProgress === null) return null
  return { day, storedValue, workInProgress }
}

export interface UnlocksReading {
  /** The largest order size accepted (from 1). */
  maxOrderSize: number
  /**
   * Reads one unlock list against every known entry (in config order), or returns `null` to
   * refuse the whole value. This is where strictness differs: a snapshot refuses unknown entries,
   * a save leaves them out.
   */
  list: <T>(raw: unknown, options: readonly T[]) => T[] | null
}

/** Unlock lists, each read by `reading.list`, and the largest order (1 to `maxOrderSize` cans). */
export function readUnlocks(
  value: unknown,
  config: Config,
  reading: UnlocksReading
): Unlocks | null {
  if (!isFields(value)) return null
  const ingredients = reading.list(ownField(value, 'ingredients'), INGREDIENT_IDS)
  const sheens = reading.list(ownField(value, 'sheens'), SHEEN_IDS)
  const colors = reading.list(
    ownField(value, 'colors'),
    config.colors.map((c) => c.code)
  )
  const orderSize = wholeInRange(ownField(value, 'orderSize'), 1, reading.maxOrderSize)
  const machines = reading.list(ownField(value, 'machines'), MACHINE_KINDS)
  const expansions = reading.list(
    ownField(value, 'expansions'),
    config.expansions.map((e) => e.id)
  )
  return ingredients && sheens && colors && orderSize !== null && machines && expansions
    ? { ingredients, sheens, colors, orderSize, machines, expansions }
    : null
}
