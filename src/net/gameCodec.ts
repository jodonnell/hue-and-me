import {
  CAN_ID,
  CONFIG,
  BASE_LIQUID_IDS,
  INGREDIENT_IDS,
  POUR_FLOW_FULL,
  MACHINE_KINDS,
  PLAYER_IDS,
  CART_PRODUCT_IDS,
  SHEEN_IDS,
  canGroupProblem,
  cartInOrder,
  isCartProduct,
  isPack,
  machineFitsType,
  hasValidShelves,
  maxLineCount,
  maxPackSizes,
  readUpgrades,
  upgradedConfig,
  collectionSpots,
  isCustomerTile,
  readCanContents,
  readStock,
  readFront,
  isProductId,
  reviewProblem,
  toTutorialMilestone,
  toTutorialStep,
  zeroStats,
  type Axis,
  type Can,
  type PourId,
  type CanAssignment,
  type CanLocation,
  type CartLine,
  type ClosingValue,
  type Config,
  type Customer,
  type CustomerPhase,
  type DayArrival,
  type DayPhase,
  type DayState,
  type Direction,
  type DisposalConfirm,
  type ExpansionId,
  type GameState,
  type IngredientId,
  type MachineKind,
  type MixerLock,
  type PourFlow,
  type MoneyEvent,
  type Order,
  type OrderItem,
  type OrderItemStatus,
  type OrderStatus,
  type Player,
  type PlayerId,
  type SheenId,
  type Station,
  type StationType,
  type StoreLayout,
  type StoreStats,
  type Tile,
  type TilePoint,
  type TutorialCustomer,
  type TutorialMilestone,
  type TutorialState,
  type TutorialStepId,
  type TileArea,
  type TileKind,
  type TileZone,
  type Unlocks,
  orderAmounts,
} from '@/src/sim'
import { NET_CONFIG } from './config'

/*
 * Decoders for the game state the host sends in snapshots. Like the rest of the protocol they
 * treat their input as hostile: they never throw, copy only the fields they expect into fresh
 * objects, cap every size, and return `null` for anything malformed or inconsistent (two cans in
 * one slot, a can in a station that doesn't exist, a player outside the store, ...), so the
 * guest only ever draws and predicts from a state the sim itself could have produced.
 */

/** Everything in a snapshot except the store layout, which is only sent when it changes. */
export type SnapshotState = Omit<GameState, 'layout'>

type Fields = Record<string, unknown>

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** An own field (never one inherited through the prototype). */
function field(fields: Fields, key: string): unknown {
  return Object.hasOwn(fields, key) ? fields[key] : undefined
}

/** A whole number in [min, max], or `null`. */
function int(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : null
}

/** Picks a value out of a fixed set, or `undefined`. */
function oneOf<T>(options: readonly T[], value: unknown): T | undefined {
  return options.find((option) => option === value)
}

/** The keys of a record that lists every member of a union (so none can be forgotten). */
function members<T extends string>(all: Record<T, true>): readonly T[] {
  return Object.keys(all) as T[]
}

const TILE_KINDS = members<TileKind>({
  wall: true,
  floor: true,
  entrance: true,
  warehouseDoor: true,
  void: true,
})
const TILE_ZONES = members<TileZone>({ employee: true, customer: true, none: true })
const TILE_AREAS = members<TileArea>({
  none: true,
  queue: true,
  equipment: true,
  employeeOpening: true,
  doorway: true,
})
const DIRECTIONS = members<Direction>({ north: true, south: true, east: true, west: true })
const STATION_TYPES = members<StationType>({
  pickupArea: true,
  register: true,
  frontCounter: true,
  counter: true,
  canSupply: true,
  baseStation: true,
  mixer: true,
  lidStation: true,
  shaker: true,
  shelf: true,
  disposalBin: true,
  brushAisle: true,
  sampleAisle: true,
  worktable: true,
  supplyRack: true,
  bulkStorage: true,
  canCases: true,
  cartridgeRack: true,
  baseShelf: true,
})
const AXES: readonly Axis[] = [-1, 0, 1]
const CUSTOMER_PHASES = members<CustomerPhase>({
  queueing: true,
  ordering: true,
  waiting: true,
  leaving: true,
})
const ORDER_ITEM_STATUSES = members<OrderItemStatus>({
  toDo: true,
  inProgress: true,
  ready: true,
  delivered: true,
})
const ORDER_STATUSES = members<OrderStatus>({ open: true, complete: true, lost: true })
const DAY_PHASES = members<DayPhase>({
  beforeOpening: true,
  open: true,
  afterHours: true,
  lightsOut: true,
  results: true,
})

/** An id (station or can): a short, non-empty string. */
function id(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= NET_CONFIG.maxFieldChars
    ? value
    : null
}

function decodeTile(value: unknown): Tile | null {
  if (!isObject(value)) return null
  const kind = oneOf(TILE_KINDS, field(value, 'kind'))
  const zone = oneOf(TILE_ZONES, field(value, 'zone'))
  const area = oneOf(TILE_AREAS, field(value, 'area'))
  return kind && zone && area ? { kind, zone, area } : null
}

/**
 * A station: a known type, inside the grid, with a known machine (or none) that is a station of
 * its type and has its number of slots.
 */
function decodeStation(
  value: unknown,
  width: number,
  height: number,
  config: Config
): Station | null {
  if (!isObject(value)) return null
  const stationId = id(field(value, 'id'))
  const type = oneOf(STATION_TYPES, field(value, 'type'))
  const x = int(field(value, 'x'), 0, width - 1)
  const y = int(field(value, 'y'), 0, height - 1)
  const w = x === null ? null : int(field(value, 'width'), 1, width - x)
  const h = y === null ? null : int(field(value, 'height'), 1, height - y)
  const facing = oneOf(DIRECTIONS, field(value, 'facing'))
  const rawCustomerFacing = field(value, 'customerFacing')
  const customerFacing =
    rawCustomerFacing === 'none' ? 'none' : oneOf(DIRECTIONS, rawCustomerFacing)
  const interactive = field(value, 'interactive')
  const slots = int(field(value, 'slots'), 0, NET_CONFIG.maxStationSlots)
  const rawMachine = field(value, 'machine')
  const machine = rawMachine === null ? null : oneOf<MachineKind>(MACHINE_KINDS, rawMachine)
  if (machine === undefined) return null
  if (machine && (!type || !machineFitsType(machine, type, config))) return null
  if (machine && slots !== config.machines[machine].slots) return null
  if (
    stationId === null ||
    !type ||
    x === null ||
    y === null ||
    w === null ||
    h === null ||
    !facing ||
    !customerFacing ||
    typeof interactive !== 'boolean' ||
    slots === null
  ) {
    return null
  }
  return {
    id: stationId,
    type,
    x,
    y,
    width: w,
    height: h,
    facing,
    customerFacing,
    interactive,
    slots,
    machine,
  }
}

/** A store layout: a grid of at most `maxLayoutSide` tiles a side and stations inside it. */
export function decodeLayout(value: unknown, config: Config = CONFIG): StoreLayout | null {
  if (!isObject(value)) return null
  const width = int(field(value, 'width'), 1, NET_CONFIG.maxLayoutSide)
  const height = int(field(value, 'height'), 1, NET_CONFIG.maxLayoutSide)
  const rawTiles = field(value, 'tiles')
  const rawStations = field(value, 'stations')
  if (width === null || height === null || !Array.isArray(rawTiles)) return null
  if (rawTiles.length !== width * height) return null
  if (!Array.isArray(rawStations) || rawStations.length > NET_CONFIG.maxStations) return null
  const tiles: Tile[] = []
  for (const raw of rawTiles) {
    const tile = decodeTile(raw)
    if (!tile) return null
    tiles.push(tile)
  }
  const stations: Station[] = []
  const ids = new Set<string>()
  for (const raw of rawStations) {
    const station = decodeStation(raw, width, height, config)
    if (!station || ids.has(station.id)) return null
    ids.add(station.id)
    stations.push(station)
  }
  return { width, height, tiles, stations }
}

function decodeDisposalConfirm(value: unknown, layout: StoreLayout): DisposalConfirm | null {
  if (!isObject(value)) return null
  const canId = id(field(value, 'canId'))
  const stationId = id(field(value, 'stationId'))
  const untilTick = int(field(value, 'untilTick'), 0, Number.MAX_SAFE_INTEGER)
  if (canId === null || stationId === null || untilTick === null) return null
  if (!layout.stations.some((s) => s.id === stationId)) return null
  return { canId, stationId, untilTick }
}

/** A station slot in the layout: `{ stationId, slot }` from untrusted fields, or `null`. */
function decodeSlotRef(
  value: Fields,
  layout: StoreLayout,
  type?: StationType
): { stationId: string; slot: number } | null {
  const stationId = id(field(value, 'stationId'))
  const station = layout.stations.find((s) => s.id === stationId)
  if (!station || (type && station.type !== type)) return null
  const slot = int(field(value, 'slot'), 0, station.slots - 1)
  return slot === null ? null : { stationId: station.id, slot }
}

function decodeMixerLock(value: unknown, layout: StoreLayout): MixerLock | null {
  if (!isObject(value)) return null
  // 8.1: the base station's panel is a mixer lock too, pouring water and resin.
  const where = decodeSlotRef(value, layout)
  const type = where && layout.stations.find((s) => s.id === where.stationId)?.type
  if (type !== 'mixer' && type !== 'baseStation') return null
  const pours = type === 'mixer' ? INGREDIENT_IDS : BASE_LIQUID_IDS
  const canId = id(field(value, 'canId'))
  const rawPouring = field(value, 'pouring')
  const pouring = rawPouring === null ? null : oneOf<PourId>(pours, rawPouring)
  if (!where || canId === null || pouring === undefined) return null
  const rawFlow = field(value, 'flow')
  const flow = rawFlow === null ? null : decodePourFlow(rawFlow, pours)
  if (flow === undefined) return null
  // What poured on the last tick is what flows (5.11): a pour waiting for input pours nothing.
  if (pouring !== null && flow?.ingredient !== pouring) return null
  return { ...where, canId, pouring, flow }
}

/** A mixer's flow (5.11): an ingredient and a level from 1 to the full rate, or `undefined`. */
function decodePourFlow(value: unknown, pours: readonly PourId[]): PourFlow | undefined {
  if (!isObject(value)) return undefined
  const ingredient = oneOf(pours, field(value, 'ingredient'))
  const level = int(field(value, 'level'), 1, POUR_FLOW_FULL)
  return ingredient === undefined || level === null ? undefined : { ingredient, level }
}

function decodePlayer(
  value: unknown,
  expectedId: PlayerId,
  layout: StoreLayout,
  config: Config
): Player | null {
  if (!isObject(value) || field(value, 'id') !== expectedId) return null
  const x = int(field(value, 'x'), 0, layout.width * config.positionScale)
  const y = int(field(value, 'y'), 0, layout.height * config.positionScale)
  const facingX = oneOf(AXES, field(value, 'facingX'))
  const facingY = oneOf(AXES, field(value, 'facingY'))
  const moving = field(value, 'moving')
  const rawConfirm = field(value, 'disposalConfirm')
  const disposalConfirm = rawConfirm === null ? null : decodeDisposalConfirm(rawConfirm, layout)
  const rawLock = field(value, 'mixerLock')
  const mixerLock = rawLock === null ? null : decodeMixerLock(rawLock, layout)
  const rawCarrying = field(value, 'carrying')
  const carrying = rawCarrying === null ? null : isProductId(rawCarrying) ? rawCarrying : undefined
  if (x === null || y === null || facingX === undefined || facingY === undefined) return null
  if (typeof moving !== 'boolean' || (rawConfirm !== null && disposalConfirm === null)) return null
  if (rawLock !== null && mixerLock === null) return null
  if (carrying === undefined) return null
  return { id: expectedId, x, y, facingX, facingY, moving, disposalConfirm, mixerLock, carrying }
}

function decodeLocation(value: unknown, layout: StoreLayout): CanLocation | null {
  if (!isObject(value)) return null
  switch (field(value, 'kind')) {
    case 'player': {
      const playerId = oneOf(PLAYER_IDS, field(value, 'playerId'))
      return playerId ? { kind: 'player', playerId } : null
    }
    case 'slot': {
      const stationId = id(field(value, 'stationId'))
      const station = layout.stations.find((s) => s.id === stationId)
      if (!station) return null
      const slot = int(field(value, 'slot'), 0, station.slots - 1)
      return slot === null ? null : { kind: 'slot', stationId: station.id, slot }
    }
    default:
      return null
  }
}

/** `null`, or an order item a can is set aside for: an order number and an item index. */
function decodeAssignment(value: unknown): CanAssignment | null | undefined {
  if (value === null) return null
  if (!isObject(value)) return undefined
  const order = int(field(value, 'order'), 1, Number.MAX_SAFE_INTEGER)
  const item = int(field(value, 'item'), 0, NET_CONFIG.maxOrderItems - 1)
  return order === null || item === null ? undefined : { order, item }
}

function decodeCan(
  value: unknown,
  layout: StoreLayout,
  config: Config
): { can: Can; number: number } | null {
  if (!isObject(value)) return null
  const canId = id(field(value, 'id'))
  const match = canId === null ? null : CAN_ID.exec(canId)
  const contents = readCanContents(value, config)
  const location = decodeLocation(field(value, 'location'), layout)
  const assignment = decodeAssignment(field(value, 'assignment'))
  if (canId === null || !match || !contents || !location || assignment === undefined) return null
  return { can: { id: canId, ...contents, location, assignment }, number: Number(match[1]) }
}

/** A list of distinct members of `options`, in `options` order (as the sim keeps them). */
function orderedSubset<T>(value: unknown, options: readonly T[]): T[] | null {
  if (!Array.isArray(value) || value.length > options.length) return null
  const picked = (value as unknown[]).map((v) => oneOf(options, v))
  if (picked.some((v) => v === undefined)) return null
  const expected = options.filter((o) => picked.includes(o))
  return expected.length === picked.length && expected.every((o, i) => o === picked[i])
    ? expected
    : null
}

/** Unlock lists in config order, and the largest order (1 to `maxOrderItems` cans). */
function decodeUnlocks(value: unknown, config: Config): Unlocks | null {
  if (!isObject(value)) return null
  const ingredients = orderedSubset<IngredientId>(field(value, 'ingredients'), INGREDIENT_IDS)
  const sheens = orderedSubset<SheenId>(field(value, 'sheens'), SHEEN_IDS)
  const colors = orderedSubset(
    field(value, 'colors'),
    config.colors.map((c) => c.code)
  )
  const orderSize = int(field(value, 'orderSize'), 1, NET_CONFIG.maxOrderItems)
  const machines = orderedSubset<MachineKind>(field(value, 'machines'), MACHINE_KINDS)
  const expansions = orderedSubset<ExpansionId>(
    field(value, 'expansions'),
    config.expansions.map((e) => e.id)
  )
  return ingredients && sheens && colors && orderSize !== null && machines && expansions
    ? { ingredients, sheens, colors, orderSize, machines, expansions }
    : null
}

/** A tile inside the layout, or `null`. */
function decodeTilePoint(value: unknown, layout: StoreLayout): TilePoint | null {
  if (!isObject(value)) return null
  const x = int(field(value, 'x'), 0, layout.width - 1)
  const y = int(field(value, 'y'), 0, layout.height - 1)
  return x === null || y === null ? null : { x, y }
}

const CUSTOMER_ID = /^customer-([1-9][0-9]{0,15})$/

/**
 * A customer: on (or stepping onto) a customer tile, at most a tile from its centre (they come in
 * from just outside the store), with patience within its stage's total, an order-taking record
 * exactly while ordering, a wait spot (on a customer tile) only while waiting, and a collection
 * spot (one of the layout's) only while waiting.
 */
function decodeCustomer(
  value: unknown,
  layout: StoreLayout,
  config: Config
): { customer: Customer; number: number } | null {
  if (!isObject(value)) return null
  const customerId = id(field(value, 'id'))
  const match = customerId === null ? null : CUSTOMER_ID.exec(customerId)
  const look = int(field(value, 'look'), 0, Math.max(0, config.customers.looks - 1))
  const scale = config.positionScale
  const x = int(field(value, 'x'), -scale, (layout.width + 1) * scale)
  const y = int(field(value, 'y'), -scale, (layout.height + 1) * scale)
  const tile = decodeTilePoint(field(value, 'tile'), layout)
  const facingX = oneOf(AXES, field(value, 'facingX'))
  const facingY = oneOf(AXES, field(value, 'facingY'))
  const moving = field(value, 'moving')
  const phase = oneOf(CUSTOMER_PHASES, field(value, 'phase'))
  const patienceTotal = int(field(value, 'patienceTotal'), 1, NET_CONFIG.maxPatienceTicks)
  const patience = patienceTotal === null ? null : int(field(value, 'patience'), 0, patienceTotal)
  const rawOrdering = field(value, 'ordering')
  const rawOrderNumber = field(value, 'orderNumber')
  const orderNumber =
    rawOrderNumber === null ? null : int(rawOrderNumber, 1, Number.MAX_SAFE_INTEGER)
  const rawWaitSpot = field(value, 'waitSpot')
  const waitSpot = rawWaitSpot === null ? null : decodeTilePoint(rawWaitSpot, layout)
  const rawCollectSpot = field(value, 'collectSpot')
  const collectSpot = rawCollectSpot === null ? null : decodeTilePoint(rawCollectSpot, layout)
  const rawExit = field(value, 'exit')
  const exit = rawExit === null ? null : oneOf(['happy', 'angry'] as const, rawExit)
  const orderSize = int(field(value, 'orderSize'), 1, NET_CONFIG.maxOrderItems)
  if (exit === undefined || orderSize === null) return null
  if (customerId === null || !match || look === null || x === null || y === null || !tile) {
    return null
  }
  if (facingX === undefined || facingY === undefined || typeof moving !== 'boolean' || !phase) {
    return null
  }
  if (patience === null || patienceTotal === null) return null
  if (rawOrderNumber !== null && orderNumber === null) return null
  if (
    rawWaitSpot !== null &&
    (waitSpot === null || !isCustomerTile(layout, waitSpot.x, waitSpot.y))
  )
    return null
  if (!isCustomerTile(layout, tile.x, tile.y)) return null
  const cx = tile.x * scale + Math.floor(scale / 2)
  const cy = tile.y * scale + Math.floor(scale / 2)
  if (Math.abs(x - cx) > scale || Math.abs(y - cy) > scale) return null
  let ordering: Customer['ordering'] = null
  if (rawOrdering !== null) {
    if (!isObject(rawOrdering)) return null
    const playerId = oneOf(PLAYER_IDS, field(rawOrdering, 'playerId'))
    const doneTick = int(field(rawOrdering, 'doneTick'), 0, Number.MAX_SAFE_INTEGER)
    if (!playerId || doneTick === null) return null
    ordering = { playerId, doneTick }
  }
  if ((phase === 'ordering') !== (ordering !== null)) return null
  if ((phase === 'leaving') !== (exit !== null)) return null
  // A leaving customer keeps the number of the order they had (for their badge), if any.
  if (phase !== 'leaving' && (phase === 'waiting') !== (orderNumber !== null)) return null
  if ((phase === 'waiting') !== (waitSpot !== null)) return null
  // A collection spot only while waiting, and only one of the layout's.
  if (rawCollectSpot !== null) {
    if (collectSpot === null || phase !== 'waiting') return null
    const spot = collectSpot
    if (!collectionSpots(layout).some((s) => s.tile.x === spot.x && s.tile.y === spot.y)) {
      return null
    }
  }
  return {
    customer: {
      id: customerId,
      look,
      x,
      y,
      tile,
      facingX,
      facingY,
      moving,
      phase,
      patience,
      patienceTotal,
      ordering,
      orderNumber,
      waitSpot,
      collectSpot,
      exit,
      orderSize,
    },
    number: Number(match[1]),
  }
}

function decodeOrderItem(value: unknown, config: Config): OrderItem | null {
  if (!isObject(value)) return null
  const rawColor = field(value, 'color')
  const color = config.colors.find((c) => c.code === rawColor)?.code
  const sheen = oneOf(SHEEN_IDS, field(value, 'sheen'))
  const status = oneOf(ORDER_ITEM_STATUSES, field(value, 'status'))
  // 7.2: one of the order amounts, in hundredths of an ounce.
  const rawAmount = field(value, 'amount')
  const amount = orderAmounts(config).find((a) => a === rawAmount)
  return color && sheen && status && amount !== undefined ? { color, sheen, amount, status } : null
}

/**
 * An order: a number, its customer, one to `maxOrderItems` catalog items with a known status,
 * when it was placed (not after `tick`), whether it's open or closed, and the players claiming it
 * (distinct, in player order).
 */
function decodeOrder(value: unknown, tick: number, config: Config): Order | null {
  if (!isObject(value)) return null
  const number = int(field(value, 'number'), 1, Number.MAX_SAFE_INTEGER)
  const customerId = id(field(value, 'customerId'))
  const placedTick = int(field(value, 'placedTick'), 0, tick)
  const rawItems = field(value, 'items')
  const status = oneOf(ORDER_STATUSES, field(value, 'status'))
  const claims = orderedSubset<PlayerId>(field(value, 'claims'), PLAYER_IDS)
  if (number === null || customerId === null || placedTick === null) return null
  if (!status || !claims) return null
  if (!Array.isArray(rawItems) || rawItems.length < 1) return null
  if (rawItems.length > NET_CONFIG.maxOrderItems) return null
  const items: OrderItem[] = []
  for (const raw of rawItems as unknown[]) {
    const item = decodeOrderItem(raw, config)
    if (!item) return null
    items.push(item)
  }
  return { number, customerId, items, placedTick, status, claims }
}

/**
 * Customers and orders, checked together: unique customer ids below `nextCustomerId` holding
 * distinct tiles, at most one customer ordering, open orders numbered below `nextOrderNumber` in
 * increasing order (closed ones are never kept), and every waiting customer's order number
 * naming an order of theirs.
 */
function decodeCustomersAndOrders(
  rawCustomers: unknown,
  rawOrders: unknown,
  nextCustomerId: number,
  nextOrderNumber: number,
  tick: number,
  layout: StoreLayout,
  config: Config
): { customers: Customer[]; orders: Order[] } | null {
  if (!Array.isArray(rawCustomers) || rawCustomers.length > NET_CONFIG.maxCustomers) return null
  if (!Array.isArray(rawOrders) || rawOrders.length > NET_CONFIG.maxOrders) return null
  const customers: Customer[] = []
  const ids = new Set<string>()
  const tiles = new Set<string>()
  for (const raw of rawCustomers as unknown[]) {
    const decoded = decodeCustomer(raw, layout, config)
    if (!decoded || decoded.number >= nextCustomerId || ids.has(decoded.customer.id)) return null
    const tile = `${decoded.customer.tile.x},${decoded.customer.tile.y}`
    if (tiles.has(tile)) return null
    ids.add(decoded.customer.id)
    tiles.add(tile)
    customers.push(decoded.customer)
  }
  if (customers.filter((c) => c.phase === 'ordering').length > 1) return null
  // Each collection spot is sent to at most one customer.
  const spots = customers.flatMap((c) =>
    c.collectSpot ? [`${c.collectSpot.x},${c.collectSpot.y}`] : []
  )
  if (new Set(spots).size !== spots.length) return null
  const orders: Order[] = []
  for (const raw of rawOrders as unknown[]) {
    const order = decodeOrder(raw, tick, config)
    if (!order || order.number >= nextOrderNumber || order.status !== 'open') return null
    // An open order still has something to deliver (a complete one closes at once).
    if (order.items.every((item) => item.status === 'delivered')) return null
    const last = orders[orders.length - 1]
    if (last && order.number <= last.number) return null
    orders.push(order)
  }
  for (const customer of customers) {
    if (customer.phase !== 'waiting' || customer.orderNumber === null) continue
    const order = orders.find((o) => o.number === customer.orderNumber)
    if (!order || order.customerId !== customer.id) return null
  }
  // Every open order belongs to a customer waiting for it.
  for (const order of orders) {
    const owner = customers.find((c) => c.id === order.customerId)
    if (!owner || owner.phase !== 'waiting' || owner.orderNumber !== order.number) return null
  }
  return { customers, orders }
}

/**
 * The business day: a number from 1, a known phase, ticks left (`null` only before opening, until
 * the countdown starts, and in the results; never in the open or after-hours periods), ready marks
 * (distinct, in player order, only while waiting for them), end-day votes (the same, only after
 * hours), arrivals due (only while open; whole
 * ticks in order, each 1 to `maxOrderItems` cans), the day's totals and the seed. Customers and
 * orders only exist while the store is open, after hours or at lights out (checked by the caller).
 */
function decodeDay(value: unknown, config: Config): DayState | null {
  if (!isObject(value)) return null
  const number = int(field(value, 'number'), 1, NET_CONFIG.maxDay)
  const phase = oneOf(DAY_PHASES, field(value, 'phase'))
  const rawTicks = field(value, 'ticksLeft')
  const ticksLeft = rawTicks === null ? null : int(rawTicks, 0, NET_CONFIG.maxDayTicks)
  const ready = orderedSubset<PlayerId>(field(value, 'ready'), PLAYER_IDS)
  const endVotes = orderedSubset<PlayerId>(field(value, 'endVotes'), PLAYER_IDS)
  const rawArrivals = field(value, 'arrivals')
  const stats = decodeStats(field(value, 'stats'))
  const seed = int(field(value, 'seed'), 0, 0xffffffff)
  const rawDiscard = field(value, 'discard')
  if (number === null || !phase || !ready || !endVotes || !stats || seed === null) {
    return null
  }
  // End-day votes only count after hours.
  if (phase !== 'afterHours' && endVotes.length > 0) return null
  // The review's throw-aways: distinct can ids, only at the results (checked against the cans
  // by the caller).
  if (!Array.isArray(rawDiscard) || rawDiscard.length > NET_CONFIG.maxCans) return null
  const discard: string[] = []
  for (const id of rawDiscard as unknown[]) {
    if (typeof id !== 'string' || !CAN_ID.test(id) || discard.includes(id)) return null
    discard.push(id)
  }
  if (phase !== 'results' && discard.length > 0) return null
  const cart = decodeCart(field(value, 'cart'), config)
  // The rules that unlocked something this morning: known ids, in config order.
  const newUnlocks = orderedSubset(
    field(value, 'newUnlocks'),
    config.unlocks.map((rule) => rule.id)
  )
  if (!newUnlocks) return null
  if (rawTicks !== null && ticksLeft === null) return null
  const timed = phase === 'open' || phase === 'afterHours' || phase === 'lightsOut'
  if (timed && ticksLeft === null) return null
  if (phase === 'results' && ticksLeft !== null) return null
  const waiting = (phase === 'beforeOpening' && ticksLeft === null) || phase === 'results'
  if (!waiting && ready.length > 0) return null
  // The shared cart is only open while waiting for ready marks.
  if (!cart || (!waiting && cart.length > 0)) return null
  if (!Array.isArray(rawArrivals) || rawArrivals.length > NET_CONFIG.maxDayArrivals) return null
  if (phase !== 'open' && rawArrivals.length > 0) return null
  const arrivals: DayArrival[] = []
  for (const raw of rawArrivals as unknown[]) {
    if (!isObject(raw)) return null
    const tick = int(field(raw, 'tick'), 0, Number.MAX_SAFE_INTEGER)
    const cans = int(field(raw, 'cans'), 1, NET_CONFIG.maxOrderItems)
    if (tick === null || cans === null) return null
    const last = arrivals[arrivals.length - 1]
    if (last && tick < last.tick) return null
    arrivals.push({ tick, cans })
  }
  return {
    number,
    phase,
    ticksLeft,
    ready,
    endVotes,
    arrivals,
    stats,
    seed,
    discard,
    cart,
    newUnlocks,
  }
}

/**
 * The shared shopping cart: lines of a known product, one of its package sizes and 1 to
 * `maxPacksPerLine` packages (a shelf upgrade: a known one, once), one line per product and size,
 * in shop order. Whether the cash and storage cover it is the host's business.
 */
function decodeCart(value: unknown, config: Config): CartLine[] | null {
  const most = CART_PRODUCT_IDS.length * maxPackSizes(config)
  if (!Array.isArray(value) || value.length > most) return null
  const cart: CartLine[] = []
  for (const raw of value as unknown[]) {
    if (!isObject(raw)) return null
    const product = field(raw, 'product')
    const pack = field(raw, 'pack')
    const count = isCartProduct(product)
      ? int(field(raw, 'count'), 1, maxLineCount(product, config))
      : null
    if (!isCartProduct(product) || !isPack(product, pack, config) || count === null) return null
    cart.push({ product, pack: pack as number, count })
  }
  return cartInOrder(cart) ? cart : null
}

/** Running totals: every total a whole number from 0. */
function decodeStats(value: unknown): StoreStats | null {
  if (!isObject(value)) return null
  const stats = zeroStats()
  for (const key of Object.keys(stats) as (keyof StoreStats)[]) {
    const amount = int(field(value, key), 0, Number.MAX_SAFE_INTEGER)
    if (amount === null) return null
    stats[key] = amount
  }
  return stats
}

/** What the last round-end review kept: a day from 0 and two amounts, all whole numbers. */
function decodeClosing(value: unknown): ClosingValue | null {
  if (!isObject(value)) return null
  const day = int(field(value, 'day'), 0, NET_CONFIG.maxDay)
  const storedValue = int(field(value, 'storedValue'), 0, Number.MAX_SAFE_INTEGER)
  const workInProgress = int(field(value, 'workInProgress'), 0, Number.MAX_SAFE_INTEGER)
  if (day === null || storedValue === null || workInProgress === null) return null
  return { day, storedValue, workInProgress }
}

/**
 * Floating payment amounts: at most `maxMoneyEvents`, ids increasing and below `nextId`, paid
 * no later than `tick`, at least $1, floating from near the store (where customers walk).
 */
function decodeMoneyEvents(
  value: unknown,
  nextId: number,
  tick: number,
  layout: StoreLayout,
  config: Config
): MoneyEvent[] | null {
  if (!Array.isArray(value) || value.length > NET_CONFIG.maxMoneyEvents) return null
  const scale = config.positionScale
  const events: MoneyEvent[] = []
  for (const raw of value as unknown[]) {
    if (!isObject(raw)) return null
    const eventId = int(field(raw, 'id'), 1, nextId - 1)
    const at = int(field(raw, 'tick'), 0, tick)
    const amount = int(field(raw, 'amount'), 1, Number.MAX_SAFE_INTEGER)
    const kind = oneOf(['sale', 'tip', 'walkOut', 'perfect'] as const, field(raw, 'kind'))
    const x = int(field(raw, 'x'), -scale, (layout.width + 1) * scale)
    const y = int(field(raw, 'y'), -scale, (layout.height + 1) * scale)
    if (eventId === null || at === null || amount === null || !kind || x === null || y === null) {
      return null
    }
    const last = events[events.length - 1]
    if (last && eventId <= last.id) return null
    events.push({ id: eventId, tick: at, amount, kind, x, y })
  }
  return events
}

/** A list of distinct player ids, in player order, or `null`. */
function playerList(value: unknown): PlayerId[] | null {
  if (!Array.isArray(value) || value.length > PLAYER_IDS.length) return null
  const ids: PlayerId[] = []
  for (const raw of value as unknown[]) {
    const id = oneOf(PLAYER_IDS, raw)
    if (
      !id ||
      (ids.length > 0 && PLAYER_IDS.indexOf(id) <= PLAYER_IDS.indexOf(ids[ids.length - 1]))
    ) {
      return null
    }
    ids.push(id)
  }
  return ids
}

/** Distinct entries of a small fixed set, or `null`. */
function distinctList<T>(
  value: unknown,
  read: (raw: unknown) => T | null,
  max: number
): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null
  const items: T[] = []
  for (const raw of value as unknown[]) {
    const item = read(raw)
    if (item === null || items.includes(item)) return null
    items.push(item)
  }
  return items
}

/**
 * The tutorial (5.5), or `null` in an ordinary game; `undefined` if malformed. Its players take
 * part in the game, its customers are at most the two the script brings, and its steps and
 * milestones are known ones.
 */
function decodeTutorial(
  value: unknown,
  tick: number,
  config: Config
): TutorialState | null | undefined {
  if (value === null) return null
  if (!isObject(value)) return undefined
  const step = toTutorialStep(field(value, 'step'))
  const stepTick = int(field(value, 'stepTick'), 0, tick)
  const players = playerList(field(value, 'players'))
  const booked = playerList(field(value, 'booked'))
  const rawTicks = field(value, 'moveTicks')
  const reached = distinctList<TutorialMilestone>(field(value, 'reached'), toTutorialMilestone, 16)
  const skipped = distinctList<TutorialStepId>(field(value, 'skipped'), toTutorialStep, 16)
  const skippedAll = field(value, 'skippedAll')
  const leftoverPlaced = field(value, 'leftoverPlaced')
  const rawCustomers = field(value, 'customers')
  if (!step || stepTick === null || !players || !booked || !reached || !skipped) return undefined
  if (typeof skippedAll !== 'boolean' || typeof leftoverPlaced !== 'boolean') return undefined
  if (players.length === 0 || booked.some((id) => !players.includes(id))) return undefined
  if (!Array.isArray(rawTicks) || rawTicks.length !== players.length) return undefined
  const moveTicks: number[] = []
  for (const raw of rawTicks as unknown[]) {
    const ticks = int(raw, 0, NET_CONFIG.maxTutorialMoveTicks)
    if (ticks === null) return undefined
    moveTicks.push(ticks)
  }
  if (!Array.isArray(rawCustomers) || rawCustomers.length > 2) return undefined
  const customers: TutorialCustomer[] = []
  for (const raw of rawCustomers as unknown[]) {
    if (!isObject(raw)) return undefined
    const customerId = field(raw, 'customerId')
    const color = field(raw, 'color')
    const sheen = oneOf(SHEEN_IDS, field(raw, 'sheen'))
    if (typeof customerId !== 'string' || !/^customer-[1-9][0-9]{0,15}$/.test(customerId)) {
      return undefined
    }
    if (typeof color !== 'string' || !config.colors.some((c) => c.code === color) || !sheen) {
      return undefined
    }
    customers.push({ customerId, color, sheen })
  }
  return {
    step,
    stepTick,
    players,
    moveTicks,
    booked,
    reached,
    skipped,
    skippedAll,
    customers,
    leftoverPlaced,
  }
}

/**
 * Cans set aside for orders, checked against the orders: each names an item of an open order
 * that shows `ready`, no two name the same item, and every `ready` item has its can.
 */
function assignmentsMatchOrders(cans: readonly Can[], orders: readonly Order[]): boolean {
  const taken = new Set<string>()
  for (const can of cans) {
    if (!can.assignment) continue
    const { order: number, item } = can.assignment
    const key = `${number}/${item}`
    const order = orders.find((o) => o.number === number)
    if (!order || order.items[item]?.status !== 'ready' || taken.has(key)) return false
    taken.add(key)
  }
  return orders.every((o) =>
    o.items.every((item, i) => item.status !== 'ready' || taken.has(`${o.number}/${i}`))
  )
}

/**
 * The snapshot state (everything but the layout), checked against the layout it belongs to:
 * both players in order and inside the store, cans with unique ids below `nextCanId` and contents
 * the sim could have made, store upgrades of tiers config has (6.9; the front's limits are
 * checked with them), every can in a real slot or a player's hands, no slot or pair of hands
 * holding two cans (except a group the sim allows in the pickup area or hands, see
 * `canGroupProblem`), stock and unlocks within bounds, a completed-paint shelf of a capacity its
 * upgrades give, players held only at a mixer, at most one
 * pour per mixer, into the can in it, customers and orders the sim could have made, cans set
 * aside only for items of open orders, and cash, credit owed, totals and floating amounts within
 * bounds.
 */
export function decodeSnapshotState(
  value: unknown,
  layout: StoreLayout,
  base: Config = CONFIG
): SnapshotState | null {
  if (!isObject(value)) return null
  // 6.9: the store upgrades first, since they set limits (the front's) the rest is checked by.
  const upgrades = readUpgrades(field(value, 'upgrades'), base)
  if (!upgrades) return null
  const config = upgradedConfig(base, upgrades)
  const tick = int(field(value, 'tick'), 0, Number.MAX_SAFE_INTEGER)
  const rawRng = field(value, 'rng')
  const seed = isObject(rawRng) ? int(field(rawRng, 'seed'), 0, 0xffffffff) : null
  const nextCanId = int(field(value, 'nextCanId'), 1, Number.MAX_SAFE_INTEGER)
  const rawPlayers = field(value, 'players')
  const rawCans = field(value, 'cans')
  const stock = readStock(field(value, 'stock'), NET_CONFIG.maxStockAmount)
  // 5.10: the front within its limits, canisters only for mixers in the store.
  const front = readFront(
    field(value, 'front'),
    NET_CONFIG.maxStations,
    NET_CONFIG.maxFieldChars,
    config
  )
  if (
    !front ||
    front.canisters.some(
      (c) => !layout.stations.some((s) => s.id === c.stationId && s.type === 'mixer')
    )
  ) {
    return null
  }
  const unlocks = decodeUnlocks(field(value, 'unlocks'), config)
  const nextCustomerId = int(field(value, 'nextCustomerId'), 1, Number.MAX_SAFE_INTEGER)
  const nextOrderNumber = int(field(value, 'nextOrderNumber'), 1, Number.MAX_SAFE_INTEGER)
  const day = decodeDay(field(value, 'day'), config)
  const cash = int(field(value, 'cash'), 0, Number.MAX_SAFE_INTEGER)
  const creditOwed = int(field(value, 'creditOwed'), 0, Number.MAX_SAFE_INTEGER)
  const stats = decodeStats(field(value, 'stats'))
  const closing = decodeClosing(field(value, 'closing'))
  const nextMoneyEventId = int(field(value, 'nextMoneyEventId'), 1, Number.MAX_SAFE_INTEGER)
  if (cash === null || creditOwed === null || !stats || !closing || nextMoneyEventId === null) {
    return null
  }
  const tutorial =
    tick === null ? undefined : decodeTutorial(field(value, 'tutorial'), tick, config)
  if (tutorial === undefined) return null
  if (tick === null || seed === null || nextCanId === null || !stock || !unlocks) return null
  if (nextCustomerId === null || nextOrderNumber === null || !day) return null
  // Every shelf unit is a known one with 2 or 4 slots (see `storage.ts` in the sim).
  if (!hasValidShelves(layout, config)) return null
  // The last review was of an earlier day.
  if (closing.day >= day.number) return null
  if (!Array.isArray(rawPlayers) || rawPlayers.length !== PLAYER_IDS.length) return null
  if (!Array.isArray(rawCans) || rawCans.length > NET_CONFIG.maxCans) return null

  const players: Player[] = []
  for (const [index, raw] of rawPlayers.entries()) {
    const player = decodePlayer(raw, PLAYER_IDS[index], layout, config)
    if (!player) return null
    players.push(player)
  }

  const cans: Can[] = []
  const ids = new Set<string>()
  const places = new Map<string, { kind: 'pickup' | 'player' | 'slot'; cans: Can[] }>()
  for (const raw of rawCans) {
    const decoded = decodeCan(raw, layout, config)
    if (!decoded || decoded.number >= nextCanId || ids.has(decoded.can.id)) return null
    const { location } = decoded.can
    const place =
      location.kind === 'player'
        ? `player:${location.playerId}`
        : `slot:${location.stationId}:${location.slot}`
    const pickup =
      location.kind === 'slot' &&
      layout.stations.some((s) => s.id === location.stationId && s.type === 'pickupArea')
    const kind = location.kind === 'player' ? 'player' : pickup ? 'pickup' : 'slot'
    const group = places.get(place) ?? { kind, cans: [] }
    group.cans.push(decoded.can)
    places.set(place, group)
    ids.add(decoded.can.id)
    cans.push(decoded.can)
  }
  for (const group of places.values()) {
    if (group.cans.length > NET_CONFIG.maxOrderItems) return null
    if (canGroupProblem(group.cans, group.kind) !== null) return null
  }
  // One thing in hand at a time (5.10): a player carrying a case or cartridge holds no can, and
  // nobody at a mixer panel carries one.
  for (const player of players) {
    if (player.carrying === null) continue
    if (places.has(`player:${player.id}`) || player.mixerLock !== null) return null
  }
  // A mixer panel holds a can that is in that mixer slot, one panel per slot, and only a can
  // still open (no lid) pours.
  const locks = players.flatMap((p) => (p.mixerLock ? [p.mixerLock] : []))
  for (const [index, lock] of locks.entries()) {
    const can = cans.find((c) => c.id === lock.canId)
    if (
      !can ||
      can.location.kind !== 'slot' ||
      can.location.stationId !== lock.stationId ||
      can.location.slot !== lock.slot ||
      locks.some((l, i) => i < index && l.stationId === lock.stationId && l.slot === lock.slot)
    ) {
      return null
    }
    // A pour has already put something in: 8.1: a base at the base station, paint at a mixer.
    const pourable: Can['state'] = layout.stations.some(
      (s) => s.id === lock.stationId && s.type === 'baseStation'
    )
      ? 'base'
      : 'mixing'
    if ((lock.pouring !== null || lock.flow !== null) && can.state !== pourable) return null
  }
  const visitors = decodeCustomersAndOrders(
    field(value, 'customers'),
    field(value, 'orders'),
    nextCustomerId,
    nextOrderNumber,
    tick,
    layout,
    config
  )
  if (!visitors || !assignmentsMatchOrders(cans, visitors.orders)) return null
  // The review names cans that are there, in can order, and fits the shelf.
  const canOrder = day.discard.map((id) => cans.findIndex((c) => c.id === id))
  if (canOrder.some((index, i) => index < 0 || (i > 0 && index <= canOrder[i - 1]))) return null
  if (day.phase === 'results' && reviewProblem({ cans, layout }, day.discard, config) !== null) {
    return null
  }
  // Nobody visits a closed store, and nobody can be at a mixer panel there.
  const closed = day.phase === 'beforeOpening' || day.phase === 'results'
  if (closed && (visitors.customers.length > 0 || visitors.orders.length > 0)) return null
  const working = day.phase === 'open' || day.phase === 'afterHours'
  if (!working && players.some((p) => p.mixerLock !== null)) return null
  const moneyEvents = decodeMoneyEvents(
    field(value, 'moneyEvents'),
    nextMoneyEventId,
    tick,
    layout,
    config
  )
  if (!moneyEvents) return null
  return {
    tick,
    rng: { seed },
    players,
    cans,
    nextCanId,
    stock,
    front,
    unlocks,
    upgrades,
    customers: visitors.customers,
    orders: visitors.orders,
    nextCustomerId,
    nextOrderNumber,
    day,
    cash,
    creditOwed,
    stats,
    closing,
    moneyEvents,
    nextMoneyEventId,
    tutorial,
  }
}
