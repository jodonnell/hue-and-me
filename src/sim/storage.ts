import { CONFIG, type Config, type ShelfUnit } from './config'
import { tileCenter } from './game'
import { log } from './log'
import { isPlayerPlacementFree } from './movement'
import { matchItemsToCans } from './orders'
import { colorByCode, sellsAs } from './paint'
import { isOnShelf } from './review'
import { footprintTiles, isSolidTile, reachableTiles } from './store'
import type { GameState, Ounces, Player, Station, StoreLayout, TilePoint } from './types'

/*
 * The completed-paint shelf and its upgrades (the Leftover paint spec; playtest: shelves of 2
 * slots, each upgraded once to 4, bought on their own).
 *
 * The shelf is every station of type `shelf` in the layout; its capacity is their slots together
 * (`shelfCapacity` in `review.ts`), so the review's limit, the save and what's drawn all read the
 * same number. Each station is one of the shelf units in `CONFIG.storage.shelves`, with
 * `startingSlots` or `upgradedSlots` slots. The store starts with the units in its starting
 * layout (`shelf-1`, 2 slots); the shop sells (see `purchasing.ts`) a front shelf (the next front
 * unit not built, 2 slots), a warehouse shelf (the next warehouse unit) and
 * an upgrade (the first unit with 2 slots goes to 4). Each purchase's price is its base times
 * `priceGrowth` for every shelf purchase made before it (`shelfPurchasePrice`). Slot numbers only
 * grow, so a can on the shelf keeps its slot through an upgrade (it goes on the lower tier, see
 * `shelfTiers.ts`).
 *
 * Stored paint. A can of finished paint on the shelf that the item matching (`matchItemsToCans`)
 * gives to an open order's item is that item's stored paint (`storedPaintMatches`): its ticket
 * says so and the can is highlighted, and it's picked up and delivered like any other can.
 */

/** What the shop sells for the shelf: a new front or warehouse unit, or an upgrade to 4 slots. */
export type ShelfPurchase = 'front' | 'warehouse' | 'upgrade'

/** Shelf purchases in the order their packages are numbered (see `shelfPack`). */
export const SHELF_PURCHASES: readonly ShelfPurchase[] = ['front', 'warehouse', 'upgrade']

/** A shelf unit built, with its slots. */
export interface BuiltShelf {
  id: string
  slots: number
}

/** True if the unit is in the starting store (it isn't bought). */
export function isStartingShelf(id: string, config: Config = CONFIG): boolean {
  return config.store.stations.some((s) => s.id === id && s.type === 'shelf')
}

/** The shelf units built in the layout, with their slots, in `CONFIG.storage.shelves` order. */
export function builtShelves(
  layout: Pick<StoreLayout, 'stations'>,
  config: Config = CONFIG
): BuiltShelf[] {
  const result: BuiltShelf[] = []
  for (const unit of config.storage.shelves) {
    const station = layout.stations.find((s) => s.id === unit.id && s.type === 'shelf')
    if (station) result.push({ id: unit.id, slots: station.slots })
  }
  return result
}

/** The shelf the starting store has. */
export function startingShelves(config: Config = CONFIG): BuiltShelf[] {
  return config.storage.shelves
    .filter((u) => isStartingShelf(u.id, config))
    .map((u) => ({ id: u.id, slots: config.storage.startingSlots }))
}

/** Shelf purchases that `shelves` took: a unit bought (not a starting one) and an upgrade each. */
export function shelfPurchasesIn(shelves: readonly BuiltShelf[], config: Config = CONFIG): number {
  return shelves.reduce(
    (n, s) =>
      n +
      (isStartingShelf(s.id, config) ? 0 : 1) +
      (s.slots >= config.storage.upgradedSlots ? 1 : 0),
    0
  )
}

/** Shelf purchases the store has made. */
export function shelfPurchasesOwned(
  layout: Pick<StoreLayout, 'stations'>,
  config: Config = CONFIG
): number {
  return shelfPurchasesIn(builtShelves(layout, config), config)
}

/** The most shelf purchases there are: every unit bought and upgraded. */
export function maxShelfPurchases(config: Config = CONFIG): number {
  return config.storage.shelves.reduce((n, u) => n + (isStartingShelf(u.id, config) ? 1 : 2), 0)
}

/**
 * What a shelf purchase costs as the store's `index`th (0 for the first ever): its base price
 * times `priceGrowth` for each one before it, rounded to `priceRounding` dollars.
 */
export function shelfPurchasePrice(
  purchase: ShelfPurchase,
  index: number,
  config: Config = CONFIG
): number {
  const { prices, priceGrowth, priceRounding } = config.storage
  const raw = prices[purchase] * priceGrowth ** Math.max(0, index)
  return Math.round(raw / priceRounding) * priceRounding
}

/**
 * The cart package of a shelf purchase made as the store's `index`th: the purchase and its place
 * in line together, so a cart line's price never depends on anything else (`shelfPackParts`).
 */
export function shelfPack(purchase: ShelfPurchase, index: number): number {
  return index * SHELF_PURCHASES.length + SHELF_PURCHASES.indexOf(purchase)
}

/** The purchase and index a shelf package stands for (see `shelfPack`). */
export function shelfPackParts(pack: number): { purchase: ShelfPurchase; index: number } {
  const n = SHELF_PURCHASES.length
  return { purchase: SHELF_PURCHASES[((pack % n) + n) % n], index: Math.floor(pack / n) }
}

/**
 * `shelves` with `purchase` made, or why it can't be: a front or warehouse shelf builds the next
 * unit of that place not built yet with `startingSlots` (the warehouse is part of the store from
 * day 1, 5.10); an upgrade takes the first unit (in config order) with fewer than
 * `upgradedSlots` up to them.
 */
export function withShelfPurchase(
  shelves: readonly BuiltShelf[],
  purchase: ShelfPurchase,
  config: Config = CONFIG
): { ok: true; shelves: BuiltShelf[] } | { ok: false; reason: string } {
  const { startingSlots, upgradedSlots } = config.storage
  if (purchase === 'upgrade') {
    const target = config.storage.shelves.find((u) =>
      shelves.some((s) => s.id === u.id && s.slots < upgradedSlots)
    )
    if (!target) return { ok: false, reason: `Every shelf has ${upgradedSlots} slots.` }
    return {
      ok: true,
      shelves: shelves.map((s) => (s.id === target.id ? { ...s, slots: upgradedSlots } : s)),
    }
  }
  const unit = config.storage.shelves.find(
    (u) => u.place === purchase && !shelves.some((s) => s.id === u.id)
  )
  if (!unit) return { ok: false, reason: `Every ${purchase} shelf is bought.` }
  const built = [...shelves, { id: unit.id, slots: startingSlots }]
  const rank = (id: string) => config.storage.shelves.findIndex((u) => u.id === id)
  return { ok: true, shelves: built.sort((a, b) => rank(a.id) - rank(b.id)) }
}

/**
 * True if `shelves` is a shelf the store can have: known units, each once, every starting unit
 * among them, each with `startingSlots` or `upgradedSlots`.
 */
export function isValidShelves(shelves: readonly BuiltShelf[], config: Config = CONFIG): boolean {
  const { startingSlots, upgradedSlots } = config.storage
  const ids = new Set(shelves.map((s) => s.id))
  return (
    ids.size === shelves.length &&
    shelves.every(
      (s) =>
        config.storage.shelves.some((u) => u.id === s.id) &&
        (s.slots === startingSlots || s.slots === upgradedSlots)
    ) &&
    startingShelves(config).every((s) => ids.has(s.id))
  )
}

/**
 * True if every shelf station in the layout is a known unit with a valid number of slots (what a
 * snapshot's layout is checked for).
 */
export function hasValidShelves(
  layout: Pick<StoreLayout, 'stations'>,
  config: Config = CONFIG
): boolean {
  const stations = layout.stations.filter((s) => s.type === 'shelf')
  const built = builtShelves(layout, config)
  return stations.length === built.length && isValidShelves(built, config)
}

function overlaps(a: Readonly<Station> | Readonly<ShelfUnit>, b: Readonly<ShelfUnit>): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** A shelf unit as a station with `slots`, where config puts it. */
export function shelfUnitStation(unit: Readonly<ShelfUnit>, slots: number): Station {
  return {
    id: unit.id,
    type: 'shelf',
    x: unit.x,
    y: unit.y,
    width: unit.width,
    height: unit.height,
    facing: unit.facing,
    customerFacing: 'none',
    interactive: true,
    slots,
    machine: null,
  }
}

/**
 * The layout with the shelf built as `shelves` (every unit listed, with its slots; units not
 * listed are taken away): a unit already there keeps its place in the station list and where it
 * stands (6.8: players move them), new ones go at the end where config puts them, and a
 * decorative station a new unit stands on goes. Everything else is unchanged; the same layout
 * when nothing changes.
 */
export function withShelves(
  layout: StoreLayout,
  shelves: readonly BuiltShelf[],
  config: Config = CONFIG
): StoreLayout {
  const slotsOf = new Map(shelves.map((s) => [s.id, s.slots]))
  const units = config.storage.shelves.filter((u) => slotsOf.has(u.id))
  const same =
    units.every((u) =>
      layout.stations.some(
        (s) => s.id === u.id && s.type === 'shelf' && s.slots === slotsOf.get(u.id)
      )
    ) && layout.stations.filter((s) => s.type === 'shelf').length === units.length
  if (same) return layout
  const unitIds = new Set(config.storage.shelves.map((u) => u.id))
  // Units the layout doesn't have yet go where config puts them (kept clear for them, see
  // `placementProblem`); one already built stays where it stands.
  const fresh = units.filter(
    (u) => !layout.stations.some((s) => s.type === 'shelf' && s.id === u.id)
  )
  const stations: Station[] = []
  for (const station of layout.stations) {
    if (station.type === 'shelf' && unitIds.has(station.id)) {
      const slots = slotsOf.get(station.id)
      if (slots !== undefined) stations.push({ ...station, slots })
      continue
    }
    if (!station.interactive && fresh.some((u) => overlaps(station, u))) continue
    stations.push(station)
  }
  for (const unit of fresh) stations.push(shelfUnitStation(unit, slotsOf.get(unit.id) ?? 0))
  return { ...layout, stations }
}

/**
 * Players standing where something solid now is (a shelf just built) step to the nearest free
 * tile centre (walking distance over open tiles, then tile order) that can still be walked to from
 * the spawns (6.8: never into a pocket, if anywhere else will do); everyone else stays put.
 */
export function clearPlayersFromStations(state: GameState, config: Config = CONFIG): GameState {
  const { layout } = state
  let players = state.players
  let moved = false
  for (const player of state.players) {
    const others = players.filter((p) => p.id !== player.id)
    if (isPlayerPlacementFree(layout, player, others, config)) continue
    const spot = nearestFreeSpot(layout, player, others, config)
    if (!spot) continue
    log.info('Player moved clear of a station', { playerId: player.id })
    players = players.map((p) => (p.id === player.id ? { ...p, ...spot, moving: false } : p))
    moved = true
  }
  return moved ? { ...state, players } : state
}

function nearestFreeSpot(
  layout: StoreLayout,
  player: Readonly<Player>,
  others: readonly Player[],
  config: Config
): { x: number; y: number } | null {
  const scale = config.positionScale
  const start: TilePoint = {
    x: Math.min(layout.width - 1, Math.max(0, Math.floor(player.x / scale))),
    y: Math.min(layout.height - 1, Math.max(0, Math.floor(player.y / scale))),
  }
  const open = reachableTiles(layout, config)
  let fallback: { x: number; y: number } | null = null
  const seen = new Set([`${start.x},${start.y}`])
  let frontier = [start]
  while (frontier.length > 0) {
    const next: TilePoint[] = []
    for (const tile of frontier) {
      const spot = { x: tileCenter(tile.x, config), y: tileCenter(tile.y, config) }
      if (
        !isSolidTile(layout, tile.x, tile.y) &&
        isPlayerPlacementFree(layout, spot, others, config)
      ) {
        // Never into a pocket cut off from the rest of the store, if anywhere else will do.
        if (open.has(`${tile.x},${tile.y}`)) return spot
        fallback ??= spot
      }
      for (const [dx, dy] of [
        [0, -1],
        [-1, 0],
        [1, 0],
        [0, 1],
      ]) {
        const n = { x: tile.x + dx, y: tile.y + dy }
        const key = `${n.x},${n.y}`
        if (seen.has(key) || n.x < 0 || n.y < 0 || n.x >= layout.width || n.y >= layout.height) {
          continue
        }
        seen.add(key)
        // Walk out through open floor only (the start tile may be the new shelf itself).
        if (isSolidTile(layout, n.x, n.y) && !isStartSolid(layout, start, n)) continue
        next.push(n)
      }
    }
    frontier = next
  }
  return fallback
}

/** A solid tile the search may still cross: one of the footprint the player stood in. */
function isStartSolid(layout: StoreLayout, start: TilePoint, tile: TilePoint): boolean {
  const station = layout.stations.find((s) =>
    footprintTiles(s).some((t) => t.x === start.x && t.y === start.y)
  )
  return (
    station !== undefined && footprintTiles(station).some((t) => t.x === tile.x && t.y === tile.y)
  )
}

/** An open order's item and the can of finished paint on the shelf that's ready for it. */
export interface StoredPaintMatch {
  orderNumber: number
  /** The item's index in its order. */
  item: number
  canId: string
}

/**
 * Paint kept on the shelf that open orders want (the Leftover paint spec): every item the item
 * matching (`matchItemsToCans`) gives a finished can on the shelf that sells as its color, in
 * its sheen, with that can. Oldest order first, then item order.
 */
export function storedPaintMatches(state: GameState, config: Config = CONFIG): StoredPaintMatch[] {
  const matches = matchItemsToCans(state, config)
  const result: StoredPaintMatch[] = []
  for (const match of matches) {
    const can = state.cans.find((c) => c.id === match.canId)
    if (!can || can.state !== 'finished' || !isOnShelf(can, state.layout)) continue
    const order = state.orders.find((o) => o.number === match.orderNumber)
    const item = order?.items[match.item]
    if (!item || item.sheen !== can.sheen || !sellsAsCode(can.ounces, item.color, config)) continue
    result.push(match)
  }
  const rank = (m: StoredPaintMatch) => state.orders.findIndex((o) => o.number === m.orderNumber)
  return result.sort((a, b) => rank(a) - rank(b) || a.item - b.item)
}

/** True if the paint sells as the catalog color with this code (see `sellsAs` in `paint.ts`). */
function sellsAsCode(ounces: Readonly<Ounces>, code: string, config: Config): boolean {
  const color = colorByCode(code, config)
  return color !== undefined && sellsAs(ounces, color, config)
}
