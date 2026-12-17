import { describe, expect, it } from 'vitest'
import { createStoreLayout, CONFIG, stationAt, tileAt, withExpansions } from '@/src/sim'
import {
  BLEND_MS,
  CHEER,
  FACES,
  HELD,
  NOD_MS,
  ORDER,
  REACH,
  WIPE,
  POSES,
  POSE_NAMES,
  WORK_POSES,
  WAIT_POSES,
  customersOnly,
  moodOfPose,
  HAMMER_REACH,
  HAND_ON_HANDLE,
  SWING,
  SLUMP,
  atRest,
  cheerAt,
  createActor,
  goodDayMs,
  slumpAt,
  type CheerMoment,
  fromBody,
  handOf,
  hammerReaches,
  holdOrReach,
  lookRoundTurn,
  mixStances,
  newReachPlan,
  nodDepth,
  planReach,
  reachShare,
  toBody,
  wipeShare,
  type ActingInput,
  type Actor,
  type Aim,
  type PoseName,
  type Stance,
} from '@/src/render/three/acting'
import { MOODS } from '@/src/render/three/faces'
import { rise } from '@/src/render/three/space'
import { REACHES, planPoseLineUp } from '@/src/render/three/poseLineUp'

/* How the 3D store's people hold themselves, and the line-up that shows every pose. */

const FRAME = 1000 / 60

/** A lid at head height a little ahead, in line with the right shoulder; or a canister up ahead. */
function aimFor(pose: PoseName, amount = 0.5): Aim | null {
  if (pose === 'hammer') {
    return {
      side: 'right',
      at: { x: -0.215, y: rise(96.5), z: 0.78 },
      look: { x: -0.15, y: rise(88), z: 0.85 },
      amount,
      reach: 1,
    }
  }
  if (pose === 'pour') {
    return {
      side: 'left',
      at: { x: 0.3, y: rise(110), z: 1 },
      look: { x: 0.05, y: rise(96), z: 0.7 },
      amount,
      reach: 1,
    }
  }
  if (pose === 'takeOrder' || pose === 'nod') {
    // The keys a little ahead and to the right, the customer's face across the register.
    return {
      side: 'right',
      at: { x: -0.12, y: rise(68), z: 0.45 },
      look: { x: 0.1, y: rise(90), z: 1.4 },
      amount,
      reach: 1,
    }
  }
  if (pose === 'order') {
    // Pointing past a register ahead, to their right, and the player's face across it.
    return {
      side: 'right',
      at: { x: -0.5, y: rise(78), z: 3.4 },
      look: { x: 0, y: rise(90), z: 1.2 },
      amount,
      reach: 1,
    }
  }
  return null
}

const WORKING: readonly PoseName[] = ['hammer', 'pour', 'takeOrder', 'nod', 'order']

const act = (actor: Actor, pose: PoseName, patch: Partial<ActingInput> = {}) =>
  actor.act({ pose, aim: aimFor(pose), moving: false, deltaMs: FRAME, still: false, ...patch })

/** The pose as it looks after `forMs`, blended all the way in. */
function struck(pose: PoseName, forMs: number, aim = aimFor(pose)) {
  const stance = atRest()
  POSES[pose].strike(stance, forMs, aim)
  return stance
}

/** A place in the body (leant forwards by `lean`) in their own space, as `characters.ts` leans it. */
function unlean(place: { x: number; y: number; z: number }, lean: number) {
  const [c, s] = [Math.cos(lean), Math.sin(lean)]
  return { x: place.x, y: place.y * c - place.z * s, z: place.y * s + place.z * c }
}

/** Where the middle of a held hammer's head is, in their own space. */
function hammerHead(stance: Stance) {
  const side = stance.holding ?? 'right'
  const hand = handOf(stance[side], side, { x: 0, y: 0, z: 0 })
  // The handle runs straight ahead from the hand, raised by `toolPitch` in the body's space.
  const head = {
    x: hand.x,
    y: hand.y + Math.sin(stance.toolPitch) * (HAMMER_REACH + HAND_ON_HANDLE),
    z: hand.z + Math.cos(stance.toolPitch) * (HAMMER_REACH + HAND_ON_HANDLE),
  }
  return unlean(head, stance.lean)
}

describe('acting', () => {
  it('leaves people as they always stood while they do nothing', () => {
    const actor = createActor()
    for (let i = 0; i < 30; i++) expect(act(actor, WORK_POSES.nothing)).toEqual(atRest())
    expect(WORK_POSES.hammering).toBe('hammer')
    expect(WORK_POSES.pouring).toBe('pour')
    expect(WORK_POSES.takingOrder).toBe('takeOrder')
  })

  it('stands at rest in a working pose with nothing to work at', () => {
    for (const pose of WORKING) expect(struck(pose, 0, null)).toEqual(atRest())
  })

  it('is back at rest once a pose that ends by itself is over', () => {
    for (const pose of POSE_NAMES) {
      const { lengthMs } = POSES[pose]
      if (lengthMs === undefined) continue
      expect(struck(pose, lengthMs / 2)).not.toEqual(atRest())
      const done = struck(pose, lengthMs + 500)
      // (A nod still looks at the customer.)
      expect({ ...done, headTurn: 0, headNod: 0 }).toEqual(atRest())
      expect(done.left).toEqual(atRest().left)
      expect(done.right).toEqual(atRest().right)
    }
  })

  it('shows the moment asked for, in place of how long the pose has been held', () => {
    const actor = createActor()
    for (let i = 0; i < 30; i++) act(actor, 'lookRound', { atMs: 800 })
    expect(act(actor, 'lookRound', { atMs: 800 })).toEqual(struck('lookRound', 800))
  })

  it('eases into a pose, and is all the way in after the blend', () => {
    const actor = createActor()
    const seen: number[] = []
    for (let ms = 0; ms < BLEND_MS + FRAME; ms += FRAME) {
      seen.push(act(actor, 'armUp').left.forward)
    }
    const { forward } = struck('armUp', 0).left
    expect(seen[0]).toBeGreaterThan(0)
    expect(seen[0]).toBeLessThan(forward / 4)
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    expect(act(actor, 'armUp')).toEqual(struck('armUp', 0))
  })

  it('never jumps, even when the pose changes halfway into another', () => {
    const actor = createActor()
    let last = { ...act(actor, 'rest') }
    const plan: PoseName[] = ['reach', 'armUp', 'reach', 'rest', 'lookRound', 'reach', 'rest']
    for (const pose of plan) {
      for (let i = 0; i < 4; i++) {
        const { lean, headTurn, headTilt } = act(actor, pose)
        expect(Math.abs(lean - last.lean)).toBeLessThan(0.05)
        expect(Math.abs(headTurn - last.headTurn)).toBeLessThan(0.05)
        expect(Math.abs(headTilt - last.headTilt)).toBeLessThan(0.05)
        last = { ...last, lean, headTurn, headTilt }
      }
    }
  })

  it('drops any pose the moment someone walks, and starts it over when they stop', () => {
    const actor = createActor()
    for (let i = 0; i < 30; i++) act(actor, 'reach')
    expect(act(actor, 'reach', { moving: true })).toEqual(atRest())
    expect(act(actor, 'reach').lean).toBeLessThan(struck('reach', 0).lean / 4)
    // Halfway out of a pose, too.
    for (let i = 0; i < 30; i++) act(actor, 'reach')
    expect(act(actor, 'rest').lean).toBeGreaterThan(0)
    expect(act(actor, 'rest', { moving: true })).toEqual(atRest())
  })

  it('moves with time, but holds one moment, at once, with reduced motion', () => {
    const actor = createActor()
    const turns = Array.from({ length: 170 }, () => act(actor, 'lookRound').headTurn)
    expect(Math.max(...turns)).toBeGreaterThan(0.5)
    expect(Math.min(...turns)).toBeLessThan(-0.5)
    for (const pose of POSE_NAMES) {
      const still = createActor()
      const first = structuredClone(act(still, pose, { still: true }))
      expect(first).toEqual(struck(pose, POSES[pose].stillMs))
      expect(act(still, pose, { still: true, deltaMs: 700 })).toEqual(first)
    }
    // Every pose but rest shows something even so.
    for (const pose of POSE_NAMES.slice(1)) {
      expect(struck(pose, POSES[pose].stillMs)).not.toEqual(atRest())
    }
  })

  it('changes the face at once', () => {
    const out = atRest()
    mixStances(out, atRest(), { ...atRest(), lean: 1, face: 'eyesShut' }, 0.25)
    expect(out).toMatchObject({ face: 'eyesShut', lean: 0.25 })
  })
})

describe('the line-up of poses', () => {
  const home = createStoreLayout(CONFIG.store)

  it('shows every pose and every face: the staff at work, customers waiting in every mood', () => {
    const posers = planPoseLineUp(home)
    const staff = posers.filter((p) => p.who === 'staff')
    const customers = posers.filter((p) => p.who === 'customer')
    const posed = (theirs: typeof posers) =>
      theirs.filter((p) => p.face === null && p.reach === null).map((p) => p.pose)
    const waiting = MOODS.map((mood) => WAIT_POSES[mood])
    expect(new Set([...posed(staff), ...posed(customers)])).toEqual(new Set(POSE_NAMES))
    expect(posed(staff).some((pose) => moodOfPose(pose))).toBe(false)
    // Each mood from the front, then from behind, then the rest of theirs and the ways they walk out.
    expect(posed(customers)).toEqual([
      'rest',
      ...waiting,
      ...waiting,
      'order',
      'hop',
      'stamp',
      'flinch',
      'rest',
      'rest',
    ])
    expect(posed(staff).some(customersOnly)).toBe(false)
    expect(posed(staff)).toContain('flinch')
    expect(customers.map((p) => p.walk ?? '-').join()).toMatch(/bouncy,stomp,-,bouncy,stomp/)
    expect(customers.filter((p) => p.cans > 0).map((p) => [p.pose, p.cans])).toEqual([
      ['hop', 1],
      ['rest', 4],
    ])
    expect(customers.filter((p) => p.away).map((p) => p.pose)).toEqual(waiting)
    expect(staff.flatMap((p) => p.reach ?? [])).toEqual(REACHES)
    // (The first face is the poses' own.)
    for (const theirs of [staff, customers]) {
      expect(theirs.flatMap((p) => p.face ?? [])).toEqual(FACES.slice(1))
    }
  })

  it('leaves a tile between neighbours while there is room', () => {
    // (The starting store has no longer room for every staff pose a tile apart: one expansion does.)
    const posers = planPoseLineUp(withExpansions(home, 1))
    for (const a of posers) {
      for (const b of posers) {
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('stands each on open floor of their own, in the biggest store too', () => {
    for (const layout of [home, withExpansions(home, CONFIG.expansions.length)]) {
      const posers = planPoseLineUp(layout)
      expect(new Set(posers.map((p) => `${p.x},${p.y}`)).size).toBe(posers.length)
      for (const { x, y } of posers) {
        expect(tileAt(layout, Math.floor(x), Math.floor(y))?.kind).toBe('floor')
        expect(stationAt(layout, Math.floor(x), Math.floor(y))).toBeUndefined()
      }
    }
  })
})

describe('hammering', () => {
  it('lands the middle of the hammer head on the lid as each blow counts', () => {
    const aim = aimFor('hammer', 0)!
    const stance = struck('hammer', 0, aim)
    expect(stance.holding).toBe('right')
    const head = hammerHead(stance)
    expect(head.x).toBeCloseTo(aim.at.x, 6)
    expect(head.y).toBeCloseTo(aim.at.y, 6)
    expect(head.z).toBeCloseTo(aim.at.z, 6)
  })

  it('raises the hammer, and straightens up, as the swing goes up', () => {
    let last = -Infinity
    for (const amount of [0, 0.25, 0.5, 0.75, 1]) {
      const stance = struck('hammer', 0, aimFor('hammer', amount))
      const { y } = hammerHead(stance)
      expect(y).toBeGreaterThan(last)
      last = y
    }
    const down = struck('hammer', 0, aimFor('hammer', 0))
    const up = struck('hammer', 0, aimFor('hammer', 1))
    // A dip into each blow.
    expect(down.lean - up.lean).toBeCloseTo(SWING.straighten)
    // The hammer never goes back over their own head.
    expect(hammerHead(up).z).toBeGreaterThan(0.2)
  })

  it('reaches a lid at the bench from where players stand, but not from across the room', () => {
    const near = aimFor('hammer', 0)!
    expect(hammerReaches(near)).toBe(true)
    expect(struck('hammer', 0, near).right.stretch).toBeLessThanOrEqual(SWING.stretch)
    expect(hammerReaches({ ...near, at: { ...near.at, z: 2 } })).toBe(false)
  })

  it('swings with either hand', () => {
    const right = aimFor('hammer', 0)!
    const left: Aim = { ...right, side: 'left', at: { ...right.at, x: 0.215 } }
    const stance = struck('hammer', 0, left)
    expect(stance.holding).toBe('left')
    expect(hammerHead(stance).x).toBeCloseTo(0.215, 6)
    expect(stance.right.forward).toBeGreaterThan(0)
  })
})

describe('pouring', () => {
  it('reaches further for the full flow than for a trickle, and looks at the can', () => {
    const trickle = struck('pour', 0, aimFor('pour', 0))
    const full = struck('pour', 0, aimFor('pour', 1))
    expect(full.left.stretch).toBeGreaterThan(trickle.left.stretch)
    expect(full.left.forward).toBeGreaterThan(trickle.left.forward)
    expect(full.lean).toBeGreaterThan(trickle.lean)
    expect(trickle.left.forward).toBeGreaterThan(0.5)
    const lower = aimFor('pour', 1)!
    lower.look.y = rise(40)
    expect(struck('pour', 0, lower).headNod).toBeGreaterThan(full.headNod + 0.2)
    for (const stance of [trickle, full]) {
      // Towards the can, on their left, and tipped away from the arm that's up.
      expect(stance.headTurn).toBeGreaterThan(0)
      expect(stance.headTilt).toBeGreaterThan(0)
      expect(stance.holding).toBeNull()
    }
  })

  it('points the hand at the canister', () => {
    const aim = aimFor('pour', 1)!
    const stance = struck('pour', 0, aim)
    const hand = unlean(handOf(stance.left, 'left', { x: 0, y: 0, z: 0 }), stance.lean)
    const shoulder = unlean({ x: 0.215, y: rise(60), z: 0 }, stance.lean)
    const [a, b] = [
      [hand.x - shoulder.x, hand.y - shoulder.y, hand.z - shoulder.z],
      [aim.at.x - shoulder.x, aim.at.y - shoulder.y, aim.at.z - shoulder.z],
    ]
    const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b))
    expect(cos).toBeGreaterThan(0.999)
  })

  it('keeps the arm down as far as asked', () => {
    const none = struck('pour', 0, { ...aimFor('pour', 1)!, reach: 0 })
    expect(none.left).toEqual(atRest().left)
    const half = struck('pour', 0, { ...aimFor('pour', 1)!, reach: 0.5 })
    expect(half.left.forward).toBeLessThan(struck('pour', 0, aimFor('pour', 1)).left.forward)
  })
})

/** Where the middle of `side`'s hand is, in their own space. */
const handAt = (stance: Stance, side: 'left' | 'right') =>
  unlean(handOf(stance[side], side, { x: 0, y: 0, z: 0 }), stance.lean)

const apart = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

describe('taking an order', () => {
  const aim = aimFor('takeOrder')!

  it('puts a hand on the keys, taps, and looks at the customer', () => {
    const down = struck('takeOrder', 0)
    expect(apart(handAt(down, 'right'), aim.at)).toBeLessThan(0.01)
    const up = struck('takeOrder', ORDER.tapMs / 2)
    expect(handAt(up, 'right').y - handAt(down, 'right').y).toBeCloseTo(rise(ORDER.lift), 2)
    // Down again at the end of each tap.
    expect(apart(handAt(struck('takeOrder', ORDER.tapMs), 'right'), aim.at)).toBeLessThan(0.01)
    // The customer is up ahead and a little to their left; the other hand hangs.
    expect(down.headTurn).toBeGreaterThan(0)
    expect(Math.abs(down.headNod)).toBeLessThan(0.15)
    expect(down.left).toEqual(atRest().left)
  })

  it('nods once as the order comes, with a small one after, and the hand comes off the keys', () => {
    expect(nodDepth(0)).toBe(0)
    expect(nodDepth(1)).toBe(0)
    const depths = Array.from({ length: 101 }, (_, i) => nodDepth(i / 100))
    expect(Math.max(...depths)).toBeCloseTo(1, 2)
    expect(Math.max(...depths.slice(60))).toBeLessThan(0.35)
    expect(Math.max(...depths.slice(60))).toBeGreaterThan(0.2)
    for (let i = 1; i < depths.length; i++) {
      expect(Math.abs(depths[i] - depths[i - 1])).toBeLessThan(0.1)
    }
    const start = struck('nod', 0)
    const deepest = struck('nod', NOD_MS * 0.27)
    expect(deepest.headNod - start.headNod).toBeCloseTo(ORDER.nod, 2)
    expect(apart(handAt(start, 'right'), aim.at)).toBeLessThan(0.01)
    expect(struck('nod', NOD_MS).right).toEqual(atRest().right)
  })

  it('goes from tapping to the nod without a jump', () => {
    const actor = createActor()
    for (let i = 0; i < 20; i++) act(actor, 'takeOrder')
    let last = structuredClone(act(actor, 'takeOrder'))
    for (let i = 0; i < 45; i++) {
      const now = act(actor, 'nod')
      expect(Math.abs(now.right.forward - last.right.forward)).toBeLessThan(0.12)
      expect(Math.abs(now.headNod - last.headNod)).toBeLessThan(0.12)
      last = structuredClone(now)
    }
  })
})

describe('standing idle', () => {
  it('looks round to the left, then the right, and back', () => {
    const turns = Array.from({ length: 101 }, (_, i) => lookRoundTurn(i / 100))
    expect(turns[0]).toBe(0)
    expect(turns[100]).toBe(0)
    expect(Math.max(...turns)).toBe(1)
    expect(Math.min(...turns)).toBe(-1)
    expect(turns.indexOf(1)).toBeLessThan(turns.indexOf(-1))
    for (let i = 1; i < turns.length; i++)
      expect(Math.abs(turns[i] - turns[i - 1])).toBeLessThan(0.15)
  })

  it('wipes both hands on the apron, rubbing across each other', () => {
    expect(wipeShare(0)).toBe(0)
    expect(wipeShare(1)).toBe(0)
    expect(wipeShare(0.5)).toBe(1)
    // A quarter of the way through a stroke, the hands are apart in front of the apron, low down.
    const t = 0.5 + 1 / (4 * WIPE.strokes)
    const stance = struck('wipeHands', WIPE.ms * t)
    const [left, right] = [handAt(stance, 'left'), handAt(stance, 'right')]
    for (const hand of [left, right]) {
      expect(hand.z).toBeGreaterThan(0.2)
      expect(hand.z).toBeLessThan(0.35)
      expect(Math.abs(hand.y - rise(WIPE.z))).toBeLessThan(0.03)
    }
    const rub = (k: number) => Math.sin(k * Math.PI * 2 * WIPE.strokes) * WIPE.rub
    expect(left.x - right.x).toBeCloseTo(2 * (WIPE.apart + rub(t)), 6)
    expect(Math.abs(rub(t))).toBeCloseTo(WIPE.rub, 6)
    // Half a stroke on, the other way.
    const k = t + 1 / (2 * WIPE.strokes)
    const back = struck('wipeHands', WIPE.ms * k)
    expect(handAt(back, 'left').x - handAt(back, 'right').x).toBeCloseTo(
      2 * (WIPE.apart - rub(t)),
      6
    )
    expect(stance.headNod).toBeCloseTo(WIPE.look)
  })
})

describe('picking up and putting down', () => {
  /** The foot of what's held, in their own space. */
  const own = (place: { x: number; y: number; z: number }, lean: number) =>
    fromBody(place, lean, { x: 0, y: 0, z: 0 })

  it('is all there at first, then eases back to nothing', () => {
    expect(reachShare(0)).toBe(1)
    expect(reachShare(REACH.holdMs)).toBe(1)
    expect(reachShare(REACH.ms)).toBe(0)
    expect(reachShare(-1)).toBe(0)
    expect(reachShare(Number.NaN)).toBe(0)
    let last = 1
    for (let ms = 0; ms <= REACH.ms; ms += 8) {
      const share = reachShare(ms)
      expect(share).toBeLessThanOrEqual(last)
      // No jumps at 60 frames a second.
      expect(last - share).toBeLessThan(0.12)
      last = share
    }
  })

  it('reaches a near spot as it is, and leans in only as far as needed', () => {
    const near = { x: 0.1, y: rise(46), z: 0.45 }
    const plan = planReach(near, 0, newReachPlan())
    expect(plan.lean).toBe(0)
    expect(plan.spot).toEqual(near)
    const further = planReach({ x: 0, y: rise(46), z: 0.65 }, 0, newReachPlan())
    expect(further.lean).toBeGreaterThan(0)
    expect(further.lean).toBeLessThan(REACH.leans.at(-1)!)
    expect(further.spot.z).toBeCloseTo(0.65)
  })

  it('goes as near as the hands get to a spot out of reach, and never behind', () => {
    const far = planReach({ x: 0, y: rise(46), z: 3 }, 0, newReachPlan())
    expect(far.lean).toBe(REACH.leans.at(-1))
    expect(far.spot.z).toBeGreaterThan(HELD.z)
    expect(far.spot.z).toBeLessThan(3)
    const behind = planReach({ x: 0, y: rise(46), z: -0.5 }, 0, newReachPlan())
    expect(behind.spot.z).toBeGreaterThanOrEqual(REACH.ahead)
  })

  it('brings what was picked up from the spot to where it is held, in both hands', () => {
    const plan = planReach({ x: 0.15, y: rise(52), z: 0.6 }, 0, newReachPlan())
    const out = { x: 0, y: 0, z: 0 }
    let last: { x: number; y: number; z: number } | null = null
    for (let ms = 0; ms <= REACH.ms; ms += 1000 / 60) {
      const stance = atRest()
      holdOrReach(stance, plan, reachShare(ms), true, out)
      const foot = own(out, stance.lean)
      if (ms === 0) expect(apart(foot, plan.spot)).toBeLessThan(1e-9)
      // Each hand on its side of it, whatever the frame.
      const body = toBody(foot, stance.lean, { x: 0, y: 0, z: 0 })
      const left = handOf(stance.left, 'left', { x: 0, y: 0, z: 0 })
      expect(
        apart(left, {
          x: body.x + REACH.sides,
          y: body.y + rise(REACH.grip),
          z: body.z - REACH.nearer,
        })
      ).toBeLessThan(1e-9)
      if (last) expect(apart(foot, last)).toBeLessThan(0.06)
      last = foot
    }
    const stance = atRest()
    holdOrReach(stance, plan, 0, true, out)
    expect(out).toEqual(HELD)
    expect(stance.lean).toBe(0)
  })

  it('lets go of what was put down, and the arms come back to how they were', () => {
    const spot = { x: -0.1, y: rise(46), z: 0.6 }
    const plan = planReach(spot, 0, newReachPlan())
    const out = { x: 0, y: 0, z: 0 }
    const first = atRest()
    holdOrReach(first, plan, 1, false, out)
    // Both hands on its sides, in the body (leant in) as they were.
    const left = handOf(first.left, 'left', { x: 0, y: 0, z: 0 })
    const right = handOf(first.right, 'right', { x: 0, y: 0, z: 0 })
    const middle = {
      x: (left.x + right.x) / 2,
      y: (left.y + right.y) / 2,
      z: (left.z + right.z) / 2,
    }
    const body = toBody(plan.spot, first.lean, { x: 0, y: 0, z: 0 })
    expect(apart(plan.spot, spot)).toBeLessThan(1e-9)
    expect(
      apart(middle, { x: body.x, y: body.y + rise(REACH.grip), z: body.z - REACH.nearer })
    ).toBeLessThan(1e-9)
    expect(left.x - right.x).toBeCloseTo(2 * REACH.sides)
    const done = atRest()
    holdOrReach(done, plan, 0, false, out)
    expect(done).toEqual(atRest())
    // And nothing at all without a reach.
    const none = atRest()
    holdOrReach(none, null, 1, false, out)
    expect(none).toEqual(atRest())
  })
})

describe('a good day, or not (4.5)', () => {
  const moment = (): CheerMoment => ({ lift: 0, squash: 0, arms: 0, pump: 0, shut: false })
  const jumpsIn = (jumps: number) => {
    let count = 0
    let up = false
    for (let ms = 0; ms < 5000; ms += 10) {
      const air = cheerAt(ms, jumps, moment()).lift > 0
      if (air && !up) count++
      up = air
    }
    return count
  }

  it('jumps once for bronze, twice for silver and three times for gold', () => {
    expect(jumpsIn(CHEER.jumps.bronze)).toBe(1)
    expect(jumpsIn(CHEER.jumps.silver)).toBe(2)
    expect(jumpsIn(CHEER.jumps.gold)).toBe(3)
  })

  it('cheers with both arms up and eyes shut, then stands pleased with them down', () => {
    const mid = cheerAt(CHEER.leadMs + CHEER.jumpMs * CHEER.air * 0.5, 2, moment())
    expect(mid.arms).toBe(1)
    expect(mid.lift).toBeCloseTo(1)
    expect(mid.shut).toBe(true)
    const stance = atRest()
    POSES.cheer.strike(stance, CHEER.leadMs + 100, { amount: 3 } as Aim)
    expect(stance.left.forward).toBeGreaterThan(2.5)
    expect(stance.right.forward).toBeGreaterThan(2.5)
    // Long after, and with reduced motion: the arms down, the chin up, on the floor.
    for (const ms of [20_000, POSES.cheer.stillMs, Infinity]) {
      const after = atRest()
      POSES.cheer.strike(after, ms, null)
      expect(after.left.forward).toBeCloseTo(0)
      expect(after.rise).toBe(0)
      expect(after.headNod).toBeLessThan(0)
      expect(after.face).toBe('smile')
    }
    expect(cheerAt(-50, 3, moment()).arms).toBe(0)
  })

  it('slumps, with one sigh as it comes on, and then stays slumped', () => {
    const out = { slumped: 0, sigh: 0 }
    expect(slumpAt(0, out).slumped).toBe(0)
    const sighs: number[] = []
    for (let ms = 0; ms < 4000; ms += 20) sighs.push(slumpAt(ms, out).sigh)
    expect(Math.min(...sighs)).toBeCloseTo(-1, 1)
    expect(Math.max(...sighs)).toBeCloseTo(1, 1)
    expect(slumpAt(Infinity, out)).toEqual({ slumped: 1, sigh: 0 })
    const stance = atRest()
    POSES.slump.strike(stance, POSES.slump.stillMs, null)
    expect(stance.headNod).toBeCloseTo(SLUMP.nod)
    expect(stance.lean).toBeCloseTo(SLUMP.lean)
  })

  it('times each player apart, by their id', () => {
    const [a, b] = [7, 8].map((who) => goodDayMs(who, 1000))
    expect(a).not.toBeCloseTo(b)
    expect(goodDayMs(7, 1000)).toBe(a)
    expect(goodDayMs(7, 0)).toBeLessThan(0)
    expect(goodDayMs(7, Infinity)).toBe(Infinity)
  })
})
