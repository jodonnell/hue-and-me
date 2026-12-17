import { wholeAtLeast } from './read'
import { CLOCKWISE_STEPS, sameTile, tileCenter, tileKey } from './grid'
import { ok, refuse, type Outcome } from './outcome'
import { upgradedConfig } from './upgrades'
import { CONFIG, customerStepPerTick, secondsToTicks, type Config } from './config'
import { log } from './log'
import { colorByCode, complexity, recipeParts, recipeUnits } from './paint'
import { nextInt } from './rng'
import { customerTiles, isSolidTile, stationAt, tileAt } from './store'
import type {
  Axis,
  Customer,
  CustomerMood,
  GameState,
  Order,
  OrderItem,
  PlayerId,
  RngState,
  StoreLayout,
  TilePoint,
} from './types'
import { orderSizes } from './unlocks'
import { colorWeight, orderItemAmount } from './demand'

/*
 * Customers (the Customers spec): they come in from outside the entrance, line up on the queue
 * tiles for the register, give their order when a player takes it there, then browse an aisle
 * or wait to the side for their paint, walking up to a collection spot at the desk when it's
 * ready to hand over (`serving.ts`) and back again if it stops being so. Once served (or out
 * of patience, see `delivery.ts`) they walk back out of the nearest entrance and are gone a
 * tile beyond it.
 *
 * Movement is on the tile grid: a customer stands on a tile centre, picks the next tile towards
 * its goal and walks there in a straight line at `walkSpeed`, then picks again. The step is a
 * shortest path over customer tiles (never employee tiles, walls or stations) found by a
 * breadth-first search from the goal, which treats tiles a player overlaps and tiles other
 * customers stand on or are stepping onto as blocked: customers walk around people, and wait
 * when there's no way round. If a player walks into the tile a customer is stepping onto, the
 * customer stops until it's clear, so customers never walk into players. Customers don't block
 * players (a player can walk through a customer), so they can never trap a player.
 *
 * Customers only come in while the store is open, following the day's schedule
 * (`DayState.arrivals`, see `demand.ts`), which also says how many cans each orders; every other
 * random choice (entrance, look, the order, patience variation, where to wait) comes from the
 * RNG in state, so host and guest never disagree and a seed always plays out the same way.
 */

/** `CONFIG.customers`, checked and rounded once per config so a bad value can't break a tick. */
export interface CustomerSettings {
  arrivals: boolean
  maxInStore: number
  maxOrders: number
  orderSeconds: number
  /** Whole cans, 1 <= min <= max. */
  orderSize: { min: number; max: number }
  queuePatienceSeconds: number
  /** At least one entry, each at least 1. */
  productionPatienceSeconds: number[]
  extraCanPatienceSeconds: number
  /** Whole seconds, at least 0. */
  patienceVariationSeconds: number
  moods: { happy: number; neutral: number; impatient: number }
  /** At least 1. */
  looks: number
}

const settingsCache = new WeakMap<Config, CustomerSettings>()

/** A finite number, or `fallback`. */
function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

/** A whole-number range with `min <= low <= high`. */
function range(value: { min: number; max: number }, min: number) {
  const low = wholeAtLeast(value.min, min)
  return { min: low, max: Math.max(low, wholeAtLeast(value.max, low)) }
}

/**
 * The customer settings of a config, checked: ranges in whole numbers with min <= max, at least
 * one can per order, at least one look, counts and times never negative. Worked out once per
 * config object.
 */
export function customerSettings(config: Config = CONFIG): CustomerSettings {
  const cached = settingsCache.get(config)
  if (cached) return cached
  const raw = config.customers
  const table = raw.productionPatienceSeconds.map((s) => Math.max(1, finite(s, 1)))
  const settings: CustomerSettings = {
    arrivals: raw.arrivals === true,
    maxInStore: wholeAtLeast(raw.maxInStore, 0),
    maxOrders: wholeAtLeast(raw.maxOrders, 0),
    orderSeconds: Math.max(0, finite(raw.orderSeconds, 0)),
    orderSize: range(raw.orderSize, 1),
    queuePatienceSeconds: Math.max(0, finite(raw.queuePatienceSeconds, 0)),
    productionPatienceSeconds: table.length > 0 ? table : [60],
    extraCanPatienceSeconds: Math.max(0, finite(raw.extraCanPatienceSeconds, 0)),
    patienceVariationSeconds: wholeAtLeast(raw.patienceVariationSeconds, 0),
    moods: {
      happy: finite(raw.moods.happy, CONFIG.customers.moods.happy),
      neutral: finite(raw.moods.neutral, CONFIG.customers.moods.neutral),
      impatient: finite(raw.moods.impatient, CONFIG.customers.moods.impatient),
    },
    looks: wholeAtLeast(raw.looks, 1),
  }
  settingsCache.set(config, settings)
  return settings
}

/** True if the customer stands exactly on the centre of its tile (not mid-step). */
export function customerSettled(customer: Readonly<Customer>, config: Config = CONFIG): boolean {
  return (
    customer.x === tileCenter(customer.tile.x, config) &&
    customer.y === tileCenter(customer.tile.y, config)
  )
}

/** True if customers may walk on the tile: customer floor (or the entrance) with no station. */
export function isCustomerTile(layout: StoreLayout, x: number, y: number): boolean {
  return tileAt(layout, x, y)?.zone === 'customer' && !isSolidTile(layout, x, y)
}

/** The register customers queue for (the first in the layout), if any. */
function registerOf(layout: StoreLayout) {
  return layout.stations.find((s) => s.type === 'register')
}

/**
 * Layouts are never changed once made (a change makes a new layout), so what's worked out from
 * one alone is kept for it: customers ask for the queue, the entrances, the wait spots and the
 * collection spots every tick.
 */
const queueCache = new WeakMap<StoreLayout, readonly TilePoint[]>()
const entranceCache = new WeakMap<StoreLayout, Map<Config, readonly Entrance[]>>()
const waitSpotCache = new WeakMap<StoreLayout, WaitSpots>()
const collectionSpotCache = new WeakMap<StoreLayout, readonly CollectionSpot[]>()

/** Where customers wait after ordering (see `waitSpots`). */
type WaitSpots = { readonly browse: readonly TilePoint[]; readonly side: readonly TilePoint[] }

/** An entrance tile, and where a customer coming in by it starts (see `entrances`). */
type Entrance = { tile: TilePoint; start: { x: number; y: number } }

/**
 * The queue's places, front first: the queue tiles, nearest the register's customer side first
 * (ties by row, then column). Empty without a register or queue tiles.
 */
export function queueSpots(layout: StoreLayout): readonly TilePoint[] {
  const cached = queueCache.get(layout)
  if (cached) return cached
  const spots = findQueueSpots(layout)
  queueCache.set(layout, spots)
  return spots
}

function findQueueSpots(layout: StoreLayout): TilePoint[] {
  const register = registerOf(layout)
  const front = register ? customerTiles(register)[0] : undefined
  if (!front) return []
  const spots: TilePoint[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (tileAt(layout, x, y)?.area === 'queue' && isCustomerTile(layout, x, y)) {
        spots.push({ x, y })
      }
    }
  }
  const distance = (t: TilePoint) => Math.abs(t.x - front.x) + Math.abs(t.y - front.y)
  return spots.sort((a, b) => distance(a) - distance(b) || a.y - b.y || a.x - b.x)
}

/**
 * Entrance tiles customers come in by, each with where a customer starts: the centre of the
 * tile just outside the store (or the entrance itself if it has no outside neighbour).
 */
export function entrances(layout: StoreLayout, config: Config = CONFIG): readonly Entrance[] {
  let byConfig = entranceCache.get(layout)
  if (!byConfig) {
    byConfig = new Map()
    entranceCache.set(layout, byConfig)
  }
  const cached = byConfig.get(config)
  if (cached) return cached
  const result = findEntrances(layout, config)
  byConfig.set(config, result)
  return result
}

function findEntrances(layout: StoreLayout, config: Config): Entrance[] {
  const result: Entrance[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (tileAt(layout, x, y)?.kind !== 'entrance' || !isCustomerTile(layout, x, y)) continue
      const outside = CLOCKWISE_STEPS.find(({ dx, dy }) => !tileAt(layout, x + dx, y + dy))
      const ox = x + (outside?.dx ?? 0)
      const oy = y + (outside?.dy ?? 0)
      result.push({
        tile: { x, y },
        start: { x: tileCenter(ox, config), y: tileCenter(oy, config) },
      })
    }
  }
  return result
}

/**
 * Where customers wait after ordering, in row order: customer tiles beside the decorative aisles
 * (browsing), not in the queue, at the entrance or in front of the register or pickup area.
 * If those run out, any other such customer tile not beside the entrance ("waiting to the
 * side"). Customers are only let in while there's a spot for each of them (`arrivalProblem`).
 */
export function waitSpots(layout: StoreLayout): WaitSpots {
  let spots = waitSpotCache.get(layout)
  if (!spots) {
    spots = findWaitSpots(layout)
    waitSpotCache.set(layout, spots)
  }
  return spots
}

function findWaitSpots(layout: StoreLayout): WaitSpots {
  const reserved = layout.stations.flatMap((s) => customerTiles(s))
  const browse: TilePoint[] = []
  const side: TilePoint[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      if (!tile || !isCustomerTile(layout, x, y)) continue
      if (tile.area === 'queue' || tile.kind === 'entrance') continue
      if (reserved.some((r) => r.x === x && r.y === y)) continue
      const byEntrance = CLOCKWISE_STEPS.some(
        ({ dx, dy }) => tileAt(layout, x + dx, y + dy)?.kind === 'entrance'
      )
      const byAisle = CLOCKWISE_STEPS.some(({ dx, dy }) => {
        const type = stationAt(layout, x + dx, y + dy)?.type
        return type === 'brushAisle' || type === 'sampleAisle'
      })
      if (byAisle) browse.push(Object.freeze({ x, y }))
      else if (!byEntrance) side.push(Object.freeze({ x, y }))
    }
  }
  // Frozen: kept for the layout and shared by every caller.
  return Object.freeze({ browse: Object.freeze(browse), side: Object.freeze(side) })
}

/** A collection spot: a customer tile in front of a desk station players hand paint across. */
export interface CollectionSpot {
  tile: TilePoint
  /** The pickup area or front counter it's in front of. */
  stationId: string
}

/**
 * Where customers walk up to collect their paint, in layout order: the customer tiles (see
 * `customerTiles`) of every pickup area and front counter, except tiles beside the queue. They're
 * never wait spots or queue places (wait spots leave out every station's customer tiles), and
 * leaving out the tiles beside the queue keeps a way out for the customer who has just ordered
 * at its front, so a customer collecting there never blocks the queue or the entrance.
 */
export function collectionSpots(layout: StoreLayout): readonly CollectionSpot[] {
  let spots = collectionSpotCache.get(layout)
  if (!spots) {
    spots = findCollectionSpots(layout)
    collectionSpotCache.set(layout, spots)
  }
  return spots
}

function findCollectionSpots(layout: StoreLayout): readonly CollectionSpot[] {
  const spots: CollectionSpot[] = []
  for (const station of layout.stations) {
    if (station.type !== 'pickupArea' && station.type !== 'frontCounter') continue
    for (const tile of customerTiles(station)) {
      if (!isCustomerTile(layout, tile.x, tile.y)) continue
      if (tileAt(layout, tile.x, tile.y)?.area === 'queue') continue
      const byQueue = CLOCKWISE_STEPS.some(
        ({ dx, dy }) => tileAt(layout, tile.x + dx, tile.y + dy)?.area === 'queue'
      )
      if (byQueue) continue
      if (spots.some((s) => sameTile(s.tile, tile))) continue
      spots.push(Object.freeze({ tile: Object.freeze(tile), stationId: station.id }))
    }
  }
  // Frozen: kept for the layout and shared by every caller.
  return Object.freeze(spots)
}

/**
 * The collection spot a customer stands on, settled (not walking up or away), if they were sent
 * there (`collectSpot`), or `undefined`.
 */
export function collectionSpotOf(
  layout: StoreLayout,
  customer: Readonly<Customer>,
  config: Config = CONFIG
): CollectionSpot | undefined {
  const spot = customer.collectSpot
  if (customer.phase !== 'waiting' || !spot || !sameTile(customer.tile, spot)) return undefined
  if (!customerSettled(customer, config)) return undefined
  return collectionSpots(layout).find((s) => sameTile(s.tile, spot))
}

/** The customers in the queue (lining up or ordering), front first. */
export function customerQueue(state: Pick<GameState, 'customers'>): Customer[] {
  return state.customers.filter((c) => c.phase === 'queueing' || c.phase === 'ordering')
}

/** What the register offers: nobody queueing, someone on their way, ready to order, ordering. */
export type RegisterStatus =
  | { kind: 'none' }
  | { kind: 'onTheWay'; customer: Customer }
  /** A player stands on the front spot, so the first customer can't get there. */
  | { kind: 'blocked'; customer: Customer }
  /** At the register, but there's nowhere for them to wait (or too many orders) yet. */
  | { kind: 'noRoom'; customer: Customer }
  | { kind: 'ready'; customer: Customer }
  | { kind: 'ordering'; customer: Customer; playerId: PlayerId }

/**
 * The register's status: only the first customer in the queue can be served, and only once they
 * stand at the front spot.
 */
export function registerStatus(state: GameState, config: Config = CONFIG): RegisterStatus {
  const first = customerQueue(state)[0]
  if (!first) return { kind: 'none' }
  if (first.phase === 'ordering' && first.ordering) {
    return { kind: 'ordering', customer: first, playerId: first.ordering.playerId }
  }
  const front = queueSpots(state.layout)[0]
  const there = front !== undefined && sameTile(first.tile, front) && customerSettled(first, config)
  if (!there) {
    const blocked = front !== undefined && playerTiles(state, config).has(tileKey(front))
    return { kind: blocked ? 'blocked' : 'onTheWay', customer: first }
  }
  if (
    freeWaitSpots(state).length === 0 ||
    state.orders.length >= customerSettings(config).maxOrders
  ) {
    return { kind: 'noRoom', customer: first }
  }
  return { kind: 'ready', customer: first }
}

/** Why the register can't take an order right now, for the HUD, or `null` if it can. */
export function registerUnavailableReason(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): string | null {
  const status = registerStatus(state, config)
  switch (status.kind) {
    case 'none':
      return 'Nobody is waiting to order.'
    case 'onTheWay':
      return 'The next customer is still on the way.'
    case 'blocked':
      return "Someone's standing in the customer's spot."
    case 'noRoom':
      return 'No room for another order yet.'
    case 'ordering':
      return status.playerId === playerId
        ? 'Taking the order…'
        : 'Your partner is taking this order.'
    case 'ready':
      return null
  }
}

function replaceCustomer(state: GameState, customer: Customer): GameState {
  return {
    ...state,
    customers: state.customers.map((c) => (c.id === customer.id ? customer : c)),
  }
}

/**
 * Starts taking the order of the customer at the front of the queue: they say what they want
 * `orderSeconds` later (see `advanceCustomers`). Refused unless that customer is there and
 * nobody is taking their order yet.
 */
export function startTakingOrder(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): Outcome<GameState> {
  const result = orderTakenBy(state, playerId, config)
  if (result.ok) {
    const customer = result.value.customers.find((c) => c.ordering?.playerId === playerId)
    log.info('Taking order', { playerId, customerId: customer?.id ?? null })
  }
  return result
}

/**
 * `startTakingOrder` without the log line: the same result, for a guest predicting its own press
 * (6.4), which works it out again on every refresh until the host answers.
 */
export function orderTakenBy(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): Outcome<GameState> {
  if (!state.players.some((p) => p.id === playerId)) return refuse('No such player.')
  const status = registerStatus(state, config)
  if (status.kind !== 'ready') {
    return refuse(registerUnavailableReason(state, playerId, config) ?? 'Nobody to serve.')
  }
  const doneTick = state.tick + secondsToTicks(customerSettings(config).orderSeconds, config)
  return ok(
    replaceCustomer(state, {
      ...status.customer,
      phase: 'ordering',
      moving: false,
      ordering: { playerId, doneTick },
    })
  )
}

/**
 * A customer's mood from the share of patience left; a leaving customer is happy (served) or
 * angry (gave up).
 */
export function customerMood(
  customer: Readonly<Pick<Customer, 'patience' | 'patienceTotal'> & { exit?: Customer['exit'] }>,
  config: Config = CONFIG
): CustomerMood {
  if (customer.exit === 'happy') return 'happy'
  if (customer.exit === 'angry') return 'angry'
  const share = customer.patience / Math.max(1, customer.patienceTotal)
  const { happy, neutral, impatient } = customerSettings(config).moods
  if (share >= happy) return 'happy'
  if (share >= neutral) return 'neutral'
  if (share >= impatient) return 'impatient'
  return 'angry'
}

/** Share of patience left, 0..1 (for meters). */
export function patienceShare(customer: Readonly<Pick<Customer, 'patience' | 'patienceTotal'>>) {
  return Math.min(1, Math.max(0, customer.patience / Math.max(1, customer.patienceTotal)))
}

/** Picks one of `items` with the RNG. Needs a non-empty list. */
function pick<T>(rng: RngState, items: readonly T[]): { value: T; rng: RngState } {
  const next = nextInt(rng, 0, items.length)
  return { value: items[next.value], rng: next.rng }
}

/** Ticks of production patience for an order's items (see `CONFIG.customers`), before variation. */
export function productionPatienceSeconds(
  items: readonly Pick<OrderItem, 'color'>[],
  config: Config = CONFIG
): number {
  const settings = customerSettings(config)
  const table = settings.productionPatienceSeconds
  let hardest = 1
  for (const item of items) {
    const color = colorByCode(item.color, config)
    if (color) hardest = Math.max(hardest, complexity(recipeParts(color)))
  }
  const base = table[Math.min(hardest, table.length) - 1] ?? 0
  return base + settings.extraCanPatienceSeconds * Math.max(0, items.length - 1)
}

/**
 * The customer reveals their order: the cans they came for (`Customer.orderSize`), each an
 * unlocked color (by the day's weights, see `colorWeight`) and sheen picked by the RNG, and an
 * amount (7.2, `orderItemAmount`), taken by `takenBy` (`null`: nobody, see `stressArrival`). Their
 * production patience starts, and they head for a free spot by an aisle (or to the side).
 */
function placeOrder(
  state: GameState,
  customer: Customer,
  config: Config,
  spot?: TilePoint,
  takenBy: PlayerId | null = null
): GameState {
  if (!spot && freeWaitSpots(state).length === 0) return state
  const settings = customerSettings(config)
  let rng = state.rng
  const draw = (min: number, maxExclusive: number) => {
    const next = nextInt(rng, min, maxExclusive)
    rng = next.rng
    return next.value
  }
  const colors = state.unlocks.colors.length > 0 ? state.unlocks.colors : [config.colors[0].code]
  const sheens = state.unlocks.sheens.length > 0 ? state.unlocks.sheens : [config.sheens[0].id]
  const size = Math.max(1, customer.orderSize)
  const items: OrderItem[] = []
  // A tutorial's customers order what its script says (see `tutorial.ts`).
  const scripted = state.tutorial?.customers.find((c) => c.customerId === customer.id)
  const full = recipeUnits(config)
  if (scripted) {
    items.push({ color: scripted.color, sheen: scripted.sheen, amount: full, status: 'toDo' })
  }
  // Colors are picked by weight (`colorWeight`): evenly unless the day favours some (or every
  // weight is 0).
  const weights = colors.map((code) => {
    const color = colorByCode(code, config)
    return color ? colorWeight(color, state.day.number, config) : 1
  })
  const totalWeight = weights.reduce((sum, w) => sum + w, 0)
  const pickColor = (): string => {
    if (totalWeight <= 0) return colors[draw(0, colors.length)]
    let roll = draw(0, totalWeight)
    for (let c = 0; c < colors.length; c++) {
      roll -= weights[c]
      if (roll < 0) return colors[c]
    }
    return colors[colors.length - 1]
  }
  // Each can's amount (7.2) is drawn on its own (`orderItemAmount`); a tutorial's are full cans.
  const amountOf = (i: number) =>
    state.tutorial
      ? full
      : orderItemAmount(state.day.seed, state.day.number, state.nextOrderNumber, i, config)
  for (let i = items.length; i < size; i++) {
    const color = pickColor()
    const sheen = sheens[draw(0, sheens.length)]
    items.push({ color, sheen, amount: amountOf(i), status: 'toDo' })
  }
  const variation = settings.patienceVariationSeconds
  const seconds = productionPatienceSeconds(items, config) + draw(-variation, variation + 1)
  const patience = secondsToTicks(Math.max(1, seconds), config)

  // Somewhere to wait that no other customer has picked. Taking the order made sure there is
  // one; if not (the layout changed), the customer keeps ordering until a spot frees up rather
  // than wait in the queue or the doorway.
  let waitSpot = spot
  if (!waitSpot) {
    const chosen = pick(rng, freeWaitSpots(state))
    rng = chosen.rng
    waitSpot = chosen.value
  }

  const order: Order = {
    number: state.nextOrderNumber,
    customerId: customer.id,
    items,
    placedTick: state.tick,
    status: 'open',
    claims: [],
    takenBy,
  }
  log.info('Order placed', { customerId: customer.id, order: order.number, cans: items.length })
  const next = replaceCustomer(state, {
    ...customer,
    phase: 'waiting',
    ordering: null,
    orderNumber: order.number,
    patience,
    patienceTotal: patience,
    waitSpot: { ...waitSpot },
    collectSpot: null,
    exit: null,
  })
  return { ...next, rng, orders: [...state.orders, order], nextOrderNumber: order.number + 1 }
}

/** Every tile a box of half size `half` centred at (x, y) overlaps, as `"x,y"` keys. */
function overlappedTiles(x: number, y: number, half: number, config: Config): string[] {
  const scale = config.positionScale
  const keys: string[] = []
  for (let ty = Math.floor((y - half) / scale); ty <= Math.floor((y + half - 1) / scale); ty++) {
    for (let tx = Math.floor((x - half) / scale); tx <= Math.floor((x + half - 1) / scale); tx++) {
      keys.push(`${tx},${ty}`)
    }
  }
  return keys
}

/** Tiles any player overlaps. */
function playerTiles(state: GameState, config: Config): Set<string> {
  const tiles = new Set<string>()
  for (const p of state.players) {
    for (const key of overlappedTiles(p.x, p.y, config.playerHalfSize, config)) tiles.add(key)
  }
  return tiles
}

/** Tiles a customer holds: the one it's on or stepping onto, and any its body still overlaps. */
function customerHeldTiles(customer: Readonly<Customer>, config: Config): string[] {
  return [
    tileKey(customer.tile),
    ...overlappedTiles(customer.x, customer.y, config.playerHalfSize, config),
  ]
}

/**
 * The next tile on a shortest path from `from` to `goal` over customer tiles, avoiding `blocked`
 * (the goal itself may be blocked: then the customer gets as close as it can and waits). `null`
 * if there's no way (or `from` is the goal). Deterministic: neighbours are tried north, east,
 * south, west. Bounded by the layout's size.
 */
export function nextStep(
  layout: StoreLayout,
  from: Readonly<TilePoint>,
  goal: Readonly<TilePoint>,
  blocked: ReadonlySet<string> = new Set()
): TilePoint | null {
  if (sameTile(from, goal) || !isCustomerTile(layout, goal.x, goal.y)) return null
  const { width, height } = layout
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height
  const distance = new Int32Array(width * height).fill(-1)
  distance[goal.y * width + goal.x] = 0
  const queue: number[] = [goal.y * width + goal.x]
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]
    const x = index % width
    const y = Math.floor(index / width)
    if (blocked.has(`${x},${y}`) && !(x === goal.x && y === goal.y)) continue
    for (const { dx, dy } of CLOCKWISE_STEPS) {
      const nx = x + dx
      const ny = y + dy
      if (!inside(nx, ny) || distance[ny * width + nx] !== -1) continue
      if (!isCustomerTile(layout, nx, ny)) continue
      distance[ny * width + nx] = distance[index] + 1
      queue.push(ny * width + nx)
    }
  }
  // Only steps that get closer: a customer next to a blocked goal waits rather than wander off.
  let best: TilePoint | null = null
  const here = distance[from.y * width + from.x]
  let bestDistance = here >= 0 ? here : Infinity
  for (const { dx, dy } of CLOCKWISE_STEPS) {
    const nx = from.x + dx
    const ny = from.y + dy
    if (!inside(nx, ny) || blocked.has(`${nx},${ny}`)) continue
    const d = distance[ny * width + nx]
    if (d >= 0 && d < bestDistance) {
      best = { x: nx, y: ny }
      bestDistance = d
    }
  }
  return best
}

/**
 * Where a customer is heading: their queue place, their collection spot or else wait spot, the
 * nearest entrance when leaving (ties to the first), or where they stand.
 */
function goalOf(
  customer: Readonly<Customer>,
  queueIndex: number,
  spots: readonly TilePoint[],
  exits: readonly TilePoint[]
) {
  if (customer.phase === 'queueing' && spots.length > 0) {
    return spots[Math.min(queueIndex, spots.length - 1)]
  }
  if (customer.phase === 'waiting' && customer.collectSpot) return customer.collectSpot
  if (customer.phase === 'waiting' && customer.waitSpot) return customer.waitSpot
  if (customer.phase === 'leaving' && exits.length > 0) {
    const distance = (t: TilePoint) =>
      Math.abs(t.x - customer.tile.x) + Math.abs(t.y - customer.tile.y)
    return exits.reduce((best, t) => (distance(t) < distance(best) ? t : best))
  }
  return customer.tile
}

/**
 * True if a customer on an entrance tile stands at its centre or beyond it on the way out (not
 * still stepping onto it from inside the store).
 */
function headingOut(
  customer: Readonly<Customer>,
  door: { tile: TilePoint; start: { x: number; y: number } },
  config: Config
): boolean {
  const cx = tileCenter(door.tile.x, config)
  const cy = tileCenter(door.tile.y, config)
  const dot = (customer.x - cx) * (door.start.x - cx) + (customer.y - cy) * (door.start.y - cy)
  return customerSettled(customer, config) || dot > 0
}

/**
 * One tick of a leaving customer standing in the entrance: they walk on, out of the store, to
 * the point a tile beyond it where customers come in. Returns `null` once they're there (gone).
 */
function walkOut(customer: Customer, out: { x: number; y: number }, config: Config) {
  if (customer.x === out.x && customer.y === out.y) return null
  const speed = customerStepPerTick(config)
  const dx = Math.max(-speed, Math.min(speed, out.x - customer.x))
  const dy = Math.max(-speed, Math.min(speed, out.y - customer.y))
  return {
    ...customer,
    x: customer.x + dx,
    y: customer.y + dy,
    facingX: sign(dx),
    facingY: sign(dy),
    moving: true,
  }
}

function sign(value: number): Axis {
  return value > 0 ? 1 : value < 0 ? -1 : 0
}

/**
 * One tick of walking for one customer (see the comment at the top). `goals` holds where every
 * customer is heading: two customers who each want the tile the other is on (say one going up to
 * collect where the other stands, and that one going back to the first one's tile to wait) pass
 * each other instead of waiting for each other forever.
 */
function walk(
  state: GameState,
  customer: Customer,
  goal: Readonly<TilePoint>,
  players: ReadonlySet<string>,
  goals: ReadonlyMap<string, TilePoint>,
  config: Config
): Customer {
  const blocked = new Set(players)
  for (const other of state.customers) {
    if (other.id === customer.id) continue
    const held = customerHeldTiles(other, config)
    const theirGoal = goals.get(other.id)
    const swapping =
      theirGoal !== undefined && sameTile(theirGoal, customer.tile) && held.includes(tileKey(goal))
    if (swapping) continue
    for (const key of held) blocked.add(key)
  }
  let tile = customer.tile
  if (customerSettled(customer, config)) {
    const step = sameTile(tile, goal) ? null : nextStep(state.layout, tile, goal, blocked)
    if (!step) return customer.moving ? { ...customer, moving: false } : customer
    tile = step
  } else if (players.has(tileKey(tile))) {
    // A player walked into the tile it's stepping onto: wait for them to move.
    return customer.moving ? { ...customer, moving: false } : customer
  }
  const tx = tileCenter(tile.x, config)
  const ty = tileCenter(tile.y, config)
  const speed = customerStepPerTick(config)
  const dx = Math.max(-speed, Math.min(speed, tx - customer.x))
  const dy = Math.max(-speed, Math.min(speed, ty - customer.y))
  return {
    ...customer,
    tile: { ...tile },
    x: customer.x + dx,
    y: customer.y + dy,
    facingX: dx !== 0 || dy !== 0 ? sign(dx) : customer.facingX,
    facingY: dx !== 0 || dy !== 0 ? sign(dy) : customer.facingY,
    moving: dx !== 0 || dy !== 0,
  }
}

/** Wait spots no customer has picked: by an aisle if any are free, else to the side. */
function freeWaitSpots(state: Pick<GameState, 'customers' | 'layout'>): TilePoint[] {
  const taken = state.customers.flatMap((c) => (c.waitSpot ? [c.waitSpot] : []))
  const free = (list: readonly TilePoint[]) =>
    list.filter((t) => !taken.some((o) => sameTile(o, t)))
  const spots = waitSpots(state.layout)
  const browse = free(spots.browse)
  return browse.length > 0 ? browse : free(spots.side)
}

/** Why a customer can't come in right now, or `null` if one can. */
function arrivalProblem(state: GameState, config: Config = CONFIG): string | null {
  if (state.day.phase !== 'open') return 'The store is closed.'
  const settings = customerSettings(config)
  if (state.customers.length >= settings.maxInStore) return 'The store is full.'
  // Everyone in the store who hasn't been served, and the newcomer, must have somewhere to wait.
  const spots = waitSpots(state.layout)
  const staying = state.customers.filter((c) => c.phase !== 'leaving').length
  if (spots.browse.length + spots.side.length <= staying) {
    return 'There is nowhere for another customer to wait.'
  }
  // Orders in state (and those still to come from customers inside) stay within the cap.
  const unordered = state.customers.filter(
    (c) => c.orderNumber === null && c.phase !== 'leaving'
  ).length
  if (state.orders.length + unordered >= settings.maxOrders) return 'Too many open orders.'
  const queue = queueSpots(state.layout)
  if (queue.length === 0) return 'There is no queue.'
  if (customerQueue(state).length >= queue.length) return 'The queue is full.'
  if (freeEntrances(state, config).length === 0) return 'The entrance is blocked.'
  return null
}

function freeEntrances(state: GameState, config: Config) {
  const blocked = playerTiles(state, config)
  for (const c of state.customers) for (const key of customerHeldTiles(c, config)) blocked.add(key)
  return entrances(state.layout, config).filter((e) => !blocked.has(tileKey(e.tile)))
}

/**
 * A new customer comes in at a free entrance (picked by the RNG, as is their look), just outside
 * the store, and heads for the queue, to order `orderSize` cans (default: picked by the RNG from
 * the order sizes unlocked, see `orderSizes`). Refused unless the store is open, and when the store
 * or queue is full or every entrance is blocked. Used by the day's schedule and the debug spawn.
 */
export function spawnCustomer(
  state: GameState,
  base: Config = CONFIG,
  orderSize?: number
): Outcome<GameState> {
  // 6.9: their patience as the store's upgrades make it (the debug spawn passes the base config).
  const config = upgradedConfig(base, state.upgrades)
  const problem = arrivalProblem(state, config)
  if (problem) return refuse(problem)
  return ok(admitCustomer(state, config, orderSize))
}

/** `spawnCustomer` without its checks: needs a free entrance. */
function admitCustomer(state: GameState, config: Config, orderSize?: number): GameState {
  const entrance = pick(state.rng, freeEntrances(state, config))
  let rng = entrance.rng
  let size = orderSize
  if (size === undefined) {
    const sizes = orderSizes(state.unlocks, config)
    const drawn = nextInt(rng, sizes.min, sizes.max + 1)
    rng = drawn.rng
    size = drawn.value
  }
  const look = nextInt(rng, 0, customerSettings(config).looks)
  const patience = secondsToTicks(customerSettings(config).queuePatienceSeconds, config)
  const customer: Customer = {
    id: `customer-${state.nextCustomerId}`,
    look: look.value,
    x: entrance.value.start.x,
    y: entrance.value.start.y,
    tile: { ...entrance.value.tile },
    facingX: 0,
    facingY: -1,
    moving: false,
    phase: 'queueing',
    patience,
    patienceTotal: patience,
    ordering: null,
    orderNumber: null,
    waitSpot: null,
    collectSpot: null,
    exit: null,
    orderSize: Math.max(1, Math.round(Number.isFinite(size) ? size : 1)),
  }
  log.info('Customer arrived', { customerId: customer.id })
  return {
    ...state,
    rng: look.rng,
    customers: [...state.customers, customer],
    nextCustomerId: state.nextCustomerId + 1,
  }
}

/**
 * The developer stress fill (`config.debug.stressCustomers`, `&stress=N` in `vite dev` only; 0,
 * off, in every release): while the store is open and has fewer than N customers, one more comes
 * in this tick, past `maxInStore`. They line up while the queue has room; after that they come in
 * with their order already placed (as if it had been taken) and walk to a free wait spot, and
 * none come in once every wait spot is taken (the fullest spots first, furthest from the doors).
 * Nobody serves them, so their patience runs out as usual; with 30 in the starting store there is
 * little room to walk, so those leaving may stand stuck in the crowd until others go. At most
 * `debug.maxStressCustomers`. For measuring the frame rate with a crowded store (5.7), not play.
 */
export function stressArrival(state: GameState, config: Config = CONFIG): GameState {
  const target = Math.min(
    wholeAtLeast(config.debug.maxStressCustomers, 0),
    wholeAtLeast(config.debug.stressCustomers, 0)
  )
  if (target === 0 || state.day.phase !== 'open' || state.customers.length >= target) return state
  if (freeEntrances(state, config).length === 0) return state
  const queueFull = customerQueue(state).length >= queueSpots(state.layout).length
  const spot = queueFull ? stressWaitSpot(state, config) : null
  if (queueFull && !spot) return state
  const unordered = state.customers.filter(
    (c) => c.orderNumber === null && c.phase !== 'leaving'
  ).length
  if (state.orders.length + unordered >= customerSettings(config).maxOrders) return state
  const admitted = admitCustomer(state, config)
  if (!queueFull) return admitted
  const customer = admitted.customers[admitted.customers.length - 1]
  return placeOrder(admitted, customer, config, spot ?? undefined)
}

/**
 * Where the next stress customer waits: of the free wait spots (by an aisle or to the side), the
 * one furthest from the entrances by a walk that keeps off every spot already picked (ties to the
 * first in row order), so the store fills from the back and newcomers needn't squeeze past those
 * already standing.
 */
function stressWaitSpot(state: GameState, config: Config): TilePoint | null {
  const { layout } = state
  const { width, height } = layout
  const { browse, side } = waitSpots(layout)
  const taken = new Set(
    state.customers.flatMap((c) => (c.waitSpot ? [c.waitSpot.y * width + c.waitSpot.x] : []))
  )
  const distance = new Int32Array(width * height).fill(-1)
  const queue: number[] = []
  for (const { tile } of entrances(layout, config)) {
    distance[tile.y * width + tile.x] = 0
    queue.push(tile.y * width + tile.x)
  }
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]
    const x = index % width
    const y = Math.floor(index / width)
    for (const { dx, dy } of CLOCKWISE_STEPS) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const next = ny * width + nx
      if (distance[next] !== -1 || taken.has(next) || !isCustomerTile(layout, nx, ny)) continue
      distance[next] = distance[index] + 1
      queue.push(next)
    }
  }
  let best: TilePoint | null = null
  let bestDistance = 0
  for (const t of [...browse, ...side]) {
    const d = distance[t.y * width + t.x]
    if (d > bestDistance) {
      best = t
      bestDistance = d
    }
  }
  return best
}

/**
 * One tick of customers, run by `tick` after the players have moved (`state.tick` is the new
 * tick): patience runs down (queueing and waiting; paused while ordering, and never below 0),
 * orders whose taking is done are revealed, a customer arrives if one is due on the day's
 * schedule and can come in,
 * and every customer walks one step towards their goal, in arrival order. A leaving customer who
 * reaches the entrance walks on out and is gone.
 */
export function advanceCustomers(state: GameState, config: Config = CONFIG): GameState {
  let next = state
  if (next.customers.length > 0) {
    next = {
      ...next,
      customers: next.customers.map((c) =>
        (c.phase === 'queueing' || c.phase === 'waiting') && c.patience > 0
          ? { ...c, patience: c.patience - 1 }
          : c
      ),
    }
    for (const customer of next.customers) {
      if (
        customer.phase === 'ordering' &&
        customer.ordering &&
        next.tick >= customer.ordering.doneTick
      ) {
        next = placeOrder(next, customer, config, undefined, customer.ordering.playerId)
      }
    }
  }

  const due = next.day.arrivals[0]
  if (customerSettings(config).arrivals && due && next.tick >= due.tick) {
    const arrived = spawnCustomer(next, config, due.cans)
    if (arrived.ok) {
      next = {
        ...arrived.value,
        day: { ...arrived.value.day, arrivals: arrived.value.day.arrivals.slice(1) },
      }
    }
  }

  next = stressArrival(next, config)

  if (next.customers.length === 0) return next
  const spots = queueSpots(next.layout)
  const doors = entrances(next.layout, config)
  const exits = doors.map((d) => d.tile)
  const players = playerTiles(next, config)
  const goals = new Map<string, TilePoint>()
  let queueIndex = 0
  for (const customer of next.customers) {
    const index = customer.phase === 'queueing' || customer.phase === 'ordering' ? queueIndex++ : 0
    goals.set(customer.id, goalOf(customer, index, spots, exits))
  }
  for (const customer of next.customers) {
    if (customer.phase === 'ordering') continue
    const door =
      customer.phase === 'leaving' ? doors.find((d) => sameTile(d.tile, customer.tile)) : undefined
    if (door && headingOut(customer, door, config)) {
      const out = walkOut(customer, door.start, config)
      next = out
        ? replaceCustomer(next, out)
        : { ...next, customers: next.customers.filter((c) => c.id !== customer.id) }
      continue
    }
    const goal = goals.get(customer.id) ?? customer.tile
    const moved = walk(next, customer, goal, players, goals, config)
    if (moved !== customer) next = replaceCustomer(next, moved)
  }
  return next
}
