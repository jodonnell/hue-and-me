import { Graphics } from 'pixi.js'
import type { IngredientDefinition } from '@/src/sim'
import type { BaseSymbol } from '../baseLook'
import { EDGE } from './kit'
import { GRAINS, INGREDIENT_SYMBOL_PARTS, WAVE_ROWS } from './symbolPaths'

/*
 * The ingredients' symbols as the store draws them (see `drawArt.ts`; the shapes are in
 * `symbolPaths.ts`).
 */

/**
 * An ingredient's symbol (`art/symbolPaths.ts`, the same shapes as the HTML panels'
 * `IngredientSymbol`), `size` pixels across, centred on (x, y), filled with `fill` and outlined in
 * ink.
 */
export function ingredientSymbol(
  g: Graphics,
  symbol: IngredientDefinition['symbol'],
  x: number,
  y: number,
  size: number,
  fill: number
): void {
  const s = size / 20
  const stroke = { width: Math.max(1, 1.5 * s), color: EDGE, join: 'round' as const }
  // Shapes in a 20×20 box centred on (10, 10), like the SVG ones.
  const at = (px: number, py: number): [number, number] => [x + (px - 10) * s, y + (py - 10) * s]
  switch (symbol) {
    case 'circle':
    case 'square':
      for (const part of INGREDIENT_SYMBOL_PARTS[symbol]) {
        if (part.kind === 'circle') g.circle(...at(part.cx, part.cy), part.r * s)
        else if (part.kind === 'rect') {
          g.roundRect(...at(part.x, part.y), part.width * s, part.height * s, part.rx * s)
        }
        g.fill(fill).stroke(stroke)
      }
      break
    case 'sun':
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        g.moveTo(...at(10 + Math.cos(a) * 5.5, 10 + Math.sin(a) * 5.5)).lineTo(
          ...at(10 + Math.cos(a) * 8.5, 10 + Math.sin(a) * 8.5)
        )
      }
      g.stroke({ ...stroke, cap: 'round' })
      g.circle(x, y, 4 * s)
        .fill(fill)
        .stroke(stroke)
      break
    case 'drop':
      g.moveTo(...at(10, 2.5))
        .bezierCurveTo(...at(7, 7), ...at(5, 9.6), ...at(5, 12.4))
        .bezierCurveTo(...at(5, 15.2), ...at(7.2, 17.4), ...at(10, 17.4))
        .bezierCurveTo(...at(12.8, 17.4), ...at(15, 15.2), ...at(15, 12.4))
        .bezierCurveTo(...at(15, 9.6), ...at(13, 7), ...at(10, 2.5))
        .closePath()
        .fill(fill)
        .stroke(stroke)
      break
    case 'heart':
      g.moveTo(...at(10, 16.5))
        .bezierCurveTo(...at(10, 16.5), ...at(3, 12.3), ...at(3, 7.6))
        .bezierCurveTo(...at(3, 4.2), ...at(8, 3.2), ...at(10, 6))
        .bezierCurveTo(...at(12, 3.2), ...at(17, 4.2), ...at(17, 7.6))
        .bezierCurveTo(...at(17, 12.3), ...at(10, 16.5), ...at(10, 16.5))
        .closePath()
        .fill(fill)
        .stroke(stroke)
      break
  }
}

/**
 * A base ingredient's symbol (8.2; `art/symbolPaths.ts`, as the panel's `BaseSymbol`): water's
 * three waves, resin's hexagon, matting powder's grains. `size` pixels across, centred on (x, y).
 */
export function baseSymbol(
  g: Graphics,
  symbol: BaseSymbol,
  x: number,
  y: number,
  size: number,
  fill: number
): void {
  const s = size / 20
  const stroke = { width: Math.max(1, 1.5 * s), color: EDGE, join: 'round' as const }
  const at = (px: number, py: number): [number, number] => [x + (px - 10) * s, y + (py - 10) * s]
  switch (symbol) {
    case 'wave': {
      // Three waves, an ink outline under a stroke in the fill colour.
      const waves = () => {
        for (const py of WAVE_ROWS) {
          g.moveTo(...at(3, py))
            .quadraticCurveTo(...at(5.75, py - 3), ...at(8.5, py))
            .quadraticCurveTo(...at(11.25, py + 3), ...at(14, py))
            .quadraticCurveTo(...at(15.5, py - 1.6), ...at(17, py - 0.4))
        }
      }
      waves()
      g.stroke({ width: Math.max(2, 3.6 * s), color: EDGE, cap: 'round' })
      waves()
      g.stroke({ width: Math.max(1, 1.8 * s), color: fill, cap: 'round' })
      break
    }
    case 'hexagon': {
      const points: number[] = []
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3
        points.push(...at(10 + Math.cos(a) * 7, 10 + Math.sin(a) * 7))
      }
      g.poly(points).fill(fill).stroke(stroke)
      break
    }
    case 'grains':
      for (const grain of GRAINS) {
        g.circle(...at(grain.cx, grain.cy), grain.r * s)
          .fill(fill)
          .stroke(stroke)
      }
      break
  }
}
