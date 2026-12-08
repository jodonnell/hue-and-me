import { memo, useState } from 'react'
import type { DayHud, EndDayHud, ShopHud } from '@/src/session'
import { unlockRule, type DayStep } from '@/src/sim'
import { ArrangeTab, type MoveMachineHandler } from './ArrangeView'
import { dayClockText } from './dayText'
import { ResultsTable, ShelfReview } from './DayResultsView'
import {
  CartSummary,
  CreditOffer,
  EquipmentTab,
  ExpansionTab,
  StorageTab,
  SuppliesView,
  type CartChangeHandler,
} from './ShopView'
import { unlockRuleName } from './unlockText'

/*
 * The business day on screen: a clock at the top centre (day number, phase and time left) and,
 * before opening and after the day, a panel with only what players need then (5.8): what's new
 * today and whether the last day was saved before opening; a short results summary with the rest
 * behind "Details" and the round-end review in one line after the day; the supplies with
 * "Restock" (the everyday shop); and, out of the way under "Upgrades", the machines, shelf,
 * warehouse and the arrange grid, where either player moves the machines they bought. Under every
 * tab: the cart, which the host's confirm buys, and the ready flow (both ready, the host
 * confirms).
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

interface DayPanelProps {
  day: DayHud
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
  /** "Restock": the shared cart topped up for the day the shop buys for, at step `step`. */
  onRestock?: (step: DayStep) => void
  /** The arrange tab: a bought machine moved or turned. */
  onMoveMachine?: MoveMachineHandler
  /** Before opening: what became of the last day's autosave, or `null`. */
  saveNote?: string | null
  /** Buttons are disabled (the game is paused). */
  disabled?: boolean
  /** The tutorial's shop (5.5): supplies only (no upgrades, nothing new today). */
  tutorial?: boolean
}

type DayTab = 'results' | 'supplies' | 'upgrades'

type UpgradeTab = 'machines' | 'shelf' | 'warehouse' | 'arrange'

const UPGRADE_TABS: [UpgradeTab, string][] = [
  ['machines', 'Machines'],
  ['shelf', 'Shelf'],
  ['warehouse', 'Warehouse'],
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
  partnerName,
  confirms,
  hostName,
  onReady,
  onConfirm,
  onReview,
  onCartChange,
  onRestock,
  onMoveMachine,
  saveNote = null,
  disabled = false,
  tutorial = false,
}: DayPanelProps) {
  const results = day.phase === 'results'
  const [chosenTab, setTab] = useState<DayTab>(results ? 'results' : 'supplies')
  const [upgradeTab, setUpgradeTab] = useState<UpgradeTab>('machines')
  const counting = day.phase === 'beforeOpening' && day.secondsLeft !== null
  const confirmLabel = results ? 'Next day' : 'Open the store'
  const { shop } = day
  const tabs: [DayTab, string][] = [
    ...(results ? [['results', 'Results'] as [DayTab, string]] : []),
    ['supplies', 'Supplies'],
    ...(tutorial ? [] : [['upgrades', 'Upgrades'] as [DayTab, string]]),
  ]
  // With the shop closed (the countdown) there's only what's new today.
  const tab: DayTab = results && (!shop || chosenTab === 'results') ? 'results' : chosenTab
  const onChange: CartChangeHandler = onCartChange ?? (() => {})
  return (
    <section className="day-panel day-panel-wide" aria-labelledby="day-panel-title">
      <h2 id="day-panel-title">{results ? `Day ${day.number} results` : `Day ${day.number}`}</h2>
      {!results && <BeforeOpening day={day} saveNote={saveNote} tutorial={tutorial} />}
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
      {(shop || (results && day.results)) && (
        <div
          id="day-tab-panel"
          className="day-tab-panel"
          {...(shop ? { role: 'tabpanel', 'aria-labelledby': `day-tab-${tab}` } : {})}
        >
          {tab === 'results' ? (
            day.results && (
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
            )
          ) : !shop ? null : tab === 'supplies' ? (
            <SuppliesView
              shop={shop}
              onChange={onChange}
              onRestock={onRestock ?? (() => {})}
              disabled={disabled}
            />
          ) : (
            <Upgrades
              day={day}
              shop={shop}
              tab={upgradeTab}
              onTab={setUpgradeTab}
              onChange={onChange}
              onMoveMachine={onMoveMachine}
              disabled={disabled}
            />
          )}
        </div>
      )}
      {shop && <CreditOffer shop={shop} onChange={onChange} disabled={disabled} />}
      {shop && <CartSummary shop={shop} />}
      {counting ? (
        <p className="day-countdown" role="status">
          Opening in {day.secondsLeft}…
        </p>
      ) : (
        <>
          <div className="day-ready-row">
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

/**
 * The Upgrades tab: out of the way of the everyday restock, the machines, the shelf upgrades, the
 * warehouse and the rooms after it, and arranging the machines, one at a time.
 */
function Upgrades({
  day,
  shop,
  tab,
  onTab,
  onChange,
  onMoveMachine,
  disabled,
}: {
  day: DayHud
  shop: ShopHud
  tab: UpgradeTab
  onTab: (tab: UpgradeTab) => void
  onChange: CartChangeHandler
  onMoveMachine?: MoveMachineHandler
  disabled: boolean
}) {
  return (
    <>
      <div className="day-subtabs" role="tablist" aria-label="Upgrades">
        {UPGRADE_TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`day-subtab-${id}`}
            aria-selected={tab === id}
            aria-controls="day-subtab-panel"
            className="day-subtab"
            onClick={() => onTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="day-subtab-panel" role="tabpanel" aria-labelledby={`day-subtab-${tab}`}>
        {tab === 'machines' ? (
          <EquipmentTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : tab === 'shelf' ? (
          <StorageTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : tab === 'warehouse' ? (
          <ExpansionTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : (
          day.arrange && (
            <ArrangeTab
              arrange={day.arrange}
              onMove={onMoveMachine ?? (() => {})}
              disabled={disabled}
            />
          )
        )}
      </div>
    </>
  )
}

/** Before opening, under the title: what's new today, in one line, and the autosave note. */
function BeforeOpening({
  day,
  saveNote,
  tutorial,
}: {
  day: DayHud
  saveNote: string | null
  tutorial: boolean
}) {
  const news = tutorial
    ? []
    : day.newUnlocks.flatMap((id) => {
        const rule = unlockRule(id)
        return rule ? [unlockRuleName(rule)] : []
      })
  if (news.length === 0 && !saveNote) return null
  return (
    <div className="day-before">
      {news.length > 0 && (
        <p className="day-unlocks" role="status">
          <strong>New today:</strong> {news.join(', ')}.
        </p>
      )}
      {saveNote && <p className="day-save-note">{saveNote}</p>}
    </div>
  )
}
