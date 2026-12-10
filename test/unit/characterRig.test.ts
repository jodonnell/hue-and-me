// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CUSTOMER_RIG,
  HELD,
  PLAYER_RIG,
  RIG_CONFIG,
  carryPoint,
  handAt,
  reachFor,
  rigPose,
  stepBlend,
  type RigInput,
} from '@/src/render/characterRig'

const base: RigInput = {
  rig: PLAYER_RIG,
  view: 'front',
  carry: 'none',
  walk: 0,
  walkMs: 0,
  timeMs: 0,
  sinceChangeMs: Infinity,
}
/** A time `share` of the way through a stride. */
const at = (share: number) => share * RIG_CONFIG.strideMs

describe('reachFor and handAt', () => {
  it('put the hand where it reached for', () => {
    const shoulder = PLAYER_RIG.shoulder
    for (const target of [
      { x: 30, y: -35 },
      { x: 10, y: -40 },
      { x: 22, y: -28 },
    ]) {
      const arm = reachFor(shoulder, target, PLAYER_RIG.armLength)
      const hand = handAt(shoulder, arm, PLAYER_RIG.armLength)
      expect(hand.x).toBeCloseTo(target.x, 5)
      expect(hand.y).toBeCloseTo(target.y, 5)
    }
  })

  it('hang straight down at full reach for a hand under the shoulder', () => {
    const { shoulder, armLength } = PLAYER_RIG
    const arm = reachFor(shoulder, { x: shoulder.x, y: shoulder.y + armLength }, armLength)
    expect(arm.angle).toBeCloseTo(0, 5)
    expect(arm.reach).toBe(1)
  })
})

describe('stepBlend', () => {
  it('eases into a walk and out of it, within 0..1', () => {
    expect(stepBlend(0, true, RIG_CONFIG.blendMs / 2)).toBeCloseTo(0.5)
    expect(stepBlend(0.5, true, RIG_CONFIG.blendMs)).toBe(1)
    expect(stepBlend(0.5, false, RIG_CONFIG.blendMs / 2)).toBeCloseTo(0)
    expect(stepBlend(0, false, 1000)).toBe(0)
  })
})

describe('rigPose', () => {
  it('stands still, arms at its sides, when not walking', () => {
    const pose = rigPose(base)
    expect(pose.bob).toBe(0)
    expect(pose.lean).toBe(0)
    for (const leg of pose.legs) expect(leg.angle).toBeCloseTo(0, 10)
    expect(pose.legs.map((l) => l.lift)).toEqual([0, 0])
    expect(Math.abs(pose.arms[0].angle)).toBeLessThan(0.1)
    expect(pose.armsInFront).toBe(false)
  })

  it('steps: the legs swing apart in turn, the body lowest as a foot lands', () => {
    const landing = rigPose({ ...base, walk: 1, walkMs: at(0.25) })
    const passing = rigPose({ ...base, walk: 1, walkMs: at(0.5) })
    const other = rigPose({ ...base, walk: 1, walkMs: at(0.75) })
    expect(landing.legs[0].angle).toBeGreaterThan(0.2)
    expect(landing.legs[1].angle).toBeLessThan(-0.2)
    expect(other.legs[0].angle).toBeLessThan(-0.2)
    expect(landing.bob).toBeCloseTo(0, 5)
    expect(passing.bob).toBeCloseTo(RIG_CONFIG.bob, 5)
    expect(passing.scaleY).toBeGreaterThan(landing.scaleY)
    // The leg swinging through is the one off the floor.
    const start = rigPose({ ...base, walk: 1, walkMs: 0 })
    expect(start.legs[0].lift).toBeGreaterThan(0)
    expect(start.legs[1].lift).toBe(0)
    expect(passing.legs[1].lift).toBeGreaterThan(0)
  })

  it('leans into the walk', () => {
    expect(rigPose({ ...base, walk: 1, walkMs: at(0.1) }).lean).toBeGreaterThan(0)
  })

  it('breathes while standing, and not while walking', () => {
    const quarter = RIG_CONFIG.breathMs / 4
    expect(rigPose({ ...base, timeMs: quarter }).scaleY).toBeGreaterThan(1)
    expect(rigPose({ ...base, timeMs: quarter * 3 }).scaleY).toBeLessThan(1)
    const walking = rigPose({ ...base, walk: 1, walkMs: at(1 / 6), timeMs: quarter })
    const stillBreath = rigPose({ ...base, walk: 1, walkMs: at(1 / 6), timeMs: 0 })
    expect(walking.scaleY).toBeCloseTo(stillBreath.scaleY, 5)
  })

  it('squashes for a moment after a pick-up or a turn, then springs back', () => {
    const popped = rigPose({ ...base, sinceChangeMs: RIG_CONFIG.popMs / 2 })
    expect(popped.scaleY).toBeLessThan(0.95)
    expect(rigPose({ ...base, sinceChangeMs: RIG_CONFIG.popMs }).scaleY).toBeCloseTo(1, 5)
  })

  it('holds a carried can in front by its sides, arms over the body', () => {
    for (const rig of [PLAYER_RIG, CUSTOMER_RIG]) {
      const pose = rigPose({ ...base, rig, carry: 'front' })
      const can = carryPoint('front')
      const gripY = can.dy - HELD.gripHeight
      expect(pose.armsInFront).toBe(true)
      expect(pose.hands[0].x).toBeCloseTo(can.dx + HELD.halfWidth, 5)
      expect(pose.hands[1].x).toBeCloseTo(can.dx - HELD.halfWidth, 5)
      for (const hand of pose.hands) expect(hand.y).toBeCloseTo(gripY, 5)
    }
  })

  it('facing away, holds it past the near shoulder, arms behind the body', () => {
    const pose = rigPose({ ...base, view: 'back', carry: 'back' })
    const can = carryPoint('back')
    expect(pose.armsInFront).toBe(false)
    expect(pose.hands[0].x).toBeGreaterThan(can.dx)
    expect(pose.hands[0].x).toBeLessThan(can.dx + HELD.halfWidth)
  })

  it('keeps the carrying arms still while walking (the can rides the bob instead)', () => {
    const a = rigPose({ ...base, carry: 'front', walk: 1, walkMs: at(0.2) })
    const b = rigPose({ ...base, carry: 'front', walk: 1, walkMs: at(0.7) })
    expect(a.arms).toEqual(b.arms)
    expect(a.legs[0].angle).not.toBeCloseTo(b.legs[0].angle)
  })
})

describe('carryPoint', () => {
  it('is in front of the body facing the viewer, and behind it facing away', () => {
    expect(carryPoint('front').behind).toBe(false)
    expect(carryPoint('back').behind).toBe(true)
  })
})
