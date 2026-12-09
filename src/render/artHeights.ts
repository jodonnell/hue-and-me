/*
 * Heights of the placeholder art, in world pixels above the floor. Rendering only. Kept apart from
 * `placeholderArt.ts` (which loads PixiJS) so pure scene planning can place things on top of
 * stations, such as cans in slots, without importing Pixi.
 */
export const ART_HEIGHTS = {
  backWall: 128,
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

/**
 * Where the mixer's ingredient canisters stand on its top, in ingredient order: fractions of its
 * tile and each canister's height above the mixer's top, in world pixels. They stand in an arc
 * behind the can's spot in the middle; the ones further back stand taller, so every label shows
 * over a can in the mixer. Shared by the art and the poured paint.
 */
export const MIXER_CANISTERS: readonly { u: number; v: number; h: number }[] = [
  { angle: -225, h: 26 },
  { angle: -180, h: 37 },
  { angle: -135, h: 47 },
  { angle: -90, h: 37 },
  { angle: -45, h: 26 },
].map(({ angle, h }) => ({
  u: 0.5 + 0.3 * Math.cos((angle * Math.PI) / 180),
  v: 0.5 + 0.3 * Math.sin((angle * Math.PI) / 180),
  h,
}))
