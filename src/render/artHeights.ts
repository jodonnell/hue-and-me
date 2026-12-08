/*
 * Heights of the placeholder art, in world pixels above the floor. Rendering only. Kept apart from
 * `placeholderArt.ts` (which loads PixiJS) so pure scene planning can place things on top of
 * stations, such as cans in slots, without importing Pixi.
 */
export const ART_HEIGHTS = {
  backWall: 112,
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
  /** Supply crates with their stock on top. */
  supply: 60,
  disposalBin: 50,
  /** A paint can. */
  can: 30,
} as const
