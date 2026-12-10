// @vitest-environment node
import { CONFIG, tickDurationMs, ticksPerSnapshot, type Config } from '../../src/sim/config'

describe('sim config', () => {
  it('has positive movement speed, tick rate and snapshot rate', () => {
    expect(CONFIG.movementSpeed).toBeGreaterThan(0)
    expect(CONFIG.tickRate).toBeGreaterThan(0)
    expect(CONFIG.snapshotRate).toBeGreaterThan(0)
  })

  it('sends snapshots on whole ticks, no faster than the sim runs', () => {
    expect(CONFIG.snapshotRate).toBeLessThanOrEqual(CONFIG.tickRate)
    expect(Number.isInteger(ticksPerSnapshot())).toBe(true)
  })

  it('derives the tick duration and snapshot interval', () => {
    const config: Config = { ...CONFIG, tickRate: 20, snapshotRate: 10 }
    expect(tickDurationMs(config)).toBe(50)
    expect(ticksPerSnapshot(config)).toBe(2)
    expect(tickDurationMs()).toBe(1000 / CONFIG.tickRate)
  })
})
