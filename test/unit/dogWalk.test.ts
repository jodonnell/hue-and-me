import { describe, expect, it } from 'vitest'
import { DOG_WALK, createDogWalk, tailWag, type Walked } from '@/src/render/three/dogWalk'

/* A customer's dog (characters plan, 5.4): it follows the way they came and sits at their heel. */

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
      const place = dog.step(frame, 1, FRAME, false)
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

  it('comes up to their heel and sits while they stand, behind them as they face, and to its side', () => {
    for (const side of [1, -1] as const) {
      const dog = createDogWalk()
      const path = walkPath([
        [3, 6],
        [3, 2],
      ])
      for (const frame of path) dog.step(frame, side, FRAME, false)
      const last = path[path.length - 1]
      let sat = 0
      for (const frame of standing(last, 90)) sat = dog.step(frame, side, FRAME, false).sit
      expect(sat).toBe(1)
      const { x, y } = dog.place
      // They face north (-y): behind them is south, their left (side 1) is west.
      expect(y - last.y).toBeCloseTo(DOG_WALK.sitBack, 2)
      expect((x - last.x) * -side).toBeCloseTo(DOG_WALK.sitAside, 2)
    }
  })

  it('stays sat where it is as they turn round on the spot (to the register)', () => {
    const dog = createDogWalk()
    const at: Walked = { x: 2, y: 2, facing: Math.PI, moving: false }
    dog.step({ ...at, moving: true }, 1, FRAME, false)
    for (let i = 0; i < 60; i++) dog.step(at, 1, FRAME, false)
    const before = { ...dog.place }
    for (let i = 0; i < 30; i++) dog.step({ ...at, facing: Math.PI / 2 }, 1, FRAME, false)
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
      dog.step(frame, 1, FRAME, false)
    }
    let sit = 1
    for (const frame of path) sit = dog.step(frame, 1, FRAME, false).sit
    expect(sit).toBe(0)
    expect(Math.hypot(dog.place.x - 2, dog.place.y - 4)).toBeLessThan(DOG_WALK.behind + 0.1)
  })

  it('never trots faster than its top speed, but is there at once after a jump', () => {
    const dog = createDogWalk()
    const at: Walked = { x: 1, y: 1, facing: 0, moving: false }
    dog.step(at, 1, FRAME, false)
    let last = { ...dog.place }
    for (const frame of walkPath([
      [1, 1],
      [1, 3],
    ])) {
      const place = dog.step(frame, 1, FRAME, false)
      expect(Math.hypot(place.x - last.x, place.y - last.y)).toBeLessThanOrEqual(
        (DOG_WALK.speed * FRAME) / 1000 + 1e-9
      )
      last = { ...place }
    }
    // A screen that missed a while: they're far off now.
    dog.step({ x: 9, y: 9, facing: 0, moving: false }, 1, FRAME, false)
    expect(Math.hypot(dog.place.x - 9, dog.place.y - 9)).toBeLessThan(DOG_WALK.sitBack + 0.3)
  })

  it('with reduced motion goes straight to where it ends up, and sits at once', () => {
    const dog = createDogWalk()
    dog.step({ x: 2, y: 2, facing: Math.PI, moving: true }, -1, FRAME, true)
    const place = dog.step({ x: 2, y: 2, facing: Math.PI, moving: false }, -1, FRAME, true)
    expect(place.sit).toBe(1)
    expect(place.moved).toBe(0)
    expect(place.y - 2).toBeCloseTo(DOG_WALK.sitBack, 6)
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
