import type { Outcome } from './cans'
import { CONFIG, type Config } from './config'
import { log } from './log'
import { INGREDIENT_IDS, colorByCode, recipeOunces, sellingPrice, totalOunces } from './paint'
import type {
  Can,
  GameState,
  MixerPour,
  Order,
  OrderItem,
  OrderItemStatus,
  Ounces,
  PlayerId,
} from './types'

/*
 * Orders as their shared tickets show them (the Customers spec): what each item costs, where it
 * is in production, and which players marked the order as theirs.
 *
 * An item's status is `toDo` until a can in the store is on its way to it, then `inProgress`.
 * The sim works that out from the cans every tick (`refreshOrderStatuses`), so both players see
 * the same thing without anyone having to say which can is for which order: a can counts for an
 * item when it has the item's sheen and its paint (with whatever its mixer still has to pour) can
 * still become the item's color, i.e. no ingredient goes over the recipe, and at least one ounce
 * is in it or queued in its mixer. That includes a partly poured can on its way and a full can of
 * the color at any later step (lid, hammer, shaker, shelf); an empty can with only a sheen
 * doesn't count yet. Each can counts for at most one item: cans are
 * shared out by a maximum matching that serves older orders (and earlier items) first and
 * prefers finished paint of exactly the item (kept on the shelf, say), then older cans, so it's
 * deterministic and two items never claim the same can.
 *
 * An item is `ready` while a `ready` can is set aside for it (its `assignment`, see
 * `delivery.ts`); such cans belong to their bundle and are left out of the matching. `delivered`
 * is set once by delivery and never worked out here.
 */

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

/** Selling price of an order item, in whole dollars (0 for an unknown color). */
export function orderItemPrice(
  item: Readonly<Pick<OrderItem, 'color' | 'sheen'>>,
  config: Config = CONFIG
): number {
  const color = colorByCode(item.color, config)
  return color ? (sellingPrice(recipeOunces(color), item.sheen, config) ?? 0) : 0
}

/** What the whole order sells for, in whole dollars. */
export function orderTotal(order: Readonly<Pick<Order, 'items'>>, config: Config = CONFIG): number {
  return order.items.reduce((sum, item) => sum + orderItemPrice(item, config), 0)
}

/** A ticket's overall status: closed (2.9), or how far its open items have got. */
export type TicketStatus = 'toDo' | 'inProgress' | 'ready' | 'complete' | 'lost'

/**
 * The status a ticket shows as a whole: `complete` or `lost` once the order is closed; for an
 * open order `ready` when every item is ready in pickup (or delivered), `inProgress` when any
 * item has got going, otherwise `toDo`.
 */
export function ticketStatus(order: Readonly<Pick<Order, 'status' | 'items'>>): TicketStatus {
  if (order.status !== 'open') return order.status
  const started = (s: OrderItemStatus) => s !== 'toDo'
  const done = (s: OrderItemStatus) => s === 'ready' || s === 'delivered'
  if (order.items.length > 0 && order.items.every((i) => done(i.status))) return 'ready'
  return order.items.some((i) => started(i.status)) ? 'inProgress' : 'toDo'
}

/** Whether `playerId` marked the order as theirs. */
export function claimedBy(order: Readonly<Pick<Order, 'claims'>>, playerId: PlayerId): boolean {
  return order.claims.includes(playerId)
}

/**
 * Sets (`mine: true`) or clears a player's claim on an order. Claims are non-exclusive, so the
 * partner's claim stays either way; setting a claim twice changes nothing. Refused for an
 * unknown player or order, and for a closed order.
 */
export function claimOrder(
  state: GameState,
  playerId: PlayerId,
  orderNumber: number,
  mine: boolean
): Outcome<GameState> {
  if (!state.players.some((p) => p.id === playerId)) return refuse('No such player.')
  const order = state.orders.find((o) => o.number === orderNumber)
  if (!order) return refuse('No such order.')
  if (order.status !== 'open') return refuse('That order is closed.')
  if (claimedBy(order, playerId) === mine) return ok(state)
  // Kept in player order, so both machines hold the same list.
  const claims = state.players
    .map((p) => p.id)
    .filter((id) => (id === playerId ? mine : order.claims.includes(id)))
  log.debug('Order claim', { playerId, order: orderNumber, mine })
  return ok({
    ...state,
    orders: state.orders.map((o) => (o.number === orderNumber ? { ...o, claims } : o)),
  })
}

/** The can's ounces once its mixer has poured everything still queued for it. */
function finalOunces(can: Readonly<Can>, pours: readonly MixerPour[]): Ounces {
  const pour = pours.find((p) => p.canId === can.id)
  if (!pour) return can.ounces
  const ounces = { ...can.ounces }
  for (const id of pour.queue) ounces[id] += 1
  return ounces
}

/** The paint a can will hold for matching, or `null` if it can't count for any item. */
interface CanPaint {
  sheen: Can['sheen']
  ounces: Ounces
}

function canPaint(can: Readonly<Can>, pours: readonly MixerPour[]): CanPaint | null {
  if (can.state === 'ready' || can.sheen === null) return null
  const ounces = finalOunces(can, pours)
  if (totalOunces(ounces) < 1) return null
  return { sheen: can.sheen, ounces }
}

function paintFits(paint: CanPaint, sheen: OrderItem['sheen'], recipe: Ounces): boolean {
  return paint.sheen === sheen && INGREDIENT_IDS.every((id) => paint.ounces[id] <= recipe[id])
}

/**
 * Whether a can counts towards an item: the item's sheen, at least one ounce of paint (after
 * pouring what's queued), and paint that can still become its color (or is it). Cans in the
 * pickup area are spoken for.
 */
export function canCountsForItem(
  can: Readonly<Can>,
  item: Readonly<Pick<OrderItem, 'color' | 'sheen'>>,
  pours: readonly MixerPour[] = [],
  config: Config = CONFIG
): boolean {
  const color = colorByCode(item.color, config)
  const paint = canPaint(can, pours)
  return color !== undefined && paint !== null && paintFits(paint, item.sheen, recipeOunces(color))
}

/** `"order/item"` keys of the items a `ready` can is set aside for. */
export function assignedItemKeys(state: Pick<GameState, 'cans'>): Set<string> {
  const keys = new Set<string>()
  for (const can of state.cans) {
    if (can.assignment) keys.add(`${can.assignment.order}/${can.assignment.item}`)
  }
  return keys
}

/** An item whose status the sim works out from the cans. */
interface ItemRef {
  order: number
  item: number
}

/** An open item and the can the matching gave it (see `matchItemsToCans`). */
export interface ItemCanMatch {
  orderNumber: number
  /** The item's index in its order. */
  item: number
  canId: string
}

/** The station a can sits in, or `''` if it isn't in a station slot. */
function slotStation(can: Readonly<Can>): string {
  return can.location.kind === 'slot' ? can.location.stationId : ''
}

/** True if the can holds exactly the recipe, full, in the sheen, finished: ready to hand over. */
function readyToSell(can: Readonly<Can>, paint: CanPaint, recipe: Ounces, config: Config) {
  return (
    can.state === 'finished' &&
    totalOunces(paint.ounces) === config.canSizeOunces &&
    INGREDIENT_IDS.every((id) => paint.ounces[id] === recipe[id])
  )
}

/**
 * Which can is on its way to each open item: a maximum matching of open items (status `toDo` or
 * `inProgress`) to the cans that count for them (`canCountsForItem`), one can per item. Items are
 * tried oldest order first, then in item order, and each takes the first free can it can, moving
 * an earlier item to another can only if that frees one up and there is no free one (augmenting
 * paths), so an earlier item never loses out to a later one. Cans are tried finished paint of
 * exactly the item on the shelf first, then other such paint (left over), then the rest, oldest
 * first: paint that's ready to sell is matched before a new can is, and a shelf can matched to an
 * order stays with it when another can of the same paint finishes.
 */
export function matchItemsToCans(state: GameState, config: Config = CONFIG): ItemCanMatch[] {
  if (state.cans.length === 0 || state.orders.length === 0) return []
  // Each can's paint and each color's recipe worked out once, not once per pairing.
  const paints = state.cans.map((can) => canPaint(can, state.pours))
  if (paints.every((p) => p === null)) return []
  const recipes = new Map<string, Ounces | null>()
  const recipeOf = (code: string) => {
    if (!recipes.has(code)) {
      const color = colorByCode(code, config)
      recipes.set(code, color ? recipeOunces(color) : null)
    }
    return recipes.get(code) ?? null
  }
  const setAside = assignedItemKeys(state)
  const shelves = new Set(state.layout.stations.filter((s) => s.type === 'shelf').map((s) => s.id))
  const refs: ItemRef[] = []
  const options: number[][] = []
  state.orders.forEach((order, o) => {
    if (order.status !== 'open') return
    order.items.forEach((item, i) => {
      if (item.status === 'delivered' || setAside.has(`${order.number}/${i}`)) return
      const recipe = recipeOf(item.color)
      if (!recipe) return
      const shelved: number[] = []
      const ready: number[] = []
      const others: number[] = []
      paints.forEach((paint, c) => {
        if (!paint || !paintFits(paint, item.sheen, recipe)) return
        const can = state.cans[c]
        if (!readyToSell(can, paint, recipe, config)) others.push(c)
        else if (shelves.has(slotStation(can))) shelved.push(c)
        else ready.push(c)
      })
      if (shelved.length + ready.length + others.length === 0) return
      refs.push({ order: o, item: i })
      options.push([...shelved, ...ready, ...others])
    })
  })
  const owner = new Array<number>(state.cans.length).fill(-1)
  const tryItem = (r: number, seen: boolean[]): boolean => {
    // A free can first, so an item only gives up its can (say, stored paint) when there's no
    // other way to serve one more item.
    for (const c of options[r]) {
      if (seen[c] || owner[c] !== -1) continue
      seen[c] = true
      owner[c] = r
      return true
    }
    for (const c of options[r]) {
      if (seen[c]) continue
      seen[c] = true
      if (owner[c] === -1 || tryItem(owner[c], seen)) {
        owner[c] = r
        return true
      }
    }
    return false
  }
  refs.forEach((_, r) => {
    tryItem(r, new Array<boolean>(state.cans.length).fill(false))
  })
  const result: ItemCanMatch[] = []
  owner.forEach((r, c) => {
    if (r === -1) return
    const { order, item } = refs[r]
    result.push({ orderNumber: state.orders[order].number, item, canId: state.cans[c].id })
  })
  return result
}

/** Which items have a can on its way (`matchItemsToCans`), as `"order/item"` keys. */
export function itemsInProgress(state: GameState, config: Config = CONFIG): Set<string> {
  return new Set(matchItemsToCans(state, config).map((m) => `${m.orderNumber}/${m.item}`))
}

/**
 * Brings every open item's `toDo` / `inProgress` / `ready` status up to date with the cans (see
 * the top of the file). Returns the same state object when nothing changed.
 */
export function refreshOrderStatuses(state: GameState, config: Config = CONFIG): GameState {
  if (state.orders.length === 0) return state
  const going = itemsInProgress(state, config)
  const ready = assignedItemKeys(state)
  let changed = false
  const orders = state.orders.map((order) => {
    if (order.status !== 'open') return order
    let orderChanged = false
    const items = order.items.map((item, index) => {
      if (item.status === 'delivered') return item
      const key = `${order.number}/${index}`
      const status: OrderItemStatus = ready.has(key)
        ? 'ready'
        : going.has(key)
          ? 'inProgress'
          : 'toDo'
      if (status === item.status) return item
      orderChanged = true
      return { ...item, status }
    })
    if (!orderChanged) return order
    changed = true
    return { ...order, items }
  })
  return changed ? { ...state, orders } : state
}
