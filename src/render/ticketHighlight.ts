import type { CustomerView } from './interpolate'

/*
 * The customer of the ticket this player selected (local only: the partner doesn't see it) gets
 * a ring on the floor and an arrow above their badge, so the ticket can be matched to a person in
 * the store. Pure, so it can be tested without PixiJS.
 */

/** The customer with this order number, or `null` (no ticket selected, or they've gone). */
export function highlightedCustomer(
  customers: readonly CustomerView[],
  orderNumber: number | null
): CustomerView | null {
  if (orderNumber === null) return null
  return customers.find((c) => c.orderNumber === orderNumber) ?? null
}

/** Half size of the floor ring around a highlighted customer, in tiles. */
export const TICKET_RING_HALF = 0.42
