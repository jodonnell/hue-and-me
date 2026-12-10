import { findPlayer } from './gameState'
import { CONFIG, type Config } from './config'
import { machineCounts, machineName, stationTypeName } from './equipment'
import { findFocus } from './interaction'
import { PRODUCT_IDS, isBaseSupply, isIngredientProduct, productUnlocked } from './products'
import { productName, stockWarnings } from './purchasing'
import { tileAt } from './store'
import type { GameState, PlayerId, ProductId, Station, StationType } from './types'

/*
 * Pings and quick messages (the UI spec's cooperation tools): one player points something out to
 * the other. They are communication, not game state: nothing here changes a `GameState`, they are
 * never saved or put in snapshots, and the host relays them as their own messages (see
 * `src/session/signals.ts`). This module holds the pure parts both sides share: what a ping can
 * point at, what the ping key points at, whether a target (from the untrusted guest) exists, where
 * it is in the store and what players call it.
 */

/** Something a ping points at. */
export type PingTarget =
  /** A customer in the store (by id). */
  | { kind: 'customer'; customerId: string }
  /** A station (a machine, counter, shelf, supply...), and one of its slots or the whole of it. */
  | { kind: 'station'; stationId: string; slot: number | null }
  /** An order ticket (by number), pinged from the order list. */
  | { kind: 'order'; orderNumber: number }
  /** A supply running low or out, pinged from the stock warnings. */
  | { kind: 'shortage'; product: ProductId }
  /** A tile of the store: where the player stands when there's nothing else to ping. */
  | { kind: 'location'; x: number; y: number }

export type PingTargetKind = PingTarget['kind']

/** The UI spec's quick messages, in menu order (keys 1–8). */
export type QuickMessageId =
  | 'illTakeOrder'
  | 'paintReady'
  | 'needHelp'
  | 'outOfStock'
  | 'shakerAvailable'
  | 'checkWarehouse'
  | 'takeCustomer'
  | 'paintInStorage'

/**
 * What a quick message points at, worked out when it's sent: `focus` what the ping key would
 * point at, but not the sender's own spot (a message about a thing); `spot` the same including the
 * sender's spot ("Need help": come here); `shortage` like `focus`, else the first supply that's
 * out; `none` nothing.
 */
export type QuickMessageTarget = 'focus' | 'spot' | 'shortage' | 'none'

export interface QuickMessage {
  id: QuickMessageId
  /** What it says. */
  text: string
  /** A symbol shown with the text (never instead of it). */
  icon: string
  target: QuickMessageTarget
}

export const QUICK_MESSAGES: readonly QuickMessage[] = [
  { id: 'illTakeOrder', text: "I'll take this order", icon: '✓', target: 'focus' },
  { id: 'paintReady', text: 'Paint is ready', icon: '★', target: 'focus' },
  { id: 'needHelp', text: 'Need help', icon: '!', target: 'spot' },
  { id: 'outOfStock', text: 'Out of stock', icon: '∅', target: 'shortage' },
  { id: 'shakerAvailable', text: 'Shaker available', icon: '↻', target: 'focus' },
  { id: 'checkWarehouse', text: 'Check warehouse', icon: '⌂', target: 'none' },
  { id: 'takeCustomer', text: 'Take this customer', icon: '☺', target: 'focus' },
  { id: 'paintInStorage', text: 'Paint in storage', icon: '▤', target: 'focus' },
]

/** Every quick message id, in menu order. */
export const QUICK_MESSAGE_IDS: readonly QuickMessageId[] = QUICK_MESSAGES.map((m) => m.id)

/** The symbol shown with a ping. */
export const PING_ICON = '◎'

/** The quick message with this id. */
export function quickMessage(id: QuickMessageId): QuickMessage {
  return QUICK_MESSAGES.find((m) => m.id === id) ?? QUICK_MESSAGES[0]
}

/** A ping, or a quick message (with what it points at, if anything). */
export type Signal =
  | { kind: 'ping'; target: PingTarget }
  | { kind: 'message'; message: QuickMessageId; target: PingTarget | null }

/** The offset (position units) from a point to the nearest point of a station's footprint. */
function offsetToStation(station: Readonly<Station>, x: number, y: number, scale: number) {
  const nx = Math.min(Math.max(x, station.x * scale), (station.x + station.width) * scale)
  const ny = Math.min(Math.max(y, station.y * scale), (station.y + station.height) * scale)
  return { dx: nx - x, dy: ny - y }
}

/** Stations not worth pinging: the plain counter tops that only fill out the desk. */
const UNPINGABLE: readonly StationType[] = ['counter']

/**
 * What the ping key points at for `playerId`: what they'd interact with (a station's slot, or a
 * customer they'd serve); else, within `CONFIG.pingReach` and not behind them, the nearest
 * customer, or else the nearest station players work at, or else the nearest decorative one; else
 * the tile they stand on. `null` only if the player isn't in the game.
 */
export function pingTargetFor(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): PingTarget | null {
  const player = findPlayer(state, playerId)
  if (!player) return null
  const focus = findFocus(state, playerId, config)
  if (focus) {
    if (state.layout.stations.some((s) => s.id === focus.stationId)) {
      return { kind: 'station', stationId: focus.stationId, slot: focus.slot }
    }
    if (state.customers.some((c) => c.id === focus.stationId)) {
      return { kind: 'customer', customerId: focus.stationId }
    }
  }
  const reach = config.pingReach * config.pingReach
  const ahead = (dx: number, dy: number) => dx * player.facingX + dy * player.facingY >= 0
  // A customer first (they're who a ping is usually about), then a station players work at,
  // then a decorative one; the nearest of each.
  const nearest = <T>(items: readonly T[], offset: (item: T) => { dx: number; dy: number }) => {
    let found: T | null = null
    let bestDistance = Infinity
    for (const item of items) {
      const { dx, dy } = offset(item)
      const distance = dx * dx + dy * dy
      if (distance > reach || !ahead(dx, dy) || distance >= bestDistance) continue
      found = item
      bestDistance = distance
    }
    return found
  }
  const customer = nearest(
    state.customers.filter((c) => c.phase !== 'leaving'),
    (c) => ({ dx: c.x - player.x, dy: c.y - player.y })
  )
  if (customer) return { kind: 'customer', customerId: customer.id }
  const stations = state.layout.stations.filter((s) => !UNPINGABLE.includes(s.type))
  const toStation = (s: Station) => offsetToStation(s, player.x, player.y, config.positionScale)
  const station =
    nearest(
      stations.filter((s) => s.interactive),
      toStation
    ) ??
    nearest(
      stations.filter((s) => !s.interactive),
      toStation
    )
  if (station) return { kind: 'station', stationId: station.id, slot: null }
  return {
    kind: 'location',
    x: Math.floor(player.x / config.positionScale),
    y: Math.floor(player.y / config.positionScale),
  }
}

/** What a quick message sent by `playerId` now points at (see `QuickMessageTarget`). */
export function quickMessageTarget(
  state: GameState,
  playerId: PlayerId,
  message: QuickMessageId,
  config: Config = CONFIG
): PingTarget | null {
  const mode = quickMessage(message).target
  if (mode === 'none') return null
  const target = pingTargetFor(state, playerId, config)
  if (mode === 'spot') return target
  if (target && target.kind !== 'location') return target
  if (mode === 'shortage') {
    const out = stockWarnings(state, config).find((w) => w.level === 'out')
    return out ? { kind: 'shortage', product: out.product } : null
  }
  return null
}

/**
 * Why `target` can't be pinged in `state`, or `null` if it can: the customer is in the store, the
 * station (and slot) exists, the order is open, the supply is one the store uses, the tile is
 * inside the store. The host checks every guest ping with this.
 */
export function pingTargetProblem(state: GameState, target: Readonly<PingTarget>): string | null {
  switch (target.kind) {
    case 'customer':
      return state.customers.some((c) => c.id === target.customerId) ? null : 'No such customer.'
    case 'station': {
      const station = state.layout.stations.find((s) => s.id === target.stationId)
      if (!station) return 'No such station.'
      if (target.slot === null) return null
      return Number.isInteger(target.slot) && target.slot >= 0 && target.slot < station.slots
        ? null
        : 'No such slot.'
    }
    case 'order':
      return state.orders.some((o) => o.number === target.orderNumber && o.status === 'open')
        ? null
        : 'No such order.'
    case 'shortage':
      return PRODUCT_IDS.includes(target.product) && productUnlocked(state.unlocks, target.product)
        ? null
        : 'Not a supply the store uses.'
    case 'location': {
      const tile = tileAt(state.layout, target.x, target.y)
      return tile && tile.kind !== 'void' ? null : 'Outside the store.'
    }
  }
}

/** Whether a signal's target (if any) can be pinged in `state` (see `pingTargetProblem`). */
export function signalValid(state: GameState, signal: Readonly<Signal>): boolean {
  if (signal.kind === 'message' && !QUICK_MESSAGE_IDS.includes(signal.message)) return false
  return signal.target === null || pingTargetProblem(state, signal.target) === null
}

/** The station a supply's shortage is shown at: the can supply, base station or first mixer. */
function shortageStation(state: GameState, product: ProductId): Station | undefined {
  const type: StationType = isBaseSupply(product)
    ? 'baseStation'
    : isIngredientProduct(product)
      ? 'mixer'
      : 'canSupply'
  return state.layout.stations.find((s) => s.type === type)
}

/**
 * Where a ping's marker goes in the store, in tiles (fractions allowed): a customer's feet, a
 * station's middle (or the slot's place along its working side), an order's customer, the station
 * a short supply is used at, the middle of a tile. `null` when it isn't in the store (an order
 * whose customer has gone).
 */
export function pingTargetPoint(
  state: GameState,
  target: Readonly<PingTarget>,
  config: Config = CONFIG
): { x: number; y: number } | null {
  const scale = config.positionScale
  const customerAt = (id: string) => {
    const customer = state.customers.find((c) => c.id === id)
    return customer ? { x: customer.x / scale, y: customer.y / scale } : null
  }
  switch (target.kind) {
    case 'customer':
      return customerAt(target.customerId)
    case 'order': {
      const order = state.orders.find((o) => o.number === target.orderNumber)
      return order ? customerAt(order.customerId) : null
    }
    case 'station':
    case 'shortage': {
      const station =
        target.kind === 'station'
          ? state.layout.stations.find((s) => s.id === target.stationId)
          : shortageStation(state, target.product)
      if (!station) return null
      const middle = { x: station.x + station.width / 2, y: station.y + station.height / 2 }
      const slot = target.kind === 'station' ? target.slot : null
      if (slot === null || station.slots < 2) return middle
      // Slots spread along the working side, slot 0 at the west (or north) end.
      const along = (start: number, length: number) =>
        start + ((2 * slot + 1) * length) / (2 * station.slots)
      return station.facing === 'north' || station.facing === 'south'
        ? { x: along(station.x, station.width), y: middle.y }
        : { x: middle.x, y: along(station.y, station.height) }
    }
    case 'location':
      return { x: target.x + 0.5, y: target.y + 0.5 }
  }
}

/** A station's name in a sentence, numbered when the store has more than one: "the shaker 2". */
function stationName(state: GameState, station: Readonly<Station>, config: Config): string {
  const kind = station.machine
  if (!kind) return `the ${stationTypeName(station.type)}`
  const name = machineName(kind, config).toLowerCase()
  if (machineCounts(state.layout)[kind] < 2) return `the ${name}`
  const number = /-(\d+)$/.exec(station.id)?.[1]
  return number ? `the ${name} ${number}` : `the ${name}`
}

/** Stations whose slots hold cans set down for a while (a ping at a slot means its can). */
const STORAGE: readonly StationType[] = ['shelf', 'frontCounter', 'pickupArea', 'worktable']

/**
 * What players call a ping's target, as the object of a sentence ("Jacob pinged ___"): "the
 * shaker", "a can on the shelf", "the customer with order #3", "order #3", "the Blue shortage",
 * "a spot in the warehouse".
 */
export function describePingTarget(
  state: GameState,
  target: Readonly<PingTarget>,
  config: Config = CONFIG
): string {
  switch (target.kind) {
    case 'customer': {
      const customer = state.customers.find((c) => c.id === target.customerId)
      if (customer && customer.orderNumber !== null) {
        return `the customer with order #${customer.orderNumber}`
      }
      return customer?.phase === 'queueing' ? 'a customer in the queue' : 'a customer'
    }
    case 'station': {
      const station = state.layout.stations.find((s) => s.id === target.stationId)
      if (!station) return 'a station'
      const name = stationName(state, station, config)
      const slot = target.slot
      const held =
        slot !== null &&
        STORAGE.includes(station.type) &&
        state.cans.some(
          (c) =>
            c.location.kind === 'slot' &&
            c.location.stationId === station.id &&
            c.location.slot === slot
        )
      return held ? `a can on ${name}` : name
    }
    case 'order':
      return `order #${target.orderNumber}`
    case 'shortage':
      return `the ${productName(target.product, config)} shortage`
    case 'location': {
      const rows = config.store.rows
      const inStartingStore = target.x < (rows[0]?.length ?? 0) && target.y < rows.length
      return inStartingStore ? 'a spot' : 'a spot in the warehouse'
    }
  }
}
