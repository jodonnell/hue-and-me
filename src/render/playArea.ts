import type { StoreLayout } from '@/src/sim'
import { ART_HEIGHTS } from './artHeights'
import type { Insets, Rect } from './camera'
import { worldToScreen, type ScreenPoint } from './iso'

/*
 * The play area: the part of the store the HUD must never cover (UI spec: "keep play area
 * unobstructed"). It's every tile people can use, the floor and the stations on it, with room
 * above each for what's drawn there: characters with their name labels, customers' mood badges,
 * cans with their tags, the focus arrow and the machines' gauges. Walls and the void around the
 * building aren't part of it, so the top of the back wall may go under the HUD's top band. Pure
 * math, so it can be tested without PixiJS.
 */

/**
 * How far above a tile's middle the things drawn on it reach, in world pixels: a character's
 * name label (`ART_HEIGHTS.nameLabel`) or a customer's badge, with a little to spare.
 */
export const PLAY_HEADROOM = ART_HEIGHTS.nameLabel + 18

/** How far either side of a tile's middle those labels reach, in world pixels. */
export const PLAY_HALF_WIDTH = 48

/** Room kept below the front wall, in world pixels (its shadow). */
const FRONT_ROOM = ART_HEIGHTS.frontWall + 16

/** Whether people can use a tile (anything but walls, a locked door and the void outside). */
function inPlay(layout: StoreLayout, x: number, y: number): boolean {
  const kind = layout.tiles[y * layout.width + x]?.kind
  return kind !== undefined && kind !== 'wall' && kind !== 'void' && kind !== 'warehouseDoor'
}

/** The convex hull of `points` (monotone chain), counter-clockwise on screen, no repeats. */
export function convexHull(points: readonly ScreenPoint[]): ScreenPoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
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

export interface PlayArea {
  /** The play area's outline in world pixels (a convex polygon). */
  polygon: ScreenPoint[]
  /** Its bounding box. */
  bounds: Rect
}

/**
 * The play area of `layout` (see the top of the file): the convex hull of every usable tile's
 * floor corners and of the room above its middle.
 */
export function playArea(layout: StoreLayout): PlayArea {
  const points: ScreenPoint[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (!inPlay(layout, x, y)) continue
      points.push(worldToScreen(x, y), worldToScreen(x + 1, y + 1))
      points.push(worldToScreen(x + 1, y), worldToScreen(x, y + 1))
      const top = worldToScreen(x + 0.5, y + 0.5, PLAY_HEADROOM)
      points.push(
        { x: top.x - PLAY_HALF_WIDTH, y: top.y },
        { x: top.x + PLAY_HALF_WIDTH, y: top.y }
      )
    }
  }
  const polygon = convexHull(points)
  return { polygon, bounds: boundsOf(polygon) }
}

function boundsOf(points: readonly ScreenPoint[]): Rect {
  if (points.length === 0) return { x: 0, y: 0, width: 1, height: 1 }
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/**
 * What the camera fits for `layout`: the whole building (`bounds`: walls, with room for the back
 * wall's height and the front wall's shadow) and the play area within it (`play`), which must
 * stay clear of the HUD.
 */
export function cameraTargets(layout: StoreLayout): { bounds: Rect; play: Rect } {
  const area = playArea(layout)
  const left = worldToScreen(0, layout.height).x
  const right = worldToScreen(layout.width, 0).x
  const top = Math.min(worldToScreen(0, 0).y - ART_HEIGHTS.backWall - 16, area.bounds.y)
  const bottom = Math.max(
    worldToScreen(layout.width, layout.height).y + FRONT_ROOM,
    area.bounds.y + area.bounds.height
  )
  return {
    bounds: { x: left, y: top, width: right - left, height: bottom - top },
    play: area.bounds,
  }
}

/** A rectangle on screen (canvas pixels), e.g. a piece of the HUD. */
export type ScreenRect = Rect

/** Whether a convex polygon and a rectangle overlap (touching edges don't count). */
export function polygonHitsRect(polygon: readonly ScreenPoint[], rect: ScreenRect): boolean {
  if (polygon.length === 0 || rect.width <= 0 || rect.height <= 0) return false
  const corners: ScreenPoint[] = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ]
  // Separating axis test: the rectangle's two axes and each polygon edge's normal.
  const axes: ScreenPoint[] = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ]
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    axes.push({ x: b.y - a.y, y: a.x - b.x })
  }
  const project = (points: readonly ScreenPoint[], axis: ScreenPoint) => {
    let min = Infinity
    let max = -Infinity
    for (const p of points) {
      const d = p.x * axis.x + p.y * axis.y
      min = Math.min(min, d)
      max = Math.max(max, d)
    }
    return { min, max }
  }
  for (const axis of axes) {
    if (axis.x === 0 && axis.y === 0) continue
    const a = project(polygon, axis)
    const b = project(corners, axis)
    if (a.max <= b.min || b.max <= a.min) return false
  }
  return true
}

/** The view a set of HUD insets leaves: everything not in a band. */
export function insetRect(view: { width: number; height: number }, insets: Insets): ScreenRect {
  return {
    x: insets.left,
    y: insets.top,
    width: Math.max(0, view.width - insets.left - insets.right),
    height: Math.max(0, view.height - insets.top - insets.bottom),
  }
}
