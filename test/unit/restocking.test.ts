// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  applyAction,
  canistersOf,
  carriedCan,
  deliverSupply,
  emptyFront,
  fillFront,
  findFocus,
  frontWarnings,
  restock,
  returnSupply,
  suppliesOnHand,
  takeSupply,
  toOunces,
  toUnits,
  unavailableReason,
  type GameState,
  type PlayerId,
  type Station,
} from '@/src/sim'
import { emptyCanContents, mixedBaseContents } from '@/src/sim/cans'
import { openGame, testCan } from './simHelpers'
import { createDriver, type Driver } from './tutorialDriver'

/*
 * Physical restocking (5.10): the warehouse from day 1, the front's small supplies, cases and
 * cartridges carried by hand, and each mixer's own canisters.
 */

const FULL_CANISTER = toUnits(CONFIG.front.canisterOunces)

function stationOf(state: GameState, type: Station['type']): Station {
  const found = state.layout.stations.find((s) => s.type === type)
  if (!found) throw new Error(`No ${type}`)
  return found
}

function reason(outcome: { ok: boolean; reason?: string }): string {
  if (outcome.ok) throw new Error('expected a refusal')
  return outcome.reason ?? ''
}

/** An open game with p2 parked out of the way and nobody due. */
function driver(change: (state: GameState) => GameState = (s) => s): Driver {
  const game = openGame(1)
  const quiet: GameState = { ...game, day: { ...game.day, arrivals: [] } }
  return createDriver(change(quiet))
}

const carrying = (state: GameState, id: PlayerId = 'p1') =>
  state.players.find((p) => p.id === id)?.carrying ?? null

describe('the warehouse from day 1', () => {
  it('is part of a new store, with its shelves, and holds the stock not up front', () => {
    const game = openGame(1)
    for (const type of ['canCases', 'cartridgeRack', 'baseShelf'] as const) {
      expect(stationOf(game, type)).toBeDefined()
    }
    expect(game.unlocks.expansions).toContain('warehouse')
    // The front starts full from the starting stock; the rest is in the warehouse.
    expect(game.front.emptyCans + game.stock.emptyCans).toBe(CONFIG.startingStock.emptyCans)
    // 8.4: the base station's resin canister and powder hopper start full too.
    expect(game.front.resin).toBe(toUnits(CONFIG.front.resinOunces))
    expect(game.front.powder).toBe(CONFIG.front.powderScoops)
    expect(game.front.resin + game.stock.resin).toBe(toUnits(CONFIG.startingStock.resin))
    expect(game.front.powder + game.stock.powder).toBe(CONFIG.startingStock.powder)
  })
})

describe('front limits', () => {
  it('fills the front up to its limits, and no further, from the stock', () => {
    const game = openGame(1)
    const plenty = {
      emptyCans: 100,
      ounces: toOunces({ white: 100, yellow: 100, blue: 100 }),
      resin: toUnits(50),
      powder: 50,
    }
    const filled = fillFront(plenty, emptyFront(), game.layout, game.unlocks)
    expect(filled.front.emptyCans).toBe(CONFIG.front.emptyCans)
    expect(filled.stock.emptyCans).toBe(100 - CONFIG.front.emptyCans)
    // 8.4: the base station's resin canister and powder hopper too.
    expect(filled.front.resin).toBe(toUnits(CONFIG.front.resinOunces))
    expect(filled.stock.resin).toBe(toUnits(50 - CONFIG.front.resinOunces))
    expect(filled.front.powder).toBe(CONFIG.front.powderScoops)
    expect(filled.stock.powder).toBe(50 - CONFIG.front.powderScoops)
    const mixers = game.layout.stations.filter((s) => s.type === 'mixer')
    for (const mixer of mixers) {
      expect(canistersOf(filled.front, mixer.id).white).toBe(FULL_CANISTER)
    }
    expect(filled.stock.ounces.white).toBe(toUnits(100) - mixers.length * FULL_CANISTER)
  })

  it('fills what it can when the stock is short', () => {
    const game = openGame(1)
    const short = {
      emptyCans: 2,
      ounces: toOunces({ white: 3 }),
      resin: 0,
      powder: 0,
    }
    const filled = fillFront(short, emptyFront(), game.layout, game.unlocks)
    expect(filled.front.emptyCans).toBe(2)
    expect(filled.stock.emptyCans).toBe(0)
    expect(filled.stock.ounces.white).toBe(0)
  })
})

describe('carrying a case', () => {
  it('takes a case of empty cans and unloads exactly what the can supply is missing', () => {
    const d = driver((s) => ({ ...s, front: { ...s.front, emptyCans: 1 } }))
    const warehouse = d.state.stock.emptyCans
    d.standAt('p1', 'canCases')
    d.interact('p1', 'takeSupply')
    expect(carrying(d.state)).toBe('emptyCans')
    // Nothing leaves the warehouse until the case is unloaded.
    expect(d.state.stock.emptyCans).toBe(warehouse)
    d.standAt('p1', 'canSupply')
    d.interact('p1', 'unloadCase')
    expect(carrying(d.state)).toBeNull()
    expect(d.state.front.emptyCans).toBe(CONFIG.front.emptyCans)
    expect(d.state.stock.emptyCans).toBe(warehouse - (CONFIG.front.emptyCans - 1))
  })

  it('fills what it can when the warehouse is short', () => {
    const d = driver((s) => ({
      ...s,
      front: { ...s.front, emptyCans: 0 },
      stock: { ...s.stock, emptyCans: 2 },
    }))
    d.standAt('p1', 'canCases')
    d.interact('p1', 'takeSupply')
    d.standAt('p1', 'canSupply')
    d.interact('p1', 'unloadCase')
    expect(d.state.front.emptyCans).toBe(2)
    expect(d.state.stock.emptyCans).toBe(0)
  })

  it('refuses a full front supply, and the wrong place for the case', () => {
    const d = driver()
    d.standAt('p1', 'canCases')
    d.interact('p1', 'takeSupply')
    d.standAt('p1', 'canSupply')
    const focus = findFocus(d.state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(d.state, 'p1', focus)).toBe('The can supply is full.')
    const base = stationOf(d.state, 'baseStation')
    expect(reason(deliverSupply(d.state, 'p1', base))).toBe('This case goes on the can supply.')
  })

  it('puts a case back on its shelf, changing nothing', () => {
    const d = driver()
    const before = { stock: d.state.stock, front: d.state.front }
    d.standAt('p1', 'canCases')
    d.interact('p1', 'takeSupply')
    d.interact('p1', 'returnSupply')
    expect(carrying(d.state)).toBeNull()
    expect({ stock: d.state.stock, front: d.state.front }).toEqual(before)
    expect(reason(returnSupply(d.state, 'p1'))).toBe('You are not carrying anything back.')
  })

  it('refuses when the warehouse is out', () => {
    const d = driver((s) => ({ ...s, stock: { ...s.stock, emptyCans: 0 } }))
    d.standAt('p1', 'canCases')
    const focus = findFocus(d.state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(d.state, 'p1', focus)).toBe(
      'The warehouse is out of empty cans. Buy more between days.'
    )
    const shelf = stationOf(d.state, 'canCases')
    expect(reason(takeSupply(d.state, 'p1', shelf, 'emptyCans'))).toBe(
      'The warehouse is out of empty cans. Buy more between days.'
    )
  })
})

describe('one thing in hand at a time', () => {
  it("can't take a can while carrying a case, nor a case while holding a can", () => {
    const d = driver()
    d.standAt('p1', 'canCases')
    d.interact('p1', 'takeSupply')
    d.standAt('p1', 'canSupply')
    // Full, so nothing to unload; and no can taken either.
    d.step({ p1: { moveX: 0, moveY: 0, action: 'interact' } })
    expect(carriedCan(d.state, 'p1')).toBeUndefined()
    expect(carrying(d.state)).toBe('emptyCans')

    const holding = driver((s) => ({
      ...s,
      cans: [testCan('can-1', { kind: 'player', playerId: 'p1' }, emptyCanContents())],
      nextCanId: 2,
    }))
    holding.standAt('p1', 'canCases')
    expect(findFocus(holding.state, 'p1')).toBeNull()
    const shelf = stationOf(holding.state, 'canCases')
    expect(reason(takeSupply(holding.state, 'p1', shelf, 'emptyCans'))).toBe('Your hands are full.')
  })

  it("won't pick a bundle up from the pickup area while carrying a case, even on a stale focus", () => {
    const d = driver()
    d.standAt('p1', 'canCases')
    d.interact('p1', 'takeSupply')
    const pickup = stationOf(d.state, 'pickupArea')
    const state: GameState = {
      ...d.state,
      cans: [testCan('can-1', { kind: 'slot', stationId: pickup.id, slot: 0 }, emptyCanContents())],
      nextCanId: 2,
    }
    const focus = { stationId: pickup.id, slot: 0, action: 'pickUp' as const }
    expect(applyAction(state, 'p1', 'interact', focus)).toBe(state)
  })
})

describe('cartridges', () => {
  const mixerId = (s: GameState) => stationOf(s, 'mixer').id
  const withYellow = (units: number) => (s: GameState) => ({
    ...s,
    front: {
      ...s.front,
      canisters: s.front.canisters.map((c) =>
        c.stationId === mixerId(s) ? { ...c, ounces: { ...c.ounces, yellow: units } } : c
      ),
    },
  })

  it('fills a partly full canister to 8 oz; what was left in it is lost as waste', () => {
    const d = driver(withYellow(toUnits(3)))
    const warehouse = d.state.stock.ounces.yellow
    const waste = d.state.stats.waste
    d.standAt('p1', 'cartridgeRack')
    d.interact('p1', 'takeSupply', { supply: 'yellow' })
    expect(carrying(d.state)).toBe('yellow')
    d.standAt('p1', 'mixer')
    d.interact('p1', 'installCartridge')
    expect(carrying(d.state)).toBeNull()
    expect(canistersOf(d.state.front, mixerId(d.state)).yellow).toBe(FULL_CANISTER)
    // A whole cartridge from the warehouse; the 3 oz left in the canister are thrown away.
    expect(d.state.stock.ounces.yellow).toBe(warehouse - FULL_CANISTER)
    const lost = 3 * CONFIG.ingredients.find((i) => i.id === 'yellow')!.costPerOunce
    expect(d.state.stats.waste).toBe(waste + lost)
    expect(d.state.day.stats.waste).toBe(lost)
  })

  it('is what the warehouse has left when that is less than a cartridge', () => {
    const d = driver((s) => ({
      ...withYellow(0)(s),
      stock: { ...s.stock, ounces: { ...s.stock.ounces, yellow: toUnits(2.5) } },
    }))
    d.standAt('p1', 'cartridgeRack')
    d.interact('p1', 'takeSupply', { supply: 'yellow' })
    d.standAt('p1', 'mixer')
    d.interact('p1', 'installCartridge')
    expect(canistersOf(d.state.front, mixerId(d.state)).yellow).toBe(toUnits(2.5))
    expect(d.state.stock.ounces.yellow).toBe(0)
    expect(d.state.stats.waste).toBe(0)
  })

  it('refuses a cartridge that holds less than the canister has left', () => {
    // 2 oz left in the warehouse makes a 2 oz cartridge; the canister has 3 oz.
    const d = driver((s) => ({
      ...withYellow(toUnits(3))(s),
      stock: { ...s.stock, ounces: { ...s.stock.ounces, yellow: toUnits(2) } },
    }))
    d.standAt('p1', 'cartridgeRack')
    d.interact('p1', 'takeSupply', { supply: 'yellow' })
    d.standAt('p1', 'mixer')
    const focus = findFocus(d.state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(d.state, 'p1', focus)).toBe(
      'The cartridge holds less than the canister.'
    )
    const mixer = stationOf(d.state, 'mixer')
    expect(reason(deliverSupply(d.state, 'p1', mixer))).toBe(
      'The cartridge holds less than the canister.'
    )
    // Nothing changed: still carried, the canister and the warehouse as they were.
    expect(carrying(d.state)).toBe('yellow')
    expect(canistersOf(d.state.front, mixerId(d.state)).yellow).toBe(toUnits(3))
    expect(d.state.stock.ounces.yellow).toBe(toUnits(2))
    // Exactly as much as the canister has is still allowed (the level stays; nothing gained).
    const same = driver((s) => ({
      ...withYellow(toUnits(2))(s),
      stock: { ...s.stock, ounces: { ...s.stock.ounces, yellow: toUnits(2) } },
    }))
    same.standAt('p1', 'cartridgeRack')
    same.interact('p1', 'takeSupply', { supply: 'yellow' })
    same.standAt('p1', 'mixer')
    expect(findFocus(same.state, 'p1')?.action).toBe('installCartridge')
  })

  it('refuses a full canister', () => {
    const d = driver()
    d.standAt('p1', 'cartridgeRack')
    d.interact('p1', 'takeSupply', { supply: 'white' })
    d.standAt('p1', 'mixer')
    const focus = findFocus(d.state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(d.state, 'p1', focus)).toBe('The White canister is already full.')
  })

  it('needs a choice at the rack: interact without one takes nothing', () => {
    const d = driver()
    d.standAt('p1', 'cartridgeRack')
    d.step({ p1: { moveX: 0, moveY: 0, action: 'interact' } })
    expect(carrying(d.state)).toBeNull()
  })
})

describe('pouring from the canister', () => {
  it('stops pouring when the canister runs empty, though the warehouse has more', () => {
    const d = driver((s) => {
      const mixer = stationOf(s, 'mixer')
      return {
        ...withBlue(s, mixer.id, 30),
        cans: [
          testCan(
            'can-1',
            { kind: 'slot', stationId: mixer.id, slot: 0 },
            mixedBaseContents('matte')
          ),
        ],
        nextCanId: 2,
      }
    })
    d.standAt('p1', 'mixer')
    d.interact('p1', 'openMixer')
    for (let i = 0; i < 20; i++) d.step({ p1: { moveX: 0, moveY: 0, pour: 'blue' } })
    const can = d.state.cans.find((c) => c.id === 'can-1')
    expect(can?.ounces.blue).toBe(30)
    const mixer = stationOf(d.state, 'mixer')
    expect(canistersOf(d.state.front, mixer.id).blue).toBe(0)
    expect(d.state.stock.ounces.blue).toBeGreaterThan(0)
    expect(d.state.players[0].mixerLock?.pouring ?? null).toBeNull()
  })
})

describe('the base station’s resin and powder (8.4)', () => {
  const RESIN_FULL = toUnits(CONFIG.front.resinOunces)
  const HOPPER_FULL = CONFIG.front.powderScoops
  const withBase = (resin: number, powder: number) => (s: GameState) => ({
    ...s,
    front: { ...s.front, resin, powder },
  })

  it('keeps resin cartridges and powder bags on the base shelf, chosen in its picker', () => {
    const d = driver(withBase(toUnits(3), 5))
    d.standAt('p1', 'baseShelf')
    expect(findFocus(d.state, 'p1')?.action).toBe('takeSupply')
    // Interact without a choice takes nothing (the picker asks which).
    d.step({ p1: { moveX: 0, moveY: 0, action: 'interact' } })
    expect(carrying(d.state)).toBeNull()
    // Nothing else is kept here.
    const shelf = stationOf(d.state, 'baseShelf')
    expect(reason(takeSupply(d.state, 'p1', shelf, 'white'))).toBe('That is not kept here.')
    expect(reason(takeSupply(d.state, 'p1', stationOf(d.state, 'cartridgeRack'), 'resin'))).toBe(
      'That is not kept here.'
    )
    d.interact('p1', 'takeSupply', { supply: 'resin' })
    expect(carrying(d.state)).toBe('resin')
    // Nothing leaves the warehouse until it's installed, and it can be put back.
    expect(d.state.stock.resin).toBe(toUnits(CONFIG.startingStock.resin) - RESIN_FULL)
    d.interact('p1', 'returnSupply')
    expect(carrying(d.state)).toBeNull()
    d.interact('p1', 'takeSupply', { supply: 'powder' })
    expect(carrying(d.state)).toBe('powder')
  })

  it('installs a resin cartridge at the base station: the canister full, the rest lost', () => {
    // 8.5: the warehouse given a full starting stock's resin (24 oz), since the bigger canister
    // (16 oz, from 8) is more than the 8 oz a new game leaves there.
    const d = driver((s) => ({
      ...withBase(toUnits(3), HOPPER_FULL)(s),
      stock: { ...s.stock, resin: toUnits(CONFIG.startingStock.resin) },
    }))
    const warehouse = d.state.stock.resin
    expect(warehouse).toBeGreaterThan(RESIN_FULL)
    const waste = d.state.stats.waste
    d.standAt('p1', 'baseShelf')
    d.interact('p1', 'takeSupply', { supply: 'resin' })
    // Not at a mixer or the can supply.
    d.standAt('p1', 'mixer')
    expect(findFocus(d.state, 'p1')?.action).toBe('unavailable')
    expect(unavailableReason(d.state, 'p1', findFocus(d.state, 'p1'))).toBe(
      'This goes in the base station.'
    )
    d.standAt('p1', 'baseStation')
    expect(findFocus(d.state, 'p1')?.action).toBe('installCartridge')
    d.interact('p1', 'installCartridge')
    expect(carrying(d.state)).toBeNull()
    expect(d.state.front.resin).toBe(RESIN_FULL)
    expect(d.state.stock.resin).toBe(warehouse - RESIN_FULL)
    // The 3 oz left in the canister are thrown away, at resin's cost.
    const lost = 3 * CONFIG.pricing.resinCostPerOunce
    expect(d.state.stats.waste).toBe(waste + lost)
    expect(d.state.day.stats.waste).toBe(lost)
  })

  it('empties a bag of powder into the hopper, taking only what is missing', () => {
    // 8.5: the warehouse given a full starting stock's powder (60 scoops), since the bigger
    // hopper (48 scoops, from 24) needs more than the 12 a new game leaves there.
    const d = driver((s) => ({
      ...withBase(RESIN_FULL, 5)(s),
      stock: { ...s.stock, powder: CONFIG.startingStock.powder },
    }))
    const warehouse = d.state.stock.powder
    expect(warehouse).toBeGreaterThan(HOPPER_FULL - 5)
    d.standAt('p1', 'baseShelf')
    d.interact('p1', 'takeSupply', { supply: 'powder' })
    d.standAt('p1', 'baseStation')
    expect(findFocus(d.state, 'p1')?.action).toBe('unloadCase')
    d.interact('p1', 'unloadCase')
    expect(carrying(d.state)).toBeNull()
    expect(d.state.front.powder).toBe(HOPPER_FULL)
    expect(d.state.stock.powder).toBe(warehouse - (HOPPER_FULL - 5))
    expect(d.state.stats.waste).toBe(0)
    // A warehouse short of a hopperful gives all it has.
    const short = driver((s) => ({
      ...withBase(RESIN_FULL, 2)(s),
      stock: { ...s.stock, powder: 3 },
    }))
    short.standAt('p1', 'baseShelf')
    short.interact('p1', 'takeSupply', { supply: 'powder' })
    short.standAt('p1', 'baseStation')
    short.interact('p1', 'unloadCase')
    expect([short.state.front.powder, short.state.stock.powder]).toEqual([5, 0])
  })

  it('refuses a full canister or hopper, an empty warehouse and a short cartridge', () => {
    const d = driver()
    const base = stationOf(d.state, 'baseStation')
    d.standAt('p1', 'baseShelf')
    d.interact('p1', 'takeSupply', { supply: 'resin' })
    d.standAt('p1', 'baseStation')
    expect(findFocus(d.state, 'p1')?.action).toBe('unavailable')
    expect(unavailableReason(d.state, 'p1', findFocus(d.state, 'p1'))).toBe(
      'The resin canister is already full.'
    )
    const bag = { ...d.state, players: d.state.players.map((p) => ({ ...p, carrying: null })) }
    const holding = {
      ...bag,
      players: bag.players.map((p) => (p.id === 'p1' ? { ...p, carrying: 'powder' as const } : p)),
    }
    expect(reason(deliverSupply(holding, 'p1', base))).toBe('The powder hopper is already full.')
    const noWarehouse = {
      ...holding,
      front: { ...holding.front, powder: 0 },
      stock: { ...holding.stock, powder: 0 },
    }
    expect(reason(deliverSupply(noWarehouse, 'p1', base))).toBe(
      'The warehouse is out of matting powder. Buy more between days.'
    )
    // A 1 oz cartridge (all the warehouse has) won't go on a canister holding 2 oz.
    const resin = {
      ...d.state,
      front: { ...d.state.front, resin: toUnits(2) },
      stock: { ...d.state.stock, resin: toUnits(1) },
    }
    expect(reason(deliverSupply(resin, 'p1', base))).toBe(
      'The cartridge holds less than the canister.'
    )
    // An empty warehouse has nothing to take.
    const empty = driver((s) => ({ ...s, stock: { ...s.stock, resin: 0 } }))
    expect(
      reason(takeSupply(empty.state, 'p1', stationOf(empty.state, 'baseShelf'), 'resin'))
    ).toBe('The warehouse is out of resin. Buy more between days.')
  })

  it('warns when the base station runs low or out, saying what to fetch', () => {
    const game = openGame(1)
    expect(frontWarnings(game).filter((w) => w.stationId === 'base-station')).toEqual([])
    const low = withBase(toUnits(CONFIG.front.low.resinOunces), CONFIG.front.low.powderScoops)(game)
    expect(frontWarnings(low).filter((w) => w.stationId === 'base-station')).toEqual([
      {
        product: 'resin',
        stationId: 'base-station',
        amount: toUnits(CONFIG.front.low.resinOunces),
        level: 'low',
        inWarehouse: game.stock.resin / 100,
      },
      {
        product: 'powder',
        stationId: 'base-station',
        amount: CONFIG.front.low.powderScoops,
        level: 'low',
        inWarehouse: game.stock.powder,
      },
    ])
    // Just above the low marks: no warning.
    const fine = withBase(
      toUnits(CONFIG.front.low.resinOunces) + 1,
      CONFIG.front.low.powderScoops + 1
    )(game)
    expect(frontWarnings(fine).filter((w) => w.stationId === 'base-station')).toEqual([])
    const out = withBase(0, 0)(game)
    expect(
      frontWarnings(out)
        .filter((w) => w.stationId === 'base-station')
        .map((w) => [w.product, w.level])
    ).toEqual([
      ['resin', 'out'],
      ['powder', 'out'],
    ])
  })

  it('counts the base station’s resin and powder as on hand, and fills it in the debug restock', () => {
    const game = openGame(1)
    const onHand = suppliesOnHand(game)
    expect(onHand.resin).toBe(game.stock.resin + game.front.resin)
    expect(onHand.powder).toBe(game.stock.powder + game.front.powder)
    const restocked = restock(withBase(0, 0)(game))
    expect([restocked.front.resin, restocked.front.powder]).toEqual([RESIN_FULL, HOPPER_FULL])
  })
})

function withBlue(s: GameState, stationId: string, units: number): GameState {
  return {
    ...s,
    front: {
      ...s.front,
      canisters: s.front.canisters.map((c) =>
        c.stationId === stationId ? { ...c, ounces: { ...c.ounces, blue: units } } : c
      ),
    },
  }
}
