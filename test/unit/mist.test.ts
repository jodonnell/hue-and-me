// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { MIST, MIST_GLSL, mistAt, mistOn } from '@/src/render/three/mist'
import { WEATHERS, WEATHER_LOOKS, stepWeather } from '@/src/render/three/weather'

/* Misted-up glass on wet and cold days (6.2 of the characters plan). */

describe('mistOn', () => {
  it('mists the glass on rainy, stormy, foggy and snowy days only', () => {
    for (const weather of WEATHERS) {
      const mist = mistOn(WEATHER_LOOKS[weather], 0)
      if (['rain', 'storm', 'fog', 'snow', 'snowstorm'].includes(weather))
        expect(mist).toBeGreaterThan(0.4)
      else expect(mist).toBe(0)
    }
  })

  it('is thickest at opening and closing, a little thinner at midday', () => {
    const fog = WEATHER_LOOKS.fog
    expect(mistOn(fog, 0)).toBeCloseTo(mistOn(fog, 1))
    expect(mistOn(fog, 0.5)).toBeCloseTo(mistOn(fog, 0) * (1 - MIST.midday))
    expect(mistOn(fog, -1)).toBe(mistOn(fog, 0))
  })

  it('comes and goes with the weather as it eases between days', () => {
    let look = WEATHER_LOOKS.clear
    const seen: number[] = []
    for (let i = 0; i < 8; i++) {
      look = stepWeather(look, WEATHER_LOOKS.rain, 300, false)
      seen.push(mistOn(look, 0))
    }
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1])
    expect(seen[0]).toBeLessThan(seen.at(-1)!)
  })
})

describe('mistAt', () => {
  it('leaves the middle of the pane clear', () => {
    expect(mistAt(0.5, 0.5, 1)).toBe(0)
    expect(mistAt(0.6, 0.6, 1)).toBe(0)
  })

  it('is thickest at the edges and corners, and never hides the view outright', () => {
    for (const [u, v] of [
      [0, 0.5],
      [1, 0.5],
      [0.5, 0],
      [0.5, 1],
      [0, 0],
      [1, 1],
    ]) {
      expect(mistAt(u, v, 1)).toBeGreaterThan(mistAt(0.5 + (u - 0.5) / 2, 0.5 + (v - 0.5) / 2, 1))
      expect(mistAt(u, v, 1)).toBeLessThanOrEqual(MIST.most)
    }
    expect(mistAt(0, 0, 1)).toBeCloseTo(MIST.most)
  })

  it('reaches further in low on the pane than high', () => {
    expect(mistAt(0.5, 0.15, 1)).toBeGreaterThan(mistAt(0.5, 0.85, 1))
  })

  it('goes with how misted the glass is', () => {
    expect(mistAt(0, 0.5, 0)).toBe(0)
    expect(mistAt(0, 0.5, 0.5)).toBeCloseTo(mistAt(0, 0.5, 1) / 2)
  })
})

describe('MIST_GLSL', () => {
  it('works out the same sums as mistAt, with its numbers (change the two together)', () => {
    const code = MIST_GLSL.replace(/\s+/g, ' ')
    expect(code).toContain('vec2 off = abs(uv - 0.5) * 2.0;')
    expect(code).toContain('float far = 0.6 * max(off.x, off.y) + 0.4 * length(off) * 0.70710678;')
    expect(code).toContain(
      `float reach = far + ${MIST.low.toFixed(3)} * (1.0 - clamp(uv.y, 0.0, 1.0));`
    )
    expect(code).toContain(
      `return clamp(amount, 0.0, 1.0) * ${MIST.most.toFixed(3)} * mottle * smoothstep(${MIST.clear.toFixed(3)}, 1.0, reach);`
    )
  })
})
