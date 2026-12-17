import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Object3D,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rise } from './space'
import type { Finish, Materials } from './materials'

/*
 * Puts simple coloured shapes together into one object with one mesh per finish. Like the 2D art
 * kit, positions on the floor are in tiles (`u` east, `v` south, from the object's north corner)
 * and heights in world pixels (`z`), so both draw from the same numbers (`artHeights.ts`).
 */

export interface Look {
  color: number
  /** Default `matte`. */
  finish?: Finish
}

export interface Box {
  u0: number
  v0: number
  u1: number
  v1: number
  /** Bottom, in world pixels (default the floor). */
  z0?: number
  h: number
  /** How rounded its edges are, in tiles (default a touch; 0 for a plain box). */
  r?: number
}

export interface Tube {
  u: number
  v: number
  r: number
  /** Radius at the top, for a taper (default `r`). */
  rTop?: number
  z0?: number
  h: number
  open?: boolean
  sides?: number
}

const ROUND = 0.018
/**
 * Curves no rounder than this (tiles) are a pixel or two on screen, so they get the fewest faces:
 * a store has thousands of them, each drawn again in the shadows and the reflections.
 */
const FINE = 0.02
/** Rounded edges up to this (tiles) get one bend instead of two: a third of a pixel's difference. */
const FINE_EDGE = 0.06
/** Round things up to this (tiles) need fewer sides to look round. */
const SMALL = 0.07

/**
 * A box with rounded edges. (`RoundedBoxGeometry` gives every triangle corners of its own: three times
 * the work for the same shape.)
 */
function roundedBox(
  w: number,
  h: number,
  d: number,
  bends: number,
  radius: number
): BufferGeometry {
  const steps = bends * 2 + 1
  const geometry = new BoxGeometry(1, 1, 1, steps, steps, steps)
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  const inner = new Vector3(w, h, d).divideScalar(2).subScalar(radius)
  const at = new Vector3()
  const out = new Vector3()
  const side = new Vector3()
  const half = 0.5 / steps
  for (let i = 0; i < position.count; i++) {
    at.fromBufferAttribute(position, i)
    side.set(Math.sign(at.x), Math.sign(at.y), Math.sign(at.z))
    out.copy(at).addScaledVector(side, -half).normalize()
    normal.setXYZ(i, out.x, out.y, out.z)
    at.copy(inner).multiply(side).addScaledVector(out, radius)
    position.setXYZ(i, at.x, at.y, at.z)
  }
  return geometry
}

export class Builder {
  private readonly parts = new Map<Finish, BufferGeometry[]>()

  /** Adds `geometry` (in three.js space; used up) in one colour, moved by `matrix` if given. */
  add(geometry: BufferGeometry, look: Look, matrix?: Matrix4): this {
    const g = geometry
    // Shapes are put together by corner numbers, so corners are shared: one without gets its own.
    if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i))
    if (matrix) g.applyMatrix4(matrix)
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name)
    }
    const { r, g: green, b } = new Color(look.color)
    const count = g.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = r
      colors[i + 1] = green
      colors[i + 2] = b
    }
    g.setAttribute('color', new BufferAttribute(colors, 3))
    const finish = look.finish ?? 'matte'
    const list = this.parts.get(finish)
    if (list) list.push(g)
    else this.parts.set(finish, [g])
    return this
  }

  /** Adds a shape centred on (u, v) at height `z`. */
  at(geometry: BufferGeometry, u: number, v: number, z: number, look: Look): this {
    return this.add(geometry.translate(u, rise(z), v), look)
  }

  box({ u0, v0, u1, v1, z0 = 0, h, r = ROUND }: Box, look: Look): this {
    const [w, t, d] = [u1 - u0, rise(h), v1 - v0]
    const radius = Math.min(r, w / 2.01, t / 2.01, d / 2.01)
    const geometry =
      radius > 0.004
        ? roundedBox(w, t, d, radius > FINE_EDGE ? 2 : 1, radius)
        : new BoxGeometry(w, t, d)
    geometry.translate((u0 + u1) / 2, rise(z0) + t / 2, (v0 + v1) / 2)
    textureByPlace(geometry)
    return this.add(geometry, look)
  }

  tube({ u, v, r, rTop = r, z0 = 0, h, open = false, sides }: Tube, look: Look): this {
    const t = rise(h)
    return this.add(
      new CylinderGeometry(
        rTop,
        r,
        t,
        sides ?? (Math.max(r, rTop) > SMALL ? 28 : 16),
        1,
        open
      ).translate(u, rise(z0) + t / 2, v),
      look
    )
  }

  ball(u: number, v: number, z: number, r: number, look: Look, squash = 1): this {
    return this.at(
      new SphereGeometry(r, ...(r > SMALL ? [18, 14] : [12, 9])).scale(1, squash, 1),
      u,
      v,
      z,
      look
    )
  }

  /** A flat ring lying down, `wire` thick. */
  ring(u: number, v: number, z: number, r: number, wire: number, look: Look): this {
    return this.at(
      new TorusGeometry(r, wire, wire > FINE ? 8 : 5, r > SMALL ? 32 : 18).rotateX(Math.PI / 2),
      u,
      v,
      z,
      look
    )
  }

  /** A flat rectangle lying `z` above the floor. */
  sheet(u0: number, v0: number, u1: number, v1: number, z: number, look: Look): this {
    const geometry = new PlaneGeometry(u1 - u0, v1 - v0).rotateX(-Math.PI / 2)
    geometry.translate((u0 + u1) / 2, rise(z), (v0 + v1) / 2)
    textureByPlace(geometry)
    return this.add(geometry, look)
  }

  /** A shape turned round the vertical axis: `profile` is [radius (tiles), height (pixels)]. */
  lathe(
    u: number,
    v: number,
    profile: readonly (readonly [number, number])[],
    look: Look,
    { from = 0, sweep = Math.PI * 2, sides = 28 } = {}
  ): this {
    const points = profile.map(([r, z]) => new Vector2(r, rise(z)))
    return this.at(new LatheGeometry(points, sides, from, sweep), u, v, 0, look)
  }

  /** A rounded rod between two points (u, v, z). */
  rod(
    from: readonly [number, number, number],
    to: readonly [number, number, number],
    r: number,
    look: Look
  ): this {
    const [x0, y0, z0] = [from[0], rise(from[2]), from[1]]
    const [dx, dy, dz] = [to[0] - x0, rise(to[2]) - y0, to[1] - z0]
    const length = Math.hypot(dx, dy, dz)
    const [caps, sides] = r > FINE ? [3, 10] : [1, 6]
    const geometry = new CapsuleGeometry(r, length, caps, sides).translate(0, length / 2, 0)
    // Lean the upright rod over, then turn it round to point along the line.
    geometry.rotateX(Math.acos(Math.min(1, Math.max(-1, dy / (length || 1)))))
    geometry.rotateY(Math.atan2(dx, dz))
    return this.add(geometry.translate(x0, y0, z0), look)
  }

  /** Everything added so far, as geometries by finish (the builder is empty afterwards). */
  geometries(): { finish: Finish; geometry: BufferGeometry }[] {
    const result = [...this.parts].map(([finish, list]) => {
      const geometry = mergeGeometries(list)
      for (const part of list) part.dispose()
      return { finish, geometry }
    })
    this.parts.clear()
    return result
  }

  /** Everything added so far as one shape, whatever the finishes (the builder is empty after). */
  merged(): BufferGeometry {
    const list = [...this.parts.values()].flat()
    this.parts.clear()
    const geometry = mergeGeometries(list)
    for (const part of list) part.dispose()
    return geometry
  }

  /** Everything added so far, as one object (the builder is empty afterwards). */
  build(materials: Materials): Group {
    const group = new Group()
    for (const { finish, geometry } of this.geometries()) {
      const mesh = new Mesh(geometry, materials.get(finish))
      const solid = finish !== 'glass' && finish !== 'glow'
      mesh.castShadow = solid
      mesh.receiveShadow = solid
      mesh.userData.finish = finish
      group.add(mesh)
    }
    return group
  }
}

/** Maps textures onto a box by where each face is, so grain and veins keep one size everywhere. */
function textureByPlace(geometry: BufferGeometry): void {
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    const nx = Math.abs(normal.getX(i))
    const ny = Math.abs(normal.getY(i))
    const nz = Math.abs(normal.getZ(i))
    if (ny >= nx && ny >= nz) uv.setXY(i, x, z)
    else if (nx >= nz) uv.setXY(i, z, y)
    else uv.setXY(i, x, y)
  }
}

/** Draws an object built by `Builder` brighter (or not): the station in the player's focus. */
export function setLit(object: Object3D, lit: boolean, materials: Materials): void {
  object.traverse((child) => {
    if (child instanceof Mesh && child.userData.finish) {
      child.material = materials.get(child.userData.finish as Finish, lit)
      child.userData.lit = lit
    }
  })
}

/** Shows or hides an object built by `Builder`, whoever draws it (`batching.ts` goes by this). */
export function setShown(object: Object3D, shown: boolean): void {
  object.traverse((child) => {
    if (child instanceof Mesh) child.visible = shown
  })
}

/** Frees an object's geometries (not its materials, which are shared) and takes it away. */
export function removeObject(object: Object3D): void {
  object.traverse((child) => {
    if (child instanceof Mesh && !child.userData.sharedGeometry) child.geometry.dispose()
  })
  object.removeFromParent()
}
