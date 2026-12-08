import type { DayHud, UnlocksHud } from '@/src/session'
import { CONFIG, colorByCode, type DayStep, type IngredientId, type SheenId } from '@/src/sim'
import { dayClockText } from './dayText'
import { ResultsTable, ShelfReview } from './DayResultsView'

/*
 * The business day on screen: a clock at the top centre (day number, phase and time left) and,
 * before opening and after the day, a panel with what players need then: the forecast, stock and
 * colors before opening (and whether the last day was saved), the day's results, rating and the
 * round-end review after it, and the ready flow (both ready, the host confirms). Purchasing (3.4)
 * joins it later.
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
  /** A review mark: keep a can or throw it away, at the review of day `day`. */
  onReview?: (canId: string, keep: boolean, day: number) => void
  /** Before opening: what became of the last day's autosave, or `null`. */
  saveNote?: string | null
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
  onReview,
  saveNote = null,
  disabled = false,
}: DayPanelProps) {
  if (day.phase !== 'beforeOpening' && day.phase !== 'results') return null
  const results = day.phase === 'results'
  const counting = day.phase === 'beforeOpening' && day.secondsLeft !== null
  const confirmLabel = results ? 'Next day' : 'Open the store'
  const { stock } = day
  const sheens = unlocks.sheens.map((id) => `${sheenName(id)} ${stock.sheens[id]}`)
  const ingredients = (Object.keys(stock.ounces) as IngredientId[])
    .filter((id) => stock.ounces[id] > 0)
    .map((id) => `${ingredientName(id)} ${stock.ounces[id]} oz`)
  const colors = unlocks.colors.map((code) => colorByCode(code)?.name ?? code)
  return (
    <section
      className={results ? 'day-panel day-panel-results' : 'day-panel'}
      aria-labelledby="day-panel-title"
    >
      <h2 id="day-panel-title">{results ? `Day ${day.number} results` : `Day ${day.number}`}</h2>
      {results && day.results ? (
        <>
          <ResultsTable day={day} results={day.results} />
          {day.review && (
            <ShelfReview
              review={day.review}
              partnerName={partnerName}
              onReview={onReview ?? (() => {})}
              disabled={disabled}
            />
          )}
        </>
      ) : (
        <div className="day-forecast">
          <p>
            Forecast: about {day.forecast.min}–{day.forecast.max} cans of paint today.
          </p>
          <p>
            On hand: {stock.emptyCans} empty cans; {sheens.join(', ')}; {ingredients.join(', ')}.
          </p>
          <p>Colors: {colors.join(', ')}.</p>
          {saveNote && <p className="day-save-note">{saveNote}</p>}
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
