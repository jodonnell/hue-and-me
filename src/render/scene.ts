import { carryPoint } from './characterRig'
import {
  focusActs,
  slotPlace,
  tileAt,
  type Focus,
  type Station,
  type StationType,
  type StoreLayout,
} from '@/src/sim'
import {
  ART_HEIGHTS,
  BASE_RACK,
  LID_CAN,
  SHAKER_DIAL,
  baseCanSpot,
  mixerCanSpot,
} from './artHeights'
import {
  customerKey,
  floorKind,
  floorVariant,
  playerKey,
  stationFrontKey,
  stationMidKey,
  stationKey,
  type ArtKey,
  type CharacterLook,
  type CharacterView,
  type WallRun,
} from './artKeys'
import type { Footprint } from './depth'

/*
 * Pure scene planning: which image goes where for a store layout. The Pixi side (`gameView.ts`)
 * only turns these plans into sprites, so what gets drawn can be unit-tested without WebGL.
 */

/** A floor tile image, drawn under everything else. `x`, `y` is the tile. */
export interface FloorPlan {
  key: ArtKey
  x: number
  y: number
}

/**
 * A solid, depth-sorted object (wall tile, door, station). Its image is anchored at the
 * footprint's north corner (`footprint.minX`, `footprint.minY`).
 */
export interface ObjectPlan {
  id: string
  key: ArtKey
  footprint: Footprint
}

/** Back walls (north row, west column) are drawn tall; the rest are low so the store shows. */
export function isBackWall(x: number, y: number): boolean {
  return x === 0 || y === 0
}

/** Which back wall a back wall tile is part of (see `WallRun`). */
export function backWallRun(x: number, y: number): WallRun {
  if (x === 0 && y === 0) return 'corner'
  return y === 0 ? 'north' : 'west'
}

/**
 * Whether a low wall tile has a potted plant on it: two tiles either side of a front doorway, with
 * wall between it and the door.
 */
export function ledgePlant(layout: StoreLayout, x: number, y: number): boolean {
  if (isBackWall(x, y)) return false
  return [-1, 1].some(
    (side) =>
      tileAt(layout, x + side, y)?.kind === 'wall' &&
      tileAt(layout, x + 2 * side, y)?.kind === 'entrance'
  )
}

/**
 * The outer edges of the building's floor slab, shown below floor level like the base of a model
 * (the Store spec's miniature diorama): the south and east sides of every tile of the building
 * with nothing south or east of it. `face` says which side.
 */
export function planSlabEdges(
  layout: StoreLayout
): { face: 'south' | 'east'; x: number; y: number }[] {
  const built = (x: number, y: number) => {
    const kind = tileAt(layout, x, y)?.kind
    return kind !== undefined && kind !== 'void'
  }
  const edges: { face: 'south' | 'east'; x: number; y: number }[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (!built(x, y)) continue
      if (!built(x, y + 1)) edges.push({ face: 'south', x, y })
      if (!built(x + 1, y)) edges.push({ face: 'east', x, y })
    }
  }
  return edges
}

export function planFloor(layout: StoreLayout): FloorPlan[] {
  const result: FloorPlan[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      if (!tile || (tile.kind !== 'floor' && tile.kind !== 'entrance')) continue
      result.push({
        key: `floor/${floorKind(tile.zone, tile.area, tile.kind === 'entrance')}/${floorVariant(x, y)}`,
        x,
        y,
      })
    }
  }
  return result
}

/** Walls, the warehouse door and every station, in no particular order. */
export function planObjects(layout: StoreLayout): ObjectPlan[] {
  const result: ObjectPlan[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      const footprint = { minX: x, minY: y, maxX: x + 1, maxY: y + 1 }
      if (tile?.kind === 'wall') {
        const key: ArtKey = isBackWall(x, y)
          ? `wall/back/${backWallRun(x, y)}`
          : ledgePlant(layout, x, y)
            ? 'wall/front/plant'
            : 'wall/front'
        result.push({ id: `wall-${x}-${y}`, key, footprint })
      } else if (tile?.kind === 'warehouseDoor') {
        const key = isBackWall(x, y) ? 'door/warehouse' : 'door/warehouseLow'
        result.push({ id: `door-${x}-${y}`, key, footprint })
      }
    }
  }
  for (const station of layout.stations) {
    result.push({
      id: `station-${station.id}`,
      key: stationKey(station),
      footprint: {
        minX: station.x,
        minY: station.y,
        maxX: station.x + station.width,
        maxY: station.y + station.height,
      },
    })
  }
  return result
}

/**
 * The images drawn over the cans a station holds (`stationFrontKey`: a storage shelf's top board
 * and front posts), one per station that has one, anchored like the station's own image.
 */
export function planStationFronts(layout: StoreLayout): { stationId: string; key: ArtKey }[] {
  return layout.stations.flatMap((station) => {
    const key = stationFrontKey(station)
    return key ? [{ stationId: station.id, key }] : []
  })
}

/**
 * The images drawn between a station's lower and upper cans (`stationMidKey`: a tall shelf's
 * second-tier board), one per station that has one, anchored like the station's own image.
 */
export function planStationMiddles(layout: StoreLayout): { stationId: string; key: ArtKey }[] {
  return layout.stations.flatMap((station) => {
    const key = stationMidKey(station)
    return key ? [{ stationId: station.id, key }] : []
  })
}

/**
 * How to show a character facing world direction (`facingX`, `facingY`): its back when it walks
 * up the screen, and mirrored when it walks left. The art faces down and to the right.
 */
export function playerPose(
  look: CharacterLook,
  facingX: number,
  facingY: number
): { key: ArtKey; view: CharacterView; flip: boolean } {
  const screenX = facingX - facingY
  const screenY = facingX + facingY
  const view: CharacterView = screenY < 0 ? 'back' : 'front'
  return { key: playerKey(look, view), view, flip: screenX < 0 }
}

/** How to show a customer walking in world direction (`facingX`, `facingY`), as `playerPose`. */
export function customerPose(
  look: number,
  facingX: number,
  facingY: number
): { key: ArtKey; view: CharacterView; flip: boolean } {
  const { view, flip } = playerPose('teal', facingX, facingY)
  return { key: customerKey(look, view), view, flip }
}

/** A player's depth footprint, in tiles, from its centre and the collision half size. */
export function playerFootprint(x: number, y: number, halfSizeTiles: number): Footprint {
  return {
    minX: x - halfSizeTiles,
    minY: y - halfSizeTiles,
    maxX: x + halfSizeTiles,
    maxY: y + halfSizeTiles,
  }
}

/** A point on or above the floor: `x`, `y` in tiles, `z` in world pixels above the floor. */
export interface WorldSpot {
  x: number
  y: number
  z: number
}

/**
 * Where a can stands on each station type: the surface height and, for single-slot machines, the
 * spot on top (fractions of the footprint; default its middle).
 */
const CAN_SPOTS: Partial<Record<StationType, { z: number; u?: number; v?: number }>> = {
  frontCounter: { z: ART_HEIGHTS.counter },
  pickupArea: { z: ART_HEIGHTS.counter },
  shelf: { z: ART_HEIGHTS.shelfMiddle },
  mixer: { z: ART_HEIGHTS.mixer },
  baseStation: { z: BASE_RACK.top },
  lidStation: { z: ART_HEIGHTS.lidStack, ...LID_CAN },
  shaker: { z: ART_HEIGHTS.shakerClamp },
}

/** Top of each station's art, for things drawn above stations without slots. */
const STATION_TOPS: Partial<Record<StationType, number>> = {
  canSupply: ART_HEIGHTS.supply,
  disposalBin: ART_HEIGHTS.disposalBin,
}

/**
 * Where the can in a station's slot stands (or, with `slot` null, the top middle of the station).
 * Slots are spread evenly along the station's working side, slot 0 at the west (or north) end,
 * in the same order as the sim's `interactionPoint`. A shelf with a second tier (playtest: 4
 * slots, `slotPlace`) has its slots in columns: the first two on the middle board, the others
 * above them on the upper board, so upgrading a shelf never moves the cans already on it (the
 * desk's storage counter just spreads its slots along its top, in reach order).
 */
export function slotSpot(station: Readonly<Station>, slot: number | null): WorldSpot {
  const spot = CAN_SPOTS[station.type]
  // A shelf worked from the north is the storage counter at the back of the front desk.
  const low = station.type === 'shelf' && station.facing === 'north'
  const z = low
    ? ART_HEIGHTS.counter
    : (spot?.z ?? STATION_TOPS[station.type] ?? ART_HEIGHTS.counter)
  // A mixer's can stands in front of its canister rack (playtest: two tiles long).
  // 8.2: the base station's can stands in front of its containers.
  const mixer =
    station.type === 'mixer'
      ? mixerCanSpot(station.width, station.height)
      : station.type === 'baseStation'
        ? baseCanSpot(station.facing)
        : null
  let u = mixer?.u ?? spot?.u ?? 0.5
  let v = mixer?.v ?? spot?.v ?? 0.5
  let lift = z
  if (slot !== null && station.slots > 1) {
    const place = slotPlace(station, slot)
    const along = low ? (place.reach + 0.5) / station.slots : (place.column + 0.5) / place.columns
    if (station.facing === 'north' || station.facing === 'south') u = along
    else v = along
    if (!low && place.tier > 0) lift = ART_HEIGHTS.shelfUpper
  }
  return { x: station.x + u * station.width, y: station.y + v * station.height, z: lift }
}

/** The middle of the dial for a shaker's slot in the 3D store (`SHAKER_DIAL`). */
export function dialSpot(station: Readonly<Station>, slot: number): WorldSpot {
  const can = slotSpot(station, slot)
  return { x: can.x - SHAKER_DIAL.back, y: can.y - SHAKER_DIAL.back, z: SHAKER_DIAL.z }
}

/**
 * Which tier a slot's can stands on: 1 on a tall shelf's upper board, otherwise 0 (the desk's
 * storage counter has one row however many slots it has).
 */
export function slotTier(station: Readonly<Station>, slot: number): number {
  if (station.type !== 'shelf' || station.facing === 'north') return 0
  return slotPlace(station, slot).tier
}

/**
 * Where each slot of every completed-paint shelf is, to mark the spots cans go, and its tier (1:
 * on a tall shelf's upper board, marked over that board).
 */
export function shelfSlotSpots(
  layout: Pick<StoreLayout, 'stations'>
): { stationId: string; slot: number; tier: number; spot: WorldSpot }[] {
  return layout.stations
    .filter((s) => s.type === 'shelf')
    .flatMap((station) =>
      Array.from({ length: station.slots }, (_, slot) => ({
        stationId: station.id,
        slot,
        tier: slotTier(station, slot),
        spot: slotSpot(station, slot),
      }))
    )
}

/**
 * The focus the world marks with an outline, a brightened station and an arrow (6.1): only one
 * where Interact would do something (the sim's `focusActs`), so the arrow never points at a slot,
 * machine or customer that would refuse what the player holds. A focus that only says why not
 * gets no mark; the HUD shows its reason.
 */
export function markedFocus<F extends Readonly<Focus>>(focus: F | null): F | null {
  return focusActs(focus) ? focus : null
}

/** Pixels above a slot's can spot where the focus marker floats. */
export const FOCUS_MARKER_LIFT = ART_HEIGHTS.can + 26
/**
 * How far over a built dial's lamp the focus marker's tip is (world pixels): as far as over a can,
 * which leaves room for the dial's "Paused" tag in between.
 */
const OVER_DIAL_TAG = FOCUS_MARKER_LIFT - ART_HEIGHTS.can
/**
 * How far over a lid station's can the marker's tip is with its board of bulbs built (world
 * pixels): low enough that the marker, bobbing, stays under the board.
 */
const UNDER_LID_BOARD = ART_HEIGHTS.can + 10
/** The focus marker's height and how far it bobs (world pixels: `focusViews.ts`). */
export const FOCUS_MARKER_SIZE = { height: 30, bob: 6 } as const

/**
 * Where the focus marker's tip goes for a station's slot (`null`: its first): over the can. With
 * the gauges built into the 3D machines (`built`), clear of them, so the seconds and bulbs show:
 * over a shaker's dial (which stands right above its can on screen, at every facing), and under a
 * lid station's board.
 */
export function focusMarkerSpot(
  station: Readonly<Station>,
  slot: number | null,
  built: boolean
): WorldSpot {
  if (built && station.type === 'shaker') {
    const dial = dialSpot(station, slot ?? 0)
    return { ...dial, z: dial.z + SHAKER_DIAL.top + OVER_DIAL_TAG }
  }
  const spot = slotSpot(station, slot)
  const lift = built && station.type === 'lidStation' ? UNDER_LID_BOARD : FOCUS_MARKER_LIFT
  return { ...spot, z: spot.z + lift }
}

/**
 * Where a carried can is drawn relative to the character's feet, in world pixels, and whether
 * it is behind the body (when the character faces away, the can shows past the shoulder), standing
 * still: `characterViews.ts` adds the walk's bob.
 */
export function carriedCanOffset(
  view: CharacterView,
  flip: boolean
): { dx: number; dy: number; behind: boolean } {
  const at = carryPoint(view)
  return { ...at, dx: (flip ? -1 : 1) * at.dx }
}
