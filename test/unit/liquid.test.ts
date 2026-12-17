import { describe, expect, it } from 'vitest'
import { CONFIG, OUNCE_UNITS } from '@/src/sim'
import { ART_HEIGHTS } from '@/src/render/artHeights'
import {
  LEVEL_SLOSH,
  NEW_STREAM,
  STILL_SURFACE,
  SWIRL_MS,
  paintLevel,
  stepSlosh,
  stepStream,
  stepSurface,
  type Stream,
} from '@/src/render/three/liquid'

/* How paint moves in the 3D store. */

const FRAME = 1000 / 60
const mix = (water: number, blue = 0) => ({
  water,
  resin: 0,
  scoops: 0,
  ounces: { white: 0, yellow: 0, blue, red: 0, black: 0 },
})

describe('the paint in a can', () => {
  it('rises with everything poured in, and never over the rim', () => {
    const full = CONFIG.mixing.canCapacityOunces * OUNCE_UNITS
    const levels = [0, full / 4, full / 2, full, full * 2].map((n) => paintLevel(mix(n), CONFIG))
    for (let i = 1; i < 4; i++) expect(levels[i]).toBeGreaterThan(levels[i - 1])
    expect(levels[4]).toBe(levels[3])
    expect(levels[3]).toBeLessThan(ART_HEIGHTS.can)
    expect(paintLevel(mix(100, 100), CONFIG)).toBe(paintLevel(mix(200), CONFIG))
  })

  it('swirls while a pigment pours, then shows only its true colour', () => {
    let surface = STILL_SURFACE
    for (let t = 0; t < 500; t += FRAME) surface = stepSurface(surface, 1, FRAME, false)
    expect(surface.swirl).toBeGreaterThan(0.5)
    expect(surface.ripple).toBeGreaterThan(0.5)
    for (let t = 0; t < SWIRL_MS + FRAME; t += FRAME) {
      surface = stepSurface(surface, 0, FRAME, false)
    }
    expect(surface).toBe(STILL_SURFACE)
  })

  it('is at rest with reduced motion', () => {
    expect(stepSurface({ ripple: 1, swirl: 1, turn: 3 }, 1, FRAME, true)).toBe(STILL_SURFACE)
  })
})

describe('a pouring stream', () => {
  const pour = (stream: Stream, flow: number, ms: number) => {
    let now: Stream | null = stream
    for (let t = 0; now && t < ms; t += FRAME) now = stepStream(now, flow, FRAME, false)
    return now
  }

  it('reaches the can, runs, and falls in after pouring stops', () => {
    const started = pour(NEW_STREAM, 1, 60)
    expect(started?.head).toBeGreaterThan(0)
    expect(started?.head).toBeLessThan(1)
    const running = pour(NEW_STREAM, 1, 500)
    expect(running).toEqual({ head: 1, tail: 0, flow: 1 })
    const ending = pour(running!, 0, 60)
    expect(ending?.tail).toBeGreaterThan(0)
    expect(ending?.flow).toBe(1)
    expect(pour(running!, 0, 500)).toBeNull()
  })

  it('starts at the canister again when poured before the last of it has landed', () => {
    const again = stepStream({ head: 1, tail: 0.5, flow: 1 }, 1, FRAME, false)
    expect(again?.tail).toBe(0)
    expect(again?.head).toBeLessThan(0.2)
    // Even when the next frame comes long after.
    expect(stepStream({ head: 1, tail: 0.5, flow: 1 }, 1, 60_000, false)?.head).toBe(1)
  })

  it('is simply there or not with reduced motion', () => {
    expect(stepStream(NEW_STREAM, 0.5, FRAME, true)).toEqual({ head: 1, tail: 0, flow: 0.5 })
    expect(stepStream({ head: 1, tail: 0, flow: 1 }, 0, FRAME, true)).toBeNull()
  })
})

describe('sloshing', () => {
  it.each([FRAME, 90, 5000])('piles up behind a can that sets off, then settles (%d ms)', (ms) => {
    let slosh = stepSlosh(LEVEL_SLOSH, 3, 0, ms, false)
    expect(slosh.x).toBeLessThan(0)
    for (let i = 0; i < 600; i++) {
      slosh = stepSlosh(slosh, 0, 0, ms, false)
      expect(Math.abs(slosh.x)).toBeLessThanOrEqual(0.2)
    }
    expect(slosh).toBe(LEVEL_SLOSH)
  })

  it('stays level with reduced motion', () => {
    expect(stepSlosh({ x: 0.1, z: 0, vx: 1, vz: 0 }, 5, 5, FRAME, true)).toBe(LEVEL_SLOSH)
  })
})
