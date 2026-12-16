import {
  pingTargetPoint,
  type Config,
  type GameState,
  type PingTarget,
  type PlayerId,
  type QuickMessageId,
} from '@/src/sim'
import type { CustomerView } from './interpolate'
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

/** Half the size of a ping's floor ring, in tiles. */
export const PING_RING_HALF = 0.46
/** The ring's pulse: how much it grows (share) and how fast (radians per ms). */
const RING_PULSE = 0.18
const RING_PULSE_SPEED = 0.008

/** How big a ping's ring is at `time`, as a share of its size. */
export function pingRingPulse(time: number, still: boolean): number {
  return still ? 1 : 1 + RING_PULSE * Math.sin(time * RING_PULSE_SPEED)
}

/**
 * Where on the floor a ping points (tiles), and the customer it's on, if any; `null` if its target
 * is gone.
 */
export function pingFloorPoint(
  { target }: Readonly<PingMarker>,
  state: GameState,
  customers: readonly CustomerView[],
  config: Config
): { floor: { x: number; y: number }; customer: string | null } | null {
  // Customers walk: follow them as drawn (between snapshots), not as of the last tick.
  const view =
    target.kind === 'customer'
      ? customers.find((c) => c.id === target.customerId)
      : target.kind === 'order'
        ? customers.find((c) => c.orderNumber === target.orderNumber)
        : undefined
  if (view) return { floor: { x: view.x, y: view.y }, customer: view.id }
  const point = pingTargetPoint(state, target, config)
  return point && { floor: point, customer: null }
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
