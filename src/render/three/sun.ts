/*
 * Where the sun is over the day, for the 3D store: high and pale in the morning, sinking to a long
 * golden light by closing time, then a cool moon once the lights are out. Pure, no three.js.
 */

import type { Ambience } from '../lighting'

export interface Sun {
  /** How far light travels across the floor per tile it falls: east, and south (so north is -). */
  shift: { x: number; z: number }
  /** Linear-ish display colour, 0xRRGGBB. */
  color: number
  strength: number
}

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const MORNING = { x: 0.5, z: -0.8, rgb: [255, 240, 216], strength: 2.0 } as const
const EVENING = { x: 1.55, z: -1.2, rgb: [255, 148, 66], strength: 3.0 } as const

/** Steps the sun moves in, so shadows (and what's worked out from them) aren't always changing. */
const STEPS = 600

/** The sun `progress` (0..1) through the open day, always from the south-west. */
export function sunAt(progress: number): Sun {
  const t = Math.round(clamp(progress) * STEPS) / STEPS
  // Most of the colour comes in the last third.
  const gold = t ** 2.2
  const channel = (i: 0 | 1 | 2) => Math.round(lerp(MORNING.rgb[i], EVENING.rgb[i], gold))
  return {
    shift: { x: lerp(MORNING.x, EVENING.x, t), z: lerp(MORNING.z, EVENING.z, t) },
    color: (channel(0) << 16) | (channel(1) << 8) | channel(2),
    strength: lerp(MORNING.strength, EVENING.strength, gold),
  }
}

/** Moonlight once the lights are out. */
export const MOON: Sun = { shift: { x: 0.8, z: -1.1 }, color: 0x7fa2ff, strength: 1.1 }

/** How strongly the moon shines (0..1): it comes up as the last of the sun and the lamps go. */
export function moonlight({ sun, lamps }: Pick<Ambience, 'sun' | 'lamps'>): number {
  return Math.max(0, 1 - 4 * Math.max(sun, lamps))
}

/** What's shining in, easing after the day (`stepDaylight`). */
export interface Daylight {
  /** How far through the open day the sun stands. */
  progress: number
  /** The moon is up instead of the sun. */
  night: boolean
  /** How much of its light is let through: it dims to nothing before it changes places. */
  fade: number
  /** How late the rest of the store's light is (0..1): follows `progress`, never jumping. */
  evening: number
}

/** Where the light should be: how far through the open day it is, and whether it's night. */
export interface DaylightTarget {
  progress: number
  night: boolean
}

/** A step bigger than this (shares of a day) isn't the sun moving, but another time of day. */
const SAME_SKY = 0.02
/** How long the light takes to dim, and to come back somewhere else, in ms each. */
const FADE_MS = 450
/** How quickly the evening comes and goes when the time of day changes, in ms (two thirds). */
const EVENING_MS = 900
/** After a gap this long (a hidden tab) there's nothing on screen to ease from, in ms. */
const AWAY_MS = 1000

/** The light at once where it should be. */
export const daylightAt = ({ progress, night }: DaylightTarget): Daylight => ({
  progress,
  night,
  fade: 1,
  evening: progress,
})

/**
 * The daylight `deltaMs` later. Through the day the sun simply follows the clock. A new morning (or
 * the moon) is somewhere else in the sky, so the old light fades out, and the new one in from its
 * own place: shadows never jump or sweep across the store. At once if `still`, or after a long gap.
 */
export function stepDaylight(
  current: Daylight,
  target: DaylightTarget,
  deltaMs: number,
  still: boolean
): Daylight {
  if (still || deltaMs > AWAY_MS) return daylightAt(target)
  const gap = target.progress - current.evening
  const ease = 1 - Math.exp(-Math.max(0, deltaMs) / EVENING_MS)
  const evening = Math.abs(gap) < 0.002 ? target.progress : current.evening + gap * ease
  const step = Math.max(0, deltaMs) / FADE_MS
  const moved =
    target.night !== current.night ||
    // (The moon stands still, whatever the time.)
    (!target.night && Math.abs(target.progress - current.progress) > SAME_SKY)
  if (!moved) return { ...target, fade: Math.min(1, current.fade + step), evening }
  const fade = current.fade - step
  return fade > 0 ? { ...current, fade, evening } : { ...target, fade: 0, evening }
}
