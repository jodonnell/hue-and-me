import { memo, useEffect } from 'react'
import { isCancelKey, type KeyBindings, type TicketHud, type TicketItemHud } from '@/src/session'
import { SHEEN_SHORT_NAMES, mainKeyLabel, sheenName } from './prompts'
import { useKeyLayout } from './settingsContext'
import {
  ITEM_STATUS_LABELS,
  ITEM_STATUS_MARKS,
  TICKET_STATUS_LABELS,
  claimText,
  customerLabel,
  itemAmountText,
  itemColorName,
  itemText,
  itemSwatch,
  smallAmount,
  patienceShare,
  patienceText,
} from './ticketText'

/*
 * The shared order tickets (the Customers spec, the UI spec): a compact strip across the top of
 * the HUD, and the full list on the orders key. Both players see the same tickets; selecting one
 * (local only) highlights its customer in the store, and "Mine" marks it as yours for your
 * partner to see. Every status is a word as well as a mark, never color alone.
 */

function PatienceBar({ ticket }: { ticket: TicketHud }) {
  const share = patienceShare(ticket)
  return (
    <span
      className={`patience-bar mood-${ticket.mood ?? 'gone'}`}
      role="meter"
      aria-label="Patience"
      aria-valuemin={0}
      aria-valuemax={ticket.patienceTotalSeconds}
      aria-valuenow={ticket.patienceSeconds ?? 0}
      aria-valuetext={patienceText(ticket)}
    >
      <span className="patience-fill" style={{ width: `${Math.round(share * 100)}%` }} />
    </span>
  )
}

function Swatch({ item }: { item: Pick<TicketItemHud, 'color'> }) {
  return (
    <span className="ticket-swatch" style={{ background: itemSwatch(item) }} aria-hidden="true" />
  )
}

interface TicketStripProps {
  tickets: readonly TicketHud[]
  /** The selected ticket's order number (its customer is highlighted), or `null`. */
  selected: number | null
  onSelect: (orderNumber: number | null) => void
  partnerName: string
}

/**
 * Top-centre HUD: one small card per open ticket (order number, a swatch and code per item,
 * patience bar, who claimed it). Clicking a card selects it (its customer is highlighted), and
 * clicking it again lets go.
 */
export const TicketStrip = memo(function TicketStrip({
  tickets,
  selected,
  onSelect,
  partnerName,
}: TicketStripProps) {
  if (tickets.length === 0) return null
  return (
    <section className="ticket-strip" aria-label="Order tickets">
      <ul>
        {tickets.map((ticket) => (
          <TicketCard
            key={ticket.orderNumber}
            ticket={ticket}
            isSelected={ticket.orderNumber === selected}
            onSelect={onSelect}
            partnerName={partnerName}
          />
        ))}
      </ul>
    </section>
  )
})

interface TicketCardProps {
  ticket: TicketHud
  isSelected: boolean
  onSelect: (orderNumber: number | null) => void
  partnerName: string
}

/**
 * One card of the strip. Memoized: the session keeps a ticket's object while it shows the same
 * (`shareHud`), so with a full store only the cards whose patience or status changed re-render.
 */
const TicketCard = memo(function TicketCard({
  ticket,
  isSelected,
  onSelect,
  partnerName,
}: TicketCardProps) {
  const claim = claimText(ticket, partnerName)
  const description = `Order ${ticket.orderNumber}: ${ticket.items
    .map((i) => `${itemText(i)}, ${sheenName(i.sheen)}${i.onShelf ? ' (on the shelf)' : ''}`)
    .join('; ')}. ${TICKET_STATUS_LABELS[ticket.status]}. ${patienceText(ticket)}${
    claim ? `. ${claim}` : ''
  }`
  return (
    <li>
      <button
        type="button"
        className={`ticket-card status-${ticket.status}${ticket.mine ? ' is-mine' : ''}`}
        tabIndex={-1}
        aria-pressed={isSelected}
        aria-label={description}
        title={description}
        onClick={(event) => {
          // Don't keep focus: Space (a second Interact key) would press it again.
          event.currentTarget.blur()
          onSelect(isSelected ? null : ticket.orderNumber)
        }}
      >
        <span className="ticket-card-top">
          <strong>#{ticket.orderNumber}</strong>
          <span className="ticket-card-status">{TICKET_STATUS_LABELS[ticket.status]}</span>
          {claim && <span className="claim-badge">{claim}</span>}
        </span>
        <span className="ticket-card-items">
          {ticket.items.map((item, index) => (
            <span key={index} className={`ticket-card-item item-${item.status}`}>
              <Swatch item={item} />
              <span className={`ticket-card-amount${smallAmount(item) ? ' is-small' : ''}`}>
                {itemAmountText(item)}
              </span>
              {itemColorName(item)}
              <abbr className="ticket-card-sheen" title={sheenName(item.sheen)}>
                {SHEEN_SHORT_NAMES[item.sheen]}
              </abbr>
              <span className="item-mark" aria-hidden="true">
                {ITEM_STATUS_MARKS[item.status]}
              </span>
              {item.onShelf && <span className="ticket-shelf-badge">Shelf</span>}
            </span>
          ))}
        </span>
        <PatienceBar ticket={ticket} />
      </button>
    </li>
  )
})

interface OrdersPanelProps {
  tickets: readonly TicketHud[]
  selected: number | null
  onSelect: (orderNumber: number | null) => void
  /** Sets or clears this player's claim on an order (sent to the sim). */
  onClaim: (orderNumber: number, mine: boolean) => void
  onClose: () => void
  bindings: KeyBindings
  partnerName: string
  /** Whether Esc closes the list (while playing with no production panel or host menu open). */
  escActive: boolean
  /** Whether "Mine" can be pressed (not while paused). */
  claimsEnabled: boolean
  /** Pings an order to the partner ("Ping" on each ticket; also not while paused). */
  onPing?: (orderNumber: number) => void
}

/**
 * The full ticket list on the orders key (the UI spec): every ticket with each item's swatch,
 * code and name, sheen, price and status, the order total, patience, overall status and who
 * claimed it. Clicking a ticket selects it (its customer is highlighted); "Mine" marks it as
 * yours (both players can). The game goes on while it's open; the orders key or Esc closes it.
 */
export function OrdersPanel({
  tickets,
  selected,
  onSelect,
  onClaim,
  onClose,
  bindings,
  partnerName,
  escActive,
  claimsEnabled,
  onPing,
}: OrdersPanelProps) {
  const layout = useKeyLayout()

  // Esc closes the list (before the host's menu would open; that screen leaves Esc to it).
  useEffect(() => {
    if (!escActive) return
    const onKeyDown = (event: KeyboardEvent) => {
      // One Esc closes one thing: skip it if another overlay already took it.
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.defaultPrevented || !isCancelKey(event.code, bindings)) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [escActive, bindings, onClose])

  const ordersKey = mainKeyLabel(bindings, 'orders', layout)
  const cancelKey = mainKeyLabel(bindings, 'cancel', layout)

  return (
    <aside className="orders-panel" aria-label="Orders">
      <div className="color-book-header">
        <h2>Orders</h2>
        <button
          type="button"
          className="small-button"
          onClick={(event) => {
            event.currentTarget.blur()
            onClose()
          }}
        >
          Close ({ordersKey})
        </button>
      </div>
      <p className="color-book-hint">
        Click a ticket to point out its customer
        {onPing ? '; Ping points it out to your partner' : ''}. {ordersKey} or {cancelKey} closes
        the list; the game doesn&apos;t stop while it&apos;s open.
      </p>
      {tickets.length === 0 ? (
        <p className="orders-empty">No orders yet. Take one at the register.</p>
      ) : (
        <ul className="orders-list">
          {tickets.map((ticket) => {
            const isSelected = ticket.orderNumber === selected
            const claim = claimText(ticket, partnerName)
            return (
              <li
                key={ticket.orderNumber}
                className={`order-ticket status-${ticket.status}${isSelected ? ' is-selected' : ''}`}
              >
                <button
                  type="button"
                  className="order-ticket-select"
                  aria-pressed={isSelected}
                  onClick={(event) => {
                    event.currentTarget.blur()
                    onSelect(isSelected ? null : ticket.orderNumber)
                  }}
                >
                  <strong>Order #{ticket.orderNumber}</strong> · {customerLabel(ticket.customerId)}
                  <span className="order-ticket-status">{TICKET_STATUS_LABELS[ticket.status]}</span>
                </button>
                <ul className="order-items">
                  {ticket.items.map((item, index) => (
                    <li key={index} className={`order-item item-${item.status}`}>
                      <Swatch item={item} />
                      <span className="order-item-body">
                        <span>
                          <strong className="color-code">
                            <span
                              className={`order-item-amount${smallAmount(item) ? ' is-small' : ''}`}
                            >
                              {itemAmountText(item)}
                            </span>{' '}
                            {itemColorName(item)}
                          </strong>
                          , {sheenName(item.sheen)}
                        </span>
                        <span className="order-item-status">
                          <span aria-hidden="true">{ITEM_STATUS_MARKS[item.status]} </span>
                          {ITEM_STATUS_LABELS[item.status]}
                          {item.onShelf && (
                            <span className="ticket-shelf-badge">On the shelf: pick it up</span>
                          )}
                        </span>
                      </span>
                      <span className="color-price">${item.price}</span>
                    </li>
                  ))}
                </ul>
                <div className="order-ticket-footer">
                  <PatienceBar ticket={ticket} />
                  <span className="order-patience-text">{patienceText(ticket)}</span>
                  <span className="order-total">Total ${ticket.total}</span>
                </div>
                <div className="order-ticket-claims">
                  <button
                    type="button"
                    className="pin-button"
                    aria-pressed={ticket.mine}
                    aria-label={`Mark order ${ticket.orderNumber} as mine`}
                    disabled={!claimsEnabled}
                    onClick={(event) => {
                      event.currentTarget.blur()
                      onClaim(ticket.orderNumber, !ticket.mine)
                    }}
                  >
                    Mine
                  </button>
                  {onPing && (
                    <button
                      type="button"
                      className="pin-button ping-button"
                      aria-label={`Ping order ${ticket.orderNumber} to ${partnerName}`}
                      disabled={!claimsEnabled}
                      onClick={(event) => {
                        event.currentTarget.blur()
                        onPing(ticket.orderNumber)
                      }}
                    >
                      Ping
                    </button>
                  )}
                  {ticket.partners && <span className="claim-badge">{partnerName}&apos;s</span>}
                  {!claim && <span className="order-unclaimed">Nobody has claimed it</span>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )
}
