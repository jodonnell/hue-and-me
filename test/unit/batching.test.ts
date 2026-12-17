import {
  BatchedMesh,
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Scene,
} from 'three'
import { describe, expect, it } from 'vitest'
import { createCrowd, createFixtures } from '@/src/render/three/batching'
import { Builder, setShown } from '@/src/render/three/builder'
import type { Materials } from '@/src/render/three/materials'

/* Drawing many objects in a few goes: everything's there, where it should be, and once. */

const made = new Map<string, MeshBasicMaterial>()
const materials: Materials = {
  get(finish, lit = false) {
    const key = `${finish}/${lit}`
    const material = made.get(key) ?? new MeshBasicMaterial()
    made.set(key, material)
    return material
  },
  destroy: () => {},
}

describe('a crowd', () => {
  const setUp = (n: number) => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const shape = new BoxGeometry()
    const meshes = Array.from({ length: n }, (_, i) => {
      const holder = new Group()
      holder.position.x = i
      const mesh = new Mesh(shape, materials.get('matte'))
      holder.add(mesh)
      scene.add(holder)
      crowd.add(mesh)
      return mesh
    })
    /** Where each is drawn, along x. */
    const drawn = () => {
      scene.updateMatrixWorld()
      crowd.update()
      const at = new Matrix4()
      return scene.children.flatMap((child) => {
        if (!(child instanceof InstancedMesh) || !child.visible) return []
        return Array.from({ length: child.count }, (_, i) => {
          child.getMatrixAt(i, at)
          return at.elements[12]
        })
      })
    }
    return { scene, crowd, meshes, drawn }
  }

  it('never shares its material with what is drawn alone, which would redo its shader every frame', () => {
    const { scene, drawn } = setUp(2)
    const own = materials.get('matte')
    own.customProgramCacheKey = () => 'special'
    drawn()
    const groups = scene.children.filter((child) => child instanceof InstancedMesh)
    expect(groups).toHaveLength(1)
    expect(groups[0].material).not.toBe(own)
    expect((groups[0].material as MeshBasicMaterial).customProgramCacheKey()).toBe('special')
    expect(groups[0].customDepthMaterial).toBeDefined()
  })

  it('draws everyone once, however many, and follows them', () => {
    const { meshes, drawn } = setUp(50)
    expect(drawn()).toEqual(meshes.map((_, i) => i))
    meshes[3].parent!.position.x = 99
    expect(drawn()[3]).toBe(99)
    expect(drawn()).toHaveLength(50)
  })

  it('leaves out whoever is hidden, gone, or drawn alone again', () => {
    const { meshes, crowd, drawn } = setUp(4)
    meshes[0].parent!.visible = false
    meshes[1].parent!.removeFromParent()
    crowd.remove(meshes[2])
    expect(drawn()).toEqual([3])
    expect(meshes[2].layers.isEnabled(0)).toBe(true)
    meshes[0].parent!.visible = true
    expect(drawn()).toEqual([0, 3])
  })

  it('gives each its own colour, kept as the group grows, in one draw', () => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const shape = new BoxGeometry()
    const material = materials.get('paint')
    const tints = Array.from({ length: 12 }, (_, i) => new Color(i / 12, 0, 1))
    for (const tint of tints) {
      const mesh = new Mesh(shape, material)
      mesh.renderOrder = 10
      scene.add(mesh)
      crowd.add(mesh, { tint, shadow: false })
    }
    tints[0].setRGB(0, 1, 0)
    scene.updateMatrixWorld()
    crowd.update()
    const groups = scene.children.filter((c) => c instanceof InstancedMesh && c.visible)
    expect(groups).toHaveLength(1)
    const [group] = groups as InstancedMesh[]
    expect(group.count).toBe(12)
    expect(group.renderOrder).toBe(10)
    expect(group.castShadow).toBe(false)
    const color = new Color()
    group.getColorAt(0, color)
    expect(color.toArray()).toEqual([0, 1, 0])
    group.getColorAt(11, color)
    expect(color.r).toBeCloseTo(11 / 12)
  })

  it('makes a group ahead of time, with room enough that it never has to be made again in play', () => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const shape = new BoxGeometry()
    const material = materials.get('matte')
    crowd.reserve(new Mesh(shape, material), { tint: new Color(), shadow: false }, 30)
    const made = scene.children.filter((c) => c instanceof InstancedMesh)
    expect(made).toHaveLength(1)
    const [group] = made as InstancedMesh[]
    expect(group.instanceMatrix.count).toBeGreaterThanOrEqual(30)
    expect(group.instanceColor).not.toBeNull()
    expect(group.castShadow).toBe(false)
    // Nobody in it yet: nothing drawn.
    expect(group.visible).toBe(false)
    for (let i = 0; i < 30; i++) {
      const mesh = new Mesh(shape, material)
      scene.add(mesh)
      crowd.add(mesh, { tint: new Color(1, 0, 0), shadow: false })
    }
    scene.updateMatrixWorld()
    crowd.update()
    expect(scene.children.filter((c) => c instanceof InstancedMesh)).toEqual([group])
    expect(group.count).toBe(30)
    expect(group.visible).toBe(true)
  })
})

describe('fixtures', () => {
  const setUp = () => {
    const scene = new Scene()
    const station = new Builder()
      .box({ u0: 0, u1: 1, v0: 0, v1: 1, h: 20 }, { color: 0xff0000 })
      .box({ u0: 0, u1: 1, v0: 0, v1: 1, h: 20 }, { color: 0xffffff, finish: 'glass' })
      .build(materials)
    scene.add(station)
    const fixtures = createFixtures(scene, materials)
    fixtures.build([station])
    const batches = () => scene.children.filter((c) => c instanceof BatchedMesh)
    const update = () => {
      scene.updateMatrixWorld()
      fixtures.update()
    }
    return { station, fixtures, batches, update }
  }

  it('follow a station as it shakes', () => {
    const { station, batches, update } = setUp()
    const [batch] = batches()
    station.position.x = 2
    update()
    expect(batch.getMatrixAt(0, new Matrix4()).elements[12]).toBe(2)
  })

  it('hide what is hidden, and show it again (the gauges in high contrast)', () => {
    const { station, batches, update } = setUp()
    const [batch] = batches()
    update()
    expect(batch.getVisibleAt(0)).toBe(true)
    setShown(station, false)
    update()
    expect(batch.getVisibleAt(0)).toBe(false)
    setShown(station, true)
    update()
    expect(batch.getVisibleAt(0)).toBe(true)
  })

  it('take only what is solid, and make way for a new store', () => {
    const { station, fixtures, batches } = setUp()
    const solid = station.children.filter((c) => !c.layers.isEnabled(0))
    expect(solid.map((c) => c.userData.finish)).toEqual(['matte'])
    expect(batches()).toHaveLength(1)
    fixtures.build([])
    expect(batches()).toHaveLength(0)
  })
})
