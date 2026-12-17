import type { CustomerMood } from '@/src/sim'

/*
 * The customers' faces in 3D: a mouth and brows for each mood, the shapes of the badges' faces
 * (`drawMoodFace`): a smile, a flat mouth, a wavy one and a frown. The brows are arched when happy,
 * level, worried (up in the middle), then steep down to the middle when angry, as on the badge. Bigger than life, so they read on small heads. Pure, no
 * three.js: `characters.ts` builds them as strokes on the head.
 */

/** Every mood, from the best. */
export const MOODS: readonly CustomerMood[] = ['happy', 'neutral', 'impatient', 'angry']

/**
 * A place on the face: [turn, up] in radians round the head's middle, `turn` to their own left
 * (so the face's right as you look at it) and `up` from level with it. The eyes are at turn ±0.3,
 * up -0.05, their tops at about up 0.1.
 */
export type FacePoint = readonly [number, number]

export interface MoodFace {
  /** The mouth, from their right corner to their left. */
  mouth: readonly FacePoint[]
  /** Their left brow, from the middle outwards; the right one is its mirror image. */
  brow: readonly FacePoint[]
}

/** How thick the strokes are (tiles): a mouth or a brow a pixel wide would be lost. */
export const STROKE = { mouth: 0.011, brow: 0.016 } as const

/** Points along a curve from `a` to `b`, pulled towards `pull`, `steps` pieces. */
export function curve(a: FacePoint, pull: FacePoint, b: FacePoint, steps = 6): FacePoint[] {
  const points: FacePoint[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const [p, q, r] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t]
    points.push([p * a[0] + q * pull[0] + r * b[0], p * a[1] + q * pull[1] + r * b[1]])
  }
  return points
}

/**
 * The mouth's middle and how wide half of it is, in radians: short, and up near the eyes, where the
 * staff's smile is. Wider or lower, seen three quarters on, it reads as a moustache.
 */
const MOUTH = { up: -0.25, half: 0.16 } as const

/** Brows: from the middle (`inner`) out (`outer`), in radians. */
const BROW = { inner: 0.15, outer: 0.44 } as const

const { up, half } = MOUTH
/** How far a wavy mouth goes up and down (radians, at the curves' pulls). */
const WOBBLE = 0.05

export const MOOD_FACES: Readonly<Record<CustomerMood, MoodFace>> = {
  // Corners up, the middle well down.
  happy: {
    mouth: curve([-half, up + 0.035], [0, up - 0.12], [half, up + 0.035]),
    brow: curve([BROW.inner, 0.2], [0.3, 0.31], [BROW.outer, 0.19], 4),
  },
  neutral: {
    mouth: [
      [-half * 0.85, up],
      [half * 0.85, up],
    ],
    brow: [
      [BROW.inner, 0.21],
      [BROW.outer, 0.21],
    ],
  },
  // Up, then down: a wobble, under worried brows, up in the middle (slanted down, they look angry).
  // A shallow one, a little narrower: deeper, seen three quarters on, it's a moustache.
  impatient: {
    mouth: [
      ...curve([-half * 0.9, up], [-half * 0.45, up + WOBBLE], [0, up], 4),
      ...curve([0, up], [half * 0.45, up - WOBBLE], [half * 0.9, up], 4).slice(1),
    ],
    brow: [
      [BROW.inner, 0.21],
      [BROW.outer, 0.17],
    ],
  },
  // Corners down, and brows steep down to the middle.
  angry: {
    mouth: curve([-half, up - 0.045], [0, up + 0.1], [half, up - 0.045]),
    brow: [
      [BROW.inner - 0.02, 0.12],
      [BROW.outer, 0.28],
    ],
  },
}
