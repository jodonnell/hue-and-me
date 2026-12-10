import { findCan } from './gameState'
import { CONFIG, type Config } from './config'
import { collectionSpotOf, collectionSpots, type CollectionSpot } from './customers'
import {
  bundleSlotOf,
  carriedCans,
  deliverableOrder,
  handOver,
  onCustomerFloor,
  pairCansWithItems,
  planDelivery,
} from './delivery'
import { interactionPoint } from './interaction'
import { log } from './log'
import { assignedItemKeys } from './orders'
import type { Can, Customer, GameState, Order, TilePoint } from './types'

/*
 * Serving across the desk (2.12). Paint can be handed over two ways: by walking out to the
 * customer on the customer floor (which earns the walk-out tip, see `delivery.ts`), or across
 * the desk, to a customer who has walked up to a collection spot in front of the pickup area or
 * front counter (`collectionSpots`).
 *
 * A waiting customer walks up to collect when their paint is ready to hand over:
 * - a can is set aside for their order in a pickup area slot (their bundle): they go to one of
 *   that pickup area's collection spots, so the bundle can be handed over from its slot;
 * - or (4.4) a finished can on a front counter or pickup slot is theirs (`deskClaims`): each
 *   such can goes to the oldest waiting order with an item it matches exactly that isn't
 *   delivered, set aside or claimed by another desk can; they go to the free collection spot of
 *   that station nearest it;
 * - or a player behind the desk (not on the customer floor) carries paint they'd take
 *   (`planDelivery`): they go to the free collection spot nearest that player. Each carrying
 *   player calls at most one customer: the oldest order their paint is for whose customer isn't
 *   already called.
 *
 * Collecting by themselves (4.4): a customer who stands at their collection spot takes the paint
 * set out on the desk for them (`collectFromDesk`) with nobody pressing Interact: their bundle
 * from the pickup area, then their counter cans. It's paid as a delivery across the desk (no
 * walk-out tip). A multi-can order takes each can as it's set out (a partial delivery, 2.9), and
 * the customer walks back to wait for the rest. Paint a player carries is still handed over with
 * Interact, across the desk or by walking out.
 *
 * Spots go to customers oldest order first; a customer with no free spot keeps waiting where they
 * are until one frees up. A customer whose paint stops being ready (handed over, picked up, taken
 * out to the customer floor) gives the spot up and walks back to their wait spot, which stays
 * theirs all along; one whose order completes leaves. Patience keeps running throughout.
 */

/** A finished can on a front counter or pickup slot that a waiting customer will collect (4.4). */
export interface DeskClaim {
  canId: string
  customerId: string
  order: number
  /** The order item it goes to. */
  item: number
}

/** The customers waiting for paint with an open order, oldest order first. */
function waitingCustomers(state: GameState): { customer: Customer; order: Order }[] {
  const waiting: { customer: Customer; order: Order }[] = []
  for (const order of state.orders) {
    const customer = state.customers.find((c) => c.id === order.customerId)
    if (customer && deliverableOrder(state, customer)?.number === order.number) {
      waiting.push({ customer, order })
    }
  }
  return waiting
}

/** True if the can stands in a front counter or pickup area slot. */
function onDesk(state: Pick<GameState, 'layout'>, can: Readonly<Can>): boolean {
  if (can.location.kind !== 'slot') return false
  const { stationId } = can.location
  return state.layout.stations.some(
    (s) => s.id === stationId && (s.type === 'frontCounter' || s.type === 'pickupArea')
  )
}

/**
 * The finished cans on front counter or pickup area slots that waiting customers will collect
 * (see the top of the file; a bundle set aside in the pickup area is `ready`, not `finished`,
 * and goes to its own order), in can order (cans don't record when they were set down): the
 * oldest waiting order takes first, as many desk cans as it can each to an item it matches
 * exactly that's neither delivered nor set aside in the pickup area (7.2: `pairCansWithItems`,
 * so a can that sells at two amounts doesn't take the item another can needs; earlier cans
 * first), then the next order from what's left. Paint no waiting order wants stays where it is.
 */
export function deskClaims(state: GameState, config: Config = CONFIG): DeskClaim[] {
  if (state.orders.length === 0) return []
  const counterCans = state.cans.filter((c) => c.state === 'finished' && onDesk(state, c))
  if (counterCans.length === 0) return []
  const waiting = waitingCustomers(state)
  const taken = assignedItemKeys(state)
  const claims: DeskClaim[] = []
  let left = counterCans
  for (const { customer, order } of waiting) {
    if (left.length === 0) break
    const free = order.items.flatMap((it, i) =>
      it.status !== 'delivered' && !taken.has(`${order.number}/${i}`) ? [i] : []
    )
    // 7.2: the most of its items filled, a can that sells at two amounts on the one it's shown
    // as (`pairCansWithItems`), not the first it fits.
    const pairs = pairCansWithItems(left, order, free, config)
    for (const [c, item] of pairs) {
      claims.push({ canId: left[c].id, customerId: customer.id, order: order.number, item })
    }
    const used = new Set(pairs.map(([c]) => left[c].id))
    left = left.filter((can) => !used.has(can.id))
  }
  return claims.sort(
    (a, b) =>
      counterCans.findIndex((c) => c.id === a.canId) -
      counterCans.findIndex((c) => c.id === b.canId)
  )
}

/** Where a customer should collect: a spot of one station, or any spot, near `from`. */
interface Want {
  customerId: string
  /**
   * The station holding their bundle or the desk can set out for them, or `null` for any
   * collection spot (paint a player carries).
   */
  stationId: string | null
  /** Where the paint is (position units), to pick the nearest spot. */
  from: { x: number; y: number }
}

function sameTile(a: Readonly<TilePoint>, b: Readonly<TilePoint>): boolean {
  return a.x === b.x && a.y === b.y
}

/** The customers whose paint is ready to hand over, oldest order first. */
function collectionWants(state: GameState, config: Config): Want[] {
  const waiting = waitingCustomers(state)
  const wants = new Map<string, Want>()
  for (const { customer, order } of waiting) {
    const home = bundleSlotOf(state, order.number)
    const station = home && state.layout.stations.find((s) => s.id === home.stationId)
    if (home && station) {
      const from = interactionPoint(station, home.slot, config)
      wants.set(customer.id, { customerId: customer.id, stationId: station.id, from })
    }
  }
  // Desk cans: to the station of the (first) can set out for them, at the spot nearest it.
  for (const claim of deskClaims(state, config)) {
    if (wants.has(claim.customerId)) continue
    const can = findCan(state, claim.canId)
    const where = can?.location.kind === 'slot' ? can.location : null
    const station = where && state.layout.stations.find((s) => s.id === where.stationId)
    if (!where || !station) continue
    const from = interactionPoint(station, where.slot, config)
    wants.set(claim.customerId, { customerId: claim.customerId, stationId: station.id, from })
  }
  for (const player of state.players) {
    if (player.mixerLock || carriedCans(state, player.id).length === 0) continue
    if (onCustomerFloor(state, player.id, config)) continue
    // The oldest customer the paint fits who isn't already called (by their bundle or by the
    // other player's paint).
    const match = waiting.find(
      ({ customer }) =>
        !wants.has(customer.id) && planDelivery(state, player.id, customer, config).ok
    )
    if (!match) continue
    wants.set(match.customer.id, {
      customerId: match.customer.id,
      stationId: null,
      from: { x: player.x, y: player.y },
    })
  }
  // Oldest order first.
  return waiting.flatMap(({ customer }) => wants.get(customer.id) ?? [])
}

/** True if a customer may keep the collection spot they were sent to. */
function keepsSpot(spot: CollectionSpot | undefined, want: Want | undefined): boolean {
  if (!spot || !want) return false
  return want.stationId === null || want.stationId === spot.stationId
}

/**
 * Sends waiting customers whose paint is ready to a collection spot, and back to their wait spot
 * when it no longer is (see the top of the file). Run by `tick` before customers walk.
 */
export function advanceCollection(state: GameState, config: Config = CONFIG): GameState {
  if (state.customers.length === 0) return state
  const spots = collectionSpots(state.layout)
  const wants = spots.length > 0 ? collectionWants(state, config) : []
  const byCustomer = new Map(wants.map((w) => [w.customerId, w]))
  let changed = false
  let customers = state.customers.map((c) => {
    if (c.collectSpot === null) return c
    const here = c.collectSpot
    const spot = spots.find((s) => sameTile(s.tile, here))
    if (c.phase === 'waiting' && keepsSpot(spot, byCustomer.get(c.id))) return c
    changed = true
    return { ...c, collectSpot: null }
  })
  const scale = config.positionScale
  const center = (t: number) => t * scale + Math.floor(scale / 2)
  for (const want of wants) {
    const customer = customers.find((c) => c.id === want.customerId)
    if (!customer || customer.collectSpot !== null) continue
    // Spots another customer is sent to or stands on are taken (so collectors never swap
    // places); the spot the customer already stands on comes first.
    const others = customers.filter((c) => c.id !== customer.id)
    const taken = [
      ...others.flatMap((c) => (c.collectSpot ? [c.collectSpot] : [])),
      ...others.map((c) => c.tile),
    ]
    let best: CollectionSpot | null = null
    let bestDistance = Infinity
    for (const spot of spots) {
      if (want.stationId !== null && spot.stationId !== want.stationId) continue
      if (taken.some((t) => sameTile(t, spot.tile))) continue
      if (sameTile(spot.tile, customer.tile)) {
        best = spot
        break
      }
      const dx = center(spot.tile.x) - want.from.x
      const dy = center(spot.tile.y) - want.from.y
      const distance = dx * dx + dy * dy
      if (distance < bestDistance) {
        best = spot
        bestDistance = distance
      }
    }
    if (!best) continue
    const tile = { ...best.tile }
    customers = customers.map((c) => (c.id === customer.id ? { ...c, collectSpot: tile } : c))
    changed = true
  }
  return changed ? { ...state, customers } : state
}

/**
 * Customers standing at their collection spot take the paint set out on the desk for them (see
 * the top of the file), oldest order first: their bundle from the pickup area, then the counter
 * cans claimed for them (`deskClaims`). Each can is paid as a delivery across the desk (no
 * walk-out tip), exactly once, since it leaves the game in the same step. Run by `tick` after
 * customers walk.
 */
export function collectFromDesk(state: GameState, config: Config = CONFIG): GameState {
  if (state.orders.length === 0) return state
  let next = state
  for (const { customer, order } of waitingCustomers(state)) {
    const spot = collectionSpotOf(next.layout, customer, config)
    if (!spot) continue
    const bundle = next.cans.filter(
      (c) =>
        c.assignment?.order === order.number &&
        c.location.kind === 'slot' &&
        c.location.stationId === spot.stationId
    )
    if (bundle.length > 0) {
      const handed = handOver(next, bundle, customer, false, config)
      if (handed.ok) {
        log.info('Collected from the desk', { customerId: customer.id, cans: bundle.length })
        next = handed.value
      }
    }
    const current = next.customers.find((c) => c.id === customer.id)
    if (!current || current.phase !== 'waiting') continue
    // Only the cans set out at the station they stand in front of.
    const claimed = new Set(
      deskClaims(next, config)
        .filter((c) => c.customerId === customer.id)
        .map((c) => c.canId)
    )
    const cans = next.cans.filter(
      (c) =>
        claimed.has(c.id) && c.location.kind === 'slot' && c.location.stationId === spot.stationId
    )
    if (cans.length === 0) continue
    const handed = handOver(next, cans, current, false, config)
    if (handed.ok) {
      log.info('Collected from the counter', { customerId: customer.id, cans: cans.length })
      next = handed.value
    }
  }
  // As after a hand-over by a player: the spot is freed for the next customer, and part of an
  // order sends the customer back to wait for the rest.
  return next === state ? state : advanceCollection(next, config)
}
