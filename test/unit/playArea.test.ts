import {
  applyCamera,
  cameraTargets,
  chooseCamera,
  clears,
  convexHull,
  fitCamera,
  followCamera,
  planCamera,
  insetRect,
  playArea,
  polygonHitsRect,
  storeBounds,
  worldToScreen,
  PLAY_HEADROOM,
} from '@/src/render'
import { CONFIG, createStoreLayout, withExpansions } from '@/src/sim'

const layout = createStoreLayout(CONFIG.store)

describe('the play area', () => {
  it('is the hull of the usable tiles with room above them, leaving walls out', () => {
    const area = playArea(layout)
    // The back corner of the walls is outside; the floor tile in from it is inside.
    const inside = (x: number, y: number, z = 0) => {
      const p = worldToScreen(x, y, z)
      return polygonHitsRect(area.polygon, { x: p.x - 0.5, y: p.y - 0.5, width: 1, height: 1 })
    }
    expect(inside(1.5, 1.5)).toBe(true)
    expect(inside(1.5, 1.5, PLAY_HEADROOM - 5)).toBe(true)
    expect(inside(0.3, 0.3, 100)).toBe(false)
    expect(inside(7, 6)).toBe(true)
    // Its top is below the top of the back wall, and it lies within the building's bounds.
    const { bounds, play } = cameraTargets(layout)
    expect(play.y).toBeGreaterThan(storeBounds(layout.width, layout.height, { above: 128 }).y)
    expect(play.x).toBeGreaterThanOrEqual(bounds.x)
    expect(play.y).toBeGreaterThanOrEqual(bounds.y)
    expect(play.x + play.width).toBeLessThanOrEqual(bounds.x + bounds.width)
    expect(play.y + play.height).toBeLessThanOrEqual(bounds.y + bounds.height)
  })

  it('grows with the expansions', () => {
    const grown = withExpansions(layout, 1)
    expect(playArea(grown).bounds.width).toBeGreaterThan(playArea(layout).bounds.width)
  })

  it('finds convex hulls and overlaps of polygons and rectangles', () => {
    const hull = convexHull([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 5 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ])
    expect(hull).toHaveLength(4)
    expect(hull).not.toContainEqual({ x: 5, y: 5 })
    const diamond = [
      { x: 0, y: -10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      { x: -10, y: 0 },
    ]
    expect(polygonHitsRect(diamond, { x: -2, y: -2, width: 4, height: 4 })).toBe(true)
    // In the bounding box's corner but outside the diamond.
    expect(polygonHitsRect(diamond, { x: 6, y: 6, width: 4, height: 4 })).toBe(false)
    // Touching an edge isn't overlapping.
    expect(polygonHitsRect(diamond, { x: 10, y: -5, width: 5, height: 10 })).toBe(false)
    expect(polygonHitsRect(diamond, { x: 0, y: 0, width: 0, height: 5 })).toBe(false)
    expect(
      insetRect({ width: 100, height: 50 }, { top: 10, right: 5, bottom: 0, left: 5 })
    ).toEqual({ x: 5, y: 10, width: 90, height: 40 })
  })
})

describe('the camera with the HUD', () => {
  const { bounds, play } = cameraTargets(layout)
  const area = playArea(layout).polygon
  const view = { width: 1280, height: 720 }

  it('keeps the play area out of the top band, and walls may go under it', () => {
    const insets = { top: 90, right: 0, bottom: 0, left: 0 }
    const camera = fitCamera(bounds, view, 24, { play, insets })
    expect(play.y * camera.scale + camera.offsetY).toBeGreaterThanOrEqual(90 + 24 - 1e-6)
    expect((play.y + play.height) * camera.scale + camera.offsetY).toBeLessThanOrEqual(
      720 - 24 + 1e-6
    )
    // The building still fits the window, and the store is only a little smaller.
    expect(bounds.y * camera.scale + camera.offsetY).toBeGreaterThanOrEqual(24 - 1e-6)
    expect(camera.scale).toBeLessThan(fitCamera(bounds, view, 24).scale)
    expect(camera.scale).toBeGreaterThan(fitCamera(bounds, view, 24).scale * 0.9)
    // With no insets and no play area it's the plain fit, as before.
    expect(fitCamera(bounds, view, 24, {})).toEqual(fitCamera(bounds, view, 24))
  })

  it('ignores insets that leave no room', () => {
    const camera = fitCamera(bounds, view, 24, {
      play,
      insets: { top: 720, right: 0, bottom: 0, left: 0 },
    })
    expect(camera).toEqual(fitCamera(bounds, view, 24, { play }))
  })

  it('shrinks the store to keep the play area off a box, within limits', () => {
    const plain = fitCamera(bounds, view, 24, { play })
    // A box over the play area's left corner.
    const corner = area.reduce((a, b) => (b.x < a.x ? b : a))
    const left = applyCamera(plain, corner)
    const box = { x: 0, y: left.y - 40, width: left.x + 30, height: 80 }
    expect(clears(plain, area, [box])).toBe(false)
    const camera = fitCamera(bounds, view, 24, { play, area, obstacles: [box] })
    expect(clears(camera, area, [box])).toBe(true)
    expect(camera.scale).toBeLessThan(plain.scale)
    expect(camera.scale).toBeGreaterThanOrEqual(plain.scale * 0.7)
    // A box no shrinking can clear (over the middle): the store keeps its size.
    const middle = { x: 600, y: 300, width: 80, height: 80 }
    expect(fitCamera(bounds, view, 24, { play, area, obstacles: [middle] })).toEqual(plain)
  })

  it('follows the player in the room the HUD leaves, and only shrinks the whole-store view', () => {
    const insets = { top: 100, right: 0, bottom: 0, left: 0 }
    const big = cameraTargets(withExpansions(layout, 1))
    const focus = worldToScreen(16, 6)
    const scale = fitCamera(bounds, view, 24, { play, insets }).scale
    const followed = followCamera(big.bounds, view, scale, focus, 24, insets)
    // The player is under the band, in the middle of the room it leaves unless the map's edge
    // stops the camera there.
    const at = applyCamera(followed, focus)
    const mapTop = big.bounds.y * scale + followed.offsetY
    const mapBottom = (big.bounds.y + big.bounds.height) * scale + followed.offsetY
    expect(at.y).toBeGreaterThan(100 + 24)
    const centred = Math.abs(at.y - (100 + 720) / 2) < 1e-6
    expect(centred || Math.abs(mapTop - 124) < 1e-6 || Math.abs(mapBottom - 696) < 1e-6).toBe(true)
    const box = { x: 0, y: 600, width: 400, height: 120 }
    const { camera, following } = chooseCamera({
      map: big.bounds,
      mapPlay: big.play,
      home: bounds,
      homePlay: play,
      view,
      focus,
      zoomedOut: false,
      margin: 24,
      insets,
      obstacles: [box],
    })
    expect(following).toBe(true)
    expect(camera).toEqual(followed)
  })

  it('follows a grown store at the scale the starting store had with the HUD (no zoom-in)', () => {
    const big = cameraTargets(withExpansions(layout, 1))
    const insets = { top: 90, right: 0, bottom: 0, left: 0 }
    const plain = fitCamera(bounds, view, 24, { play, insets })
    // A box the starting store shrinks a little for.
    const corner = area.reduce((a, b) => (b.x < a.x ? b : a))
    const left = applyCamera(plain, corner)
    const box = { x: 0, y: left.y - 40, width: left.x + 30, height: 80 }
    const aim = {
      map: big.bounds,
      mapPlay: big.play,
      mapArea: playArea(withExpansions(layout, 1)).polygon,
      home: bounds,
      homePlay: play,
      homeArea: area,
      view,
      margin: 24,
      insets,
      obstacles: [box],
    }
    const before = planCamera({ ...aim, map: bounds, mapPlay: play, mapArea: area })
    expect(before.fits).toBe(true)
    expect(before.whole.scale).toBeLessThan(plain.scale)
    const after = planCamera(aim)
    expect(after.fits).toBe(false)
    expect(after.followScale).toBeCloseTo(before.whole.scale)
  })
})
