import { INGREDIENT_SYMBOL_PARTS, type SymbolPart } from '@/src/render/art/symbolPaths'
import { CONFIG, type IngredientId } from '@/src/sim'
import { cssColor } from './prompts'

/** A symbol's shape as SVG. */
function Part({ part }: { part: SymbolPart }) {
  switch (part.kind) {
    case 'circle':
      return <circle cx={part.cx} cy={part.cy} r={part.r} />
    case 'rect':
      return <rect x={part.x} y={part.y} width={part.width} height={part.height} rx={part.rx} />
    case 'path':
      return <path d={part.d} />
  }
}

/** An ingredient's symbol (the Mixing spec's accessibility rules), drawn in its display color with an outline. */
export function IngredientSymbol({ ingredient }: { ingredient: IngredientId }) {
  const definition = CONFIG.ingredients.find((i) => i.id === ingredient)
  if (!definition) return null
  const fill = cssColor(definition.swatch)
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
      {INGREDIENT_SYMBOL_PARTS[definition.symbol].map((part, i) => (
        <Part key={i} part={part} />
      ))}
    </svg>
  )
}
