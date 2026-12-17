import { MeshBasicMaterial, MeshStandardMaterial, ShaderLib, Vector4 } from 'three'
import { describe, expect, it } from 'vitest'
import { createGame } from '@/src/sim'
import {
  brushed,
  createAir,
  glassy,
  screenLit,
  snowed,
  translucent,
} from '@/src/render/three/finishes'
import { insideMap } from '@/src/render/three/precipitation'
import { carsAt, stepStreetlights, streetlightGlow } from '@/src/render/three/street'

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
  it('come on at dusk, and stay on through small changes', () => {
    const off = stepStreetlights(null, 0.3, 0)
    expect(off.on).toBe(false)
    const lit = stepStreetlights(off, 0.55, 5000)
    expect(lit).toEqual({ on: true, sinceMs: 5000 })
    expect(stepStreetlights(lit, 0.46, 6000)).toBe(lit)
    expect(stepStreetlights(lit, 0.2, 6000).on).toBe(false)
  })

  it('warm up in a moment, one after another, or at once with reduced motion', () => {
    const lit = { on: true, sinceMs: 1000 }
    const glows = (ms: number, still = false) =>
      [0, 1, 2, 3].map((i) => streetlightGlow(lit, i, ms, still))
    expect(glows(1000)).toEqual([0, 0, 0, 0])
    expect(new Set(glows(2000)).size).toBe(4)
    expect(glows(4000)).toEqual([1, 1, 1, 1])
    expect(glows(1000, true)).toEqual([1, 1, 1, 1])
  })

  it('are already on when the store is drawn at night, as after a rebuild', () => {
    expect(streetlightGlow(stepStreetlights(null, 1, 5000), 0, 5000, false)).toBe(1)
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
  it('all find their place in them, which a new version could move', () => {
    const standard = () => new MeshStandardMaterial()
    const air = createAir()
    const cases = [
      [brushed(standard()), ShaderLib.standard, [/float rough =/]],
      [glassy(standard()), ShaderLib.standard, [/float edge =/]],
      [
        glassy(standard(), { uMist: { value: 0 }, uPane: { value: new Vector4() } }),
        ShaderLib.standard,
        [/float edge =/, /float mist = /, /float mistAt\(/],
      ],
      [snowed(standard(), air), ShaderLib.standard, [/float cover =/]],
      [translucent(standard(), air), ShaderLib.standard, [/float behind =/, /vec2 sway =/]],
      [
        translucent(standard(), air, true),
        ShaderLib.standard,
        [/vec2 sway =/, /uTime \* 0\.0032 \+ uv\.x;/],
      ],
      [screenLit(new MeshBasicMaterial(), air), ShaderLib.basic, [/float sweep =/, /vUp = mv/]],
    ] as const
    for (const [material, { vertexShader, fragmentShader }, effects] of cases) {
      const shader = { vertexShader, fragmentShader, uniforms: {} }
      material.onBeforeCompile(shader as never, undefined as never)
      const code = shader.vertexShader + shader.fragmentShader
      for (const effect of effects) expect(code).toMatch(effect)
    }
  })
})
