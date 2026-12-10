import { GRID_STEPS, tileKey } from './grid'
import type { Config } from './config'
import type { Direction, Station, StoreLayout, Tile, TilePoint } from './types'

/** What each character in a store definition's rows means. */
export const TILE_LEGEND: Readonly<Record<string, Tile>> = {
  '#': { kind: 'wall', zone: 'none', area: 'none' },
  W: { kind: 'warehouseDoor', zone: 'none', area: 'none' },
  ',': { kind: 'floor', zone: 'employee', area: 'none' },
  o: { kind: 'floor', zone: 'employee', area: 'equipment' },
  O: { kind: 'floor', zone: 'employee', area: 'employeeOpening' },
  '.': { kind: 'floor', zone: 'customer', area: 'none' },
  q: { kind: 'floor', zone: 'customer', area: 'queue' },
  E: { kind: 'entrance', zone: 'customer', area: 'none' },
  D: { kind: 'floor', zone: 'employee', area: 'doorway' },
  _: { kind: 'void', zone: 'none', area: 'none' },
}

const OFFSETS: Readonly<Record<Direction, TilePoint>> = {
  north: { x: 0, y: -1 },
  south: { x: 0, y: 1 },
  east: { x: 1, y: 0 },
  west: { x: -1, y: 0 },
}

/**
 * Parses a store definition into a layout and checks it: rectangular rows, known characters,
 * stations inside the grid on floor tiles (not the entrance) without overlapping, unique ids.
 * Throws on an invalid definition, since that is a config bug.
 */
export function createStoreLayout(definition: Config['store']): StoreLayout {
  const { rows } = definition
  const height = rows.length
  const width = height > 0 ? rows[0].length : 0
  if (width === 0) throw new Error('Store layout is empty')

  const tiles: Tile[] = []
  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new Error(`Store row ${y} is ${row.length} tiles wide, expected ${width}`)
    }
    for (const [x, char] of [...row].entries()) {
      if (!Object.hasOwn(TILE_LEGEND, char)) {
        throw new Error(`Unknown store tile "${char}" at (${x}, ${y})`)
      }
      tiles.push({ ...TILE_LEGEND[char] })
    }
  })

  // Stations are added one by one, each checked against those before it.
  const stations: Station[] = []
  const layout: StoreLayout = { width, height, tiles, stations }
  const ids = new Set<string>()
  for (const spec of definition.stations) {
    if (ids.has(spec.id)) throw new Error(`Duplicate station id "${spec.id}"`)
    ids.add(spec.id)
    for (const { x, y } of footprintTiles(spec)) {
      const tile = tileAt(layout, x, y)
      if (tile?.kind !== 'floor') {
        throw new Error(`Station "${spec.id}" must stand on floor tiles; (${x}, ${y}) is not floor`)
      }
      const other = stationAt(layout, x, y)
      if (other) throw new Error(`Stations "${spec.id}" and "${other.id}" overlap at (${x}, ${y})`)
    }
    stations.push({ ...spec })
  }
  return layout
}

/** The tile at (x, y), or `undefined` outside the grid. */
export function tileAt(layout: StoreLayout, x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || x >= layout.width || y >= layout.height) return undefined
  return layout.tiles[y * layout.width + x]
}

/** The station whose footprint covers (x, y), if any. */
export function stationAt(layout: StoreLayout, x: number, y: number): Station | undefined {
  return layout.stations.find(
    (s) => x >= s.x && x < s.x + s.width && y >= s.y && y < s.y + s.height
  )
}

/**
 * True if players can't stand on the tile: outside the grid, a wall, a locked door, outside the
 * building (void), a station.
 */
export function isSolidTile(layout: StoreLayout, x: number, y: number): boolean {
  const tile = tileAt(layout, x, y)
  if (!tile || (tile.kind !== 'floor' && tile.kind !== 'entrance')) return true
  return stationAt(layout, x, y) !== undefined
}

/** Every tile a station's footprint covers. */
export function footprintTiles(station: Readonly<Pick<Station, 'x' | 'y' | 'width' | 'height'>>) {
  const result: TilePoint[] = []
  for (let dy = 0; dy < station.height; dy++) {
    for (let dx = 0; dx < station.width; dx++) {
      result.push({ x: station.x + dx, y: station.y + dy })
    }
  }
  return result
}

/** The tiles just outside one side of a station's footprint, in order along that side. */
export function tilesAlongSide(
  station: Readonly<Pick<Station, 'x' | 'y' | 'width' | 'height'>>,
  side: Direction
): TilePoint[] {
  const { x, y, width, height } = station
  const offset = OFFSETS[side]
  const edge =
    side === 'north' || side === 'south'
      ? Array.from({ length: width }, (_, i) => ({
          x: x + i,
          y: side === 'north' ? y : y + height - 1,
        }))
      : Array.from({ length: height }, (_, i) => ({
          x: side === 'west' ? x : x + width - 1,
          y: y + i,
        }))
  return edge.map((tile) => ({ x: tile.x + offset.x, y: tile.y + offset.y }))
}

/** Tiles a player stands on to use a station (empty for decorative stations). */
export function interactionTiles(station: Readonly<Station>): TilePoint[] {
  return station.interactive ? tilesAlongSide(station, station.facing) : []
}

/** Tiles a customer stands on to use a station (empty if customers don't use it). */
export function customerTiles(station: Readonly<Station>): TilePoint[] {
  return station.customerFacing === 'none' ? [] : tilesAlongSide(station, station.customerFacing)
}

/**
 * Which tiles are solid (`isSolidTile`), as a grid: stamps each station's footprint once rather
 * than searching the stations for every tile asked about.
 */
function solidGrid(layout: Readonly<StoreLayout>): Uint8Array {
  const { width, height } = layout
  const solid = new Uint8Array(width * height)
  for (let i = 0; i < width * height; i++) {
    const kind = layout.tiles[i]?.kind
    solid[i] = kind === 'floor' || kind === 'entrance' ? 0 : 1
  }
  for (const station of layout.stations) {
    for (const { x, y } of footprintTiles(station)) {
      if (x >= 0 && y >= 0 && x < width && y < height) solid[y * width + x] = 1
    }
  }
  return solid
}

/** The tiles players can walk to from the first spawn tile (`"x,y"` keys). */
export function reachableTiles(layout: Readonly<StoreLayout>, config: Config): Set<string> {
  const start = config.store.spawns[0]
  const seen = new Set<string>()
  if (!start || isSolidTile(layout, start.x, start.y)) return seen
  // Arranging checks every place a machine could go with this, so it works on a grid.
  const { width, height } = layout
  const solid = solidGrid(layout)
  const reached = new Uint8Array(width * height)
  reached[start.y * width + start.x] = 1
  seen.add(tileKey(start))
  const queue: TilePoint[] = [start]
  for (let i = 0; i < queue.length; i++) {
    const t = queue[i]
    for (const step of GRID_STEPS) {
      const x = t.x + step.x
      const y = t.y + step.y
      if (x < 0 || y < 0 || x >= width || y >= height) continue
      const index = y * width + x
      if (reached[index] || solid[index]) continue
      reached[index] = 1
      const n = { x, y }
      seen.add(tileKey(n))
      queue.push(n)
    }
  }
  return seen
}
