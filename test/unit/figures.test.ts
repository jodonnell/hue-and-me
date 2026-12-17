import { InstancedMesh, MeshBasicMaterial, Scene } from 'three'
import { describe, expect, it } from 'vitest'
import { CUSTOMER_LOOKS } from '@/src/render/art/characters'
import { createCrowd } from '@/src/render/three/batching'
import { CUSTOMER_ROOM, createFigures, type FigureInput } from '@/src/render/three/characters'
import { MOODS } from '@/src/render/three/faces'
import type { Materials } from '@/src/render/three/materials'

/* The 3D people: everything a customer shows is made while the store loads, never in play. */

const made = new Map<string, MeshBasicMaterial>()
const materials: Materials = {
  get(finish) {
    const material = made.get(finish) ?? new MeshBasicMaterial({ vertexColors: true })
    made.set(finish, material)
    return material
  },
  destroy: () => {},
}

const standing: FigureInput = {
  x: 0,
  y: 0,
  heading: 0,
  pose: 'rest',
  moving: false,
  carrying: false,
  opacity: 1,
  deltaMs: 16,
  timeMs: 0,
  still: false,
}

describe('customers made ahead of play', () => {
  it('have every group they are drawn in made while loading, with room for a full store', () => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const figures = createFigures(materials, crowd)
    // The store draws the spares too small to see for a few frames as it loads.
    const spares = figures.spares()
    for (const spare of spares) scene.add(spare.group)
    const groups = () => new Set(scene.children.filter((c) => c instanceof InstancedMesh))
    scene.updateMatrixWorld()
    crowd.update()
    const loaded = groups()
    for (const spare of spares) spare.destroy()

    // Then a busy day: every look, every mood, blinking, the most of one mood there's room for.
    const crowded = Array.from({ length: CUSTOMER_ROOM }, (_, i) => {
      const figure = figures.customer(i % CUSTOMER_LOOKS.length)
      scene.add(figure.group)
      return figure
    })
    for (const mood of MOODS) {
      crowded.forEach((figure, i) =>
        figure.update({ ...standing, mood, face: i % 2 ? 'eyesShut' : null })
      )
      scene.updateMatrixWorld()
      crowd.update()
      const now = groups()
      expect([...now].filter((g) => !loaded.has(g)).map((g) => g.instanceMatrix.count)).toEqual([])
      expect(now.size).toBe(loaded.size)
    }
  })

  it('fade in with the mouth still their own colour, drawn alone', () => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const figure = createFigures(materials, crowd).customer(3)
    scene.add(figure.group)
    figure.update({ ...standing, mood: 'angry', opacity: 0.5 })
    const seeThrough = new Set<number>()
    figure.group.traverse((child) => {
      const material = (child as { material?: MeshBasicMaterial }).material
      if (material) {
        expect(material.transparent).toBe(true)
        seeThrough.add(material.color.getHex())
      }
    })
    // The skin's own, and the mouth's darker shade of it.
    expect(seeThrough.size).toBe(2)
  })
})
