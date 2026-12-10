import { tileAt, type DayPhase, type StoreLayout } from '@/src/sim'
import type { DecorFace } from './artKeys'
import { screenToWorld, worldToScreen, type ScreenPoint } from './iso'
import { DOOR_LEAF, WINDOW, planLamps, planWindows, type Doorway } from './storeDecor'

/*
 * Faked lighting (Pixi has no lights): planned from the layout alone, in world pixels, so it can be
 * tested without WebGL. `lightViews.ts` draws it: warm glows added over the store under each wall
 * lamp, sunlight through the glass front doors laid on the floor, and a soft shadow where the floor
 * meets the tall back walls.
 */

/** Light timings and strengths (rendering only). */
export const LIGHT_CONFIG = {
  /** Height on the wall of the middle of a lamp's halo, in world pixels. */
  wallGlowZ: 128,
  /**
   * A lamp's bulb: how high (the rim of its shade, as `art/decor.ts` draws it) and how far out
   * from the wall, in tiles. Its cone of light washes down the wall from just under it.
   */
  bulbZ: 128,
  bulbOut: 0.26,
  /** Tiles out from the wall of the middle of a lamp's pool of light on the floor. */
  floorPoolOut: 0.9,
  /**
   * One sun, low in the south-west, for every opening: a point `z` pixels up a wall throws its
   * light this far across the floor per pixel of height (tiles, x then y), into the store through
   * the south doors (north) and the west windows (east) alike.
   */
  sun: { x: 1.3 / 64, y: -1.7 / 64 },
  /** Depth of the shadow along the foot of the tall walls, in tiles, and its layers. */
  wallShadeDepth: 0.6,
  wallShadeSteps: 5,
} as const

export interface LampLight {
  face: DecorFace
  /** Middle of the halo on the wall face. */
  wall: ScreenPoint
  /** The bulb under the shade, standing off the wall. */
  bulb: ScreenPoint
  /** Top of the cone of light washing down the wall, on the wall face under the bulb. */
  cone: ScreenPoint
  /**
   * The bulb's reflection in the polished floor (as far below the floor as the bulb is above), or
   * `null` where that isn't over the store's floor.
   */
  reflection: ScreenPoint | null
  /** Middle of the pool of light on the floor in front. */
  floor: ScreenPoint
}

/** Where each wall lamp's light falls: on its wall, and on the floor in front of it. */
export function planLampLights(layout: StoreLayout): LampLight[] {
  return planLamps(layout).map(({ face, along }) => {
    const [wx, wy] = face === 'south' ? [along + 0.5, 1] : [1, along + 0.5]
    const out = LIGHT_CONFIG.floorPoolOut
    const [fx, fy] = face === 'south' ? [wx, wy + out] : [wx + out, wy]
    const { bulbZ, bulbOut } = LIGHT_CONFIG
    const [bx, by] = face === 'south' ? [wx, wy + bulbOut] : [wx + bulbOut, wy]
    return {
      face,
      wall: worldToScreen(wx, wy, LIGHT_CONFIG.wallGlowZ),
      bulb: worldToScreen(bx, by, bulbZ),
      cone: worldToScreen(wx, wy, bulbZ - 2),
      reflection: reflectionOn(layout, worldToScreen(bx, by, -bulbZ)),
      floor: worldToScreen(fx, fy),
    }
  })
}

/** `point` if it lies over a floor tile of `layout` (seen on the floor plane), else `null`. */
function reflectionOn(layout: StoreLayout, point: ScreenPoint): ScreenPoint | null {
  const { x, y } = screenToWorld(point.x, point.y)
  const kind = tileAt(layout, Math.floor(x), Math.floor(y))?.kind
  return kind === 'floor' ? point : null
}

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

/** Where sunlight through the point `a` along an opening's wall, `z` up, lands on the floor. */
function landing(opening: LightOpening, a: number, z: number): ScreenPoint {
  const { sun } = LIGHT_CONFIG
  const [x, y] = opening.face === 'south' ? [a, opening.at] : [opening.at, a]
  return worldToScreen(x + sun.x * z, y + sun.y * z)
}

/** The patch of sunlight an opening throws on the floor, as a flat polygon in world pixels. */
export function sunPatch(opening: LightOpening): number[] {
  const { a0, a1, z0, z1 } = opening
  return [
    landing(opening, a0, z0),
    landing(opening, a1, z0),
    landing(opening, a1, z1),
    landing(opening, a0, z1),
  ].flatMap((p) => [p.x, p.y])
}

/**
 * The shaft of light between an opening and its patch on the floor (what you'd see in dusty air):
 * the outline round both, as a flat polygon in world pixels.
 */
export function sunShaft(opening: LightOpening): number[] {
  const { face, at, a0, a1, z0, z1 } = opening
  const onWall = (a: number, z: number) =>
    face === 'south' ? worldToScreen(a, at, z) : worldToScreen(at, a, z)
  const points: ScreenPoint[] = [
    onWall(a0, z0),
    onWall(a1, z0),
    onWall(a1, z1),
    onWall(a0, z1),
    landing(opening, a0, z0),
    landing(opening, a1, z0),
    landing(opening, a1, z1),
    landing(opening, a0, z1),
  ]
  return convexHull(points).flatMap((p) => [p.x, p.y])
}

/** The convex hull of some points, in order round it (monotone chain). */
export function convexHull(points: readonly ScreenPoint[]): ScreenPoint[] {
  const sorted = [...points].sort((p, q) => p.x - q.x || p.y - q.y)
  if (sorted.length < 3) return sorted
  const cross = (o: ScreenPoint, a: ScreenPoint, b: ScreenPoint) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const half = (list: ScreenPoint[]) => {
    const out: ScreenPoint[] = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(sorted), ...half([...sorted].reverse())]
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
