// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  createGame,
  createStoreLayout,
  expansionRows,
  openTicks,
  secondsToTicks,
  tileAt,
  withExpansions,
  type Can,
  type DayState,
  type Station,
  type StoreLayout,
} from '@/src/sim'
import { canPaintColor } from '@/src/render/baseLook'
import { GLOW_REACH, GLOW_UNDER, glowFalloff, glowStrength, planGlow } from '@/src/render/focusGlow'
import { DAB_EDGE, dabColor, dabEdgeColor, dabOutline } from '@/src/render/lidDab'
import { DECOR_PLACES, planLamps, planWallClock } from '@/src/render/storeDecor'
import {
  SHOP_HOURS,
  clockHours,
  clockHoursBetween,
  followClock,
  handTurns,
} from '@/src/render/wallClock'

/* Characters 1.4 to 1.6: the dab on sealed lids, the glow on the station in focus, the wall clock. */

const can = (state: Can['state'], ounces: Partial<Can['ounces']> = { blue: 100, white: 300 }) =>
  ({
    id: 'can-1',
    state,
    location: { kind: 'slot', stationId: 'shelf-1', slot: 0 },
    assignment: null,
    sheen: 'satin',
    ounces: { white: 0, yellow: 0, blue: 0, red: 0, black: 0, ...ounces },
    water: 200,
    resin: 200,
    scoops: 1,
    hammerTicks: 50,
    shakeTicks: 0,
    cost: 3,
  }) as Can

describe('the dab on a lid', () => {
  it('is on sealed cans and later only, in the whole can’s colour', () => {
    for (const state of ['sealed', 'shaking', 'finished', 'ready', 'stored'] as const) {
      expect(dabColor(can(state), CONFIG)).toBe(canPaintColor(can(state), CONFIG))
    }
    for (const state of ['empty', 'base', 'mixing', 'looseLid', 'hammering'] as const) {
      expect(dabColor(can(state), CONFIG)).toBeNull()
    }
  })

  it('tells two close colours apart exactly as the paint does, no more', () => {
    const a = can('finished', { blue: 100, white: 300 })
    const b = can('finished', { blue: 90, white: 310 })
    expect(dabColor(a, CONFIG)).not.toBe(dabColor(b, CONFIG))
    expect([dabColor(a, CONFIG), dabColor(b, CONFIG)]).toEqual([
      canPaintColor(a, CONFIG),
      canPaintColor(b, CONFIG),
    ])
  })

  it('has a thin edge, a darker shade of the same colour, still inside the lid', () => {
    const color = 0xf3ead2
    const edge = dabEdgeColor(color)
    const channels = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
    const [r, g, b] = channels(color)
    const [er, eg, eb] = channels(edge)
    // Darker, in the same proportions: the same hue.
    expect(er).toBeLessThan(r * 0.7)
    expect(er / r).toBeCloseTo(eg / g, 1)
    expect(er / r).toBeCloseTo(eb / b, 1)
    for (const [u, v] of dabOutline(DAB_EDGE)) expect(Math.hypot(u, v)).toBeLessThan(0.125)
    expect(DAB_EDGE).toBeLessThan(0.01)
  })

  it('is a brush stroke inside the lid, longer than it is wide', () => {
    const points = dabOutline()
    for (const [u, v] of points) expect(Math.hypot(u, v)).toBeLessThan(0.115)
    // Along the screen (u − v) it reaches further than across it (u + v).
    const spread = (f: (u: number, v: number) => number) => {
      const values = points.map(([u, v]) => f(u, v))
      return Math.max(...values) - Math.min(...values)
    }
    expect(spread((u, v) => u - v)).toBeGreaterThan(2 * spread((u, v) => u + v))
  })
})

describe('the glow round the station in focus', () => {
  it('breathes gently between a floor and a ceiling, and holds still at its strongest', () => {
    const samples = Array.from({ length: 200 }, (_, i) => glowStrength(i * 37, false))
    expect(Math.min(...samples)).toBeGreaterThan(0.6)
    expect(Math.max(...samples)).toBeLessThan(1)
    expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.1)
    expect(glowStrength(1234, true)).toBeCloseTo(Math.max(...samples), 2)
    expect(glowStrength(9999, true)).toBe(glowStrength(1234, true))
  })

  it('fades out from the outline to nothing, and is fainter under the station', () => {
    expect(glowFalloff(0.001)).toBe(1)
    expect(glowFalloff(GLOW_REACH / 2)).toBeGreaterThan(0.2)
    expect(glowFalloff(GLOW_REACH / 2)).toBeLessThan(0.6)
    expect(glowFalloff(GLOW_REACH * 0.9)).toBeLessThan(glowFalloff(GLOW_REACH * 0.6))
    expect(glowFalloff(GLOW_REACH)).toBe(0)
    expect(glowFalloff(1)).toBe(0)
    expect(glowFalloff(-0.2)).toBe(GLOW_UNDER)
    expect(GLOW_UNDER).toBeLessThan(0.5)
  })

  it('lies round the footprint, and on each back wall the station stands against', () => {
    const at = (x: number, y: number, width = 2, depth = 1) =>
      ({ ...createGame(1).layout.stations[0], x, y, width, height: depth }) as Station
    expect(planGlow(at(5, 6, 4, 1), 0.6)).toEqual([
      { on: 'floor', middle: [7, 6.5], half: [2, 0.5] },
    ])
    expect(planGlow(at(3, 1), 1.5)).toEqual([
      { on: 'floor', middle: [4, 1.5], half: [1, 0.5] },
      { on: 'south', middle: [4, 0.75], half: [1, 0.75] },
    ])
    expect(planGlow(at(1, 3, 1, 2), 1)).toEqual([
      { on: 'floor', middle: [1.5, 4], half: [0.5, 1] },
      { on: 'east', middle: [4, 0.5], half: [1, 0.5] },
    ])
    expect(planGlow(at(1, 1, 1, 1), 1).map((p) => p.on)).toEqual(['floor', 'south', 'east'])
  })
})

describe('the wall clock', () => {
  const open = openTicks(CONFIG)
  const after = secondsToTicks(CONFIG.days.afterHoursSeconds, CONFIG)
  const day = (phase: DayState['phase'], ticksLeft: number | null): DayState => ({
    ...createGame(1).day,
    phase,
    ticksLeft,
  })

  it('keeps shop hours: nine before opening, five at closing, six after hours', () => {
    expect(clockHours(day('beforeOpening', null), CONFIG)).toBe(SHOP_HOURS.opens)
    expect(clockHours(day('beforeOpening', 40), CONFIG)).toBe(SHOP_HOURS.opens)
    expect(clockHours(day('open', open), CONFIG)).toBe(9)
    expect(clockHours(day('open', open / 2), CONFIG)).toBe(13)
    expect(clockHours(day('open', 0), CONFIG)).toBe(17)
    expect(clockHours(day('afterHours', after), CONFIG)).toBe(17)
    expect(clockHours(day('afterHours', after / 2), CONFIG)).toBe(17.5)
    expect(clockHours(day('lightsOut', 30), CONFIG)).toBe(18)
    expect(clockHours(day('results', null), CONFIG)).toBe(18)
    // The tutorial's clock doesn't run: nine o'clock.
    expect(clockHours(day('open', null), CONFIG)).toBe(9)
  })

  it('moves smoothly between ticks, and takes the newer phase across a change', () => {
    const before = day('open', 100)
    const now = day('open', 99)
    const at = (alpha: number) => clockHoursBetween(before, now, alpha, CONFIG)
    expect(at(0)).toBe(clockHours(before, CONFIG))
    expect(at(1)).toBe(clockHours(now, CONFIG))
    expect(at(0.5)).toBeCloseTo((at(0) + at(1)) / 2, 10)
    expect(clockHoursBetween(day('open', 0), day('afterHours', after), 0.3, CONFIG)).toBe(17)
  })

  it('sweeps forward round the face to a time it jumped to, or goes at once when still', () => {
    // From six (lights out) to nine the next morning: forward, three hours.
    let shown = 6
    let frames = 0
    while (shown !== 9 && frames < 200) {
      const next = followClock(shown, 21, 16, false)
      expect((next - shown + 12) % 12).toBeLessThan(0.2)
      shown = next
      frames++
    }
    expect(shown).toBe(9)
    expect(frames).toBeGreaterThan(10)
    expect(followClock(6, 9, 16, true)).toBe(9)
    // Ordinary running and a hair behind are followed exactly.
    expect(followClock(1, 1.001, 16, false)).toBe(1.001)
    expect(followClock(1, 0.999, 16, false)).toBe(0.999)
  })

  it('turns its hands clockwise from twelve', () => {
    expect(handTurns(9)).toEqual({ hour: Math.PI * 1.5, minute: 0 })
    const half = handTurns(17.5)
    expect(half.hour).toBeCloseTo((5.5 / 12) * Math.PI * 2)
    expect(half.minute).toBeCloseTo(Math.PI)
  })

  const layouts: [string, StoreLayout][] = [0, 1, 2, 3, 4].map((count) => [
    `${count} expansions`,
    createStoreLayout({ ...CONFIG.store, rows: expansionRows(count, CONFIG) }),
  ])
  const game = createGame(1)
  layouts.push(['the starting store, every expansion', withExpansions(game.layout, 99)])

  it.each(layouts)('hangs on a free back wall tile in %s', (_, layout) => {
    const plan = planWallClock(layout)
    expect(plan).not.toBeNull()
    if (!plan) return
    const { face, along } = plan
    const [wall, floor] =
      face === 'south'
        ? [tileAt(layout, along, 0), tileAt(layout, along, 1)]
        : [tileAt(layout, 0, along), tileAt(layout, 1, along)]
    expect(wall?.kind).toBe('wall')
    expect(floor?.kind).toBe('floor')
    const covered = DECOR_PLACES.some(
      (p) =>
        p.face === face && along >= p.along && along < p.along + (p.kind === 'storeSign' ? 2 : 1)
    )
    expect(covered).toBe(false)
    expect(planLamps(layout).some((l) => l.face === face && l.along === along)).toBe(false)
    const hidden = layout.stations.some((s) =>
      face === 'south'
        ? s.y === 1 && along >= s.x && along < s.x + s.width
        : s.x === 1 && along >= s.y && along < s.y + s.height
    )
    expect(hidden).toBe(false)
  })

  it('moves along when a machine stands against its wall', () => {
    const layout = game.layout
    const first = planWallClock(layout)
    if (!first) throw new Error('no clock')
    const blocking = {
      ...layout.stations[0],
      id: 'in-the-way',
      x: first.face === 'east' ? 1 : first.along,
      y: first.face === 'east' ? first.along : 1,
      width: 1,
      height: 1,
    }
    // 9.2: the west wall's last free tile on the players' side is the wall of colours' now, so
    // with no other tile free the clock is left out (a station can't stand on the customers' side,
    // where it hangs, so in play it never moves).
    const stations = [...layout.stations, blocking]
    expect(planWallClock({ ...layout, stations })).toBeNull()
    // With the can supply moved off the west wall, it goes to the tile it leaves.
    const moved = planWallClock({
      ...layout,
      stations: stations.filter((s) => s.id !== 'can-supply'),
    })
    expect(moved).not.toBeNull()
    expect(moved).not.toEqual(first)
    expect(moved).toEqual({ face: 'east', along: 1 })
  })
})
