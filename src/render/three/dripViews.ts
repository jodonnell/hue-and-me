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
 * Draws the dried drips `drips.ts` keeps: a thin run down the face with a bead at its foot, dull and
 * lit by the room, so it never reads as the glossy, true-coloured paint in a can. Runs and beads are
 * each one group drawn in one go, with room for every drip there can be, made while the store loads;
 * each frame only places them, so a new drip is never a new shape.
 */

/** Room for drips on every mixer a store can hold, many more than it ever has. */
const ROOM = 96
/** How far a run stands off the face (tiles), and how flat it is against it. */
const OUT = 0.003
const FLAT = 0.3
/** A bead's size against its run's thickness. */
const BEAD = 1.25

export interface DripViews {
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
  // Dull, as dried paint is, and taking the room's light like the machine under it.
  const material = new MeshStandardMaterial({ roughness: 0.92, metalness: 0 })
  const made = (geometry: BufferGeometry) => {
    const mesh = new InstancedMesh(geometry, material, ROOM)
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
  // A run from its top at the origin down to 1 below, wider towards its foot, flattened on the face.
  const runs = made(new CylinderGeometry(0.55, 1, 1, 8, 1).translate(0, -0.5, 0).scale(1, 1, FLAT))
  const beads = made(new SphereGeometry(1, 10, 6).scale(1, 1.15, FLAT + 0.1))
  const meshes = [runs, beads]

  const south = new Quaternion()
  const east = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
  const at = new Vector3()
  const size = new Vector3()
  const matrix = new Matrix4()
  const color = new Color()
  let warming = 0

  const put = (mesh: InstancedMesh, turn: Quaternion, hex: number) => {
    if (mesh.count >= ROOM) return
    mesh.setMatrixAt(mesh.count, matrix.compose(at, turn, size))
    mesh.setColorAt(mesh.count, color.setHex(hex))
    mesh.count++
  }

  return {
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
      const turn = place.alongU ? south : east
      const top = rise(ART_HEIGHTS.mixer - DRIPS.below - drip.from)
      const length = rise(drip.length * run)
      const [ox, oz] = place.alongU ? [0, OUT] : [OUT, 0]
      at.set(x + place.u + ox, top, y + place.v + oz)
      size.set(drip.width, length, drip.width)
      put(runs, turn, drip.color)
      at.y = top - length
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
        mesh.geometry.dispose()
        mesh.dispose()
      }
      material.dispose()
    },
  }
}
