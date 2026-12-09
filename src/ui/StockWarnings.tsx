import { memo } from 'react'
import { HUD_LAYOUT } from './hudLayout'
import { stockWarningOrder } from './stockWarningOrder'
import {
  formatOunces,
  isIngredientProduct,
  productName,
  supplyForm,
  toUnits,
  type FrontWarning,
  type ProductId,
  type StockWarning,
} from '@/src/sim'

/*
 * Bottom-right stock warnings (the UI spec): supplies running low or out, in words as well as
 * color ("Out", "Low"), so no warning relies on color alone. 5.10: first the front supplies (the
 * can supply, mixer canisters; 8.4: the base station's resin canister and powder hopper), pointing
 * at the warehouse to fetch a case, a cartridge or a bag (or saying it has none), then the
 * warehouse's own (buy more between days).
 *
 * 6.2: they fit their corner without scrolling: short lines, a warehouse warning left out when the
 * front one already says to buy more (that line gets its Ping), out before low, and only the
 * first `HUD_LAYOUT.bottomRight.alertsShown` in full, the rest named on one line.
 */

/** A front warning's line: "Cans low up front: fetch a case" (from the warehouse). */
function frontWarningText(warning: FrontWarning, mixers = 1): string {
  const name = productName(warning.product)
  const level = warning.level === 'out' ? 'out' : 'low'
  const empty = warning.level === 'out' ? 'empty' : 'low'
  const what =
    warning.product === 'emptyCans'
      ? `Cans ${level} up front`
      : warning.product === 'powder'
        ? `Powder hopper ${empty}`
        : `${name} canister ${empty}${mixers > 1 ? ` (${mixers} mixers)` : ''}`
  if (warning.inWarehouse <= 0) return `${what}: buy more`
  const form = supplyForm(warning.product)
  return `${what}: fetch a ${form}`
}

function amountText(warning: StockWarning): string {
  // 8.1: resin is by the ounce too; powder by the scoop.
  return isIngredientProduct(warning.product) || warning.product === 'resin'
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
  const entries = stockWarningOrder(warnings, front)
  const { alertsShown } = HUD_LAYOUT.bottomRight
  // All of them if they fit, else one fewer and a line naming the rest.
  const shown = entries.length <= alertsShown ? entries.length : alertsShown - 1
  const rest = entries.slice(shown)
  const ping = (product: ProductId) =>
    onPing && (
      <button
        type="button"
        className="stock-ping"
        tabIndex={-1}
        aria-label={`Ping the ${productName(product)} shortage to your partner`}
        title="Ping it to your partner"
        disabled={!pingEnabled}
        onClick={(event) => {
          // Don't keep focus: Space (a second Interact key) would press it again.
          event.currentTarget.blur()
          onPing(product)
        }}
      >
        Ping
      </button>
    )
  return (
    <section className="stock-warnings" aria-label="Stock warnings">
      <ul>
        {entries.slice(0, shown).map((entry) =>
          entry.kind === 'front' ? (
            <li
              key={`front/${entry.warning.product}`}
              className={`stock-warning stock-front stock-${entry.warning.level}`}
            >
              {frontWarningText(entry.warning, entry.mixers)}
              {/* None in the warehouse either: the shortage to ping. */}
              {entry.warning.inWarehouse <= 0 && ping(entry.warning.product)}
            </li>
          ) : (
            <li
              key={entry.warning.product}
              className={`stock-warning stock-${entry.warning.level}`}
            >
              <span className="stock-level">{entry.warning.level === 'out' ? 'Out' : 'Low'}</span>{' '}
              {productName(entry.warning.product)}
              {entry.warning.level === 'low' && (
                <span className="stock-amount"> ({amountText(entry.warning)})</span>
              )}
              <span className="stock-where"> in the warehouse</span>
              {ping(entry.warning.product)}
            </li>
          )
        )}
        {rest.length > 0 && (
          <li className="stock-warning stock-more">
            +{rest.length} more: {rest.map((e) => productName(e.warning.product)).join(', ')}
          </li>
        )}
      </ul>
    </section>
  )
})
