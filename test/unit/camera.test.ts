import {
  applyCamera,
  chooseCamera,
  easeCamera,
  fitCamera,
  followCamera,
  storeBounds,
  unapplyCamera,
  type Rect,
} from '@/src/render/camera'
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

describe('following the player once the store grows (4.3)', () => {
  const view = { width: 1200, height: 800 }
  const home = storeBounds(14, 13, { above: 128, below: 38 })
  const grown = storeBounds(26, 13, { above: 128, below: 38 })

  it('fits the starting store, as before the warehouse', () => {
    const focus = worldToScreen(5, 5)
    const { camera, following } = chooseCamera({
      map: home,
      home,
      view,
      focus,
      zoomedOut: false,
      margin: 24,
    })
    expect(following).toBe(false)
    expect(camera).toEqual(fitCamera(home, view, 24))
  })

  it('follows the player at the starting store’s scale once the store is bigger', () => {
    const focus = worldToScreen(16, 8)
    const { camera, following } = chooseCamera({
      map: grown,
      home,
      view,
      focus,
      zoomedOut: false,
      margin: 24,
    })
    expect(following).toBe(true)
    expect(camera.scale).toBeCloseTo(fitCamera(home, view, 24).scale)
    // The player is in the middle of the view, unless the map's edge stops it.
    const onScreen = applyCamera(camera, focus)
    expect(onScreen.x).toBeCloseTo(view.width / 2)
    // Zoomed out: the whole store fits again.
    const zoomed = chooseCamera({ map: grown, home, view, focus, zoomedOut: true, margin: 24 })
    expect(zoomed.following).toBe(false)
    expect(zoomed.camera).toEqual(fitCamera(grown, view, 24))
  })

  it('never scrolls past the edges of the store', () => {
    const bounds: Rect = { x: -500, y: -100, width: 3000, height: 2400 }
    const scale = 0.5
    const margin = 10
    for (const focus of [
      { x: -2000, y: -2000 },
      { x: 9000, y: 9000 },
      { x: 1000, y: 500 },
    ]) {
      const camera = followCamera(bounds, view, scale, focus, margin)
      const topLeft = applyCamera(camera, { x: bounds.x, y: bounds.y })
      const bottomRight = applyCamera(camera, {
        x: bounds.x + bounds.width,
        y: bounds.y + bounds.height,
      })
      expect(topLeft.x).toBeLessThanOrEqual(margin + 1e-9)
      expect(topLeft.y).toBeLessThanOrEqual(margin + 1e-9)
      expect(bottomRight.x).toBeGreaterThanOrEqual(view.width - margin - 1e-9)
      expect(bottomRight.y).toBeGreaterThanOrEqual(view.height - margin - 1e-9)
    }
    // An axis where the whole store fits is centred.
    const flat: Rect = { x: 0, y: 0, width: 3000, height: 200 }
    const camera = followCamera(flat, view, scale, { x: 0, y: 0 }, margin)
    expect(applyCamera(camera, { x: 0, y: 100 }).y).toBeCloseTo(view.height / 2)
  })

  it('eases towards the target, and snaps with reduced motion', () => {
    const from = { scale: 1, offsetX: 0, offsetY: 0 }
    const to = { scale: 0.5, offsetX: 300, offsetY: -200 }
    expect(easeCamera(null, to, 16)).toEqual(to)
    expect(easeCamera(from, to, 16, { snap: true })).toEqual(to)
    const step = easeCamera(from, to, 16)
    expect(step.offsetX).toBeGreaterThan(0)
    expect(step.offsetX).toBeLessThan(300)
    expect(step.scale).toBeLessThan(1)
    // It settles exactly on the target.
    let camera = from
    for (let i = 0; i < 200; i++) camera = easeCamera(camera, to, 16)
    expect(camera).toEqual(to)
  })
})
