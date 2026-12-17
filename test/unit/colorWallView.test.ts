// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  MACHINE_KINDS,
  createGame,
  createStoreLayout,
  dayStep,
  expansionRows,
  machineMoveOptions,
  moveMachine,
  recipeOunces,
  startingUnlocks,
  swatchColor,
  tileAt,
  withExpansions,
  withMachines,
  withShelves,
  type GameState,
  type StoreLayout,
} from '@/src/sim'
import { DAB_POP_MS, DAB_SIZE, dabColorOf, dabGrowth, planColorWall } from '@/src/render/colorWall'
import { COLOR_WALL_PLACE, planDecor, planLamps, planWallClock } from '@/src/render/storeDecor'
import { RISE_PX } from '@/src/render/three/space'

/* The wall of colours (characters 9.2): where the dabs go, their colours and how they go on. */

const layouts: [string, StoreLayout][] = [0, 1, 2, 3, 4].map((count) => [
  `${count} expansions`,
  createStoreLayout({ ...CONFIG.store, rows: expansionRows(count, CONFIG) }),
])
layouts.push(['the starting store, every expansion', withExpansions(createGame(1).layout, 99)])
/** Every shelf unit built (and upgraded), and as many of every machine as find a spot. */
const furnished = (layout: StoreLayout) =>
  withMachines(
    withShelves(
      layout,
      CONFIG.storage.shelves.map((unit) => ({ id: unit.id, slots: CONFIG.storage.upgradedSlots }))
    ),
    [...MACHINE_KINDS, ...MACHINE_KINDS]
  ).layout
layouts.push(['the starting store, every shelf and machine', furnished(createGame(1).layout)])
layouts.push([
  'every expansion, every shelf and machine',
  furnished(withExpansions(createGame(1).layout, 99)),
])

const { face, along: from, width } = COLOR_WALL_PLACE
const to = from + width
/**
 * How far a dab reaches from its middle at its biggest (tiles): along the wall to its tail's end (its
 * outline is a little uneven, with a tail on the right), and up, turned, with its edge.
 */
const REACH_ALONG = DAB_SIZE.across * 0.6 * 1.02 + 0.012
const REACH_UP = (DAB_SIZE.up / 2) * 1.1 * 1.02 + 0.008 + 0.012
/** Two dabs side by side: the first's tail and the second's left, with both edges and a gap. */
const APART = DAB_SIZE.across * 1.02 + 0.024 + 0.01
/** The rail along the wall's panelling, and how far down a lamp's shade hides the wall, as seen. */
const RAIL_Z = 47
const LAMP_SHADOW_Z = 116

describe('the wall of colours', () => {
  it.each(layouts)(
    'has a place for every colour remembered, on its own stretch, in %s',
    (_, layout) => {
      const plan = planColorWall(layout)
      expect(plan).not.toBeNull()
      if (!plan) return
      expect(plan.face).toBe('east')
      expect(plan.spots).toHaveLength(CONFIG.colorWall.maxColors)
      // The stretch is back wall with the customers' floor in front (where nothing is ever built
      // or moved), and no station stands against it.
      for (let along = from; along < to; along++) {
        expect(tileAt(layout, 0, along)?.kind).toBe('wall')
        expect(tileAt(layout, 1, along)?.kind).toBe('floor')
        expect(tileAt(layout, 1, along)?.zone).toBe('customer')
        const against = layout.stations.some(
          (s) => s.x === 1 && along >= s.y && along < s.y + s.height
        )
        expect(against).toBe(false)
      }
      for (const spot of plan.spots) {
        expect(spot.along - REACH_ALONG).toBeGreaterThan(from + 0.05)
        expect(spot.along + REACH_ALONG).toBeLessThan(to - 0.05)
        expect(spot.z - REACH_UP * RISE_PX).toBeGreaterThan(RAIL_Z + 4)
        expect(spot.z + REACH_UP * RISE_PX).toBeLessThan(LAMP_SHADOW_Z)
      }
      // Nothing else hangs on the stretch: no poster or sign, no clock, and only a lamp high above.
      const on = (place: { face: string; along: number }) =>
        place.face === face && place.along >= from && place.along < to
      expect(planDecor(layout).filter(on)).toEqual([])
      const clock = planWallClock(layout)
      expect(clock && on(clock)).toBe(false)
      expect(planLamps(layout).filter(on).length).toBeLessThanOrEqual(1)
    }
  )

  it.each(layouts.slice(-3))(
    'has no station the players can move standing in front of a dab, in %s',
    (_, layout) => {
      // Between days (the only time things move), with everything bought and room to spare.
      const base = createGame(3)
      const state: GameState = {
        ...base,
        cash: 100_000,
        unlocks: { ...startingUnlocks(), machines: [...MACHINE_KINDS] },
        layout,
        day: { ...base.day, number: 13, phase: 'results', ticksLeft: null },
      }
      // Every place along the west column, from the north wall down past the stretch (any footprint
      // over the stretch's floor starts in it).
      const near = { x: 1, y: 1, width: 1, height: to - 1 }
      let tried = 0
      for (const station of layout.stations) {
        for (const option of machineMoveOptions(state, station.id, near)) {
          if (option.problem !== null) continue
          const step = dayStep(state.day)!
          const { x, y, facing } = option
          const moved = moveMachine(state, 'p1', { step, stationId: station.id, x, y, facing })
          expect(moved.ok).toBe(true)
          if (!moved.ok) continue
          tried++
          const after = moved.value.layout.stations.find((s) => s.id === station.id)!
          const covers =
            after.x <= 1 &&
            after.x + after.width > 1 &&
            after.y < to &&
            after.y + after.height > from
          expect(covers, `${station.id} at ${option.x},${option.y} ${option.facing}`).toBe(false)
        }
      }
      // (Things can go on the same wall's staff floor, so the check does move things about.)
      expect(tried).toBeGreaterThan(0)
    }
  )

  it('never lets two dabs touch', () => {
    const { spots } = planColorWall(layouts[0][1])!
    for (const [i, a] of spots.entries()) {
      for (const b of spots.slice(i + 1)) {
        const apart = Math.abs(a.along - b.along) > APART
        const above = Math.abs(a.z - b.z) / RISE_PX > 2 * REACH_UP
        expect(apart || above).toBe(true)
      }
    }
  })

  it('fills in rows from the bottom, each from the left as seen (the south end)', () => {
    const { spots } = planColorWall(layouts[0][1])!
    for (let i = 1; i < spots.length; i++) {
      const [a, b] = [spots[i - 1], spots[i]]
      if (b.along > a.along) {
        // A new row: higher, starting again at the left.
        expect(b.z).toBeGreaterThan(a.z + 5)
      } else {
        expect(Math.abs(b.z - a.z)).toBeLessThan(2)
      }
    }
    expect(spots[0].z).toBeLessThan(Math.min(...spots.map((s) => s.z)) + 2)
    expect(spots[0].along).toBeGreaterThan(Math.max(...spots.map((s) => s.along)) - 0.03)
  })

  it.each(layouts)('keeps clear of the lamp over its stretch in %s', (_, layout) => {
    const { spots } = planColorWall(layout)!
    const lamps = planLamps(layout).filter(
      (l) => l.face === face && l.along >= from && l.along < to
    )
    expect(lamps).toHaveLength(1)
    for (const lamp of lamps) {
      // The lamp hangs 0.3 out, so it's seen 0.3 along to the north; its bulb as low as 100 or so.
      const seen = lamp.along + 0.5 - 0.3
      for (const spot of spots) {
        if (Math.abs(spot.along - seen) < 0.19 + REACH_ALONG) {
          expect(spot.z + REACH_UP * RISE_PX).toBeLessThan(100)
        }
      }
    }
  })

  it('is the same on every screen and stays put as the store grows', () => {
    const plans = layouts.map(([, layout]) => planColorWall(layout))
    for (const plan of plans) expect(plan).toEqual(plans[0])
    for (const spot of plans[0]!.spots) {
      expect(Math.abs(spot.turn)).toBeLessThan(0.3)
      expect(spot.scale).toBeGreaterThan(0.9)
      expect(spot.scale).toBeLessThan(1.04)
    }
  })

  it('is left out where its stretch of wall is missing', () => {
    const layout = layouts[0][1]
    const index = from * layout.width + 1
    const tiles = layout.tiles.map((tile, i) =>
      i === index ? { ...tile, kind: 'wall' as const } : tile
    )
    expect(planColorWall({ ...layout, tiles })).toBeNull()
    expect(planColorWall(layout, 0)).toBeNull()
  })

  it("paints each colour in its true colour: a correct can's", () => {
    for (const color of CONFIG.colors) {
      expect(dabColorOf(color.code)).toBe(swatchColor(recipeOunces(color)))
    }
    expect(dabColorOf('NOPE-01')).toBeNull()
  })

  it('swells a new dab on and settles, at once with reduced motion', () => {
    expect(dabGrowth(0, false)).toBe(0)
    expect(dabGrowth(DAB_POP_MS, false)).toBe(1)
    expect(dabGrowth(10_000, false)).toBe(1)
    expect(dabGrowth(0, true)).toBe(1)
    let most = 0
    let last = 0
    for (let ms = 0; ms <= DAB_POP_MS; ms += 10) {
      const grown = dabGrowth(ms, false)
      if (most < 1) expect(grown).toBeGreaterThanOrEqual(last)
      most = Math.max(most, grown)
      last = grown
    }
    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThan(1.1)
  })
})
