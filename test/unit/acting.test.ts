import { describe, expect, it } from 'vitest'
import { createStoreLayout, CONFIG, stationAt, tileAt, withExpansions } from '@/src/sim'
import {
  BLEND_MS,
  FACES,
  POSES,
  POSE_NAMES,
  WORK_POSES,
  HAMMER_REACH,
  HAND_ON_HANDLE,
  SWING,
  atRest,
  createActor,
  handOf,
  hammerReaches,
  mixStances,
  type ActingInput,
  type Actor,
  type Aim,
  type PoseName,
  type Stance,
} from '@/src/render/three/acting'
import { rise } from '@/src/render/three/space'
import { planPoseLineUp } from '@/src/render/three/poseLineUp'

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
  return null
}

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
  it('leaves people as they always stood while they do nothing, or take an order, for now', () => {
    const actor = createActor()
    for (const pose of [WORK_POSES.nothing, WORK_POSES.takingOrder]) {
      for (let i = 0; i < 30; i++) expect(act(actor, pose)).toEqual(atRest())
    }
    expect(WORK_POSES.hammering).toBe('hammer')
    expect(WORK_POSES.pouring).toBe('pour')
  })

  it('stands at rest in a working pose with nothing to work at', () => {
    for (const pose of ['hammer', 'pour'] as const) expect(struck(pose, 0, null)).toEqual(atRest())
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
    const turns = Array.from({ length: 200 }, () => act(actor, 'lookRound').headTurn)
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

  it('shows every pose and every face, on staff and on customers', () => {
    const posers = planPoseLineUp(home)
    for (const who of ['staff', 'customer'] as const) {
      const theirs = posers.filter((p) => p.who === who)
      expect(theirs.filter((p) => p.face === null).map((p) => p.pose)).toEqual(POSE_NAMES)
      // (The first face is the poses' own.)
      expect(theirs.flatMap((p) => p.face ?? [])).toEqual(FACES.slice(1))
    }
  })

  it('leaves a tile between neighbours while there is room', () => {
    const posers = planPoseLineUp(home)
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
