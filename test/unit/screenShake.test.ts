import { Graphics } from 'pixi.js'
import { MACHINE_TAGS } from '@/src/render'
import { drawTagIcon } from '@/src/render/machineGauges'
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

describe('machine state tags', () => {
  it('give every state (the UI spec list, and paused) its own word and icon shape', () => {
    const tags = Object.values(MACHINE_TAGS)
    expect(Object.keys(MACHINE_TAGS).sort()).toEqual(
      [
        'available',
        'occupied',
        'processing',
        'paused',
        'complete',
        'missingIngredients',
        'invalid',
      ].sort()
    )
    expect(new Set(tags.map((t) => t.text)).size).toBe(tags.length)
    expect(new Set(tags.map((t) => t.icon)).size).toBe(tags.length)
  })

  it('draws each icon at about its size', () => {
    for (const { icon } of Object.values(MACHINE_TAGS)) {
      const g = new Graphics()
      drawTagIcon(g, icon, 13, 0x000000)
      expect(g.bounds.width, icon).toBeGreaterThan(8)
      expect(g.bounds.width, icon).toBeLessThan(18)
      expect(g.bounds.height, icon).toBeGreaterThan(8)
      g.destroy()
    }
  })
})
