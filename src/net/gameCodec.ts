import {
  CONFIG,
  INGREDIENT_IDS,
  PLAYER_IDS,
  SHEEN_IDS,
  isCustomerTile,
  readCanContents,
  readStock,
  type Axis,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type CustomerPhase,
  type Direction,
  type DisposalConfirm,
  type GameState,
  type IngredientId,
  type MixerLock,
  type MixerPour,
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
  type Tile,
  type TilePoint,
  type TileArea,
  type TileKind,
  type TileZone,
  type Unlocks,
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
})
const TILE_ZONES = members<TileZone>({ employee: true, customer: true, none: true })
const TILE_AREAS = members<TileArea>({
  none: true,
  queue: true,
  equipment: true,
  employeeOpening: true,
})
const DIRECTIONS = members<Direction>({ north: true, south: true, east: true, west: true })
const STATION_TYPES = members<StationType>({
  pickupArea: true,
  register: true,
  frontCounter: true,
  counter: true,
  canSupply: true,
  sheenSupply: true,
  mixer: true,
  lidStation: true,
  shaker: true,
  shelf: true,
  disposalBin: true,
  brushAisle: true,
  sampleAisle: true,
})
const AXES: readonly Axis[] = [-1, 0, 1]
const CUSTOMER_PHASES = members<CustomerPhase>({ queueing: true, ordering: true, waiting: true })
const ORDER_ITEM_STATUSES = members<OrderItemStatus>({
  toDo: true,
  inProgress: true,
  ready: true,
  delivered: true,
})
const ORDER_STATUSES = members<OrderStatus>({ open: true, complete: true, lost: true })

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

function decodeStation(value: unknown, width: number, height: number): Station | null {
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
  }
}

/** A store layout: a grid of at most `maxLayoutSide` tiles a side and stations inside it. */
export function decodeLayout(value: unknown): StoreLayout | null {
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
    const station = decodeStation(raw, width, height)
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
  const where = decodeSlotRef(value, layout, 'mixer')
  const canId = id(field(value, 'canId'))
  return where && canId !== null ? { ...where, canId } : null
}

function decodePour(value: unknown, layout: StoreLayout, config: Config): MixerPour | null {
  if (!isObject(value)) return null
  const where = decodeSlotRef(value, layout, 'mixer')
  const canId = id(field(value, 'canId'))
  const nextPourTick = int(field(value, 'nextPourTick'), 0, Number.MAX_SAFE_INTEGER)
  const rawQueue = field(value, 'queue')
  if (!where || canId === null || nextPourTick === null || !Array.isArray(rawQueue)) return null
  if (rawQueue.length < 1 || rawQueue.length > config.canSizeOunces) return null
  const queue: IngredientId[] = []
  for (const raw of rawQueue as unknown[]) {
    const ingredient = oneOf(INGREDIENT_IDS, raw)
    if (!ingredient) return null
    queue.push(ingredient)
  }
  return { ...where, canId, queue, nextPourTick }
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
  if (x === null || y === null || facingX === undefined || facingY === undefined) return null
  if (typeof moving !== 'boolean' || (rawConfirm !== null && disposalConfirm === null)) return null
  if (rawLock !== null && mixerLock === null) return null
  return { id: expectedId, x, y, facingX, facingY, moving, disposalConfirm, mixerLock }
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

const CAN_ID = /^can-([1-9][0-9]{0,15})$/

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
  if (canId === null || !match || !contents || !location) return null
  return { can: { id: canId, ...contents, location }, number: Number(match[1]) }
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

function decodeUnlocks(value: unknown, config: Config): Unlocks | null {
  if (!isObject(value)) return null
  const ingredients = orderedSubset<IngredientId>(field(value, 'ingredients'), INGREDIENT_IDS)
  const sheens = orderedSubset<SheenId>(field(value, 'sheens'), SHEEN_IDS)
  const colors = orderedSubset(
    field(value, 'colors'),
    config.colors.map((c) => c.code)
  )
  return ingredients && sheens && colors ? { ingredients, sheens, colors } : null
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
 * exactly while ordering, and a wait spot (on a customer tile) only while waiting.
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
  if (
    (phase === 'waiting') !== (orderNumber !== null) ||
    (phase === 'waiting') !== (waitSpot !== null)
  ) {
    return null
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
  return color && sheen && status ? { color, sheen, status } : null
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
 * distinct tiles, at most one customer ordering, orders numbered below `nextOrderNumber` in
 * increasing order, and every waiting customer's order number naming an order of theirs.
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
  const orders: Order[] = []
  for (const raw of rawOrders as unknown[]) {
    const order = decodeOrder(raw, tick, config)
    if (!order || order.number >= nextOrderNumber) return null
    const last = orders[orders.length - 1]
    if (last && order.number <= last.number) return null
    orders.push(order)
  }
  for (const customer of customers) {
    if (customer.orderNumber === null) continue
    const order = orders.find((o) => o.number === customer.orderNumber)
    if (!order || order.customerId !== customer.id) return null
  }
  return { customers, orders }
}

/**
 * The snapshot state (everything but the layout), checked against the layout it belongs to:
 * both players in order and inside the store, cans with unique ids below `nextCanId` and contents
 * the sim could have made, every can in a real slot or a player's hands, no slot or pair of hands
 * holding two cans, stock and unlocks within bounds, players held only at a mixer, at most one
 * pour per mixer, into the can in it, and customers and orders the sim could have made.
 */
export function decodeSnapshotState(
  value: unknown,
  layout: StoreLayout,
  config: Config = CONFIG
): SnapshotState | null {
  if (!isObject(value)) return null
  const tick = int(field(value, 'tick'), 0, Number.MAX_SAFE_INTEGER)
  const rawRng = field(value, 'rng')
  const seed = isObject(rawRng) ? int(field(rawRng, 'seed'), 0, 0xffffffff) : null
  const nextCanId = int(field(value, 'nextCanId'), 1, Number.MAX_SAFE_INTEGER)
  const rawPlayers = field(value, 'players')
  const rawCans = field(value, 'cans')
  const stock = readStock(field(value, 'stock'), NET_CONFIG.maxStockAmount)
  const unlocks = decodeUnlocks(field(value, 'unlocks'), config)
  const rawPours = field(value, 'pours')
  const nextCustomerId = int(field(value, 'nextCustomerId'), 1, Number.MAX_SAFE_INTEGER)
  const nextOrderNumber = int(field(value, 'nextOrderNumber'), 1, Number.MAX_SAFE_INTEGER)
  const nextArrivalTick = int(field(value, 'nextArrivalTick'), 0, Number.MAX_SAFE_INTEGER)
  if (tick === null || seed === null || nextCanId === null || !stock || !unlocks) return null
  if (nextCustomerId === null || nextOrderNumber === null || nextArrivalTick === null) return null
  if (!Array.isArray(rawPours) || rawPours.length > NET_CONFIG.maxStations) return null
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
  const places = new Set<string>()
  for (const raw of rawCans) {
    const decoded = decodeCan(raw, layout, config)
    if (!decoded || decoded.number >= nextCanId || ids.has(decoded.can.id)) return null
    const { location } = decoded.can
    const place =
      location.kind === 'player'
        ? `player:${location.playerId}`
        : `slot:${location.stationId}:${location.slot}`
    if (places.has(place)) return null
    ids.add(decoded.can.id)
    places.add(place)
    cans.push(decoded.can)
  }
  // At most one pour per mixer slot, each pouring into the can that is in that slot.
  const pours: MixerPour[] = []
  for (const raw of rawPours as unknown[]) {
    const pour = decodePour(raw, layout, config)
    if (!pour || pours.some((p) => p.stationId === pour.stationId && p.slot === pour.slot)) {
      return null
    }
    const can = cans.find((c) => c.id === pour.canId)
    if (
      !can ||
      can.location.kind !== 'slot' ||
      can.location.stationId !== pour.stationId ||
      can.location.slot !== pour.slot
    ) {
      return null
    }
    pours.push(pour)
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
  if (!visitors) return null
  return {
    tick,
    rng: { seed },
    players,
    cans,
    nextCanId,
    stock,
    unlocks,
    pours,
    customers: visitors.customers,
    orders: visitors.orders,
    nextCustomerId,
    nextOrderNumber,
    nextArrivalTick,
  }
}
