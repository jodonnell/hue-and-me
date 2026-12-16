import { Matrix4, PlaneGeometry, type BufferGeometry } from 'three'
import { hash2 } from '../art/materials'
import { PALETTE, shade, tint } from '../palette'
import type { Builder } from './builder'
import { rise } from './space'

/*
 * The store's plants: big leafy ones in pots on the front ledge, and a pothos trailing from a pot
 * on the wall.
 */

/** A leaf growing from the origin along +z, `length` by `width` tiles, arching up then over. */
function leafShape(length: number, width: number, droop: number): BufferGeometry {
  const geometry = new PlaneGeometry(1, 1, 2, 6)
  const position = geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const across = position.getX(i) * 2
    const t = position.getY(i) + 0.5
    const half = (width / 2) * Math.sin(Math.PI * Math.pow(t, 0.75))
    // Folded a little along its midrib.
    const fold = Math.abs(across) * half * 0.45
    position.setXYZ(i, across * half, fold - droop * length * t * t, t * length)
  }
  geometry.computeVertexNormals()
  return geometry
}

/** Puts a leaf at a place (three.js space), turned to `yaw` and raised by `pitch`. */
function placed(yaw: number, pitch: number, x: number, y: number, z: number): Matrix4 {
  return new Matrix4()
    .makeTranslation(x, y, z)
    .multiply(new Matrix4().makeRotationY(yaw))
    .multiply(new Matrix4().makeRotationX(-pitch))
}

/** A big leafy plant in a cream pot standing at (u, v), `z` pixels up. */
export function pottedPlant(b: Builder, u: number, v: number, z: number): void {
  const pot = { color: PALETTE.cream, finish: 'gloss' } as const
  b.tube({ u, v, r: 0.14, rTop: 0.19, z0: z, h: 25 }, pot)
  b.ring(u, v, z + 25, 0.185, 0.018, pot)
  b.tube({ u, v, r: 0.17, z0: z + 23, h: 2.5 }, { color: 0x4a3222 })
  const rings = [
    { count: 7, pitch: 0.35, length: 0.46 },
    { count: 7, pitch: 0.8, length: 0.52 },
    { count: 5, pitch: 1.2, length: 0.54 },
  ]
  rings.forEach(({ count, pitch, length }, ring) => {
    for (let i = 0; i < count; i++) {
      const random = hash2(i * 3 + ring * 17, Math.round(u * 7 + v * 3))
      const yaw = ((i + ring * 0.5 + random * 0.35) / count) * Math.PI * 2
      const color = [PALETTE.leafDark, PALETTE.leaf, tint(PALETTE.leaf, 0.14)][ring]
      b.add(
        leafShape(length * (0.85 + random * 0.3), 0.19, 0.4),
        { color: shade(color, random * 0.14), finish: 'leaf' },
        placed(yaw, pitch, u, rise(z + 25), v)
      )
    }
  })
}

/** A pothos in a terracotta pot at (u, v), `z` pixels up, its vines trailing down. */
export function hangingPlant(b: Builder, u: number, v: number, z: number): void {
  const clay = { color: PALETTE.pot, finish: 'satin' } as const
  b.tube({ u, v, r: 0.085, rTop: 0.13, z0: z - 2, h: 16 }, clay)
  b.ring(u, v, z + 14, 0.13, 0.018, clay)
  for (let i = 0; i < 26; i++) {
    const yaw = i * 2.4
    const random = hash2(i, 5)
    b.add(
      leafShape(0.15 + random * 0.07, 0.13, 0.5),
      { color: i % 3 ? PALETTE.leaf : PALETTE.leafDark, finish: 'leaf' },
      placed(yaw, 0.2 + random, u + Math.sin(yaw) * 0.05, rise(z + 15), v + Math.cos(yaw) * 0.05)
    )
  }
  const vines = 9
  for (let i = 0; i < vines; i++) {
    const yaw = (i / vines) * Math.PI * 2
    const length = 26 + hash2(i, 11) * 44
    const [vu, vv] = [u + Math.sin(yaw) * 0.15, v + Math.cos(yaw) * 0.12]
    b.rod([vu, vv, z + 12], [vu, vv, z + 12 - length], 0.007, { color: PALETTE.leafDark })
    for (let k = 1; k * 7 <= length; k++) {
      const turn = yaw + (k % 2 ? 0.9 : -0.9)
      b.add(
        leafShape(0.11, 0.1, 0.6),
        { color: (k + i) % 3 ? PALETTE.leaf : PALETTE.leafDark, finish: 'leaf' },
        placed(turn, -0.5, vu, rise(z + 13 - k * 7), vv)
      )
    }
  }
}
