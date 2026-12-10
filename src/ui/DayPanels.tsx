import { memo, useState } from 'react'
import type { DayHud, EndDayHud, ShopHud } from '@/src/session'
import { unlockRule, type DayStep } from '@/src/sim'
import { ArrangeTab, type ArrangeOptionsSource, type MoveMachineHandler } from './ArrangeView'
import { withoutRefused, type ArrangeRecord } from './arrangeUndo'
import { dayClockText } from './dayText'
import { ResultsTable, ShelfReview } from './DayResultsView'
import { upgradesNewOn } from './upgradeText'
import { ReadyControl, type ReadyMark } from './ReadyControl'
import {
  CartSummary,
  CreditOffer,
  EquipmentTab,
  ExpansionTab,
  StorageTab,
  StoreUpgradesTab,
  SuppliesView,
  type CartChangeHandler,
} from './ShopView'
import { unlockRuleName } from './unlockText'

/*
 * The business day on screen: a clock at the top centre (day number, phase and time left) and,
 * before opening and after the day, a panel with only what players need then (5.8): what's new
 * today and whether the last day was saved before opening; a short results summary with the rest
 * behind "Details" and the round-end review in one line after the day; the supplies with
 * "Restock" (the everyday shop); out of the way under "Upgrades", the machines, shelf and
 * warehouse; and "Arrange" (6.8), the store plan where either player moves and turns anything
 * inside but the desk. Under every tab: the cart (not while arranging, to leave the plan room),
 * which the host's confirm buys, and the ready flow (both ready, the host confirms).
 */

/** A little shop front with a striped awning, beside the clock's time. */
function ShopIcon() {
  return (
    <svg className="day-clock-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="3" y="9" width="14" height="9" rx="1" fill="currentColor" opacity="0.9" />
      <rect x="8" y="12" width="4" height="6" fill="var(--clock)" />
      <path d="M2 4h16l1 5H1z" fill="#f08a3c" />
      <path d="M5.2 4 4.5 9M10 4v5M14.8 4l.7 5" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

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
        <ShopIcon />
        {dayClockText(day)}
      </p>
      {hint && <p className="day-clock-hint">{hint}</p>}
    </section>
  )
})

/** This player's and the partner's marks, this player first (the day panel and End day). */
function pairMarks(
  selfName: string,
  selfReady: boolean,
  partnerName: string,
  partnerReady: boolean
): ReadyMark[] {
  return [
    { id: 'self', name: selfName, ready: selfReady, self: true },
    { id: 'partner', name: partnerName, ready: partnerReady },
  ]
}

/**
 * After hours, at the top right: the End day vote (4.4) with the shared Ready control (6.3).
 * Lights out comes once both players are ready (solo: one press of "End day"), so each sees the
 * other's mark and either can take theirs back. Customers still waiting then leave as lost, so it
 * warns while anyone is.
 */
export function EndDayControl({
  endDay,
  selfName = 'You',
  partnerName,
  solo = false,
  onVote,
  disabled = false,
}: {
  endDay: EndDayHud
  /** This player's name, for the marks. */
  selfName?: string
  partnerName: string
  /** Playing alone: one press ends the day, and there's no partner to show. */
  solo?: boolean
  /** Chooses (or unchooses) to end day `day` early. */
  onVote: (day: number, vote: boolean) => void
  disabled?: boolean
}) {
  const { selfVoted, partnerVoted, waiting } = endDay
  const people = `${waiting} waiting`
  return (
    <section className="end-day" aria-label="End the day">
      <ReadyControl
        className="ready-control-compact"
        label="End the day?"
        marks={pairMarks(selfName, selfVoted, partnerName, partnerVoted)}
        soloLabel={solo ? 'End day' : undefined}
        allReady="Both ready: lights out."
        onReady={(vote) => onVote(endDay.day, vote)}
        disabled={disabled}
      />
      {waiting > 0 && <p className="end-day-warning">{people} will be lost.</p>}
    </section>
  )
}

interface DayPanelProps {
  day: DayHud
  /** This player's name, for the ready marks. */
  selfName?: string
  partnerName: string
  /**
   * Playing alone: no vote, one press goes on ("Open the store", "Next day": `onConfirm`, which
   * marks this player ready first).
   */
  solo?: boolean
  /** Who confirms: this player (the host, or solo), or the partner. */
  confirms: boolean
  /** Name of whoever confirms, when it's the partner. */
  hostName: string
  /** Ready (or not) for the step the panel shows (`DayHud.readyFor`). */
  onReady: (ready: boolean, readyFor: DayStep) => void
  /**
   * The host's confirmation, for the step the panel shows (`DayHud.readyFor`); returns why it was
   * refused, if it says. `null` for the guest.
   */
  onConfirm: ((readyFor: DayStep | null) => string | null | void) | null
  /** A review mark: keep a can or throw it away, at the review of day `day`. */
  onReview?: (canId: string, keep: boolean, day: number) => void
  /** A shop button: packages added to the shared cart, or taken out. */
  onCartChange?: CartChangeHandler
  /** "Restock": the shared cart topped up for the day the shop buys for, at step `step`. */
  onRestock?: (step: DayStep) => void
  /** The arrange tab: a station moved or turned. */
  onMoveMachine?: MoveMachineHandler
  /** The arrange tab: where a station picked up may go (see `selectArrangeOptions`). */
  arrangeOptions?: ArrangeOptionsSource
  /** Before opening: what became of the last day's autosave, or `null`. */
  saveNote?: string | null
  /** Buttons are disabled (the game is paused). */
  disabled?: boolean
  /** The tutorial's shop (5.5): supplies only (no upgrades, nothing new today). */
  tutorial?: boolean
}

type DayTab = 'results' | 'supplies' | 'upgrades' | 'arrange'

type UpgradeTab = 'store' | 'machines' | 'shelf' | 'warehouse'

const UPGRADE_TABS: [UpgradeTab, string][] = [
  ['store', 'Store'],
  ['machines', 'Machines'],
  ['shelf', 'Shelf'],
  ['warehouse', 'Warehouse'],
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
  selfName = 'You',
  partnerName,
  solo = false,
  confirms,
  hostName,
  onReady,
  onConfirm,
  onReview,
  onCartChange,
  onRestock,
  onMoveMachine,
  arrangeOptions,
  saveNote = null,
  disabled = false,
  tutorial = false,
}: DayPanelProps) {
  const results = day.phase === 'results'
  const [chosenTab, setTab] = useState<DayTab>(results ? 'results' : 'supplies')
  const [upgradeTab, setUpgradeTab] = useState<UpgradeTab>('store')
  // This player's moves in the Arrange tab, for Undo: a fresh list each step (6.8).
  const [arrangeHistory, setArrangeHistory] = useState<readonly ArrangeRecord[]>([])
  // A move the host refused never happened: it leaves the history (whatever tab is open).
  const refusedMove = day.arrange?.refused ?? null
  const [seenRefusal, setSeenRefusal] = useState(refusedMove?.id ?? null)
  if (refusedMove && refusedMove.id !== seenRefusal) {
    setSeenRefusal(refusedMove.id)
    setArrangeHistory(withoutRefused(arrangeHistory, refusedMove))
  }
  /**
   * Why the last solo press didn't go on (e.g. the cart can't be bought), with the shop it was
   * refused for: any change to the shop (the cart fixed) clears it.
   */
  const [refused, setRefused] = useState<{ reason: string; shop: string } | null>(null)
  const shopKey = JSON.stringify(day.shop)
  const refusal = refused && refused.shop === shopKey ? refused.reason : null
  const counting = day.phase === 'beforeOpening' && day.secondsLeft !== null
  const confirmLabel = results ? 'Next day' : 'Open the store'
  const { shop } = day
  const tabs: [DayTab, string][] = [
    ...(results ? [['results', 'Results'] as [DayTab, string]] : []),
    ['supplies', 'Supplies'],
    ...(tutorial ? [] : [['upgrades', 'Upgrades'] as [DayTab, string]]),
    ...(tutorial || !day.arrange ? [] : [['arrange', 'Arrange'] as [DayTab, string]]),
  ]
  // With the shop closed (the countdown) there's only what's new today.
  const tab: DayTab =
    results && (!shop || chosenTab === 'results')
      ? 'results'
      : chosenTab === 'arrange' && !day.arrange
        ? 'supplies'
        : chosenTab
  const arranging = shop !== null && tab === 'arrange'
  const onChange: CartChangeHandler = onCartChange ?? (() => {})
  return (
    <section
      className={`day-panel day-panel-wide${arranging ? ' day-panel-arranging' : ''}`}
      aria-labelledby="day-panel-title"
    >
      <h2 id="day-panel-title">{results ? `Day ${day.number} results` : `Day ${day.number}`}</h2>
      {!results && !arranging && (
        <BeforeOpening day={day} saveNote={saveNote} tutorial={tutorial} />
      )}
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
          ) : tab === 'arrange' && day.arrange ? (
            <ArrangeTab
              arrange={day.arrange}
              optionsFor={arrangeOptions ?? (() => [])}
              onMove={onMoveMachine ?? (() => {})}
              history={arrangeHistory}
              onHistory={setArrangeHistory}
              disabled={disabled}
            />
          ) : (
            <Upgrades
              shop={shop}
              tab={upgradeTab}
              onTab={setUpgradeTab}
              onChange={onChange}
              disabled={disabled}
            />
          )}
        </div>
      )}
      {shop && !arranging && <CreditOffer shop={shop} onChange={onChange} disabled={disabled} />}
      {shop && !arranging && <CartSummary shop={shop} />}
      {counting ? (
        <p className="day-countdown" role="status">
          Opening in {day.secondsLeft}…
        </p>
      ) : (
        <>
          <ReadyControl
            className="day-ready"
            label={results ? `Ready for day ${day.number + 1}?` : 'Ready to open the store?'}
            marks={pairMarks(selfName, day.selfReady, partnerName, day.partnerReady)}
            soloLabel={solo ? confirmLabel : undefined}
            allReady={
              !day.canConfirm
                ? null
                : confirms
                  ? `Both ready: press ${confirmLabel}.`
                  : `Waiting for ${hostName} to ${results ? 'start the next day' : 'open the store'}.`
            }
            disabled={disabled || (solo && !onConfirm)}
            onReady={(ready) => {
              if (solo) {
                const reason = onConfirm?.(day.readyFor) || null
                setRefused(reason ? { reason, shop: shopKey } : null)
              } else if (day.readyFor) onReady(ready, day.readyFor)
            }}
          >
            {!solo && confirms && onConfirm && (
              <button
                type="button"
                className="action-button"
                disabled={disabled || !day.canConfirm}
                onClick={() => onConfirm(day.readyFor)}
              >
                {confirmLabel}
              </button>
            )}
          </ReadyControl>
          {solo && refusal && (
            <p className="day-wait" role="alert">
              {refusal}
            </p>
          )}
        </>
      )}
    </section>
  )
}

/**
 * The Upgrades tab: out of the way of the everyday restock, the machines, the shelf upgrades, and
 * the warehouse and the rooms after it, one at a time.
 */
function Upgrades({
  shop,
  tab,
  onTab,
  onChange,
  disabled,
}: {
  shop: ShopHud
  tab: UpgradeTab
  onTab: (tab: UpgradeTab) => void
  onChange: CartChangeHandler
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
        {tab === 'store' ? (
          <StoreUpgradesTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : tab === 'machines' ? (
          <EquipmentTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : tab === 'shelf' ? (
          <StorageTab shop={shop} onChange={onChange} disabled={disabled} />
        ) : (
          <ExpansionTab shop={shop} onChange={onChange} disabled={disabled} />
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
  // 6.9: and the store upgrades first sold today.
  const upgrades = tutorial ? [] : upgradesNewOn(day.number)
  const news = tutorial
    ? []
    : [
        ...day.newUnlocks.flatMap((id) => {
          const rule = unlockRule(id)
          return rule ? [unlockRuleName(rule)] : []
        }),
        ...(upgrades.length > 0 ? [`in the shop, ${upgrades.join(' and ')}`] : []),
      ]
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
