// @vitest-environment node
import { decodeSnapshotState } from '@/src/net'
import {
  CONFIG,
  INGREDIENT_IDS,
  createGame,
  noUpgrades,
  toUnits,
  withCanisters,
  type GameState,
  type IngredientId,
} from '@/src/sim'
import {
  BASE_RACK,
  MIXER_RACK,
  baseCanSpot,
  baseTankSpots,
  mixerCanSpot,
  mixerCanisterSpots,
} from '@/src/render/artHeights'
import { slotSpot } from '@/src/render/scene'
import { IN_STATION_DEPTH } from '@/src/render/depth'
import { supplyLabels } from '@/src/render/supplyLabels'
import {
  casesInStock,
  crateGrid,
  drawnCount,
  supplyStock,
  type StationStock,
  type StockKind,
} from '@/src/render/supplyStock'

/*
 * 6.5: what's drawn on the supplies, the mixers' canisters and the warehouse shelves follows the
 * stock (full, partial, empty), on both screens.
 */

const full = toUnits(CONFIG.front.canisterOunces)

function withSupplies(
  options: {
    cans?: number
    ounces?: Partial<Record<IngredientId, number>>
    stockCans?: number
    stockOunces?: Partial<Record<IngredientId, number>>
    /** Resin in the warehouse, in hundredths of an ounce (8.1). */
    stockResin?: number
    /** Scoops of matting powder in the warehouse (8.1). */
    stockPowder?: number
    /** 8.4: resin in the base station's canister (hundredths of an ounce) and powder in its hopper. */
    frontResin?: number
    frontPowder?: number
    ingredients?: IngredientId[]
  } = {}
): GameState {
  const base = createGame(1)
  const unlocks = {
    ...base.unlocks,
    ingredients: options.ingredients ?? [...INGREDIENT_IDS],
  }
  const ounces = {} as Record<IngredientId, number>
  const stockOunces = {} as Record<IngredientId, number>
  for (const id of INGREDIENT_IDS) {
    ounces[id] = options.ounces?.[id] ?? 0
    stockOunces[id] = options.stockOunces?.[id] ?? 0
  }
  let front = {
    emptyCans: options.cans ?? 0,
    canisters: base.front.canisters.slice(0, 0),
    resin: options.frontResin ?? 0,
    powder: options.frontPowder ?? 0,
  }
  for (const s of base.layout.stations) {
    if (s.type === 'mixer') front = withCanisters(front, base.layout, s.id, ounces)
  }
  return {
    ...base,
    unlocks,
    front,
    stock: {
      emptyCans: options.stockCans ?? 0,
      ounces: stockOunces,
      resin: options.stockResin ?? 0,
      powder: options.stockPowder ?? 0,
    },
  }
}

function one(state: GameState, kind: StockKind): StationStock {
  const found = supplyStock(state).find((s) => s.kind === kind)
  if (!found) throw new Error(`no ${kind}`)
  return found
}

describe('the can supply', () => {
  it('draws one can per can it holds, on a spot per can it can hold', () => {
    for (const cans of [CONFIG.front.emptyCans, 2, 0]) {
      const stock = one(withSupplies({ cans }), 'canSupply')
      expect(stock.spots).toHaveLength(CONFIG.front.emptyCans)
      expect(drawnCount(stock)).toBe(cans)
      expect(drawnCount(stock, 'emptyCans')).toBe(cans)
    }
  })

  it('makes room for 8 and 10 cans with the bigger can supply (6.9)', () => {
    for (const [tiers, cans] of [
      [1, 8],
      [2, 10],
    ]) {
      const state = { ...withSupplies({ cans }), upgrades: { ...noUpgrades(), canSupply: tiers } }
      const stock = one(state, 'canSupply')
      expect(stock.spots).toHaveLength(cans)
      expect(drawnCount(stock, 'emptyCans')).toBe(cans)
    }
  })

  it('fills the front spots first, so a low supply still shows its cans', () => {
    const stock = one(withSupplies({ cans: 2 }), 'canSupply')
    const depth = (s: { u: number; v: number }) => s.u + s.v
    const filled = stock.spots.filter((s) => s.filled).map(depth)
    const bare = stock.spots.filter((s) => !s.filled).map(depth)
    expect(Math.min(...filled)).toBeGreaterThanOrEqual(Math.max(...bare))
    // Drawn back to front.
    const order = stock.spots.map(depth)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('lays the spots out in a grid on the crate top, inside the tile', () => {
    for (const room of [1, 4, 6, 9, 12]) {
      const { spots, radius } = crateGrid(room, room)
      expect(spots).toHaveLength(room)
      for (const s of spots) {
        expect(s.u - radius).toBeGreaterThan(0)
        expect(s.u + radius).toBeLessThan(1)
        expect(s.v - radius).toBeGreaterThan(0)
        expect(s.v + radius).toBeLessThan(1)
      }
    }
    expect(crateGrid(0, 3).spots).toEqual([])
  })
})

describe('the base station', () => {
  it('shows its water tank full, and its own resin and powder against what they hold (8.4)', () => {
    const resinFull = toUnits(CONFIG.front.resinOunces)
    const powderFull = CONFIG.front.powderScoops
    const stockOf = (frontResin: number, frontPowder: number) =>
      // The warehouse's resin and powder don't show on the station.
      one(
        withSupplies({ frontResin, frontPowder, stockResin: 9999, stockPowder: 999 }),
        'baseStation'
      )
    const level = (stock: StationStock) => stock.tanks.map((t) => [t.id, t.fraction])
    expect(level(stockOf(0, 0))).toEqual([
      ['water', 1],
      ['resin', 0],
      ['powder', 0],
    ])
    expect(level(stockOf(resinFull / 2, powderFull / 4))).toEqual([
      ['water', 1],
      ['resin', 0.5],
      ['powder', 0.25],
    ])
    // Never over full; no jugs or tubs any more.
    const plenty = stockOf(resinFull * 3, powderFull * 3)
    expect(plenty.tanks.map((t) => t.fraction)).toEqual([1, 1, 1])
    expect(plenty.spots).toEqual([])
  })

  it('stands its three containers the same distance apart along its back, the can in front', () => {
    const state = createGame(1)
    const station = state.layout.stations.find((s) => s.type === 'baseStation')
    if (!station) throw new Error('no base station')
    const { tanks } = one(state, 'baseStation')
    expect(tanks.map((t) => t.id)).toEqual(['water', 'resin', 'powder'])
    expect(new Set(tanks.map((t) => t.v)).size).toBe(1)
    const gaps = tanks.slice(1).map((t, i) => t.u - tanks[i].u)
    expect(gaps[0]).toBeCloseTo(gaps[1])
    for (const t of tanks) {
      expect(t.u - BASE_RACK.radius).toBeGreaterThan(0)
      expect(t.u + BASE_RACK.radius).toBeLessThan(station.width)
    }
    const can = slotSpot(station, 0)
    expect(can.y - station.y).toBeGreaterThan(tanks[0].v + BASE_RACK.radius)
    expect(can.z).toBe(BASE_RACK.top)
    // Turned to face east: the row runs along its west edge instead, the can east of it.
    const turned = baseTankSpots(1, 1, 'east')
    expect(new Set(turned.map((t) => t.u)).size).toBe(1)
    expect(baseCanSpot('east').u).toBeGreaterThan(turned[0].u + BASE_RACK.radius)
  })
})

describe('mixer canisters', () => {
  it('fills each unlocked canister to its level, with no warning words (playtest: all visual)', () => {
    const state = withSupplies({
      ounces: { white: full, yellow: full / 2, blue: toUnits(1), red: 0 },
      ingredients: ['white', 'yellow', 'blue', 'red'],
    })
    const stock = one(state, 'mixer')
    const tube = (id: IngredientId) => stock.tubes.find((t) => t.ingredient === id)
    expect(stock.tubes).toHaveLength(4)
    expect(tube('white')?.fraction).toBe(1)
    expect(tube('yellow')?.fraction).toBe(0.5)
    expect(tube('blue')?.fraction).toBeCloseTo(toUnits(1) / full)
    expect(tube('red')?.fraction).toBe(0)
    // No low/empty marking on the canisters: the fill says it all.
    for (const t of stock.tubes) expect(t).not.toHaveProperty('level')
    // A locked ingredient has no canister drawn.
    expect(tube('black')).toBeUndefined()
    // Each stands where the art's canisters do (the unlocked ones in order), in its colour.
    const mixer = state.layout.stations.find((s) => s.id === stock.stationId)!
    const spots = mixerCanisterSpots(4, mixer.width, mixer.height)
    const i = CONFIG.ingredients.findIndex((g) => g.id === 'yellow')
    expect(tube('yellow')).toMatchObject({
      ...spots[1],
      swatch: CONFIG.ingredients[i].swatch,
    })
    // The word under the mixer is gone ("Empty: R" / "Low: B").
    expect(supplyLabels(state)).not.toHaveProperty('gauges')
  })

  it('spreads the canisters evenly along the two-tile mixer, all the same size, room for 8', () => {
    const state = withSupplies({ ounces: { white: full } })
    const mixer = state.layout.stations.find((s) => s.type === 'mixer')!
    expect([mixer.width, mixer.height]).toEqual([2, 1])
    const stock = one(state, 'mixer')
    expect(new Set(stock.tubes.map((t) => t.r))).toEqual(new Set([MIXER_RACK.radius]))
    for (const count of [1, 2, 3, 5, MIXER_RACK.slots]) {
      for (const [w, h] of [
        [2, 1],
        [1, 2],
      ]) {
        const spots = mixerCanisterSpots(count, w, h)
        expect(spots).toHaveLength(count)
        const along = spots.map((s) => (w >= h ? s.u : s.v))
        const across = new Set(spots.map((s) => (w >= h ? s.v : s.u)))
        // One row along the back, clear of the can in front of it.
        expect(across).toEqual(new Set([MIXER_RACK.back]))
        const can = mixerCanSpot(w, h)
        expect((w >= h ? can.v : can.u) - MIXER_RACK.back).toBeGreaterThan(MIXER_RACK.radius * 2)
        // Evenly spread over the whole length, the same room at each end.
        const gaps = along.slice(1).map((a, k) => a - along[k])
        for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0])
        expect(along[0]).toBeCloseTo(Math.max(w, h) - along[count - 1])
        // Never touching, even with eight.
        for (const gap of gaps) expect(gap).toBeGreaterThan(MIXER_RACK.radius * 2)
        expect(along[0] - MIXER_RACK.radius).toBeGreaterThan(0)
        expect(along[count - 1] + MIXER_RACK.radius).toBeLessThan(Math.max(w, h))
      }
    }
  })

  it('tells every canister apart by its own colour and symbol', () => {
    const state = withSupplies({ ounces: { white: full }, ingredients: [...INGREDIENT_IDS] })
    const stock = one(state, 'mixer')
    expect(stock.tubes).toHaveLength(INGREDIENT_IDS.length)
    expect(new Set(stock.tubes.map((t) => t.swatch)).size).toBe(INGREDIENT_IDS.length)
    expect(new Set(stock.tubes.map((t) => t.symbol)).size).toBe(INGREDIENT_IDS.length)
    for (const t of stock.tubes) {
      const ingredient = CONFIG.ingredients.find((i) => i.id === t.ingredient)!
      expect(t).toMatchObject({ swatch: ingredient.swatch, symbol: ingredient.symbol })
    }
  })

  it('draws every mixer in the store', () => {
    const state = withSupplies({ ounces: { white: full } })
    const mixers = state.layout.stations.filter((s) => s.type === 'mixer')
    expect(supplyStock(state).filter((s) => s.kind === 'mixer')).toHaveLength(mixers.length)
  })

  it('stands under the cans in the mixer and over the mixer itself', () => {
    expect(IN_STATION_DEPTH.stock).toBeGreaterThan(IN_STATION_DEPTH.marks)
    expect(IN_STATION_DEPTH.stock).toBeLessThan(IN_STATION_DEPTH.cans)
  })
})

describe('warehouse shelves', () => {
  const caseCans = CONFIG.front.emptyCans

  it('counts a case per case of stock, rounded up', () => {
    const state = withSupplies({ stockCans: caseCans * 2 + 1, stockOunces: { white: full } })
    expect(casesInStock(state.stock, 'emptyCans')).toBe(3)
    expect(casesInStock(state.stock, 'white')).toBe(1)
    expect(casesInStock(state.stock, 'yellow')).toBe(0)
  })

  it('draws the can cases following stock, up to the shelf room', () => {
    const shelf = one(withSupplies(), 'canCases')
    const room = shelf.spots.length
    // Two levels, one case per tile.
    expect(room).toBe(shelf.width * shelf.height * 2)
    expect(drawnCount(one(withSupplies({ stockCans: caseCans * 50 }), 'canCases'))).toBe(room)
    expect(drawnCount(one(withSupplies({ stockCans: caseCans + 1 }), 'canCases'))).toBe(2)
    expect(drawnCount(one(withSupplies({ stockCans: 1 }), 'canCases'))).toBe(1)
    expect(drawnCount(one(withSupplies({ stockCans: 0 }), 'canCases'))).toBe(0)
  })

  it('fills the lower level first', () => {
    const shelf = one(withSupplies({ stockCans: caseCans }), 'canCases')
    expect(shelf.spots.find((s) => s.filled)?.level).toBe(0)
    const levels = shelf.spots.map((s) => s.level)
    expect(levels).toEqual([...levels].sort((a, b) => a - b))
    const lower = shelf.spots.find((s) => s.level === 0)!
    const upper = shelf.spots.find((s) => s.level === 1)!
    expect(upper.z).toBeGreaterThan(lower.z)
  })

  it('takes a case a player is carrying off its shelf', () => {
    const base = withSupplies({ stockCans: caseCans * 2, stockOunces: { white: full * 3 } })
    const carrying = (p1: GameState['players'][number]['carrying'], p2 = p1) => ({
      ...base,
      players: base.players.map((p, i) => ({ ...p, carrying: i === 0 ? p1 : p2 })),
    })
    expect(drawnCount(one(base, 'canCases'))).toBe(2)
    expect(drawnCount(one(carrying('emptyCans', null), 'canCases'))).toBe(1)
    expect(drawnCount(one(carrying('emptyCans'), 'canCases'))).toBe(0)
    expect(drawnCount(one(carrying('white', null), 'cartridgeRack'), 'white')).toBe(2)
    // Never below none.
    const last = withSupplies({ stockCans: 1 })
    const both = {
      ...last,
      players: last.players.map((p) => ({ ...p, carrying: 'emptyCans' as const })),
    }
    expect(drawnCount(one(both, 'canCases'))).toBe(0)
  })

  it('draws up to four cartridges per unlocked ingredient in the rack', () => {
    const state = withSupplies({
      ingredients: ['white', 'yellow', 'blue'],
      stockOunces: { white: full * 8, yellow: full + 1, blue: 0, red: full * 8 },
    })
    const rack = one(state, 'cartridgeRack')
    expect(drawnCount(rack, 'white')).toBe(4)
    expect(drawnCount(rack, 'yellow')).toBe(2)
    expect(drawnCount(rack, 'blue')).toBe(0)
    // Its bare spots still show where blue goes; a locked ingredient has none.
    expect(rack.spots.filter((s) => s.product === 'blue')).toHaveLength(4)
    expect(rack.spots.some((s) => s.product === 'red')).toBe(false)
  })

  it('draws up to four resin cartridges and four powder bags on the base shelf (8.4)', () => {
    const resinCartridge = toUnits(CONFIG.front.resinOunces)
    const bag = CONFIG.front.powderScoops
    const shelfOf = (stockResin: number, stockPowder: number) =>
      one(withSupplies({ stockResin, stockPowder }), 'baseShelf')
    const empty = shelfOf(0, 0)
    // Four spots each, the resin along its first tile and the powder along its second.
    expect(empty.spots.filter((s) => s.product === 'resin')).toHaveLength(4)
    expect(empty.spots.filter((s) => s.product === 'powder')).toHaveLength(4)
    expect(drawnCount(empty)).toBe(0)
    const along = (p: 'resin' | 'powder') =>
      empty.spots.filter((s) => s.product === p).map((s) => s.u)
    expect(Math.max(...along('resin'))).toBeLessThan(1)
    expect(Math.min(...along('powder'))).toBeGreaterThan(1)
    // A cartridge per canister's worth and a bag per hopperful, rounded up, lower level first.
    const some = shelfOf(resinCartridge + 1, bag)
    expect(drawnCount(some, 'resin')).toBe(2)
    expect(drawnCount(some, 'powder')).toBe(1)
    expect(some.spots.find((s) => s.filled && s.product === 'powder')?.level).toBe(0)
    const plenty = shelfOf(resinCartridge * 9, bag * 9)
    expect([drawnCount(plenty, 'resin'), drawnCount(plenty, 'powder')]).toEqual([4, 4])
    expect(casesInStock(withSupplies({ stockPowder: bag * 2 + 1 }).stock, 'powder')).toBe(3)
    // One a player carries comes off the shelf.
    const state = withSupplies({ stockResin: resinCartridge * 2, stockPowder: bag * 2 })
    const carrying = {
      ...state,
      players: state.players.map((p, i) => ({
        ...p,
        carrying: i === 0 ? ('resin' as const) : ('powder' as const),
      })),
    }
    expect(drawnCount(one(carrying, 'baseShelf'), 'resin')).toBe(1)
    expect(drawnCount(one(carrying, 'baseShelf'), 'powder')).toBe(1)
  })

  it('shows a carried resin cartridge and a bag of powder by name and shape (8.4)', () => {
    const state = withSupplies({ stockResin: 800, stockPowder: 16 })
    const carrying = {
      ...state,
      players: state.players.map((p, i) => ({
        ...p,
        carrying: i === 0 ? ('resin' as const) : ('powder' as const),
      })),
    }
    expect(supplyLabels(carrying).carried.map((c) => [c.text, c.form])).toEqual([
      ['Resin', 'cartridge'],
      ['Powder', 'bag'],
    ])
    const cans = {
      ...state,
      players: state.players.map((p) => ({ ...p, carrying: 'emptyCans' as const })),
    }
    expect(supplyLabels(cans).carried[0]).toMatchObject({ text: 'Cans', form: 'case' })
  })
})

describe('redrawing', () => {
  it('keeps the glassware while only what is in it changes', () => {
    const base = (list: StationStock[]) => list.find((s) => s.kind === 'baseStation')!
    const before = base(supplyStock(withSupplies({ cans: 3, stockCans: 10 })))
    const after = base(
      supplyStock(withSupplies({ cans: 3, stockCans: 10, frontResin: toUnits(2) }))
    )
    expect(after.key).not.toBe(before.key)
    expect(after.solidKey).toBe(before.solidKey)
  })

  it('changes the key only when what is drawn changes', () => {
    const a = supplyStock(withSupplies({ cans: 3, stockCans: 10 }))
    const b = supplyStock(withSupplies({ cans: 3, stockCans: 11 }))
    const c = supplyStock(withSupplies({ cans: 2, stockCans: 13 }))
    // 10 and 11 cans are both two cases: nothing drawn changes.
    expect(b.map((s) => s.key)).toEqual(a.map((s) => s.key))
    const key = (list: StationStock[], kind: StockKind) => list.find((s) => s.kind === kind)?.key
    expect(key(c, 'canSupply')).not.toBe(key(a, 'canSupply'))
    expect(key(c, 'canCases')).not.toBe(key(a, 'canCases'))
    expect(key(c, 'mixer')).toBe(key(a, 'mixer'))
    // 8.4: the base station's resin canister follows its own resin, the base shelf the
    // warehouse's.
    const d = supplyStock(withSupplies({ cans: 3, stockCans: 10, frontResin: toUnits(2) }))
    expect(key(d, 'baseStation')).not.toBe(key(a, 'baseStation'))
    expect(key(d, 'baseShelf')).toBe(key(a, 'baseShelf'))
    expect(key(d, 'canSupply')).toBe(key(a, 'canSupply'))
    const e = supplyStock(withSupplies({ cans: 3, stockCans: 10, stockResin: toUnits(8) }))
    expect(key(e, 'baseShelf')).not.toBe(key(a, 'baseShelf'))
    expect(key(e, 'baseStation')).toBe(key(a, 'baseStation'))
  })
})

describe('both screens', () => {
  it("draws the same on the guest's screen from the host's snapshot", () => {
    for (const options of [
      { cans: 6, ounces: { white: full }, stockCans: 20, stockResin: 2400, stockPowder: 60 },
      { cans: 2, ounces: { white: toUnits(1) }, stockCans: 3, stockResin: 50, stockPowder: 1 },
      {},
    ]) {
      const host = withSupplies({ ...options, ingredients: ['white'] })
      const { layout, ...rest } = host
      const decoded = decodeSnapshotState(JSON.parse(JSON.stringify(rest)), layout)
      expect(decoded).not.toBeNull()
      const guest = { ...host, ...decoded! }
      expect(supplyStock(guest)).toEqual(supplyStock(host))
    }
  })
})
