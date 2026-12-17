/*
 * Isometric projection (2:1 diamond tiles).
 *
 * World coordinates are in tiles: x grows east, y grows south (the sim's grid). The view looks at
 * the store from the south-east, so the north-west corner of the grid is at the top of the screen,
 * the north row runs down to the right and the west column runs down to the left. Screen
 * coordinates are in unscaled "world pixels" before the camera is applied: x grows right, y grows
 * down, and `z` (height above the floor, in pixels) lifts a point straight up.
 */

/** Width of one floor tile's diamond, in world pixels. Rendering only; not a game rule. */
export const TILE_WIDTH = 128
/** Height of one floor tile's diamond, in world pixels (half the width for a 2:1 projection). */
export const TILE_HEIGHT = 64

const HALF_W = TILE_WIDTH / 2
const HALF_H = TILE_HEIGHT / 2

export interface ScreenPoint {
  x: number
  y: number
}

/** Projects a world point (tiles), raised `z` pixels above the floor, to world pixels. */
export function worldToScreen(x: number, y: number, z = 0, out?: ScreenPoint): ScreenPoint {
  const point = out ?? { x: 0, y: 0 }
  point.x = (x - y) * HALF_W
  point.y = (x + y) * HALF_H - z
  return point
}
