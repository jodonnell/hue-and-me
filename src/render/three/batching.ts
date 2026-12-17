import {
  BatchedMesh,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Scene,
} from 'three'
import type { Finish, Materials } from './materials'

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

/** How one of a crowd is drawn, besides its shape and material. */
export interface CrowdLook {
  /**
   * Its own colour, multiplying its material's, followed as it changes: a shape always drawn with
   * one, or always without.
   */
  tint?: Color
  /** Whether it casts a shadow (default yes). */
  shadow?: boolean
}

export interface Crowd {
  /**
   * Draws `mesh` with the others of its shape from now on, for as long as it's in the scene, in
   * the order its `renderOrder` says.
   */
  add(mesh: Mesh, look?: CrowdLook): void
  /**
   * Makes the group `mesh`'s shape and material are drawn in now, with room for `room` of them, so
   * nothing has to be made (or made bigger) in the middle of play. `mesh` itself isn't drawn.
   */
  reserve(mesh: Mesh, look: CrowdLook, room: number): void
  /** Draws it by itself again. */
  remove(mesh: Mesh): void
  /** Copies where everyone is: after the scene's matrices are worked out, before it's drawn. */
  update(): void
  destroy(): void
}

export function createCrowd(scene: Scene): Crowd {
  const members = new Map<Mesh, CrowdLook>()
  const groups = new Map<BufferGeometry, Map<Material, InstancedMesh>>()
  const copies = new Map<Material, Material>()
  // (Shadows have a material of their own, shared by everything unless told otherwise.)
  const shadow = new MeshDepthMaterial()

  /** The group `mesh` is drawn in, with room for one more (or for `need` in all). */
  function groupFor(mesh: Mesh, look: CrowdLook, need = 0): InstancedMesh {
    const { geometry } = mesh
    const material = mesh.material as Material
    let byMaterial = groups.get(geometry)
    if (!byMaterial) groups.set(geometry, (byMaterial = new Map()))
    const old = byMaterial.get(material)
    const size = old?.instanceMatrix.count ?? 0
    if (old && old.count < size && need <= size) return old
    let copy = copies.get(material)
    if (!copy) copies.set(material, (copy = copyFor(material)))
    const room = Math.max(need, old ? old.count * 2 : 8)
    const made = new InstancedMesh(geometry, copy, room)
    made.customDepthMaterial = shadow
    made.count = 0
    made.castShadow = look.shadow ?? true
    made.receiveShadow = true
    made.renderOrder = mesh.renderOrder
    // (Made with its colours, so its shader never changes.)
    if (look.tint) made.instanceColor = new InstancedBufferAttribute(new Float32Array(room * 3), 3)
    // Its own bounds would have to be worked out anew every frame.
    made.frustumCulled = false
    if (old) {
      made.instanceMatrix.array.set(old.instanceMatrix.array)
      if (old.instanceColor) made.instanceColor?.array.set(old.instanceColor.array)
      made.count = old.count
      old.removeFromParent()
      old.dispose()
    }
    scene.add(made)
    byMaterial.set(material, made)
    return made
  }

  return {
    add(mesh, look = {}) {
      members.set(mesh, look)
      unsee(mesh)
    },
    reserve(mesh, look, room) {
      const group = groupFor(mesh, look, room)
      group.visible = group.count > 0
    },
    remove(mesh) {
      members.delete(mesh)
      mesh.layers.set(0)
    },
    update() {
      for (const byMaterial of groups.values()) {
        for (const group of byMaterial.values()) group.count = 0
      }
      for (const [mesh, look] of members) {
        if (!shown(mesh)) continue
        const group = groupFor(mesh, look)
        if (look.tint) group.setColorAt(group.count, look.tint)
        group.setMatrixAt(group.count++, mesh.matrixWorld)
      }
      for (const byMaterial of groups.values()) {
        for (const group of byMaterial.values()) {
          group.visible = group.count > 0
          group.instanceMatrix.needsUpdate = group.visible
          if (group.instanceColor) group.instanceColor.needsUpdate = group.visible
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
  /** Follows any that moved or were hidden (`setShown`): after the scene's matrices are worked out. */
  update(): void
  destroy(): void
}

export function createFixtures(scene: Scene, materials: Materials): Fixtures {
  let batches: BatchedMesh[] = []
  const copies = new Map<Finish, Material>()
  const shadow = new MeshDepthMaterial()
  let parts: {
    mesh: Mesh
    batch: BatchedMesh
    id: number
    at: Matrix4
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
          parts.push({ mesh, batch, id, at: mesh.matrixWorld.clone(), shown: true })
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
