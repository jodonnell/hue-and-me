import { memo } from 'react'
import {
  formatOunces,
  isIngredientProduct,
  productName,
  toUnits,
  type ProductId,
  type StockWarning,
} from '@/src/sim'

/*
 * Bottom-right stock warnings (the UI spec): supplies running low or out, in words as well as
 * color ("Out", "Low"), so no warning relies on color alone.
 */

function amountText(warning: StockWarning): string {
  return isIngredientProduct(warning.product)
    ? `${formatOunces(toUnits(warning.amount))} oz`
    : `${warning.amount} left`
}

interface StockWarningsProps {
  warnings: readonly StockWarning[]
  /** Pings a warning to the partner (a small button on each), while `pingEnabled`. */
  onPing?: (product: ProductId) => void
  pingEnabled?: boolean
}

/** The warnings, or nothing when every supply is fine. */
export const StockWarnings = memo(function StockWarnings({
  warnings,
  onPing,
  pingEnabled = true,
}: StockWarningsProps) {
  if (warnings.length === 0) return null
  return (
    <section className="stock-warnings" aria-label="Stock warnings">
      <ul>
        {warnings.map((w) => (
          <li key={w.product} className={`stock-warning stock-${w.level}`}>
            <span className="stock-level">{w.level === 'out' ? 'Out' : 'Low'}</span>{' '}
            {productName(w.product)}
            {w.level === 'low' && <span className="stock-amount"> ({amountText(w)})</span>}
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
