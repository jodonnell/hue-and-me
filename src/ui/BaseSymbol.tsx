import { GRAINS, HEXAGON_PATH, WAVE_ROWS, wavePath } from '@/src/render/art/symbolPaths'
import { baseIngredient, type BaseIngredientId } from '@/src/render/baseLook'
import { cssColor } from './prompts'

/** SVG shapes (in a 20×20 box) for each base ingredient's symbol, like the pigments' ones. */
const SHAPES = {
  wave: (
    <g fill="none">
      {WAVE_ROWS.map((y) => (
        <path key={y} d={wavePath(y)} strokeWidth="3.6" />
      ))}
      {WAVE_ROWS.map((y) => (
        <path key={`in${y}`} d={wavePath(y)} strokeWidth="1.8" stroke="currentColor" />
      ))}
    </g>
  ),
  hexagon: <path d={HEXAGON_PATH} />,
  grains: (
    <>
      {GRAINS.map((grain, i) => (
        <circle key={i} cx={grain.cx} cy={grain.cy} r={grain.r} />
      ))}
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
