import type { PlayerHud } from './hudTypes'

/*
 * Comparing HUD values, and keeping the parts that didn't change (see `shareHud`).
 *
 * Every comparison is `sameData`, a deep comparison of plain data, so a field added to the HUD is
 * compared without anyone having to remember to (hand-written comparators had drifted and missed
 * some).
 */

/** Deep equality for plain HUD data (objects, arrays and primitives). */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  const recordA = a as Record<string, unknown>
  const recordB = b as Record<string, unknown>
  return keysA.every((key) => Object.hasOwn(recordB, key) && sameData(recordA[key], recordB[key]))
}

/** True if two HUD values show the same thing. */
export function playerHudEqual(a: PlayerHud, b: PlayerHud): boolean {
  return sameData(a, b)
}

/** `previous` if it shows the same as `next`, else `next`. */
function keep<T>(previous: T, next: T): T {
  return sameData(previous, next) ? previous : next
}

/**
 * The HUD to publish after `previous`: `previous` itself if nothing it shows changed (see
 * `playerHudEqual`), else `next` with every part that didn't change (the day, each ticket, the
 * ticket list, the carried can, the panels...) taken from `previous`, so components memoized on
 * those parts don't re-render. With 30 customers a ticket's patience changes about every tick
 * somewhere (5.7); this keeps a change to one ticket from redrawing them all.
 */
export function shareHud(previous: PlayerHud, next: PlayerHud): PlayerHud {
  if (playerHudEqual(previous, next)) return previous
  const byNumber = new Map(previous.tickets.map((t) => [t.orderNumber, t]))
  const tickets = next.tickets.map((ticket) => {
    const old = byNumber.get(ticket.orderNumber)
    return old && sameData(old, ticket) ? old : ticket
  })
  const sameTickets =
    tickets.length === previous.tickets.length && tickets.every((t, i) => t === previous.tickets[i])
  return {
    ...next,
    carrying: keep(previous.carrying, next.carrying),
    focus: keep(previous.focus, next.focus),
    mixer: keep(previous.mixer, next.mixer),
    unlocks: keep(previous.unlocks, next.unlocks),
    tickets: sameTickets ? previous.tickets : tickets,
    day: keep(previous.day, next.day),
    stockWarnings: keep(previous.stockWarnings, next.stockWarnings),
    frontWarnings: keep(previous.frontWarnings, next.frontWarnings),
    supplyPicker: keep(previous.supplyPicker, next.supplyPicker),
    tutorial: keep(previous.tutorial, next.tutorial),
  }
}
