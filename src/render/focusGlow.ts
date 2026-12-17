import type { Station } from '@/src/sim'

/*
 * How the station in the player's focus glows in 3D (characters 1.5), in place of the ring round it
 * on the floor: pure numbers, drawn by `three/focusGlow.ts`. Soft light in the focus colour lies on
 * the floor round the station and, against a back wall, on the wall behind it, fading out from its
 * outline. Both are under or behind everything on the station, so they never cover its gauges, cans
 * or paint; and they aren't lit by the room, so they show the same at noon, at dusk and in any
 * weather.
 */

/** The pulse's speed (radians per ms): the floor rings' (`floorMarks.ts`). */
const PULSE_SPEED = 0.006

/**
 * How far the glow reaches out from the station's outline (tiles), how wide a band next to it is
 * at full strength, and its corners' rounding.
 */
export const GLOW_REACH = 0.34
export const GLOW_BAND = 0.07
export const GLOW_ROUND = 0.12

/**
 * A patch of glow: a rounded rectangle (`half` either way from `middle`, in tiles) with the light
 * fading out over `GLOW_REACH` round it. On the floor `middle` is `[x, y]`; on a back wall it's
 * `[along, up]`, along the wall (`face` as in `DecorFace`: `south` is the north wall) and up from the
 * floor.
 */
export interface GlowPatch {
  on: 'floor' | 'south' | 'east'
  middle: readonly [number, number]
  half: readonly [number, number]
}

/**
 * Where the glow lies for `station`, `height` tiles tall: round its footprint on the floor, and on
 * each back wall it stands against (north at `y` 1, west at `x` 1), round its outline there.
 */
export function planGlow(station: Readonly<Station>, height: number): GlowPatch[] {
  const { x, y, width, height: depth } = station
  const patches: GlowPatch[] = [
    { on: 'floor', middle: [x + width / 2, y + depth / 2], half: [width / 2, depth / 2] },
  ]
  if (y === 1)
    patches.push({
      on: 'south',
      middle: [x + width / 2, height / 2],
      half: [width / 2, height / 2],
    })
  if (x === 1)
    patches.push({ on: 'east', middle: [y + depth / 2, height / 2], half: [depth / 2, height / 2] })
  return patches
}

/**
 * How strongly the glow shows at `nowMs` at the station's outline (0..1, fading to nothing at
 * `GLOW_REACH`): breathing gently with the old ring's pulse, or held at its strongest with reduced
 * motion. Under the station (seen between a shelf's legs) it's a share of that, `GLOW_UNDER`.
 */
export function glowStrength(nowMs: number, still: boolean): number {
  const pulse = still ? 1 : (Math.sin(nowMs * PULSE_SPEED) + 1) / 2
  return 0.72 + 0.2 * pulse
}
export const GLOW_UNDER = 0.3

/**
 * How much of the glow there is `out` tiles outside the outline (negative: inside it), as a share
 * of its strength: all of it in a band along the outline, then easing to nothing at `GLOW_REACH`.
 * (The shader works it out the same way.)
 */
export function glowFalloff(out: number): number {
  if (out <= 0) return GLOW_UNDER
  const left = Math.min(1, Math.max(0, 1 - (out - GLOW_BAND) / (GLOW_REACH - GLOW_BAND)))
  return left ** 1.5
}
