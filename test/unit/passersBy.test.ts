// @vitest-environment node
import { Mesh, MeshBasicMaterial, Scene, Vector3, type Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  createStoreLayout,
  withExpansions,
  withMachines,
  type StoreLayout,
} from '@/src/sim'
import { CUSTOMER_LOOKS } from '@/src/render/looks'
import { createCrowd } from '@/src/render/three/batching'
import { createFigures, type PasserFigure } from '@/src/render/three/characters'
import { BEYOND, TREE } from '@/src/render/three/neighbourhood'
import { BUILD_RANGE } from '@/src/render/three/outfits'
import {
  PASSERS,
  PASSER_CLOTH,
  PASSER_KNITS,
  PASSER_TROUSERS,
  PASSER_UMBRELLAS,
  newPassers,
  passerLook,
  passersAt,
  type PasserLook,
} from '@/src/render/three/passersBy'
import type { Materials } from '@/src/render/three/materials'
import { SEASONS } from '@/src/render/three/seasons'
import { HEAD, OPEN_UMBRELLA } from '@/src/render/three/wear'
import { STREET } from '@/src/render/three/surroundings'
import { headingOf, rise } from '@/src/render/three/space'
import { WEATHERS } from '@/src/render/three/weather'

/* Passers-by on the far pavement (7.4 of the characters plan). */

const home = createStoreLayout(CONFIG.store)
const layouts: StoreLayout[] = [
  ...Array.from({ length: CONFIG.expansions.length + 1 }, (_, n) => withExpansions(home, n)),
  withMachines(withExpansions(home, CONFIG.expansions.length), ['advancedMixer', 'dualShaker'])
    .layout,
]

interface Walk {
  times: number[]
  xs: number[]
  ys: Set<number>
  aheads: Set<number>
}

/** Every walk over `hours` of game time, sampled every `stepMs`, by its key. */
function walks(seed: number, layout: StoreLayout, hours: number, stepMs = 100) {
  const out = newPassers()
  const seen = new Map<number, Walk>()
  let most = 0
  let inFront = 0
  let samples = 0
  for (let ms = 0; ms < hours * 3_600_000; ms += stepMs) {
    const count = passersAt(ms, seed, layout.width, layout.height, out)
    most = Math.max(most, count)
    samples++
    let here = false
    for (let i = 0; i < count; i++) {
      const p = out[i]
      if (p.x > -2 && p.x < layout.width + 2) here = true
      let walk = seen.get(p.key)
      if (!walk) seen.set(p.key, (walk = { times: [], xs: [], ys: new Set(), aheads: new Set() }))
      walk.times.push(ms)
      walk.xs.push(p.x)
      walk.ys.add(p.y)
      walk.aheads.add(p.ahead)
    }
    if (here) inFront++
  }
  return { seen, most, share: inFront / samples }
}

/** Relative luminance of a colour (0..1). */
function luminance(color: number): number {
  const channel = (shift: number) => {
    const c = ((color >> shift) & 0xff) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
}

describe('who walks past, and when', () => {
  it('is never more than a few at once, now and then, and the same on both screens', () => {
    const { seen, most, share } = walks(7, home, 3)
    expect(most).toBeLessThanOrEqual(PASSERS.most)
    expect(most).toBeGreaterThan(0)
    // Now and then: someone is in front of the store some of the time, never most of it.
    expect(share).toBeGreaterThan(0.04)
    expect(share).toBeLessThan(0.4)
    expect(seen.size).toBeGreaterThan(50)
    // Both screens work it out from the game's time and seed alone.
    const a = newPassers()
    const b = newPassers()
    for (let ms = 0; ms < 600_000; ms += 777) {
      const n = passersAt(ms, 7, home.width, home.height, a)
      expect(passersAt(ms, 7, home.width, home.height, b)).toBe(n)
      expect(b.slice(0, n)).toEqual(a.slice(0, n))
    }
  })

  it('differs from one game to the next', () => {
    const keys = (seed: number) => {
      const out = newPassers()
      const found: string[] = []
      for (let ms = 0; ms < 3_600_000; ms += 5000) {
        const n = passersAt(ms, seed, home.width, home.height, out)
        found.push(
          out
            .slice(0, n)
            .map((p) => `${p.key}@${p.x.toFixed(1)}`)
            .join()
        )
      }
      return found.join('|')
    }
    expect(keys(7)).not.toBe(keys(8))
  })

  it('walks straight along the far pavement at a steady stroll, never turning', () => {
    for (const layout of layouts) {
      const { seen } = walks(11, layout, 1)
      for (const walk of seen.values()) {
        // Never turning: one way along the street, in one lane.
        expect(walk.aheads.size).toBe(1)
        expect(walk.ys.size).toBe(1)
        const [ahead] = walk.aheads
        const [y] = walk.ys
        const across = y - layout.height
        expect(across).toBeCloseTo(ahead > 0 ? PASSERS.lanes.east : PASSERS.lanes.west, 9)
        // A steady stroll, slower than customers walk.
        for (let i = 1; i < walk.xs.length; i++) {
          const speed =
            ((walk.xs[i] - walk.xs[i - 1]) * ahead * 1000) / (walk.times[i] - walk.times[i - 1])
          expect(speed).toBeGreaterThanOrEqual(PASSERS.speed[0] - 1e-6)
          expect(speed).toBeLessThanOrEqual(PASSERS.speed[1] + 1e-6)
          expect(speed).toBeLessThan(CONFIG.customers.walkSpeed)
        }
      }
    }
  })

  it('comes and goes past the edge of any view, for every store size', () => {
    for (const layout of layouts) {
      const { seen } = walks(5, layout, 1)
      for (const walk of seen.values()) {
        const [ahead] = walk.aheads
        const first = walk.xs[0] * ahead
        const last = walk.xs.at(-1)! * ahead
        // (Seen first and last within a sample's walk of its ends, unless cut off by the hour.)
        const west = -BEYOND
        const east = layout.width + BEYOND
        if (walk.times[0] > 0)
          expect(ahead > 0 ? walk.xs[0] : -walk.xs[0]).toBeLessThan(ahead > 0 ? west : -east)
        if (walk.times.at(-1)! < 3_599_000) expect(last).toBeGreaterThan(ahead > 0 ? east : -west)
        expect(first).toBeLessThan(last)
      }
    }
  })

  it('keeps to the far pavement: clear of the store, its door, the road, the lamps and the trees', () => {
    // An umbrella goes over the trunks.
    expect(OPEN_UMBRELLA.rim).toBeGreaterThan(TREE.trunk.height)
    for (const lane of [PASSERS.lanes.east, PASSERS.lanes.west]) {
      // Past the road, the lamp posts and the trees' pits (half a tile round them).
      expect(lane).toBeGreaterThan(STREET.road + 1)
      expect(lane - 0.3).toBeGreaterThan(STREET.lamps)
      expect(lane - 0.25).toBeGreaterThan(STREET.trees + 0.46)
      // Short of where the shops' roofs begin on screen, so nothing covers them.
      expect(lane).toBeLessThan(STREET.shops)
    }
  })
})

describe('how passers-by look', () => {
  const looks = (weather: (typeof WEATHERS)[number], season: (typeof SEASONS)[number]) =>
    Array.from({ length: 400 }, (_, key) => passerLook(key, 3, season, weather))
  const share = (all: PasserLook[], test: (l: PasserLook) => boolean) =>
    all.filter(test).length / all.length

  it('puts umbrellas up in the rain, and only then', () => {
    for (const season of SEASONS) {
      for (const weather of WEATHERS) {
        const all = looks(weather, season)
        const up = share(all, (l) => l.umbrella !== null)
        if (weather === 'rain' || weather === 'storm') expect(up).toBeGreaterThan(0.7)
        else expect(up).toBe(0)
      }
    }
  })

  it('dresses for the season: woolly hats and scarves for the cold, more jackets in winter', () => {
    for (const weather of WEATHERS) {
      for (const season of SEASONS) {
        const all = looks(weather, season)
        const cold = weather === 'snow' || weather === 'snowstorm' || season === 'winter'
        if (!cold) expect(share(all, (l) => l.hat === 'woolly')).toBe(0)
        if (!cold && season !== 'autumn') expect(share(all, (l) => l.scarf !== null)).toBe(0)
        if (weather !== 'clear' || (season !== 'spring' && season !== 'summer'))
          expect(share(all, (l) => l.sunglasses)).toBe(0)
      }
      const coats = (season: (typeof SEASONS)[number]) =>
        share(looks('clear', season), (l) => l.top === 'jacket')
      expect(coats('winter')).toBeGreaterThan(coats('summer') + 0.4)
    }
    expect(share(looks('snow', 'winter'), (l) => l.hat === 'woolly')).toBeGreaterThan(0.5)
    // A winter storm is a snowstorm: wrapped up, and no umbrellas.
    const storm = looks('snowstorm', 'winter')
    expect(share(storm, (l) => l.hat === 'woolly')).toBeGreaterThan(0.5)
    expect(share(storm, (l) => l.scarf !== null)).toBeGreaterThan(0.5)
    expect(share(storm, (l) => l.umbrella !== null)).toBe(0)
  })

  it('is plainer and darker than any customer, and the same for one key', () => {
    const darkest = Math.min(...CUSTOMER_LOOKS.map((l) => luminance(l.shirt)))
    for (const color of [...PASSER_CLOTH, ...PASSER_TROUSERS, ...PASSER_KNITS, ...PASSER_UMBRELLAS])
      expect(luminance(color)).toBeLessThan(darkest)
    for (const l of looks('rain', 'autumn')) {
      expect(Math.abs(l.build.tall - 1)).toBeLessThanOrEqual(BUILD_RANGE.tall)
      expect(Math.abs(l.build.wide - 1)).toBeLessThanOrEqual(BUILD_RANGE.wide)
    }
    expect(passerLook(42, 3, 'spring', 'rain')).toEqual(passerLook(42, 3, 'spring', 'rain'))
  })
})

describe('a passer-by drawn', () => {
  const made = new Map<string, MeshBasicMaterial>()
  const materials: Materials = {
    get(finish) {
      const material = made.get(finish) ?? new MeshBasicMaterial({ vertexColors: true })
      made.set(finish, material)
      return material
    },
    destroy: () => {},
  }
  const meshes = (o: Object3D) => {
    const all: Mesh[] = []
    o.traverse((m) => {
      if (m instanceof Mesh) all.push(m)
    })
    return all
  }
  const shown = (o: Object3D | null) => {
    for (; o; o = o.parent) if (!o.visible) return false
    return true
  }
  const rainy: PasserLook = { ...passerLook(1, 1, 'autumn', 'rain'), umbrella: 0x2f3a55 }

  function walking(ahead: 1 | -1): { passer: PasserFigure; scene: Scene } {
    const scene = new Scene()
    const passer = createFigures(materials, createCrowd(scene)).passerBy()
    scene.add(passer.group)
    passer.dress(rainy)
    for (let i = 0; i < 20; i++) {
      passer.update({
        x: i * 0.03 * ahead,
        y: 20,
        heading: headingOf(ahead, 0),
        moved: 0.03,
        deltaMs: 16,
      })
    }
    scene.updateMatrixWorld(true)
    return { passer, scene }
  }

  it('is made with all it might wear, and dressing only shows and hides it', () => {
    const scene = new Scene()
    const passer = createFigures(materials, createCrowd(scene)).passerBy()
    const count = meshes(passer.group).length
    for (const season of SEASONS) {
      for (const weather of WEATHERS) passer.dress(passerLook(9, 2, season, weather))
    }
    expect(meshes(passer.group).length).toBe(count)
  })

  it('holds an umbrella up over the head, in the hand further from the camera', () => {
    for (const ahead of [1, -1] as const) {
      const { passer } = walking(ahead)
      const parts = meshes(passer.group).filter((m) => shown(m))
      const tops = parts.map((m) => {
        m.geometry.computeBoundingBox()
        return m.geometry.boundingBox!.max.y
      })
      const canopy = parts[tops.indexOf(Math.max(...tops))]
      const box = canopy.geometry.boundingBox!.clone().applyMatrix4(canopy.matrixWorld)
      const middle = passer.group.position
      // Over the head and any hat, and wide enough to cover it.
      expect(box.max.y).toBeGreaterThan(rise(OPEN_UMBRELLA.rim))
      expect(box.max.x - box.min.x).toBeGreaterThan(HEAD.r * 2.5)
      // Its stick's foot (the hand) is on the side away from the camera (north, as it looks from the
      // south-east).
      const hand = new Vector3()
      let lowest = Infinity
      const at = canopy.geometry.getAttribute('position')
      for (let i = 0; i < at.count; i++) {
        const p = new Vector3().fromBufferAttribute(at, i).applyMatrix4(canopy.matrixWorld)
        if (p.y < lowest) {
          lowest = p.y
          hand.copy(p)
        }
      }
      expect(hand.z).toBeLessThan(middle.z - 0.1)
    }
  })

  it('faces along the street, never towards the store', () => {
    for (const ahead of [1, -1] as const) {
      const { passer } = walking(ahead)
      expect(Math.abs(Math.sin(passer.group.rotation.y))).toBeCloseTo(1, 5)
    }
  })
})
