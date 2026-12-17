/*
 * Heights of the art, in world pixels above the floor. Rendering only. Kept apart from the
 * 3D models (`three/`) so pure scene planning can place things on top of stations, such as cans in
 * slots, without loading three.js.
 */
export const ART_HEIGHTS = {
  backWall: 158,
  frontWall: 22,
  counter: 46,
  /** The room kept over a character's feet, for what's drawn above them. */
  headroom: 132,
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
 * (`three/stations.ts`, `three/stock.ts`), the stock (`supplyStock.ts`), the can's spot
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

/**
 * The front of a mixer's cabinet as seen (its south side, or its east side for one lying along v),
 * `a` along its length from its west (or north) end: how far its ends and its front stand in from
 * its edges, the dark alcove in the middle, the control panel to the right of it, and the plinth.
 * Tiles along and across, world pixels up. Shared by the art (`three/stations.ts`) and the paint
 * dried down it (`three/drips.ts`), which keeps clear of the panel.
 */
export const MIXER_FRONT = {
  /** In from each end, and from the front edge. */
  end: 0.06,
  front: 0.1,
  /** The alcove: half its width either side of the middle, its bottom and top. */
  alcove: { half: 0.2, z0: 14, z1: 48 },
  /** The panel: from this far right of the middle to this far in from the end, bottom and top. */
  panel: { from: 0.34, end: 0.14, z0: 29, z1: 56 },
  /** The dark plinth under the cabinet. */
  plinth: 9,
  /**
   * The vents left of the alcove: from this far in from the end to this far left of the middle, and
   * `count` slots `step` apart, from `z0` up, each `h` high; `z1` is the top of the highest.
   */
  vents: { from: 0.26, to: 0.36, count: 4, z0: 18, step: 8, h: 3, z1: 18 + 3 * 8 + 3 },
} as const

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

/**
 * The base station (8.2): a cabinet the height of the mixer with a raised shelf along its back,
 * like the mixer's rack, holding three containers the same size, evenly spread so their levels
 * read at a glance: the water tank, the resin canister and the matting powder hopper (in panel
 * order, from the west or north end). The can stands in front of them. Heights in world pixels,
 * distances in tiles.
 */
export const BASE_RACK = {
  /** Top of the cabinet, where the can stands. */
  top: ART_HEIGHTS.mixer,
  /** Top of the shelf the containers stand on. */
  shelf: ART_HEIGHTS.mixer + 22,
  /** Radius of each container (the hopper is a square this wide). */
  radius: 0.115,
  /** The clear part of a container, where its level shows. */
  glass: 50,
  /** The cap (or the hopper's lid) on top, carrying the ingredient's symbol. */
  cap: 14,
  /** From the back edge to the row's centre line. */
  back: 0.26,
  /** Room left at each end of the row. */
  end: 0.06,
  /** Where the can stands across the station: this share of its depth from the back. */
  can: 0.68,
} as const

/** How many containers stand on the base station: water, resin and powder. */
export const BASE_TANKS = 3

/**
 * Where the base station's containers stand, in tiles from its north corner: evenly spread in a
 * row along its back as seen (the north edge, or the west edge for one turned to face east or
 * west), water first.
 */
export function baseTankSpots(
  width: number,
  height: number,
  facing: string
): { u: number; v: number }[] {
  const alongU = !(facing === 'east' || facing === 'west')
  const length = alongU ? width : height
  const step = (length - 2 * BASE_RACK.end) / BASE_TANKS
  return Array.from({ length: BASE_TANKS }, (_, i) => {
    const along = BASE_RACK.end + (i + 0.5) * step
    return alongU ? { u: along, v: BASE_RACK.back } : { u: BASE_RACK.back, v: along }
  })
}

/** Where the can stands on the base station, as shares of its width and height. */
export function baseCanSpot(facing: string): { u: number; v: number } {
  return facing === 'east' || facing === 'west'
    ? { u: BASE_RACK.can, v: 0.5 }
    : { u: 0.5, v: BASE_RACK.can }
}

/** The top of a base station container: where its liquid pours from. */
export const BASE_TANK_TOP = BASE_RACK.shelf + BASE_RACK.glass + BASE_RACK.cap

/** Where a can stands at a lid station, on the stack of lids: tiles from its north corner. */
export const LID_CAN = { u: 0.36, v: 0.44 } as const

/**
 * The shaker's dial in the 3D store: a round face on a post behind the can, turned square to the
 * camera, so it reads the same whichever way the machine faces and nobody working there covers it.
 * One for each can. Distances in tiles, heights in world pixels.
 */
export const SHAKER_DIAL = {
  /** From the can's middle towards the back corner, both ways. */
  back: 0.22,
  /** The face's middle above the floor, clear of the can and of most machines standing in front. */
  z: 146,
  /** The face, not counting the rim round it. */
  radius: 27 / 90.5,
  /** The top of its lamp, above the face's middle (world pixels): "Paused" stands on it. */
  top: 44,
} as const

/**
 * The lid station's row of bulbs in the 3D store: a board on two posts over the can, across the
 * screen, with the mallet and the focus arrow under it.
 */
export const LID_BOARD = {
  /** Its middle, in tiles from the station's north corner. */
  u: 0.42,
  v: 0.42,
  /** Its bottom edge, and how high it is. */
  z: 136,
  height: 20,
  /** Half its length. */
  half: 0.47,
} as const
