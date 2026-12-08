import { isIngredientProduct, productName, type StockWarning } from '@/src/sim'

/*
 * Bottom-right stock warnings (the UI spec): supplies running low or out, in words as well as
 * color ("Out", "Low"), so no warning relies on color alone.
 */

function amountText(warning: StockWarning): string {
  return isIngredientProduct(warning.product) ? `${warning.amount} oz` : `${warning.amount} left`
}

/** The warnings, or nothing when every supply is fine. */
export function StockWarnings({ warnings }: { warnings: readonly StockWarning[] }) {
  if (warnings.length === 0) return null
  return (
    <section className="stock-warnings" aria-label="Stock warnings">
      <ul>
        {warnings.map((w) => (
          <li key={w.product} className={`stock-warning stock-${w.level}`}>
            <span className="stock-level">{w.level === 'out' ? 'Out' : 'Low'}</span>{' '}
            {productName(w.product)}
            {w.level === 'low' && <span className="stock-amount"> ({amountText(w)})</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
