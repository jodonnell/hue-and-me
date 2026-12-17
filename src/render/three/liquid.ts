import { mixTotal, OUNCE_UNITS, type Config, type Mix } from '@/src/sim'
import { ART_HEIGHTS } from '../artHeights'

/*
 * How the paint moves in 3D: how high it stands in a can, how a pour starts, runs and stops, how a
 * new pigment swirls in, and how paint sloshes when a can moves. Pure, so it can be tested;
 * `paint.ts` draws it.
 */

/**
 * Where the paint stands in a can, in world pixels from its bottom: the first drop and a full can.
 * The camera can't see past the rim to the can's real bottom, so the lowest paint stands just where
 * it comes into view. (The mixer's panel shows the exact amount.)
 */
const LEVEL = { low: ART_HEIGHTS.can - 12, full: ART_HEIGHTS.can - 2.5 } as const

/** The height of what's been poured into a can, in world pixels from the can's bottom. */
export function paintLevel(can: Readonly<Mix>, config: Config): number {
  const share = mixTotal(can) / (config.mixing.canCapacityOunces * OUNCE_UNITS)
  return LEVEL.low + (LEVEL.full - LEVEL.low) * Math.min(1, Math.max(0, share))
}

/** The paint's surface in one can. */
export interface Surface {
  /** How strong the rings from a landing stream are (0..1). */
  ripple: number
  /** How much of the newest pigment's own colour still shows in ribbons (0..1). */
  swirl: number
  /** How far the ribbons have wound, in radians. */
  turn: number
}

export const STILL_SURFACE: Surface = { ripple: 0, swirl: 0, turn: 0 }

/** The most the new pigment's colour shows over the mix: the mix is always there between ribbons. */
const MOST_SWIRL = 0.85
/** How long swirls take to mix in once pouring stops, in ms: the true colour is then all there is. */
export const SWIRL_MS = 900
const RIPPLE_MS = 700
const TURN = { pouring: 0.0042, resting: 0.0016 } as const

/** The surface `deltaMs` later, with paint landing at `flow` (0 for none). At rest if `still`. */
export function stepSurface(
  surface: Surface,
  flow: number,
  deltaMs: number,
  still: boolean
): Surface {
  if (still) return STILL_SURFACE
  if (flow > 0) {
    const rise = deltaMs / 250
    return {
      ripple: Math.min(0.4 + 0.6 * flow, surface.ripple + rise),
      swirl: Math.min(MOST_SWIRL, surface.swirl + rise),
      turn: surface.turn + deltaMs * TURN.pouring,
    }
  }
  const ripple = Math.max(0, surface.ripple - deltaMs / RIPPLE_MS)
  const swirl = Math.max(0, surface.swirl - (deltaMs / SWIRL_MS) * MOST_SWIRL)
  if (ripple === 0 && swirl === 0) return STILL_SURFACE
  return {
    ripple,
    swirl,
    turn: surface.turn + deltaMs * TURN.resting,
  }
}

/** A pour between canister and can: the paint in the air is from `tail` to `head` of the way. */
export interface Stream {
  head: number
  tail: number
  flow: number
}

export const NEW_STREAM: Stream = { head: 0, tail: 0, flow: 0 }
/** How long paint takes to fall from the canister to the can, in ms. */
const FALL_MS = 190

/**
 * The stream `deltaMs` later: it reaches down to the can first, runs, and once pouring stops its end
 * falls in after it. `null` when the last of it has landed (or at once, if `still`).
 */
export function stepStream(
  stream: Stream,
  flow: number,
  deltaMs: number,
  still: boolean
): Stream | null {
  if (still) return flow > 0 ? { head: 1, tail: 0, flow } : null
  const fall = Math.min(1, deltaMs / FALL_MS)
  const head = Math.min(1, stream.head + fall)
  if (flow > 0) {
    // Poured again before the last of it landed: a new stream from the canister.
    return stream.tail > 0 ? { head: fall, tail: 0, flow } : { head, tail: 0, flow }
  }
  const tail = stream.tail + fall
  return tail < 1 ? { head, tail, flow: stream.flow } : null
}

/** How the paint's surface leans, in radians, and how fast that's changing (per second). */
export interface Slosh {
  x: number
  z: number
  vx: number
  vz: number
}

export const LEVEL_SLOSH: Slosh = { x: 0, z: 0, vx: 0, vz: 0 }
const SPRING = { stiffness: 190, damping: 5.5, push: 2.6, most: 0.2 } as const
/** A longer step than this (seconds) is split up, so the spring never blows up. */
const SLOSH_STEP = 1 / 120

/**
 * The lean `deltaMs` later, in a can whose speed changed by `(dvx, dvz)` (tiles a second): the paint
 * piles up behind a can that sets off, then swings back and settles.
 */
export function stepSlosh(
  slosh: Slosh,
  dvx: number,
  dvz: number,
  deltaMs: number,
  still: boolean
): Slosh {
  if (still) return LEVEL_SLOSH
  let { x, z } = slosh
  let vx = slosh.vx - dvx * SPRING.push
  let vz = slosh.vz - dvz * SPRING.push
  const seconds = Math.min(0.1, deltaMs / 1000)
  const steps = Math.ceil(seconds / SLOSH_STEP)
  const dt = steps > 0 ? seconds / steps : 0
  const clamp = (n: number) => Math.min(SPRING.most, Math.max(-SPRING.most, n))
  for (let i = 0; i < steps; i++) {
    vx += (-SPRING.stiffness * x - SPRING.damping * vx) * dt
    vz += (-SPRING.stiffness * z - SPRING.damping * vz) * dt
    x = clamp(x + vx * dt)
    z = clamp(z + vz * dt)
  }
  const settled = Math.abs(x) + Math.abs(z) + Math.abs(vx) + Math.abs(vz) < 0.002
  return settled ? LEVEL_SLOSH : { x, z, vx, vz }
}
