import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
} from 'three'
import { OVER_BEAMS, trueColor } from './paint'
import { TOWARDS_CAMERA, rise } from './space'

/*
 * Draws the payoff moments `payoffs.ts` works out: points of light (a lid's glint, a burst's
 * twinkles), drops of paint (a perfect mix's burst) and coins (paying). Each kind is one group drawn
 * in one go, with room for every one there can be, made while the store loads; each frame only
 * places them. Nothing is made in play.
 */

/** Room for each kind: more than can show at once (the rest wait their turn, unseen). */
const ROOM = { stars: 64, drops: 108, coins: 48 } as const

/** A coin's gold, a little lit from within so it reads at closing time too. */
const GOLD = 0xf2c14e
const GOLD_GLOW = 0x3a2806
/** A glint's warm white. */
const SHINE = new Color(1, 0.96, 0.86)

/** How far points of light stand out towards the camera, so the rim they're on never hides them. */
const OUT = 0.03

export interface Payoffs {
  /** Draws each kind, too small to see, over the next frames: their shaders are then ready. */
  warm(): void
  /** Starts this frame's: none show until added. */
  begin(): void
  /** A point of light at (`x`, `y`) tiles, `z` world pixels up, `size` tiles across, `brightness` 0..1. */
  star(x: number, y: number, z: number, size: number, brightness: number): void
  /** A drop of paint of radius `size` (tiles) in its true colour. */
  drop(x: number, y: number, z: number, size: number, color: number): void
  /** A coin of radius `size` (tiles), turned `spin` about the upright. */
  coin(x: number, y: number, z: number, size: number, spin: number): void
  /** Ends this frame's. */
  end(): void
  destroy(): void
}

/** A four-pointed star facing +z, its points 1 from the middle. */
function starShape(): BufferGeometry {
  const points: Vector2[] = []
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? 1 : 0.2
    const a = (i / 8) * Math.PI * 2 + Math.PI / 2
    points.push(new Vector2(Math.cos(a) * r, Math.sin(a) * r))
  }
  return new ShapeGeometry(new Shape(points))
}

interface Kind {
  mesh: InstancedMesh
  geometry: BufferGeometry
  material: Material
}

export function createPayoffs(scene: Scene): Payoffs {
  const made = (
    geometry: BufferGeometry,
    material: Material,
    room: number,
    colors: boolean
  ): Kind => {
    const mesh = new InstancedMesh(geometry, material, room)
    // (Made with its colours, so its shader never changes.)
    if (colors) mesh.setColorAt(0, SHINE)
    mesh.count = 0
    mesh.visible = false
    mesh.frustumCulled = false
    mesh.castShadow = false
    mesh.receiveShadow = false
    scene.add(mesh)
    return { mesh, geometry, material }
  }
  const stars = made(
    starShape(),
    new MeshBasicMaterial({
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
    ROOM.stars,
    true
  )
  stars.mesh.renderOrder = OVER_BEAMS + 1
  // Wet and glossy, as poured paint, and its colour kept true in any light (`paint.ts`).
  const drops = made(
    new SphereGeometry(1, 10, 8),
    trueColor(
      new MeshPhysicalMaterial({ roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 })
    ),
    ROOM.drops,
    true
  )
  drops.mesh.renderOrder = OVER_BEAMS
  const coins = made(
    new CylinderGeometry(1, 1, 0.22, 18),
    new MeshStandardMaterial({ color: GOLD, emissive: GOLD_GLOW, metalness: 0.6, roughness: 0.3 }),
    ROOM.coins,
    false
  )
  const kinds = [stars, drops, coins]

  // Stars face the camera, which never turns; a coin stands on its edge, facing it, then spins.
  const facing = new Quaternion().setFromUnitVectors(
    new Vector3(0, 0, 1),
    new Vector3(TOWARDS_CAMERA.x, TOWARDS_CAMERA.y, TOWARDS_CAMERA.z)
  )
  const upright = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    new Vector3(Math.SQRT1_2, 0, Math.SQRT1_2)
  )
  const UP = new Vector3(0, 1, 0)
  const spun = new Quaternion()
  const at = new Vector3()
  const size = new Vector3()
  const matrix = new Matrix4()
  const color = new Color()
  let warming = 0

  const put = (kind: Kind, turn: Quaternion, scale: number) => {
    const { mesh } = kind
    if (mesh.count >= mesh.instanceMatrix.count) return -1
    size.setScalar(scale)
    mesh.setMatrixAt(mesh.count, matrix.compose(at, turn, size))
    return mesh.count++
  }

  return {
    warm() {
      warming = 4
    },
    begin() {
      for (const { mesh } of kinds) mesh.count = 0
      if (warming <= 0) return
      warming--
      at.set(0, 0, 0)
      for (const kind of kinds) {
        const i = put(kind, facing, 1e-5)
        if (kind.mesh.instanceColor) kind.mesh.setColorAt(i, SHINE)
      }
    },
    star(x, y, z, across, brightness) {
      if (across <= 0 || brightness <= 0) return
      at.set(
        x + TOWARDS_CAMERA.x * OUT,
        rise(z) + TOWARDS_CAMERA.y * OUT,
        y + TOWARDS_CAMERA.z * OUT
      )
      const i = put(stars, facing, across)
      if (i >= 0)
        stars.mesh.setColorAt(i, color.copy(SHINE).multiplyScalar(Math.min(1, brightness)))
    },
    drop(x, y, z, radius, hex) {
      if (radius <= 0) return
      at.set(x, rise(z), y)
      const i = put(drops, facing, radius)
      if (i >= 0) drops.mesh.setColorAt(i, color.setHex(hex))
    },
    coin(x, y, z, radius, spin) {
      if (radius <= 0) return
      at.set(x, rise(z), y)
      put(coins, spun.setFromAxisAngle(UP, spin).multiply(upright), radius)
    },
    end() {
      for (const { mesh } of kinds) {
        mesh.visible = mesh.count > 0
        mesh.instanceMatrix.needsUpdate = mesh.visible
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = mesh.visible
      }
    },
    destroy() {
      for (const { mesh, geometry, material } of kinds) {
        mesh.removeFromParent()
        mesh.dispose()
        geometry.dispose()
        material.dispose()
      }
    },
  }
}
