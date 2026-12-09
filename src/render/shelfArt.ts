import type { Direction } from '@/src/sim'
import { ART_HEIGHTS } from './artHeights'

/*
 * The completed-paint shelf's wooden frame, split in two images (6.1: "z-index screwy on
 * shelving, sometimes it shows through the shelve above it"). Cans stand on the middle board, so
 * they're drawn after the shelf's image; the top board and the front posts are in front of (or
 * above) them, so they go in a second image drawn after the cans (`IN_STATION_DEPTH.front`).
 * Pure geometry in tiles and pixels, so the split can be tested without drawing.
 */

/** A box of the frame: a footprint in tiles, from `z0` up `h` pixels. */
export interface ShelfPart {
  u0: number
  v0: number
  u1: number
  v1: number
  z0: number
  h: number
  /**
   * `back`: drawn with the shelf, under its cans; `middle`: a tall shelf's second-tier board, over
   * its lower cans and under its upper ones; `front`: drawn over its cans.
   */
  layer: 'back' | 'middle' | 'front'
}

/**
 * Board heights above the floor, in pixels (the middle one's top is `ART_HEIGHTS.shelfMiddle`).
 * A shelf of 2 slots has a top board over its cans; one upgraded to 4 (playtest) is taller: its
 * second tier's board (`upper`, top at `ART_HEIGHTS.shelfUpper`) holds the upper cans, under a cap.
 */
export const SHELF_BOARDS = {
  bottom: 0,
  middle: ART_HEIGHTS.shelfMiddle - 6,
  top: 88,
  upper: ART_HEIGHTS.shelfUpper - 6,
  cap: 150,
} as const
const BOARD = 6
const POST_HEIGHT = 94
const TALL_POST_HEIGHT = SHELF_BOARDS.cap + BOARD

/**
 * The frame's boxes for a `w`×`h` shelf, in drawing order within each layer (back to front). A
 * shelf worked from the north is the low storage counter at the back of the front desk: its cans
 * stand on top, so it has no frame (an empty list; the art draws the counter instead). A `tall`
 * shelf (4 slots) has a second tier: its board goes over the lower cans and under the upper ones
 * (`middle`), and a cap board and the front posts over all of them.
 */
export function shelfParts(w: number, h: number, facing: Direction, tall = false): ShelfPart[] {
  if (facing === 'north') return []
  const post = (u: number, v: number, layer: ShelfPart['layer']): ShelfPart => ({
    u0: u,
    v0: v,
    u1: u + 0.1,
    v1: v + 0.1,
    z0: 0,
    h: tall ? TALL_POST_HEIGHT : POST_HEIGHT,
    layer,
  })
  const board = (z0: number, layer: ShelfPart['layer']): ShelfPart => ({
    u0: 0.04,
    v0: 0.12,
    u1: w - 0.04,
    v1: h - 0.12,
    z0,
    h: BOARD,
    layer,
  })
  if (tall) {
    return [
      post(0.04, 0.12, 'back'),
      post(w - 0.14, 0.12, 'back'),
      board(SHELF_BOARDS.bottom, 'back'),
      board(SHELF_BOARDS.middle, 'back'),
      board(SHELF_BOARDS.upper, 'middle'),
      board(SHELF_BOARDS.cap, 'front'),
      post(0.04, h - 0.22, 'front'),
      post(w - 0.14, h - 0.22, 'front'),
    ]
  }
  return [
    post(0.04, 0.12, 'back'),
    post(w - 0.14, 0.12, 'back'),
    board(SHELF_BOARDS.bottom, 'back'),
    board(SHELF_BOARDS.middle, 'back'),
    // Over the cans: the top board above them and the posts on the camera's side of them.
    board(SHELF_BOARDS.top, 'front'),
    post(0.04, h - 0.22, 'front'),
    post(w - 0.14, h - 0.22, 'front'),
  ]
}
