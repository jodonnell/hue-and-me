import { CONFIG, type IngredientId } from '@/src/sim'

/** SVG paths (in a 20×20 box) for each ingredient symbol, so no choice depends on color. */
const SYMBOL_SHAPES = {
  circle: <circle cx="10" cy="10" r="6.5" />,
  sun: (
    <>
      <circle cx="10" cy="10" r="4" />
      <path d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3M4 4l2.1 2.1M13.9 13.9L16 16M4 16l2.1-2.1M13.9 6.1L16 4" />
    </>
  ),
  drop: <path d="M10 2.5C7 7 5 9.6 5 12.4a5 5 0 0 0 10 0C15 9.6 13 7 10 2.5z" />,
  heart: (
    <path d="M10 16.5S3 12.3 3 7.6A3.6 3.6 0 0 1 10 6a3.6 3.6 0 0 1 7 1.6c0 4.7-7 8.9-7 8.9z" />
  ),
  square: <rect x="4" y="4" width="12" height="12" rx="1.5" />,
} as const

/** An ingredient's symbol (the Mixing spec's accessibility rules), drawn in its display color with an outline. */
export function IngredientSymbol({ ingredient }: { ingredient: IngredientId }) {
  const definition = CONFIG.ingredients.find((i) => i.id === ingredient)
  if (!definition) return null
  const fill = `#${definition.swatch.toString(16).padStart(6, '0')}`
  return (
    <svg
      className="ingredient-symbol"
      viewBox="0 0 20 20"
      width="20"
      height="20"
      aria-hidden="true"
      fill={fill}
      stroke="#2b2620"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {SYMBOL_SHAPES[definition.symbol]}
    </svg>
  )
}
