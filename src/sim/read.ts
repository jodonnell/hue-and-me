/**
 * Readers for untrusted data (player input, snapshots and saves): they check shapes without
 * trusting prototypes or throwing on hostile values.
 */

/** A plain object's fields, as read from untrusted data. */
export type Fields = Record<string, unknown>

/** True if `value` is a non-null object that isn't an array. */
export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** An own field (never one inherited through the prototype). */
export function ownField(fields: Fields, key: string): unknown {
  return Object.hasOwn(fields, key) ? fields[key] : undefined
}

/** `value` if it is a whole number from 0 to `max`, else `null`. */
export function wholeNumber(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
    ? value
    : null
}

/**
 * `value` rounded to a whole number, at least `min` (a non-finite value becomes `min`): for
 * config numbers that must be whole.
 */
export function wholeAtLeast(value: number, min: number): number {
  return Math.max(min, Math.round(Number.isFinite(value) ? value : min))
}

/** True if `value` is a safe whole number of at least `min`. */
export function isIntAtLeast(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}
