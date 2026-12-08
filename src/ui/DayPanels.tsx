import { memo, useState } from 'react'
import type { DayHud, EndDayHud, UnlocksHud } from '@/src/session'
import {
  CONFIG,
  colorByCode,
  formatOunces,
  type DayStep,
  type IngredientId,
  type SheenId,
} from '@/src/sim'
import { ArrangeTab, type MoveMachineHandler } from './ArrangeView'
import { dayClockText } from './dayText'
import { ResultsTable, ShelfReview } from './DayResultsView'
import {
  CartSummary,
  CreditOffer,
  EquipmentTab,
  ExpansionTab,
  ForecastView,
  ShopTab,
  StorageTab,
  type CartChangeHandler,
} from './ShopView'
import { unlockCondition, unlockIdText, unlockRuleName } from './unlockText'

/*
 * The business day on screen: a clock at the top centre (day number, phase and time left) and,
 * before opening and after the day, a panel with what players need then: the forecast, stock and
 * colors before opening (and whether the last day was saved), the day's results, rating and the
 * round-end review after it, and the ready flow (both ready, the host confirms). Both times the
 * panel also has the shared shop's tabs (cans, sheens, ingredients, storage, equipment) and the
 * cart, which the host's confirm buys, and the arrange tab, where either player moves the machines
 * they bought.
 */

/** The clock at the top centre. */
export const DayClock = memo(function DayClock({
  day,
  tutorial = false,
}: {
  day: DayHud
  tutorial?: boolean
}) {
  // The tutorial's clock doesn't run (5.5): say so rather than show a frozen time.
  if (tutorial) {
    return (
      <section className={`day-clock phase-${day.phase}`} aria-label="Tutorial">
        <p className="day-clock-time">Tutorial</p>
        <p className="day-clock-hint">No clock: take your time.</p>
      </section>
    )
  }
  const hint =
    day.phase === 'afterHours'
      ? 'Doors closed: finish the orders.'
      : day.phase === 'lightsOut'
        ? 'Anyone still waiting goes home.'
        : null
  return (
    <section className={`day-clock phase-${day.phase}`} aria-label={`Day ${day.number}`}>
      <p className="day-clock-time" role="timer" aria-live="off">
        {dayClockText(day)}
      </p>
      {hint && <p className="day-clock-hint">{hint}</p>}
    </section>
  )
})

/**
 * After hours, at the top right: "End day" (4.4). Lights out comes once both players have chosen
 * it (solo: one press), so each sees the other's choice and either can take theirs back. Customers
 * still waiting then leave as lost, so the button warns while anyone is.
 */
export function EndDayControl({
  endDay,
  partnerName,
  solo = false,
  onVote,
  disabled = false,
}: {
  endDay: EndDayHud
  partnerName: string
  /** Playing alone: one press ends the day, and there's no partner to show. */
  solo?: boolean
  /** Chooses (or unchooses) to end day `day` early. */
  onVote: (day: number, vote: boolean) => void
  disabled?: boolean
}) {
  const { selfVoted, partnerVoted, waiting } = endDay
  const people = waiting === 1 ? '1 customer still waiting' : `${waiting} customers still waiting`
  return (
    <section className="end-day" aria-label="End the day">
      <button
        type="button"
        className={selfVoted ? 'action-button end-day-chosen' : 'action-button'}
        aria-pressed={selfVoted}
        disabled={disabled}
        onClick={() => onVote(endDay.day, !selfVoted)}
      >
        {selfVoted ? 'End day ✓' : 'End day'}
      </button>
      {!solo && (
        <p className="end-day-status" aria-live="polite">
          {selfVoted
            ? partnerVoted
              ? 'Both ready: lights out.'
              : `Waiting for ${partnerName}. Press again to keep working.`
            : partnerVoted
              ? `${partnerName} wants to end the day.`
              : `Both of you must choose it.`}
        </p>
      )}
      {waiting > 0 && <p className="end-day-warning">{people} will leave and count as lost.</p>}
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
  /** A shop button: packages added to the shared cart, or taken out. */
  onCartChange?: CartChangeHandler
  /** The arrange tab: a bought machine moved or turned. */
  onMoveMachine?: MoveMachineHandler
  /** Before opening: what became of the last day's autosave, or `null`. */
  saveNote?: string | null
  /** Buttons are disabled (the game is paused). */
  disabled?: boolean
  /** The tutorial's shop (5.5): no forecast or coming unlocks (it isn't a real day). */
  tutorial?: boolean
}

type DayTab =
  'main' | 'emptyCans' | 'sheen' | 'ingredient' | 'storage' | 'equipment' | 'expansion' | 'arrange'

const SHOP_TABS: [DayTab, string][] = [
  ['emptyCans', 'Cans'],
  ['sheen', 'Sheens'],
  ['ingredient', 'Ingredients'],
  ['storage', 'Storage'],
  ['equipment', 'Equipment'],
  ['expansion', 'Expansion'],
  ['arrange', 'Arrange'],
]

/** The panel before opening and with the day's results; nothing at other times. */
export function DayPanel(props: DayPanelProps) {
  const { day } = props
  if (day.phase !== 'beforeOpening' && day.phase !== 'results') return null
  // A fresh panel (first tab) for each step.
  return <DayPanelContent key={`${day.number}-${day.phase}`} {...props} />
}

function DayPanelContent({
  day,
  unlocks,
  partnerName,
  confirms,
  hostName,
  onReady,
  onConfirm,
  onReview,
  onCartChange,
  onMoveMachine,
  saveNote = null,
  disabled = false,
  tutorial = false,
}: DayPanelProps) {
  const [chosenTab, setTab] = useState<DayTab>('main')
  const results = day.phase === 'results'
  const counting = day.phase === 'beforeOpening' && day.secondsLeft !== null
  const confirmLabel = results ? 'Next day' : 'Open the store'
  const { shop } = day
  const tab = shop ? chosenTab : 'main'
  const tabs: [DayTab, string][] = [['main', results ? 'Results' : 'Today'], ...SHOP_TABS]
  const onChange: CartChangeHandler = onCartChange ?? (() => {})
  return (
    <section className="day-panel day-panel-wide" aria-labelledby="day-panel-title">
      <h2 id="day-panel-title">{results ? `Day ${day.number} results` : `Day ${day.number}`}</h2>
      {shop && (
        <div className="day-tabs" role="tablist" aria-label="Between days">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`day-tab-${id}`}
              aria-selected={tab === id}
              aria-controls="day-tab-panel"
              className="day-tab"
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div
        id="day-tab-panel"
        className="day-tab-panel"
        {...(shop ? { role: 'tabpanel', 'aria-labelledby': `day-tab-${tab}` } : {})}
      >
        {tab === 'main' ? (
          results && day.results ? (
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
            <BeforeOpening day={day} unlocks={unlocks} saveNote={saveNote} tutorial={tutorial} />
          )
        ) : tab === 'storage' && shop ? (
          <StorageTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : tab === 'equipment' && shop ? (
          <EquipmentTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : tab === 'expansion' && shop ? (
          <ExpansionTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : tab === 'arrange' ? (
          day.arrange && (
            <ArrangeTab
              arrange={day.arrange}
              onMove={onMoveMachine ?? (() => {})}
              disabled={disabled}
            />
          )
        ) : shop && tab !== 'storage' && tab !== 'equipment' && tab !== 'expansion' ? (
          <>
            {!tutorial && (
              <ForecastView forecast={day.forecast} today={!results} notYet={day.forecastNotYet} />
            )}
            <ShopTab
              kind={tab}
              shop={shop}
              forecast={tutorial ? null : day.forecast}
              onChange={onChange}
              disabled={disabled}
            />
          </>
        ) : null}
      </div>
      {shop && <CreditOffer shop={shop} onChange={onChange} disabled={disabled} />}
      {shop && <CartSummary day={day} shop={shop} />}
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

/** Before opening: the forecast, what's on hand, the colors and the autosave note. */
function BeforeOpening({
  day,
  unlocks,
  saveNote,
  tutorial,
}: {
  day: DayHud
  unlocks: UnlocksHud
  saveNote: string | null
  tutorial: boolean
}) {
  const { stock } = day
  const sheens = unlocks.sheens.map((id) => `${sheenName(id)} ${stock.sheens[id]}`)
  const ingredients = (Object.keys(stock.ounces) as IngredientId[])
    .filter((id) => stock.ounces[id] > 0)
    .map((id) => `${ingredientName(id)} ${formatOunces(stock.ounces[id])} oz`)
  const colors = unlocks.colors.map((code) => colorByCode(code)?.name ?? code)
  // What unlocks next: the pending rules with the earliest day.
  const coming = day.comingUnlocks.flatMap((id) => CONFIG.unlocks.filter((r) => r.id === id))
  const soonest = Math.min(...coming.map((r) => Math.max(r.fromDay, day.number)))
  const next = coming.filter((r) => Math.max(r.fromDay, day.number) === soonest)
  return (
    <div className="day-forecast">
      {day.newUnlocks.length > 0 && (
        <div className="day-unlocks" role="status">
          <p>
            <strong>New today:</strong>
          </p>
          <ul>
            {day.newUnlocks.map((id) => (
              <li key={id}>{unlockIdText(id)}</li>
            ))}
          </ul>
        </div>
      )}
      {!tutorial && <ForecastView forecast={day.forecast} today />}
      <p>
        On hand: {stock.emptyCans} empty cans; {sheens.join(', ')};{' '}
        {ingredients.length > 0 ? ingredients.join(', ') : 'no ingredients'}.
      </p>
      <p>Colors: {colors.join(', ')}.</p>
      {!tutorial && next.length > 0 && (
        <p className="day-coming">
          Coming up:{' '}
          {next.map((r) => `${unlockRuleName(r)} (${unlockCondition(r, day.number)})`).join('; ')}.
        </p>
      )}
      {saveNote && <p className="day-save-note">{saveNote}</p>}
    </div>
  )
}
