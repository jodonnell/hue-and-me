import { tileAt, type DayPhase, type StoreLayout } from '@/src/sim'
import type { DecorFace } from './artKeys'
import { worldToScreen, type ScreenPoint } from './iso'
import { DOOR_LEAF, planLamps, type Doorway } from './storeDecor'

/*
 * Faked lighting (Pixi has no lights): planned from the layout alone, in world pixels, so it can be
 * tested without WebGL. `lightViews.ts` draws it: warm glows added over the store under each wall
 * lamp, sunlight through the glass front doors laid on the floor, and a soft shadow where the floor
 * meets the tall back walls.
 */

/** Light timings and strengths (rendering only). */
export const LIGHT_CONFIG = {
  /** Height on the wall of the middle of a lamp's glow, in world pixels. */
  wallGlowZ: 116,
  /** Tiles out from the wall of the middle of a lamp's pool of light on the floor. */
  floorPoolOut: 0.9,
  /**
   * Sunlight comes in through the front doors from high in the south-east: each unit of height
   * up the glass lands this far across the floor (tiles, x then y).
   */
  sunSlope: { x: -0.35, y: -1.1 },
  /** How far (in units of `sunSlope`) the top of the door throws its light across the floor. */
  sunThrow: 1.6,
  /** Depth of the shadow along the foot of the tall walls, in tiles, and its layers. */
  wallShadeDepth: 0.45,
  wallShadeSteps: 5,
} as const

export interface LampLight {
  face: DecorFace
  /** Middle of the glow on the wall face. */
  wall: ScreenPoint
  /** Middle of the pool of light on the floor in front. */
  floor: ScreenPoint
}

/** Where each wall lamp's light falls: on its wall, and on the floor in front of it. */
export function planLampLights(layout: StoreLayout): LampLight[] {
  return planLamps(layout).map(({ face, along }) => {
    const [wx, wy] = face === 'south' ? [along + 0.5, 1] : [1, along + 0.5]
    const out = LIGHT_CONFIG.floorPoolOut
    const [fx, fy] = face === 'south' ? [wx, wy + out] : [wx + out, wy]
    return {
      face,
      wall: worldToScreen(wx, wy, LIGHT_CONFIG.wallGlowZ),
      floor: worldToScreen(fx, fy),
    }
  })
}

/** A window of light in a doorway's wall line: `u` along the wall (tiles), `z` up (pixels). */
interface Opening {
  u0: number
  u1: number
  z0: number
  z1: number
}

/**
 * Where light gets through a doorway whose leaves are `openness` open (0 shut .. 1 open, as the
 * game view slides them): the gap between the leaves, full height, and each leaf's glass inside
 * its frame, less the plaque on the west leaf. Clipped to the doorway.
 */
export function doorOpenings(door: Doorway, openness: number): Opening[] {
  const { height, glassInset, glassBottom, glassTop, plaque } = DOOR_LEAF
  const middle = door.x + door.width / 2
  const lo = door.x
  const hi = door.x + door.width
  const result: Opening[] = []
  const add = (u0: number, u1: number, z0: number, z1: number) => {
    const a = Math.max(lo, u0)
    const b = Math.min(hi, u1)
    if (b - a > 1e-6 && z1 > z0) result.push({ u0: a, u1: b, z0, z1 })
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

/**
 * Patches of sunlight on the floor inside a front doorway: each opening (`doorOpenings`) thrown
 * in across the floor by the low sun. Each patch is a flat [x0, y0, x1, y1, ...] polygon in world
 * pixels.
 */
export function sunPatches(door: Doorway, openness: number): number[][] {
  const slope = LIGHT_CONFIG.sunSlope
  // The wall line the leaves stand in, and how far one pixel of height throws across the floor.
  const y = door.y + DOOR_LEAF.line
  const throwPerPixel = LIGHT_CONFIG.sunThrow / DOOR_LEAF.height
  const land = (u: number, z: number) => {
    const h = z * throwPerPixel
    const p = worldToScreen(u + slope.x * h, y + slope.y * h)
    return [p.x, p.y]
  }
  return doorOpenings(door, openness).map(({ u0, u1, z0, z1 }) => [
    ...land(u0, z0),
    ...land(u1, z0),
    ...land(u1, z1),
    ...land(u0, z1),
  ])
}

/**
 * The floor's edge along the foot of the tall back walls, where it gets a soft shadow: one strip
 * per floor tile against the north wall (row 1) or the west wall (column 1), as the wall-side edge
 * of the tile. `along` runs east (north wall) or south (west wall).
 */
export function planWallShade(layout: StoreLayout): { face: DecorFace; x: number; y: number }[] {
  const strips: { face: DecorFace; x: number; y: number }[] = []
  const floorAt = (x: number, y: number) => {
    const kind = tileAt(layout, x, y)?.kind
    return kind !== undefined && kind !== 'wall'
  }
  for (let x = 1; x < layout.width; x++) {
    if (tileAt(layout, x, 0)?.kind === 'wall' && floorAt(x, 1))
      strips.push({ face: 'south', x, y: 1 })
  }
  for (let y = 1; y < layout.height; y++) {
    if (tileAt(layout, 0, y)?.kind === 'wall' && floorAt(1, y))
      strips.push({ face: 'east', x: 1, y })
  }
  return strips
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

/** The colour matrix (Pixi's 4×5, row by row) that grades the store for `ambience`. */
export function gradeMatrix(ambience: Ambience): number[] {
  const { brightness: b, red, green, blue } = ambience
  return [b * red, 0, 0, 0, 0, 0, b * green, 0, 0, 0, 0, 0, b * blue, 0, 0, 0, 0, 0, 1, 0]
}
