import { describe, expect, it } from 'vitest'
import { DOG_WALK, createDogWalk, heelOf, tailWag, type Walked } from '@/src/render/three/dogWalk'

/* A customer's dog (characters plan, 5.4): it follows the way they came and sits beside them. */

/** Towards the camera, which looks from the south-east (x east, y south). */
const CAMERA = { x: Math.SQRT1_2, y: Math.SQRT1_2 }
/** Across the screen, left to right. */
const ACROSS = { x: Math.SQRT1_2, y: -Math.SQRT1_2 }
/** Where its middle is, sat at `hips` facing `heading`. */
const middleOf = (hips: { x: number; y: number }, heading: number) => ({
  x: hips.x + Math.sin(heading) * DOG_WALK.hipsBack,
  y: hips.y + Math.cos(heading) * DOG_WALK.hipsBack,
})
/** The four ways a customer stands, as `headingOf` has them. */
const FACINGS = { south: 0, east: Math.PI / 2, north: Math.PI, west: -Math.PI / 2 }

const FRAME = 1000 / 60
/** A customer's walk: 2.5 tiles a second, as the sim's. */
const SPEED = 2.5

function walkPath(points: readonly [number, number][]): Walked[] {
  const frames: Walked[] = []
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    const length = Math.hypot(x1 - x0, y1 - y0)
    const steps = Math.ceil(length / ((SPEED * FRAME) / 1000))
    const facing = Math.atan2(x1 - x0, y1 - y0)
    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      frames.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, facing, moving: true })
    }
  }
  return frames
}

const standing = (at: Walked, frames: number): Walked[] =>
  Array.from({ length: frames }, () => ({ ...at, moving: false }))

describe('a dog walking with its customer', () => {
  it('follows the way they came, round a corner, never cutting it', () => {
    const dog = createDogWalk()
    // North up a corridor, then east along another: the corner's inside is at (1, 2).
    const path = walkPath([
      [0.5, 6],
      [0.5, 1.5],
      [4, 1.5],
    ])
    for (const frame of path) {
      const place = dog.step(frame, FRAME, false)
      // On the way: in the first corridor (x near 0.5) or the second (y near 1.5).
      expect(Math.min(Math.abs(place.x - 0.5), Math.abs(place.y - 1.5))).toBeLessThan(0.05)
      // Never on top of them (round the corner it's nearer as the crow flies).
      expect(Math.hypot(place.x - frame.x, place.y - frame.y)).toBeGreaterThan(
        DOG_WALK.behind / Math.SQRT2 - 0.02
      )
    }
    const end = dog.place
    expect(Math.hypot(end.x - 4, end.y - 1.5)).toBeCloseTo(DOG_WALK.behind, 1)
    // Facing the way it trots: east.
    expect(Math.sin(end.heading)).toBeGreaterThan(0.9)
  })

  it('comes up beside them and sits while they stand, facing their way', () => {
    for (const [way, facing] of Object.entries(FACINGS)) {
      const dog = createDogWalk()
      // Into the middle of tile (3, 2), from three tiles back.
      const path = walkPath([
        [3.5 - Math.sin(facing) * 3, 2.5 - Math.cos(facing) * 3],
        [3.5, 2.5],
      ])
      for (const frame of path) dog.step(frame, FRAME, false)
      const last = path[path.length - 1]
      let sat = 0
      for (const frame of standing(last, 90)) sat = dog.step(frame, FRAME, false).sit
      expect(sat, way).toBe(1)
      const heel = { x: 0, y: 0 }
      heelOf(last.x, last.y, last.facing, heel)
      expect(dog.place.x, way).toBeCloseTo(heel.x, 2)
      expect(dog.place.y, way).toBeCloseTo(heel.y, 2)
      expect(Math.cos(dog.place.heading - facing), way).toBeGreaterThan(0.99)
    }
  })

  it("sits where it shows and is in nobody's way: on their own tile, beside them on the camera side", () => {
    for (const [way, facing] of Object.entries(FACINGS)) {
      const hips = { x: 0, y: 0 }
      heelOf(3.5, 2.5, facing, hips)
      const middle = middleOf(hips, facing)
      // All of it on their tile: its haunches, and its nose (about twice its middle ahead of them).
      for (const [x, y] of [
        [hips.x - Math.sin(facing) * 0.09, hips.y - Math.cos(facing) * 0.09],
        [
          hips.x + Math.sin(facing) * 2 * DOG_WALK.hipsBack,
          hips.y + Math.cos(facing) * 2 * DOG_WALK.hipsBack,
        ],
      ]) {
        expect(x, way).toBeGreaterThan(3.02)
        expect(x, way).toBeLessThan(3.98)
        expect(y, way).toBeGreaterThan(2.02)
        expect(y, way).toBeLessThan(2.98)
      }
      const dx = middle.x - 3.5
      const dy = middle.y - 2.5
      // Out from behind them on the screen, past their side.
      expect(Math.abs(dx * ACROSS.x + dy * ACROSS.y), way).toBeGreaterThan(0.3)
      // On the camera's side of them, but no nearer the camera than the paint in their nearer hand
      // (which hangs about 0.3 tiles out from their middle), so it never hides it.
      const near = Math.cos(facing) - Math.sin(facing) >= 0 ? 1 : -1
      const hand = 0.3 * (Math.cos(facing) * near * CAMERA.x - Math.sin(facing) * near * CAMERA.y)
      expect(hand, way).toBeGreaterThan(0)
      expect(dx * CAMERA.x + dy * CAMERA.y, way).toBeLessThan(hand)
    }
  })

  it('stays sat where it is as they turn round on the spot (to the register)', () => {
    const dog = createDogWalk()
    const at: Walked = { x: 2, y: 2, facing: Math.PI, moving: false }
    dog.step({ ...at, moving: true }, FRAME, false)
    for (let i = 0; i < 60; i++) dog.step(at, FRAME, false)
    const before = { ...dog.place }
    for (let i = 0; i < 30; i++) dog.step({ ...at, facing: Math.PI / 2 }, FRAME, false)
    expect(dog.place.x).toBeCloseTo(before.x, 6)
    expect(dog.place.y).toBeCloseTo(before.y, 6)
  })

  it('gets up and follows as they walk on, and goes out with them', () => {
    const dog = createDogWalk()
    const path = walkPath([
      [2, 2],
      [2, 4],
    ])
    for (const frame of standing({ x: 2, y: 2, facing: Math.PI, moving: false }, 60)) {
      dog.step(frame, FRAME, false)
    }
    let sit = 1
    for (const frame of path) sit = dog.step(frame, FRAME, false).sit
    expect(sit).toBe(0)
    expect(Math.hypot(dog.place.x - 2, dog.place.y - 4)).toBeLessThan(DOG_WALK.behind + 0.1)
  })

  it('never trots faster than its top speed, but is there at once after a jump', () => {
    const dog = createDogWalk()
    const at: Walked = { x: 1, y: 1, facing: 0, moving: false }
    dog.step(at, FRAME, false)
    let last = { ...dog.place }
    for (const frame of walkPath([
      [1, 1],
      [1, 3],
    ])) {
      const place = dog.step(frame, FRAME, false)
      expect(Math.hypot(place.x - last.x, place.y - last.y)).toBeLessThanOrEqual(
        (DOG_WALK.speed * FRAME) / 1000 + 1e-9
      )
      last = { ...place }
    }
    // A screen that missed a while: they're far off now.
    dog.step({ x: 9, y: 9, facing: 0, moving: false }, FRAME, false)
    expect(Math.hypot(dog.place.x - 9, dog.place.y - 9)).toBeLessThan(DOG_WALK.sitAside + 0.3)
  })

  it('with reduced motion goes straight to where it ends up, and sits at once', () => {
    const dog = createDogWalk()
    dog.step({ x: 2, y: 2, facing: Math.PI, moving: true }, FRAME, true)
    const place = dog.step({ x: 2, y: 2, facing: Math.PI, moving: false }, FRAME, true)
    expect(place.sit).toBe(1)
    expect(place.moved).toBe(0)
    const heel = { x: 0, y: 0 }
    heelOf(2, 2, Math.PI, heel)
    expect(place.x).toBeCloseTo(heel.x, 6)
    expect(place.y).toBeCloseTo(heel.y, 6)
  })
})

describe('tailWag', () => {
  it('wags quickly and wide when its customer is served, slowly as it trots, never sat or still', () => {
    const swing = (happy: boolean, trotting: boolean, still = false) =>
      Math.max(
        ...Array.from({ length: 200 }, (_, i) => Math.abs(tailWag(i * 7, happy, trotting, still)))
      )
    expect(swing(true, false)).toBeGreaterThan(0.6)
    expect(swing(false, true)).toBeGreaterThan(0.1)
    expect(swing(false, true)).toBeLessThan(0.3)
    expect(swing(false, false)).toBe(0)
    expect(swing(true, true, true)).toBe(0)
  })
})
