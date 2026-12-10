// @vitest-environment node
import {
  FLOOR_VARIANTS,
  canKey,
  floorVariant,
  parseStationKey,
  stationKey,
} from '@/src/render/artKeys'
import {
  carriedCanOffset,
  backWallRun,
  isBackWall,
  ledgePlant,
  planFloor,
  planObjects,
  planSlabEdges,
  playerFootprint,
  playerPose,
  slotSpot,
} from '@/src/render/scene'
import { CONFIG, createStoreLayout, interactionPoint, tileAt } from '@/src/sim'

const layout = createStoreLayout(CONFIG.store)

describe('planFloor', () => {
  it('draws one floor image per walkable tile, walls excluded', () => {
    const plans = planFloor(layout)
    const walkable = layout.tiles.filter((t) => t.kind === 'floor' || t.kind === 'entrance')
    expect(plans).toHaveLength(walkable.length)
    for (const plan of plans) {
      expect(['floor', 'entrance']).toContain(tileAt(layout, plan.x, plan.y)?.kind)
    }
  })

  it('marks special floor areas', () => {
    // The kind of floor, without its variant.
    const keyAt = (x: number, y: number) =>
      planFloor(layout)
        .find((p) => p.x === x && p.y === y)
        ?.key.replace(/\/\d+$/, '')
    expect(keyAt(1, 7)).toBe('floor/queue')
    expect(keyAt(8, 3)).toBe('floor/equipment')
    expect(keyAt(12, 6)).toBe('floor/opening')
    expect(keyAt(6, 12)).toBe('floor/entrance')
    expect(keyAt(5, 5)).toBe('floor/employee')
    expect(keyAt(5, 9)).toBe('floor/customer')
  })
})

describe('floor variants', () => {
  it('step along each row, so every tile knows its west neighbour', () => {
    for (const plan of planFloor(layout)) {
      const variant = Number(plan.key.split('/')[2])
      expect(variant).toBe(floorVariant(plan.x, plan.y))
      expect(floorVariant(plan.x + 1, plan.y)).toBe((variant + 1) % FLOOR_VARIANTS)
    }
  })
})

describe('planObjects', () => {
  const objects = planObjects(layout)

  it('includes every station with its footprint and art key', () => {
    for (const station of layout.stations) {
      const plan = objects.find((o) => o.id === `station-${station.id}`)
      expect(plan, station.id).toBeDefined()
      expect(plan!.key).toBe(stationKey(station))
      expect(plan!.footprint).toEqual({
        minX: station.x,
        minY: station.y,
        maxX: station.x + station.width,
        maxY: station.y + station.height,
      })
    }
  })

  it('has a recognisable image for every station type from the starting store', () => {
    const types = new Set(layout.stations.map((s) => s.type))
    expect(types).toEqual(
      new Set([
        'canSupply',
        'baseStation',
        'mixer',
        'lidStation',
        'shaker',
        'shelf',
        'disposalBin',
        'pickupArea',
        'register',
        'frontCounter',
        'counter',
        'brushAisle',
        'sampleAisle',
      ])
    )
  })

  it('draws every wall tile, tall at the back and low at the front, plus the door', () => {
    const walls = objects.filter((o) => o.key.startsWith('wall/'))
    const wallTiles = layout.tiles.filter((t) => t.kind === 'wall')
    expect(walls).toHaveLength(wallTiles.length)
    for (const wall of walls) {
      const { minX: x, minY: y } = wall.footprint
      const low = ledgePlant(layout, x, y) ? 'wall/front/plant' : 'wall/front'
      expect(wall.key).toBe(isBackWall(x, y) ? `wall/back/${backWallRun(x, y)}` : low)
    }
    expect(objects.find((o) => o.key === 'wall/back/corner')?.footprint).toMatchObject({
      minX: 0,
      minY: 0,
    })
    expect(objects.find((o) => o.key === 'wall/back/north' && o.footprint.minY === 0)).toBeDefined()
    expect(objects.find((o) => o.key === 'wall/back/west' && o.footprint.minX === 0)).toBeDefined()
    expect(
      objects.find((o) => o.key === 'wall/front' && o.footprint.minY === layout.height - 1)
    ).toBeDefined()
    // Potted plants stand on the ledge two tiles either side of the front doors (x 6 and 7).
    expect(
      objects.filter((o) => o.key === 'wall/front/plant').map((o) => o.footprint.minX)
    ).toEqual([4, 9])
    // The warehouse door is in the low east wall, behind the desk, two tiles wide (6.7).
    const doors = objects.filter((o) => o.key.startsWith('door/'))
    expect(doors.map((d) => [d.key, d.footprint.minX, d.footprint.minY])).toEqual([
      ['door/warehouseLow', 13, 5],
      ['door/warehouseLow', 13, 6],
    ])
  })

  it('gives every object a unique id', () => {
    expect(new Set(objects.map((o) => o.id)).size).toBe(objects.length)
  })
})

describe('station keys', () => {
  it('round-trip through parseStationKey', () => {
    for (const station of layout.stations) {
      const parsed = parseStationKey(stationKey(station))
      expect(parsed).toEqual({
        type: station.type,
        width: station.width,
        height: station.height,
        facing: station.facing,
      })
    }
    expect(parseStationKey('wall/back/north')).toBeNull()
  })
})

describe('playerPose', () => {
  it.each([
    ['down the screen', 1, 1, 'front', false],
    ['right', 1, -1, 'front', false],
    ['left', -1, 1, 'front', true],
    ['up the screen', -1, -1, 'back', false],
    ['north (up-right)', 0, -1, 'back', false],
    ['west (up-left)', -1, 0, 'back', true],
    ['south (down-left)', 0, 1, 'front', true],
    ['east (down-right)', 1, 0, 'front', false],
  ])('faces %s', (_name, fx, fy, view, flip) => {
    const pose = playerPose('teal', fx, fy)
    expect(pose.view).toBe(view)
    expect(pose.flip).toBe(flip)
    expect(pose.key).toBe(`player/teal/${view}`)
  })

  it('uses the look in the key', () => {
    expect(playerPose('orange', 0, 1).key).toBe('player/orange/front')
  })
})

describe('playerFootprint', () => {
  it('is a square around the centre', () => {
    expect(playerFootprint(5.5, 4.5, 0.3)).toEqual({ minX: 5.2, minY: 4.2, maxX: 5.8, maxY: 4.8 })
  })
})

describe('cans in the scene', () => {
  it('names can art by state', () => {
    expect(canKey({ state: 'empty' })).toBe('can/empty')
    expect(canKey({ state: 'finished' })).toBe('can/finished')
  })

  it('spreads multi-slot spots along the working side like the sim does', () => {
    for (const station of layout.stations.filter((s) => s.slots > 1)) {
      for (let slot = 0; slot < station.slots; slot++) {
        const spot = slotSpot(station, slot)
        const point = interactionPoint(station, slot)
        expect(spot.x, `${station.id} ${slot}`).toBeCloseTo(point.x / CONFIG.positionScale, 2)
        // Inside the footprint, on top of the station.
        expect(spot.y).toBeGreaterThan(station.y)
        expect(spot.y).toBeLessThan(station.y + station.height)
        expect(spot.z).toBeGreaterThan(0)
      }
    }
  })

  it('places cans in single-slot machines on top, above the counter height', () => {
    const shaker = layout.stations.find((s) => s.type === 'shaker')!
    const counter = layout.stations.find((s) => s.type === 'frontCounter')!
    expect(slotSpot(shaker, 0).z).toBeGreaterThan(slotSpot(counter, 0).z)
  })

  it('spreads slots along y for stations worked from the east or west', () => {
    const shelf = layout.stations.find((s) => s.type === 'shelf')!
    const turned = { ...shelf, width: 1, height: 2, facing: 'east' as const }
    expect(slotSpot(turned, 1)).toMatchObject({ x: turned.x + 0.5, y: turned.y + 1.5 })
  })

  it('holds a carried can in front, or at the side and behind when facing away', () => {
    expect(carriedCanOffset('front', false)).toMatchObject({ behind: false })
    expect(carriedCanOffset('back', false).behind).toBe(true)
    expect(carriedCanOffset('front', true).dx).toBe(-carriedCanOffset('front', false).dx)
  })
})

describe('planSlabEdges', () => {
  it('lines the south and east sides of the building with the floor slab', () => {
    const layout = createStoreLayout(CONFIG.store)
    const edges = planSlabEdges(layout)
    const south = edges.filter((e) => e.face === 'south')
    const east = edges.filter((e) => e.face === 'east')
    expect(south).toHaveLength(layout.width)
    expect(south.every((e) => e.y === layout.height - 1)).toBe(true)
    expect(east).toHaveLength(layout.height)
    expect(east.every((e) => e.x === layout.width - 1)).toBe(true)
  })
})
