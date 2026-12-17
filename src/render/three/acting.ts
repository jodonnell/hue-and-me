import type { Doing } from './doing'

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

export interface Stance {
  /** Their own left and right. */
  left: ArmStance
  right: ArmStance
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
    lean: 0,
    headTurn: 0,
    headNod: 0,
    headTilt: 0,
    face: 'smile',
  }
}

/** Puts `stance` back to `atRest`, without making a new one each frame. */
function setRest(stance: Stance): Stance {
  for (const arm of [stance.left, stance.right]) {
    arm.forward = 0
    arm.out = HANG
    arm.stretch = 1
  }
  stance.lean = stance.headTurn = stance.headNod = stance.headTilt = 0
  stance.face = 'smile'
  return stance
}

interface Pose {
  /** Changes `stance`, which comes at rest, to how the pose looks after `forMs`. */
  strike(stance: Stance, forMs: number): void
  /** The moment of it shown when nothing may move. */
  stillMs: number
}

export const POSE_NAMES = ['rest', 'reach', 'armUp', 'lookRound'] as const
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
}

/** The pose for each thing a player does: none has one yet (stage 2 of the characters plan). */
export const WORK_POSES: Readonly<Record<Doing, PoseName>> = {
  nothing: 'rest',
  pouring: 'rest',
  hammering: 'rest',
  takingOrder: 'rest',
}

/** How long one pose takes to turn into another. */
export const BLEND_MS = 120

/** Sets `out` to `k` (0..1) of the way from one stance to another. The face changes at once. */
export function mixStances(out: Stance, from: Stance, to: Stance, k: number): void {
  const part = (a: number, b: number) => (k >= 1 ? b : a + (b - a) * k)
  for (const side of ['left', 'right'] as const) {
    out[side].forward = part(from[side].forward, to[side].forward)
    out[side].out = part(from[side].out, to[side].out)
    out[side].stretch = part(from[side].stretch, to[side].stretch)
  }
  out.lean = part(from.lean, to.lean)
  out.headTurn = part(from.headTurn, to.headTurn)
  out.headNod = part(from.headNod, to.headNod)
  out.headTilt = part(from.headTilt, to.headTilt)
  out.face = to.face
}

export interface ActingInput {
  pose: PoseName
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
    act({ pose: asked, moving, deltaMs, still }) {
      const wanted = moving ? 'rest' : asked
      if (wanted !== pose) {
        pose = wanted
        forMs = 0
        mixStances(from, shown, shown, 1)
      }
      forMs += Math.max(0, deltaMs)
      // Nobody waits for an animation: whoever walks is out of their pose at once.
      if (moving) forMs = Math.max(forMs, BLEND_MS)
      POSES[pose].strike(setRest(to), still ? POSES[pose].stillMs : forMs)
      const k = still ? 1 : Math.min(1, forMs / BLEND_MS)
      mixStances(shown, from, to, k * k * (3 - 2 * k))
      return shown
    },
  }
}
