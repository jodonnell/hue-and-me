import { SEALED_STATES, type Can, type Config } from '@/src/sim'
import { canPaintColor } from './baseLook'
import { shade } from './palette'

/*
 * The dab of paint on a sealed can's lid (characters 1.4), as paint shops brush one on to show
 * what's inside: in the paint's own colour, with no words or codes. Pure: `three/cans.ts` draws it.
 */

/** The dab's colour: the whole can's (`canPaintColor`), on sealed cans only; otherwise `null`. */
export function dabColor(can: Readonly<Can>, config: Config): number | null {
  return SEALED_STATES.has(can.state) ? canPaintColor(can, config) : null
}

/**
 * The thin edge round a dab, a shade of its own colour, so a pale paint shows on the pale steel lid
 * and still reads as the colour it is.
 */
export function dabEdgeColor(color: number): number {
  return shade(color, 0.42)
}

/** How far the edge reaches round the dab (tiles). */
export const DAB_EDGE = 0.0075

/** Points round the outline, and the brush mark's length and width (tiles). */
const POINTS = 14
const LENGTH = 0.2
const WIDTH = 0.095

/**
 * The outline of one stroke of a brush, lying on the lid, in tiles from its middle (`u` east, `v`
 * south): a full, rounded start thinning to a tail, a little bent, drawn across the screen (from
 * the south-west to the north-east) so it shows its length. Inside the lid, within 0.11 of its middle.
 * `grow` makes it that much bigger all round (tiles): for its edge.
 */
export function dabOutline(grow = 0): [number, number][] {
  // Along the stroke, and across it.
  const along = [Math.SQRT1_2, -Math.SQRT1_2]
  const across = [Math.SQRT1_2, Math.SQRT1_2]
  const side = (t: number, sign: number): [number, number] => {
    const reach = (t - 0.5) * (LENGTH + 2 * grow)
    const bend = 0.018 * (1 - 4 * (t - 0.5) ** 2)
    const half = (WIDTH / 2) * Math.sin(Math.PI * t) ** 0.55 * (1 - 0.5 * t) + grow
    const off = bend + sign * half
    return [reach * along[0] + off * across[0], reach * along[1] + off * across[1]]
  }
  const points: [number, number][] = []
  for (let i = 0; i <= POINTS; i++) points.push(side(i / POINTS, 1))
  for (let i = POINTS - 1; i > 0; i--) points.push(side(i / POINTS, -1))
  return points
}
