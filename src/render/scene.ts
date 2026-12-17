import {
  focusActs,
  slotPlace,
  tileAt,
  type Focus,
  type Station,
  type StationType,
  type StoreLayout,
} from '@/src/sim'
import { ART_HEIGHTS, BASE_RACK, baseCanSpot, mixerCanSpot } from './artHeights'

/*
 * Where things go in the store, worked out from the layout alone, so it can be tested without WebGL.
 */

/** Back walls (north row, west column) are drawn tall; the rest are low so the store shows. */
export function isBackWall(x: number, y: number): boolean {
  return x === 0 || y === 0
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
  lidStation: { z: ART_HEIGHTS.lidStack, u: 0.36, v: 0.44 },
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

/** Where each slot of every completed-paint shelf is, to mark the spots cans go. */
export function shelfSlotSpots(layout: Pick<StoreLayout, 'stations'>): WorldSpot[] {
  return layout.stations
    .filter((s) => s.type === 'shelf')
    .flatMap((station) =>
      Array.from({ length: station.slots }, (_, slot) => slotSpot(station, slot))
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
