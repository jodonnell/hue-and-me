import type { DayPhase, StoreLayout } from '@/src/sim'
import type { DecorFace } from './looks'
import { DOOR_LEAF, WINDOW, planWindows, type Doorway } from './storeDecor'

/*
 * The light in the store, planned without WebGL so it can be tested: where the sun gets in (the glass
 * front doors and the windows), and how bright and warm it is through the day.
 */

/**
 * A rectangle of a wall that light gets through: on a south face (the wall line at y = `at`, `a`
 * along x) or an east face (x = `at`, `a` along y), from height `z0` to `z1` (pixels).
 */
export interface LightOpening {
  face: DecorFace
  at: number
  a0: number
  a1: number
  z0: number
  z1: number
}

/**
 * Where light gets through a doorway whose leaves are `openness` open (0 shut .. 1 open, as the
 * game view slides them): the gap between the leaves, full height, and each leaf's glass inside
 * its frame, less the plaque on the west leaf. Clipped to the doorway.
 */
export function doorOpenings(door: Doorway, openness: number): LightOpening[] {
  const { height, glassInset, glassBottom, glassTop, plaque, line } = DOOR_LEAF
  const middle = door.x + door.width / 2
  const lo = door.x
  const hi = door.x + door.width
  const result: LightOpening[] = []
  const add = (u0: number, u1: number, z0: number, z1: number) => {
    const a0 = Math.max(lo, u0)
    const a1 = Math.min(hi, u1)
    if (a1 - a0 > 1e-6 && z1 > z0) result.push({ face: 'south', at: door.y + line, a0, a1, z0, z1 })
  }
  const open = Math.min(1, Math.max(0, openness))
  // The gap between the leaves.
  add(middle - open, middle + open, 0, height)
  // Each leaf's glass; the west leaf's is split round its plaque.
  const westU = middle - 1 - open
  const eastU = middle + open
  const glass = (leaf: number) => [leaf + glassInset, leaf + 1 - glassInset] as const
  const [e0, e1] = glass(eastU)
  add(e0, e1, glassBottom, glassTop)
  const [w0, w1] = glass(westU)
  add(w0, w1, glassBottom, plaque.z0)
  add(w0, w1, plaque.z1, glassTop)
  add(w0, westU + plaque.u0, plaque.z0, plaque.z1)
  add(westU + plaque.u1, w1, plaque.z0, plaque.z1)
  return result
}

/** The panes of every window (`planWindows`) in `layout`, four to a window round its cross bars. */
export function windowOpenings(layout: StoreLayout): LightOpening[] {
  const { a0, a1, z0, z1, bar } = WINDOW
  const am = (a0 + a1) / 2
  const zm = (z0 + z1) / 2
  const result: LightOpening[] = []
  for (const { face, along } of planWindows(layout)) {
    const at = 1
    for (const [p0, p1] of [
      [a0, am - bar.a],
      [am + bar.a, a1],
    ]) {
      for (const [q0, q1] of [
        [z0, zm - bar.z],
        [zm + bar.z, z1],
      ]) {
        result.push({ face, at, a0: along + p0, a1: along + p1, z0: q0, z1: q1 })
      }
    }
  }
  return result
}

/**
 * The light in the store at a moment of the day: an overall grade (brightness, and how much of
 * each colour channel comes through: the warmth), how bright the lamps' glows are and how much
 * sun comes in. Each day phase has its own (`AMBIENCE`); the view eases between them.
 */
export interface Ambience {
  brightness: number
  red: number
  green: number
  blue: number
  lamps: number
  sun: number
}

/** The light of each part of the day: morning, open, dusk after hours, the lights out, results. */
export const AMBIENCE: Readonly<Record<DayPhase, Ambience>> = {
  beforeOpening: { brightness: 0.95, red: 1.0, green: 0.96, blue: 0.9, lamps: 0.75, sun: 0.75 },
  open: { brightness: 1, red: 1.03, green: 0.95, blue: 0.83, lamps: 1, sun: 1 },
  afterHours: { brightness: 0.88, red: 1.07, green: 0.89, blue: 0.72, lamps: 1, sun: 0.3 },
  lightsOut: { brightness: 0.5, red: 0.8, green: 0.86, blue: 1.08, lamps: 0, sun: 0 },
  results: { brightness: 0.92, red: 1.02, green: 0.95, blue: 0.86, lamps: 0.85, sun: 0.5 },
}

/** How quickly the light follows the day, in ms (about two thirds of the way). */
export const AMBIENCE_EASE_MS = 900

/**
 * The light `deltaMs` later, easing from `current` towards `target` (at once with `still`, for
 * reduced motion).
 */
export function easeAmbience(
  current: Ambience,
  target: Ambience,
  deltaMs: number,
  still: boolean
): Ambience {
  if (still) return { ...target }
  const k = 1 - Math.exp(-Math.max(0, deltaMs) / AMBIENCE_EASE_MS)
  const step = (key: keyof Ambience) => current[key] + (target[key] - current[key]) * k
  return {
    brightness: step('brightness'),
    red: step('red'),
    green: step('green'),
    blue: step('blue'),
    lamps: step('lamps'),
    sun: step('sun'),
  }
}
