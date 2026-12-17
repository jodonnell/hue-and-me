import {
  openTicks,
  secondsToTicks,
  tileAt,
  type Config,
  type DayState,
  type StoreLayout,
} from '@/src/sim'
import { hash2 } from '../hash'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from '../iso'
import { entranceDoorways } from '../storeDecor'
import { RISE_PX, TILE_PX } from './space'
import { GROUND_DEPTH, STREET } from './surroundings'
import type { Weather } from './weather'

/*
 * Across the street from the 3D store (stage 7 of the characters plan): a row of shops whose windows
 * light up at dusk, and trees along the far pavement. Where they go and when the windows light, pure
 * and tested; `shopfronts.ts` and `trees.ts` build them.
 *
 * The camera looks from the south-east, over the street, so anything across it stands between the
 * camera and the store, and covers whatever is behind it on screen as high as it stands. So:
 * - the shops stand back, the taller the further, so that on screen their roofs begin just past the
 *   far pavement (`STREET.shops`), whatever their height: never over the street, its lamps or anyone
 *   on it. Their side to the street faces away from the camera, so it's the side seen (and their
 *   roofs) that's drawn as the shopfronts;
 * - the trees on the far pavement are small enough that on screen they stay below the store and its
 *   doorstep (`planTrees` checks every one against the layout).
 */

/** How far past the store's ends the street goes on (tiles), past the edge of any view. */
export const BEYOND = 34
/** Tiles from one tree to the next, and where the first would be from the store's west end. */
export const TREE_EVERY = 8
const FIRST_TREE = 6.5

/** A tree's parts, in tiles across and world pixels up, at its full size. */
export const TREE = {
  trunk: { r: 0.1, height: 135 },
  /**
   * The crown: its middle's height (pixels), and how far it reaches across and up from there (tiles),
   * which every clump of leaves and bare branch stays within.
   */
  crown: { z: 185, across: 1.25, up: 1.15 },
  /** A tree's smallest size against its full one, where a big one would reach the store. */
  smallest: 0.72,
} as const

/**
 * On screen, how far below the store and its doorstep a tree's top stays (world pixels): the feet of
 * a customer just outside the door are a little below the store's edge.
 */
const CLEAR_PX = 26

export interface TreeSpot {
  x: number
  z: number
  /** Its size against `TREE`'s. */
  scale: number
  /** Which way it's turned (radians), and a number of its own (0..1) for its branches. */
  turn: number
  seed: number
}

/** The lowest point on screen (world pixels, y down) of each tile-wide column the store covers. */
function storeBottoms(layout: StoreLayout): { x0: number; x1: number; bottom: number }[] {
  const ground = GROUND_DEPTH * RISE_PX
  const tiles: [number, number][] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const kind = tileAt(layout, x, y)?.kind
      if (kind !== undefined && kind !== 'void') tiles.push([x, y])
    }
  }
  // The doorstep: where customers come in, just outside each doorway.
  for (const door of entranceDoorways(layout)) {
    for (let x = door.x; x < door.x + door.width; x++) tiles.push([x, door.y + 1])
  }
  return tiles.map(([x, y]) => ({
    x0: worldToScreen(x, y + 1).x,
    x1: worldToScreen(x + 1, y).x,
    bottom: worldToScreen(x + 1, y + 1, ground).y,
  }))
}

/**
 * The trees along the far pavement, between its lamps, from far past one end of the store to far
 * past the other. Each is as big as it can be up to full size while its crown stays below the store
 * and its doorstep on screen, and one that would have to be smaller than `TREE.smallest` is left out.
 */
export function planTrees(layout: StoreLayout): TreeSpot[] {
  const bottoms = storeBottoms(layout)
  const z = layout.height + STREET.trees
  const spots: TreeSpot[] = []
  const first = FIRST_TREE - Math.ceil(BEYOND / TREE_EVERY) * TREE_EVERY
  for (let x = first; x < layout.width + BEYOND; x += TREE_EVERY) {
    const own = hash2(x * 0.37, 11)
    // A little smaller or bigger, so the row isn't all alike.
    let scale = 0.9 + 0.1 * own
    while (scale >= TREE.smallest && !clearOf(bottoms, x, z, scale)) scale -= 0.02
    if (scale < TREE.smallest) continue
    spots.push({ x, z, scale, turn: hash2(x, 3) * Math.PI * 2, seed: hash2(x, 7) })
  }
  return spots
}

/**
 * How far a crown reaches on screen from its middle (world pixels): across, and up. The camera looks
 * down at 30 degrees, so its top on screen is part its top and part its far side.
 */
export function crownOnScreen(scale: number): { across: number; up: number } {
  const { across, up } = TREE.crown
  const down = Math.asin(TILE_HEIGHT / TILE_WIDTH)
  return {
    across: across * scale * TILE_PX,
    up: Math.hypot(up * Math.cos(down), across * Math.sin(down)) * scale * TILE_PX,
  }
}

/** Whether a tree at (x, z) of `scale` keeps its crown below every column of the store it's in. */
function clearOf(
  bottoms: readonly { x0: number; x1: number; bottom: number }[],
  x: number,
  z: number,
  scale: number
): boolean {
  const middle = worldToScreen(x, z, TREE.crown.z * scale)
  const { across: r, up } = crownOnScreen(scale)
  const top = middle.y - up
  return bottoms.every(
    (tile) => tile.x1 <= middle.x - r || tile.x0 >= middle.x + r || top >= tile.bottom + CLEAR_PX
  )
}

/** A window of a shop, on its face the camera sees: along the street (tiles), and up (pixels). */
export interface ShopWindow {
  x0: number
  x1: number
  z0: number
  z1: number
  /** The shop's own window and door, or one upstairs. */
  upstairs: boolean
}

export interface Shop {
  /** Its ends along the street, in tiles. */
  x0: number
  x1: number
  /** Its street side (hidden from the camera) and the side the camera sees, in tiles. */
  north: number
  south: number
  /** To the top of its parapet, in world pixels. */
  height: number
  /** Its colours (`SHOP_LOOKS` in `shopfronts.ts`), and whether it has an awning. */
  look: number
  awning: boolean
  /** Where its door and its shop window are along its face. */
  door: [number, number]
  glass: [number, number]
  windows: ShopWindow[]
}

const SHOP_WIDTHS = [3.4, 4.2, 4.8, 5.6] as const
/** How deep they are (tiles): only their roofs show of it. */
const SHOP_DEPTH = [1.7, 2.3] as const
const SHOP_HEIGHTS = [235, 260, 285, 315] as const
/** How many looks there are for shops (`SHOP_LOOKS`). */
export const SHOP_LOOK_COUNT = 6
/** The share of shops with a gap (an alley) after them, and how wide one is (tiles). */
const ALLEY = { share: 0.3, width: 0.8 } as const
/** The ground floor's top and the upstairs windows' bottom, in world pixels. */
export const SHOP_FLOOR = { sign: [128, 150], upstairs: 168 } as const

/**
 * Tiles back along the ground (south and west) a height of `px` world pixels covers on screen: it
 * stands that much over what's behind it.
 */
export const coverOf = (px: number) => px / TILE_HEIGHT

/**
 * The row of shops across the street, from far past one end of the store to far past the other,
 * each set back so that on screen its roof starts at `STREET.shops` (`coverOf`). The same for a
 * layout every time.
 */
export function planShops(layout: StoreLayout): Shop[] {
  const shops: Shop[] = []
  const line = layout.height + STREET.shops
  let x = -BEYOND - 4
  for (let i = 0; x < layout.width + BEYOND + 4; i++) {
    const width = SHOP_WIDTHS[Math.floor(hash2(i, 1) * SHOP_WIDTHS.length)]
    const height = SHOP_HEIGHTS[Math.floor(hash2(i, 2) * SHOP_HEIGHTS.length)]
    const north = line + coverOf(height)
    const depth = SHOP_DEPTH[0] + (SHOP_DEPTH[1] - SHOP_DEPTH[0]) * hash2(i, 3)
    const doorEast = hash2(i, 4) < 0.5
    const [x0, x1] = [x, x + width]
    // The door at one end, and the shop window beside it.
    const door: [number, number] = doorEast ? [x1 - 1.05, x1 - 0.45] : [x0 + 0.45, x0 + 1.05]
    const glass: [number, number] = doorEast
      ? [x0 + 0.35, door[0] - 0.3]
      : [door[1] + 0.3, x1 - 0.35]
    const windows: ShopWindow[] = [
      { x0: door[0] + 0.08, x1: door[1] - 0.08, z0: 14, z1: 108, upstairs: false },
      { x0: glass[0], x1: glass[1], z0: 26, z1: 112, upstairs: false },
    ]
    // Upstairs, two or three windows evenly along.
    const count = width > 4.5 ? 3 : 2
    const top = Math.min(height - 26, SHOP_FLOOR.upstairs + 58)
    for (let k = 0; k < count; k++) {
      const middle = x0 + (width * (k + 0.5)) / count
      windows.push({
        x0: middle - 0.3,
        x1: middle + 0.3,
        z0: SHOP_FLOOR.upstairs,
        z1: top,
        upstairs: true,
      })
    }
    shops.push({
      x0,
      x1,
      north,
      south: north + depth,
      height,
      look: Math.floor(hash2(i, 5) * SHOP_LOOK_COUNT),
      awning: hash2(i, 6) < 0.55,
      door,
      glass,
      windows,
    })
    x = x1 + (hash2(i, 8) < ALLEY.share ? ALLEY.width : 0)
  }
  return shops
}

/** How gloomy each weather is (0..1): some windows are lit all day on a dark one. */
export const GLOOM: Record<Weather, number> = {
  clear: 0,
  cloudy: 0.12,
  rain: 0.32,
  storm: 0.5,
  fog: 0.3,
  snow: 0.22,
  snowstorm: 0.45,
}

/** How far through the open day the light starts to go, and how dark it is by closing (0..1). */
const DUSK_FROM = 0.45
const DUSK_AT_CLOSING = 0.75

/**
 * How far into the evening the day is: 0 all morning, rising through the end of the open day and
 * after hours, 1 once the lights are out. From the day's state alone, so both screens agree.
 */
export function eveningOf(day: Pick<DayState, 'phase' | 'ticksLeft'>, config: Config): number {
  const through = (left: number | null, of: number) =>
    left === null ? 1 : Math.min(1, Math.max(0, 1 - left / Math.max(1, of)))
  switch (day.phase) {
    case 'beforeOpening':
      return 0
    case 'open': {
      const progress = through(day.ticksLeft, openTicks(config))
      return (Math.max(0, progress - DUSK_FROM) / (1 - DUSK_FROM)) * DUSK_AT_CLOSING
    }
    case 'afterHours': {
      const progress = through(day.ticksLeft, secondsToTicks(config.days.afterHoursSeconds, config))
      return DUSK_AT_CLOSING + (1 - DUSK_AT_CLOSING) * progress
    }
    default:
      return 1
  }
}

/** The share of windows that stay dark all evening (nobody in). */
const NEVER_LIT = 0.12

/**
 * How dark it must be (`eveningOf`, or the weather's `GLOOM`) before window `i` of the row lights,
 * on day `day` of the game with `seed`: each its own, so they light one by one, and differently
 * every day. Over 1 for one that stays dark.
 */
export function windowThreshold(i: number, seed: number, day: number): number {
  const luck = hash2(i * 1.618 + (seed % 9973) * 0.01, day * 0.731)
  if (luck < NEVER_LIT) return 2
  return 0.06 + 0.88 * ((luck - NEVER_LIT) / (1 - NEVER_LIT))
}

/** Whether a window with `threshold` is lit this `evening`, in this `weather`. */
export function windowLit(threshold: number, evening: number, weather: Weather): boolean {
  return Math.max(evening, GLOOM[weather]) >= threshold
}

/** How long a window takes to light up or go dark (ms). */
export const WINDOW_FADE_MS = 450

/** How lit a window is (0..1), `sinceMs` after it last switched (at once if `still`). */
export function windowGlow(lit: boolean, sinceMs: number, still: boolean): number {
  const done = still ? 1 : Math.min(1, Math.max(0, sinceMs / WINDOW_FADE_MS))
  return lit ? done : 1 - done
}
