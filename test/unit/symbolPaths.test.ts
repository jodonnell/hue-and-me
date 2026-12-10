// @vitest-environment node
import { CONFIG } from '@/src/sim'
import {
  GRAINS,
  HEXAGON_PATH,
  INGREDIENT_SYMBOL_PARTS,
  WAVE_ROWS,
  wavePath,
  type SymbolPart,
} from '@/src/render/art/symbolPaths'
import { baseSymbol, ingredientSymbol } from '@/src/render/art/symbols'

/*
 * The ingredients' symbols have one source (`symbolPaths.ts`): the HTML panels draw its SVG, the
 * store draws its circles and rectangles from the same numbers and its curves by hand. These pin
 * the store's hand-drawn curves to the SVG's: the points each passes through match.
 */

vi.mock('pixi.js', () => ({ Container: class {}, Graphics: class {} }))

type Point = readonly [number, number]

/** What a symbol drawn at 20 px on (10, 10), the SVG's own box, passes through. */
interface Drawing {
  /** The points lines and curves start or end at. */
  anchors: Point[]
  circles: { cx: number; cy: number; r: number }[]
  rects: { x: number; y: number; width: number; height: number; rx: number }[]
}

/** A stand-in for PixiJS's Graphics that keeps what's drawn. */
function recorder(): { g: never; drawing: Drawing } {
  const drawing: Drawing = { anchors: [], circles: [], rects: [] }
  const g = {
    moveTo: (x: number, y: number) => (drawing.anchors.push([x, y]), g),
    lineTo: (x: number, y: number) => (drawing.anchors.push([x, y]), g),
    bezierCurveTo: (...a: number[]) => (drawing.anchors.push([a[4], a[5]]), g),
    quadraticCurveTo: (...a: number[]) => (drawing.anchors.push([a[2], a[3]]), g),
    poly: (points: number[]) => {
      for (let i = 0; i < points.length; i += 2) drawing.anchors.push([points[i], points[i + 1]])
      return g
    },
    circle: (cx: number, cy: number, r: number) => (drawing.circles.push({ cx, cy, r }), g),
    roundRect: (x: number, y: number, width: number, height: number, rx: number) => (
      drawing.rects.push({ x, y, width, height, rx }),
      g
    ),
    closePath: () => g,
    fill: () => g,
    stroke: () => g,
  }
  return { g: g as never, drawing }
}

/** The points an SVG path's segments start or end at (absolute), in order. */
function pathAnchors(d: string): Point[] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+/g) ?? []
  const anchors: Point[] = []
  let x = 0
  let y = 0
  let start: Point = [0, 0]
  let command = ''
  let i = 0
  const num = () => Number(tokens[i++])
  const ARGS: Record<string, number> = {
    m: 2,
    l: 2,
    h: 1,
    v: 1,
    c: 6,
    s: 4,
    q: 4,
    t: 2,
    a: 7,
    z: 0,
  }
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++]
    const lower = command.toLowerCase()
    const relative = command !== command.toUpperCase()
    const args = Array.from({ length: ARGS[lower] }, num)
    const ox = relative ? x : 0
    const oy = relative ? y : 0
    if (lower === 'z') {
      ;[x, y] = start
    } else if (lower === 'h') {
      x = args[0] + ox
    } else if (lower === 'v') {
      y = args[0] + oy
    } else {
      x = args[args.length - 2] + ox
      y = args[args.length - 1] + oy
    }
    if (lower === 'm') {
      start = [x, y]
      // Pairs after a moveto are linetos.
      command = relative ? 'l' : 'L'
    }
    anchors.push([x, y])
  }
  return anchors
}

const near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.1
/** Every point of `from` is one of `to`'s. */
function within(from: readonly Point[], to: readonly Point[]): boolean {
  return from.every((p) => to.some((q) => near(p, q)))
}

function partAnchors(parts: readonly SymbolPart[]): Point[] {
  return parts.flatMap((part) => (part.kind === 'path' ? pathAnchors(part.d) : []))
}

describe('ingredient symbols', () => {
  for (const definition of CONFIG.ingredients) {
    it(`draws ${definition.id}'s ${definition.symbol} in the store as the panels do`, () => {
      const { g, drawing } = recorder()
      ingredientSymbol(g, definition.symbol, 10, 10, 20, 0)
      const parts = INGREDIENT_SYMBOL_PARTS[definition.symbol]
      const circles = parts.flatMap((p) => (p.kind === 'circle' ? [p] : []))
      const rects = parts.flatMap((p) => (p.kind === 'rect' ? [p] : []))
      expect(drawing.circles).toEqual(circles.map(({ cx, cy, r }) => ({ cx, cy, r })))
      expect(drawing.rects).toEqual(
        rects.map(({ x, y, width, height, rx }) => ({ x, y, width, height, rx }))
      )
      const svg = partAnchors(parts)
      // The drop's arc is drawn as two curves, through its bottom.
      const extra: Point[] = definition.symbol === 'drop' ? [[10, 17.4]] : []
      expect(within(svg, drawing.anchors)).toBe(true)
      expect(within(drawing.anchors, [...svg, ...extra])).toBe(true)
    })
  }
})

describe('base symbols', () => {
  it("draws water's waves as the panel does", () => {
    const { g, drawing } = recorder()
    baseSymbol(g, 'wave', 10, 10, 20, 0)
    const svg = WAVE_ROWS.flatMap((y) => pathAnchors(wavePath(y)))
    expect(within(svg, drawing.anchors)).toBe(true)
    expect(within(drawing.anchors, svg)).toBe(true)
  })

  it("draws resin's hexagon as the panel does", () => {
    const { g, drawing } = recorder()
    baseSymbol(g, 'hexagon', 10, 10, 20, 0)
    const svg = pathAnchors(HEXAGON_PATH)
    expect(within(svg, drawing.anchors)).toBe(true)
    expect(within(drawing.anchors, svg)).toBe(true)
  })

  it("draws the powder's grains as the panel does", () => {
    const { g, drawing } = recorder()
    baseSymbol(g, 'grains', 10, 10, 20, 0)
    expect(drawing.circles).toEqual(GRAINS)
  })
})
