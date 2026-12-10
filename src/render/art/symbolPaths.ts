import type { IngredientDefinition } from '@/src/sim'

/*
 * The ingredients' symbols (the Mixing spec's accessibility rules: no choice depends on colour)
 * as shapes in a 20×20 box: the one source for the HTML panels' SVG (`IngredientSymbol`,
 * `BaseSymbol` in `ui`) and the store's labels (`ingredientSymbol`, `baseSymbol` in
 * `placeholderArt.ts`). Pure data, no PixiJS, so `ui` can import it. The store draws the circles
 * and rectangles from these numbers and the curves by hand along the same anchors
 * (`test/unit/symbolPaths.test.ts` pins them together).
 */

/** One shape of a symbol, in the 20×20 box (as SVG draws it). */
export type SymbolPart =
  | { kind: 'circle'; cx: number; cy: number; r: number }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; rx: number }
  | { kind: 'path'; d: string }

/** A pigment's symbol, its shapes drawn in order. */
export const INGREDIENT_SYMBOL_PARTS: Readonly<
  Record<IngredientDefinition['symbol'], readonly SymbolPart[]>
> = {
  circle: [{ kind: 'circle', cx: 10, cy: 10, r: 6.5 }],
  sun: [
    { kind: 'circle', cx: 10, cy: 10, r: 4 },
    {
      kind: 'path',
      d: 'M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3M4 4l2.1 2.1M13.9 13.9L16 16M4 16l2.1-2.1M13.9 6.1L16 4',
    },
  ],
  drop: [{ kind: 'path', d: 'M10 2.5C7 7 5 9.6 5 12.4a5 5 0 0 0 10 0C15 9.6 13 7 10 2.5z' }],
  heart: [
    {
      kind: 'path',
      d: 'M10 16.5S3 12.3 3 7.6A3.6 3.6 0 0 1 10 6a3.6 3.6 0 0 1 7 1.6c0 4.7-7 8.9-7 8.9z',
    },
  ],
  square: [{ kind: 'rect', x: 4, y: 4, width: 12, height: 12, rx: 1.5 }],
}

/** The heights of water's three waves. */
export const WAVE_ROWS: readonly number[] = [6, 10.5, 15]

/** A wave across the box at height `y` (water's symbol has three). */
export const wavePath = (y: number) => `M3 ${y}q2.75 -3 5.5 0t5.5 0t3 -0.4`

/** Resin's hexagon. */
export const HEXAGON_PATH = 'M16.06 13.5L10 17L3.94 13.5V6.5L10 3L16.06 6.5Z'

/** Matting powder's grains. */
export const GRAINS: readonly { cx: number; cy: number; r: number }[] = [
  { cx: 10, cy: 5.5, r: 2.3 },
  { cx: 5.5, cy: 10, r: 2.3 },
  { cx: 14.5, cy: 10, r: 2.3 },
  { cx: 7.5, cy: 15, r: 2.3 },
  { cx: 12.5, cy: 15, r: 2.3 },
]
