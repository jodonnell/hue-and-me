import type { Camera, ViewSize } from '../camera'

/*
 * The miniature look (a setting): the top and bottom of the screen go softly out of focus, as in a
 * close-up photo of a model. Pure, so it can be tested; `post.ts` does the blurring.
 */

/** The part of the screen that stays sharp, as shares of its height from the top. */
export interface SharpBand {
  top: number
  bottom: number
}

/** The blur reaches no further in than this, whoever is where. */
const WIDEST: SharpBand = { top: 0.24, bottom: 0.8 }
/** Kept sharp round whatever is in use (world pixels): heads and machines stand up, little hangs down. */
const ROOM = { above: 250, below: 70 } as const
/** Full strength at this many screen pixels per world pixel, none at the lower. */
const SCALE = { none: 0.35, full: 0.75 } as const

/** What stays sharp with players and stations at these heights on screen (CSS pixels). */
export function sharpBand(
  inUse: readonly number[],
  camera: Camera,
  { height }: ViewSize
): SharpBand {
  const highest = Math.min(...inUse) - ROOM.above * camera.scale
  const lowest = Math.max(...inUse) + ROOM.below * camera.scale
  return {
    top: Math.max(0, Math.min(WIDEST.top, highest / height)),
    bottom: Math.min(1, Math.max(WIDEST.bottom, lowest / height)),
  }
}

/** Moves the band towards where it should be, so it never jumps; at once from nothing. */
export function easeBand(now: SharpBand | null, next: SharpBand, deltaMs: number): SharpBand {
  if (!now) return next
  const share = 1 - Math.exp(-deltaMs / 350)
  return {
    top: now.top + (next.top - now.top) * share,
    bottom: now.bottom + (next.bottom - now.bottom) * share,
  }
}

/** How strong the blur is (0..1): less the further the view is zoomed out, when all is small. */
export function miniatureStrength(scale: number): number {
  return Math.min(1, Math.max(0, (scale - SCALE.none) / (SCALE.full - SCALE.none)))
}
