import { InstancedMesh, Material, MeshBasicMaterial, Scene, type Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { CUSTOMER_LOOKS } from '@/src/render/looks'
import { createCrowd } from '@/src/render/three/batching'
import {
  CARRIED_ROOM,
  CUSTOMER_ROOM,
  DOG_ROOM,
  createFigures,
  type FigureInput,
} from '@/src/render/three/characters'
import { dressOf, type Dress } from '@/src/render/three/outfits'
import { WEATHERS } from '@/src/render/three/weather'
import { CARRY } from '@/src/render/three/acting'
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

/** A dog sat still. */
const still = {
  x: 0,
  y: 0,
  heading: 0,
  moved: 0,
  sit: 1,
  wag: 0,
  opacity: 1,
  deltaMs: 16,
  still: false,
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

    // Then a busy day in each weather: every look, every mood, blinking, the most of one mood
    // there's room for, dressed for the day, with every dog there's room for.
    for (const weather of [...WEATHERS, null]) {
      const crowded = Array.from({ length: CUSTOMER_ROOM }, (_, i) => {
        const look = i % CUSTOMER_LOOKS.length
        const dress = dressOf(`customer-${i + 1}`, look, { seed: 1, weather, sunny: true })
        const figure = figures.customer(look, dress)
        scene.add(figure.group)
        return figure
      })
      const dogs = Array.from({ length: DOG_ROOM }, (_, i) => {
        const dog = figures.dog(0x8a5a32 + i)
        scene.add(dog.group)
        dog.update({ ...still, sit: i % 2, wag: 0.3 })
        return dog
      })
      for (const mood of MOODS) {
        crowded.forEach((figure, i) =>
          figure.update({ ...standing, mood, face: i % 2 ? 'eyesShut' : null })
        )
        scene.updateMatrixWorld()
        crowd.update()
        const now = groups()
        expect([...now].filter((g) => !loaded.has(g)).map((g) => g.instanceMatrix.count)).toEqual(
          []
        )
        expect(now.size).toBe(loaded.size)
      }
      for (const figure of [...crowded, ...dogs]) figure.destroy()
    }
  })

  it('wear every piece, between the spares drawn while loading', () => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const figures = createFigures(materials, crowd)
    const spares = figures.spares()
    for (const spare of spares) scene.add(spare.group)
    scene.updateMatrixWorld()
    crowd.update()
    const shown = (g: Object3D) => g instanceof InstancedMesh && g.count > 0
    const drawnThen = new Set(scene.children.filter(shown))
    for (const spare of spares) spare.destroy()
    // Everything a customer or a dog can be drawn with, worn by a full store.
    const everything: Dress = {
      build: { tall: 1.05, wide: 0.94 },
      outfit: {
        hair: 'ponytail',
        hat: 'woolly',
        hatColor: 1,
        top: 'raincoat',
        topColor: 2,
        scarf: 3,
        umbrella: 4,
        sunglasses: true,
      },
      dog: null,
    }
    const dressed = [...Array(CUSTOMER_ROOM)].map((_, i) => {
      const id = `customer-${i}`
      const dress =
        i === 0 ? everything : dressOf(id, i, { seed: 1, weather: WEATHERS[i % 6], sunny: true })
      const figure = figures.customer(i % CUSTOMER_LOOKS.length, dress)
      scene.add(figure.group)
      figure.update({ ...standing, carry: i < CARRIED_ROOM ? [0x123456] : null })
      return figure
    })
    const dog = figures.dog(0x8a5a32)
    scene.add(dog.group)
    dog.update(still)
    scene.updateMatrixWorld()
    crowd.update()
    expect(scene.children.filter((g) => shown(g) && !drawnThen.has(g))).toEqual([])
    for (const figure of [...dressed, dog]) figure.destroy()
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

  it('carry paint out in groups made while loading, and leave nothing when they go', () => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const figures = createFigures(materials, crowd)
    const spares = figures.spares()
    for (const spare of spares) scene.add(spare.group)
    const groups = () => new Set(scene.children.filter((c) => c instanceof InstancedMesh))
    scene.updateMatrixWorld()
    crowd.update()
    const loaded = groups()
    for (const spare of spares) spare.destroy()
    // As many as there's room for, each with a full load, walking out bouncily.
    const leaving = Array.from({ length: CARRIED_ROOM / CARRY.most }, (_, i) => {
      const figure = figures.customer(i)
      scene.add(figure.group)
      figure.update({
        ...standing,
        moving: true,
        gait: 'bouncy',
        carry: [0xff0000, 0x00ff00, 0x0000ff, 0xffff00],
      })
      expect(figure.cansHeld()).toEqual({ left: 2, right: 2 })
      return figure
    })
    scene.updateMatrixWorld()
    crowd.update()
    expect([...groups()].filter((g) => !loaded.has(g))).toEqual([])
    const drawn = (shown: Set<InstancedMesh>) => [...shown].reduce((n, g) => n + g.count, 0)
    const busy = drawn(groups() as Set<InstancedMesh>)
    for (const figure of leaving) figure.destroy()
    scene.updateMatrixWorld()
    crowd.update()
    expect(drawn(groups() as Set<InstancedMesh>)).toBeLessThan(busy)
    expect([...groups()].every((g) => (g as InstancedMesh).count === 0)).toBe(true)
  })

  it('fade out with the paint they carry, its dabs still their own colours', () => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const figure = createFigures(materials, crowd).customer(1)
    scene.add(figure.group)
    figure.update({ ...standing, carry: [0x123456, 0xabcdef], opacity: 0.4 })
    const colors = new Set<number>()
    figure.group.traverse((child) => {
      const material = (child as { material?: MeshBasicMaterial }).material
      if (material && child.visible && child.parent?.visible !== false) {
        expect(material.transparent).toBe(true)
        expect(material.opacity).toBeCloseTo(0.4)
        colors.add(material.color.getHex())
      }
    })
    expect(colors.has(0x123456)).toBe(true)
    expect(colors.has(0xabcdef)).toBe(true)
  })

  it('fade out with paint in hand in see-through materials drawn while loading, never thrown away', () => {
    const scene = new Scene()
    const crowd = createCrowd(scene)
    const figures = createFigures(materials, crowd)
    const drawn = (group: Object3D) => {
      const found = new Set<Material>()
      group.traverse((child) => {
        const { material } = child as { material?: Material }
        if (material && child.visible && child.parent?.visible !== false) found.add(material)
      })
      return found
    }
    const spares = figures.spares()
    const loaded = new Set(spares.flatMap((spare) => [...drawn(spare.group)]))
    let thrownAway = 0
    for (const material of loaded) material.addEventListener('dispose', () => thrownAway++)
    for (const spare of spares) spare.destroy()

    // Customers going out with their paint, fading at the door, one after another. (Two at once
    // would need more copies, made then: alike, they're drawn with the same shaders.)
    for (let i = 0; i < 3; i++) {
      const going = [figures.customer(i)]
      for (const figure of going) {
        scene.add(figure.group)
        figure.update({ ...standing, moving: true, carry: [0x123456, 0x654321], opacity: 0.5 })
        const used = [...drawn(figure.group)].filter((m) => m.transparent && m.opacity < 1)
        expect(used.length).toBeGreaterThan(0)
        expect(used.filter((m) => !loaded.has(m))).toEqual([])
      }
      for (const figure of going) figure.destroy()
    }
    expect(thrownAway).toBe(0)
  })
})
