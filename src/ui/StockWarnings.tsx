import { memo } from 'react'
import {
  formatOunces,
  isIngredientProduct,
  productName,
  toUnits,
  isSheenProduct,
  type FrontWarning,
  type ProductId,
  type StockWarning,
} from '@/src/sim'

/*
 * Bottom-right stock warnings (the UI spec): supplies running low or out, in words as well as
 * color ("Out", "Low"), so no warning relies on color alone. 5.10: first the front supplies (the
 * can supply, the sheen supply, mixer canisters), pointing at the warehouse to fetch a case or a
 * cartridge (or saying it has none), then the warehouse's own (buy more between days).
 */

/** A front warning's line: "Cans low up front — fetch a case from the warehouse". */
function frontWarningText(warning: FrontWarning, mixers = 1): string {
  const name = productName(warning.product)
  const level = warning.level === 'out' ? 'out' : 'low'
  const what =
    warning.product === 'emptyCans'
      ? `Cans ${level} up front`
      : isSheenProduct(warning.product)
        ? `${name} ${level} up front`
        : `${name} canister ${warning.level === 'out' ? 'empty' : 'low'}${mixers > 1 ? ` (${mixers} mixers)` : ''}`
  if (warning.inWarehouse <= 0) return `${what} — none in the warehouse, buy more`
  const fetch = isIngredientProduct(warning.product) ? 'a cartridge' : 'a case'
  return `${what} — fetch ${fetch} from the warehouse`
}

/** Canister warnings of one ingredient on several mixers as one (the worst, with the count). */
function groupFront(
  warnings: readonly FrontWarning[]
): { warning: FrontWarning; mixers: number }[] {
  const groups: { warning: FrontWarning; mixers: number }[] = []
  for (const w of warnings) {
    const same = groups.find((g) => g.warning.product === w.product)
    if (!same) groups.push({ warning: w, mixers: 1 })
    else {
      same.mixers++
      if (w.level === 'out') same.warning = w
    }
  }
  return groups
}

function amountText(warning: StockWarning): string {
  return isIngredientProduct(warning.product)
    ? `${formatOunces(toUnits(warning.amount))} oz`
    : `${warning.amount} left`
}

interface StockWarningsProps {
  warnings: readonly StockWarning[]
  /** The front supplies running low (5.10), shown first. */
  front?: readonly FrontWarning[]
  /** Pings a warning to the partner (a small button on each), while `pingEnabled`. */
  onPing?: (product: ProductId) => void
  pingEnabled?: boolean
}

/** The warnings, or nothing when every supply is fine. */
export const StockWarnings = memo(function StockWarnings({
  warnings,
  front = [],
  onPing,
  pingEnabled = true,
}: StockWarningsProps) {
  if (warnings.length === 0 && front.length === 0) return null
  return (
    <section className="stock-warnings" aria-label="Stock warnings">
      <ul>
        {groupFront(front).map(({ warning, mixers }) => (
          <li
            key={`front/${warning.product}`}
            className={`stock-warning stock-front stock-${warning.level}`}
          >
            {frontWarningText(warning, mixers)}
          </li>
        ))}
        {warnings.map((w) => (
          <li key={w.product} className={`stock-warning stock-${w.level}`}>
            <span className="stock-level">{w.level === 'out' ? 'Out' : 'Low'}</span>{' '}
            {productName(w.product)}
            {w.level === 'low' && <span className="stock-amount"> ({amountText(w)})</span>}
            <span className="stock-where"> in the warehouse</span>
            {onPing && (
              <button
                type="button"
                className="stock-ping"
                tabIndex={-1}
                aria-label={`Ping the ${productName(w.product)} shortage to your partner`}
                title="Ping it to your partner"
                disabled={!pingEnabled}
                onClick={(event) => {
                  // Don't keep focus: Space (a second Interact key) would press it again.
                  event.currentTarget.blur()
                  onPing(w.product)
                }}
              >
                Ping
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
})
