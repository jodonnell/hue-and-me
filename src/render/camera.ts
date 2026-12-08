import { worldToScreen, type ScreenPoint } from './iso'
import { polygonHitsRect } from './playArea'

/** An axis-aligned rectangle in world pixels. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Uniform scale plus translation: canvas point = world pixel * scale + offset. */
export interface Camera {
  scale: number
  offsetX: number
  offsetY: number
}

export interface ViewSize {
  width: number
  height: number
}

/**
 * The world-pixel rectangle a `width` × `height` tile store covers on screen, with extra room
 * above (for tall back walls and labels) and below (for front walls and shadows).
 */
export function storeBounds(
  width: number,
  height: number,
  { above = 0, below = 0 }: { above?: number; below?: number } = {}
): Rect {
  const left = worldToScreen(0, height).x
  const right = worldToScreen(width, 0).x
  const top = worldToScreen(0, 0).y - above
  const bottom = worldToScreen(width, height).y + below
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * Canvas pixels the HTML HUD keeps for itself along each edge of the view (the UI's top band of
 * clock and tickets, say). The camera keeps the play area out of them; walls may go under them.
 */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

/** How the camera fits a store: the part that must stay clear of the HUD, and the HUD's bands. */
export interface FitOptions {
  /**
   * The play area (see `playArea.ts`): what must stay out of `insets`. Default: `bounds` itself.
   * Should lie within `bounds`.
   */
  play?: Rect
  insets?: Insets
  /**
   * The play area's outline (world pixels, convex; see `playArea.ts`) and HUD boxes it must not
   * touch (canvas pixels, e.g. the corner panels): the store is shrunk, down to `minShrink` of
   * its size, until the outline clears every box. If even that isn't enough it keeps its size.
   */
  area?: readonly ScreenPoint[]
  obstacles?: readonly Rect[]
  minShrink?: number
}

/** The margin actually kept along an axis of `size` pixels: `margin`, shrunk for small views. */
function axisMargin(margin: number, size: number): number {
  return Math.min(margin, size / 4)
}

/**
 * The largest scale, and the offset, that fit `[outerStart, outerEnd]` inside `[margin, size -
 * margin]` and `[playStart, playEnd]` inside `[before + margin, size - after - margin]` along one
 * axis, centring the play span in its room where the limits allow. `null` when no scale fits the
 * insets (they take the whole view).
 */
function fitAxis(
  outerStart: number,
  outerEnd: number,
  playStart: number,
  playEnd: number,
  size: number,
  margin: number,
  before: number,
  after: number
): { scale: number; centre: (scale: number) => number } | null {
  const m = axisMargin(margin, size)
  const lowOuter = m
  const highOuter = size - m
  const lowPlay = before + m
  const highPlay = size - after - m
  if (highPlay - lowPlay < 1) return null
  // Each lower limit against each upper one: s * (end - start) <= high - low.
  const limits = [
    [highOuter - lowOuter, outerEnd - outerStart],
    [highPlay - lowPlay, playEnd - playStart],
    [highOuter - lowPlay, outerEnd - playStart],
    [highPlay - lowOuter, playEnd - outerStart],
  ]
  let scale = Infinity
  for (const [room, span] of limits) if (span > 0) scale = Math.min(scale, room / span)
  if (!Number.isFinite(scale) || scale <= 0) return null
  return {
    scale,
    centre(s) {
      const wanted = (lowPlay + highPlay) / 2 - ((playStart + playEnd) / 2) * s
      const least = Math.max(lowOuter - outerStart * s, lowPlay - playStart * s)
      const most = Math.min(highOuter - outerEnd * s, highPlay - playEnd * s)
      return least > most ? (least + most) / 2 : Math.min(most, Math.max(least, wanted))
    },
  }
}

/** The smallest share of its size the store is shrunk to, to keep its play area off the HUD. */
export const DEFAULT_MIN_SHRINK = 0.7

/** Whether the play area's outline (world pixels), seen through `camera`, clears every box. */
export function clears(
  camera: Camera,
  area: readonly ScreenPoint[],
  obstacles: readonly Rect[]
): boolean {
  const outline = area.map((p) => applyCamera(camera, p))
  return obstacles.every((box) => !polygonHitsRect(outline, box))
}

/**
 * The camera that fits `bounds` inside the view, keeping `margin` canvas pixels free on every
 * side (shrunk if the view is too small for it), and the play area (`play`, default `bounds`) out
 * of the HUD's `insets` as well; it's centred in the room the insets leave. Scale is uniform, so
 * the store keeps its proportions and fills the limiting dimension. Insets too big for the view
 * are ignored rather than shrinking the store to nothing.
 */
export function fitCamera(
  bounds: Rect,
  view: ViewSize,
  margin = 0,
  {
    play = bounds,
    insets = NO_INSETS,
    area = [],
    obstacles = [],
    minShrink = DEFAULT_MIN_SHRINK,
  }: FitOptions = {}
): Camera {
  const fit = (withInsets: Insets) => {
    const x = fitAxis(
      bounds.x,
      bounds.x + bounds.width,
      play.x,
      play.x + play.width,
      view.width,
      margin,
      withInsets.left,
      withInsets.right
    )
    const y = fitAxis(
      bounds.y,
      bounds.y + bounds.height,
      play.y,
      play.y + play.height,
      view.height,
      margin,
      withInsets.top,
      withInsets.bottom
    )
    if (!x || !y) return null
    const at = (scale: number): Camera => ({
      scale,
      offsetX: x.centre(scale),
      offsetY: y.centre(scale),
    })
    const full = at(Math.min(x.scale, y.scale))
    if (area.length === 0 || obstacles.length === 0 || clears(full, area, obstacles)) return full
    // The largest scale (to a part in a thousand) at which the play area clears the boxes.
    let lo = full.scale * minShrink
    if (!clears(at(lo), area, obstacles)) return full
    let hi = full.scale
    while (hi - lo > full.scale / 1000) {
      const mid = (lo + hi) / 2
      if (clears(at(mid), area, obstacles)) lo = mid
      else hi = mid
    }
    return at(lo)
  }
  return (
    fit(insets) ??
    fit(NO_INSETS) ?? {
      scale: 1 / Math.max(1, bounds.width, bounds.height),
      offsetX: view.width / 2 - (bounds.x + bounds.width / 2) / Math.max(1, bounds.width),
      offsetY: view.height / 2 - (bounds.y + bounds.height / 2) / Math.max(1, bounds.height),
    }
  )
}

/** Canvas point for a world-pixel point. */
export function applyCamera(camera: Camera, point: ScreenPoint): ScreenPoint {
  return {
    x: point.x * camera.scale + camera.offsetX,
    y: point.y * camera.scale + camera.offsetY,
  }
}

/** World-pixel point for a canvas point (inverse of `applyCamera`). */
export function unapplyCamera(camera: Camera, point: ScreenPoint): ScreenPoint {
  return {
    x: (point.x - camera.offsetX) / camera.scale,
    y: (point.y - camera.offsetY) / camera.scale,
  }
}

/**
 * The camera that follows a point (`focus`, in world pixels) at `scale`: the point in the middle
 * of the room the HUD's `insets` leave (less `margin`), except that the map (`bounds`) is never
 * scrolled past its edges; on an axis where the whole map fits that room, it's centred instead.
 */
export function followCamera(
  bounds: Rect,
  view: ViewSize,
  scale: number,
  focus: ScreenPoint,
  margin = 0,
  insets: Insets = NO_INSETS
): Camera {
  const axis = (
    start: number,
    length: number,
    size: number,
    at: number,
    before: number,
    after: number
  ) => {
    // Room left by the insets (ignored if they'd leave next to none).
    const room = size - before - after > size / 4 ? { before, after } : { before: 0, after: 0 }
    const low = room.before + margin
    const high = size - room.after - margin
    const middle = (low + high) / 2
    if (length * scale <= high - low) return middle - (start + length / 2) * scale
    const wanted = middle - at * scale
    // The map's near edge no further in than the room's, its far edge no further out.
    const most = low - start * scale
    const least = high - (start + length) * scale
    return Math.min(most, Math.max(least, wanted))
  }
  return {
    scale,
    offsetX: axis(bounds.x, bounds.width, view.width, focus.x, insets.left, insets.right),
    offsetY: axis(bounds.y, bounds.height, view.height, focus.y, insets.top, insets.bottom),
  }
}

/** What the camera needs to know about the store and the view (see `planCamera`). */
export interface CameraTargets {
  /** The store as it is (`map`) and the starting store (`home`), each with its play area. */
  map: Rect
  home: Rect
  mapPlay?: Rect
  homePlay?: Rect
  /** Their play areas' outlines, kept off the HUD's `obstacles`. */
  mapArea?: readonly ScreenPoint[]
  homeArea?: readonly ScreenPoint[]
  view: ViewSize
  margin?: number
  insets?: Insets
  obstacles?: readonly Rect[]
}

/**
 * The camera's choices for a store in a view, worked out once per store, view and HUD (the
 * player's position only matters while following): `whole` fits the whole store, `fits` says
 * whether it does at the starting store's scale, and `followScale` is that scale, the HUD's
 * corners allowed for as when the starting store is shown, so buying the first expansion doesn't
 * zoom in.
 */
export interface CameraPlan {
  whole: Camera
  fits: boolean
  followScale: number
}

export function planCamera({
  map,
  home,
  mapPlay = map,
  homePlay = home,
  mapArea = [],
  homeArea = [],
  view,
  margin = 0,
  insets = NO_INSETS,
  obstacles = [],
}: CameraTargets): CameraPlan {
  const whole = fitCamera(map, view, margin, { play: mapPlay, insets, area: mapArea, obstacles })
  const followScale = fitCamera(home, view, margin, {
    play: homePlay,
    insets,
    area: homeArea,
    obstacles,
  }).scale
  return { whole, fits: whole.scale >= followScale * 0.999, followScale }
}

/**
 * Where the camera should be (the Store spec's camera): fitting the whole store while it fits at
 * the scale the starting store is shown at (so the store never shrinks as it grows), and once
 * the expansions make it bigger, following the local player (`focus`) at that scale, unless the
 * player zoomed out (`zoomedOut`), which fits the whole store again. `following` says which.
 */
export function cameraFromPlan(
  plan: CameraPlan,
  { map, view, margin = 0, insets = NO_INSETS }: CameraTargets,
  focus: ScreenPoint | null,
  zoomedOut: boolean
): { camera: Camera; following: boolean } {
  if (zoomedOut || !focus || plan.fits) return { camera: plan.whole, following: false }
  return {
    camera: followCamera(map, view, plan.followScale, focus, margin, insets),
    following: true,
  }
}

/** `planCamera` and `cameraFromPlan` in one. */
export function chooseCamera(
  targets: CameraTargets & { focus: ScreenPoint | null; zoomedOut: boolean }
): { camera: Camera; following: boolean } {
  return cameraFromPlan(planCamera(targets), targets, targets.focus, targets.zoomedOut)
}

/**
 * One step of the camera easing towards `target` over a frame of `deltaMs`: about two thirds of
 * the way in `smoothingMs`. Snaps when `snap` (reduced motion, a new layout or window size) or
 * when there's no camera yet.
 */
export function easeCamera(
  current: Camera | null,
  target: Camera,
  deltaMs: number,
  { snap = false, smoothingMs = 140 }: { snap?: boolean; smoothingMs?: number } = {}
): Camera {
  if (!current || snap || smoothingMs <= 0) return target
  const k = 1 - Math.exp(-Math.max(0, deltaMs) / smoothingMs)
  // Close enough is there (a thousandth of the scale, a quarter of a pixel), so it settles.
  const step = (from: number, to: number, close: number) => {
    const next = from + (to - from) * k
    return Math.abs(to - next) < close ? to : next
  }
  return {
    scale: step(current.scale, target.scale, target.scale / 1000),
    offsetX: step(current.offsetX, target.offsetX, 0.25),
    offsetY: step(current.offsetY, target.offsetY, 0.25),
  }
}
