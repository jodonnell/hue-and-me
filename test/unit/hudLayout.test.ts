import {
  applyCamera,
  cameraTargets,
  chooseCamera,
  fitCamera,
  playArea,
  polygonHitsRect,
  type Camera,
  type ScreenRect,
} from '@/src/render'
import { CONFIG, createStoreLayout } from '@/src/sim'
import {
  HUD_LAYOUT,
  hudBoxes,
  hudInsets,
  hudSpace,
  hudStyle,
  topLayout,
  type HudBox,
} from '@/src/ui/hudLayout'

/*
 * "Keep play area unobstructed" (the UI spec), made checkable: the play area (`playArea.ts`: the
 * floor and stations people use, with room for what's drawn above them) must not touch any HUD
 * box, at its largest (`hudBoxes`, which the CSS enforces through `hudStyle`), with the camera
 * the game uses. jsdom can't lay out CSS, so this checks the layout model; screenshots check the
 * real page.
 */

const layout = createStoreLayout(CONFIG.store)
const targets = cameraTargets(layout)
const area = playArea(layout)
const MARGIN = 24

const COMMON_SIZES = [
  { width: 1024, height: 640 },
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1536, height: 864 },
  { width: 1920, height: 1080 },
]

function cameraFor(
  view: { width: number; height: number },
  uiScale: number,
  infoOpen = false
): Camera {
  const space = hudSpace(view, (16 * uiScale) / 100, { infoOpen })
  return chooseCamera({
    map: targets.bounds,
    mapPlay: targets.play,
    mapArea: area.polygon,
    home: targets.bounds,
    homePlay: targets.play,
    homeArea: area.polygon,
    view,
    focus: null,
    zoomedOut: false,
    margin: MARGIN,
    insets: space.insets,
    obstacles: space.obstacles,
  }).camera
}

/** The HUD boxes the play area touches, seen through `camera`. */
function blocked(camera: Camera, boxes: Record<HudBox, ScreenRect>): HudBox[] {
  const outline = area.polygon.map((p) => applyCamera(camera, p))
  return (Object.keys(boxes) as HudBox[]).filter((box) => polygonHitsRect(outline, boxes[box]))
}

describe('the HUD layout', () => {
  it('puts each box at its edge of the screen, as the UI spec lays it out', () => {
    const view = { width: 1280, height: 720 }
    const boxes = hudBoxes(view, 16)
    const edge = HUD_LAYOUT.edge * 16
    expect(boxes.topLeft).toMatchObject({ x: edge, y: edge })
    expect(boxes.topRight.x + boxes.topRight.width).toBe(view.width - edge)
    expect(boxes.topRight.y).toBe(edge)
    expect(boxes.bottomLeft).toMatchObject({ x: edge })
    expect(boxes.bottomLeft.y + boxes.bottomLeft.height).toBe(view.height - edge)
    expect(boxes.bottomRight.x + boxes.bottomRight.width).toBe(view.width - edge)
    expect(boxes.bottomRight.y + boxes.bottomRight.height).toBe(view.height - edge)
    // The top centre is centred between the top corners, in the top band.
    const centre = boxes.topCentre
    expect(centre.x + centre.width / 2).toBe(view.width / 2)
    expect(centre.x).toBeGreaterThan(boxes.topLeft.x + boxes.topLeft.width)
    expect(centre.x + centre.width).toBeLessThan(boxes.topRight.x)
    expect(centre.y + centre.height).toBe(hudInsets(16, view.width).top)
    // The alerts sit over the shortcuts' right end.
    expect(boxes.alerts.x + boxes.alerts.width).toBe(view.width - edge)
    expect(boxes.alerts.y + boxes.alerts.height).toBeLessThan(boxes.bottomRight.y)
  })

  it('scales with the UI scale, and opens the top left for the info panel', () => {
    const view = { width: 1920, height: 1080 }
    const normal = hudBoxes(view, 16)
    const big = hudBoxes(view, 24)
    expect(big.bottomLeft.width).toBe(normal.bottomLeft.width * 1.5)
    expect(hudInsets(24).top).toBe(hudInsets(16).top * 1.5)
    expect(hudBoxes(view, 16, { infoOpen: true }).topLeft.height).toBe(
      HUD_LAYOUT.topLeft.expandedHeight * 16
    )
    expect(hudBoxes(view, 16, { afterHours: false }).topRight.height).toBe(
      HUD_LAYOUT.topRight.height * 16
    )
    // Never wider than the window.
    expect(hudBoxes({ width: 200, height: 200 }, 16).bottomLeft.width).toBe(200 - 2 * 12)
  })

  it('gives the CSS the same sizes', () => {
    const style = hudStyle({ width: 1280, height: 720 }, 16) as Record<string, string>
    const L = HUD_LAYOUT
    expect(style['--hud-top-band']).toBe(`${L.topBand}rem`)
    expect(style['--hud-corner-width']).toBe(`${L.topLeft.width}rem`)
    expect(style['--hud-centre-width']).toBe(
      `${1280 / 16 - 2 * (L.edge + L.topLeft.width + L.gap)}rem`
    )
    expect(style['--hud-bottom-right-width']).toBe(`${L.bottomRight.width}rem`)
    expect(style['--hud-bottom-right-height']).toBe(
      `${L.bottomRight.alertsHeight + L.gap + L.bottomRight.shortcutsHeight}rem`
    )
    expect(style['--hud-alerts-height']).toBe(`${L.bottomRight.alertsHeight}rem`)
    expect(style['--hud-top-left-height']).toBe(`${L.topLeft.expandedHeight}rem`)
    expect(style['--hud-top-right-height']).toBe(`${L.topRight.afterHoursHeight}rem`)
    const narrow = hudStyle({ width: 1024, height: 640 }, 24) as Record<string, string>
    expect(narrow['--hud-top-band']).toBe(`${L.stackedBand}rem`)
  })

  it('keeps the whole play area below the top band at every size and UI scale', () => {
    for (const view of COMMON_SIZES) {
      for (const uiScale of [80, 100, 125, 150]) {
        const camera = cameraFor(view, uiScale)
        const top = Math.min(...area.polygon.map((p) => applyCamera(camera, p).y))
        expect(top, `${view.width}×${view.height} at ${uiScale}%`).toBeGreaterThanOrEqual(
          hudInsets((16 * uiScale) / 100, view.width).top
        )
      }
    }
  })

  it('leaves the play area unobstructed at common window sizes', () => {
    // At 80% and 100% everywhere (the info panel open or folded); at 125% from 1280 wide; at 150%
    // from 1536×864. (Smaller windows at those scales: the store keeps its size, under the HUD.)
    const cases: [number, number, number][] = COMMON_SIZES.flatMap(({ width, height }) =>
      [80, 100, 125, 150]
        .filter((s) => s <= 100 || (s === 125 && width >= 1280) || (s === 150 && width >= 1536))
        .map((s): [number, number, number] => [width, height, s])
    )
    expect(cases).toHaveLength(8 * 2 + 6 + 2)
    for (const [width, height, uiScale] of cases) {
      for (const infoOpen of [false, true]) {
        const view = { width, height }
        const camera = cameraFor(view, uiScale, infoOpen)
        const boxes = hudBoxes(view, (16 * uiScale) / 100, { infoOpen })
        const at = `${width}×${height} at ${uiScale}%${infoOpen ? ', info open' : ''}`
        expect(blocked(camera, boxes), at).toEqual([])
      }
    }
  })

  it('costs the store little room at 100%: at most a tenth of its size from 1024×768 up', () => {
    for (const view of COMMON_SIZES) {
      const plain = fitCamera(targets.bounds, view, MARGIN)
      const kept = cameraFor(view, 100).scale / plain.scale
      expect(kept, `${view.width}×${view.height}`).toBeGreaterThan(view.height < 700 ? 0.7 : 0.9)
    }
  })

  it('stacks the clock over the tickets when the window is narrow for the UI scale', () => {
    expect(topLayout(1280, 16)).toMatchObject({ stacked: false, band: HUD_LAYOUT.topBand })
    const narrow = topLayout(1024, 24)
    expect(narrow).toMatchObject({ stacked: true, band: HUD_LAYOUT.stackedBand })
    // The tickets keep at least their least width, and the corners give way for it.
    expect(narrow.centreWidth).toBeGreaterThanOrEqual(HUD_LAYOUT.ticketsMinWidth)
    expect(narrow.cornerWidth).toBeLessThan(HUD_LAYOUT.topLeft.width)
    const L = HUD_LAYOUT
    expect(2 * (L.edge + narrow.cornerWidth + L.gap) + narrow.centreWidth).toBeCloseTo(1024 / 24)
    // Side by side, the clock and the narrowest strip always fit.
    for (const width of [1024, 1280, 1366, 1920]) {
      const top = topLayout(width, 16)
      if (!top.stacked) {
        expect(top.centreWidth).toBeGreaterThanOrEqual(L.clockWidth + L.gap + L.ticketsMinWidth)
      }
    }
    expect(hudInsets(24, 1024).top).toBe((L.edge + L.stackedBand) * 24)
  })

  it('keeps every station and walkable tile on screen', () => {
    for (const view of COMMON_SIZES) {
      const camera = cameraFor(view, 100)
      for (const p of area.polygon) {
        const q = applyCamera(camera, p)
        expect(q.x).toBeGreaterThanOrEqual(0)
        expect(q.x).toBeLessThanOrEqual(view.width)
        expect(q.y).toBeLessThanOrEqual(view.height)
      }
    }
  })
})
