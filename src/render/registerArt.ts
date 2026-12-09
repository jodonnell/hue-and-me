import type { Direction } from '@/src/sim'
import { TILE_WIDTH } from './iso'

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

/** A point in tiles (u east, v south) and pixels above the floor (z). */
export type Point3 = readonly [u: number, v: number, z: number]

export interface MonitorFace {
  kind: 'glass' | 'back' | 'side'
  points: readonly Point3[]
  /** Turned towards the camera (the others are hidden behind them). */
  visible: boolean
  /** Outward horizontal direction of the face, in tiles (length not normalized). */
  outward: { u: number; v: number }
}

/** Heights of the monitor's glass above the till: low at the cashier's edge, high at the back. */
export const REGISTER_MONITOR = { low: 12, high: 22 } as const

/**
 * The register monitor's faces, standing on the till at height `z`: a wedge whose glass slopes up
 * from the cashier's edge to the customers' edge, so the screen leans towards the cashier, with
 * an upright back towards the customers.
 */
export function registerMonitorFaces(layout: RegisterLayout, z: number): MonitorFace[] {
  const { low, high } = REGISTER_MONITOR
  const m = layout.monitor
  // The rectangle's corners: the two ends of the cashier's edge, then the matching two ends of
  // the customers' edge.
  const corners: Record<Direction, [number, number][]> = {
    north: [
      [m.u0, m.v0],
      [m.u1, m.v0],
      [m.u1, m.v1],
      [m.u0, m.v1],
    ],
    south: [
      [m.u0, m.v1],
      [m.u1, m.v1],
      [m.u1, m.v0],
      [m.u0, m.v0],
    ],
    west: [
      [m.u0, m.v0],
      [m.u0, m.v1],
      [m.u1, m.v1],
      [m.u1, m.v0],
    ],
    east: [
      [m.u1, m.v0],
      [m.u1, m.v1],
      [m.u0, m.v1],
      [m.u0, m.v0],
    ],
  }
  const [c0, c1, k1, k0] = corners[layout.operatorSide]
  const at = ([u, v]: [number, number], dz: number): Point3 => [u, v, z + dz]
  const faces: Pick<MonitorFace, 'kind' | 'points'>[] = [
    { kind: 'glass', points: [at(c0, low), at(c1, low), at(k1, high), at(k0, high)] },
    { kind: 'back', points: [at(k0, 0), at(k1, 0), at(k1, high), at(k0, high)] },
    { kind: 'side', points: [at(c0, 0), at(c1, 0), at(c1, low), at(c0, low)] },
    { kind: 'side', points: [at(c0, 0), at(k0, 0), at(k0, high), at(c0, low)] },
    { kind: 'side', points: [at(c1, 0), at(k1, 0), at(k1, high), at(c1, low)] },
  ]
  const all = faces.flatMap((f) => f.points)
  const centre: Point3 = [0, 1, 2].map(
    (i) => all.reduce((sum, p) => sum + p[i], 0) / all.length
  ) as unknown as Point3
  return faces.map((face) => {
    const n = outwardNormal(face.points, centre)
    return { ...face, visible: towardsCamera(n), outward: { u: n[0], v: n[1] } }
  })
}

/** The outward normal (as a plane gradient) of a flat face of a convex solid around `centre`. */
function outwardNormal(points: readonly Point3[], centre: Point3): Point3 {
  const [p0, p1, p2] = points
  const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]
  const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]
  const n: Point3 = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0],
  ]
  const out = [p0[0] - centre[0], p0[1] - centre[1], p0[2] - centre[2]]
  const sign = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? -1 : 1
  return [n[0] * sign, n[1] * sign, n[2] * sign]
}

/**
 * Whether a face with outward normal `n` is turned towards the camera. The camera looks from the
 * south-east and above: in (tiles, tiles, pixels) the direction back towards it is
 * (1, 1, TILE_WIDTH / 2), the direction `worldToScreen` flattens to a single point.
 */
function towardsCamera(n: Point3): boolean {
  return n[0] + n[1] + n[2] * (TILE_WIDTH / 2) > 1e-9
}
