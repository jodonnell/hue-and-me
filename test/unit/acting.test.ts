import { describe, expect, it } from 'vitest'
import { createStoreLayout, CONFIG, stationAt, tileAt, withExpansions } from '@/src/sim'
import {
  BLEND_MS,
  FACES,
  POSES,
  POSE_NAMES,
  WORK_POSES,
  atRest,
  createActor,
  mixStances,
  type ActingInput,
  type Actor,
  type PoseName,
} from '@/src/render/three/acting'
import { planPoseLineUp } from '@/src/render/three/poseLineUp'

/* How the 3D store's people hold themselves, and the line-up that shows every pose. */

const FRAME = 1000 / 60
const act = (actor: Actor, pose: PoseName, patch: Partial<ActingInput> = {}) =>
  actor.act({ pose, moving: false, deltaMs: FRAME, still: false, ...patch })

/** The pose as it looks after `forMs`, blended all the way in. */
function struck(pose: PoseName, forMs: number) {
  const stance = atRest()
  POSES[pose].strike(stance, forMs)
  return stance
}

describe('acting', () => {
  it('leaves people as they always stood while they do nothing, or work, for now', () => {
    const actor = createActor()
    for (const pose of Object.values(WORK_POSES)) {
      for (let i = 0; i < 30; i++) expect(act(actor, pose)).toEqual(atRest())
    }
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
