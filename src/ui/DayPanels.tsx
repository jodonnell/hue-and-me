import type { DayHud, UnlocksHud } from '@/src/session'
import { CONFIG, colorByCode, type DayStep, type IngredientId, type SheenId } from '@/src/sim'
import { dayClockText } from './dayText'

/*
 * The business day on screen: a clock at the top centre (day number, phase and time left) and,
 * before opening and after the day, a small panel with what players need then: the forecast,
 * stock and colors before opening, the day's totals after it, and the ready flow (both ready,
 * the host confirms). Kept simple on purpose; later subtasks replace the panel with the full
 * results and purchasing screens.
 */

/** The clock at the top centre. */
export function DayClock({ day }: { day: DayHud }) {
  const hint =
    day.phase === 'afterHours'
      ? 'Doors closed: finish the orders and get paint ready for tomorrow.'
      : day.phase === 'lightsOut'
        ? 'Lights out: anyone still waiting goes home.'
        : null
  return (
    <section className={`day-clock phase-${day.phase}`} aria-label="Day">
      <p className="day-clock-time" role="timer" aria-live="off">
        {dayClockText(day)}
      </p>
      {hint && <p className="day-clock-hint">{hint}</p>}
    </section>
  )
}

function sheenName(id: SheenId): string {
  return CONFIG.sheens.find((s) => s.id === id)?.name ?? id
}

function ingredientName(id: IngredientId): string {
  return CONFIG.ingredients.find((i) => i.id === id)?.name ?? id
}

interface DayPanelProps {
  day: DayHud
  unlocks: UnlocksHud
  partnerName: string
  /** Who confirms: this player (the host, or solo), or the partner. */
  confirms: boolean
  /** Name of whoever confirms, when it's the partner. */
  hostName: string
  /** Ready (or not) for the step the panel shows (`DayHud.readyFor`). */
  onReady: (ready: boolean, readyFor: DayStep) => void
  /** The host's confirmation; `null` for the guest. */
  onConfirm: (() => void) | null
  /** Buttons are disabled (the game is paused). */
  disabled?: boolean
}

/** The panel before opening and with the day's results; nothing at other times. */
export function DayPanel({
  day,
  unlocks,
  partnerName,
  confirms,
  hostName,
  onReady,
  onConfirm,
  disabled = false,
}: DayPanelProps) {
  if (day.phase !== 'beforeOpening' && day.phase !== 'results') return null
  const results = day.phase === 'results'
  const counting = day.phase === 'beforeOpening' && day.secondsLeft !== null
  const confirmLabel = results ? 'Next day' : 'Open the store'
  const { stats, totals, stock } = day
  const rows: [string, (s: typeof stats) => string][] = [
    ['Customers served', (s) => String(s.customersServed)],
    ['Customers lost', (s) => String(s.customersLost)],
    ['Cans sold', (s) => String(s.cansSold)],
    ['Sales', (s) => `$${s.sales}`],
    ['Tips', (s) => `$${s.tips}`],
  ]
  const sheens = unlocks.sheens.map((id) => `${sheenName(id)} ${stock.sheens[id]}`)
  const ingredients = (Object.keys(stock.ounces) as IngredientId[])
    .filter((id) => stock.ounces[id] > 0)
    .map((id) => `${ingredientName(id)} ${stock.ounces[id]} oz`)
  const colors = unlocks.colors.map((code) => colorByCode(code)?.name ?? code)
  return (
    <section className="day-panel" aria-labelledby="day-panel-title">
      <h2 id="day-panel-title">{results ? `Day ${day.number} results` : `Day ${day.number}`}</h2>
      {results ? (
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
      ) : (
        <div className="day-forecast">
          <p>
            Forecast: about {day.forecast.min}–{day.forecast.max} cans of paint today.
          </p>
          <p>
            On hand: {stock.emptyCans} empty cans; {sheens.join(', ')}; {ingredients.join(', ')}.
          </p>
          <p>Colors: {colors.join(', ')}.</p>
        </div>
      )}
      {counting ? (
        <p className="day-countdown" role="status">
          Opening in {day.secondsLeft}…
        </p>
      ) : (
        <>
          <ul className="day-ready" aria-label="Ready">
            <li>You: {day.selfReady ? 'ready' : 'not ready'}</li>
            <li>
              {partnerName}: {day.partnerReady ? 'ready' : 'not ready'}
            </li>
          </ul>
          <div className="pause-actions">
            <button
              type="button"
              className="action-button"
              disabled={disabled}
              aria-pressed={day.selfReady}
              onClick={() => day.readyFor && onReady(!day.selfReady, day.readyFor)}
            >
              {day.selfReady ? 'Not ready' : 'Ready'}
            </button>
            {confirms && onConfirm && (
              <button
                type="button"
                className="action-button"
                disabled={disabled || !day.canConfirm}
                onClick={onConfirm}
              >
                {confirmLabel}
              </button>
            )}
          </div>
          {!confirms && day.canConfirm && (
            <p className="day-wait" role="status">
              Waiting for {hostName} to {results ? 'start the next day' : 'open the store'}.
            </p>
          )}
        </>
      )}
    </section>
  )
}
