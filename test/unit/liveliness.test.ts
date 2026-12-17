import { describe, expect, it } from 'vitest'
import { blinking, headLag, rattle, stepStretch } from '@/src/render/three/liveliness'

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
