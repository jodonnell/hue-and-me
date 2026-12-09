import type { TicketHud, TicketItemHud } from '@/src/session'
import {
  colorByCode,
  formatOunces,
  recipeOunces,
  recipeUnits,
  swatchColor,
  type CustomerMood,
  type OrderItemStatus,
  type TicketStatus,
} from '@/src/sim'
import { cssColor } from './prompts'

/* Words and marks for the order tickets (see `OrderTickets.tsx`). */

export const ITEM_STATUS_LABELS: Record<OrderItemStatus, string> = {
  toDo: 'To do',
  inProgress: 'In progress',
  ready: 'Ready in pickup',
  delivered: 'Delivered',
}

/** A shape per status, so they can be told apart without color. */
export const ITEM_STATUS_MARKS: Record<OrderItemStatus, string> = {
  toDo: '○',
  inProgress: '◐',
  ready: '●',
  delivered: '✓',
}

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  toDo: 'To do',
  inProgress: 'In progress',
  ready: 'Ready',
  complete: 'Complete',
  lost: 'Lost',
}

export const MOOD_LABELS: Record<CustomerMood, string> = {
  happy: 'Happy',
  neutral: 'Neutral',
  impatient: 'Impatient',
  angry: 'Angry',
}

/** "Customer 3" from "customer-3". */
export function customerLabel(customerId: string): string {
  const match = /(\d+)$/.exec(customerId)
  return match ? `Customer ${match[1]}` : customerId
}

/** The color's name as the customer asks for it ("Sky Blue"), or the code if it isn't in the catalog. */
export function itemColorName(item: Pick<TicketItemHud, 'color'>): string {
  const color = colorByCode(item.color)
  return color ? color.name : item.color
}

/** The amount asked for, as the customer says it (7.2): "4 oz". */
export function itemAmountText(item: Pick<TicketItemHud, 'amount'>): string {
  return `${formatOunces(item.amount)} oz`
}

/** True for a can smaller than a full one (7.2), which the tickets make stand out. */
export function smallAmount(item: Pick<TicketItemHud, 'amount'>): boolean {
  return item.amount < recipeUnits()
}

/** What the customer asks for, in words: "4 oz Butter Up" (7.2). */
export function itemText(item: Pick<TicketItemHud, 'amount' | 'color'>): string {
  return `${itemAmountText(item)} ${itemColorName(item)}`
}

export function itemSwatch(item: Pick<TicketItemHud, 'color'>): string {
  const color = colorByCode(item.color)
  return cssColor(color ? swatchColor(recipeOunces(color)) : null)
}

/** Patience left as a 0..1 share, for the bar. */
export function patienceShare(ticket: TicketHud): number {
  if (ticket.patienceSeconds === null) return 0
  return Math.min(1, Math.max(0, ticket.patienceSeconds / ticket.patienceTotalSeconds))
}

/** "42 s left · Happy", or "Customer gone". */
export function patienceText(ticket: TicketHud): string {
  if (ticket.patienceSeconds === null || ticket.mood === null) return 'Customer gone'
  return `${ticket.patienceSeconds} s left · ${MOOD_LABELS[ticket.mood]}`
}

/** Who marked the ticket as theirs, in words ("Mine", "Sam's", "Mine and Sam's"), or `null`. */
export function claimText(ticket: TicketHud, partnerName: string): string | null {
  const partner = `${partnerName}'s`
  if (ticket.mine && ticket.partners) return `Mine and ${partner}`
  if (ticket.mine) return 'Mine'
  if (ticket.partners) return partner
  return null
}
