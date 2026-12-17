import {
  Color,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Scene,
} from 'three'
import { ART_HEIGHTS } from '../artHeights'
import { DRIPS, type Drip, type DripPlace } from './drips'
import { rise } from './space'

/*
 * Draws the dried drips `drips.ts` keeps: a thin run down the face, narrow where it leaves the edge
 * and wavering a little on its way down, with a bead at its foot, dull and lit by the room, so it
 * never reads as the glossy, true-coloured paint in a can. Runs and beads are each one group drawn in
 * one go, with room for every drip the store's mixers can have, made while the store is built; each
 * frame only places them, so a new drip is never a new shape.
 */

/** Room made at first: enough for this many mixers (`fit` makes more for a store with more). */
const FIRST_MIXERS = 8
/** How far a run stands off the face (tiles), and how flat it is against it. */
const OUT = 0.003
const FLAT = 0.3
/** A bead's size against its run's thickness. */
const BEAD = 1.15
/** How far a run wavers to its side, against its thickness at the foot. */
const WAVER = 0.35

/** How far a run wavers to its side `t` of the way down (0 at the top, 1 at its foot). */
const waver = (t: number) => WAVER * Math.sin(t * 3.2) * Math.min(1, t * 3)

/**
 * A run from its top at the origin down to 1 below, 1 across at its foot: narrow at the edge it
 * came over, fuller and a little uneven lower down, wavering, and flattened on the face.
 */
function runShape(): BufferGeometry {
  const shape = new CylinderGeometry(1, 1, 1, 8, 12).translate(0, -0.5, 0)
  const place = shape.getAttribute('position')
  for (let i = 0; i < place.count; i++) {
    const t = -place.getY(i)
    const r = (0.55 + 0.45 * Math.pow(t, 0.7)) * (1 + 0.08 * Math.sin(t * 11))
    place.setX(i, place.getX(i) * r + waver(t))
    place.setZ(i, place.getZ(i) * r * FLAT)
  }
  shape.computeVertexNormals()
  return shape
}

export interface DripViews {
  /** Makes room for drips on `mixers` mixers, if there isn't yet: while the store is built. */
  fit(mixers: number): void
  /** Draws them, too small to see, over the next frames: their shaders are then ready. */
  warm(): void
  /** Starts this frame's: none show until added. */
  begin(): void
  /**
   * A drip on the mixer whose north corner is at (`x`, `y`) tiles, in its place there, run `run` of
   * the way down (`dripRun`).
   */
  drip(x: number, y: number, place: Readonly<DripPlace>, drip: Readonly<Drip>, run: number): void
  /** Ends this frame's. */
  end(): void
  destroy(): void
}

export function createDripViews(scene: Scene): DripViews {
  // Dull, as dried paint is, and taking the room's light like the machine under it. One material for
  // both groups, which are drawn alike (instanced).
  const material = new MeshStandardMaterial({ roughness: 0.92, metalness: 0 })
  const shapes = [runShape(), new SphereGeometry(1, 10, 6).scale(1, 1.15, FLAT + 0.1)]
  let room = 0
  let meshes: InstancedMesh[] = []
  const make = (geometry: BufferGeometry) => {
    const mesh = new InstancedMesh(geometry, material, room)
    // (Made with its colours, so its shader never changes.)
    mesh.setColorAt(0, new Color(1, 1, 1))
    mesh.count = 0
    mesh.visible = false
    mesh.frustumCulled = false
    mesh.castShadow = false
    mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  }
  const fit = (mixers: number) => {
    const needed = Math.max(FIRST_MIXERS, mixers) * DRIPS.most
    if (needed <= room) return
    room = needed
    for (const mesh of meshes) {
      mesh.removeFromParent()
      mesh.dispose()
    }
    meshes = shapes.map(make)
  }
  fit(FIRST_MIXERS)

  // Facing south or east, and each turned right round to waver the other way (its shape is the same
  // front and back), since a mirrored group would be drawn inside out.
  const UP = new Vector3(0, 1, 0)
  const south = new Quaternion()
  const turns = [0, Math.PI, Math.PI / 2, Math.PI * 1.5].map((a) =>
    new Quaternion().setFromAxisAngle(UP, a)
  )
  const at = new Vector3()
  const size = new Vector3()
  const matrix = new Matrix4()
  const color = new Color()
  let warming = 0

  const put = (mesh: InstancedMesh, turn: Quaternion, hex: number) => {
    if (mesh.count >= room) return
    mesh.setMatrixAt(mesh.count, matrix.compose(at, turn, size))
    mesh.setColorAt(mesh.count, color.setHex(hex))
    mesh.count++
  }

  return {
    fit,
    warm() {
      warming = 4
    },
    begin() {
      for (const mesh of meshes) mesh.count = 0
      if (warming <= 0) return
      warming--
      at.set(0, 0, 0)
      size.setScalar(1e-5)
      for (const mesh of meshes) put(mesh, south, 0xffffff)
    },
    drip(x, y, place, drip, run) {
      if (run <= 0) return
      const [runs, beads] = meshes
      const turn = turns[(place.alongU ? 0 : 2) + (drip.flip < 0 ? 1 : 0)]
      const top = rise(ART_HEIGHTS.mixer - DRIPS.below - drip.from)
      const length = rise(drip.length * run)
      const side = drip.width * drip.flip
      const [ox, oz] = place.alongU ? [0, OUT] : [OUT, 0]
      at.set(x + place.u + ox, top, y + place.v + oz)
      size.set(drip.width, length, drip.width)
      put(runs, turn, drip.color)
      // The bead follows the run's foot, where it has wavered to.
      const foot = waver(1) * side * run
      at.y = top - length
      if (place.alongU) at.x += foot
      else at.z -= foot
      size.setScalar(drip.width * BEAD * Math.min(1, 0.5 + run))
      put(beads, turn, drip.color)
    },
    end() {
      for (const mesh of meshes) {
        mesh.visible = mesh.count > 0
        mesh.instanceMatrix.needsUpdate = mesh.visible
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = mesh.visible
      }
    },
    destroy() {
      for (const mesh of meshes) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      for (const shape of shapes) shape.dispose()
      material.dispose()
    },
  }
}
