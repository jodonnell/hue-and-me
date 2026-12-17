import { describe, expect, it } from 'vitest'
import {
  IDLE,
  blinking,
  headLag,
  idOf,
  idleGesture,
  rattle,
  standingIdle,
  stepStretch,
  type IdlePose,
} from '@/src/render/three/liveliness'

/* The small movements of the 3D store's people and machines. */

describe('blinking', () => {
  it('is brief, now and then, and not all together', () => {
    let shut = 0
    let together = 0
    const times = 60_000 / 10
    for (let i = 0; i < times; i++) {
      const eyes = [0, 1, 2, 3].map((who) => blinking(who, i * 10))
      if (eyes[0]) shut++
      if (eyes.every(Boolean)) together++
    }
    expect(shut / times).toBeGreaterThan(0.02)
    expect(shut / times).toBeLessThan(0.05)
    expect(together).toBe(0)
  })
})

describe('a head turning after its body', () => {
  it('trails, then catches up', () => {
    let lag = headLag(0, 0.4, 16, false)
    expect(lag).toBeLessThan(-0.2)
    for (let i = 0; i < 60; i++) lag = headLag(lag, 0, 16, false)
    expect(lag).toBe(0)
  })

  it('never twists far, nor the long way round, nor at all with reduced motion', () => {
    expect(Math.abs(headLag(0, 3, 0, false))).toBeLessThanOrEqual(0.5)
    expect(Math.abs(headLag(0, Math.PI * 2 - 0.1, 0, false))).toBeCloseTo(0.1)
    expect(headLag(0.3, 1, 16, true)).toBe(0)
  })
})

describe('a step', () => {
  it('stretches and presses the body, only when walking', () => {
    expect(stepStretch(Math.PI, 1)).toBeGreaterThan(1)
    expect(stepStretch(Math.PI / 2, 1)).toBeLessThan(1)
    expect(stepStretch(Math.PI, 0)).toBe(1)
  })
})

describe('a running shaker', () => {
  it('rattles only what stands beside it', () => {
    const shaker = { x: 5, y: 1, width: 1, height: 1 }
    expect(rattle(shaker, { x: 6, y: 1, width: 2, height: 1 })).toBeGreaterThan(0)
    expect(rattle(shaker, { x: 3, y: 1, width: 2, height: 1 })).toBeGreaterThan(0)
    expect(rattle(shaker, { x: 7, y: 1, width: 1, height: 1 })).toBe(0)
    expect(rattle(shaker, { x: 5, y: 4, width: 1, height: 1 })).toBe(0)
  })
})

describe('standing idle', () => {
  const LENGTHS: Record<IdlePose, number> = { lookRound: 2800, wipeHands: 1700 }
  const lengthOf = (pose: IdlePose) => LENGTHS[pose]
  /** Each gesture over `ms` of standing idle, as [pose, start], looked at every 50 ms (a tick). */
  function gestures(who: number, ms: number) {
    const found: [IdlePose, number][] = []
    let was: IdlePose | null = null
    for (let t = 0; t <= ms; t += 50) {
      const now = idleGesture(who, t, lengthOf)?.pose ?? null
      if (now && now !== was) found.push([now, t])
      was = now
    }
    return found
  }

  it('waits a few seconds first', () => {
    for (let who = 0; who < 50; who++) {
      for (let t = 0; t < IDLE.afterMs; t += 50) expect(idleGesture(who, t, lengthOf)).toBeNull()
    }
    expect(idleGesture(1, Number.NaN, lengthOf)).toBeNull()
  })

  it('is small and rare: a few each minute at most, well apart, of both kinds', () => {
    const hour = 60 * 60_000
    for (const id of ['p1', 'p2']) {
      const found = gestures(idOf(id), hour)
      expect(found.length).toBeGreaterThan(150)
      expect(found.length).toBeLessThan(300)
      expect(new Set(found.map(([pose]) => pose)).size).toBe(2)
      for (let i = 1; i < found.length; i++) {
        const [pose, start] = found[i - 1]
        expect(found[i][1] - (start + LENGTHS[pose])).toBeGreaterThanOrEqual(4000)
      }
    }
  })

  it('goes from the start of one to its end, then stands still', () => {
    const [[pose, seen]] = gestures(idOf('p1'), 60_000)
    const { atMs } = idleGesture(idOf('p1'), seen, lengthOf)!
    // (Seen within a tick of starting.)
    expect(atMs).toBeLessThan(50)
    const start = seen - atMs
    expect(idleGesture(idOf('p1'), start + 1000, lengthOf)).toEqual({ pose, atMs: 1000 })
    expect(idleGesture(idOf('p1'), start - 1, lengthOf)).toBeNull()
    expect(idleGesture(idOf('p1'), start + LENGTHS[pose], lengthOf)).toBeNull()
  })

  it('is each player in their own time, and the same on every screen', () => {
    const [p1, p2] = [gestures(idOf('p1'), 120_000), gestures(idOf('p2'), 120_000)]
    expect(p1).not.toEqual(p2)
    expect(gestures(idOf('p1'), 120_000)).toEqual(p1)
    expect(idOf('p1')).not.toBe(idOf('p2'))
  })
})

describe('who stands idle', () => {
  const idle = {
    moving: false,
    carrying: false,
    gesturing: false,
    atPanel: false,
    doing: 'nothing' as const,
  }

  it('is someone still, empty-handed and doing nothing', () => {
    expect(standingIdle(idle)).toBe(true)
    expect(standingIdle({ ...idle, doing: undefined })).toBe(true)
    for (const busy of ['moving', 'carrying', 'gesturing', 'atPanel'] as const) {
      expect(standingIdle({ ...idle, [busy]: true })).toBe(false)
    }
  })

  it('is never anyone at work, even work shown at rest (hammering from just out of reach)', () => {
    for (const doing of ['hammering', 'pouring', 'takingOrder'] as const) {
      expect(standingIdle({ ...idle, doing })).toBe(false)
    }
  })
})
