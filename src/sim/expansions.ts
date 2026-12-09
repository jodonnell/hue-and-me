import { CONFIG, type Config, type StockCapacityBonus } from './config'
import { TILE_LEGEND } from './store'
import type { ExpansionId, StoreLayout, Tile, TilePoint, Unlocks } from './types'

/*
 * The warehouse and the later expansions (the Warehouse spec).
 *
 * What. Each expansion (`CONFIG.expansions`, bought in that order, each once, through the shared
 * cart; see `purchasing.ts`) is employee-only floor east of the store, behind the warehouse door
 * in the store's east wall: the warehouse first (buying it opens the locked door into it), then
 * the extension, the bulk supply room and the production annex, through doorways of their own.
 * Customers only walk customer floor, so they never come in. Each has open equipment floor (`o`)
 * where machines can be placed between days (`arrange.ts`), and the warehouse and bulk supply room
 * have bulk storage and ingredient racks that raise the storage limits for supplies (supplies are
 * still used from the supplies at the back wall: the limits are all that changes).
 *
 * The grid. An expansion is drawn over the store's grid (`ExpansionDefinition.tiles`), growing it
 * to the east (and filling corners it doesn't use with void, outside the building), so the store's
 * tiles, and everything standing on them, keep their coordinates. The layout with a number of
 * expansions is the starting store with each of them drawn over it in order, and their stations
 * added (`withExpansions`). How many a layout has is read back from its tiles (`expansionsOwned`),
 * as the shelf's capacity is from its shelves, so a snapshot's layout or a save's count is all
 * either side needs.
 */

/** Tiles players walk on in an expansion's overlay (they mark that it's built). */
function isFloorChar(char: string): boolean {
  return Object.hasOwn(TILE_LEGEND, char) && TILE_LEGEND[char].kind === 'floor'
}

/**
 * The store's rows once its first `count` expansions are built: the starting store's rows with
 * each expansion's tiles drawn over them in order, widened (with void) to the east as far as they
 * reach. Throws for an expansion drawn outside the store's rows, since that is a config bug.
 */
export function expansionRows(count: number, config: Config = CONFIG): string[] {
  const base = config.store.rows
  const built = config.expansions.slice(0, Math.max(0, count))
  let width = base[0]?.length ?? 0
  for (const expansion of built) {
    const { x, rows } = expansion.tiles
    if (rows.length > base.length) throw new Error(`Expansion "${expansion.id}" is too tall`)
    for (const row of rows) width = Math.max(width, x + row.length)
  }
  const grid = base.map((row) => [...row.padEnd(width, '_')])
  for (const expansion of built) {
    const { x, rows } = expansion.tiles
    rows.forEach((row, y) => {
      for (const [i, char] of [...row].entries()) {
        if (char !== ' ') grid[y][x + i] = char
      }
    })
  }
  return grid.map((row) => row.join(''))
}

/**
 * One tile each expansion makes floor that is not floor before it (in its rows, row by row): a
 * layout with that tile as floor has the expansion. Cached per config.
 */
const markerCache = new WeakMap<object, TilePoint[]>()

function expansionMarkers(config: Config): TilePoint[] {
  const cached = markerCache.get(config)
  if (cached) return cached
  const markers = config.expansions.map((expansion, index) => {
    const before = expansionRows(index, config)
    const { x, rows } = expansion.tiles
    for (const [y, row] of rows.entries()) {
      for (const [i, char] of [...row].entries()) {
        if (!isFloorChar(char)) continue
        const old = before[y]?.[x + i]
        if (old === undefined || !isFloorChar(old)) return { x: x + i, y }
      }
    }
    throw new Error(`Expansion "${expansion.id}" adds no floor`)
  })
  markerCache.set(config, markers)
  return markers
}

/** How many expansions the layout has (they're built in order). */
export function expansionsOwned(
  layout: Readonly<Pick<StoreLayout, 'width' | 'height' | 'tiles'>>,
  config: Config = CONFIG
): number {
  let owned = 0
  for (const marker of expansionMarkers(config)) {
    const inside = marker.x < layout.width && marker.y < layout.height
    if (!inside || layout.tiles[marker.y * layout.width + marker.x]?.kind !== 'floor') break
    owned++
  }
  return owned
}

/** True if the layout has this expansion. */
export function hasExpansion(
  layout: Readonly<Pick<StoreLayout, 'width' | 'height' | 'tiles'>>,
  id: ExpansionId,
  config: Config = CONFIG
): boolean {
  const index = config.expansions.findIndex((e) => e.id === id)
  return index >= 0 && expansionsOwned(layout, config) > index
}

/**
 * The layout with its first `count` expansions built (`expansionRows`) and their stations added
 * after the ones already there (none is ever taken away). The same layout if it has them already.
 */
export function withExpansions(
  layout: StoreLayout,
  count: number,
  config: Config = CONFIG
): StoreLayout {
  const target = Math.min(Math.max(0, count), config.expansions.length)
  if (target === 0 || expansionsOwned(layout, config) >= target) return layout
  const rows = expansionRows(target, config)
  const tiles: Tile[] = []
  for (const row of rows) for (const char of row) tiles.push({ ...TILE_LEGEND[char] })
  const ids = new Set(layout.stations.map((s) => s.id))
  const added = config.expansions
    .slice(0, target)
    .flatMap((e) => e.stations)
    .filter((s) => !ids.has(s.id))
    .map((s) => ({ ...s }))
  return {
    width: rows[0].length,
    height: rows.length,
    tiles,
    stations: [...layout.stations, ...added],
  }
}

/** The expansion with this id, if any. */
export function expansionById(
  id: ExpansionId,
  config: Config = CONFIG
): Config['expansions'][number] | undefined {
  return config.expansions.find((e) => e.id === id)
}

/** True if the shop may sell this expansion (it's unlocked; still bought in order). */
export function expansionUnlocked(
  unlocks: Readonly<Pick<Unlocks, 'expansions'>>,
  id: ExpansionId
): boolean {
  return unlocks.expansions.includes(id)
}

/** True if `value` names an expansion. */
export function isExpansionId(value: unknown, config: Config = CONFIG): value is ExpansionId {
  return typeof value === 'string' && config.expansions.some((e) => e.id === value)
}

/**
 * What the layout adds to the storage limits for supplies (the Inventory spec's starting ones are
 * `CONFIG.stockCapacity`): each expansion's bulk storage and each supply rack bought.
 */
export function storageBonus(
  layout: Readonly<StoreLayout>,
  config: Config = CONFIG
): StockCapacityBonus {
  const bonus: StockCapacityBonus = {
    emptyCans: 0,
    resinOunces: 0,
    powderScoops: 0,
    ouncesPerIngredient: 0,
  }
  const add = (extra: Readonly<StockCapacityBonus> | undefined) => {
    if (!extra) return
    bonus.emptyCans += extra.emptyCans
    bonus.resinOunces += extra.resinOunces
    bonus.powderScoops += extra.powderScoops
    bonus.ouncesPerIngredient += extra.ouncesPerIngredient
  }
  for (const expansion of config.expansions.slice(0, expansionsOwned(layout, config))) {
    add(expansion.capacity)
  }
  for (const station of layout.stations) {
    if (station.machine) add(config.machines[station.machine].capacity)
  }
  return bonus
}

const equipmentTiles = new WeakMap<Config, number>()

/**
 * How many tiles of equipment floor the store has with every expansion built: the most machines
 * a cart could ever hold (the real limit is the room in the store the cart would make).
 */
export function equipmentTileCount(config: Config = CONFIG): number {
  const cached = equipmentTiles.get(config)
  if (cached !== undefined) return cached
  const rows = expansionRows(config.expansions.length, config)
  const count = rows.reduce(
    (sum, row) => sum + [...row].filter((char) => TILE_LEGEND[char]?.area === 'equipment').length,
    0
  )
  equipmentTiles.set(config, count)
  return count
}
