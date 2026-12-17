import type { CustomerMood, Medal } from '@/src/sim'
import type { Doing } from './doing'
import { MOODS } from './faces'
import { HOLD, rise } from './space'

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

/** A leg, which hangs from its hip. */
export interface LegStance {
  /** Swung forwards from the hip (radians). */
  forward: number
  /** How far the whole leg is raised, its foot off the floor (tiles). */
  lift: number
}

export interface Stance {
  /** Their own left and right. */
  left: ArmStance
  right: ArmStance
  /** The hand holding a tool (the hammer), if any, and how far its handle is raised from level. */
  holding: Side | null
  toolPitch: number
  /** Forwards from the hips. */
  lean: number
  /** Their own legs. */
  legs: { left: LegStance; right: LegStance }
  /**
   * The hips moved over to their left (tiles), with the feet kept where they stand: weight on one
   * leg. And the body leaning to their right from the hips (radians), against it.
   */
  shift: number
  roll: number
  /** The whole body off the floor (tiles): a hop. */
  rise: number
  /** Pressed down and wider, 0 as they stand: landing from a hop, a stamp, a flinch's hunch. */
  squash: number
  /**
   * How much of a walk's stepping shows, 1 all of it: none while both feet are off the floor in a
   * hop, or one is up for a stamp.
   */
  stride: number
  /** To their left, downwards, and towards their right shoulder. */
  headTurn: number
  headNod: number
  headTilt: number
  face: Face
}

/**
 * Every face there is, as eyes go. A customer's mouth and brows go by their mood instead
 * (`faces.ts`, `FigureInput.mood`); the staff always smile.
 */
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
    legs: { left: { forward: 0, lift: 0 }, right: { forward: 0, lift: 0 } },
    shift: 0,
    roll: 0,
    rise: 0,
    squash: 0,
    stride: 1,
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
  for (const leg of [stance.legs.left, stance.legs.right]) leg.forward = leg.lift = 0
  stance.holding = null
  stance.toolPitch = stance.lean = stance.headTurn = stance.headNod = stance.headTilt = 0
  stance.shift = stance.roll = stance.rise = stance.squash = 0
  stance.stride = 1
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
  /**
   * Hammering: how far the hammer is raised (0 on the lid, 1 at the top). Pouring: the flow, 0..1.
   * Cheering: how many jumps.
   */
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
export function toBody(place: Place, lean: number, out: Place): Place {
  const c = Math.cos(lean)
  const s = Math.sin(lean)
  out.x = place.x
  out.y = place.y * c + place.z * s
  out.z = place.z * c - place.y * s
  return out
}

/** `place` (in their body, leant forwards by `lean`) in their own space: the inverse of `toBody`. */
export function fromBody(place: Place, lean: number, out: Place): Place {
  const c = Math.cos(lean)
  const s = Math.sin(lean)
  out.x = place.x
  out.y = place.y * c - place.z * s
  out.z = place.y * s + place.z * c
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

/** Turns the head, on a body leant by `stance.lean`, `k` of the way to look at `look`. */
function lookAt(stance: Stance, look: Place, k = 1): void {
  const ahead = Math.max(0.05, Math.hypot(look.x, look.z))
  const turn = clamp(Math.atan2(look.x, look.z), -0.9, 0.9)
  const nod = clamp(Math.atan2(HEAD_Y - look.y, ahead) - stance.lean, -0.25, 0.6)
  stance.headTurn += (turn - stance.headTurn) * k
  stance.headNod += (nod - stance.headNod) * k
}

/** Eases 0..1 in and out, flat beyond. */
const smooth = (k: number) => {
  const t = clamp(k, 0, 1)
  return t * t * (3 - 2 * t)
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

/** Taking an order at the register: a hand tapping at its keys, and a nod as the order comes. */
export const ORDER = {
  /** One tap: down on a key, up and down again. */
  tapMs: 170,
  /** How far a hand lifts between taps (world pixels). */
  lift: 6,
  /** Leaning in to the keys. */
  lean: 0.06,
  /** The most the arm stretches to reach them. */
  stretch: 1.6,
  /** How far the head goes down in the nod. */
  nod: 0.36,
} as const

/** The nod as an order is revealed, from the first dip to the head back up. */
export const NOD_MS = 560

/** A hand to `aim.at`, lifted `lift` (tiles) over it, `reach` (0..1) of the way from hanging. */
function handTo(stance: Stance, aim: Readonly<Aim>, lift: number, reach: number): void {
  const target = toBody(aim.at, stance.lean, toward)
  const arm = stance[aim.side]
  const shoulderX = sign(aim.side) * BODY.shoulder.x
  const length = pointArm(
    arm,
    aim.side,
    target.x - shoulderX,
    target.y + lift - SHOULDER_Y,
    target.z
  )
  arm.stretch = clamp(length / ARM, 0.85, ORDER.stretch)
  arm.forward *= reach
  arm.out = HANG + (arm.out - HANG) * reach
  arm.stretch = 1 + (arm.stretch - 1) * reach
}

/** Taking an order: facing the customer, a hand taps at the register's keys. */
function strikeTap(stance: Stance, forMs: number, aim: Readonly<Aim>): void {
  const up = 0.5 - 0.5 * Math.cos((forMs / ORDER.tapMs) * Math.PI * 2)
  stance.lean = ORDER.lean
  handTo(stance, aim, rise(ORDER.lift) * up, 1)
  lookAt(stance, aim.look)
}

/** How far down a nod has the head, `t` (0..1) of the way through: one dip, and a small one after. */
export function nodDepth(t: number): number {
  if (!(t > 0 && t < 1)) return 0
  return t < 0.55 ? Math.sin((t / 0.55) * Math.PI) : 0.3 * Math.sin(((t - 0.55) / 0.45) * Math.PI)
}

/** The nod: the head dips as the hand comes up off the keys. */
function strikeNod(stance: Stance, forMs: number, aim: Readonly<Aim>): void {
  const t = clamp(forMs / NOD_MS, 0, 1)
  const reach = 1 - smooth((t - 0.25) / 0.75)
  stance.lean = ORDER.lean * reach
  handTo(stance, aim, 0, reach)
  lookAt(stance, aim.look)
  stance.headNod += ORDER.nod * nodDepth(t)
}

/** One look round, to their left, then their right, and back. */
const LOOK = { ms: 2800, turn: 0.62, chinUp: 0.06 } as const

/** How far round the head is, `t` (0..1) of the way through a look round: -1 their right, 1 left. */
export function lookRoundTurn(t: number): number {
  if (t <= 0 || t >= 1) return 0
  if (t < 0.22) return smooth(t / 0.22)
  if (t < 0.4) return 1
  if (t < 0.62) return 1 - 2 * smooth((t - 0.4) / 0.22)
  if (t < 0.8) return -1
  return -1 + smooth((t - 0.8) / 0.2)
}

/** Wiping hands on the apron: both in front of it, rubbing across each other. */
export const WIPE = {
  ms: 1700,
  strokes: 3,
  /** The hands: apart either side of the middle, how far each rubs, how high (world pixels), how far ahead. */
  apart: 0.075,
  rub: 0.06,
  z: 36,
  ahead: 0.26,
  /** Looking down at them, and leaning over a little. */
  look: 0.3,
  lean: 0.05,
} as const

/** How much of a wipe is shown, `t` (0..1) of the way through: in, rubbing, and out again. */
export function wipeShare(t: number): number {
  return smooth(t / 0.2) * smooth((1 - t) / 0.2)
}

const hands = atRest()

function strikeWipe(stance: Stance, forMs: number): void {
  const t = clamp(forMs / WIPE.ms, 0, 1)
  const k = wipeShare(t)
  if (k === 0) return
  const rub = Math.sin(t * Math.PI * 2 * WIPE.strokes) * WIPE.rub
  stance.lean = WIPE.lean * k
  stance.headNod = WIPE.look * k
  for (const side of SIDES) {
    // Each hand rubs the other way.
    const x = sign(side) * WIPE.apart + (side === 'left' ? rub : -rub)
    at.x = x
    at.y = rise(WIPE.z)
    at.z = WIPE.ahead
    const target = toBody(at, stance.lean, toward)
    const shoulderX = sign(side) * BODY.shoulder.x
    const arm = hands[side]
    arm.stretch = pointArm(arm, side, target.x - shoulderX, target.y - SHOULDER_Y, target.z) / ARM
    const mine = stance[side]
    mine.forward += (arm.forward - mine.forward) * k
    mine.out += (arm.out - mine.out) * k
    mine.stretch += (arm.stretch - mine.stretch) * k
  }
}

const SIDES = ['left', 'right'] as const

/** `x` wrapped into 0..`m`, below 0 too. */
const wrap = (x: number, m: number) => ((x % m) + m) % m

/**
 * Customers waiting (3.2 of the characters plan), each mood its own way of standing about, over and
 * over: happy ones look round the store with their hands behind their back, neutral ones shift their
 * weight from leg to leg, impatient ones tap a foot with their hands on their hips and check their
 * watch, angry ones lean in with their arms crossed and shake their head. Each mood shows in the
 * body from any side, from behind too. Their moments come from `waitingMs` (`liveliness.ts`), so a
 * queue never moves in step. Times in ms, angles in radians, places in tiles (heights in world
 * pixels).
 */
export const WAIT = {
  /** One mood turns into the next this slowly: it's a feeling coming on, not a jump. */
  blendMs: 700,
  happy: {
    /** A look one way and the other, after a while looking ahead. */
    cycleMs: 9000,
    aheadMs: 2600,
    turn: 0.62,
    chinUp: 0.08,
    /** Rocking on their heels a little. */
    rockMs: 2600,
    rock: 0.035,
    /** The hands behind the back: either side of the middle, how high, how far behind. */
    hands: { x: 0.09, z: 38, back: 0.25 },
  },
  neutral: {
    /** Weight on one leg, then the other, moving over in `moveMs`. */
    cycleMs: 8400,
    moveMs: 900,
    shift: 0.04,
    /** The body leaning against the hips, for each tile they move over. */
    roll: 1.6,
    headTilt: 0.05,
  },
  impatient: {
    /** One tap of the foot: up and down in the first `downShare` of it, then flat. */
    tapMs: 400,
    downShare: 0.55,
    lift: 0.03,
    foot: 0.22,
    /** Hands on the hips: the arms out and bent back short. */
    hips: { out: 0.36, forward: -0.12, stretch: 0.82 },
    /** A look at the watch on the left wrist, once a while, held up in front. */
    watchEveryMs: 5600,
    watchMs: 1700,
    watch: { x: 0.01, z: 58, ahead: 0.26 },
    watchNod: 0.34,
    watchTurn: 0.22,
  },
  angry: {
    lean: 0.15,
    /** Chin down, glaring. */
    nod: 0.1,
    /** The arms crossed: hands in front of the chest, the left over the right. */
    arms: { across: 0.03, z: [45, 40], ahead: [0.27, 0.24] },
    /** A shake of the head now and then: three goes, dying away. */
    shakeEveryMs: 4700,
    shakeMs: 750,
    shake: 0.2,
  },
} as const

/** How far round a happy customer's head is, `ms` in: -1 their right, 1 their left. */
export function lookAbout(ms: number): number {
  const { cycleMs, aheadMs } = WAIT.happy
  return lookRoundTurn((wrap(ms, cycleMs) - aheadMs) / (cycleMs - aheadMs))
}

/** Which leg a neutral customer stands on, `ms` in: 1 their left, -1 their right, between as they move over. */
export function weightSide(ms: number): number {
  const { cycleMs, moveMs } = WAIT.neutral
  const at = wrap(ms, cycleMs)
  const half = cycleMs / 2
  const over =
    at < half
      ? smooth((at - (half - moveMs)) / moveMs)
      : 1 - smooth((at - (cycleMs - moveMs)) / moveMs)
  return 1 - 2 * over
}

/** How high an impatient customer's tapping foot is, `ms` in, 0..1: 0 on the floor. */
export function footTap(ms: number): number {
  const { tapMs, downShare } = WAIT.impatient
  const t = wrap(ms, tapMs) / tapMs / downShare
  return t < 1 ? Math.sin(t * Math.PI) ** 2 : 0
}

/** How far up an impatient customer's watch is, `ms` in, 0..1: up, held, and down again. */
export function watchCheck(ms: number): number {
  const { watchEveryMs, watchMs } = WAIT.impatient
  const t = (wrap(ms, watchEveryMs) - (watchEveryMs - watchMs)) / watchMs
  if (!(t > 0 && t < 1)) return 0
  return smooth(t / 0.25) * smooth((1 - t) / 0.25)
}

/** How far an angry customer's head is turned in a shake, `ms` in, -1..1. */
export function headShake(ms: number): number {
  const { shakeEveryMs, shakeMs } = WAIT.angry
  const t = (wrap(ms, shakeEveryMs) - (shakeEveryMs - shakeMs)) / shakeMs
  if (!(t > 0 && t < 1)) return 0
  return Math.sin(t * Math.PI * 6) * (1 - t)
}

/** Points `arm` at a place in the body's space (tiles, the height in world pixels). */
function armAt(arm: ArmStance, side: Side, x: number, z: number, ahead: number): void {
  const shoulderX = sign(side) * BODY.shoulder.x
  arm.stretch = pointArm(arm, side, x - shoulderX, rise(z) - SHOULDER_Y, ahead) / ARM
}

function strikeHappy(stance: Stance, ms: number): void {
  const { turn, chinUp, rockMs, rock, hands } = WAIT.happy
  for (const side of SIDES) armAt(stance[side], side, sign(side) * hands.x, hands.z, -hands.back)
  const look = lookAbout(ms)
  stance.headTurn = turn * look
  stance.headNod = -chinUp * (0.5 + 0.5 * Math.abs(look))
  stance.lean = rock * Math.sin((ms / rockMs) * Math.PI * 2)
}

function strikeNeutral(stance: Stance, ms: number): void {
  const { shift, roll, headTilt } = WAIT.neutral
  const side = weightSide(ms)
  stance.shift = shift * side
  stance.roll = roll * stance.shift
  stance.headTilt = -headTilt * side
  // The arm on the side they lean to hangs a little out.
  stance.left.out = HANG + 0.05 * Math.max(0, -side)
  stance.right.out = HANG + 0.05 * Math.max(0, side)
}

const watchArm: ArmStance = { forward: 0, out: 0, stretch: 1 }

function strikeImpatient(stance: Stance, ms: number): void {
  const { lift, foot, hips, watch, watchNod, watchTurn } = WAIT.impatient
  for (const side of SIDES) {
    stance[side].out = hips.out
    stance[side].forward = hips.forward
    stance[side].stretch = hips.stretch
  }
  const tap = stance.legs.right
  tap.forward = foot
  tap.lift = lift * footTap(ms)
  const k = watchCheck(ms)
  if (k > 0) {
    armAt(watchArm, 'left', watch.x, watch.z, watch.ahead)
    const arm = stance.left
    arm.forward += (watchArm.forward - arm.forward) * k
    arm.out += (watchArm.out - arm.out) * k
    arm.stretch += (watchArm.stretch - arm.stretch) * k
    stance.headNod = watchNod * k
    stance.headTurn = watchTurn * k
  }
}

function strikeAngry(stance: Stance, ms: number): void {
  const { lean, nod, arms, shake } = WAIT.angry
  stance.lean = lean
  SIDES.forEach((side, i) =>
    armAt(stance[side], side, -sign(side) * arms.across, arms.z[i], arms.ahead[i])
  )
  stance.headNod = nod
  stance.headTurn = shake * headShake(ms)
}

/**
 * A customer ordering (3.3 of the characters plan), while a player takes it (`Customer.ordering`):
 * facing the register, an arm out pointing past it towards the paint, with a jab as they say which,
 * looking where they point and then back at whoever's taking it, as that player taps the keys.
 */
export const ORDERING = {
  /** The pointing arm, straight. */
  stretch: 1.08,
  /** A jab of it, once in `jabMs`: as long as two of the player's taps. */
  jab: 0.12,
  jabMs: 340,
  lean: 0.05,
  /** Looking where they point for this long, then turning back to the player over `turnMs`. */
  lookMs: 160,
  turnMs: 140,
  /** The other hand comes up a little, open. */
  other: { forward: 0.3, out: 0.22 },
} as const

/** Pointing at `aim.at` with `aim.side`'s arm, then looking at `aim.look`. */
function strikeOrder(stance: Stance, forMs: number, aim: Readonly<Aim>): void {
  const { stretch, jab, jabMs, lean, lookMs, turnMs, other } = ORDERING
  stance.lean = lean
  const target = toBody(aim.at, lean, toward)
  const arm = stance[aim.side]
  const shoulderX = sign(aim.side) * BODY.shoulder.x
  pointArm(arm, aim.side, target.x - shoulderX, target.y - SHOULDER_Y, target.z)
  arm.stretch = stretch
  arm.forward += jab * (0.5 - 0.5 * Math.cos((forMs / jabMs) * Math.PI * 2))
  const open = stance[aim.side === 'left' ? 'right' : 'left']
  open.forward = other.forward
  open.out = other.out
  lookAt(stance, aim.at)
  lookAt(stance, aim.look, smooth((forMs - lookMs) / turnMs))
}

/**
 * The hop of a customer just served (3.4): down, up off the floor with an arm raised, down again with
 * a bend, then off. It plays over the walk out (`Pose.overWalk`), which the sim starts at once: in the
 * air the steps stop, so it reads as a skip. Shares of `ms`; the height in world pixels.
 */
export const HOP = {
  ms: 900,
  crouchEnd: 0.13,
  airEnd: 0.47,
  landEnd: 0.62,
  height: 11,
  crouch: 0.1,
  land: 0.09,
  /** The raised arm: up by `armUp`, down again from `armDown`. */
  arm: { forward: 2.9, out: 0.3, stretch: 1.05 },
  armUp: 0.14,
  armDown: 0.72,
  /** The legs in the air, one forward and one back, and the chin up. */
  tuck: 0.32,
  chinUp: 0.16,
} as const

/** Where a hop is: off the floor 0..1, squashed, stepping 0..1, and the arm up 0..1. */
export interface HopMoment {
  lift: number
  squash: number
  stride: number
  arm: number
}

/** A hop `t` (0..1) of the way through, written into `out`. */
export function hopAt(t: number, out: HopMoment): HopMoment {
  const { crouchEnd, airEnd, landEnd, crouch, land, armUp, armDown } = HOP
  out.lift = out.squash = out.arm = 0
  out.stride = 1
  if (!(t > 0 && t < 1)) return out
  if (t < crouchEnd) out.squash = crouch * Math.sin((t / crouchEnd) * Math.PI)
  else if (t < airEnd) out.lift = Math.sin(((t - crouchEnd) / (airEnd - crouchEnd)) * Math.PI)
  else if (t < landEnd) out.squash = land * Math.sin(((t - airEnd) / (landEnd - airEnd)) * Math.PI)
  // The steps stop as they go up, and come back as they land.
  out.stride = 1 - smooth(t / crouchEnd) * (1 - smooth((t - airEnd) / (landEnd - airEnd)))
  out.arm = smooth(t / armUp) * (1 - smooth((t - armDown) / (1 - armDown)))
  return out
}

const hop: HopMoment = { lift: 0, squash: 0, stride: 1, arm: 0 }

function strikeHop(stance: Stance, forMs: number, side: Side): void {
  const t = forMs / HOP.ms
  if (!(t > 0 && t < 1)) return
  hopAt(t, hop)
  stance.rise = rise(HOP.height) * hop.lift
  stance.squash = hop.squash
  stance.stride = hop.stride
  const arm = stance[side]
  arm.forward = HOP.arm.forward * hop.arm
  arm.out = HANG + (HOP.arm.out - HANG) * hop.arm
  arm.stretch = 1 + (HOP.arm.stretch - 1) * hop.arm
  stance.legs.left.forward = HOP.tuck * hop.lift
  stance.legs.right.forward = -HOP.tuck * hop.lift
  stance.headNod = -HOP.chinUp * hop.arm
  stance.headTilt = sign(side) * 0.1 * hop.arm
}

/**
 * The stamp of a customer who gave up (3.5): a leg up and brought down hard, fists down at the sides
 * and the head dropping, as they set off out (`Pose.overWalk`). The steps stop until the foot comes
 * down. Shares of `ms`; the foot's lift in tiles.
 */
export const STAMP = {
  ms: 650,
  /** The foot up by `upEnd`, down by `downEnd`, then the jolt dies away by `settleEnd`. */
  upEnd: 0.27,
  downEnd: 0.35,
  settleEnd: 0.7,
  knee: 0.62,
  lift: 0.075,
  /** At the jolt: pressed down, the head dropped, leaning in. */
  squash: 0.12,
  /** Added to the walk's own head-down (`GAITS.stomp.nod`): together about a third of a right angle. */
  nod: 0.3,
  lean: 0.12,
  /** Arms straight down at the sides, a little back: fists. */
  fists: { forward: -0.16, out: 0.06 },
} as const

/** Where a stamp is: the foot up 0..1, the jolt 0..1, stepping 0..1, and the stiff body 0..1. */
export interface StampMoment {
  foot: number
  jolt: number
  stride: number
  body: number
}

/** A stamp `t` (0..1) of the way through, written into `out`. */
export function stampAt(t: number, out: StampMoment): StampMoment {
  const { upEnd, downEnd, settleEnd } = STAMP
  out.foot = out.jolt = out.body = 0
  out.stride = 1
  if (!(t > 0 && t < 1)) return out
  out.foot = t < upEnd ? smooth(t / upEnd) : Math.max(0, 1 - ((t - upEnd) / (downEnd - upEnd)) ** 2)
  out.jolt = t < downEnd || t >= settleEnd ? 0 : (1 - (t - downEnd) / (settleEnd - downEnd)) ** 2
  out.stride = t < downEnd ? 0 : smooth((t - downEnd) / (settleEnd - downEnd))
  out.body = smooth(t / 0.15) * (1 - smooth((t - settleEnd) / (1 - settleEnd)))
  return out
}

const stamp: StampMoment = { foot: 0, jolt: 0, stride: 1, body: 0 }

function strikeStamp(stance: Stance, forMs: number, side: Side): void {
  const t = forMs / STAMP.ms
  if (!(t > 0 && t < 1)) return
  stampAt(t, stamp)
  const leg = stance.legs[side]
  leg.forward = STAMP.knee * stamp.foot
  leg.lift = STAMP.lift * stamp.foot
  stance.stride = stamp.stride
  stance.squash = STAMP.squash * stamp.jolt
  stance.lean = STAMP.lean * stamp.body
  stance.headNod = STAMP.nod * Math.max(stamp.jolt, 0.6 * stamp.body)
  for (const arm of [stance.left, stance.right]) {
    arm.forward = STAMP.fists.forward * stamp.body
    arm.out = HANG + (STAMP.fists.out - HANG) * stamp.body
  }
}

/**
 * Flinching at thunder (3.6): the hands come up to the chest, the head ducks, the shoulders hunch and
 * the eyes shut, then it passes. Quick to come, slower to go. Shares of `ms`; the hands' height in
 * world pixels.
 */
export const FLINCH = {
  ms: 900,
  inEnd: 0.1,
  holdEnd: 0.35,
  shutEnd: 0.32,
  hands: { x: 0.05, z: 54, ahead: 0.19 },
  duck: 0.24,
  squash: 0.07,
  lean: -0.07,
} as const

/** How far into a flinch someone is, `t` (0..1) of the way through: 0..1. */
export function flinchShare(t: number): number {
  if (!(t > 0 && t < 1)) return 0
  const { inEnd, holdEnd } = FLINCH
  return smooth(t / inEnd) * (1 - smooth((t - holdEnd) / (1 - holdEnd)))
}

const cringe = atRest()

function strikeFlinch(stance: Stance, forMs: number): void {
  const t = forMs / FLINCH.ms
  const k = flinchShare(t)
  if (k === 0) return
  const { hands, duck, squash, lean } = FLINCH
  stance.lean = lean * k
  stance.squash = squash * k
  stance.headNod = duck * k
  for (const side of SIDES) {
    const arm = cringe[side]
    armAt(arm, side, sign(side) * hands.x, hands.z, hands.ahead)
    const mine = stance[side]
    mine.forward += (arm.forward - mine.forward) * k
    mine.out += (arm.out - mine.out) * k
    mine.stretch += (arm.stretch - mine.stretch) * k
  }
  if (t < FLINCH.shutEnd) stance.face = 'eyesShut'
}

/**
 * A good day (4.5): behind the results, players with a medal cheer: a crouch, then a jump for each
 * step of the medal (`CHEER.jumps`) with both arms up in a V and eyes screwed shut with joy, the arms
 * dipping as they land; then the arms come down and they stand pleased, chin up. Times in ms, the
 * height in world pixels.
 */
export const CHEER = {
  jumps: { bronze: 1, silver: 2, gold: 3 } satisfies Record<Medal, number>,
  leadMs: 200,
  jumpMs: 560,
  /** The share of a jump in the air; the rest is the landing. */
  air: 0.62,
  height: 9,
  crouch: 0.1,
  land: 0.08,
  arms: { forward: 2.95, out: 0.42, stretch: 1.06 },
  /** How far the arms dip on landing. */
  pump: 0.15,
  downMs: 520,
  chinUp: 0.16,
  /** Standing pleased afterwards. */
  pleased: { chinUp: 0.09, lean: -0.04 },
} as const

/** Where a cheer is: off the floor 0..1, squashed, the arms up 0..1 and dipped 0..1, eyes shut. */
export interface CheerMoment {
  lift: number
  squash: number
  arms: number
  pump: number
  shut: boolean
}

/** A cheer of `jumps` jumps `ms` in, written into `out`; past its end, standing pleased. */
export function cheerAt(ms: number, jumps: number, out: CheerMoment): CheerMoment {
  const { leadMs, jumpMs, air, crouch, land, downMs } = CHEER
  const end = leadMs + jumps * jumpMs
  out.lift = out.squash = out.pump = 0
  out.shut = false
  out.arms = ms <= 0 ? 0 : smooth(ms / leadMs) * (1 - smooth((ms - end) / downMs))
  if (!(ms > 0 && ms < end)) return out
  if (ms < leadMs) {
    out.squash = crouch * Math.sin((ms / leadMs) * Math.PI * 0.5 + Math.PI * 0.25)
    return out
  }
  const u = ((ms - leadMs) % jumpMs) / jumpMs
  out.shut = true
  if (u < air) out.lift = Math.sin((u / air) * Math.PI)
  else {
    const landing = Math.sin(((u - air) / (1 - air)) * Math.PI)
    out.squash = land * landing
    out.pump = landing
  }
  return out
}

const cheer: CheerMoment = { lift: 0, squash: 0, arms: 0, pump: 0, shut: false }

function strikeCheer(stance: Stance, forMs: number, jumps: number): void {
  cheerAt(forMs, jumps, cheer)
  const { arms, pump, height, chinUp, pleased } = CHEER
  stance.rise = rise(height) * cheer.lift
  stance.squash = cheer.squash
  stance.stride = 1 - cheer.lift
  const up = cheer.arms * (1 - pump * cheer.pump)
  for (const side of SIDES) {
    const arm = stance[side]
    arm.forward = arms.forward * up
    arm.out = HANG + (arms.out - HANG) * cheer.arms
    arm.stretch = 1 + (arms.stretch - 1) * cheer.arms
  }
  stance.legs.left.forward = 0.18 * cheer.lift
  stance.legs.right.forward = -0.12 * cheer.lift
  stance.headNod = -Math.max(chinUp * cheer.arms, pleased.chinUp)
  stance.lean = pleased.lean * (1 - cheer.lift)
  if (cheer.shut) stance.face = 'eyesShut'
}

/**
 * A day without a medal (4.5): the shoulders drop and the head hangs, arms limp in front, with one
 * long sigh as it comes on (a breath in, the head up a little, then out, lower, eyes shut); then they
 * stand slumped. Times in ms.
 */
export const SLUMP = {
  inMs: 900,
  sighAtMs: 600,
  sighMs: 1500,
  /** The share of the sigh breathing in, and of the rest breathing out. */
  breathIn: 0.4,
  outShare: 0.35,
  lean: 0.13,
  nod: 0.36,
  tilt: 0.07,
  squash: 0.05,
  arms: { forward: 0.12, out: 0.04 },
  /** At the top of the breath in: the head up and the shoulders raised (a stretch, against the squash). */
  breath: { nod: 0.14, squash: 0.06 },
} as const

/** Where a slump is: how slumped (0..1), and the sigh, -1 breathed in .. 1 breathed out. */
export interface SlumpMoment {
  slumped: number
  sigh: number
}

/** A slump `ms` in, written into `out`. */
export function slumpAt(ms: number, out: SlumpMoment): SlumpMoment {
  const { inMs, sighAtMs, sighMs, breathIn, outShare } = SLUMP
  out.slumped = ms <= 0 ? 0 : smooth(ms / inMs)
  out.sigh = 0
  const t = (ms - sighAtMs) / sighMs
  if (!(t > 0 && t < 1)) return out
  if (t < breathIn) out.sigh = -smooth(t / breathIn)
  else {
    // Out quickly, then slowly back to how they stand.
    const p = (t - breathIn) / (1 - breathIn)
    out.sigh =
      p < outShare ? 2 * smooth(p / outShare) - 1 : 1 - smooth((p - outShare) / (1 - outShare))
  }
  return out
}

const slump: SlumpMoment = { slumped: 0, sigh: 0 }

function strikeSlump(stance: Stance, forMs: number): void {
  const { slumped, sigh } = slumpAt(forMs, slump)
  const { lean, nod, tilt, squash, arms, breath } = SLUMP
  const inward = Math.min(0, sigh)
  stance.lean = lean * slumped
  stance.headNod = nod * slumped + breath.nod * inward
  stance.headTilt = tilt * slumped
  stance.squash = squash * slumped + breath.squash * inward
  for (const side of SIDES) {
    const arm = stance[side]
    arm.forward = arms.forward * slumped
    arm.out = HANG + (arms.out - HANG) * slumped
  }
  if (sigh > 0.15) stance.face = 'eyesShut'
}

/**
 * When a player's cheer or slump (4.5) is, `litMs` after the results' light came up (`resultsLitMs`):
 * each starts a moment apart and goes at their own pace, by their id (`idOf`), so the two never move
 * in step and both screens show them alike.
 */
export function goodDayMs(who: number, litMs: number): number {
  const delay = 120 + ((who * 97) % 300)
  const pace = 0.9 + ((who * 53) % 21) / 100
  return (litMs - delay) * pace
}

/**
 * How someone walks: the walk in `characters.ts` goes by these. A customer who was served walks out
 * with a bounce in their step, one who gave up walks out fast and heavy with the head down (3.4 and
 * 3.5). The sim moves everyone at one speed, so "fast" is quicker steps. Each a share of the plain
 * walk's (`RIG_CONFIG`), but for `lean` and `nod` (radians, added).
 */
export interface GaitLook {
  /** How long a stride takes. */
  strideMs: number
  /** How high the body rises over each step, and how far it squashes and stretches with them. */
  bob: number
  heavy: number
  footLift: number
  legSwing: number
  armSwing: number
  lean: number
  /** The head: down, or up with the chin. */
  nod: number
}

export const GAITS = {
  stroll: {
    strideMs: 1,
    bob: 1,
    heavy: 1,
    footLift: 1,
    legSwing: 1,
    armSwing: 1,
    lean: 0,
    nod: 0,
  },
  bouncy: {
    strideMs: 0.94,
    bob: 2.7,
    heavy: 1.8,
    footLift: 1.7,
    legSwing: 1.1,
    armSwing: 1.35,
    lean: -0.03,
    nod: -0.1,
  },
  stomp: {
    strideMs: 0.72,
    bob: 0.8,
    heavy: 2.6,
    footLift: 1.5,
    legSwing: 1.15,
    armSwing: 1.25,
    lean: 0.13,
    nod: 0.28,
  },
  /**
   * A passer-by's (7.4): plainer than a customer's walk, low and even, the arms barely swinging. Its
   * stride goes by how far they walk, not by time.
   */
  amble: {
    strideMs: 1,
    bob: 0.55,
    heavy: 0.6,
    footLift: 0.8,
    legSwing: 1,
    armSwing: 0.6,
    lean: 0,
    nod: 0,
  },
} as const satisfies Record<string, GaitLook>

export type Gait = keyof typeof GAITS

/** One way of walking turns into another this slowly (two thirds of the way, ms). */
export const GAIT_MS = 260

/** `now` moved `deltaMs` of the way towards `to` (all of it if `still`), in place. */
export function stepGait(
  now: GaitLook,
  to: Readonly<GaitLook>,
  deltaMs: number,
  still: boolean
): GaitLook {
  const k = still ? 1 : 1 - Math.exp(-Math.max(0, deltaMs) / GAIT_MS)
  for (const part of GAIT_PARTS) now[part] += (to[part] - now[part]) * k
  return now
}

/** What a way of walking is made of (`GaitLook`). */
const GAIT_PARTS = Object.keys(GAITS.stroll) as readonly (keyof GaitLook)[]

/**
 * Paint a served customer carries out (3.4): a can in each hand, hanging by its wire handle, smaller
 * than the store's so it clears the floor, and up to two in a hand side by side. The hand holds its
 * handle well over the lid, so the dab of paint on it shows. The arm holding them
 * hangs out a little and swings less.
 */
export const CARRY = {
  /** The most shown, and in a hand. */
  most: 4,
  perHand: 2,
  scale: 0.72,
  /**
   * How far apart two in one hand are (tiles, before `scale`): one outwards and ahead of the other, so
   * neither hides the other from any side.
   */
  apart: 0.2,
  /** The dab on a carried can's lid is this much bigger than a can's in the store, to show. */
  dab: 1.2,
  /** The arm out from the side, and its swing as a share of an empty one's. */
  out: 0.24,
  /** And further out raised overhead (a hop with a can in each hand), so the can clears the head. */
  upOut: 0.16,
  swing: 0.55,
} as const

/**
 * How many of `count` cans go in each hand: the first in the hand `first`, then one in the other, then
 * a second in each.
 */
export function cansInHands(
  count: number,
  first: Side,
  out: { left: number; right: number } = { left: 0, right: 0 }
): { left: number; right: number } {
  const n = Math.max(0, Math.min(CARRY.most, Math.trunc(count)))
  const firstHand = Math.ceil(n / 2)
  out[first] = firstHand
  out[first === 'left' ? 'right' : 'left'] = n - firstHand
  return out
}

/** The arms of hands holding cans by their handles: out from the sides, over the pose. */
export function holdByHandles(stance: Stance, hands: { left: number; right: number }): void {
  for (const side of SIDES) {
    if (hands[side] === 0) continue
    const arm = stance[side]
    // (A hand raised, in a hop, goes a little wider, so the can hangs clear of the head.)
    const up = Math.max(0, -Math.cos(arm.forward))
    arm.out =
      Math.max(arm.out, CARRY.out * (1 - Math.min(1, Math.abs(arm.forward)))) + CARRY.upOut * up
  }
}

/** How far a head turns to look at something, at most, and how far it tips down or up. */
const GLANCE = { turn: 1.05, nod: [-0.3, 0.45] } as const

/**
 * Turns the head `k` (0..1) of the way to look at `look` (own space), over whatever pose: a customer
 * noticing someone bring their paint (3.6). The body stays as it is.
 */
export function glanceAt(stance: Stance, look: Readonly<Place>, k: number): void {
  if (!(k > 0)) return
  const ahead = Math.max(0.05, Math.hypot(look.x, look.z))
  const turn = clamp(Math.atan2(look.x, look.z), -GLANCE.turn, GLANCE.turn)
  const nod = clamp(Math.atan2(HEAD_Y - look.y, ahead) - stance.lean, GLANCE.nod[0], GLANCE.nod[1])
  const share = Math.min(1, k)
  stance.headTurn += (turn - stance.headTurn) * share
  stance.headNod += (nod - stance.headNod) * share
}

interface Pose {
  /**
   * Changes `stance`, which comes at rest, to how the pose looks after `forMs`. A working pose goes
   * by `aim`, and without one stays at rest.
   */
  strike(stance: Stance, forMs: number, aim: Readonly<Aim> | null): void
  /** The moment of it shown when nothing may move. */
  stillMs: number
  /** How long one goes on for, if it ends by itself: after that it's at rest. */
  lengthMs?: number
  /** How long the line-up (`&poses`) shows one before starting it again, if not `lengthMs`. */
  loopMs?: number
  /** How long it takes to come on (default `BLEND_MS`). */
  blendMs?: number
  /**
   * Whether it's played over a walk rather than dropped for one: a customer's hop or stamp, as the
   * sim has them off out of the store at once.
   */
  overWalk?: boolean
}

export const POSE_NAMES = [
  'rest',
  'reach',
  'armUp',
  'lookRound',
  'wipeHands',
  'hammer',
  'pour',
  'takeOrder',
  'nod',
  'waitHappy',
  'waitNeutral',
  'waitImpatient',
  'waitAngry',
  'order',
  'hop',
  'stamp',
  'flinch',
  'cheer',
  'slump',
] as const
export type PoseName = (typeof POSE_NAMES)[number]

/**
 * `reach` and `armUp` are plain ones that only try out parts, and only `&poses` shows them. The
 * customers' own are the waiting ones (`WAIT`).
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
  // Standing idle (2.5 of the characters plan).
  lookRound: {
    strike(stance, forMs) {
      const turn = lookRoundTurn(forMs / LOOK.ms)
      stance.headTurn = LOOK.turn * turn
      stance.headNod = -LOOK.chinUp * Math.abs(turn)
    },
    stillMs: LOOK.ms * 0.3,
    lengthMs: LOOK.ms,
  },
  wipeHands: {
    strike: (stance, forMs) => strikeWipe(stance, forMs),
    stillMs: WIPE.ms * 0.4,
    lengthMs: WIPE.ms,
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
  // Still: the hand rests on the keys.
  takeOrder: {
    strike: (stance, forMs, aim) => aim && strikeTap(stance, forMs, aim),
    stillMs: 0,
  },
  nod: {
    strike: (stance, forMs, aim) => aim && strikeNod(stance, forMs, aim),
    stillMs: NOD_MS * 0.27,
    lengthMs: NOD_MS,
  },
  // Customers waiting, by mood. Still: how they stand, with the head ahead and the foot down.
  waitHappy: { strike: (stance, ms) => strikeHappy(stance, ms), stillMs: 0, blendMs: WAIT.blendMs },
  waitNeutral: {
    strike: (stance, ms) => strikeNeutral(stance, ms),
    stillMs: 0,
    blendMs: WAIT.blendMs,
  },
  waitImpatient: {
    strike: (stance, ms) => strikeImpatient(stance, ms),
    stillMs: 0,
    blendMs: WAIT.blendMs,
  },
  waitAngry: { strike: (stance, ms) => strikeAngry(stance, ms), stillMs: 0, blendMs: WAIT.blendMs },
  // A customer ordering, served or giving up (3.3 to 3.5). The hop and the stamp raise the arm and
  // the leg of `aim.side` (or their right without an aim). In play neither plays with reduced motion,
  // nor does a flinch: their still moments are for the line-up.
  order: {
    strike: (stance, forMs, aim) => aim && strikeOrder(stance, forMs, aim),
    stillMs: ORDERING.jabMs / 2,
  },
  hop: {
    strike: (stance, forMs, aim) => strikeHop(stance, forMs, aim?.side ?? 'right'),
    stillMs: HOP.ms * 0.3,
    lengthMs: HOP.ms,
    blendMs: 60,
    overWalk: true,
  },
  stamp: {
    strike: (stance, forMs, aim) => strikeStamp(stance, forMs, aim?.side ?? 'right'),
    stillMs: STAMP.ms * 0.36,
    lengthMs: STAMP.ms,
    blendMs: 60,
    overWalk: true,
  },
  // Anyone standing about, at thunder (3.6): sudden, so it comes on fast.
  flinch: {
    strike: (stance, forMs) => strikeFlinch(stance, forMs),
    stillMs: FLINCH.ms * 0.2,
    lengthMs: FLINCH.ms,
    blendMs: 50,
  },
  // Behind the day's results (4.5), held until the next day: with reduced motion, standing pleased
  // or slumped.
  cheer: {
    strike: (stance, forMs, aim) => strikeCheer(stance, forMs, aim?.amount ?? CHEER.jumps.silver),
    stillMs: 60_000,
    loopMs: 3600,
    blendMs: 90,
  },
  slump: {
    strike: (stance, forMs) => strikeSlump(stance, forMs),
    stillMs: 60_000,
    loopMs: 3600,
    blendMs: 300,
  },
}

/** The poses only customers have: their waiting, and ordering, served and giving up. */
export function customersOnly(pose: PoseName): boolean {
  return moodOfPose(pose) !== null || pose === 'order' || pose === 'hop' || pose === 'stamp'
}

/** How each mood waits. */
export const WAIT_POSES: Readonly<Record<CustomerMood, PoseName>> = {
  happy: 'waitHappy',
  neutral: 'waitNeutral',
  impatient: 'waitImpatient',
  angry: 'waitAngry',
}

/** The mood a waiting pose shows, if it's one. */
export function moodOfPose(pose: PoseName): CustomerMood | null {
  for (const mood of MOODS) if (WAIT_POSES[mood] === pose) return mood
  return null
}

/** The pose for each thing a player does. */
export const WORK_POSES: Readonly<Record<Doing, PoseName>> = {
  nothing: 'rest',
  pouring: 'pour',
  hammering: 'hammer',
  takingOrder: 'takeOrder',
}

/**
 * Picking something up or putting it down. The sim moves it at once, so this is only a
 * follow-through: the hands start at the spot (with what's picked up in them) and come back, so
 * nothing waits for it and nothing carried leaves the hands.
 */
export const REACH = {
  ms: 320,
  /** Held at the spot this long first. */
  holdMs: 40,
  /** The hands are this far either side of the middle of what's held, this high over its foot (world pixels), and this far nearer. */
  sides: 0.16,
  grip: 13,
  nearer: 0.02,
  /** The most an arm stretches. */
  stretch: 1.7,
  /** The nearest a reach comes in front of the body (tiles), so arms never swing back through it. */
  ahead: 0.18,
  /** Leaning in, tried in turn until the spot is in reach. */
  leans: [0, 0.12, 0.24, 0.36],
  /** How much the head turns to the spot. */
  look: 0.6,
} as const

/** How much of a reach is left, `elapsedMs` in: all of it at first, then easing back to none. */
export function reachShare(elapsedMs: number): number {
  if (!(elapsedMs >= 0 && elapsedMs < REACH.ms)) return 0
  return 1 - smooth((elapsedMs - REACH.holdMs) / (REACH.ms - REACH.holdMs))
}

/** Where a carried thing's foot is held, in the body's space. */
export const HELD: Readonly<Place> = { x: 0, y: rise(HOLD.height), z: HOLD.forward }

/** The most either arm stretches to hold a thing whose foot is at `place` (body space). */
function gripStretch(place: Readonly<Place>): number {
  let most = 0
  for (const side of SIDES) {
    const dx = place.x + sign(side) * (REACH.sides - BODY.shoulder.x)
    const dy = place.y + rise(REACH.grip) - SHOULDER_Y
    most = Math.max(most, Math.hypot(dx, dy, place.z - REACH.nearer) / ARM)
  }
  return most
}

/** A reach worked out: how far they lean in, and where (own space) the hands get to. */
export interface ReachPlan {
  lean: number
  spot: Place
}

export function newReachPlan(): ReachPlan {
  return { lean: 0, spot: { x: 0, y: 0, z: 0 } }
}

const held = { x: 0, y: 0, z: 0 }
const body = { x: 0, y: 0, z: 0 }

/** `out` = `k` of the way from `a` to `b`. */
function between(a: Readonly<Place>, b: Readonly<Place>, k: number, out: Place): Place {
  out.x = a.x + (b.x - a.x) * k
  out.y = a.y + (b.y - a.y) * k
  out.z = a.z + (b.z - a.z) * k
  return out
}

/**
 * A reach to the foot of a thing at `spot` (own space), standing in `lean`: they lean in as little as
 * gets them there, and the hands go as near to it as they get, never behind the body.
 */
export function planReach(spot: Readonly<Place>, lean: number, out: ReachPlan): ReachPlan {
  for (const extra of REACH.leans) {
    out.lean = extra
    fromBody(HELD, lean + extra, held)
    // The farthest along the way from being held that the hands get, in eighths.
    for (let eighths = 8; eighths >= 0; eighths--) {
      between(held, spot, eighths / 8, out.spot)
      out.spot.z = Math.max(out.spot.z, REACH.ahead)
      if (gripStretch(toBody(out.spot, lean + extra, body)) <= REACH.stretch) {
        if (eighths === 8 || extra === REACH.leans[REACH.leans.length - 1]) return out
        break
      }
    }
  }
  return out
}

const grasp = atRest()

/** Both hands on the sides of a thing whose foot is at `place` (body space), `k` of the way there. */
function gripAt(stance: Stance, place: Readonly<Place>, k: number): void {
  for (const side of SIDES) {
    const arm = grasp[side]
    const length = pointArm(
      arm,
      side,
      place.x + sign(side) * (REACH.sides - BODY.shoulder.x),
      place.y + rise(REACH.grip) - SHOULDER_Y,
      place.z - REACH.nearer
    )
    arm.stretch = length / ARM
    const mine = stance[side]
    mine.forward += (arm.forward - mine.forward) * k
    mine.out += (arm.out - mine.out) * k
    mine.stretch += (arm.stretch - mine.stretch) * k
  }
}

/**
 * Holding something, or reaching: `share` (`reachShare`) of the way from how `stance` stands to the
 * reach of `plan`. Carrying, the hands hold it, and its foot (body space) is written to `out`, on
 * its way from the spot to where it's held; empty-handed, they let go of what was put down. The
 * lean in `stance` is the body's whole lean, walking included.
 */
export function holdOrReach(
  stance: Stance,
  plan: Readonly<ReachPlan> | null,
  share: number,
  carrying: boolean,
  out: Place
): Place {
  const k = plan ? clamp(share, 0, 1) : 0
  const lean = stance.lean + (plan ? plan.lean * k : 0)
  if (plan && k > 0) {
    stance.lean = lean
    lookAt(stance, plan.spot, REACH.look * k)
  }
  if (carrying) {
    if (plan && k > 0) {
      fromBody(HELD, lean, held)
      toBody(between(held, plan.spot, k, held), lean, out)
    } else {
      out.x = HELD.x
      out.y = HELD.y
      out.z = HELD.z
    }
    gripAt(stance, out, 1)
    return out
  }
  out.x = HELD.x
  out.y = HELD.y
  out.z = HELD.z
  if (plan && k > 0) gripAt(stance, toBody(plan.spot, lean, body), k)
  return out
}

/** How long one pose takes to turn into another (unless it says otherwise: `Pose.blendMs`). */
export const BLEND_MS = 120

/**
 * Sets `out` to `k` (0..1) of the way from one stance to another. The face, and the hand holding a
 * tool, change at once.
 */
export function mixStances(out: Stance, from: Stance, to: Stance, k: number): void {
  const part = (a: number, b: number) => (k >= 1 ? b : a + (b - a) * k)
  for (const side of SIDES) {
    out[side].forward = part(from[side].forward, to[side].forward)
    out[side].out = part(from[side].out, to[side].out)
    out[side].stretch = part(from[side].stretch, to[side].stretch)
    out.legs[side].forward = part(from.legs[side].forward, to.legs[side].forward)
    out.legs[side].lift = part(from.legs[side].lift, to.legs[side].lift)
  }
  out.holding = to.holding
  out.toolPitch = part(from.toolPitch, to.toolPitch)
  out.lean = part(from.lean, to.lean)
  out.shift = part(from.shift, to.shift)
  out.roll = part(from.roll, to.roll)
  out.rise = part(from.rise, to.rise)
  out.squash = part(from.squash, to.squash)
  out.stride = part(from.stride, to.stride)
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
  /** The moment of the pose to show, in place of how long it's been held (the line-up loops by it). */
  atMs?: number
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
  /** How long the pose takes to come on. */
  let blendMs = BLEND_MS

  return {
    act({ pose: asked, aim = null, moving, deltaMs, still, atMs }) {
      const wanted = moving && !POSES[asked].overWalk ? 'rest' : asked
      if (wanted !== pose) {
        pose = wanted
        forMs = 0
        blendMs = POSES[pose].blendMs ?? BLEND_MS
        mixStances(from, shown, shown, 1)
      }
      forMs += Math.max(0, deltaMs)
      // Nobody waits for an animation: whoever walks is out of their pose at once.
      if (moving && !POSES[pose].overWalk) forMs = Math.max(forMs, blendMs)
      POSES[pose].strike(setRest(to), still ? POSES[pose].stillMs : (atMs ?? forMs), aim)
      const k = still ? 1 : Math.min(1, forMs / blendMs)
      mixStances(shown, from, to, k * k * (3 - 2 * k))
      return shown
    },
  }
}
