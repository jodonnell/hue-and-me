// @vitest-environment node
import { CONFIG } from '@/src/sim/config'
import {
  createStoreLayout,
  customerTiles,
  interactionTiles,
  isSolidTile,
  stationAt,
  tileAt,
  tilesAlongSide,
} from '@/src/sim/store'
import type { StationType, StoreLayout, Tile, TilePoint } from '@/src/sim/types'
import { configWithStore, testStation } from './simHelpers'

const layout = createStoreLayout(CONFIG.store)
const key = ({ x, y }: TilePoint) => `${x},${y}`

function allTiles(target: StoreLayout): (TilePoint & { tile: Tile })[] {
  return target.tiles.map((tile, i) => ({
    x: i % target.width,
    y: Math.floor(i / target.width),
    tile,
  }))
}

/** Walkable tiles reachable from `start` through tiles that pass `allowed`. */
function reachable(
  target: StoreLayout,
  start: TilePoint,
  allowed: (tile: Tile, point: TilePoint) => boolean = () => true
): Set<string> {
  const seen = new Set([key(start)])
  const queue = [start]
  while (queue.length > 0) {
    const { x, y } = queue.shift()!
    for (const next of [
      { x: x + 1, y },
      { x: x - 1, y },
      { x, y: y + 1 },
      { x, y: y - 1 },
    ]) {
      const tile = tileAt(target, next.x, next.y)
      if (!tile || seen.has(key(next)) || isSolidTile(target, next.x, next.y)) continue
      if (!allowed(tile, next)) continue
      seen.add(key(next))
      queue.push(next)
    }
  }
  return seen
}

const stationsOf = (type: StationType) => layout.stations.filter((s) => s.type === type)
const counterRow = stationsOf('register')[0].y

describe('starting store', () => {
  it.each([
    ['pickupArea', 1],
    ['register', 1],
    ['frontCounter', 1],
    ['canSupply', 1],
    ['baseStation', 1],
    ['mixer', 1],
    ['lidStation', 1],
    ['shaker', 1],
    ['shelf', 1],
    ['disposalBin', 1],
    ['brushAisle', 1],
    ['sampleAisle', 1],
  ] as const)('has %s ×%i', (type, count) => {
    expect(stationsOf(type)).toHaveLength(count)
  })

  it('has a two-slot completed-paint shelf', () => {
    expect(stationsOf('shelf')[0].slots).toBe(2)
  })

  it('has walls all around, an entrance, a locked warehouse door, a queue and an open equipment area', () => {
    const tiles = allTiles(layout)
    for (const { x, y, tile } of tiles) {
      const edge = x === 0 || y === 0 || x === layout.width - 1 || y === layout.height - 1
      if (edge) expect(['wall', 'entrance', 'warehouseDoor']).toContain(tile.kind)
    }
    const kinds = new Set(tiles.map(({ tile }) => tile.kind))
    expect(kinds).toEqual(new Set(['wall', 'floor', 'entrance', 'warehouseDoor']))
    const areas = new Set(tiles.map(({ tile }) => tile.area))
    expect(areas).toEqual(new Set(['none', 'queue', 'equipment', 'employeeOpening']))
  })

  it('marks every tile as employee, customer or neither', () => {
    for (const { tile } of allTiles(layout)) {
      if (tile.kind === 'floor' || tile.kind === 'entrance') {
        expect(['employee', 'customer']).toContain(tile.zone)
      } else {
        expect(tile.zone).toBe('none')
      }
    }
    expect(allTiles(layout).find((t) => t.tile.kind === 'entrance')?.tile.zone).toBe('customer')
  })

  it('puts production stations and the counter row on employee floor', () => {
    for (const station of layout.stations) {
      const zone = tileAt(layout, station.x, station.y)?.zone
      const decorative = station.type === 'brushAisle' || station.type === 'sampleAisle'
      expect(zone).toBe(decorative ? 'customer' : 'employee')
    }
  })

  it('spawns both players on free employee floor behind the front desk', () => {
    expect(CONFIG.store.spawns).toHaveLength(2)
    for (const spawn of CONFIG.store.spawns) {
      expect(tileAt(layout, spawn.x, spawn.y)?.zone).toBe('employee')
      expect(isSolidTile(layout, spawn.x, spawn.y)).toBe(false)
      expect(spawn.y).toBeLessThan(counterRow)
    }
    expect(key(CONFIG.store.spawns[0])).not.toBe(key(CONFIG.store.spawns[1]))
  })

  it('lets players reach every interactive station and the warehouse door from spawn', () => {
    const fromSpawn = reachable(layout, CONFIG.store.spawns[0])
    for (const station of layout.stations.filter((s) => s.interactive)) {
      const tiles = interactionTiles(station)
      expect(tiles.length).toBeGreaterThan(0)
      for (const tile of tiles) {
        expect(tileAt(layout, tile.x, tile.y)?.zone, station.id).toBe('employee')
        expect(fromSpawn.has(key(tile)), station.id).toBe(true)
      }
    }
    const door = allTiles(layout).find((t) => t.tile.kind === 'warehouseDoor')!
    expect(isSolidTile(layout, door.x, door.y)).toBe(true)
    // In the east wall: the floor in front of it is west of it.
    expect(fromSpawn.has(key({ x: door.x - 1, y: door.y }))).toBe(true)
  })

  it('separates the employee area from the customer area except at the employee opening', () => {
    const noOpening = reachable(layout, CONFIG.store.spawns[0], (t) => t.area !== 'employeeOpening')
    for (const tile of noOpening) {
      const [x, y] = tile.split(',').map(Number)
      expect(tileAt(layout, x, y)?.zone).toBe('employee')
    }
    const withOpening = reachable(layout, CONFIG.store.spawns[0])
    const entrance = allTiles(layout).find((t) => t.tile.kind === 'entrance')!
    expect(withOpening.has(key(entrance))).toBe(true)
  })

  it('lets customers walk from the entrance to the queue, register and pickup area', () => {
    const entrance = allTiles(layout).find((t) => t.tile.kind === 'entrance')!
    const customerArea = reachable(layout, entrance, (t) => t.zone === 'customer')
    for (const type of ['register', 'pickupArea'] as const) {
      const tiles = customerTiles(stationsOf(type)[0])
      expect(tiles.length).toBeGreaterThan(0)
      for (const tile of tiles) expect(customerArea.has(key(tile)), type).toBe(true)
    }
    const queue = allTiles(layout).filter((t) => t.tile.area === 'queue')
    expect(queue.length).toBeGreaterThanOrEqual(3)
    for (const tile of queue) expect(customerArea.has(key(tile))).toBe(true)
    // The queue starts at the register's customer side.
    expect(queue.map(key)).toContain(key(customerTiles(stationsOf('register')[0])[0]))
  })

  it('leaves the equipment area as open employee floor behind the front desk', () => {
    const area = allTiles(layout).filter((t) => t.tile.area === 'equipment')
    expect(area.length).toBeGreaterThanOrEqual(4)
    const interactionKeys = new Set(layout.stations.flatMap((s) => interactionTiles(s)).map(key))
    for (const tile of area) {
      expect(tile.tile.zone).toBe('employee')
      expect(stationAt(layout, tile.x, tile.y)).toBeUndefined()
      expect(tile.y).toBeLessThan(counterRow)
      expect(interactionKeys.has(key(tile))).toBe(false)
    }
  })

  it('gives every station a unique id and keeps the layout as plain data', () => {
    const ids = layout.stations.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(JSON.parse(JSON.stringify(layout))).toEqual(layout)
  })
})

describe('station sides', () => {
  it('lists the tiles along each side of a footprint in order', () => {
    const box = { x: 2, y: 3, width: 2, height: 1 }
    expect(tilesAlongSide(box, 'north')).toEqual([
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ])
    expect(tilesAlongSide(box, 'south')).toEqual([
      { x: 2, y: 4 },
      { x: 3, y: 4 },
    ])
    expect(tilesAlongSide(box, 'west')).toEqual([{ x: 1, y: 3 }])
    expect(tilesAlongSide(box, 'east')).toEqual([{ x: 4, y: 3 }])
  })

  it('has no interaction tiles for decorative stations', () => {
    expect(interactionTiles(testStation({ x: 1, y: 1, interactive: false }))).toEqual([])
    expect(customerTiles(testStation({ x: 1, y: 1 }))).toEqual([])
  })
})

describe('createStoreLayout validation', () => {
  const rows = ['####', '#,,#', '#,,#', '####']

  it.each([
    ['ragged rows', configWithStore(['####', '#,#', '####']).store, /wide/],
    ['unknown tiles', configWithStore(['####', '#x,#', '####']).store, /Unknown/],
    ['empty layouts', configWithStore([]).store, /empty/],
    [
      'stations on walls',
      configWithStore(rows, { stations: [testStation({ x: 0, y: 1 })] }).store,
      /floor/,
    ],
    [
      'stations outside the grid',
      configWithStore(rows, { stations: [testStation({ x: 2, y: 2, width: 3 })] }).store,
      /floor/,
    ],
    [
      'overlapping stations',
      configWithStore(rows, {
        stations: [testStation({ x: 1, y: 1, width: 2 }), testStation({ id: 'b', x: 2, y: 1 })],
      }).store,
      /overlap/,
    ],
    [
      'duplicate ids',
      configWithStore(rows, {
        stations: [testStation({ id: 'a', x: 1, y: 1 }), testStation({ id: 'a', x: 2, y: 2 })],
      }).store,
      /Duplicate/,
    ],
  ])('rejects %s', (_, definition, message) => {
    expect(() => createStoreLayout(definition)).toThrow(message)
  })

  it('makes stations solid and out-of-bounds tiles solid', () => {
    const custom = createStoreLayout(
      configWithStore(rows, { stations: [testStation({ x: 1, y: 1 })] }).store
    )
    expect(isSolidTile(custom, 1, 1)).toBe(true)
    expect(isSolidTile(custom, 2, 2)).toBe(false)
    expect(isSolidTile(custom, -1, 2)).toBe(true)
    expect(isSolidTile(custom, 2, 4)).toBe(true)
  })
})
