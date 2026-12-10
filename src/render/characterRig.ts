import type { CharacterView } from './artKeys'

/*
 * The characters are puppets (playtest: one stiff image that only bobbed didn't read as walking,
 * and a carried can floated by the hands). Each is drawn in parts (`art/characters.ts`): a
 * shadow, two legs, two arms, two hands, the torso and the head, each around its own joint, and
 * `characterViews.ts` puts them together every frame from the pose worked out here.
 *
 * Everything here is pure (no PixiJS), in character pixels: feet at (0, 0), y down, facing
 * down-right (the art's own direction; a character facing left is the same drawing mirrored).
 * Angles are in radians, clockwise on screen, like Pixi's `rotation`.
 */

export interface Point {
  x: number
  y: number
}

/** Where a figure's parts join, and their sizes, so its drawings and its poses agree. */
export interface Rig {
  /** The right hip (the left one is mirrored): the top of the leg, where it swings from. */
  hip: Point
  /** The right shoulder: the top of the arm, where it swings from. */
  shoulder: Point
  /** Shoulder to the middle of the hand, the arm hanging straight down. */
  armLength: number
  /** Where the head sits on the torso: its pivot when it nods. */
  neck: Point
}

export const PLAYER_RIG: Rig = {
  hip: { x: 8.5, y: -24 },
  shoulder: { x: 22, y: -53 },
  armLength: 25,
  neck: { x: 0, y: -62 },
}

export const CUSTOMER_RIG: Rig = {
  hip: { x: 8, y: -22 },
  shoulder: { x: 20.5, y: -49.5 },
  armLength: 23.5,
  neck: { x: 0, y: -58 },
}

/** Timings and sizes of the motion. Times in ms, sizes in character pixels. */
export const RIG_CONFIG = {
  /** One full stride (a step with each foot). */
  strideMs: 560,
  /** How far a leg swings either way, and how far each arm swings against it. */
  legSwing: 0.3,
  /**
   * The arms sway together (seen three-quarter on, opposite swings only splay them), and the one
   * coming forward foreshortens by `armReach`.
   */
  armSwing: 0.2,
  armReach: 0.1,
  /** How high the body rises over each planted foot, and how far it squashes as each lands. */
  bob: 3.2,
  squash: 0.045,
  /** A lifted foot comes this far off the floor. */
  footLift: 4,
  /** Leaning into the walk. */
  lean: 0.07,
  /** The head lags the body's bob by this share of a step, and tilts this far with the stride. */
  headLag: 0.18,
  headTilt: 0.05,
  /** Time to get into and out of a walk (the stride eases in and out over it). */
  blendMs: 110,
  /** Breathing while standing: one breath, and how far the torso swells with it. */
  breathMs: 2600,
  breath: 0.018,
  /** Picking up, putting down or turning round: a quick squash that springs back. */
  popMs: 220,
  popSquash: 0.1,
}

/** What a character holds: nothing, or a can or supply in front of them (or beyond, facing away). */
export type Carry = 'none' | 'front' | 'back'

/**
 * Where a carried thing stands (its base, in character pixels, unflipped), and whether it is
 * behind the body (facing away, it's held up ahead and shows past the shoulder) or in front.
 */
export function carryPoint(view: CharacterView): { dx: number; dy: number; behind: boolean } {
  return view === 'front' ? { dx: 4, dy: -20, behind: false } : { dx: 28, dy: -40, behind: true }
}

/** Half the width of a carried can or case, and the height the hands grip it at. */
export const HELD = { halfWidth: 20.5, gripHeight: 14 }

/** One limb's pose: its angle, how much of its length shows (foreshortened), and a lift. */
export interface LimbPose {
  angle: number
  reach: number
  lift: number
}

export interface RigPose {
  /** How far the whole body is raised (the bob). */
  bob: number
  /** The body's lean, about the feet. */
  lean: number
  /** The torso's height scale (squash and breath) and width scale (the opposite, to keep volume). */
  scaleY: number
  scaleX: number
  /** The head's extra rise (its lagging bob) and its tilt. */
  headRise: number
  headTilt: number
  /** Right leg, left leg; right arm, left arm (screen right in the unflipped drawing). */
  legs: [LimbPose, LimbPose]
  arms: [LimbPose, LimbPose]
  /** Where the hands are, from the arms. */
  hands: [Point, Point]
  /** Whether the arms come over the body (holding something in front) or hang behind its sides. */
  armsInFront: boolean
}

export interface RigInput {
  rig: Rig
  view: CharacterView
  carry: Carry
  /** How far into the walk, 0 (standing) to 1 (striding): see `stepBlend`. */
  walk: number
  /** Time spent walking, which sets where in the stride the legs are. */
  walkMs: number
  /** Any steady clock, for breathing. */
  timeMs: number
  /** Time since the last pick-up, put-down or turn (Infinity if long ago). */
  sinceChangeMs: number
}

/** The arm's angle and reach to put the hand at `target`, from the shoulder at `from`. */
export function reachFor(from: Point, target: Point, armLength: number): LimbPose {
  const dx = target.x - from.x
  const dy = target.y - from.y
  // A hanging arm points along +y; turning it by `angle` moves the hand to (-sin, cos) × length.
  const angle = Math.atan2(-dx, dy)
  const reach = Math.min(1, Math.max(0.45, Math.hypot(dx, dy) / armLength))
  return { angle, reach, lift: 0 }
}

/** Where an arm's hand is, from its shoulder, angle and reach. */
export function handAt(from: Point, arm: LimbPose, armLength: number): Point {
  const length = armLength * arm.reach
  return { x: from.x - Math.sin(arm.angle) * length, y: from.y + Math.cos(arm.angle) * length }
}

/** Eases `walk` towards 1 while moving and 0 while standing, over `RIG_CONFIG.blendMs`. */
export function stepBlend(walk: number, moving: boolean, deltaMs: number): number {
  const step = Math.max(0, deltaMs) / RIG_CONFIG.blendMs
  const next = moving ? walk + step : walk - step
  return Math.min(1, Math.max(0, next))
}

const smooth = (t: number) => t * t * (3 - 2 * t)

/** The whole pose for one frame. */
export function rigPose(input: RigInput): RigPose {
  const { rig, view, carry, walkMs, timeMs, sinceChangeMs } = input
  const c = RIG_CONFIG
  const walk = smooth(Math.min(1, Math.max(0, input.walk)))
  const phase = (walkMs / c.strideMs) * Math.PI * 2
  const swing = Math.sin(phase)
  // The legs are furthest apart as each foot lands (lowest, squashed) and pass each other as the
  // body goes over the planted foot (highest, stretched): twice a stride.
  const step = Math.abs(Math.cos(phase))
  const forward = Math.cos(phase)
  const lagged = Math.abs(Math.cos(phase - c.headLag * Math.PI))
  const breath = Math.sin((timeMs / c.breathMs) * Math.PI * 2) * (1 - walk)
  const pop = sinceChangeMs < c.popMs ? Math.sin((sinceChangeMs / c.popMs) * Math.PI) : 0

  const bob = step * c.bob * walk
  const scaleY = 1 + (step - 0.5) * c.squash * walk + breath * c.breath - pop * c.popSquash
  const scaleX = 1 + (1 - scaleY) * 0.6

  const legs: [LimbPose, LimbPose] = [
    // The leg swinging through comes off the floor.
    { angle: swing * c.legSwing * walk, reach: 1, lift: Math.max(0, forward) * c.footLift * walk },
    {
      angle: -swing * c.legSwing * walk,
      reach: 1,
      lift: Math.max(0, -forward) * c.footLift * walk,
    },
  ]

  const right = rig.shoulder
  const left = { x: -rig.shoulder.x, y: rig.shoulder.y }
  let arms: [LimbPose, LimbPose]
  if (carry === 'none') {
    // The arms sway with the stride and hang a touch out from the body; each foreshortens as it
    // comes forward, against its own side's leg.
    const sway = -swing * c.armSwing * walk
    arms = [
      { angle: sway - 0.04, reach: 1 - Math.max(0, -swing) * c.armReach * walk, lift: 0 },
      { angle: sway + 0.04, reach: 1 - Math.max(0, swing) * c.armReach * walk, lift: 0 },
    ]
  } else {
    const at = carryPoint(view)
    const gripY = at.dy - HELD.gripHeight
    arms =
      carry === 'front'
        ? [
            reachFor(right, { x: at.dx + HELD.halfWidth, y: gripY }, rig.armLength),
            reachFor(left, { x: at.dx - HELD.halfWidth, y: gripY }, rig.armLength),
          ]
        : [
            // Facing away: the near hand holds the can's side past the shoulder, the far one
            // reaches round in front of the body (mostly hidden by it).
            reachFor(right, { x: at.dx + HELD.halfWidth - 6, y: gripY + 4 }, rig.armLength),
            reachFor(left, { x: -4, y: gripY }, rig.armLength),
          ]
  }
  const hands: [Point, Point] = [
    handAt(right, arms[0], rig.armLength),
    handAt(left, arms[1], rig.armLength),
  ]
  return {
    bob,
    lean: c.lean * walk,
    scaleY,
    scaleX,
    headRise: lagged * c.bob * 0.35 * walk - pop * 2,
    headTilt: Math.sin(phase - c.headLag * Math.PI) * c.headTilt * walk,
    legs,
    arms,
    hands,
    armsInFront: carry === 'front',
  }
}
