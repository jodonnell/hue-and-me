import { worldToScreen } from '../iso'
import { eastFace, isoRoundedRect, southFace } from '../isoShapes'

/*
 * Flat pieces of the isometric grid for the art kit: quads on the floor and on vertical faces, as
 * flat [x0, y0, x1, y1, ...] lists in world pixels.
 */

/** A flat quad on the floor, from (u0, v0) to (u1, v1) in tiles. */
export function floorQuad(u0: number, v0: number, u1: number, v1: number): number[] {
  return isoRoundedRect(u0, v0, u1, v1, 0, 0, 0)
}

export type WallFace = 'south' | 'east'

/**
 * A quad on a vertical face: on a south face (constant v = `at`) from u = a0 to a1, on an east
 * face (constant u = `at`) from v = a0 to a1, between heights z0 and z1.
 */
export function faceQuad(
  face: WallFace,
  at: number,
  a0: number,
  a1: number,
  z0: number,
  z1: number
): number[] {
  return face === 'south' ? southFace(a0, a1, at, z0, z1) : eastFace(at, a0, a1, z0, z1)
}

/** A point on a vertical face (see `faceQuad`). */
export function facePoint(face: WallFace, at: number, a: number, z: number) {
  return face === 'south' ? worldToScreen(a, at, z) : worldToScreen(at, a, z)
}
