// @vitest-environment node
import { TILE_HEIGHT, TILE_WIDTH, screenToWorld, worldToScreen } from '@/src/render/iso'

describe('isometric projection', () => {
  it('puts the grid origin at the screen origin', () => {
    expect(worldToScreen(0, 0)).toEqual({ x: 0, y: 0 })
  })

  it('maps one tile to a 2:1 diamond', () => {
    expect(TILE_WIDTH).toBe(TILE_HEIGHT * 2)
    // Tile (0, 0): north corner at the origin, east corner right-down, south corner straight down.
    expect(worldToScreen(1, 0)).toEqual({ x: TILE_WIDTH / 2, y: TILE_HEIGHT / 2 })
    expect(worldToScreen(0, 1)).toEqual({ x: -TILE_WIDTH / 2, y: TILE_HEIGHT / 2 })
    expect(worldToScreen(1, 1)).toEqual({ x: 0, y: TILE_HEIGHT })
  })

  it('lifts points straight up by z pixels', () => {
    const floor = worldToScreen(3.5, 2.25)
    const raised = worldToScreen(3.5, 2.25, 40)
    expect(raised).toEqual({ x: floor.x, y: floor.y - 40 })
  })

  it('draws further south-east tiles lower on screen', () => {
    expect(worldToScreen(5, 5).y).toBeGreaterThan(worldToScreen(4, 5).y)
    expect(worldToScreen(5, 5).y).toBeGreaterThan(worldToScreen(5, 4).y)
  })

  it.each([
    [0, 0],
    [1, 0],
    [0, 1],
    [7.25, 3.5],
    [-2, 13],
    [13.999, 12.001],
  ])('converts (%f, %f) to screen and back', (x, y) => {
    const screen = worldToScreen(x, y)
    const back = screenToWorld(screen.x, screen.y)
    expect(back.x).toBeCloseTo(x, 9)
    expect(back.y).toBeCloseTo(y, 9)
  })

  it('converts screen points to the floor tile under them', () => {
    // The centre of tile (4, 2) is half a diamond below its north corner.
    const north = worldToScreen(4, 2)
    const centre = screenToWorld(north.x, north.y + TILE_HEIGHT / 2)
    expect(centre.x).toBeCloseTo(4.5)
    expect(centre.y).toBeCloseTo(2.5)
  })
})
