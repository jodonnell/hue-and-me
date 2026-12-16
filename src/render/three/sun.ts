/*
 * Where the sun is over the day, for the 3D store: high and pale in the morning, sinking to a long
 * golden light by closing time, then a cool moon once the lights are out. Pure, no three.js.
 */

export interface Sun {
  /** How far light travels across the floor per tile it falls: east, and south (so north is -). */
  shift: { x: number; z: number }
  /** Linear-ish display colour, 0xRRGGBB. */
  color: number
  strength: number
}

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const MORNING = { x: 0.5, z: -0.8, rgb: [255, 240, 216], strength: 2.0 } as const
const EVENING = { x: 1.55, z: -1.2, rgb: [255, 148, 66], strength: 3.0 } as const

/** Steps the sun moves in, so shadows (and what's worked out from them) aren't always changing. */
const STEPS = 600

/** The sun `progress` (0..1) through the open day, always from the south-west. */
export function sunAt(progress: number): Sun {
  const t = Math.round(clamp(progress) * STEPS) / STEPS
  // Most of the colour comes in the last third.
  const gold = t ** 2.2
  const channel = (i: 0 | 1 | 2) => Math.round(lerp(MORNING.rgb[i], EVENING.rgb[i], gold))
  return {
    shift: { x: lerp(MORNING.x, EVENING.x, t), z: lerp(MORNING.z, EVENING.z, t) },
    color: (channel(0) << 16) | (channel(1) << 8) | channel(2),
    strength: lerp(MORNING.strength, EVENING.strength, gold),
  }
}

/** Moonlight once the lights are out. */
export const MOON: Sun = { shift: { x: 0.8, z: -1.1 }, color: 0x7fa2ff, strength: 1.1 }
