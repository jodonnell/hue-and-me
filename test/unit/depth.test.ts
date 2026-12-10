// @vitest-environment node
import { stationFrontKey } from '@/src/render/artKeys'
import { ART_HEIGHTS } from '@/src/render/artHeights'
import {
  IN_STATION_DEPTH,
  createDepthSorter,
  depthOrder,
  isBehind,
  slotCanDepth,
  type Footprint,
} from '@/src/render/depth'
import { planObjects, playerFootprint, slotSpot } from '@/src/render/scene'
import { shelfParts } from '@/src/render/shelfArt'
import {
  CONFIG,
  createStoreLayout,
  footprintTiles,
  stationAt,
  tileAt,
  withExpansions,
  type Direction,
  type Station,
  withShelves,
} from '@/src/sim'
import { fullShelves } from './shelfHelpers'

const box = (minX: number, minY: number, w = 1, h = 1): Footprint => ({
  minX,
  minY,
  maxX: minX + w,
  maxY: minY + h,
})

/** Position of each item in the drawing order. */
function ranks(items: Footprint[]): number[] {
  const order = depthOrder(items)
  const result = new Array<number>(items.length)
  order.forEach((index, rank) => (result[index] = rank))
  return result
}

describe('isBehind', () => {
  it('puts west and north neighbours behind', () => {
    expect(isBehind(box(0, 0), box(1, 0))).toBe(true)
    expect(isBehind(box(0, 0), box(0, 1))).toBe(true)
    expect(isBehind(box(1, 0), box(0, 0))).toBe(false)
    expect(isBehind(box(0, 1), box(0, 0))).toBe(false)
  })

  it('leaves footprints that never overlap on screen unordered', () => {
    // One is west, the other north: they sit side by side on screen.
    expect(isBehind(box(0, 5), box(3, 0))).toBe(false)
    expect(isBehind(box(3, 0), box(0, 5))).toBe(false)
  })
})

describe('depthOrder', () => {
  it('returns every item exactly once', () => {
    const items = [box(3, 3), box(0, 0), box(1, 2), box(2, 1), box(0, 4, 4, 1)]
    expect([...depthOrder(items)].sort()).toEqual([0, 1, 2, 3, 4])
  })

  it('orders a grid of tiles back to front', () => {
    const items: Footprint[] = []
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) items.push(box(x, y))
    const r = ranks(items)
    for (let i = 0; i < items.length; i++) {
      for (let j = 0; j < items.length; j++) {
        if (isBehind(items[i], items[j])) expect(r[i]).toBeLessThan(r[j])
      }
    }
  })

  it('draws a player behind a long counter when north of it, in front when south', () => {
    const counter = box(4, 6, 4, 1)
    const north = { minX: 7.2, minY: 5.2, maxX: 7.8, maxY: 5.8 }
    const south = { minX: 4.2, minY: 7.2, maxX: 4.8, maxY: 7.8 }
    let r = ranks([counter, north])
    expect(r[1]).toBeLessThan(r[0])
    r = ranks([counter, south])
    expect(r[1]).toBeGreaterThan(r[0])
  })

  it('handles the long-counter case a single x+y key gets wrong', () => {
    // A player just north of the counter's far east end has a larger x+y than the counter's
    // centre, yet must still be drawn behind it.
    const counter = box(1, 6, 10, 1)
    const player = { minX: 10.2, minY: 5.3, maxX: 10.8, maxY: 5.9 }
    const r = ranks([player, counter])
    expect(r[0]).toBeLessThan(r[1])
  })

  it('orders players beside a tall north-south shelf by side', () => {
    const shelf = box(6, 8, 1, 2)
    const west = { minX: 5.2, minY: 9.2, maxX: 5.8, maxY: 9.8 }
    const east = { minX: 7.2, minY: 8.2, maxX: 7.8, maxY: 8.8 }
    const r = ranks([shelf, west, east])
    expect(r[1]).toBeLessThan(r[0])
    expect(r[2]).toBeGreaterThan(r[0])
  })

  it('falls back to a stable order for overlapping footprints', () => {
    const a = box(2, 2)
    const b = box(2, 2)
    expect(depthOrder([a, b])).toEqual([0, 1])
    expect(depthOrder([box(2.5, 2.5), box(2, 2)])).toEqual([1, 0])
  })

  it('handles an empty list', () => {
    expect(depthOrder([])).toEqual([])
  })
})

describe('createDepthSorter', () => {
  const layout = createStoreLayout(CONFIG.store)
  const statics = planObjects(layout).map((plan) => plan.footprint)
  const sorter = createDepthSorter(statics)
  const half = CONFIG.playerHalfSize / CONFIG.positionScale

  it.each([
    ['at spawn', [5.5, 5.5], [7.5, 5.5]],
    ['beside back-row stations and walls', [1.3, 2.3], [3.3, 1.3]],
    ['either side of the front desk', [8.4, 5.7], [8.4, 7.3]],
    ['beside the aisles', [5.7, 9.1], [7.3, 8.6]],
    ['in the employee opening and at the entrance', [12.5, 6.5], [6.6, 12.4]],
    ['side by side, touching', [4.2, 3.5], [4.8, 3.5]],
    ['overlapping each other', [10.5, 4.5], [10.6, 4.6]],
  ])('matches the full sort with players %s', (_name, a, b) => {
    const movers = [playerFootprint(a[0], a[1], half), playerFootprint(b[0], b[1], half)]
    expect(sorter.order(movers)).toEqual(depthOrder([...statics, ...movers]))
  })

  it('matches the full sort with no movers and with one', () => {
    expect(sorter.order([])).toEqual(depthOrder(statics))
    const one = [playerFootprint(2.5, 4.5, half)]
    expect(sorter.order(one)).toEqual(depthOrder([...statics, ...one]))
  })

  it('matches the full sort for random, partly overlapping footprints', () => {
    let seed = 7
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    const random = (): Footprint => {
      const minX = Math.floor(rand() * 8) / 2
      const minY = Math.floor(rand() * 8) / 2
      return { minX, minY, maxX: minX + 0.5 + rand() * 2, maxY: minY + 0.5 + rand() * 2 }
    }
    for (let round = 0; round < 50; round++) {
      const fixed = Array.from({ length: 12 }, random)
      const moving = Array.from({ length: 3 }, random)
      expect(createDepthSorter(fixed).order(moving)).toEqual(depthOrder([...fixed, ...moving]))
    }
  })
})

describe('storage shelves and their cans (6.1)', () => {
  const FACINGS: Direction[] = ['north', 'east', 'south', 'west']
  const SIZE: Record<Direction, [number, number]> = {
    north: [4, 1],
    south: [2, 1],
    east: [1, 2],
    west: [1, 2],
  }
  /** Every expansion and the biggest shelf. */
  const full = withShelves(
    withExpansions(createStoreLayout(CONFIG.store), CONFIG.expansions.length),
    fullShelves()
  )
  const shelfStation = (x: number, y: number, facing: Direction, slots = 2): Station => ({
    id: 'test-shelf',
    type: 'shelf',
    x,
    y,
    width: SIZE[facing][0],
    height: SIZE[facing][1],
    facing,
    customerFacing: 'none',
    interactive: true,
    slots,
    machine: null,
  })
  const footprintOf = (s: Station): Footprint => ({
    minX: s.x,
    minY: s.y,
    maxX: s.x + s.width,
    maxY: s.y + s.height,
  })

  /**
   * Checks that everything drawn with the shelf (its marks, every can in every slot, stacked up
   * to 4 in a spot, and its front) sits after the shelf and everything behind it, and before
   * everything in front of it, in an order of `items` where the shelf is at `shelfIndex`.
   */
  function expectShelfLayersInOrder(
    items: readonly Footprint[],
    order: readonly number[],
    shelfIndex: number,
    slots: number
  ) {
    const rank = new Array<number>(items.length)
    order.forEach((index, r) => (rank[index] = r))
    const shelf = rank[shelfIndex]
    const layers = [shelf + IN_STATION_DEPTH.marks, shelf + IN_STATION_DEPTH.front]
    for (let slot = 0; slot < slots; slot++) {
      for (let i = 0; i < 4; i++) {
        const can = slotCanDepth(shelf, slot, i)
        expect(can).toBeGreaterThan(shelf + IN_STATION_DEPTH.marks)
        expect(can).toBeLessThan(shelf + IN_STATION_DEPTH.front)
        layers.push(can)
      }
    }
    for (let j = 0; j < items.length; j++) {
      if (j === shelfIndex) continue
      // The other object's own front (if it's a shelf too) is drawn at most this far above it.
      const otherTop = rank[j] + IN_STATION_DEPTH.front
      if (isBehind(items[j], items[shelfIndex])) {
        expect(otherTop).toBeLessThan(shelf)
      }
      if (isBehind(items[shelfIndex], items[j])) {
        for (const depth of layers) expect(depth).toBeLessThan(rank[j])
      }
    }
  }

  it('keeps every behind-relation among walls and stations, so nothing draws through a shelf', () => {
    const statics = planObjects(full).map((p) => p.footprint)
    const order = depthOrder(statics)
    const rank = new Array<number>(statics.length)
    order.forEach((index, r) => (rank[index] = r))
    for (let i = 0; i < statics.length; i++) {
      for (let j = 0; j < statics.length; j++) {
        if (i !== j && isBehind(statics[i], statics[j])) expect(rank[i]).toBeLessThan(rank[j])
      }
    }
  })

  it.each(CONFIG.storage.shelves.map((unit) => [unit.id, unit.facing] as const))(
    'draws %s (facing %s) and its cans between what is behind and in front of it',
    (id) => {
      const plans = planObjects(full)
      const statics = plans.map((p) => p.footprint)
      const index = plans.findIndex((p) => p.id === `station-${id}`)
      expect(index).toBeGreaterThanOrEqual(0)
      const station = full.stations.find((s) => s.id === id)!
      expectShelfLayersInOrder(statics, depthOrder(statics), index, station.slots)
    }
  )

  it.each(FACINGS)(
    'keeps a shelf facing %s and its cans in order on every open floor tile of every area',
    (facing) => {
      const statics = planObjects(full).map((p) => p.footprint)
      const sorter = createDepthSorter(statics)
      let tried = 0
      for (let y = 0; y < full.height; y++) {
        for (let x = 0; x < full.width; x++) {
          const station = shelfStation(x, y, facing)
          const tiles = footprintTiles(station)
          const free = tiles.every(
            (t) => tileAt(full, t.x, t.y)?.kind === 'floor' && !stationAt(full, t.x, t.y)
          )
          if (!free) continue
          tried++
          const shelf = footprintOf(station)
          const order = sorter.order([shelf])
          expectShelfLayersInOrder([...statics, shelf], order, statics.length, station.slots)
        }
      }
      // The front store, the warehouse and the later expansions.
      expect(tried).toBeGreaterThan(100)
    }
  )

  it('draws the frame parts over a shelf’s cans in front, and those behind under them', () => {
    const canRadius = 0.14
    for (const facing of FACINGS) {
      const [w, h] = SIZE[facing]
      const station = shelfStation(0, 0, facing, 2)
      const parts = shelfParts(w, h, facing)
      if (facing === 'north') {
        // The low counter version: its cans stand on top, with nothing over them.
        expect(parts).toEqual([])
        expect(stationFrontKey(station)).toBeNull()
        continue
      }
      expect(stationFrontKey(station)).toBe(`stationFront/shelf/${w}x${h}/${facing}`)
      expect(parts.some((p) => p.layer === 'front')).toBe(true)
      for (let slot = 0; slot < station.slots; slot++) {
        const spot = slotSpot(station, slot)
        const canTop = spot.z + ART_HEIGHTS.can
        for (const part of parts) {
          const above = part.z0 >= canTop
          const south = part.v0 >= spot.y + canRadius
          const east = part.u0 >= spot.x + canRadius && part.v1 > spot.y - canRadius
          const north = part.v1 <= spot.y - canRadius
          const west = part.u1 <= spot.x - canRadius
          const under = part.z0 + part.h <= spot.z
          if (above || south || east) expect(part.layer).toBe('front')
          else if (under || ((north || west) && part.z0 < canTop)) expect(part.layer).toBe('back')
        }
      }
    }
  })
})
