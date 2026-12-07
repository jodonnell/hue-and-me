import { applyCamera, fitCamera, storeBounds, unapplyCamera, type Rect } from '@/src/render/camera'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from '@/src/render/iso'

describe('storeBounds', () => {
  it('covers the projected store diamond', () => {
    const b = storeBounds(14, 13)
    expect(b.x).toBe(worldToScreen(0, 13).x)
    expect(b.x + b.width).toBe(worldToScreen(14, 0).x)
    expect(b.y).toBe(0)
    expect(b.height).toBe(((14 + 13) * TILE_HEIGHT) / 2)
    expect(b.width).toBe(((14 + 13) * TILE_WIDTH) / 2)
  })

  it('adds room above and below', () => {
    const plain = storeBounds(14, 13)
    const padded = storeBounds(14, 13, { above: 100, below: 20 })
    expect(padded.y).toBe(plain.y - 100)
    expect(padded.height).toBe(plain.height + 120)
    expect(padded.width).toBe(plain.width)
  })
})

describe('fitCamera', () => {
  const bounds: Rect = { x: -800, y: -100, width: 1600, height: 1000 }

  function corners(camera: ReturnType<typeof fitCamera>) {
    return {
      topLeft: applyCamera(camera, { x: bounds.x, y: bounds.y }),
      bottomRight: applyCamera(camera, { x: bounds.x + bounds.width, y: bounds.y + bounds.height }),
    }
  }

  it.each([
    [1920, 1080],
    [1280, 720],
    [800, 1200],
    [400, 300],
  ])('fits the whole store, centred, in a %i×%i view', (width, height) => {
    const margin = 20
    const camera = fitCamera(bounds, { width, height }, margin)
    const { topLeft, bottomRight } = corners(camera)
    expect(topLeft.x).toBeGreaterThanOrEqual(margin - 1e-9)
    expect(topLeft.y).toBeGreaterThanOrEqual(margin - 1e-9)
    expect(bottomRight.x).toBeLessThanOrEqual(width - margin + 1e-9)
    expect(bottomRight.y).toBeLessThanOrEqual(height - margin + 1e-9)
    // Centred, and touching the margin on the limiting axis.
    expect((topLeft.x + bottomRight.x) / 2).toBeCloseTo(width / 2)
    expect((topLeft.y + bottomRight.y) / 2).toBeCloseTo(height / 2)
    const touchesX = Math.abs(topLeft.x - margin) < 1e-6
    const touchesY = Math.abs(topLeft.y - margin) < 1e-6
    expect(touchesX || touchesY).toBe(true)
  })

  it('rescales with the window', () => {
    const small = fitCamera(bounds, { width: 800, height: 500 })
    const large = fitCamera(bounds, { width: 1600, height: 1000 })
    expect(large.scale).toBeCloseTo(small.scale * 2)
  })

  it('keeps proportions (uniform scale) and shrinks the margin in tiny views', () => {
    const camera = fitCamera(bounds, { width: 40, height: 40 }, 100)
    expect(camera.scale).toBeGreaterThan(0)
    const { topLeft, bottomRight } = corners(camera)
    expect(bottomRight.x - topLeft.x).toBeLessThanOrEqual(40)
    expect(bottomRight.y - topLeft.y).toBeLessThanOrEqual(40)
  })

  it('round-trips points through the camera', () => {
    const camera = fitCamera(bounds, { width: 1280, height: 720 }, 24)
    const point = { x: 123.5, y: -45.25 }
    const back = unapplyCamera(camera, applyCamera(camera, point))
    expect(back.x).toBeCloseTo(point.x)
    expect(back.y).toBeCloseTo(point.y)
  })
})
