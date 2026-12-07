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
