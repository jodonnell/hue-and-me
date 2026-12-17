// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { RIG_CONFIG, stepBlend } from '@/src/render/characterRig'

describe('stepBlend', () => {
  it('eases into a walk and out of it, within 0..1', () => {
    expect(stepBlend(0, true, RIG_CONFIG.blendMs / 2)).toBeCloseTo(0.5)
    expect(stepBlend(0.5, true, RIG_CONFIG.blendMs)).toBe(1)
    expect(stepBlend(0.5, false, RIG_CONFIG.blendMs / 2)).toBeCloseTo(0)
    expect(stepBlend(0, false, 1000)).toBe(0)
  })
})
