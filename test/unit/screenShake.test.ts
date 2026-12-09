import { SHAKES, createShaker, shakeEvent, shakeOffset } from '@/src/render/screenShake'
import { createGame, type GameState } from '@/src/sim'

function withDay(state: GameState, patch: Partial<GameState['day']>, lost?: number): GameState {
  const stats = lost === undefined ? state.day.stats : { ...state.day.stats, customersLost: lost }
  return { ...state, day: { ...state.day, ...patch, stats } }
}

describe('screen shake', () => {
  const open = withDay(createGame(1), { phase: 'open' })

  it('shakes when a customer walks out unserved, and at lights out with customers waiting', () => {
    expect(shakeEvent(null, open)).toBeNull()
    expect(shakeEvent(open, open)).toBeNull()
    expect(shakeEvent(open, withDay(open, {}, 1))).toBe('customerLost')
    expect(shakeEvent(open, withDay(open, { phase: 'afterHours' }, 1))).toBe('customerLost')
    const after = withDay(open, { phase: 'afterHours' })
    expect(shakeEvent(after, withDay(after, { phase: 'lightsOut' }, 3))).toBe('lightsOut')
    // Lights out with nobody waiting, a new day, or the results: nothing.
    expect(shakeEvent(after, withDay(after, { phase: 'lightsOut' }))).toBeNull()
    expect(shakeEvent(open, withDay(open, { number: 2 }, 1))).toBeNull()
    expect(shakeEvent(open, withDay(open, { phase: 'results' }, 1))).toBeNull()
  })

  it('wobbles a few pixels, dies away and stops', () => {
    const { amplitude, durationMs } = SHAKES.customerLost
    let biggest = 0
    for (let t = 0; t < durationMs; t += 5) {
      const { x, y } = shakeOffset('customerLost', t)
      biggest = Math.max(biggest, Math.abs(x), Math.abs(y))
      expect(Math.abs(x)).toBeLessThanOrEqual(amplitude)
    }
    expect(biggest).toBeGreaterThan(amplitude / 2)
    expect(shakeOffset('customerLost', durationMs)).toEqual({ x: 0, y: 0 })
    expect(shakeOffset('customerLost', 10)).toEqual(shakeOffset('customerLost', 10))
    expect(SHAKES.lightsOut.amplitude).toBeGreaterThan(amplitude)
    expect(SHAKES.lightsOut.amplitude).toBeLessThanOrEqual(10)
  })

  it('runs from the states drawn, and not at all when off (reduced motion)', () => {
    const shaker = createShaker()
    expect(shaker.update(open, 0, true)).toEqual({ x: 0, y: 0 })
    const lost = withDay(open, {}, 1)
    shaker.update(lost, 1000, true)
    expect(shaker.update(lost, 1040, true)).toEqual(shakeOffset('customerLost', 40))
    expect(shaker.update(lost, 2000, true)).toEqual({ x: 0, y: 0 })

    const off = createShaker()
    off.update(open, 0, false)
    expect(off.update(lost, 10, false)).toEqual({ x: 0, y: 0 })
    expect(off.update(lost, 40, true)).toEqual({ x: 0, y: 0 })
    // Turning it off stops a shake at once.
    const stopped = createShaker()
    stopped.update(open, 0, true)
    stopped.update(lost, 10, true)
    expect(stopped.update(lost, 30, false)).toEqual({ x: 0, y: 0 })
    expect(stopped.update(lost, 40, true)).toEqual({ x: 0, y: 0 })
  })
})
