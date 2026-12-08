import type { DayHud, ReviewHud } from '@/src/session'
import { purchasesTotal, type DayResults, type StoreStats } from '@/src/sim'
import { clockText, moneyText, ratingText, reviewCanName, reviewCanPlace } from './dayText'

/*
 * The end of the day (the Days and Pricing specs): the day's results with its rating, and the
 * round-end review, where both players see every can, keep it or throw it away, and completed
 * paint has to fit on the shelf. The sim checks every mark (`reviewCan`); a change clears both
 * ready marks, so both players agree to the final list.
 */

/** The day's results: today against all days, then the day's single figures and its rating. */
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
    ['Cash', moneyText(results.cash)],
    ...(results.creditOwed > 0
      ? [['Supplier credit owed', moneyText(results.creditOwed)] as [string, string]]
      : []),
    ['Lifetime sales', moneyText(results.lifetimeSales)],
  ]
  return (
    <>
      <p className={`day-rating rating-${results.rating ?? 'none'}`} role="status">
        Rating: <strong>{ratingText(results.rating)}</strong>
      </p>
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
    </>
  )
}

interface ShelfReviewProps {
  review: ReviewHud
  partnerName: string
  onReview: (canId: string, keep: boolean, day: number) => void
  disabled: boolean
}

/** The round-end review: every can, kept or thrown away, and how full the shelf will be. */
export function ShelfReview({ review, partnerName, onReview, disabled }: ShelfReviewProps) {
  return (
    <section className="day-review" aria-labelledby="day-review-title">
      <h3 id="day-review-title">Paint to keep</h3>
      <p className="day-review-shelf">
        Shelf: {review.shelfUsed} of {review.shelfCapacity} used. Finished paint must go on the
        shelf or be thrown away; anything else stays where it is.
      </p>
      {review.cans.length === 0 ? (
        <p>No cans left in the store.</p>
      ) : (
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
      )}
    </section>
  )
}
