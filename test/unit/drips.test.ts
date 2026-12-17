// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { MIXER_FRONT } from '@/src/render/artHeights'
import { canPaintColor } from '@/src/render/baseLook'
import {
  DRIPS,
  createDripTracker,
  dripPlace,
  dripRun,
  driedColor,
  mixerDripLanes,
  type Drip,
  type DripPlace,
} from '@/src/render/three/drips'
import { CONFIG, type CanLocation, type GameState, type Station } from '@/src/sim'
import { openGame, testCan } from './simHelpers'

/* Paint dried down the mixers through the day (6.1 of the characters plan). */

const BLUE = CONFIG.ingredients.find((i) => i.id === 'blue')!
const IN_MIXER: CanLocation = { kind: 'slot', stationId: 'mixer-1', slot: 0 }

/** The game `ticks` on, with one can in `location` holding `white` and `blue` hundredths. */
function withCan(
  game: GameState,
  ticks: number,
  white: number,
  blue = 0,
  location = IN_MIXER
): GameState {
  const ounces = { ...testCan('c', location).ounces, white, blue }
  return { ...game, tick: game.tick + ticks, cans: [testCan('c', location, { ounces })] }
}

/** Pours `total` hundredths of white into the mixer's can, a tick at a time, from `game`. */
function pourWhite(game: GameState, total: number, perTick = 10): GameState[] {
  const states: GameState[] = []
  for (let poured = 0, t = 1; poured < total; t++) {
    poured = Math.min(total, poured + perTick)
    states.push(withCan(game, t, poured))
  }
  return states
}

const mixer = (game: GameState) => game.layout.stations.find((s) => s.id === 'mixer-1')!

describe('mixerDripLanes', () => {
  const lanes = mixerDripLanes(2, 1)
  const middle = 1
  const panel0 = middle + MIXER_FRONT.panel.from
  const panel1 = 2 - MIXER_FRONT.end - MIXER_FRONT.panel.end

  it('has room for more drips than any mixer gets', () => {
    expect(lanes.length).toBeGreaterThanOrEqual(DRIPS.most)
  })

  it('keeps every drip, wandering as far as it may, off the control panel and inside the ends', () => {
    const wander = (DRIPS.lane * DRIPS.wander) / 2 + DRIPS.width[1]
    for (const { a } of lanes) {
      expect(a - wander > panel1 || a + wander < panel0).toBe(true)
      expect(a - wander).toBeGreaterThan(MIXER_FRONT.end)
      expect(a + wander).toBeLessThan(2 - MIXER_FRONT.end)
    }
  })

  it('keeps every drip off the vents and out of the alcove', () => {
    const { vents, alcove, end } = MIXER_FRONT
    const wander = (DRIPS.lane * DRIPS.wander) / 2 + DRIPS.width[1]
    const blocks = [
      [end + vents.from, middle - vents.to],
      [middle - alcove.half, middle + alcove.half],
    ]
    for (const { a } of lanes) {
      for (const [from, to] of blocks) expect(a + wander < from || a - wander > to).toBe(true)
    }
  })

  it('is the same whichever way the mixer lies', () => {
    expect(mixerDripLanes(1, 2)).toEqual(lanes)
  })
})

describe('dripPlace', () => {
  const drip: Drip = {
    lane: 0,
    off: 0.01,
    from: 0,
    flip: 1,
    canId: 'c',
    length: 10,
    width: 0.02,
    color: 0,
    tick: 0,
  }
  const out: DripPlace = { u: 0, v: 0, alongU: true }

  it('puts a drip on the front of the mixer as it lies: south along u, east along v', () => {
    const { a } = mixerDripLanes(2, 1)[0]
    expect(dripPlace(2, 1, drip, out)).toEqual({
      u: a + 0.01,
      v: 1 - MIXER_FRONT.front,
      alongU: true,
    })
    expect(dripPlace(1, 2, drip, out)).toEqual({
      u: 1 - MIXER_FRONT.front,
      v: a + 0.01,
      alongU: false,
    })
  })

  it('has no place for a lane the mixer lacks', () => {
    expect(dripPlace(2, 1, { ...drip, lane: 999 }, out)).toBeNull()
  })
})

describe('dripRun', () => {
  it('runs down over a couple of seconds, at once with reduced motion', () => {
    expect(dripRun(0, false)).toBe(0)
    expect(dripRun(CONFIG.tickRate * 0.5, false)).toBeGreaterThan(0.3)
    expect(dripRun(CONFIG.tickRate * 0.5, false)).toBeLessThan(1)
    expect(dripRun(CONFIG.tickRate * 10, false)).toBe(1)
    expect(dripRun(0, true)).toBe(1)
  })
})

describe('driedColor', () => {
  it('is duller and darker than the paint poured, but still its colour', () => {
    const [r, , b] = [16, 8, 0].map((s) => (driedColor(BLUE.swatch) >> s) & 0xff)
    expect(b).toBeGreaterThan(r)
    expect(b).toBeLessThan(BLUE.swatch & 0xff)
  })
})

describe('createDripTracker', () => {
  const game = openGame(1)

  it('adds drips as paint is poured into a mixer, in the colour of the can once poured', () => {
    const tracker = createDripTracker()
    tracker.update(withCan(game, 0, 0))
    let drips: readonly Drip[] = []
    for (const state of pourWhite(game, 2400)) drips = tracker.update(state).get('mixer-1') ?? []
    // 24 oz: a drip every 6 to 10 oz.
    expect(drips.length).toBeGreaterThanOrEqual(2)
    expect(drips.length).toBeLessThanOrEqual(4)
    expect(tracker.poured('mixer-1')).toBe(2400)
    const white = drips.length
    const blue = withCan(game, 241, 2400, 1200)
    const after = tracker.update(blue).get('mixer-1') ?? []
    expect(after.length).toBeGreaterThan(white)
    // All of that can's, the earlier ones too: they take the paint's colour as it's mixed.
    for (const drip of after) expect(drip.color).toBe(driedColor(canPaintColor(blue.cans[0])!))
  })

  it("leaves another can's drips the colour they dried", () => {
    const tracker = createDripTracker()
    tracker.update(withCan(game, 0, 0))
    let last = game
    for (const state of pourWhite(game, 1200)) tracker.update((last = state))
    const white = tracker
      .update(last)
      .get('mixer-1')!
      .map((d) => d.color)
    const other = (ticks: number, blue: number) => {
      const ounces = { ...testCan('d', IN_MIXER).ounces, blue }
      return { ...game, tick: last.tick + ticks, cans: [testCan('d', IN_MIXER, { ounces })] }
    }
    tracker.update(other(1, 0))
    const after = tracker.update(other(2, 1500)).get('mixer-1')!
    expect(after.length).toBeGreaterThan(white.length)
    expect(after.slice(0, white.length).map((d) => d.color)).toEqual(white)
  })

  it('keeps one drip to a lane, and no more than the most', () => {
    const tracker = createDripTracker()
    tracker.update(withCan(game, 0, 0))
    let drips: readonly Drip[] = []
    for (const state of pourWhite(game, 20_000, 40)) drips = tracker.update(state).get('mixer-1')!
    expect(drips.length).toBe(DRIPS.most)
    expect(new Set(drips.map((d) => d.lane)).size).toBe(DRIPS.most)
  })

  it('places them the same for the same pours', () => {
    const run = () => {
      const tracker = createDripTracker()
      tracker.update(withCan(game, 0, 0))
      let drips: readonly Drip[] = []
      for (const state of pourWhite(game, 3000)) drips = tracker.update(state).get('mixer-1')!
      return drips
    }
    expect(run()).toEqual(run())
  })

  it('takes in a jump in the states (a screen joining) without drips for what it missed', () => {
    const tracker = createDripTracker()
    tracker.update(withCan(game, 0, 0))
    expect(tracker.update(withCan(game, 500, 800)).get('mixer-1') ?? []).toEqual([])
  })

  it('leaves out paint that is not poured in a mixer', () => {
    const tracker = createDripTracker()
    const held: CanLocation = { kind: 'player', playerId: 'p1' }
    const base: CanLocation = { kind: 'slot', stationId: 'base-station', slot: 0 }
    for (const location of [held, base]) {
      tracker.update(withCan(game, 0, 0, 0, location))
      tracker.update(withCan(game, 1, 900, 0, location))
    }
    // A can put in the mixer already full isn't a pour.
    tracker.update(withCan(game, 2, 900))
    expect(tracker.update(withCan(game, 3, 900)).size).toBe(0)
  })

  it('starts each day clean', () => {
    const tracker = createDripTracker()
    tracker.update(withCan(game, 0, 0))
    for (const state of pourWhite(game, 3000)) tracker.update(state)
    expect(tracker.update(withCan(game, 301, 3000)).get('mixer-1')!.length).toBeGreaterThan(0)
    const tomorrow = { ...withCan(game, 400, 0), day: { ...game.day, number: 2 } }
    expect(tracker.update(tomorrow).get('mixer-1')).toBeUndefined()
  })

  it('takes a mixer sold away with its drips, and keeps a moved one', () => {
    const tracker = createDripTracker()
    tracker.update(withCan(game, 0, 0))
    let last = game
    for (const state of pourWhite(game, 3000)) tracker.update((last = state))
    const before = tracker.update(last).get('mixer-1')!.slice()
    const moved: Station = { ...mixer(game), x: mixer(game).x + 3 }
    const others = last.layout.stations.filter((s) => s.id !== 'mixer-1')
    const movedState = { ...last, layout: { ...last.layout, stations: [...others, moved] } }
    expect(tracker.update(movedState).get('mixer-1')).toEqual(before)
    const sold = { ...last, cans: [], layout: { ...last.layout, stations: others } }
    expect(tracker.update(sold).get('mixer-1')).toBeUndefined()
  })
})
