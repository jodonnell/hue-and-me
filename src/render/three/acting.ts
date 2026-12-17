import type { Doing } from './doing'
import { rise } from './space'

/*
 * How the 3D people hold themselves: from the pose someone is in, and for how long, the turn of each
 * arm, the lean, the head and the face. `characters.ts` only applies it, over the walk and the
 * breathing. Poses blend into one another, and walking drops them at once. Pure, no three.js.
 *
 * A new pose is a name in `POSE_NAMES` and its entry in `POSES`; `&poses` in the address
 * (`poseLineUp.ts`) then shows it with the rest.
 */

/** Angles are in radians. */
export interface ArmStance {
  /** Raised forwards: 0 hangs down, a quarter turn points ahead, a half turn straight up. */
  forward: number
  /** Away from the body, to its own side. */
  out: number
  /** Its length, as a share of a relaxed arm's. */
  stretch: number
}

export type Side = 'left' | 'right'

export interface Stance {
  /** Their own left and right. */
  left: ArmStance
  right: ArmStance
  /** The hand holding a tool (the hammer), if any, and how far its handle is raised from level. */
  holding: Side | null
  toolPitch: number
  /** Forwards from the hips. */
  lean: number
  /** To their left, downwards, and towards their right shoulder. */
  headTurn: number
  headNod: number
  headTilt: number
  face: Face
}

/** Every face there is. (The moods' come with stage 3 of the characters plan.) */
export const FACES = ['smile', 'eyesShut'] as const
export type Face = (typeof FACES)[number]

/** How far arms hang out from the sides. */
const HANG = 0.12

/** Standing about with nothing to do. */
export function atRest(): Stance {
  return {
    left: { forward: 0, out: HANG, stretch: 1 },
    right: { forward: 0, out: HANG, stretch: 1 },
    holding: null,
    toolPitch: 0,
    lean: 0,
    headTurn: 0,
    headNod: 0,
    headTilt: 0,
    face: 'smile',
  }
}

/** Puts `stance` back to `atRest`, without making a new one each frame. */
export function setRest(stance: Stance): Stance {
  for (const arm of [stance.left, stance.right]) {
    arm.forward = 0
    arm.out = HANG
    arm.stretch = 1
  }
  stance.holding = null
  stance.toolPitch = stance.lean = stance.headTurn = stance.headNod = stance.headTilt = 0
  stance.face = 'smile'
  return stance
}

/** A point in someone's own space, in tiles: to their left, up from their feet, and ahead. */
export interface Place {
  x: number
  y: number
  z: number
}

/**
 * What a working pose goes by (`work.ts` works it out from the store): where the work is, in their
 * own space as they stand facing it.
 */
export interface Aim {
  /** The arm that does it. */
  side: Side
  /** Hammering: where the middle of the hammer's head is as it lands. Pouring: what the hand reaches for. */
  at: Place
  /** What they look at. */
  look: Place
  /** Hammering: how far the hammer is raised (0 on the lid, 1 at the top). Pouring: the flow, 0..1. */
  amount: number
  /** How much of the reach to make, 0..1: less keeps a hand clear of the paint (pouring). */
  reach: number
}

/** The joints the poses work out from, for `characters.ts` to build the people by. */
export const BODY = {
  /** Shoulders: tiles to each side, and world pixels up. */
  shoulder: { x: 0.215, z: 60 },
  /** Shoulder to the middle of the hand, hanging (world pixels). */
  armPx: 23.4,
  /** The middle of the head, up from the feet (world pixels). */
  headZ: 90,
} as const

/** The arm's length, and the shoulders' height, in tiles. */
const ARM = rise(BODY.armPx)
const SHOULDER_Y = rise(BODY.shoulder.z)
const HEAD_Y = rise(BODY.headZ)

/** A hammer: from where it's gripped to the middle of its head (tiles), as `hammer.ts` builds it. */
export const HAMMER_REACH = 0.36
/** In someone's hand it's held this much further down the handle, near its end. */
export const HAND_ON_HANDLE = 0.04
/** So from the hand to the middle of the head is this far. */
const HELD_REACH = HAMMER_REACH + HAND_ON_HANDLE

/** How someone swings a hammer. Angles in radians. */
export const SWING = {
  /**
   * Leaning in to the blow as it lands (more, up to `farLean`, for a lid further off than a
   * `comfortable` stretch of the arm reaches), and straightening this much as the hammer goes up.
   */
  lean: 0.24,
  farLean: 0.5,
  comfortable: 1.45,
  straighten: 0.12,
  /** How far the arm comes up between a blow and the top of the swing, and the wrist cocks back. */
  lift: 0.22,
  wrist: 0.65,
  /** The handle rises from the hand to the head at most this much as it lands. */
  tilt: 0.55,
  /** The most an arm stretches to reach the lid: any farther and the hammer stays on the bench. */
  stretch: 1.8,
} as const

/** How someone reaches up to a canister that's pouring. */
export const POUR = {
  /** Leaning in, from a trickle to the full flow. */
  lean: [0.04, 0.13],
  /** The arm's stretch, from a trickle to the full flow (never past what reaches). */
  stretch: [1.02, 1.3],
  /** How far below the canister a hand hovers at a trickle. */
  hover: 0.4,
} as const

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const sign = (side: Side) => (side === 'left' ? 1 : -1)

/** `place` (in their own space) as seen from their body, leant forwards by `lean`. */
function toBody(place: Place, lean: number, out: Place): Place {
  const c = Math.cos(lean)
  const s = Math.sin(lean)
  out.x = place.x
  out.y = place.y * c + place.z * s
  out.z = place.z * c - place.y * s
  return out
}

/** Points `arm` (from its shoulder, in the body's space) along (dx, dy, dz), of any length. */
function pointArm(arm: ArmStance, side: Side, dx: number, dy: number, dz: number): number {
  const length = Math.hypot(dx, dy, dz) || 1
  arm.out = sign(side) * Math.asin(clamp(dx / length, -1, 1))
  arm.forward = Math.atan2(dz, -dy)
  return length
}

/**
 * Where the middle of the hand of `arm` is, in the body's space (tiles; leaning goes round the
 * feet): the inverse of `pointArm`, as `characters.ts` turns arms.
 */
export function handOf(arm: Readonly<ArmStance>, side: Side, out: Place): Place {
  const turn = sign(side) * arm.out
  const length = ARM * arm.stretch
  out.x = sign(side) * BODY.shoulder.x + Math.sin(turn) * length
  out.y = SHOULDER_Y - Math.cos(turn) * Math.cos(arm.forward) * length
  out.z = Math.cos(turn) * Math.sin(arm.forward) * length
  return out
}

/** Turns the head, on a body leant by `lean`, to look at `look`. */
function lookAt(stance: Stance, look: Place): void {
  const ahead = Math.max(0.05, Math.hypot(look.x, look.z))
  stance.headTurn = clamp(Math.atan2(look.x, look.z), -0.9, 0.9)
  stance.headNod = clamp(Math.atan2(HEAD_Y - look.y, ahead) - stance.lean, -0.25, 0.6)
}

const at = { x: 0, y: 0, z: 0 }

/** How a hammer is held as it lands on `aim.at`, worked out by `gripAtBlow`. */
interface Blow {
  lean: number
  /** The handle's rise from the hand to the head, in the body's space. */
  pitch: number
  stretch: number
}

/** Steps of leaning further in, tried in turn for a lid far off. */
const LEAN_STEPS = 5

/**
 * Where the hand goes as a hammer lands on `aim.at`, in the body's space leant into the blow, and
 * the handle's rise from there to the head: in line with the arm, as far as `SWING.tilt` allows. They
 * lean further in for a lid a comfortable stretch doesn't reach.
 */
function gripAtBlow(aim: Readonly<Aim>, grip: Place, blow: Blow): Blow {
  for (let step = 0; step <= LEAN_STEPS; step++) {
    const lean = SWING.lean + ((SWING.farLean - SWING.lean) * step) / LEAN_STEPS
    const target = toBody(aim.at, lean, at)
    const shoulderX = sign(aim.side) * BODY.shoulder.x
    const ahead = Math.hypot(target.z, target.x - shoulderX)
    // (Measured in the body's space, where level is `lean` up from the world's.)
    const pitch = clamp(Math.atan2(target.y - SHOULDER_Y, ahead), lean, lean + SWING.tilt)
    grip.x = target.x
    grip.y = target.y - HELD_REACH * Math.sin(pitch)
    grip.z = target.z - HELD_REACH * Math.cos(pitch)
    blow.lean = lean
    blow.pitch = pitch
    blow.stretch = Math.hypot(grip.x - shoulderX, grip.y - SHOULDER_Y, grip.z) / ARM
    if (blow.stretch <= SWING.comfortable) break
  }
  return blow
}

const grip = { x: 0, y: 0, z: 0 }
const blow: Blow = { lean: 0, pitch: 0, stretch: 0 }

/** Whether a hammer swung by `aim.side`'s hand reaches `aim.at` (without stretching too far). */
export function hammerReaches(aim: Readonly<Aim>): boolean {
  return gripAtBlow(aim, grip, blow).stretch <= SWING.stretch
}

/**
 * Hammering: the hand brings the hammer down so its head lands on `aim.at` at `aim.amount` 0, with
 * a dip of the body, and lifts it with a cock of the wrist towards 1.
 */
function strikeHammer(stance: Stance, aim: Readonly<Aim>): void {
  const raise = clamp(aim.amount, 0, 1)
  const { lean, pitch, stretch } = gripAtBlow(aim, grip, blow)
  const arm = stance[aim.side]
  const shoulderX = sign(aim.side) * BODY.shoulder.x
  pointArm(arm, aim.side, grip.x - shoulderX, grip.y - SHOULDER_Y, grip.z)
  arm.stretch = Math.min(stretch, SWING.stretch)
  arm.forward += raise * SWING.lift
  stance.holding = aim.side
  stance.toolPitch = pitch + raise * SWING.wrist
  stance.lean = lean - raise * SWING.straighten
  // The other hand comes up a little, for balance.
  const other = stance[aim.side === 'left' ? 'right' : 'left']
  other.forward = 0.35
  other.out = 0.25
  lookAt(stance, aim.look)
}

const toward = { x: 0, y: 0, z: 0 }

/**
 * Pouring: a hand reaches up to the canister, hovering below it at a trickle and stretched out to it
 * at the full flow, and the head turns to the can and tips away from the arm.
 */
function strikePour(stance: Stance, aim: Readonly<Aim>): void {
  const flow = clamp(aim.amount, 0, 1)
  const reach = clamp(aim.reach, 0, 1)
  const mix = (range: readonly [number, number]) => range[0] + (range[1] - range[0]) * flow
  stance.lean = mix(POUR.lean) * reach
  const target = toBody(aim.at, stance.lean, toward)
  const arm = stance[aim.side]
  const shoulderX = sign(aim.side) * BODY.shoulder.x
  const length = pointArm(arm, aim.side, target.x - shoulderX, target.y - SHOULDER_Y, target.z)
  arm.forward -= POUR.hover * (1 - flow)
  arm.stretch = Math.max(1, Math.min(length / ARM, mix(POUR.stretch)))
  // Less of a reach: the arm stays nearer to hanging.
  arm.forward *= reach
  arm.out = HANG + (arm.out - HANG) * reach
  arm.stretch = 1 + (arm.stretch - 1) * reach
  lookAt(stance, aim.look)
  // A tip of the head, away from the arm that's up, more as the flow comes.
  stance.headTilt = sign(aim.side) * (0.14 + 0.14 * flow) * reach
}

interface Pose {
  /**
   * Changes `stance`, which comes at rest, to how the pose looks after `forMs`. A working pose goes
   * by `aim`, and without one stays at rest.
   */
  strike(stance: Stance, forMs: number, aim: Readonly<Aim> | null): void
  /** The moment of it shown when nothing may move. */
  stillMs: number
}

export const POSE_NAMES = ['rest', 'reach', 'armUp', 'lookRound', 'hammer', 'pour'] as const
export type PoseName = (typeof POSE_NAMES)[number]

/** One look round, to each side and back. */
const LOOK_MS = 3200

/**
 * All but `rest` are plain ones that only try out each part, and only `&poses` shows them: working
 * players' and customers' own come with stages 2 and 3 of the characters plan.
 */
export const POSES: Readonly<Record<PoseName, Pose>> = {
  rest: { strike: () => {}, stillMs: 0 },
  reach: {
    strike(stance) {
      stance.right.forward = 1.3
      stance.right.out = 0
      stance.right.stretch = 1.25
      stance.lean = 0.16
      stance.headNod = 0.18
    },
    stillMs: 0,
  },
  armUp: {
    strike(stance) {
      stance.left.forward = 2.8
      stance.left.out = 0.3
      stance.headTilt = 0.12
    },
    stillMs: 0,
  },
  lookRound: {
    strike(stance, forMs) {
      stance.headTurn = 0.6 * Math.sin((forMs / LOOK_MS) * Math.PI * 2)
    },
    stillMs: LOOK_MS / 4,
  },
  // (Their moment comes with the aim: still, it's the one `work.ts` holds.)
  hammer: {
    strike: (stance, _, aim) => aim && strikeHammer(stance, aim),
    stillMs: 0,
  },
  pour: {
    strike: (stance, _, aim) => aim && strikePour(stance, aim),
    stillMs: 0,
  },
}

/** The pose for each thing a player does (taking an order has none yet: 2.3 of the characters plan). */
export const WORK_POSES: Readonly<Record<Doing, PoseName>> = {
  nothing: 'rest',
  pouring: 'pour',
  hammering: 'hammer',
  takingOrder: 'rest',
}

/** How long one pose takes to turn into another. */
export const BLEND_MS = 120

/**
 * Sets `out` to `k` (0..1) of the way from one stance to another. The face, and the hand holding a
 * tool, change at once.
 */
export function mixStances(out: Stance, from: Stance, to: Stance, k: number): void {
  const part = (a: number, b: number) => (k >= 1 ? b : a + (b - a) * k)
  for (const side of ['left', 'right'] as const) {
    out[side].forward = part(from[side].forward, to[side].forward)
    out[side].out = part(from[side].out, to[side].out)
    out[side].stretch = part(from[side].stretch, to[side].stretch)
  }
  out.holding = to.holding
  out.toolPitch = part(from.toolPitch, to.toolPitch)
  out.lean = part(from.lean, to.lean)
  out.headTurn = part(from.headTurn, to.headTurn)
  out.headNod = part(from.headNod, to.headNod)
  out.headTilt = part(from.headTilt, to.headTilt)
  out.face = to.face
}

export interface ActingInput {
  pose: PoseName
  /** What a working pose goes by: without it, it's not struck. */
  aim?: Readonly<Aim> | null
  moving: boolean
  deltaMs: number
  still: boolean
}

export interface Actor {
  /** Moves on by a frame; returns how to stand (the same object each call, updated in place). */
  act(input: ActingInput): Readonly<Stance>
}

export function createActor(): Actor {
  const shown = atRest()
  /** How they stood when the pose last changed, and how the pose itself looks now. */
  const from = atRest()
  const to = atRest()
  let pose: PoseName = 'rest'
  let forMs = BLEND_MS

  return {
    act({ pose: asked, aim = null, moving, deltaMs, still }) {
      const wanted = moving ? 'rest' : asked
      if (wanted !== pose) {
        pose = wanted
        forMs = 0
        mixStances(from, shown, shown, 1)
      }
      forMs += Math.max(0, deltaMs)
      // Nobody waits for an animation: whoever walks is out of their pose at once.
      if (moving) forMs = Math.max(forMs, BLEND_MS)
      POSES[pose].strike(setRest(to), still ? POSES[pose].stillMs : forMs, aim)
      const k = still ? 1 : Math.min(1, forMs / BLEND_MS)
      mixStances(shown, from, to, k * k * (3 - 2 * k))
      return shown
    },
  }
}
