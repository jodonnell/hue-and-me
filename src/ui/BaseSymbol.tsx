import { baseIngredient, type BaseIngredientId } from '@/src/render/baseLook'
import { cssColor } from './prompts'

/** A wave across a 20×20 box at height `y` (water's symbol has three). */
const wave = (y: number) => `M3 ${y}q2.75 -3 5.5 0t5.5 0t3 -0.4`

/** SVG shapes (in a 20×20 box) for each base ingredient's symbol, like the pigments' ones. */
const SHAPES = {
  wave: (
    <g fill="none">
      {[6, 10.5, 15].map((y) => (
        <path key={y} d={wave(y)} strokeWidth="3.6" />
      ))}
      {[6, 10.5, 15].map((y) => (
        <path key={`in${y}`} d={wave(y)} strokeWidth="1.8" stroke="currentColor" />
      ))}
    </g>
  ),
  hexagon: <path d="M16.06 13.5L10 17L3.94 13.5V6.5L10 3L16.06 6.5Z" />,
  grains: (
    <>
      <circle cx="10" cy="5.5" r="2.3" />
      <circle cx="5.5" cy="10" r="2.3" />
      <circle cx="14.5" cy="10" r="2.3" />
      <circle cx="7.5" cy="15" r="2.3" />
      <circle cx="12.5" cy="15" r="2.3" />
    </>
  ),
} as const

/**
 * A base ingredient's symbol (8.2, the Mixing spec's colorblind rule): water's waves, resin's
 * hexagon, matting powder's grains, drawn in its colour with an outline (the same shapes as the
 * station's labels in the store).
 */
export function BaseSymbol({ ingredient }: { ingredient: BaseIngredientId }) {
  const look = baseIngredient(ingredient)
  const fill = cssColor(look.color)
  return (
    <svg
      className="ingredient-symbol base-symbol"
      viewBox="0 0 20 20"
      width="20"
      height="20"
      aria-hidden="true"
      fill={fill}
      color={fill}
      stroke="#2b2620"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-symbol={look.symbol}
    >
      {SHAPES[look.symbol]}
    </svg>
  )
}
