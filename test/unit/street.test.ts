import { MeshStandardMaterial, ShaderLib } from 'three'
import { describe, expect, it } from 'vitest'
import { createGame } from '@/src/sim'
import { brushed, createAir, glassy, snowed, translucent } from '@/src/render/three/finishes'
import { insideMap } from '@/src/render/three/precipitation'
import { carsAt, stepStreetlight, streetlightGlow } from '@/src/render/three/street'

/* Outside the 3D store: its street, and where the weather may fall. */

describe('passing cars', () => {
  it('drive steadily along their lanes, each lane one way, with quiet spells', () => {
    let seen = 0
    const wrong: string[] = []
    let last = carsAt(0, 21)
    for (let ms = 50; ms < 600_000; ms += 50) {
      const now = carsAt(ms, 21)
      now.forEach((car, lane) => {
        const before = last[lane]
        if (car) {
          seen++
          if (car.ahead !== (lane === 0 ? 1 : -1)) wrong.push(`${ms}: the wrong way`)
        }
        if (car && before) {
          const went = (car.x - before.x) * car.ahead
          if (Math.abs(went - 0.35) > 1e-5) wrong.push(`${ms}: went ${went}`)
          if (car.look !== before.look) wrong.push(`${ms}: changed colour`)
        }
        // They come from and go to far past the store.
        if (car && !before) expect(Math.abs(car.x - 10.5)).toBeGreaterThan(40)
      })
      last = now
    }
    expect(wrong).toEqual([])
    const share = seen / (2 * 12_000)
    expect(share).toBeGreaterThan(0.2)
    expect(share).toBeLessThan(0.6)
  })
})

describe('streetlights', () => {
  const off = { on: false, sinceMs: -Infinity }

  it('come on at dusk, not all at once, and stay on through small changes', () => {
    const on = (dark: number) =>
      Array.from({ length: 10 }, (_, i) => stepStreetlight(off, i, dark, 0).on)
    expect(on(0.3)).not.toContain(true)
    expect(on(0.7)).not.toContain(false)
    expect(new Set(on(0.58)).size).toBe(2)
    const lit = stepStreetlight(off, 0, 0.7, 5)
    expect(stepStreetlight(lit, 0, 0.69, 10)).toBe(lit)
    expect(stepStreetlight(lit, 0, 0.2, 10).on).toBe(false)
  })

  it('warm up in a moment, or at once with reduced motion', () => {
    const lamp = { on: true, sinceMs: 1000 }
    expect(streetlightGlow(lamp, 1000, false)).toBeLessThan(0.05)
    expect(streetlightGlow(lamp, 1000, true)).toBe(1)
    expect(streetlightGlow(lamp, 5000, false)).toBe(1)
    expect(streetlightGlow(off, 5000, false)).toBe(0)
  })
})

describe('where rain and snow may fall', () => {
  it('is nowhere in the store, with a margin round it', () => {
    const { layout } = createGame(1)
    const { data, w, h } = insideMap(layout)
    expect(data).toHaveLength(w * h)
    for (const { x, y } of layout.stations) {
      for (const dx of [-1, 0, 1]) {
        for (const dy of [-1, 0, 1]) expect(data[(y + dy + 1) * w + x + dx + 1]).toBe(255)
      }
    }
  })
})

describe('the finishes added to three.js’s shaders', () => {
  it('all find their place in it, which a new version could move', () => {
    const { fragmentShader, vertexShader } = ShaderLib.standard
    const material = () => new MeshStandardMaterial()
    for (const made of [
      brushed(material()),
      glassy(material()),
      translucent(material(), createAir()),
      snowed(material(), createAir()),
    ]) {
      const shader = { fragmentShader, vertexShader, uniforms: {} }
      made.onBeforeCompile(shader as never, undefined as never)
      // The shared functions, and the effect itself: each chunk is kept, with more after it.
      const added = shader.fragmentShader.split('#include').length
      expect(added).toBe(fragmentShader.split('#include').length)
      expect(shader.fragmentShader).not.toBe(fragmentShader)
      expect(shader.fragmentShader).toMatch(/behind =|float edge =|float rough =|float cover =/)
    }
  })
})
