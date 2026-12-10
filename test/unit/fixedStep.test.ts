// @vitest-environment node
import { createFixedStepClock } from '@/src/session/fixedStep'

function setup(maxCatchUpSteps?: number) {
  let steps = 0
  const clock = createFixedStepClock({ stepMs: 50, step: () => steps++, maxCatchUpSteps })
  return { clock, steps: () => steps }
}

describe('fixed-step clock', () => {
  it('runs one step per elapsed step length and carries the remainder', () => {
    const { clock, steps } = setup()
    clock.reset(1000)
    expect(clock.advance(1049)).toBe(0)
    expect(clock.advance(1050)).toBe(1)
    expect(clock.advance(1130)).toBe(1)
    expect(clock.advance(1150)).toBe(1)
    expect(steps()).toBe(3)
  })

  it('starts counting on the first advance if never reset', () => {
    const { clock, steps } = setup()
    expect(clock.advance(5000)).toBe(0)
    expect(clock.advance(5100)).toBe(2)
    expect(steps()).toBe(2)
  })

  it('reports how far between steps the present is', () => {
    const { clock } = setup()
    clock.reset(0)
    clock.advance(60)
    expect(clock.alpha(60)).toBeCloseTo(0.2)
    expect(clock.alpha(80)).toBeCloseTo(0.6)
    expect(clock.alpha(500)).toBe(1)
  })

  it('caps catch-up after a stall and drops the backlog', () => {
    const { clock, steps } = setup(3)
    clock.reset(0)
    expect(clock.advance(10_000)).toBe(3)
    expect(clock.alpha(10_000)).toBeLessThan(1)
    expect(clock.advance(10_050)).toBeLessThanOrEqual(2)
    expect(steps()).toBeLessThanOrEqual(5)
  })

  it('ignores time going backwards', () => {
    const { clock, steps } = setup()
    clock.reset(100)
    expect(clock.advance(50)).toBe(0)
    expect(clock.alpha(50)).toBe(0)
    expect(steps()).toBe(0)
  })

  it('rejects a non-positive step length', () => {
    expect(() => createFixedStepClock({ stepMs: 0, step: () => {} })).toThrow(RangeError)
  })
})
