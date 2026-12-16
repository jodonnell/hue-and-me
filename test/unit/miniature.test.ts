import { describe, expect, it } from 'vitest'
import { createGame } from '@/src/sim'
import { worldToScreen } from '@/src/render/iso'
import { easeBand, miniatureStrength, placesInUse, sharpBand } from '@/src/render/three/miniature'

/* The miniature look: what stays sharp while the top and bottom of the screen blur. */

const view = { width: 1440, height: 900 }
const camera = { scale: 1, offsetX: 0, offsetY: 0 }

describe('the miniature look', () => {
  it('blurs only the top and bottom with everyone in the middle', () => {
    const { top, bottom } = sharpBand([450, 500], camera, view)
    expect(top).toBeGreaterThan(0.1)
    expect(top).toBeLessThan(0.3)
    expect(bottom).toBeGreaterThan(0.7)
    expect(bottom).toBeLessThan(0.9)
  })

  it('never reaches anyone at work, nor the station they use', () => {
    for (let y = 0; y <= view.height; y += 20) {
      const { top, bottom } = sharpBand([y, 450], camera, view)
      expect(top * view.height).toBeLessThanOrEqual(Math.max(0, y - 100))
      expect(bottom * view.height).toBeGreaterThanOrEqual(Math.min(view.height, y + 40))
    }
  })

  it('keeps all of every station in the store sharp for whoever stands at it', () => {
    const { layout } = createGame(1)
    const used = layout.stations.filter((s) => s.interactive)
    expect(used.length).toBeGreaterThan(3)
    for (const { x, y, width, height } of used) {
      const corners = [
        { x, y },
        { x: x + width, y: y + height },
      ]
      for (const at of [
        { x: x + 0.5, y: y - 0.5 },
        { x: x + width - 0.5, y: y + height + 0.5 },
      ]) {
        const places = placesInUse([at], layout.stations)
        for (const corner of corners) expect(places).toContainEqual(corner)
        // Wherever the station is on screen.
        for (const offsetY of [-400, 0, 400]) {
          const seen = { scale: 1, offsetX: 0, offsetY }
          const heights = places.map((p) => worldToScreen(p.x, p.y).y + offsetY)
          const { top, bottom } = sharpBand(heights, seen, view)
          const front = worldToScreen(x + width, y + height).y + offsetY
          const back = worldToScreen(x, y).y + offsetY
          expect(bottom * view.height).toBeGreaterThanOrEqual(Math.min(view.height, front))
          expect(top * view.height).toBeLessThanOrEqual(Math.max(0, back - 150))
        }
      }
    }
  })

  it('leaves stations nobody is at to blur', () => {
    const station = { x: 10, y: 10, width: 2, height: 1, interactive: true }
    expect(placesInUse([{ x: 3, y: 3 }], [station])).toEqual([{ x: 3, y: 3 }])
  })

  it('moves gently, and not at all once there', () => {
    const [from, to] = [
      { top: 0, bottom: 1 },
      { top: 0.2, bottom: 0.8 },
    ]
    expect(easeBand(null, to, 16)).toEqual(to)
    expect(easeBand(from, to, 16).top).toBeLessThan(0.02)
    expect(easeBand(from, to, 5000).top).toBeCloseTo(0.2)
    expect(easeBand(to, to, 16)).toEqual(to)
  })

  it('is weaker zoomed out', () => {
    expect(miniatureStrength(0.3)).toBe(0)
    expect(miniatureStrength(0.5)).toBeGreaterThan(0)
    expect(miniatureStrength(0.5)).toBeLessThan(miniatureStrength(0.7))
    expect(miniatureStrength(3)).toBe(1)
  })
})
