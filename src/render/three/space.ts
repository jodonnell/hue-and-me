import type { Camera, ViewSize } from '../camera'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen, type ScreenPoint } from '../iso'

/*
 * How the 3D store lines up with the labels over it. The 2:1 isometric projection (`iso.ts`) is exactly
 * what an orthographic camera sees looking down at 30 degrees from the south-east, so a 3D camera
 * set up from the same 2D `Camera` puts every point where `worldToScreen` says it is: the labels,
 * bubbles and arrows PixiJS draws over the store need no change.
 *
 * Three.js space: X is the sim's x (east), Z its y (south), Y is up, all in tiles. Heights in the
 * art are in world pixels (`artHeights.ts`); `rise` turns them into tiles. Pure, no three.js.
 */

/** World pixels one tile covers along the screen (a tile seen square on, not along its diamond). */
export const TILE_PX = TILE_WIDTH / Math.SQRT2
/** How far the camera looks down, in radians: the angle whose sine is the diamond's 2:1 squash. */
export const PITCH = Math.asin(TILE_HEIGHT / TILE_WIDTH)
/** World pixels one tile of height covers on screen. */
export const RISE_PX = TILE_PX * Math.cos(PITCH)

/** A height in world pixels as tiles. */
export function rise(z: number): number {
  return z / RISE_PX
}

/** Unit vector from the store towards the camera. */
export const TOWARDS_CAMERA = {
  x: Math.cos(PITCH) / Math.SQRT2,
  y: Math.sin(PITCH),
  z: Math.cos(PITCH) / Math.SQRT2,
} as const

/** An orthographic camera's window, in tiles either side of the line through the world's origin. */
export interface Frustum {
  left: number
  right: number
  top: number
  bottom: number
}

/** The window that shows through a `view` what the 2D `camera` shows. */
export function frustumFor(camera: Camera, view: ViewSize): Frustum {
  const px = TILE_PX * camera.scale
  return {
    left: -camera.offsetX / px,
    right: (view.width - camera.offsetX) / px,
    top: camera.offsetY / px,
    bottom: (camera.offsetY - view.height) / px,
  }
}

/** The way a character faces, as a turn about the vertical axis (0 is south, a quarter is east). */
export function headingOf(facingX: number, facingY: number): number {
  return Math.atan2(facingX, facingY)
}

/** How quickly characters turn round, in ms (about two thirds of the way). */
const TURN_MS = 55

/** `heading` after `deltaMs` of turning towards `target` the short way round (at once if `still`). */
export function turnTowards(
  heading: number,
  target: number,
  deltaMs: number,
  still: boolean
): number {
  if (still) return target
  const turn = Math.PI * 2
  const gap = ((((target - heading) % turn) + turn * 1.5) % turn) - Math.PI
  const next = heading + gap * (1 - Math.exp(-Math.max(0, deltaMs) / TURN_MS))
  return Math.abs(gap) < 0.01 ? target : next
}

/** Where a carried thing is held: tiles in front of the character, and world pixels up. */
export const HOLD = { forward: 0.4, height: 36 } as const

/**
 * Where a thing held by a character facing `heading` stands on screen, from their feet: `held` is
 * where it is in their own space (tiles to their left, up and ahead).
 */
export function heldOffset(
  heading: number,
  held: { x: number; y: number; z: number }
): ScreenPoint {
  const c = Math.cos(heading)
  const s = Math.sin(heading)
  return worldToScreen(held.x * c + held.z * s, held.z * c - held.x * s, held.y * RISE_PX)
}
