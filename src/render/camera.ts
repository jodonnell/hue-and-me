import { worldToScreen, type ScreenPoint } from './iso'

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
 * The camera that fits `bounds` inside the view, centred, keeping `margin` canvas pixels free on
 * every side (shrunk if the view is too small for it). Scale is uniform, so the store keeps its
 * proportions and fills the limiting dimension.
 */
export function fitCamera(bounds: Rect, view: ViewSize, margin = 0): Camera {
  const usableW = Math.max(1, view.width - 2 * Math.min(margin, view.width / 4))
  const usableH = Math.max(1, view.height - 2 * Math.min(margin, view.height / 4))
  const scale = Math.min(usableW / bounds.width, usableH / bounds.height)
  return {
    scale,
    offsetX: view.width / 2 - (bounds.x + bounds.width / 2) * scale,
    offsetY: view.height / 2 - (bounds.y + bounds.height / 2) * scale,
  }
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
 * of the view, except that the map (`bounds`) is never scrolled further than its edges plus
 * `margin` canvas pixels; on an axis where the whole map fits, it's centred instead.
 */
export function followCamera(
  bounds: Rect,
  view: ViewSize,
  scale: number,
  focus: ScreenPoint,
  margin = 0
): Camera {
  const axis = (start: number, length: number, size: number, at: number) => {
    const span = length * scale
    if (span + 2 * margin <= size) return size / 2 - (start + length / 2) * scale
    const wanted = size / 2 - at * scale
    // The map's near edge no further in than `margin`, its far edge no further out.
    const most = margin - start * scale
    const least = size - margin - (start + length) * scale
    return Math.min(most, Math.max(least, wanted))
  }
  return {
    scale,
    offsetX: axis(bounds.x, bounds.width, view.width, focus.x),
    offsetY: axis(bounds.y, bounds.height, view.height, focus.y),
  }
}

/**
 * Where the camera should be (the Store spec's camera): fitting the whole store while it fits at
 * the scale the starting store is shown at (`home`, so the store never shrinks as it grows), and
 * once the expansions make it bigger, following the local player at that scale, unless the player
 * zoomed out (`zoomedOut`), which fits the whole store again. `following` says which.
 */
export function chooseCamera({
  map,
  home,
  view,
  focus,
  zoomedOut,
  margin = 0,
}: {
  map: Rect
  home: Rect
  view: ViewSize
  focus: ScreenPoint | null
  zoomedOut: boolean
  margin?: number
}): { camera: Camera; following: boolean } {
  const fit = fitCamera(map, view, margin)
  const scale = fitCamera(home, view, margin).scale
  if (zoomedOut || !focus || fit.scale >= scale * 0.999) return { camera: fit, following: false }
  return { camera: followCamera(map, view, scale, focus, margin), following: true }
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
