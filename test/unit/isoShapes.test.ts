// @vitest-environment node
import { worldToScreen } from '@/src/render/iso'
import { eastFace, isoCircleRadii, isoRoundedRect, southFace } from '@/src/render/isoShapes'

function pairs(points: number[]): [number, number][] {
  const result: [number, number][] = []
  for (let i = 0; i < points.length; i += 2) result.push([points[i], points[i + 1]])
  return result
}

describe('iso shapes', () => {
  it('projects a sharp rectangle to the tile diamond', () => {
    const corners = pairs(isoRoundedRect(0, 0, 1, 1, 0, 0))
    expect(corners).toEqual([
      [0, 0],
      [worldToScreen(1, 0).x, worldToScreen(1, 0).y],
      [worldToScreen(1, 1).x, worldToScreen(1, 1).y],
      [worldToScreen(0, 1).x, worldToScreen(0, 1).y],
    ])
  })

  it('keeps rounded corners inside the footprint and lifts by z', () => {
    for (const [x, y] of pairs(isoRoundedRect(0, 0, 2, 1, 10, 0.3))) {
      // Undo the lift, then check the floor point is inside the footprint.
      const u = x / 64 / 2 + (y + 10) / 32 / 2
      const v = (y + 10) / 32 / 2 - x / 64 / 2
      expect(u).toBeGreaterThanOrEqual(-1e-9)
      expect(u).toBeLessThanOrEqual(2 + 1e-9)
      expect(v).toBeGreaterThanOrEqual(-1e-9)
      expect(v).toBeLessThanOrEqual(1 + 1e-9)
    }
  })

  it('clamps the radius to half the shorter side', () => {
    expect(isoRoundedRect(0, 0, 1, 0.2, 0, 5).every(Number.isFinite)).toBe(true)
  })

  it('builds vertical faces on the visible sides', () => {
    const south = pairs(southFace(0, 1, 1, 0, 20))
    expect(south[0]).toEqual([worldToScreen(0, 1).x, worldToScreen(0, 1).y])
    expect(south[2]).toEqual([worldToScreen(1, 1).x, worldToScreen(1, 1).y - 20])
    const east = pairs(eastFace(1, 0, 1, 0, 20))
    expect(east[3]).toEqual([worldToScreen(1, 0).x, worldToScreen(1, 0).y - 20])
  })

  it('projects floor circles to 2:1 ellipses', () => {
    const { rx, ry } = isoCircleRadii(0.5)
    expect(rx).toBeCloseTo(0.5 * Math.SQRT2 * 64)
    expect(ry).toBeCloseTo(rx / 2)
  })
})
