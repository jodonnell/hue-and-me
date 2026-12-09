import { decodeSnapshotState } from '@/src/net'
import {
  CONFIG,
  INGREDIENT_IDS,
  SHEEN_IDS,
  createGame,
  noUpgrades,
  toUnits,
  withCanisters,
  type GameState,
  type IngredientId,
  type SheenId,
} from '@/src/sim'
import { MIXER_RACK, mixerCanSpot, mixerCanisterSpots } from '@/src/render/artHeights'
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
    sheens?: Partial<Record<SheenId, number>>
    ounces?: Partial<Record<IngredientId, number>>
    stockCans?: number
    stockSheens?: Partial<Record<SheenId, number>>
    stockOunces?: Partial<Record<IngredientId, number>>
    ingredients?: IngredientId[]
    unlockedSheens?: SheenId[]
  } = {}
): GameState {
  const base = createGame(1)
  const unlocks = {
    ...base.unlocks,
    ingredients: options.ingredients ?? [...INGREDIENT_IDS],
    sheens: options.unlockedSheens ?? base.unlocks.sheens,
  }
  const sheens = {} as Record<SheenId, number>
  const stockSheens = {} as Record<SheenId, number>
  for (const id of SHEEN_IDS) {
    sheens[id] = options.sheens?.[id] ?? 0
    stockSheens[id] = options.stockSheens?.[id] ?? 0
  }
  const ounces = {} as Record<IngredientId, number>
  const stockOunces = {} as Record<IngredientId, number>
  for (const id of INGREDIENT_IDS) {
    ounces[id] = options.ounces?.[id] ?? 0
    stockOunces[id] = options.stockOunces?.[id] ?? 0
  }
  let front = { emptyCans: options.cans ?? 0, sheens, canisters: base.front.canisters.slice(0, 0) }
  for (const s of base.layout.stations) {
    if (s.type === 'mixer') front = withCanisters(front, base.layout, s.id, ounces)
  }
  return {
    ...base,
    unlocks,
    front,
    stock: { emptyCans: options.stockCans ?? 0, sheens: stockSheens, ounces: stockOunces },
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
    // Deeper sheen bins: room for 6 of each.
    const sheens = {
      ...withSupplies({ sheens: { matte: 6 } }),
      upgrades: { ...noUpgrades(), sheenSupply: 1 },
    }
    expect(drawnCount(one(sheens, 'sheenSupply'), 'matte')).toBe(6)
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

describe('the sheen supply', () => {
  it('draws a row per unlocked sheen with a tub per unit', () => {
    const unlockedSheens: SheenId[] = ['matte', 'semiGloss', 'eggshell']
    const stock = one(
      withSupplies({
        unlockedSheens,
        sheens: { matte: CONFIG.front.sheenUnits, semiGloss: 1, eggshell: 0, satin: 3 },
      }),
      'sheenSupply'
    )
    expect(stock.spots).toHaveLength(unlockedSheens.length * CONFIG.front.sheenUnits)
    expect(drawnCount(stock, 'matte')).toBe(CONFIG.front.sheenUnits)
    expect(drawnCount(stock, 'semiGloss')).toBe(1)
    expect(drawnCount(stock, 'eggshell')).toBe(0)
    // A locked sheen isn't drawn.
    expect(drawnCount(stock, 'satin')).toBe(0)
    expect(stock.spots.some((s) => s.product === 'satin')).toBe(false)
    // Each sheen keeps its own row (one v per sheen), and its own colour.
    for (const sheen of unlockedSheens) {
      const row = stock.spots.filter((s) => s.product === sheen)
      expect(new Set(row.map((s) => s.v)).size).toBe(1)
      expect(new Set(row.map((s) => s.color)).size).toBe(1)
    }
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
  const caseSheen = CONFIG.front.sheenUnits

  it('counts a case per case of stock, rounded up', () => {
    const state = withSupplies({ stockCans: caseCans * 2 + 1, stockOunces: { white: full } })
    expect(casesInStock(state.stock, 'emptyCans')).toBe(3)
    expect(casesInStock(state.stock, 'white')).toBe(1)
    expect(casesInStock(state.stock, 'yellow')).toBe(0)
    expect(casesInStock(state.stock, 'matte')).toBe(0)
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

  it('gives each unlocked sheen its share of the sheen shelf', () => {
    const unlockedSheens: SheenId[] = ['matte', 'semiGloss']
    const state = withSupplies({
      unlockedSheens,
      stockSheens: { matte: caseSheen * 20, semiGloss: caseSheen + 1, eggshell: 99 },
    })
    const shelf = one(state, 'sheenCases')
    const share = shelf.spots.length / unlockedSheens.length
    expect(shelf.spots.filter((s) => s.product === 'matte')).toHaveLength(share)
    expect(drawnCount(shelf, 'matte')).toBe(share)
    expect(drawnCount(shelf, 'semiGloss')).toBe(2)
    expect(drawnCount(shelf, 'eggshell')).toBe(0)
    const empty = one(withSupplies({ unlockedSheens }), 'sheenCases')
    expect(drawnCount(empty)).toBe(0)
    expect(empty.spots).toHaveLength(shelf.spots.length)
  })

  it('gives every sheen the same share however many are unlocked', () => {
    const shelfOf = (unlockedSheens: SheenId[]) =>
      one(withSupplies({ unlockedSheens, stockSheens: { matte: 99, highGloss: 99 } }), 'sheenCases')
    for (const unlockedSheens of [
      ['matte'],
      ['matte', 'semiGloss'],
      [...SHEEN_IDS],
    ] as SheenId[][]) {
      const shelf = shelfOf(unlockedSheens)
      const shares = unlockedSheens.map((id) => shelf.spots.filter((s) => s.product === id).length)
      expect(new Set(shares).size).toBe(1)
      // At least one case on each level, so a sheen shows going from plenty to low to out.
      expect(shares[0]).toBeGreaterThanOrEqual(2)
    }
    const all = shelfOf([...SHEEN_IDS])
    expect(drawnCount(all, 'highGloss')).toBe(drawnCount(all, 'matte'))
    expect(drawnCount(all, 'satin')).toBe(0)
    // The cases stay inside the shelf.
    for (const spot of all.spots) {
      expect(spot.u - all.size).toBeGreaterThan(0)
      expect(spot.u + all.size).toBeLessThan(all.width)
    }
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
})

describe('redrawing', () => {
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
  })
})

describe('both screens', () => {
  it("draws the same on the guest's screen from the host's snapshot", () => {
    for (const options of [
      { cans: 6, sheens: { matte: 4 }, ounces: { white: full }, stockCans: 20 },
      { cans: 2, sheens: { matte: 1 }, ounces: { white: toUnits(1) }, stockCans: 3 },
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
