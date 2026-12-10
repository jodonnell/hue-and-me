// @vitest-environment node
import {
  DECOR_PLACES,
  DOOR_CONFIG,
  customerInDoorway,
  doorAlpha,
  doorSign,
  doorWanted,
  entranceDoorways,
  planDecor,
  planObjects,
} from '@/src/render'
import {
  CONFIG,
  createStoreLayout,
  expansionRows,
  isSolidTile,
  tileAt,
  type Customer,
  type StoreLayout,
} from '@/src/sim'
import { slideDoor } from '@/src/render/storeDecor'
import { openGame } from './simHelpers'

const SCALE = CONFIG.positionScale

const layouts: [string, StoreLayout][] = [0, 1, 2, 3, 4].map((count) => [
  `${count} expansions`,
  createStoreLayout({ ...CONFIG.store, rows: expansionRows(count, CONFIG) }),
])

describe('wall decorations', () => {
  it.each(layouts)('hang only flat on a back wall, over floor, in %s', (_, layout) => {
    const plans = planDecor(layout)
    expect(plans).toHaveLength(DECOR_PLACES.length)
    for (const plan of plans) {
      const { minX, minY, maxX, maxY } = plan.footprint
      // A sliver just inside the north wall (y = 1) or the west wall (x = 1).
      const north = minY === 1 && maxY - minY < 0.01
      const west = minX === 1 && maxX - minX < 0.01
      expect(north || west).toBe(true)
      const length = north ? maxX - minX : maxY - minY
      for (let i = 0; i < length; i++) {
        const [wx, wy, fx, fy] = north ? [minX + i, 0, minX + i, 1] : [0, minY + i, 1, minY + i]
        expect(tileAt(layout, wx, wy)?.kind).toBe('wall')
        expect(tileAt(layout, fx, fy)?.kind).toBe('floor')
      }
    }
  })

  it('never stand on the floor: the sim knows nothing of them, so every walkable tile stays so', () => {
    const layout = layouts[0][1]
    const solidBefore = layout.tiles.map((_, i) =>
      isSolidTile(layout, i % layout.width, Math.floor(i / layout.width))
    )
    planDecor(layout)
    expect(
      layout.tiles.map((_, i) =>
        isSolidTile(layout, i % layout.width, Math.floor(i / layout.width))
      )
    ).toEqual(solidBefore)
  })

  it('skip a place that is not a back wall, and get unique ids apart from other objects', () => {
    const layout = layouts[0][1]
    const ids = [...planObjects(layout), ...planDecor(layout)].map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    const narrow = createStoreLayout({
      ...CONFIG.store,
      rows: ['#####', '#,,,#', '#,,,#', '##E##'],
      stations: [],
      spawns: [{ x: 1, y: 1 }],
    })
    // In a 5×4 store only the poster on the west wall at y = 2 has a wall with floor in front.
    expect(planDecor(narrow).map((p) => p.id)).toEqual(['decor-east-2'])
  })
})

describe('the front door', () => {
  const customerAt = (x: number, y: number): Customer => ({
    id: 'customer-1',
    look: 0,
    x: x * SCALE,
    y: y * SCALE,
    tile: { x: Math.floor(x), y: Math.floor(y) },
    facingX: 0,
    facingY: -1,
    moving: true,
    phase: 'queueing',
    patience: 900,
    patienceTotal: 900,
    ordering: null,
    orderNumber: null,
    waitSpot: null,
    collectSpot: null,
    exit: null,
    orderSize: 1,
  })

  it('closes each run of entrance tiles', () => {
    expect(entranceDoorways(layouts[0][1])).toEqual([{ x: 6, y: 12, width: 2 }])
    for (const [, layout] of layouts) {
      expect(entranceDoorways(layout)).toEqual([{ x: 6, y: 12, width: 2 }])
    }
  })

  it('opens for a customer near it, in line with the doorway, and not for one further in', () => {
    const [door] = entranceDoorways(layouts[0][1])
    const state = (x: number, y: number) => ({ customers: [customerAt(x, y)] })
    expect(doorWanted({ customers: [] }, door)).toBe(false)
    expect(doorWanted(state(7, 12.5), door)).toBe(true)
    expect(doorWanted(state(6.5, 13.2), door)).toBe(true)
    expect(doorWanted(state(7, 12.5 - DOOR_CONFIG.openReach - 0.1), door)).toBe(false)
    expect(doorWanted(state(2, 12), door)).toBe(false)
  })

  it('is open at once for a customer in the doorway, and fades as it opens', () => {
    const [door] = entranceDoorways(layouts[0][1])
    expect(customerInDoorway({ customers: [customerAt(6.5, 12.5)] }, door)).toBe(true)
    expect(customerInDoorway({ customers: [customerAt(7.5, 13.4)] }, door)).toBe(true)
    expect(customerInDoorway({ customers: [customerAt(6.5, 11.5)] }, door)).toBe(false)
    expect(customerInDoorway({ customers: [customerAt(4.5, 12.5)] }, door)).toBe(false)
    expect(doorAlpha(0)).toBe(1)
    expect(doorAlpha(1)).toBeCloseTo(1 - DOOR_CONFIG.openFade)
    expect(doorAlpha(1)).toBeLessThan(doorAlpha(0.5))
  })

  it('says open only while the store is open', () => {
    const game = openGame(1)
    expect(doorSign(game)).toBe('open')
    for (const phase of ['beforeOpening', 'afterHours', 'lightsOut', 'results'] as const) {
      expect(doorSign({ day: { ...game.day, phase } })).toBe('closed')
    }
  })

  it('slides over slideMs, and jumps with reduced motion', () => {
    const half = DOOR_CONFIG.slideMs / 2
    expect(slideDoor(0, true, half, false)).toBeCloseTo(0.5)
    expect(slideDoor(0.9, true, half, false)).toBe(1)
    expect(slideDoor(0.5, false, half, false)).toBeCloseTo(0)
    expect(slideDoor(0, true, 1, true)).toBe(1)
    expect(slideDoor(1, false, 1, true)).toBe(0)
  })
})
