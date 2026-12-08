import { CONFIG, type Config } from './config'
import { collectionSpots, type CollectionSpot } from './customers'
import {
  bundleSlotOf,
  carriedCans,
  deliverableOrder,
  onCustomerFloor,
  planDelivery,
} from './delivery'
import { interactionPoint } from './interaction'
import type { Customer, GameState, TilePoint } from './types'

/*
 * Serving across the desk (2.12). Paint can be handed over two ways: by walking out to the
 * customer on the customer floor (which earns the walk-out tip, see `delivery.ts`), or across
 * the desk, to a customer who has walked up to a collection spot in front of the pickup area or
 * front counter (`collectionSpots`).
 *
 * A waiting customer walks up to collect when their paint is ready to hand over:
 * - a can is set aside for their order in a pickup area slot (their bundle): they go to one of
 *   that pickup area's collection spots, so the bundle can be handed over from its slot;
 * - or a player behind the desk (not on the customer floor) carries paint they'd take
 *   (`planDelivery`): they go to the free collection spot nearest that player. Each carrying
 *   player calls at most one customer: the oldest order their paint is for whose customer isn't
 *   already called.
 *
 * Spots go to customers oldest order first; a customer with no free spot keeps waiting where they
 * are until one frees up. A customer whose paint stops being ready (handed over, picked up, taken
 * out to the customer floor) gives the spot up and walks back to their wait spot, which stays
 * theirs all along; one whose order completes leaves. Patience keeps running throughout.
 */

/** Where a customer should collect: a spot of one station, or any spot, near `from`. */
interface Want {
  customerId: string
  /** The pickup area holding their bundle, or `null` for any collection spot. */
  stationId: string | null
  /** Where the paint is (position units), to pick the nearest spot. */
  from: { x: number; y: number }
}

function sameTile(a: Readonly<TilePoint>, b: Readonly<TilePoint>): boolean {
  return a.x === b.x && a.y === b.y
}

/** The customers whose paint is ready to hand over, oldest order first. */
function collectionWants(state: GameState, config: Config): Want[] {
  const waiting: { customer: Customer; order: number }[] = []
  for (const order of state.orders) {
    const customer = state.customers.find((c) => c.id === order.customerId)
    if (customer && deliverableOrder(state, customer)?.number === order.number) {
      waiting.push({ customer, order: order.number })
    }
  }
  const wants = new Map<string, Want>()
  for (const { customer, order } of waiting) {
    const home = bundleSlotOf(state, order)
    const station = home && state.layout.stations.find((s) => s.id === home.stationId)
    if (home && station) {
      const from = interactionPoint(station, home.slot, config)
      wants.set(customer.id, { customerId: customer.id, stationId: station.id, from })
    }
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
    const taken = customers.flatMap((c) => (c.collectSpot ? [c.collectSpot] : []))
    let best: CollectionSpot | null = null
    let bestDistance = Infinity
    for (const spot of spots) {
      if (want.stationId !== null && spot.stationId !== want.stationId) continue
      if (taken.some((t) => sameTile(t, spot.tile))) continue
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
