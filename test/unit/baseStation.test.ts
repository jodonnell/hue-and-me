// @vitest-environment node
import { selectPlayerHud } from '@/src/session'
import { CONFIG, toUnits, type Can, type GameState, type Order } from '@/src/sim'
import { emptyCanContents } from '@/src/sim/cans'
import { BASE_TANK_TOP, baseTankSpots } from '@/src/render/artHeights'
import { canKey } from '@/src/render/artKeys'
import {
  BASE_INGREDIENTS,
  baseLayers,
  baseLookKey,
  cloudiness,
  mixedBaseLook,
  parseBaseLookKey,
} from '@/src/render/baseLook'
import { pourStreams } from '@/src/render/effects'
import { slotSpot } from '@/src/render/scene'
import { planLamps } from '@/src/render/storeDecor'
import { ART_HEIGHTS } from '@/src/render/artHeights'
import { gameWithPlayers, testCan } from './simHelpers'

/*
 * 8.2: the base preparation station's looks: its ingredients' names and symbols, a base distinct
 * until mixed and cloudier with more powder, the station's streams and lamps, and what its panel
 * aims at.
 */

const AT_BASE = { x: 2500, y: 2400 }
const PARKED = { x: 11500, y: 4500 }

/** The starting store with p1 at the base station's panel, a can in it. */
function atBase(contents: Partial<Can> = {}, orders: Order[] = []): GameState {
  const state = gameWithPlayers(CONFIG, { p1: AT_BASE, p2: PARKED })
  const can = testCan(
    'can-1',
    { kind: 'slot', stationId: 'base-station', slot: 0 },
    { ...emptyCanContents(), ...contents }
  )
  return {
    ...state,
    cans: [can],
    nextCanId: 2,
    orders,
    players: state.players.map((p) =>
      p.id === 'p1'
        ? {
            ...p,
            mixerLock: {
              stationId: 'base-station',
              slot: 0,
              canId: 'can-1',
              pouring: null,
              flow: null,
            },
          }
        : p
    ),
  }
}

function order(number: number, items: Order['items'], claims: Order['claims'] = []): Order {
  return {
    number,
    customerId: `c${number}`,
    items,
    placedTick: 0,
    status: 'open',
    claims,
    takenBy: null,
  }
}

describe('base ingredients', () => {
  it('each have a name and a symbol, none a pigment’s (colorblind)', () => {
    expect(BASE_INGREDIENTS.map((i) => i.name)).toEqual(['Water', 'Resin', 'Matting powder'])
    const symbols = BASE_INGREDIENTS.map((i) => i.symbol as string)
    expect(new Set(symbols).size).toBe(3)
    for (const pigment of CONFIG.ingredients) expect(symbols).not.toContain(pigment.symbol)
  })

  it('look as the user asked: water clear, resin milky (nearly opaque), powder white', () => {
    const [water, resin, powder] = BASE_INGREDIENTS
    expect(water.opacity).toBeLessThan(0.4)
    expect(resin.opacity).toBeGreaterThan(0.9)
    const light = (rgb: number) => Math.min((rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff)
    expect(light(resin.color)).toBeGreaterThan(225)
    expect(light(powder.color)).toBeGreaterThan(245)
  })
})

describe('a base’s look', () => {
  it('stacks an unmixed base’s liquids as distinct layers, water under resin', () => {
    expect(baseLayers({ water: 100, resin: 120 })).toEqual([
      { id: 'water', from: 0, to: 100 },
      { id: 'resin', from: 100, to: 220 },
    ])
    expect(baseLayers({ water: 0, resin: 80 })).toEqual([{ id: 'resin', from: 0, to: 80 }])
    expect(baseLayers({ water: 0, resin: 0 })).toEqual([])
  })

  it('once mixed, is a slightly translucent off-white, cloudier and duller with each scoop', () => {
    const looks = [0, 1, 2, 3, 4].map((s) => mixedBaseLook(s))
    expect(cloudiness(0)).toBe(0)
    expect(cloudiness(4)).toBe(1)
    expect(cloudiness(9)).toBe(1)
    for (let i = 1; i < looks.length; i++) {
      expect(looks[i].opacity).toBeGreaterThan(looks[i - 1].opacity)
      expect(looks[i].gloss).toBeLessThan(looks[i - 1].gloss)
    }
    for (const look of looks) {
      expect(look.opacity).toBeLessThan(1)
      expect(look.opacity).toBeGreaterThan(0.5)
      // Never mistaken for raw resin: less opaque, and a clearly greyer off-white.
      const resin = BASE_INGREDIENTS[1]
      expect(look.opacity).toBeLessThan(resin.opacity - 0.05)
      const sum = (rgb: number) => ((rgb >> 16) & 0xff) + ((rgb >> 8) & 0xff) + (rgb & 0xff)
      expect(sum(resin.color) - sum(look.color)).toBeGreaterThan(20)
      // Off-white: light, a little warm (red over blue).
      const [r, g, b] = [(look.color >> 16) & 0xff, (look.color >> 8) & 0xff, look.color & 0xff]
      expect(Math.min(r, g, b)).toBeGreaterThan(190)
      expect(r).toBeGreaterThanOrEqual(b)
    }
  })

  it('gives each base look its own can image, and other cans the same as before', () => {
    const can = (state: Can['state'], water: number, resin: number, scoops: number) =>
      canKey({ state, water, resin, scoops })
    expect(can('empty', 0, 0, 0)).toBe('can/empty')
    expect(can('base', 100, 0, 0)).toBe('can/base/w1r0s0')
    expect(can('base', 100, 100, 2)).toBe('can/base/w1r1s2')
    // The amounts don't change the image, only what's in it.
    expect(can('base', 250, 40, 2)).toBe('can/base/w1r1s2')
    expect(can('baseShaking', 100, 100, 3)).toBe('can/baseShaking/w1r1s3')
    expect(can('baseMixed', 100, 100, 0)).toBe('can/baseMixed/s0')
    expect(can('baseMixed', 100, 100, 4)).toBe('can/baseMixed/s4')
    expect(can('mixing', 100, 100, 4)).toBe('can/mixing')
    expect(can('sealed', 100, 100, 4)).toBe('can/sealed')
    for (const key of ['w1r0s0', 'w0r1s4', 's3']) {
      const look = parseBaseLookKey(key)
      expect(look).not.toBeNull()
      expect(
        baseLookKey({
          state: key.startsWith('s') ? 'baseMixed' : 'base',
          water: look?.water ? 1 : 0,
          resin: look?.resin ? 1 : 0,
          scoops: look?.scoops ?? -1,
        })
      ).toBe(key)
    }
    expect(parseBaseLookKey('nonsense')).toBeNull()
  })
})

describe('the base station in the store', () => {
  it('pours water and resin from their own containers into the can', () => {
    const state = atBase({ state: 'base', water: 100 })
    const station = state.layout.stations.find((s) => s.id === 'base-station')
    if (!station) throw new Error('no base station')
    const pouring = (ingredient: 'water' | 'resin', level = 1000) => ({
      ...state,
      players: state.players.map((p) =>
        p.mixerLock
          ? {
              ...p,
              mixerLock: { ...p.mixerLock, pouring: ingredient, flow: { ingredient, level } },
            }
          : p
      ),
    })
    const spots = baseTankSpots(station.width, station.height, station.facing)
    const can = slotSpot(station, 0)
    for (const [ingredient, index] of [
      ['water', 0],
      ['resin', 1],
    ] as const) {
      expect(pourStreams(pouring(ingredient))).toEqual([
        {
          stationId: 'base-station',
          from: { x: station.x + spots[index].u, y: station.y + spots[index].v, z: BASE_TANK_TOP },
          to: { ...can, z: can.z + ART_HEIGHTS.can },
          ingredient,
          color: BASE_INGREDIENTS[index].color,
          flow: 1,
        },
      ])
    }
    expect(pourStreams(pouring('water', 500))[0].flow).toBe(0.5)
    expect(pourStreams(state)).toEqual([])
  })

  it('hangs no wall lamp over its tanks or a mixer’s canisters', () => {
    const { layout } = gameWithPlayers(CONFIG, { p1: AT_BASE, p2: PARKED })
    for (const lamp of planLamps(layout).filter((l) => l.face === 'south')) {
      const under = layout.stations.find(
        (s) => s.y === 1 && lamp.along >= s.x && lamp.along < s.x + s.width
      )
      expect(['baseStation', 'mixer']).not.toContain(under?.type)
    }
  })
})

describe('the base station panel’s data', () => {
  it('aims at the open orders no can is on yet, mine first, with their amount and sheen', () => {
    const orders = [
      order(1, [
        { color: 'YLW-02', sheen: 'satin', amount: 400, status: 'toDo' },
        { color: 'YLW-02', sheen: 'matte', amount: 400, status: 'inProgress' },
      ]),
      order(2, [{ color: 'BLU-02', sheen: 'eggshell', amount: 200, status: 'toDo' }], ['p1']),
      order(3, [{ color: 'BLU-02', sheen: 'matte', amount: 400, status: 'ready' }]),
    ]
    const hud = selectPlayerHud(atBase({}, orders), 'p1').mixer
    expect(hud?.kind).toBe('base')
    expect(hud?.targets).toEqual([
      {
        orderNumber: 2,
        item: 0,
        color: 'BLU-02',
        amount: 200,
        sheen: 'eggshell',
        matched: false,
        mine: true,
      },
      {
        orderNumber: 1,
        item: 0,
        color: 'YLW-02',
        amount: 400,
        sheen: 'satin',
        matched: false,
        mine: false,
      },
    ])
  })

  it('gives the station’s own resin and powder and what they hold, for the levels (8.4)', () => {
    const state = atBase()
    const hud = selectPlayerHud(state, 'p1').mixer
    expect(hud?.resinCapacity).toBe(toUnits(CONFIG.front.resinOunces))
    expect(hud?.powderCapacity).toBe(CONFIG.front.powderScoops)
    expect(hud?.resinLeft).toBe(state.front.resin)
    expect(hud?.powderLeft).toBe(state.front.powder)
    expect([hud?.resinLow, hud?.powderLow]).toEqual([false, false])
    const low = selectPlayerHud(
      {
        ...state,
        front: { ...state.front, resin: toUnits(CONFIG.front.low.resinOunces), powder: 1 },
      },
      'p1'
    ).mixer
    expect([low?.resinLow, low?.powderLow]).toEqual([true, true])
    const out = selectPlayerHud({ ...state, front: { ...state.front, resin: 0, powder: 0 } }, 'p1')
    expect([out.mixer?.resinLow, out.mixer?.powderLow]).toEqual([false, false])
  })
})
