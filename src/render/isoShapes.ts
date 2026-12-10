import { worldToScreen } from './iso'

/*
 * Pure outline geometry for the art drawn in code, as flat [x0, y0, x1, y1, ...] arrays in world
 * pixels. Shapes are described on the floor plane in tiles (u east, v south) and lifted by `z`
 * pixels, then projected, so a rounded rectangle becomes a rounded diamond.
 */

/** Points around a rounded rectangle in tiles, clockwise on screen, projected at height `z`. */
export function isoRoundedRect(
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z: number,
  radius: number,
  segments = 5
): number[] {
  const r = Math.max(0, Math.min(radius, (u1 - u0) / 2, (v1 - v0) / 2))
  const points: number[] = []
  // Corner centres in order: north-west, north-east, south-east, south-west.
  const corners: [number, number, number][] = [
    [u0 + r, v0 + r, Math.PI],
    [u1 - r, v0 + r, -Math.PI / 2],
    [u1 - r, v1 - r, 0],
    [u0 + r, v1 - r, Math.PI / 2],
  ]
  for (const [cu, cv, start] of corners) {
    const steps = r > 0 ? segments : 0
    for (let i = 0; i <= steps; i++) {
      const angle = start + (Math.PI / 2) * (steps === 0 ? 0 : i / steps)
      const p = worldToScreen(cu + r * Math.cos(angle), cv + r * Math.sin(angle), z)
      points.push(p.x, p.y)
    }
  }
  return points
}

/** A vertical quad on the south face (constant `v`) from u0 to u1, between heights z0 and z1. */
export function southFace(u0: number, u1: number, v: number, z0: number, z1: number): number[] {
  return [
    ...xy(worldToScreen(u0, v, z0)),
    ...xy(worldToScreen(u1, v, z0)),
    ...xy(worldToScreen(u1, v, z1)),
    ...xy(worldToScreen(u0, v, z1)),
  ]
}

/** A vertical quad on the east face (constant `u`) from v0 to v1, between heights z0 and z1. */
export function eastFace(u: number, v0: number, v1: number, z0: number, z1: number): number[] {
  return [
    ...xy(worldToScreen(u, v0, z0)),
    ...xy(worldToScreen(u, v1, z0)),
    ...xy(worldToScreen(u, v1, z1)),
    ...xy(worldToScreen(u, v0, z1)),
  ]
}

/** Screen radii of a floor circle of `radius` tiles (it projects to an ellipse). */
export function isoCircleRadii(radius: number): { rx: number; ry: number } {
  // The circle's widest point on screen is along the (1, -1) diagonal, its lowest along (1, 1).
  const d = radius * Math.SQRT1_2
  return { rx: worldToScreen(d, -d).x, ry: worldToScreen(d, d).y }
}

function xy(p: { x: number; y: number }): [number, number] {
  return [p.x, p.y]
}
