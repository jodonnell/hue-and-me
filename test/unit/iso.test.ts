// @vitest-environment node
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from '@/src/render/iso'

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
})
