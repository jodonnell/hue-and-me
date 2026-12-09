/*
 * Heights of the placeholder art, in world pixels above the floor. Rendering only. Kept apart from
 * `placeholderArt.ts` (which loads PixiJS) so pure scene planning can place things on top of
 * stations, such as cans in slots, without importing Pixi.
 */
export const ART_HEIGHTS = {
  backWall: 158,
  frontWall: 22,
  counter: 46,
  /** Top of a character's name label above its feet. */
  nameLabel: 132,
  /** Bottom of the mood badge above a customer's feet (clear of their head). */
  customerBadge: 116,
  /** Tops of the station bodies cans stand on. */
  mixer: 66,
  shaker: 60,
  /** The clamp plate on top of the shaker. */
  shakerClamp: 70,
  /** The stack of lids on the lid station's bench. */
  lidStack: 54,
  /** The middle board of the shelf. */
  shelfMiddle: 52,
  /** The second tier's board of a shelf upgraded to 4 slots (playtest). */
  shelfUpper: 112,
  /** Supply crates with their stock on top. */
  supply: 60,
  /** The top of a supply crate, where its cans or tubs stand (6.5). */
  supplyCrate: 30,
  disposalBin: 50,
  /** A paint can. */
  can: 30,
} as const

/**
 * The mixer's canister rack (playtest: "the color things need to be more spread out, evenly sized
 * and distinctive so it's easier to tell at a glance their levels"). The mixer is two tiles long;
 * its canisters stand in one row along the back of its top as seen (the north edge, or the west
 * edge for a mixer turned along v), on a raised shelf so a can in the mixer never hides their
 * levels, and the can stands in front of them. Every canister is the same size, and the row is
 * spread evenly over the mixer's length, laid out to take up to `slots` of them (only the
 * unlocked ingredients show). Heights are in world pixels; distances in tiles. Shared by the art
 * (`placeholderArt.ts`, `supplyArt.ts`), the stock (`supplyStock.ts`), the can's spot
 * (`scene.ts`) and the poured paint (`effects.ts`).
 */
export const MIXER_RACK = {
  /** Most canisters the row is laid out for: this many fit without touching. */
  slots: 8,
  /** Radius of every canister. */
  radius: 0.095,
  /** Top of the rack's shelf the canisters stand on, above the floor. */
  shelf: ART_HEIGHTS.mixer + 22,
  /** The clear part of a canister, where its paint shows. */
  glass: 50,
  /** The cap in the ingredient's colour on top, with its symbol. */
  cap: 14,
  /** From the back edge to the row's centre line. */
  back: 0.26,
  /** Room left at each end of the row. */
  end: 0.12,
  /** Where the can stands across the mixer: this share of its depth from the back. */
  can: 0.66,
} as const

/**
 * Where `count` canisters stand on a mixer of `width` × `height` tiles, in tiles from its north
 * corner (`u` east, `v` south): evenly spread along its length, in the row at its back (see
 * `MIXER_RACK`), in order from the west (or north) end.
 */
export function mixerCanisterSpots(
  count: number,
  width: number,
  height: number
): { u: number; v: number }[] {
  const alongU = width >= height
  const length = alongU ? width : height
  const step = (length - 2 * MIXER_RACK.end) / Math.max(1, count)
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const along = MIXER_RACK.end + (i + 0.5) * step
    return alongU ? { u: along, v: MIXER_RACK.back } : { u: MIXER_RACK.back, v: along }
  })
}

/** Where the can stands on a mixer, as shares of its width and height (in front of the rack). */
export function mixerCanSpot(width: number, height: number): { u: number; v: number } {
  return width >= height ? { u: 0.5, v: MIXER_RACK.can } : { u: MIXER_RACK.can, v: 0.5 }
}

/** The top of a mixer canister's cap, above the floor: where its paint pours from. */
export const MIXER_CANISTER_TOP = MIXER_RACK.shelf + MIXER_RACK.glass + MIXER_RACK.cap

/**
 * A warehouse case shelf (6.5): the heights of its two boards' bottoms and their thickness, in
 * world pixels; the cases on a level stand on its board's top.
 */
export const WAREHOUSE_SHELF = { boards: [0, 44], board: 6, post: 86 } as const

/** The cartridge rack's boards (as `WAREHOUSE_SHELF`); cartridges stand on their tops. */
export const CARTRIDGE_RACK = { boards: [4, 50], board: 5, post: 92 } as const
