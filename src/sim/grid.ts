import { CONFIG, type Config } from './config'
import type { Axis, TilePoint } from './types'

/** Tile grid helpers: tile centres, `"x,y"` tile keys and the four neighbouring steps. */

/** Centre of a tile, in position units. */
export function tileCenter(tile: number, config: Config = CONFIG): number {
  return tile * config.positionScale + Math.floor(config.positionScale / 2)
}

/** A tile's `"x,y"` key, for sets and maps of tiles. */
export function tileKey(tile: Readonly<TilePoint>): string {
  return `${tile.x},${tile.y}`
}

/** True if two points name the same tile. */
export function sameTile(a: Readonly<TilePoint>, b: Readonly<TilePoint>): boolean {
  return a.x === b.x && a.y === b.y
}

/** The four neighbouring tiles' steps in search order: north, west, east, south. */
export const GRID_STEPS: readonly TilePoint[] = [
  { x: 0, y: -1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
]

/**
 * The four neighbouring tiles' steps clockwise from north (north, east, south, west): the order
 * customers' pathing tries them in, which keeps their routes deterministic. Don't reorder.
 */
export const CLOCKWISE_STEPS: readonly { dx: Axis; dy: Axis }[] = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
]
