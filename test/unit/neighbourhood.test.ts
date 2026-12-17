// @vitest-environment node
import {
  BufferGeometry,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Object3D,
} from 'three'
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  createGame,
  createStoreLayout,
  openTicks,
  secondsToTicks,
  tileAt,
  withExpansions,
  withMachines,
  type DayPhase,
  type StoreLayout,
} from '@/src/sim'
import { TILE_WIDTH, worldToScreen } from '@/src/render/iso'
import { entranceDoorways } from '@/src/render/storeDecor'
import type { Materials } from '@/src/render/three/materials'
import {
  BEYOND,
  GLOOM,
  TREE_EVERY,
  WINDOW_FADE_MS,
  coverOf,
  eveningOf,
  planShops,
  planTrees,
  windowGlow,
  windowLit,
  windowThreshold,
} from '@/src/render/three/neighbourhood'
import { LEAVES, SEASONS, SEASON_DAYS, seasonOn } from '@/src/render/three/seasons'
import { createShopfronts } from '@/src/render/three/shopfronts'
import { RISE_PX } from '@/src/render/three/space'
import { GROUND_DEPTH, STREET } from '@/src/render/three/surroundings'
import { createTrees } from '@/src/render/three/trees'
import { WEATHERS, WEATHER_LOOKS, weatherOn } from '@/src/render/three/weather'

/* Across the street from the 3D store: shops, trees and the seasons (stage 7 of the characters plan). */

const home = createStoreLayout(CONFIG.store)
/** The starting store, each expansion bought in turn, and the busiest store there is. */
const layouts: StoreLayout[] = [
  ...Array.from({ length: CONFIG.expansions.length + 1 }, (_, n) => withExpansions(home, n)),
  withMachines(withExpansions(home, CONFIG.expansions.length), [
    'advancedMixer',
    'dualShaker',
    'worktable',
  ]).layout,
]

/** Materials that are only plain ones, for building shapes without a graphics card. */
const plain: Materials = { get: () => new MeshStandardMaterial(), destroy() {} }

/** Every corner of every shape shown in `object`, where it is in the store (not the windows'). */
function corners(object: Object3D): Vector3[] {
  object.updateMatrixWorld(true)
  const points: Vector3[] = []
  object.traverse((child) => {
    if (!(child instanceof Mesh) || !(child.geometry instanceof BufferGeometry)) return
    if (child instanceof InstancedMesh || !child.visible) return
    const position = child.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      points.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld))
    }
  })
  return points
}

/** Where a point of the store (three.js space, tiles) is on screen, in world pixels. */
const onScreen = (p: Vector3) => worldToScreen(p.x, p.z, p.y * RISE_PX)

/** The lowest point on screen of the store and its doorstep in each tile's column. */
function storeBottoms(layout: StoreLayout) {
  const tiles: [number, number][] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const kind = tileAt(layout, x, y)?.kind
      if (kind && kind !== 'void') tiles.push([x, y])
    }
  }
  for (const door of entranceDoorways(layout)) {
    for (let x = door.x; x < door.x + door.width; x++) tiles.push([x, door.y + 1])
  }
  return tiles.map(([x, y]) => ({
    x0: worldToScreen(x, y + 1).x,
    x1: worldToScreen(x + 1, y).x,
    bottom: worldToScreen(x + 1, y + 1, GROUND_DEPTH * RISE_PX).y,
  }))
}

describe('the seasons', () => {
  it('go round blossom, green, orange and bare, a few days each, from the first day', () => {
    const days = Array.from({ length: 4 * SEASON_DAYS * 2 }, (_, i) => seasonOn(i + 1))
    expect(days.slice(0, SEASON_DAYS)).toEqual(Array(SEASON_DAYS).fill('spring'))
    const order = days.filter((season, i) => season !== days[i - 1])
    expect(order).toEqual([...SEASONS, ...SEASONS])
    expect(SEASON_DAYS).toBeGreaterThanOrEqual(3)
    expect(SEASON_DAYS).toBeLessThanOrEqual(6)
    expect(LEAVES.winter).toBeNull()
    for (const season of ['spring', 'summer', 'autumn'] as const)
      expect(LEAVES[season]).not.toBeNull()
  })

  it('bring snow only in winter, which has no rain, and the same for both players', () => {
    let snowy = 0
    let snowstorms = 0
    for (let day = 2; day < 3000; day++) {
      const seed = day % 37
      const weather = weatherOn(seed, day)
      expect(weatherOn(seed, day)).toBe(weather)
      // Winter's storms are snowstorms: no rain at all, so no umbrellas under the bare trees.
      if (seasonOn(day) === 'winter') {
        expect(weather).not.toBe('rain')
        expect(weather).not.toBe('storm')
        expect(WEATHER_LOOKS[weather].rain).toBe(0)
      } else {
        expect(weather).not.toBe('snow')
        expect(weather).not.toBe('snowstorm')
        expect(WEATHER_LOOKS[weather].snow).toBe(0)
      }
      if (weather === 'snow') snowy++
      if (weather === 'snowstorm') snowstorms++
    }
    // About a fifth of winter's days, and a snowstorm about one in fourteen.
    expect(snowy / 3000).toBeGreaterThan(0.04)
    expect(snowy / 3000).toBeLessThan(0.08)
    expect(snowstorms / 3000).toBeGreaterThan(0.01)
    expect(snowstorms / 3000).toBeLessThan(0.03)
  })

  it('make a snowstorm a storm in snow: wind, lightning, snow and no rain', () => {
    const look = WEATHER_LOOKS.snowstorm
    expect(look).toMatchObject({ rain: 0, wet: 0, snow: 1, white: 1, wind: 1, storm: 1 })
    expect(look.sun).toBeLessThanOrEqual(WEATHER_LOOKS.snow.sun)
  })

  it('give any season its own weather when one is shown in place of the day’s', () => {
    const winter = Array.from({ length: 400 }, (_, i) => weatherOn(5, i + 2, 'winter'))
    expect(winter).toContain('snow')
    expect(winter).toContain('snowstorm')
    expect(winter).not.toContain('rain')
    expect(winter).not.toContain('storm')
    const summer = Array.from({ length: 400 }, (_, i) => weatherOn(5, i + 2, 'summer'))
    expect(summer).toContain('storm')
    expect(summer).not.toContain('snowstorm')
  })
})

describe('the trees along the far pavement', () => {
  it('never reach the store or its doorstep on screen, in any store', () => {
    for (const layout of layouts) {
      const trees = createTrees(layout, plain)
      const bottoms = storeBottoms(layout)
      for (const season of SEASONS) {
        trees.setSeason(season)
        // (The crown, or bare branches in winter.) Judged once: an `expect` for each would be slow.
        let closest = Infinity
        for (const point of corners(trees.group)) {
          const { x, y } = onScreen(point)
          for (const tile of bottoms) {
            if (x > tile.x0 && x < tile.x1) closest = Math.min(closest, y - tile.bottom)
          }
        }
        expect(closest).toBeGreaterThan(0)
      }
      trees.destroy()
    }
  })

  it('stand along the pavement between its lamps, from far past one end of the store to the other', () => {
    for (const layout of layouts) {
      const spots = planTrees(layout)
      expect(spots.every((s) => s.z === layout.height + STREET.trees)).toBe(true)
      // The streetlights are at 2.5 and every 8 tiles from it.
      for (const { x } of spots) expect((((x - 2.5) % 8) + 8) % 8).toBeCloseTo(4, 5)
      expect(Math.min(...spots.map((s) => s.x))).toBeLessThan(-BEYOND + TREE_EVERY)
      expect(Math.max(...spots.map((s) => s.x))).toBeGreaterThan(layout.width + BEYOND - TREE_EVERY)
      // Before the store too, a little smaller if they must be: none left out.
      expect(spots.some((s) => s.x > 0 && s.x < layout.width)).toBe(true)
      for (let i = 1; i < spots.length; i++) expect(spots[i].x - spots[i - 1].x).toBe(TREE_EVERY)
      expect(spots).toEqual(planTrees(layout))
    }
  })
})

describe('the shops across the street', () => {
  it('stand in an unbroken row from far past one end of the store to the other', () => {
    for (const layout of layouts) {
      const shops = planShops(layout)
      expect(shops[0].x0).toBeLessThan(-BEYOND)
      expect(shops.at(-1)!.x1).toBeGreaterThan(layout.width + BEYOND)
      for (let i = 1; i < shops.length; i++) {
        const gap = shops[i].x0 - shops[i - 1].x1
        expect(gap).toBeGreaterThanOrEqual(0)
        expect(gap).toBeLessThan(1)
      }
      expect(planShops(layout)).toEqual(shops)
    }
  })

  it('are set back so that on screen they never stand over the street, its lamps or trees', () => {
    for (const layout of layouts) {
      for (const shop of planShops(layout)) {
        expect(shop.north - coverOf(shop.height)).toBeCloseTo(layout.height + STREET.shops, 6)
        expect(shop.south).toBeGreaterThan(shop.north + 1)
      }
      // On screen, every corner of what's built is below the line on the ground in its column.
      const shops = createShopfronts(layout, plain)
      const line = layout.height + STREET.shops
      let highest = Infinity
      for (const point of corners(shops.group)) {
        const { x, y } = onScreen(point)
        const ground = worldToScreen(line + (2 * x) / TILE_WIDTH, line)
        highest = Math.min(highest, y - ground.y)
      }
      expect(highest).toBeGreaterThan(-1e-6)
      shops.destroy()
    }
  })

  it('have windows on their face, the shop’s own and upstairs', () => {
    for (const shop of planShops(home)) {
      const own = shop.windows.filter((w) => !w.upstairs)
      expect(own).toHaveLength(2)
      expect(shop.windows.length).toBeGreaterThanOrEqual(4)
      for (const w of shop.windows) {
        expect(w.x0).toBeGreaterThanOrEqual(shop.x0)
        expect(w.x1).toBeLessThanOrEqual(shop.x1)
        expect(w.z1).toBeLessThan(shop.height)
      }
    }
  })
})

describe('the shops’ windows at dusk', () => {
  const day = (phase: DayPhase, ticksLeft: number | null) => ({ phase, ticksLeft })
  const open = openTicks(CONFIG)
  const after = secondsToTicks(CONFIG.days.afterHoursSeconds, CONFIG)

  it('go by how far into the evening the day is, from its state alone', () => {
    expect(eveningOf(day('beforeOpening', null), CONFIG)).toBe(0)
    expect(eveningOf(day('open', open), CONFIG)).toBe(0)
    expect(eveningOf(day('open', Math.round(open * 0.6)), CONFIG)).toBe(0)
    let last = 0
    for (let left = open; left >= 0; left -= 50) {
      const now = eveningOf(day('open', left), CONFIG)
      expect(now).toBeGreaterThanOrEqual(last)
      last = now
    }
    for (let left = after; left >= 0; left -= 50) {
      const now = eveningOf(day('afterHours', left), CONFIG)
      expect(now).toBeGreaterThanOrEqual(last)
      last = now
    }
    expect(last).toBe(1)
    for (const phase of ['lightsOut', 'results'] as const) {
      expect(eveningOf(day(phase, 10), CONFIG)).toBe(1)
    }
  })

  it('light one by one, differently each day, and some stay dark', () => {
    const windows = planShops(home).flatMap((s) => s.windows)
    const thresholds = windows.map((_, i) => windowThreshold(i, 42, 6))
    expect(thresholds).toEqual(windows.map((_, i) => windowThreshold(i, 42, 6)))
    expect(thresholds).not.toEqual(windows.map((_, i) => windowThreshold(i, 42, 7)))
    const litAt = (evening: number) => thresholds.filter((t) => windowLit(t, evening, 'clear'))
    expect(litAt(0)).toHaveLength(0)
    // Lit in turn as it gets darker: never all at once.
    let before = 0
    for (let evening = 0.05; evening <= 1; evening += 0.05) {
      const now = litAt(evening).length
      expect(now).toBeGreaterThanOrEqual(before)
      expect(now - before).toBeLessThan(windows.length / 4)
      before = now
    }
    expect(before / windows.length).toBeGreaterThan(0.75)
    expect(before).toBeLessThan(windows.length)
  })

  it('are lit through a gloomy day, and dark on a clear one', () => {
    const thresholds = Array.from({ length: 200 }, (_, i) => windowThreshold(i, 3, 9))
    const share = (weather: (typeof WEATHERS)[number]) =>
      thresholds.filter((t) => windowLit(t, 0, weather)).length / thresholds.length
    expect(share('clear')).toBe(0)
    expect(share('storm')).toBeGreaterThan(0.25)
    expect(share('storm')).toBeLessThan(0.6)
    for (const weather of WEATHERS) expect(GLOOM[weather]).toBeLessThan(0.6)
  })

  it('light up in a moment, or at once with reduced motion', () => {
    expect(windowGlow(true, 0, false)).toBe(0)
    expect(windowGlow(true, WINDOW_FADE_MS / 2, false)).toBeCloseTo(0.5)
    expect(windowGlow(true, WINDOW_FADE_MS, false)).toBe(1)
    expect(windowGlow(true, 0, true)).toBe(1)
    expect(windowGlow(false, 0, true)).toBe(0)
    expect(windowGlow(true, Infinity, false)).toBe(1)
  })
})

describe('a game’s neighbourhood', () => {
  it('is the same on every screen, made from the layout alone', () => {
    const { layout } = createGame(9)
    expect(planShops(layout)).toEqual(planShops(createGame(123).layout))
    expect(planTrees(layout)).toEqual(planTrees(createGame(123).layout))
  })
})
