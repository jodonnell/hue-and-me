import type { RngState } from './types'

/*
 * Seeded random number generator (mulberry32). Pure: each call takes the current state and
 * returns the value with the next state, so the generator lives in `GameState` as one integer and
 * survives JSON round trips. Integer-only arithmetic, so every browser produces the same sequence.
 */

const UINT32_RANGE = 0x1_0000_0000

/** Creates RNG state from any number; non-finite seeds become 0. */
export function createRng(seed: number): RngState {
  return { seed: Number.isFinite(seed) ? seed >>> 0 : 0 }
}

/** Next unsigned 32-bit integer. */
export function nextUint32(rng: RngState): { value: number; rng: RngState } {
  const seed = (rng.seed + 0x6d2b79f5) >>> 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  const value = (t ^ (t >>> 14)) >>> 0
  return { value, rng: { seed } }
}

/** Next float in [0, 1). */
export function nextFloat(rng: RngState): { value: number; rng: RngState } {
  const next = nextUint32(rng)
  return { value: next.value / UINT32_RANGE, rng: next.rng }
}

/** Next integer in [min, maxExclusive). Requires integer bounds with min < maxExclusive. */
export function nextInt(
  rng: RngState,
  min: number,
  maxExclusive: number
): { value: number; rng: RngState } {
  if (!Number.isInteger(min) || !Number.isInteger(maxExclusive) || maxExclusive <= min) {
    throw new RangeError(
      `nextInt needs integer bounds with min < max (got ${min}, ${maxExclusive})`
    )
  }
  const next = nextFloat(rng)
  return { value: min + Math.floor(next.value * (maxExclusive - min)), rng: next.rng }
}
