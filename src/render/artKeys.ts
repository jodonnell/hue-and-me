import type { CanState, Direction, MachineKind, StationType, TileArea, TileZone } from '@/src/sim'

/** What a station is drawn as: its machine (an express shaker looks different), else its type. */
export type StationLook = StationType | MachineKind

/*
 * Names of every image the renderer draws. The atlas (`atlas.ts`) turns a key into a texture, so
 * placeholder art and a future sprite sheet only have to agree on these names.
 */

export type FloorKind =
  'employee' | 'customer' | 'queue' | 'equipment' | 'opening' | 'doorway' | 'entrance'

/** Apron colours; the lobby (1.5) lets each player pick one. */
export type CharacterLook = 'teal' | 'orange'

/** Which side of a character faces the viewer. */
export type CharacterView = 'front' | 'back'

/** What hangs on a back wall (see `storeDecor.ts`). */
export type DecorKind =
  'storeSign' | 'swatchPoster' | 'brandPoster' | 'primerPoster' | 'hangingPlant' | 'lamp' | 'window'

/**
 * Which tall back wall a wall tile belongs to: the north row (its face looks south), the west
 * column (its face looks east), or the corner where they meet. The art is a thin wall standing at
 * the floor's edge of its tile, so it needs to know which edge.
 */
export type WallRun = 'north' | 'west' | 'corner'

/** Which way a wall decoration faces: south (on the north wall) or east (on the west wall). */
export type DecorFace = 'south' | 'east'

/** Whether the front door's sign says open or closed. */
export type DoorSign = 'open' | 'closed'

export type ArtKey =
  /** A floor tile, in one of `FLOOR_VARIANTS` variants (see `floorVariant`). */
  | `floor/${FloorKind}/${number}`
  | `wall/back/${WallRun}`
  | 'wall/front'
  /** A low front wall with a potted plant standing on it (beside the front door). */
  | 'wall/front/plant'
  | 'door/warehouse'
  /** The locked warehouse door in a low (cut-away) wall. */
  | 'door/warehouseLow'
  | `station/${StationLook}/${number}x${number}/${Direction}`
  /**
   * The part of a station drawn over the cans it holds (6.1: a storage shelf's top board and
   * front posts), anchored like the station's own image.
   */
  | `stationFront/${StationLook}/${number}x${number}/${Direction}`
  | `player/${CharacterLook}/${CharacterView}`
  /** A customer: one of `CONFIG.customers.looks` placeholder looks, no apron. */
  | `customer/${number}/${CharacterView}`
  | `can/${CanState}`
  /** A poster or sign flat on a back wall's inside face. */
  | `decor/${DecorKind}/${DecorFace}`
  /** One sliding glass leaf of the front door; the west one carries the open/closed sign. */
  | `door/front/${DoorSign | 'plain'}`

/** How many variants each floor comes in, so the boards and tiles don't repeat every tile. */
export const FLOOR_VARIANTS = 4

/**
 * The variant of the floor tile at (x, y): it steps by one along each row, so a variant always
 * knows its west neighbour's (one less) and boards carry on across the join; rows are offset.
 */
export function floorVariant(x: number, y: number): number {
  return (((x + y) % FLOOR_VARIANTS) + FLOOR_VARIANTS) % FLOOR_VARIANTS
}

export function floorKind(zone: TileZone, area: TileArea, entrance: boolean): FloorKind {
  if (entrance) return 'entrance'
  if (area === 'queue') return 'queue'
  if (area === 'equipment') return 'equipment'
  if (area === 'employeeOpening') return 'opening'
  if (area === 'doorway') return 'doorway'
  return zone === 'customer' ? 'customer' : 'employee'
}

export function stationKey(station: {
  type: StationType
  machine?: MachineKind | null
  width: number
  height: number
  facing: Direction
}): ArtKey {
  const look = station.machine ?? station.type
  return `station/${look}/${station.width}x${station.height}/${station.facing}`
}

export function playerKey(look: CharacterLook, view: CharacterView): ArtKey {
  return `player/${look}/${view}`
}

export function customerKey(look: number, view: CharacterView): ArtKey {
  return `customer/${look}/${view}`
}

/** A can's image shows its production state (the Store spec: cans reflect their state). */
export function canKey(can: { state: CanState }): ArtKey {
  return `can/${can.state}`
}

/**
 * The image drawn over a station's cans (see `ArtKey`), or `null` for a station with nothing in
 * front of them: only storage shelves with a frame (not the low one worked from the north).
 */
export function stationFrontKey(station: {
  type: StationType
  machine?: MachineKind | null
  width: number
  height: number
  facing: Direction
}): ArtKey | null {
  if (station.type !== 'shelf' || station.facing === 'north') return null
  const look = station.machine ?? station.type
  return `stationFront/${look}/${station.width}x${station.height}/${station.facing}`
}

/**
 * Parses a station key (or, with `front`, a station front key) back into its parts, or `null`
 * if it isn't one.
 */
export function parseStationKey(
  key: string,
  front = false
): { type: StationLook; width: number; height: number; facing: Direction } | null {
  const pattern = front
    ? /^stationFront\/([a-zA-Z]+)\/(\d+)x(\d+)\/(north|south|east|west)$/
    : /^station\/([a-zA-Z]+)\/(\d+)x(\d+)\/(north|south|east|west)$/
  const match = pattern.exec(key)
  if (!match) return null
  return {
    type: match[1] as StationLook,
    width: Number(match[2]),
    height: Number(match[3]),
    facing: match[4] as Direction,
  }
}
