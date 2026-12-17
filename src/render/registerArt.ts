import type { Direction } from '@/src/sim'

/*
 * Where the register's parts sit on its tile (6.1: "cash register is backwards"). The register is
 * worked from its `facing` side (behind the desk) and customers stand on the other side, so the
 * keypad and cash drawer are on the facing side and the monitor stands at the far edge with its
 * glass turned to the cashier; customers see its back, which carries a small price display.
 * Pure geometry in tiles (u east, v south, 0..1 across the tile), so it can be tested without
 * drawing.
 */

/** A rectangle on the floor plane, in tiles. */
export interface TileRect {
  u0: number
  v0: number
  u1: number
  v1: number
}

export interface RegisterLayout {
  /** The cashier's side: where the keypad, the drawer front and the monitor's glass face. */
  operatorSide: Direction
  /** The customers' side: the back of the monitor, with the price display. */
  customerSide: Direction
  /** The till body standing on the counter. */
  body: TileRect
  /** The monitor, at the customers' edge of the body. */
  monitor: TileRect
  /** Keypad key centres, at the cashier's edge of the body. */
  keys: readonly { u: number; v: number }[]
}

const OPPOSITE: Record<Direction, Direction> = {
  north: 'south',
  south: 'north',
  east: 'west',
  west: 'east',
}

/**
 * Maps a point given as `a` (0 at the cashier's edge, 1 at the customers') and `b` (across) to
 * tile coordinates, for a register worked from `facing`.
 */
function place(facing: Direction, a: number, b: number): { u: number; v: number } {
  switch (facing) {
    case 'north':
      return { u: b, v: a }
    case 'south':
      return { u: b, v: 1 - a }
    case 'west':
      return { u: a, v: b }
    case 'east':
      return { u: 1 - a, v: b }
  }
}

function rect(facing: Direction, a0: number, a1: number, b0: number, b1: number): TileRect {
  const p = place(facing, a0, b0)
  const q = place(facing, a1, b1)
  return {
    u0: Math.min(p.u, q.u),
    v0: Math.min(p.v, q.v),
    u1: Math.max(p.u, q.u),
    v1: Math.max(p.v, q.v),
  }
}

/** The register's parts for one worked from `facing`. */
export function registerLayout(facing: Direction): RegisterLayout {
  return {
    operatorSide: facing,
    customerSide: OPPOSITE[facing],
    body: rect(facing, 0.22, 0.78, 0.2, 0.8),
    monitor: rect(facing, 0.5, 0.74, 0.28, 0.72),
    keys: [
      [0.3, 0.36],
      [0.3, 0.5],
      [0.3, 0.64],
      [0.4, 0.43],
      [0.4, 0.57],
    ].map(([a, b]) => place(facing, a, b)),
  }
}

/** Heights of the monitor's glass above the till: low at the cashier's edge, high at the back. */
export const REGISTER_MONITOR = { low: 12, high: 22 } as const
