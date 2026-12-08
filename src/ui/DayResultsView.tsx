import type { DayHud, ReviewHud } from '@/src/session'
import { purchasesTotal, type DayResults, type StoreStats } from '@/src/sim'
import type { CSSProperties } from 'react'
import { celebrationFor, type Rating } from './celebration'
import { clockText, moneyText, ratingText, reviewCanName, reviewCanPlace } from './dayText'

/*
 * The end of the day (the Days and Pricing specs, made shorter in 5.8): the rating, customers
 * served and lost, the money made and the cash, with everything else (today against all days,
 * costs, stored value, time per order, profit) behind "Details"; and the round-end review in one
 * line, where either player can open the list and keep a can or throw it away (completed paint has
 * to fit on the shelf). The sim checks every mark (`reviewCan`); a change clears both ready
 * marks, so both players agree to the final list.
 */

/**
 * The day's results: the rating and four figures (served, lost, money made, cash), then the rest
 * behind "Details", collapsed: today against all days and the day's other figures.
 */
export function ResultsTable({ day, results }: { day: DayHud; results: DayResults }) {
  const { stats, totals } = day
  // The review's throw-aways are waste once confirmed: count them in both columns already.
  const pending = results.waste - stats.waste
  const rows: [string, (s: StoreStats) => string][] = [
    ['Customers served', (s) => String(s.customersServed)],
    ['Customers lost', (s) => String(s.customersLost)],
    ['Cans sold', (s) => String(s.cansSold)],
    ['Sales', (s) => moneyText(s.sales)],
    ['Tips', (s) => moneyText(s.tips)],
    ['Material cost', (s) => moneyText(s.materialCost)],
    ['Waste', (s) => moneyText(s.waste + pending)],
  ]
  // Purchases (3.4) aren't part of operating profit: listed only once something was bought.
  if (purchasesTotal(totals) > 0) {
    rows.push(['Purchases', (s) => moneyText(purchasesTotal(s))])
  }
  // The supplier credit (3.6): supplies taken on credit and what was repaid from sales.
  if (totals.creditTaken > 0) {
    rows.push(['Supplier credit', (s) => moneyText(s.creditTaken)])
    rows.push(['Credit repaid', (s) => moneyText(s.creditRepaid)])
  }
  const figures: [string, string][] = [
    ['Stored paint value', moneyText(results.storedValue)],
    ...(results.workInProgress > 0
      ? [['Unfinished cans value', moneyText(results.workInProgress)] as [string, string]]
      : []),
    [
      'Average time per order',
      results.averageFulfilmentSeconds === null ? '–' : clockText(results.averageFulfilmentSeconds),
    ],
    [
      'Satisfaction',
      results.satisfactionPercent === null ? '–' : `${results.satisfactionPercent}%`,
    ],
    ['Operating profit', moneyText(results.operatingProfit)],
    ...(results.creditOwed > 0
      ? [['Supplier credit owed', moneyText(results.creditOwed)] as [string, string]]
      : []),
    ['Lifetime sales', moneyText(results.lifetimeSales)],
  ]
  return (
    <>
      <ResultsCelebration rating={results.rating} />
      <p className={`day-rating rating-${results.rating ?? 'none'}`} role="status">
        Rating: <strong>{ratingText(results.rating)}</strong>
      </p>
      <dl className="day-summary" aria-label="Today">
        <div>
          <dt>Served</dt>
          <dd>{results.customersServed}</dd>
        </div>
        <div className={results.customersLost > 0 ? 'day-summary-lost' : undefined}>
          <dt>Lost</dt>
          <dd>{results.customersLost}</dd>
        </div>
        <div>
          <dt>Money made</dt>
          <dd>{moneyText(results.sales + results.tips)}</dd>
        </div>
        <div>
          <dt>Cash</dt>
          <dd>{moneyText(results.cash)}</dd>
        </div>
      </dl>
      <details className="day-details">
        <summary>Details</summary>
        <table className="day-results">
          <thead>
            <tr>
              <td />
              <th scope="col">Today</th>
              <th scope="col">All days</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, value]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{value(stats)}</td>
                <td>{value(totals)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="day-figures">
          {figures.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  )
}

/** A paint splat with a few flecks, in a 20×20 box (filled with the current color). */
const SPLAT_PATH =
  'M10 3.2c1.6 0 2.4 1.6 3.8 1.7s2.9-.9 3.6.6-.9 2.6-.6 4.1 2 2.3 1.1 3.7-2.8.6-3.9 1.6-.9 3.1-2.6 3.3-2.1-2-3.7-2.2-3 1.3-4.2.2.3-2.6-.4-3.9-2.6-1.8-2-3.4 2.4-1.2 2.8-2.7-.6-3.1.9-3.6 2.1.9 3.2.5S8.4 3.2 10 3.2z'

/**
 * The banner over a rated day's results: what kind of day it was, with paint splats landing round
 * it (`celebrationFor`). Decorative: the rating line under it says the same to screen readers.
 */
export function ResultsCelebration({ rating }: { rating: Rating }) {
  const celebration = celebrationFor(rating)
  if (!celebration) return null
  return (
    <div className={`day-celebration rating-${celebration.rating}`} aria-hidden="true">
      {celebration.splats.map((splat, i) => (
        <svg
          key={i}
          className="day-celebration-splat"
          viewBox="0 0 20 20"
          style={
            {
              left: splat.side === 'left' ? `${splat.inset}rem` : `calc(100% - ${splat.inset}rem)`,
              top: `${splat.top}%`,
              width: `${splat.size}rem`,
              height: `${splat.size}rem`,
              color: splat.color,
              animationDelay: `${splat.delayMs}ms`,
              '--splat-turn': `${splat.rotate}deg`,
            } as CSSProperties
          }
        >
          <path d={SPLAT_PATH} fill="currentColor" />
          <circle cx="18.2" cy="17.6" r="1.1" fill="currentColor" />
          <circle cx="2" cy="16.4" r="0.8" fill="currentColor" />
        </svg>
      ))}
      <span className="day-celebration-title">{celebration.title}</span>
    </div>
  )
}

interface ShelfReviewProps {
  review: ReviewHud
  partnerName: string
  onReview: (canId: string, keep: boolean, day: number) => void
  disabled: boolean
}

/**
 * The round-end review in one line (what's kept, what's thrown away, how full the shelf will be),
 * opening to every can with Keep and Throw away. Nothing when no cans are left in the store.
 */
export function ShelfReview({ review, partnerName, onReview, disabled }: ShelfReviewProps) {
  if (review.cans.length === 0) return null
  const kept = review.cans.filter((can) => can.keep).length
  const thrown = review.cans.length - kept
  const cans = (n: number) => (n === 1 ? '1 can' : `${n} cans`)
  return (
    <details className="day-review">
      <summary>
        Leftover paint: {cans(kept)} kept
        {thrown > 0 && <>, {cans(thrown)} thrown away</>} (shelf {review.shelfUsed} of{' '}
        {review.shelfCapacity}). <span className="day-review-change">Change</span>
      </summary>
      <p className="day-review-shelf">
        Finished paint must go on the shelf or be thrown away; anything else stays where it is.
      </p>
      <ul className="day-review-list">
        {review.cans.map((can) => (
          <li key={can.id} className={can.keep ? 'kept' : 'thrown'}>
            <span className="day-review-name">
              {reviewCanName(can)}{' '}
              <span className="day-review-place">
                ({reviewCanPlace(can, partnerName)}, {moneyText(can.cost)})
              </span>
            </span>
            <span className="day-review-choice" role="group" aria-label={reviewCanName(can)}>
              <button
                type="button"
                className="small-button"
                aria-pressed={can.keep}
                disabled={disabled || (!can.keep && !can.canKeep)}
                title={!can.keep && !can.canKeep ? 'The shelf is full.' : undefined}
                onClick={() => onReview(can.id, true, review.day)}
              >
                Keep
              </button>
              <button
                type="button"
                className="small-button"
                aria-pressed={!can.keep}
                disabled={disabled}
                onClick={() => onReview(can.id, false, review.day)}
              >
                Throw away
              </button>
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
