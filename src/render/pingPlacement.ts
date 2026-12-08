import type { PingTarget, PlayerId, QuickMessageId } from '@/src/sim'
import type { ScreenPoint } from './iso'

/*
 * Where ping markers go: pure, so it can be tested without PixiJS (`pingViews.ts` draws them).
 */

/**
 * A ping (or a quick message pointing at something) to mark in the store, read every frame.
 * `PingMarkerView` in `src/session/signals.ts` has the same shape (session can't import render).
 */
export interface PingMarker {
  /** Unique among the markers shown. */
  id: number
  /** Who sent it (their apron colours the marker; their name is on it). */
  from: PlayerId
  /** This player sent it (their confirmation). */
  self: boolean
  target: PingTarget
  /** The quick message it came with, or `null` for a ping. */
  message: QuickMessageId | null
  /** 1 while fresh, down to 0 as it fades out. */
  alpha: number
}

/** An arrow at the edge of the view pointing at a marker off screen. */
export interface EdgeArrow {
  /** Where the arrow sits, in canvas pixels. */
  x: number
  y: number
  /** The direction it points, in radians (0 is right, π/2 down). */
  angle: number
}

/**
 * The arrow for a marker at `point` (canvas pixels) when it's outside the view inset by `margin`
 * on every side, or `null` when it's on screen. The arrow sits where the line from the middle of
 * the view to the point crosses that inset edge, pointing along it.
 */
export function edgeArrow(
  point: ScreenPoint,
  view: { width: number; height: number },
  margin: number
): EdgeArrow | null {
  const inset = {
    left: Math.min(margin, view.width / 2),
    top: Math.min(margin, view.height / 2),
  }
  const minX = inset.left
  const maxX = view.width - inset.left
  const minY = inset.top
  const maxY = view.height - inset.top
  if (point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY) return null
  const cx = view.width / 2
  const cy = view.height / 2
  const dx = point.x - cx
  const dy = point.y - cy
  // How far along the line from the middle the inset edge is (the nearer of the two axes).
  const tx = dx === 0 ? Infinity : (dx > 0 ? maxX - cx : minX - cx) / dx
  const ty = dy === 0 ? Infinity : (dy > 0 ? maxY - cy : minY - cy) / dy
  const t = Math.max(0, Math.min(tx, ty, 1))
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) }
}
