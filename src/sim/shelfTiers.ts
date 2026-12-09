import { CONFIG, type Config } from './config'
import type { Station } from './types'

/*
 * Where the slots of a station sit (playtest: shelves of 2 slots, upgraded to 4). A completed-paint
 * shelf with more slots than a new one (`CONFIG.storage.startingSlots`) has a second tier on top:
 * its slots are in columns along its working side, the first `startingSlots` on the lower tier
 * (so an upgrade never moves the cans already on it) and the rest on the upper tier, each above
 * the lower slot in its column. Everything else has one row of slots.
 *
 * Players reach for slots along the working side (`reach`): a column's lower slot, then its upper
 * one, so every slot has a spot of its own on that side and the nearer column is the one in
 * front of the player. Shared by the sim (`interactionPoint`) and the renderer (where cans stand).
 */

/** Where one slot of a station sits. */
export interface SlotPlace {
  /** Its column along the working side (0 at the west or north end) of `columns`. */
  column: number
  columns: number
  /** 0 for the lower tier (or the only one), 1 for the upper tier of a two-tier shelf. */
  tier: number
  /** Its place in reach order along the working side (0 at the west or north end) of `slots`. */
  reach: number
}

/** True if the station is a shelf with a second tier (more slots than a new shelf). */
export function hasUpperTier(
  station: Readonly<Pick<Station, 'type' | 'slots'>>,
  config: Config = CONFIG
): boolean {
  return station.type === 'shelf' && station.slots > config.storage.startingSlots
}

/** Where `slot` of `station` sits (see the top of the file). */
export function slotPlace(
  station: Readonly<Pick<Station, 'type' | 'slots'>>,
  slot: number,
  config: Config = CONFIG
): SlotPlace {
  if (!hasUpperTier(station, config)) {
    return { column: slot, columns: Math.max(1, station.slots), tier: 0, reach: slot }
  }
  const columns = config.storage.startingSlots
  const tiers = Math.ceil(station.slots / columns)
  const column = slot % columns
  const tier = Math.floor(slot / columns)
  return { column, columns, tier, reach: column * tiers + tier }
}
