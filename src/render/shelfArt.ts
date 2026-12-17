import type { Direction } from '@/src/sim'
import { ART_HEIGHTS } from './artHeights'

/*
 * The completed-paint shelf's wooden frame: cans stand on its middle board (and, on a tall shelf, its
 * upper one). Pure geometry in tiles and pixels, so it can be tested without drawing.
 */

/** A box of the frame: a footprint in tiles, from `z0` up `h` pixels. */
export interface ShelfPart {
  u0: number
  v0: number
  u1: number
  v1: number
  z0: number
  h: number
}

/**
 * Board heights above the floor, in pixels (the middle one's top is `ART_HEIGHTS.shelfMiddle`).
 * A shelf of 2 slots has a top board over its cans; one upgraded to 4 (playtest) is taller: its
 * second tier's board (`upper`, top at `ART_HEIGHTS.shelfUpper`) holds the upper cans, under a cap.
 */
const SHELF_BOARDS = {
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
 * The frame's boxes for a `w`×`h` shelf. A shelf worked from the north is the low storage counter at
 * the back of the front desk: its cans stand on top, so it has no frame (an empty list). A `tall`
 * shelf (4 slots) has a second tier over the first.
 */
export function shelfParts(w: number, h: number, facing: Direction, tall = false): ShelfPart[] {
  if (facing === 'north') return []
  const post = (u: number, v: number): ShelfPart => ({
    u0: u,
    v0: v,
    u1: u + 0.1,
    v1: v + 0.1,
    z0: 0,
    h: tall ? TALL_POST_HEIGHT : POST_HEIGHT,
  })
  const board = (z0: number): ShelfPart => ({
    u0: 0.04,
    v0: 0.12,
    u1: w - 0.04,
    v1: h - 0.12,
    z0,
    h: BOARD,
  })
  if (tall) {
    return [
      post(0.04, 0.12),
      post(w - 0.14, 0.12),
      board(SHELF_BOARDS.bottom),
      board(SHELF_BOARDS.middle),
      board(SHELF_BOARDS.upper),
      board(SHELF_BOARDS.cap),
      post(0.04, h - 0.22),
      post(w - 0.14, h - 0.22),
    ]
  }
  return [
    post(0.04, 0.12),
    post(w - 0.14, 0.12),
    board(SHELF_BOARDS.bottom),
    board(SHELF_BOARDS.middle),
    board(SHELF_BOARDS.top),
    post(0.04, h - 0.22),
    post(w - 0.14, h - 0.22),
  ]
}
