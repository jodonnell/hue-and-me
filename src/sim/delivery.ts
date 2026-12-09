import { carriedCan, type Outcome } from './cans'
import { CONFIG, secondsToTicks, type Config } from './config'
import { collectionSpotOf } from './customers'
import { addStats, recordMixBonus, recordSale, recordTip, zeroStats, type Sale } from './ledger'
import { log } from './log'
import { assignedItemKeys, canCountsForItem, orderItemPrice, orderTotal } from './orders'
import {
  INGREDIENT_IDS,
  canAmount,
  colorByCode,
  formatOunces,
  matchMix,
  mixAccuracy,
  closestColor,
  paintTarget,
  recipeUnits,
  roundDollars,
  sellsAs,
  tolerancesAt,
  type Mix,
} from './paint'
import { tileAt } from './store'
import type {
  Can,
  CanAssignment,
  Customer,
  CustomerExit,
  GameState,
  MoneyEvent,
  Order,
  OrderItem,
  PlayerId,
  Station,
  StoreStats,
} from './types'

/*
 * Delivery, payment and customers leaving (the Mixing spec steps 6 and 7, the Customers spec).
 *
 * Pickup area. Each of its slots holds a group of cans: one order's bundle (`ready` cans, each
 * set aside for one of that order's items by its `assignment`), or the paint a customer who gave
 * up left behind (plain `finished` cans with no assignment). Putting a finished can into an empty
 * slot sets it aside for the oldest open order with an item it matches (it sells as the item's
 * color, see `sellsAs`, in the item's sheen) that isn't delivered or set aside yet; an order that already has a bundle takes the can
 * into that bundle's slot instead. Picking up (interact) a bundle takes the whole bundle; on left-
 * over paint it takes one can.
 *
 * Bundles. A player may carry a group of cans only as a bundle from the pickup area (or what's
 * left of one: if its customer gives up while it's carried, its cans turn back into plain
 * finished paint in the player's hands). A carried bundle can go back into an empty pickup slot,
 * be given to a customer, or be thrown away; nothing else. Everywhere else a slot or a pair of
 * hands holds one can.
 *
 * Delivery. Interact on a waiting customer while carrying paint: a bundle set aside for their
 * order is handed over whole; plain finished paint is checked can by can against their items
 * that are neither delivered nor set aside (it sells as the item's color, in its sheen, finished),
 * and every can that matches one is handed over. Each can handed over is paid at once (its item's
 * selling price, to the shared cash, plus the perfect-mix bonus when every ingredient is within
 * the perfect tolerance, 5.4) and its item marked delivered, exactly once, since the can leaves
 * the game in the same step. A can too far off the recipe is refused: the customer won't pay for
 * it, and keeps waiting for a better one. When the last item is delivered the order is complete: the tip is paid and the
 * customer leaves happy. Paint that matches nothing is refused with the reason
 * (`deliveryRefusal`). Paint is handed over either next to the customer on the customer floor
 * (walking out) or across the desk to a customer at a collection spot (`serving.ts`); when the
 * delivery that completes an order is made by walking out, the walk-out tip is paid as well,
 * once (`walkOutTipFor`).
 *
 * Giving up. A customer whose patience reaches 0 (queueing or waiting) leaves angry; their order,
 * if any, is lost, and any cans set aside for it become plain finished paint where they are.
 *
 * Closed orders are counted in `stats` and dropped from `orders` straight away, so the order cap
 * and snapshot limits only ever count open ones.
 */

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

/** Running totals of a new campaign. */
export function emptyStats(): StoreStats {
  return zeroStats()
}

/** Every can a player is carrying (one, or a bundle), in can order. */
export function carriedCans(state: Pick<GameState, 'cans'>, playerId: PlayerId): Can[] {
  return state.cans.filter((c) => c.location.kind === 'player' && c.location.playerId === playerId)
}

/** Every can in a station slot (several only in a pickup area slot), in can order. */
export function cansInSlot(state: Pick<GameState, 'cans'>, stationId: string, slot: number): Can[] {
  return state.cans.filter(
    (c) =>
      c.location.kind === 'slot' && c.location.stationId === stationId && c.location.slot === slot
  )
}

/**
 * True if what a player carries counts as a bundle: more than one can, or a can set aside for an
 * order. A bundle only goes into the pickup area, to a customer or in the bin.
 */
export function isBundle(cans: readonly Can[]): boolean {
  return cans.length > 1 || cans.some((c) => c.state === 'ready')
}

/**
 * Why a group of cans can't share one place, or `null` if it can: `pickup` (a pickup area slot)
 * and `player` (hands) hold one order's bundle (all `ready` for the same order) or plain finished
 * paint; any other slot holds at most one can. A `ready` can is only ever in the pickup area or
 * carried, and has an assignment exactly when it's `ready`.
 */
export function canGroupProblem(
  cans: readonly Pick<Can, 'state' | 'assignment'>[],
  place: 'pickup' | 'player' | 'slot'
): string | null {
  for (const can of cans) {
    if ((can.state === 'ready') !== (can.assignment !== null)) return 'bad assignment'
    if (can.state === 'ready' && place === 'slot') return 'ready can outside the pickup area'
  }
  if (cans.length <= 1) return null
  if (place === 'slot') return 'two cans in one slot'
  const order = cans[0].assignment?.order ?? null
  const sameBundle = order !== null && cans.every((c) => c.assignment?.order === order)
  const allLeftover = cans.every((c) => c.state === 'finished')
  return sameBundle || allLeftover ? null : 'mixed group'
}

/**
 * True if the can sells as the item's color at the item's amount (7.2), in its sheen (state not
 * checked; see `sellsAs`).
 */
export function canMatchesItem(
  can: Readonly<Pick<Can, 'ounces' | 'water' | 'resin' | 'sheen'>>,
  item: Readonly<Pick<OrderItem, 'color' | 'sheen' | 'amount'>>,
  config: Config = CONFIG
): boolean {
  const color = colorByCode(item.color, config)
  return color !== undefined && can.sheen === item.sheen && sellsAs(can, color, config, item.amount)
}

/**
 * The bonus a can earns on top of its item's price (5.4): `perfectMixBonusPercent` of the price,
 * rounded half up, at least `minPerfectMixBonus`, for a perfect mix of the item's color; else 0.
 */
export function mixBonusFor(
  can: Readonly<Pick<Can, 'ounces' | 'water' | 'resin'>>,
  item: Readonly<Pick<OrderItem, 'color' | 'sheen' | 'amount'>>,
  config: Config = CONFIG
): number {
  const color = colorByCode(item.color, config)
  if (!color || mixAccuracy(can, color, config, item.amount) !== 'perfect') return 0
  const percent = Number.isFinite(config.pricing.perfectMixBonusPercent)
    ? Math.max(0, config.pricing.perfectMixBonusPercent)
    : 0
  if (percent === 0) return 0
  const least = Number.isFinite(config.pricing.minPerfectMixBonus)
    ? Math.max(0, config.pricing.minPerfectMixBonus)
    : 0
  return Math.max(least, roundDollars((orderItemPrice(item, config) * percent) / 100))
}

/**
 * How a mix is off a recipe at `amount` (default a full can), for a refusal: the parts further off
 * than the sale tolerance at that amount, the base's water and resin first (8.1), e.g. "Resin 1.6
 * oz (needs 1), White 1.9 oz (needs 1.5)".
 */
export function offByText(
  mix: Readonly<Mix>,
  code: string,
  config: Config = CONFIG,
  amount: number = recipeUnits(config)
): string {
  const color = colorByCode(code, config)
  if (!color) return ''
  const target = paintTarget(color, amount, config)
  const { sale } = tolerancesAt(amount, config)
  const parts: { name: string; have: number; want: number }[] = [
    { name: 'Water', have: mix.water, want: target.water },
    { name: 'Resin', have: mix.resin, want: target.resin },
    ...INGREDIENT_IDS.map((id) => ({
      name: config.ingredients.find((i) => i.id === id)?.name ?? id,
      have: mix.ounces[id],
      want: target.ounces[id],
    })),
  ]
  return parts
    .filter((part) => Math.abs(part.have - part.want) > sale)
    .map((part) => `${part.name} ${formatOunces(part.have)} oz (needs ${formatOunces(part.want)})`)
    .join(', ')
}

/**
 * The refusal for paint of the right color (and with `sameSheen`, the right sheen) but not the
 * amount any of `items` asks for (7.2), or `null`: "Wrong amount: they asked for 2 oz of Sky
 * Blue, this can is 4 oz." Only for paint that sells as a color (`matchMix`; the amount it's
 * shown as).
 */
function wrongAmountReason(
  can: Readonly<Pick<Can, 'ounces' | 'water' | 'resin' | 'sheen'>>,
  items: readonly OrderItem[],
  sameSheen: boolean,
  config: Config
): string | null {
  const match = matchMix(can, config)
  if (match.kind !== 'color') return null
  const item = items.find(
    (i) =>
      i.color === match.color.code &&
      (!sameSheen || i.sheen === can.sheen) &&
      !canMatchesItem(can, i, config)
  )
  if (!item) return null
  const name = colorLabel(item.color, config)
  return `Wrong amount: they asked for ${formatOunces(item.amount)} oz of ${name}, this can is ${formatOunces(match.amount)} oz.`
}

/** Indices of an order's items that are neither delivered nor set aside. */
function freeItems(order: Readonly<Order>, assigned: ReadonlySet<string>): number[] {
  const free: number[] = []
  order.items.forEach((item, index) => {
    if (item.status !== 'delivered' && !assigned.has(`${order.number}/${index}`)) free.push(index)
  })
  return free
}

/**
 * Pairs cans with an order's items (7.2): a can may sell at two neighbouring amounts, so taking
 * the first item it fits can leave another can with nothing (3.6 oz of Sky Blue fits a 3 oz and a
 * 4 oz item, a 3.0 oz one only the 3 oz). Tries every pairing of `items` (an order holds at most
 * a few) with `cans` and keeps the one that places the most cans; then the one that leaves the
 * most of the other items to `others` (the store's other cans, counted as `canCountsForItem` does:
 * a can handed over alone shouldn't take the item another can on the shelf needs); then the most
 * cans at the amount they're shown as (`matchMix`); among equals, earlier cans to earlier items.
 * Each pair is `[index into cans, item index]`, in item order.
 */
export function pairCansWithItems(
  cans: readonly Readonly<Pick<Can, 'ounces' | 'water' | 'resin' | 'sheen'>>[],
  order: Readonly<Order>,
  items: readonly number[],
  config: Config = CONFIG,
  others: readonly Readonly<Can>[] = []
): [number, number][] {
  const fits = items.map((i) => cans.map((can) => canMatchesItem(can, order.items[i], config)))
  // Only cans that fit something are worth the search (a desk may hold many that don't).
  const useful = cans.map((_, c) => fits.some((row) => row[c]))
  if (!useful.some(Boolean)) return []
  const shown = cans.map((can, c) => {
    if (!useful[c]) return null
    const match = matchMix(can, config)
    return match.kind === 'color' ? match.amount : null
  })
  const otherFits = items.map((i) =>
    others.map((can) => canCountsForItem(can, order.items[i], config))
  )
  const helpful = others.map((_, o) => otherFits.some((row) => row[o]))
  /** How many of the items `open` (indices into `items`) the other cans can still go to. */
  const covered = (open: readonly number[]): number => {
    if (!helpful.some(Boolean)) return 0
    const owner = new Array<number>(others.length).fill(-1)
    const take = (k: number, seen: boolean[]): boolean => {
      for (let o = 0; o < others.length; o++) {
        if (!helpful[o] || seen[o] || !otherFits[k][o]) continue
        seen[o] = true
        if (owner[o] === -1 || take(owner[o], seen)) {
          owner[o] = k
          return true
        }
      }
      return false
    }
    return open.filter((k) => take(k, new Array<boolean>(others.length).fill(false))).length
  }
  let best: [number, number][] = []
  let bestScore = [0, -1, 0]
  const used = new Set<number>()
  const chosen: [number, number][] = []
  const open: number[] = []
  const search = (k: number, placed: number, atShown: number) => {
    if (k === items.length) {
      const score = [placed, covered(open), atShown]
      const i = score.findIndex((v, j) => v !== bestScore[j])
      if (i >= 0 && score[i] > bestScore[i]) {
        bestScore = score
        best = [...chosen]
      }
      return
    }
    // Even placing a can on every item left can't beat the most placed so far: stop.
    if (placed + items.length - k < bestScore[0]) return
    const item = items[k]
    for (let c = 0; c < cans.length; c++) {
      if (!useful[c] || used.has(c) || !fits[k][c]) continue
      used.add(c)
      chosen.push([c, item])
      search(k + 1, placed + 1, atShown + (shown[c] === order.items[item].amount ? 1 : 0))
      chosen.pop()
      used.delete(c)
    }
    open.push(k)
    search(k + 1, placed, atShown)
    open.pop()
  }
  search(0, 0, 0)
  return best
}

/** The pickup slot holding (part of) an order's bundle, if any. */
export function bundleSlotOf(
  state: Pick<GameState, 'cans' | 'layout'>,
  orderNumber: number
): { stationId: string; slot: number } | null {
  for (const can of state.cans) {
    if (can.assignment?.order !== orderNumber || can.location.kind !== 'slot') continue
    return { stationId: can.location.stationId, slot: can.location.slot }
  }
  return null
}

/** True if a player is carrying (part of) an order's bundle. */
export function bundleIsCarried(state: Pick<GameState, 'cans'>, orderNumber: number): boolean {
  return state.cans.some((c) => c.assignment?.order === orderNumber && c.location.kind === 'player')
}

/** What putting the carried can(s) into a pickup area slot would do. */
export type PickupPlacement =
  /** Nothing to offer here (e.g. a full slot of left-over paint). */
  | { kind: 'none' }
  /** Can't, and why, in words a player can read. */
  | { kind: 'refused'; reason: string }
  /** Put the carried bundle (or left-over paint) down here, as it is. */
  | { kind: 'bundle' }
  /** Set the carried finished can aside for this order item, here. */
  | { kind: 'assign'; assignment: CanAssignment }

/** Why a carried bundle can't go into a slot other than the pickup area's. */
export const BUNDLE_PLACE_REASON = 'Put the cans in the pickup area, or give them to the customer.'

/**
 * What the carried can(s) would do in a pickup area slot (see the top of the file). `carried`
 * is everything the player holds (not empty).
 */
export function pickupPlacement(
  state: GameState,
  carried: readonly Can[],
  station: Readonly<Station>,
  slot: number,
  config: Config = CONFIG
): PickupPlacement {
  const here = cansInSlot(state, station.id, slot)
  if (isBundle(carried)) {
    // A bundle stays in one slot: it goes back with the rest of its order, or alone if none.
    const orderNumber = carried[0].assignment?.order ?? null
    if (orderNumber === null) return here.length === 0 ? { kind: 'bundle' } : { kind: 'none' }
    const home = bundleSlotOf(state, orderNumber)
    if (home === null) return here.length === 0 ? { kind: 'bundle' } : { kind: 'none' }
    if (home.stationId === station.id && home.slot === slot) return { kind: 'bundle' }
    return here.length === 0
      ? { kind: 'refused', reason: `Add it to customer #${orderNumber}'s bundle.` }
      : { kind: 'none' }
  }
  const can = carried[0]
  if (can.state !== 'finished') {
    return { kind: 'refused', reason: 'Only finished paint goes in the pickup area.' }
  }
  const assigned = assignedItemKeys(state)
  // The store's other cans that may yet fill an item (7.2; not this one, nor paint set aside).
  const others = state.cans.filter((c) => c.id !== can.id && c.state !== 'ready')
  // Of the free items it fits, the one that leaves the rest to the other cans, then the one of
  // the amount it's shown as.
  const firstMatch = (order: Order) =>
    pairCansWithItems([can], order, freeItems(order, assigned), config, others)[0]?.[1]
  if (here.length > 0) {
    const orderNumber = here[0].assignment?.order
    const order = state.orders.find((o) => o.number === orderNumber && o.status === 'open')
    if (!order) return { kind: 'none' }
    const item = firstMatch(order)
    if (item === undefined) {
      return { kind: 'refused', reason: `This slot holds customer #${order.number}'s bundle.` }
    }
    return { kind: 'assign', assignment: { order: order.number, item } }
  }
  // An order's bundle is in one place: a slot elsewhere, or someone's hands.
  let blocked: string | null = null
  for (const order of state.orders) {
    if (order.status !== 'open') continue
    const item = firstMatch(order)
    if (item === undefined) continue
    if (bundleSlotOf(state, order.number) !== null) {
      blocked ??= `Add it to customer #${order.number}'s bundle.`
      continue
    }
    if (bundleIsCarried(state, order.number)) {
      blocked ??= `Customer #${order.number}'s bundle is being carried.`
      continue
    }
    return { kind: 'assign', assignment: { order: order.number, item } }
  }
  if (blocked !== null) return { kind: 'refused', reason: blocked }
  // The right color and sheen for an order, but not its amount (7.2).
  const wanted = state.orders
    .filter((o) => o.status === 'open')
    .flatMap((o) => freeItems(o, assigned).map((i) => o.items[i]))
  const wrongAmount = wrongAmountReason(can, wanted, true, config)
  if (wrongAmount) return { kind: 'refused', reason: wrongAmount }
  if (matchMix(can, config).kind !== 'color') {
    return { kind: 'refused', reason: 'Too far off any color to sell.' }
  }
  return { kind: 'refused', reason: 'No open order needs this paint.' }
}

/**
 * Puts what the player carries into a pickup area slot (interact's place action at the pickup area):
 * a bundle goes down as it is; a finished can is set aside (`ready`) for an order item. Refused
 * with the reason `pickupPlacement` gives.
 */
export function placeInPickup(
  state: GameState,
  playerId: PlayerId,
  station: Readonly<Station>,
  slot: number,
  config: Config = CONFIG
): Outcome<GameState> {
  if (station.type !== 'pickupArea') return refuse('Not the pickup area.')
  const carried = carriedCans(state, playerId)
  if (carried.length === 0) return refuse('Nothing to put down.')
  const placement = pickupPlacement(state, carried, station, slot, config)
  if (placement.kind === 'none') return refuse('Nothing to do here.')
  if (placement.kind === 'refused') return refuse(placement.reason)
  const ids = new Set(carried.map((c) => c.id))
  const location = { kind: 'slot' as const, stationId: station.id, slot }
  const cans = state.cans.map((c): Can => {
    if (!ids.has(c.id)) return c
    if (placement.kind === 'bundle') return { ...c, location }
    return { ...c, location, state: 'ready', assignment: placement.assignment }
  })
  if (placement.kind === 'assign') {
    log.info('Can set aside', { playerId, canId: carried[0].id, order: placement.assignment.order })
  }
  return ok({ ...state, cans })
}

/**
 * Takes from a pickup area slot (interact's pick-up action there): a bundle comes up whole, still set
 * aside for its order; of left-over paint, one can (the newest).
 */
export function takeFromPickup(
  state: GameState,
  playerId: PlayerId,
  station: Readonly<Station>,
  slot: number
): Outcome<GameState> {
  if (station.type !== 'pickupArea') return refuse('Not the pickup area.')
  if (carriedCan(state, playerId)) return refuse('Hands full.')
  const here = cansInSlot(state, station.id, slot)
  if (here.length === 0) return refuse('The slot is empty.')
  const bundle = here.some((c) => c.state === 'ready')
  const taking = new Set(bundle ? here.map((c) => c.id) : [here[here.length - 1].id])
  const location = { kind: 'player' as const, playerId }
  return ok({
    ...state,
    cans: state.cans.map((c) => (taking.has(c.id) ? { ...c, location } : c)),
  })
}

// ---------------------------------------------------------------------------------------------
// Delivering to customers

/** A can handed over for an item of the customer's order. */
export interface Delivery {
  canId: string
  item: number
}

function sheenLabel(sheen: OrderItem['sheen'], config: Config): string {
  return config.sheens.find((s) => s.id === sheen)?.name ?? sheen
}

function colorLabel(code: string, config: Config): string {
  return colorByCode(code, config)?.name ?? code
}

/** The customer a player could deliver to: waiting, with an open order. */
export function deliverableOrder(
  state: Pick<GameState, 'orders'>,
  customer: Readonly<Customer>
): Order | undefined {
  if (customer.phase !== 'waiting' || customer.orderNumber === null) return undefined
  return state.orders.find(
    (o) => o.number === customer.orderNumber && o.status === 'open' && o.customerId === customer.id
  )
}

/**
 * Why a can isn't what a customer wants (`free` are the order's items neither delivered nor set
 * aside), as a player reads it: not finished yet, a custom mix, their paint is already waiting
 * in the pickup area, the wrong sheen for a color they want, or the wrong color.
 */
function refusalFor(
  can: Readonly<Can>,
  order: Readonly<Order>,
  free: readonly number[],
  config: Config
): string {
  switch (can.state) {
    case 'empty':
      return 'That can is empty.'
    case 'base':
    case 'baseShaking':
    case 'baseMixed':
      return "That's only a base: it still needs pigments, a lid, hammering and shaking."
    case 'mixing':
      return 'Not finished: it still needs a lid, hammering and shaking.'
    case 'looseLid':
    case 'hammering':
      return 'Not finished: hammer the lid shut and shake it first.'
    case 'sealed':
    case 'shaking':
      return 'Not finished: shake it first.'
    default:
      break
  }
  if (free.length === 0) return 'Their paint is already waiting in the pickup area.'
  const items = free.map((i) => order.items[i])
  const sameColor = items.find((item) => {
    const color = colorByCode(item.color, config)
    return color !== undefined && sellsAs(can, color, config, item.amount)
  })
  if (sameColor) return `Wrong sheen: ${sheenLabel(sameColor.sheen, config)} needed.`
  const wrongAmount = wrongAmountReason(can, items, false, config)
  if (wrongAmount) return wrongAmount
  if (matchMix(can, config).kind !== 'color') {
    // Too far off any color (5.4). Nearest a color they want: say how it's off (at the amount it
    // nearly is, if they want that); else it's just a custom mix.
    const closest = closestColor(can, config)
    const amount = canAmount(can, config)
    const near = items.filter((item) => item.color === closest?.code)
    const wanted = near.find((item) => item.amount === amount) ?? near[0]
    if (!wanted) return "Custom mixes can't be sold."
    const off = offByText(can, wanted.color, config, wanted.amount)
    const name = colorLabel(wanted.color, config)
    return `Too far off ${name} to sell${off ? `: ${off}` : ''}. They won't pay for it.`
  }
  const names = [...new Set(items.map((item) => colorLabel(item.color, config)))]
  return `Wrong color: ${names.join(' or ')} needed.`
}

/**
 * What handing the player's paint to a customer would do: which cans go to which items, or why
 * not (see the top of the file). Pure; `deliver` carries it out.
 */
export function planDelivery(
  state: GameState,
  playerId: PlayerId,
  customer: Readonly<Customer>,
  config: Config = CONFIG
): Outcome<Delivery[]> {
  return planHandOver(state, carriedCans(state, playerId), customer, config)
}

/**
 * What handing `carried` (what a player holds, or the bundle in a pickup area slot) to a
 * customer would do: which cans go to which items, or why not. Pure.
 */
export function planHandOver(
  state: GameState,
  carried: readonly Can[],
  customer: Readonly<Customer>,
  config: Config = CONFIG
): Outcome<Delivery[]> {
  if (carried.length === 0) return refuse('Bring them the paint they ordered.')
  const order = deliverableOrder(state, customer)
  if (!order) return refuse('This customer is not waiting for paint.')
  const bundleOrder = carried.find((c) => c.assignment !== null)?.assignment?.order
  if (bundleOrder !== undefined) {
    if (bundleOrder !== order.number) return refuse(`This bundle is for customer #${bundleOrder}.`)
    const deliveries: Delivery[] = []
    for (const can of carried) {
      const item = can.assignment && order.items[can.assignment.item]
      if (
        !can.assignment ||
        can.assignment.order !== order.number ||
        can.state !== 'ready' ||
        !item ||
        item.status === 'delivered' ||
        !canMatchesItem(can, item, config)
      ) {
        return refuse('This bundle is not right for them.')
      }
      deliveries.push({ canId: can.id, item: can.assignment.item })
    }
    return ok(deliveries)
  }
  const free = freeItems(order, assignedItemKeys(state))
  // The most cans each to an item it fills (7.2: not just the first it fits).
  const finished = carried.filter((can) => can.state === 'finished')
  const others = state.cans.filter(
    (c) => c.state !== 'ready' && !carried.some((held) => held.id === c.id)
  )
  const deliveries: Delivery[] = pairCansWithItems(finished, order, free, config, others)
    .map(([c, item]) => ({ canId: finished[c].id, item }))
    .sort(
      (a, b) =>
        carried.findIndex((c) => c.id === a.canId) - carried.findIndex((c) => c.id === b.canId)
    )
  if (deliveries.length > 0) return ok(deliveries)
  return refuse(refusalFor(carried[0], order, free, config))
}

/** Why the player's paint can't go to this customer, or `null` if it can. */
export function deliveryRefusal(
  state: GameState,
  playerId: PlayerId,
  customer: Readonly<Customer>,
  config: Config = CONFIG
): string | null {
  const plan = planDelivery(state, playerId, customer, config)
  return plan.ok ? null : plan.reason
}

/**
 * The tip for an order (the Pricing spec): a percent of its total by the share of patience the
 * customer has left, rounded once to whole dollars, half up.
 */
export function tipFor(
  total: number,
  customer: Readonly<Pick<Customer, 'patience' | 'patienceTotal'>>,
  config: Config = CONFIG
): number {
  const share = customer.patience / Math.max(1, customer.patienceTotal)
  const tier = config.pricing.tips.find((t) => share >= t.minShare)
  return tier ? roundDollars((total * tier.percent) / 100) : 0
}

/**
 * A served customer's satisfaction (the Pricing spec, revised in 4.4), in basis points
 * (hundredths of a percent, 0 to 10000), so the day's average is rounded only once, when it's
 * shown: full marks if they were still happy when their order completed (at least
 * `CONFIG.customers.moods.happy` of their patience left, the share that also earns the full tip),
 * else in proportion to what they had left.
 * Making paint takes time (at least about 30 s a can with 15 s of shaking, out of 110 s for the
 * simplest color), so the share left alone could never come near full marks.
 */
export function satisfactionPoints(
  customer: Readonly<Pick<Customer, 'patience' | 'patienceTotal'>>,
  config: Config = CONFIG
): number {
  const share = customer.patience / Math.max(1, customer.patienceTotal)
  const full = config.customers.moods.happy
  const scaled = Number.isFinite(full) && full > 0 ? share / full : share > 0 ? 1 : 0
  return Math.min(10_000, Math.max(0, Math.round(scaled * 10_000)))
}

function addMoneyEvent(
  state: GameState,
  amount: number,
  kind: MoneyEvent['kind'],
  at: Readonly<Customer>,
  config: Config
): GameState {
  if (amount < 1) return state
  const event: MoneyEvent = {
    id: state.nextMoneyEventId,
    tick: state.tick,
    amount,
    kind,
    x: at.x,
    y: at.y,
  }
  return {
    ...state,
    moneyEvents: [...state.moneyEvents, event].slice(-Math.max(1, config.delivery.maxMoneyEvents)),
    nextMoneyEventId: state.nextMoneyEventId + 1,
  }
}

/**
 * The extra tip for walking out to the customer (the Pricing spec): `walkOutTipPercent` of the
 * order total, rounded once to whole dollars, half up.
 */
export function walkOutTipFor(total: number, config: Config = CONFIG): number {
  const percent = Number.isFinite(config.pricing.walkOutTipPercent)
    ? Math.max(0, config.pricing.walkOutTipPercent)
    : 0
  return roundDollars((total * percent) / 100)
}

/**
 * True if the player stands on the customer floor (their centre is on a customer tile), so
 * paint they hand over counts as walking out to the customer rather than across the desk.
 */
export function onCustomerFloor(
  state: Pick<GameState, 'players' | 'layout'>,
  playerId: PlayerId,
  config: Config = CONFIG
): boolean {
  const player = state.players.find((p) => p.id === playerId)
  if (!player) return false
  const scale = config.positionScale
  const tile = tileAt(state.layout, Math.floor(player.x / scale), Math.floor(player.y / scale))
  return tile?.zone === 'customer'
}

/** The customer stops waiting and walks out, happy or angry. */
function startLeaving(state: GameState, customerId: string, exit: CustomerExit): GameState {
  return {
    ...state,
    customers: state.customers.map((c) =>
      c.id === customerId
        ? { ...c, phase: 'leaving', exit, waitSpot: null, collectSpot: null, ordering: null }
        : c
    ),
  }
}

/**
 * Hands the player's paint to a customer (see `planDelivery`): each can leaves the game, its
 * item is marked delivered and its price paid into the shared cash with a floating amount. If
 * that was the last item, the tip is paid, the order closes as complete and the customer leaves
 * happy. A player on the customer floor (`onCustomerFloor`) has walked out to the customer:
 * if their delivery completes the order, the extra walk-out tip is paid too, once.
 */
export function deliver(
  state: GameState,
  playerId: PlayerId,
  customerId: string,
  config: Config = CONFIG
): Outcome<GameState> {
  const customer = state.customers.find((c) => c.id === customerId)
  if (!customer) return refuse('No such customer.')
  const carried = carriedCans(state, playerId)
  const walkedOut = onCustomerFloor(state, playerId, config)
  const result = handOver(state, carried, customer, walkedOut, config)
  if (result.ok) log.info('Delivered', { playerId, customerId, walkedOut })
  return result
}

/**
 * Hands `cans` (a player's paint, or a bundle from a pickup area slot) to a waiting customer:
 * see `deliver`. `walkedOut` pays the walk-out tip if this completes the order.
 */
export function handOver(
  state: GameState,
  cans: readonly Can[],
  customer: Readonly<Customer>,
  walkedOut: boolean,
  config: Config = CONFIG
): Outcome<GameState> {
  const plan = planHandOver(state, cans, customer, config)
  if (!plan.ok) return plan
  const order = deliverableOrder(state, customer)
  if (!order) return refuse('This customer is not waiting for paint.')
  const items = order.items.map((item) => ({ ...item }))
  const sales: Sale[] = []
  let bonuses = 0
  let perfect = 0
  let next = state
  for (const { canId, item } of plan.value) {
    const price = orderItemPrice(items[item], config)
    const can = cans.find((c) => c.id === canId)
    const bonus = can ? mixBonusFor(can, items[item], config) : 0
    items[item].status = 'delivered'
    sales.push({ canId, price })
    next = addMoneyEvent(next, price, 'sale', customer, config)
    next = addMoneyEvent(next, bonus, 'perfect', customer, config)
    if (bonus > 0) {
      bonuses += bonus
      perfect++
    }
    log.info('Can delivered', { canId, order: order.number, price, bonus })
  }
  // The cans leave the game as they're paid for, their material cost counted as sold (2.1).
  next = recordSale(next, sales, config)
  // Perfect mixes earn their bonus with the sale, once (the cans are gone now).
  next = recordMixBonus(next, bonuses, perfect)
  if (!items.every((item) => item.status === 'delivered')) {
    return ok({
      ...next,
      orders: next.orders.map((o) => (o.number === order.number ? { ...o, items } : o)),
    })
  }
  const total = orderTotal(order, config)
  const tip = tipFor(total, customer, config)
  // Paid once: the order closes in this same step, so it can't complete again.
  const extra = walkedOut ? walkOutTipFor(total, config) : 0
  log.info('Order complete', { order: order.number, tip, extra })
  next = addMoneyEvent(next, tip, 'tip', customer, config)
  next = addMoneyEvent(next, extra, 'walkOut', customer, config)
  next = addStats(
    recordTip(
      { ...next, orders: next.orders.filter((o) => o.number !== order.number) },
      tip,
      extra
    ),
    {
      customersServed: 1,
      fulfilmentTicks: Math.max(0, state.tick - order.placedTick),
      satisfaction: satisfactionPoints(customer, config),
    }
  )
  return ok(startLeaving(next, customer.id, 'happy'))
}

/**
 * The customer a pickup area slot's bundle could be handed to across the desk: the bundle's
 * order's customer, waiting at one of this pickup area's collection spots. `undefined` if the
 * slot holds no bundle or its customer isn't there.
 */
export function bundleCustomerAt(
  state: GameState,
  station: Readonly<Station>,
  slot: number,
  config: Config = CONFIG
): Customer | undefined {
  if (station.type !== 'pickupArea') return undefined
  const orderNumber = cansInSlot(state, station.id, slot).find((c) => c.assignment)?.assignment
    ?.order
  if (orderNumber === undefined) return undefined
  return state.customers.find(
    (c) =>
      c.orderNumber === orderNumber &&
      deliverableOrder(state, c) !== undefined &&
      collectionSpotOf(state.layout, c, config)?.stationId === station.id
  )
}

/**
 * Hands the bundle in a pickup area slot across the desk to its customer at a collection spot
 * (interact's hand-over there, empty-handed): paid like `deliver`, with no walk-out tip.
 */
export function handOverFromSlot(
  state: GameState,
  playerId: PlayerId,
  station: Readonly<Station>,
  slot: number,
  config: Config = CONFIG
): Outcome<GameState> {
  if (station.type !== 'pickupArea') return refuse('Not the pickup area.')
  if (carriedCan(state, playerId)) return refuse('Hands full.')
  const customer = bundleCustomerAt(state, station, slot, config)
  if (!customer) return refuse('Their customer is not at the desk.')
  const result = handOver(state, cansInSlot(state, station.id, slot), customer, false, config)
  if (result.ok) log.info('Handed over', { playerId, customerId: customer.id })
  return result
}

/**
 * Customers whose patience has run out give up (run by `tick` after the customers' step): those
 * still queueing or waiting for paint leave angry and count as lost. A lost order is dropped, and
 * the cans set aside for it become plain finished paint wherever they are (pickup area or hands).
 */
export function advanceDepartures(state: GameState): GameState {
  let next = state
  for (const customer of state.customers) {
    if (customer.patience > 0) continue
    if (customer.phase !== 'queueing' && customer.phase !== 'waiting') continue
    const lost = customer.orderNumber
    log.info('Customer gave up', { customerId: customer.id, order: lost })
    next = startLeaving(next, customer.id, 'angry')
    next = addStats(next, { customersLost: 1 })
    if (lost === null) continue
    next = {
      ...next,
      orders: next.orders.filter((o) => o.number !== lost),
      cans: next.cans.map((c) =>
        c.assignment?.order === lost ? { ...c, state: 'finished', assignment: null } : c
      ),
    }
  }
  return next
}

/** Drops floating amounts older than `CONFIG.delivery.moneyFloatSeconds`. */
export function expireMoneyEvents(state: GameState, config: Config = CONFIG): GameState {
  if (state.moneyEvents.length === 0) return state
  const keep = secondsToTicks(config.delivery.moneyFloatSeconds, config)
  // Paid during the step from `e.tick`, so first shown at `e.tick + 1`: kept for `keep` ticks.
  const events = state.moneyEvents.filter((e) => state.tick - e.tick <= keep)
  return events.length === state.moneyEvents.length ? state : { ...state, moneyEvents: events }
}
