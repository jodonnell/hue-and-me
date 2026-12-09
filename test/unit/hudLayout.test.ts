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
  bottomLeftHeight,
  bottomLeftWidth,
  fittedRem,
  hudBoxes,
  hudFitRoom,
  hudInsets,
  hudSpace,
  hudStyle,
  topLayout,
  topLeftMaxHeight,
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

/** The rem in pixels at a UI scale in a view, as the page makes it (`index.css`). */
const remFor = (view: { width: number; height: number }, uiScale: number) =>
  fittedRem(view, (16 * uiScale) / 100)

function cameraFor(
  view: { width: number; height: number },
  uiScale: number,
  infoOpen = false
): Camera {
  const space = hudSpace(view, remFor(view, uiScale), { infoOpen })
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
    expect(style['--hud-top-left-height']).toBe(`${topLeftMaxHeight(720, 16)}rem`)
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
          hudInsets(remFor(view, uiScale), view.width).top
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
        const boxes = hudBoxes(view, remFor(view, uiScale), { infoOpen })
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

  describe('at any window size, browser zoom and UI scale (6.2)', () => {
    // Windows from 1280×720 to 2560×1440, the 1024×600 least and a narrow one, at browser zoom
    // 75–150% (a W×H window at zoom Z lays the page out in W/Z × H/Z CSS pixels) and every UI
    // scale.
    const WINDOWS = [
      { width: 1024, height: 600 },
      { width: 1280, height: 720 },
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
      { width: 2560, height: 1440 },
      { width: 800, height: 900 },
    ]
    const ZOOMS = [0.75, 0.9, 1, 1.1, 1.25, 1.5]
    const UI_SCALES = [80, 90, 100, 110, 125, 150]
    const cases = WINDOWS.flatMap((window) =>
      ZOOMS.flatMap((zoom) =>
        UI_SCALES.map((uiScale) => ({
          view: { width: window.width / zoom, height: window.height / zoom },
          uiScale,
          at: `${window.width}×${window.height} at ${zoom * 100}% zoom, UI ${uiScale}%`,
        }))
      )
    )
    const overlaps = (a: ScreenRect, b: ScreenRect) =>
      a.x < b.x + b.width - 0.01 &&
      b.x < a.x + a.width - 0.01 &&
      a.y < b.y + b.height - 0.01 &&
      b.y < a.y + a.height - 0.01

    it('keeps every box on screen and clear of the others, at its largest', () => {
      expect(cases).toHaveLength(7 * 6 * 6)
      for (const { view, uiScale, at } of cases) {
        const rem = remFor(view, uiScale)
        for (const infoOpen of [false, true]) {
          const boxes = hudBoxes(view, rem, { infoOpen, afterHours: true })
          const names = Object.keys(boxes) as HudBox[]
          for (const name of names) {
            const box = boxes[name]
            expect(box.x, `${name} at ${at}`).toBeGreaterThanOrEqual(0)
            expect(box.y, `${name} at ${at}`).toBeGreaterThanOrEqual(0)
            expect(box.x + box.width, `${name} at ${at}`).toBeLessThanOrEqual(view.width + 0.01)
            expect(box.y + box.height, `${name} at ${at}`).toBeLessThanOrEqual(view.height + 0.01)
          }
          for (const [i, a] of names.entries()) {
            for (const b of names.slice(i + 1)) {
              expect(overlaps(boxes[a], boxes[b]), `${a} × ${b} at ${at}`).toBe(false)
            }
          }
          // The top centre is wide enough for the clock and a ticket card.
          const centre = boxes.topCentre.width / rem
          expect(centre, at).toBeGreaterThanOrEqual(
            Math.max(HUD_LAYOUT.clockWidth, HUD_LAYOUT.ticketsMinWidth) - 0.01
          )
        }
      }
    })

    it('keeps the UI scale wherever the HUD fits, and shrinks the rem just enough where not', () => {
      const fit = hudFitRoom()
      // 1024×600 at 100% has room at the default scale (16px), not at 150% (24px: too short).
      expect(fittedRem({ width: 1024, height: 600 }, 16)).toBe(16)
      expect(fittedRem({ width: 1024, height: 600 }, 24)).toBeCloseTo(600 / fit.height)
      expect(fittedRem({ width: 1280, height: 720 }, 24)).toBe(24)
      // 800 wide at 150% UI: 33 rem, narrower than the HUD needs.
      expect(fittedRem({ width: 800, height: 900 }, 24)).toBeCloseTo(800 / fit.width)
      // 1024×600 at 150% zoom (683×400): too short for 16px.
      expect(fittedRem({ width: 1024 / 1.5, height: 400 }, 16)).toBeCloseTo(400 / fit.height)
      for (const { view, uiScale, at } of cases) {
        const rem = remFor(view, uiScale)
        expect(rem, at).toBeLessThanOrEqual((16 * uiScale) / 100)
        expect(view.width / rem, at).toBeGreaterThanOrEqual(fit.width - 0.01)
        expect(view.height / rem, at).toBeGreaterThanOrEqual(fit.height - 0.01)
      }
    })

    it('needs 37.5 × 26 rem (index.css falls back to these; the app sets them)', () => {
      expect(hudFitRoom()).toEqual({ width: 37.5, height: 26 })
    })

    it('narrows the bottom left to keep clear of the bottom right', () => {
      const L = HUD_LAYOUT
      expect(bottomLeftWidth(80)).toBe(L.bottomLeft.width)
      expect(bottomLeftWidth(Infinity)).toBe(L.bottomLeft.width)
      expect(bottomLeftWidth(37.5)).toBe(37.5 - 2 * L.edge - L.gap - L.bottomRight.width)
      expect(bottomLeftWidth(20)).toBe(L.bottomLeft.minWidth)
      // Narrowed, its lines wrap sooner: modelled taller.
      expect(bottomLeftHeight(80)).toBe(L.bottomLeft.height)
      expect(bottomLeftHeight(37.5)).toBe(L.bottomLeft.narrowHeight)
      const style = hudStyle({ width: 600, height: 800 }, 16) as Record<string, string>
      expect(style['--hud-bottom-left-width']).toBe(`${bottomLeftWidth(600 / 16)}rem`)
    })

    it('has room in each box for its normal content, as measured in Chrome', () => {
      // The top left's content in rem (`hudmeasure`/`tlh` in Chrome, the tallest of UI 80–150%):
      // solo 9.7 open; online (room code, partner line) 11.6 open; 7.7 minimized. A line of
      // notice is 1.3 more.
      const L = HUD_LAYOUT
      expect(L.topLeft.expandedHeight).toBeGreaterThanOrEqual(11.6 + 1.3)
      expect(L.topLeft.height).toBeGreaterThanOrEqual(7.7 + 1.3)
      // A long notice may make the top left a little taller, never down over the bottom left.
      expect(topLeftMaxHeight(0, 16)).toBe(L.topLeft.expandedHeight)
      expect(topLeftMaxHeight(1080, 16)).toBe(L.topLeft.expandedHeight + L.topLeft.noticeGrowth)
      expect(L.topLeft.noticeGrowth).toBeLessThanOrEqual(2.5)
      expect(topLeftMaxHeight(400, 16)).toBe(L.topLeft.expandedHeight)
      const short = 26 * 16
      expect(topLeftMaxHeight(short, 16)).toBe(
        short / 16 - 2 * L.edge - L.gap - L.bottomLeft.narrowHeight
      )
      const style = hudStyle({ width: 1920, height: 1080 }, 16) as Record<string, string>
      expect(style['--hud-top-left-height']).toBe(`${topLeftMaxHeight(1080, 16)}rem`)
    })
  })
})
