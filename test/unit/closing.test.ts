import { entranceDoorways, planLamps } from '@/src/render'
import {
  CLOSING,
  closingDark,
  createClosingClock,
  lampSwitch,
  lampsOutEnd,
  lampsOutTimes,
  mixAmbience,
  resultsLift,
  resultsLitMs,
} from '@/src/render/closing'
import { AMBIENCE } from '@/src/render/lighting'
import {
  CONFIG,
  createStoreLayout,
  expansionRows,
  secondsToTicks,
  type DayPhase,
  type DayState,
} from '@/src/sim'

const layout = createStoreLayout(CONFIG.store)
const grown = createStoreLayout({ ...CONFIG.store, rows: expansionRows(4, CONFIG) })
/** The starting store with a second doorway at the other end of its front. */
const twoDoors = createStoreLayout({
  ...CONFIG.store,
  rows: CONFIG.store.rows.map((row, y, rows) => (y === rows.length - 1 ? '#EE########EE#' : row)),
})

/** A lamp's place (tiles), as `closing.ts` puts it. */
const lampAt = ({ face, along }: { face: string; along: number }) =>
  face === 'south' ? { x: along + 0.5, y: 1.3 } : { x: 1.3, y: along + 0.5 }

/** Each lamp's distance from its nearest door. */
function distances(l: typeof layout): number[] {
  const doors = entranceDoorways(l)
  return planLamps(l).map((lamp) => {
    const at = lampAt(lamp)
    return Math.min(...doors.map((d) => Math.hypot(at.x - (d.x + d.width / 2), at.y - (d.y + 0.5))))
  })
}

describe('lamps going out at lights out', () => {
  it.each([
    ['the starting store', layout],
    ['a store with every expansion', grown],
    ['a store with two doors', twoDoors],
  ])('go one by one, furthest from a door first, in %s', (_, l) => {
    const times = lampsOutTimes(l)
    const far = distances(l)
    expect(times).toHaveLength(planLamps(l).length)
    expect(Math.min(...times)).toBe(0)
    expect(Math.max(...times)).toBeLessThanOrEqual(CLOSING.mostMs + 1e-9)
    const order = times.map((t, i) => [t, i]).sort((a, b) => a[0] - b[0])
    for (let k = 1; k < order.length; k++) {
      const [t, lamp] = order[k]
      const [before, earlier] = order[k - 1]
      // One at a time, and never one nearer a door before one further.
      expect(t - before).toBeGreaterThan(50)
      expect(far[lamp]).toBeLessThanOrEqual(far[earlier] + 1e-9)
    }
  })

  it('end with the lamp nearest each door, wherever the doors are', () => {
    expect(entranceDoorways(twoDoors)).toHaveLength(2)
    const times = lampsOutTimes(twoDoors)
    const far = distances(twoDoors)
    const last = times.indexOf(Math.max(...times))
    expect(far[last]).toBe(Math.min(...far))
  })

  it('are the same every time for a layout', () => {
    expect(lampsOutTimes(grown)).toEqual(lampsOutTimes(grown))
  })

  it('space further apart lamps further apart in time, within the most', () => {
    const times = lampsOutTimes(layout)
    const sorted = [...times].sort((a, b) => a - b)
    const gaps = sorted.slice(1).map((t, i) => t - sorted[i])
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(CLOSING.leastGapMs - 1e-9)
    expect(lampsOutEnd(times)).toBe(sorted.at(-1)! + CLOSING.offMs)
    expect(lampsOutEnd([])).toBe(0)
  })

  it('each dim quickly from on to off, or at once with reduced motion', () => {
    expect(lampSwitch(300, 299, false)).toBe(1)
    const half = lampSwitch(300, 300 + CLOSING.offMs / 2, false)
    expect(half).toBeGreaterThan(0)
    expect(half).toBeLessThan(0.5)
    expect(lampSwitch(300, 300 + CLOSING.offMs, false)).toBe(0)
    expect(lampSwitch(300, 0, true)).toBe(0)
    expect(lampSwitch(300, -1, true)).toBe(1)
  })
})

describe('the light at closing time', () => {
  const times = lampsOutTimes(layout)
  const end = lampsOutEnd(times)

  it('darkens as the lamps go, from after hours to lights out', () => {
    expect(closingDark('lightsOut', -10, times, false)).toBe(0)
    const midway = closingDark('lightsOut', end / 2, times, false)!
    expect(midway).toBeGreaterThan(0)
    expect(midway).toBeLessThan(1)
    expect(closingDark('lightsOut', end, times, false)).toBe(1)
    expect(closingDark('lightsOut', 0, times, true)).toBe(1)
  })

  it('stays dark into the results a moment, then the results have their own light', () => {
    // An empty store goes to the results a tick after lights out.
    expect(closingDark('results', 50, times, false)).toBeLessThan(1)
    expect(closingDark('results', end + CLOSING.darkMs - 1, times, false)).toBe(1)
    expect(closingDark('results', end + CLOSING.darkMs, times, false)).toBeNull()
    expect(closingDark('results', null, times, false)).toBeNull()
  })

  it('is the phase’s own the rest of the day, and dark at lights out without a time', () => {
    for (const phase of ['beforeOpening', 'open', 'afterHours'] as DayPhase[]) {
      expect(closingDark(phase, 100, times, false)).toBeNull()
    }
    expect(closingDark('lightsOut', null, times, false)).toBe(1)
    expect(closingDark('lightsOut', 10, [], false)).toBe(1)
  })

  it('mixes two lights', () => {
    const out = { ...AMBIENCE.open }
    expect(mixAmbience(AMBIENCE.afterHours, AMBIENCE.lightsOut, 0, out)).toEqual(
      AMBIENCE.afterHours
    )
    mixAmbience(AMBIENCE.afterHours, AMBIENCE.lightsOut, 0.5, out)
    expect(out.lamps).toBeCloseTo((AMBIENCE.afterHours.lamps + AMBIENCE.lightsOut.lamps) / 2)
  })
})

describe('the closing clock', () => {
  const tickMs = 1000 / CONFIG.tickRate
  const outTicks = secondsToTicks(CONFIG.days.lightsOutSeconds, CONFIG)
  const day = (phase: DayPhase, ticksLeft: number | null = null, number = 1) =>
    ({ number, phase, ticksLeft }) as DayState

  it('knows when the lights went out from the lights-out timer, however late it joined', () => {
    const late = createClosingClock(CONFIG)
    const times = late.update({ tick: 500, day: day('lightsOut', outTicks - 30) })
    expect(times.lightsOutMs).toBe(470 * tickMs)
    expect(times.resultsMs).toBeNull()
  })

  it('times the results from when they came, seen from lights out', () => {
    const clock = createClosingClock(CONFIG)
    clock.update({ tick: 99, day: day('afterHours', 1) })
    clock.update({ tick: 100, day: day('lightsOut', outTicks) })
    clock.update({ tick: 140, day: day('lightsOut', outTicks - 40) })
    const times = clock.update({ tick: 141, day: day('results') })
    expect(times).toEqual({ lightsOutMs: 100 * tickMs, resultsMs: 141 * tickMs })
    // And keeps them through the results.
    expect(clock.update({ tick: 900, day: day('results') })).toEqual(times)
  })

  it('puts a lights out it skipped a tick before the results', () => {
    const clock = createClosingClock(CONFIG)
    clock.update({ tick: 98, day: day('afterHours', 3) })
    const times = clock.update({ tick: 101, day: day('results') })
    expect(times).toEqual({ lightsOutMs: 100 * tickMs, resultsMs: 101 * tickMs })
  })

  it('knows neither after a long gap, or joining at the results', () => {
    const gap = createClosingClock(CONFIG)
    gap.update({ tick: 100, day: day('lightsOut', outTicks) })
    expect(gap.update({ tick: 100 + CLOSING.seenTicks + 40, day: day('results') })).toEqual({
      lightsOutMs: null,
      resultsMs: null,
    })
    const joined = createClosingClock(CONFIG)
    expect(joined.update({ tick: 5000, day: day('results') })).toEqual({
      lightsOutMs: null,
      resultsMs: null,
    })
  })

  it('forgets them at the next day', () => {
    const clock = createClosingClock(CONFIG)
    clock.update({ tick: 100, day: day('lightsOut', outTicks) })
    clock.update({ tick: 101, day: day('results') })
    expect(clock.update({ tick: 102, day: day('beforeOpening', null, 2) })).toEqual({
      lightsOutMs: null,
      resultsMs: null,
    })
  })
})

describe('how long the results have been lit', () => {
  const times = lampsOutTimes(layout)
  const lit = lampsOutEnd(times) + CLOSING.darkMs

  it('counts from when the light came back up, or the results came if later', () => {
    const soon = { lightsOutMs: 1000, resultsMs: 1050 }
    expect(resultsLitMs('results', soon, times, 1000 + lit + 300)).toBeCloseTo(300)
    const late = { lightsOutMs: 1000, resultsMs: 1000 + lit + 2000 }
    expect(resultsLitMs('results', late, times, 1000 + lit + 2500)).toBeCloseTo(500)
  })

  it('is long over at results not seen coming, and nothing at other times', () => {
    expect(resultsLitMs('results', { lightsOutMs: null, resultsMs: null }, times, 9)).toBe(Infinity)
    expect(resultsLitMs('results', { lightsOutMs: null, resultsMs: 400 }, times, 900)).toBe(500)
    expect(resultsLitMs('open', { lightsOutMs: 1, resultsMs: 2 }, times, 9)).toBeNull()
  })
})

describe('making room for the players under the results', () => {
  const cover = { x: 400, y: 50, width: 600, height: 400 }
  const view = { width: 1440, height: 900 }
  const box = (x: number, y: number) => ({ x, y, width: 60, height: 140 })

  it('moves the store down just enough to show whoever is behind the panel', () => {
    expect(resultsLift([box(500, 300), box(700, 380)], cover, view, 20)).toBe(470 - 300)
  })

  it("leaves it where it is when nobody's behind it", () => {
    expect(resultsLift([box(100, 300), box(500, 600)], cover, view, 20)).toBe(0)
    expect(resultsLift([], cover, view, 20)).toBe(0)
  })

  it('never moves anyone off the bottom', () => {
    // One stands behind the panel, the other near the bottom already.
    expect(resultsLift([box(500, 200), box(100, 700)], cover, view, 20)).toBe(900 - 20 - 840)
    expect(resultsLift([box(500, 200), box(100, 760)], cover, view, 20)).toBe(0)
  })

  it('follows the panel and the view: a taller panel, or a shorter view', () => {
    const taller = { ...cover, height: 560 }
    expect(resultsLift([box(500, 300)], taller, view, 20)).toBe(630 - 300)
    // At 594 tall the same store fits differently: worked out again, the lift is for that.
    expect(
      resultsLift([box(500, 200)], { ...cover, height: 250 }, { width: 1440, height: 594 }, 20)
    ).toBe(320 - 200)
  })

  it('leaves the store where it is when the panel leaves no room under it for anyone', () => {
    const arranging = { x: 200, y: 50, width: 1000, height: 780 }
    expect(resultsLift([box(500, 300)], arranging, view, 20)).toBe(0)
  })

  it('counts nobody off the view, as a partner out of a following camera’s sight', () => {
    // The partner's below the bottom edge: the local player still comes out from behind the panel.
    expect(resultsLift([box(500, 300), box(900, 1000)], cover, view, 20)).toBe(170)
    expect(resultsLift([box(500, 300), box(-200, 300)], cover, view, 20)).toBe(170)
  })
})
