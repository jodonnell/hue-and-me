// @vitest-environment node
import { createSnapshotTimeline } from '../../src/session/snapshotTimeline'
import { createGame, type GameState } from '../../src/sim'

const base = createGame(1)
const at = (tick: number): GameState => ({ ...base, tick })

function timeline(first = at(10)) {
  return createSnapshotTimeline({
    first,
    stepMs: 50,
    delayTicks: 2,
    snapTicks: 10,
    bufferSize: 8,
  })
}

describe('snapshot timeline', () => {
  it('draws the only snapshot it has', () => {
    const t = timeline()
    const sample = t.sample(0)
    expect(sample.from.tick).toBe(10)
    expect(sample.to.tick).toBe(10)
    expect(sample.alpha).toBe(1)
  })

  it('keeps a couple of ticks behind the newest snapshot while they keep coming', () => {
    const t = timeline()
    expect(t.renderTick).toBe(8)
    // One snapshot per tick for two seconds; the clock eases from 8 to 2 behind the newest.
    for (let tick = 11; tick <= 50; tick++) {
      t.add(at(tick))
      t.sample((tick - 10) * 50)
    }
    expect(t.renderTick).toBeGreaterThan(47.5)
    expect(t.renderTick).toBeLessThan(48.5)
  })

  it('interpolates between the snapshots either side of the render clock', () => {
    const t = timeline(at(0))
    for (let tick = 1; tick <= 20; tick++) t.add(at(tick))
    t.sample(0) // snaps to 18 (20 is more than snapTicks ahead)
    expect(t.renderTick).toBe(18)
    t.add(at(21))
    const sample = t.sample(25)
    expect(sample.from.tick).toBe(18)
    expect(sample.to.tick).toBe(19)
    expect(sample.alpha).toBeGreaterThan(0.5)
    expect(sample.alpha).toBeLessThan(0.7)
  })

  it('bridges skipped snapshots', () => {
    const t = timeline(at(0))
    t.add(at(20))
    t.add(at(24))
    t.sample(0)
    expect(t.renderTick).toBe(22)
    const sample = t.sample(0)
    expect([sample.from.tick, sample.to.tick, sample.alpha]).toEqual([20, 24, 0.5])
  })

  it('ignores snapshots no newer than the newest', () => {
    const t = timeline()
    expect(t.add(at(12))).toBe(true)
    expect(t.add(at(12))).toBe(false)
    expect(t.add(at(11))).toBe(false)
  })

  it('never runs past the newest snapshot when they stop coming', () => {
    const t = timeline()
    t.add(at(11))
    for (let now = 0; now <= 5000; now += 16) t.sample(now)
    expect(t.renderTick).toBe(11)
    expect(t.sample(6000).from.tick).toBe(11)
  })

  it('keeps only the newest snapshots', () => {
    const t = timeline(at(0))
    for (let tick = 1; tick <= 100; tick++) t.add(at(tick))
    // Asked for a time long gone, it draws the oldest it kept.
    const sample = t.sample(0)
    expect(sample.from.tick).toBeGreaterThanOrEqual(93)
  })
})
