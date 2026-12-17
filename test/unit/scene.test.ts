// @vitest-environment node
import { isBackWall, ledgePlant, shelfSlotSpots, slotSpot } from '@/src/render/scene'
import { CONFIG, createStoreLayout, interactionPoint } from '@/src/sim'

const layout = createStoreLayout(CONFIG.store)

describe('the walls', () => {
  it('are tall along the north and west, and low in front', () => {
    expect(isBackWall(0, 5)).toBe(true)
    expect(isBackWall(5, 0)).toBe(true)
    expect(isBackWall(5, layout.height - 1)).toBe(false)
  })

  it('have potted plants on the ledge two tiles either side of the front doors', () => {
    const planted = layout.tiles.flatMap((tile, i) => {
      const [x, y] = [i % layout.width, Math.floor(i / layout.width)]
      return tile.kind === 'wall' && ledgePlant(layout, x, y) ? [[x, y]] : []
    })
    // The doors are at x 6 and 7.
    expect(planted).toEqual([
      [4, layout.height - 1],
      [9, layout.height - 1],
    ])
  })
})

describe('cans in the scene', () => {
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

  it('marks every slot of every shelf', () => {
    const shelves = layout.stations.filter((s) => s.type === 'shelf')
    expect(shelfSlotSpots(layout)).toEqual(
      shelves.flatMap((shelf) => Array.from({ length: shelf.slots }, (_, i) => slotSpot(shelf, i)))
    )
  })
})
