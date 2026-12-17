import {
  BatchedMesh,
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Scene,
} from 'three'
import { LIT, type Finish, type Materials } from './materials'

/*
 * Draws many objects in a few goes. Each object drawn by itself costs the computer time to ask for,
 * three times a frame (shadows, reflections, picture), and a busy store has hundreds. The objects
 * stay in the scene to be moved, shown and hidden as ever, but on a layer no camera sees; what's
 * drawn is one copy of them all:
 * - `createCrowd`: things with the same shape many times over (cans, people's parts);
 * - `createFixtures`: things each with its own shape that seldom move (the stations).
 */

const UNSEEN_LAYER = 31

/** Leaves `mesh` in the scene, but for something else to draw. */
function unsee(mesh: Mesh): void {
  mesh.layers.set(UNSEEN_LAYER)
}

/**
 * A copy of `material` to draw many objects at once with. three.js works out a material's shader anew
 * each time it goes from one object to many or back, so sharing one would have it do that for every
 * draw of every frame.
 */
function copyFor<M extends Material>(material: M): M {
  const copy = material.clone()
  copy.onBeforeCompile = material.onBeforeCompile
  copy.customProgramCacheKey = material.customProgramCacheKey
  return copy
}

/** Whether nothing above `object` (or itself) is hidden, up to a scene. */
function shown(object: Object3D): boolean {
  for (let at: Object3D | null = object; at; at = at.parent) {
    if (!at.visible) return false
    if (!at.parent) return 'isScene' in at
  }
  return false
}

export interface Crowd {
  /** Draws `mesh` with the others of its shape from now on, for as long as it's in the scene. */
  add(mesh: Mesh): void
  /** Draws it by itself again. */
  remove(mesh: Mesh): void
  /** Copies where everyone is: after the scene's matrices are worked out, before it's drawn. */
  update(): void
  destroy(): void
}

export function createCrowd(scene: Scene): Crowd {
  const members = new Set<Mesh>()
  const groups = new Map<BufferGeometry, Map<Material, InstancedMesh>>()
  const copies = new Map<Material, Material>()
  // (Shadows have a material of their own, shared by everything unless told otherwise.)
  const shadow = new MeshDepthMaterial()

  function groupFor(geometry: BufferGeometry, material: Material): InstancedMesh {
    let byMaterial = groups.get(geometry)
    if (!byMaterial) groups.set(geometry, (byMaterial = new Map()))
    const old = byMaterial.get(material)
    if (old && old.count < old.instanceMatrix.count) return old
    let copy = copies.get(material)
    if (!copy) copies.set(material, (copy = copyFor(material)))
    const made = new InstancedMesh(geometry, copy, old ? old.count * 2 : 8)
    made.customDepthMaterial = shadow
    made.count = 0
    made.castShadow = made.receiveShadow = true
    // Its own bounds would have to be worked out anew every frame.
    made.frustumCulled = false
    if (old) {
      made.instanceMatrix.array.set(old.instanceMatrix.array)
      made.count = old.count
      old.removeFromParent()
      old.dispose()
    }
    scene.add(made)
    byMaterial.set(material, made)
    return made
  }

  return {
    add(mesh) {
      members.add(mesh)
      unsee(mesh)
    },
    remove(mesh) {
      members.delete(mesh)
      mesh.layers.set(0)
    },
    update() {
      for (const byMaterial of groups.values()) {
        for (const group of byMaterial.values()) group.count = 0
      }
      for (const mesh of members) {
        if (!shown(mesh)) continue
        const group = groupFor(mesh.geometry, mesh.material as Material)
        group.setMatrixAt(group.count++, mesh.matrixWorld)
      }
      for (const byMaterial of groups.values()) {
        for (const group of byMaterial.values()) {
          group.visible = group.count > 0
          group.instanceMatrix.needsUpdate = group.visible
        }
      }
    },
    destroy() {
      for (const byMaterial of groups.values()) {
        for (const group of byMaterial.values()) {
          group.removeFromParent()
          group.dispose()
        }
      }
      groups.clear()
      members.clear()
      for (const copy of copies.values()) copy.dispose()
      copies.clear()
      shadow.dispose()
    },
  }
}

export interface Fixtures {
  /** Takes over drawing the solid parts of `objects` (made by `Builder`), and no others. */
  build(objects: readonly Object3D[]): void
  /** Follows any that moved, lit up or were hidden (`setShown`): after the scene's matrices are worked out. */
  update(): void
  destroy(): void
}

const PLAIN = new Color(1, 1, 1)
const BRIGHT = new Color(LIT, LIT, LIT)

export function createFixtures(scene: Scene, materials: Materials): Fixtures {
  let batches: BatchedMesh[] = []
  const copies = new Map<Finish, Material>()
  const shadow = new MeshDepthMaterial()
  let parts: {
    mesh: Mesh
    batch: BatchedMesh
    id: number
    at: Matrix4
    lit: boolean
    shown: boolean
  }[] = []

  function clear(): void {
    for (const batch of batches) {
      batch.removeFromParent()
      batch.dispose()
    }
    batches = []
    parts = []
  }

  return {
    build(objects) {
      clear()
      const byFinish = new Map<Finish, Mesh[]>()
      for (const object of objects) {
        object.updateWorldMatrix(true, true)
        object.traverse((child) => {
          // (What's see-through or glowing casts no shadow, and is drawn in an order of its own.)
          if (!(child instanceof Mesh) || !child.castShadow || !child.userData.finish) return
          const finish = child.userData.finish as Finish
          const list = byFinish.get(finish)
          if (list) list.push(child)
          else byFinish.set(finish, [child])
        })
      }
      for (const [finish, meshes] of byFinish) {
        const vertices = meshes.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0)
        const corners = meshes.reduce((n, m) => n + (m.geometry.index?.count ?? 0), 0)
        let copy = copies.get(finish)
        if (!copy) copies.set(finish, (copy = copyFor(materials.get(finish))))
        const batch = new BatchedMesh(meshes.length, vertices, corners, copy)
        batch.customDepthMaterial = shadow
        batch.castShadow = batch.receiveShadow = true
        batch.frustumCulled = false
        batch.perObjectFrustumCulled = false
        batch.sortObjects = false
        for (const mesh of meshes) {
          const id = batch.addInstance(batch.addGeometry(mesh.geometry))
          batch.setMatrixAt(id, mesh.matrixWorld)
          batch.setColorAt(id, PLAIN)
          parts.push({ mesh, batch, id, at: mesh.matrixWorld.clone(), lit: false, shown: true })
          unsee(mesh)
        }
        scene.add(batch)
        batches.push(batch)
      }
    },
    update() {
      for (const part of parts) {
        const { mesh, batch, id, at } = part
        if (!at.equals(mesh.matrixWorld)) {
          at.copy(mesh.matrixWorld)
          batch.setMatrixAt(id, at)
        }
        const lit = mesh.userData.lit === true
        if (lit !== part.lit) {
          part.lit = lit
          batch.setColorAt(id, lit ? BRIGHT : PLAIN)
        }
        if (mesh.visible !== part.shown) {
          part.shown = mesh.visible
          batch.setVisibleAt(id, part.shown)
        }
      }
    },
    destroy() {
      clear()
      for (const copy of copies.values()) copy.dispose()
      copies.clear()
      shadow.dispose()
    },
  }
}
