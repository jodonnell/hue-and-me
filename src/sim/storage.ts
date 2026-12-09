import { CONFIG, type Config, type ShelfUnit } from './config'
import { tileCenter } from './game'
import { log } from './log'
import { isPlayerPlacementFree } from './movement'
import { matchItemsToCans } from './orders'
import { colorByCode, sellsAs } from './paint'
import { isOnShelf, shelfCapacity } from './review'
import { footprintTiles, isSolidTile, reachableTiles } from './store'
import type { GameState, Ounces, Player, Station, StoreLayout, TilePoint } from './types'

/*
 * The completed-paint shelf and its upgrades (the Leftover paint spec).
 *
 * Capacity. The shelf is every station of type `shelf` in the layout; its capacity is their slots
 * together (`shelfCapacity` in `review.ts`), so the review's limit, the save and what's drawn all
 * read the same number. It starts at `CONFIG.storage.startingCapacity` and each upgrade
 * (`CONFIG.storageUpgrades`, bought in order through the shop, see `purchasing.ts`) raises it.
 * A capacity is built as shelf units (`CONFIG.storage.shelves`): its slots fill the units in
 * order, up to `slotsPerTile` per tile of each unit's working side (`withShelfCapacity`). Slot
 * numbers only grow, so a can on the shelf keeps its slot through an upgrade.
 *
 * Stored paint. A can of finished paint on the shelf that the item matching (`matchItemsToCans`)
 * gives to an open order's item is that item's stored paint (`storedPaintMatches`): its ticket
 * says so and the can is highlighted, and it's picked up and delivered like any other can.
 */

/** Every capacity the shelf can have: the starting one, then each upgrade's, in order. */
export function shelfCapacities(config: Config = CONFIG): number[] {
  return [config.storage.startingCapacity, ...config.storageUpgrades.map((u) => u.capacity)]
}

/** True if `value` is a capacity the shelf can have. */
export function isShelfCapacity(value: unknown, config: Config = CONFIG): value is number {
  return typeof value === 'number' && shelfCapacities(config).includes(value)
}

/**
 * The capacity the shelf can have nearest at or below `capacity` (the starting one below that):
 * what a saved capacity becomes after the upgrades are retuned.
 */
export function fitShelfCapacity(capacity: number, config: Config = CONFIG): number {
  const fitting = shelfCapacities(config).filter((c) => c <= capacity)
  return fitting.length > 0 ? Math.max(...fitting) : config.storage.startingCapacity
}

/** How many upgrades a shelf of this capacity has had (0 for the starting shelf). */
export function upgradesOwned(capacity: number, config: Config = CONFIG): number {
  return config.storageUpgrades.filter((u) => u.capacity <= capacity).length
}

/** Tiles along a unit's working side. */
function unitLength(unit: Readonly<ShelfUnit>): number {
  return unit.facing === 'north' || unit.facing === 'south' ? unit.width : unit.height
}

/**
 * The shelf units a capacity is built as, with their slots: the slots fill the units in order,
 * up to `slotsPerTile` per tile along each unit's working side; units left with none are left out.
 */
export function shelfUnitSlots(
  capacity: number,
  config: Config = CONFIG
): { unit: ShelfUnit; slots: number }[] {
  const result: { unit: ShelfUnit; slots: number }[] = []
  let left = capacity
  for (const unit of config.storage.shelves) {
    const slots = Math.min(left, unitLength(unit) * config.storage.slotsPerTile)
    if (slots <= 0) break
    result.push({ unit, slots })
    left -= slots
  }
  return result
}

function overlaps(a: Readonly<Station> | Readonly<ShelfUnit>, b: Readonly<ShelfUnit>): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/**
 * The layout with the shelf built for `capacity` (see the top of the file): each shelf unit with
 * its share of the slots; a unit already there keeps its place in the station list, new ones go
 * at the end, and a decorative station a new unit stands on goes. A unit already there keeps its
 * place and side, wherever players moved it. Everything else is unchanged.
 * Throws for a capacity the shelf units can't hold, since that is a config bug.
 */
export function withShelfCapacity(
  layout: StoreLayout,
  capacity: number,
  config: Config = CONFIG
): StoreLayout {
  const built = shelfUnitSlots(capacity, config)
  const total = built.reduce((sum, b) => sum + b.slots, 0)
  if (total !== capacity) throw new Error(`The shelf units can't hold ${capacity} cans`)
  if (shelfCapacity(layout) === capacity) {
    const same = built.every(({ unit, slots }) =>
      layout.stations.some((s) => s.id === unit.id && s.type === 'shelf' && s.slots === slots)
    )
    if (same) return layout
  }
  const unitIds = new Set(config.storage.shelves.map((u) => u.id))
  const shelfStation = (unit: ShelfUnit, slots: number): Station => ({
    ...unit,
    type: 'shelf',
    customerFacing: 'none',
    interactive: true,
    slots,
    machine: null,
  })
  const placed = new Set<string>()
  // Units the layout doesn't have yet go where config puts them (kept clear for them, see
  // `placementProblem`); one already built stays where it stands (6.8: players move them).
  const fresh = built.filter(
    (b) => !layout.stations.some((s) => s.type === 'shelf' && s.id === b.unit.id)
  )
  const stations: Station[] = []
  for (const station of layout.stations) {
    if (station.type === 'shelf' && unitIds.has(station.id)) {
      const entry = built.find((b) => b.unit.id === station.id)
      if (entry) {
        stations.push({ ...station, slots: entry.slots })
        placed.add(station.id)
      }
      continue
    }
    if (!station.interactive && fresh.some((b) => overlaps(station, b.unit))) continue
    stations.push(station)
  }
  for (const { unit, slots } of built) {
    if (!placed.has(unit.id)) stations.push(shelfStation(unit, slots))
  }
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
