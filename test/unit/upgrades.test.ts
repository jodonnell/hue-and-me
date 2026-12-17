import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  baseShakeTicks,
  buyCart,
  canInSlot,
  canisterUnits,
  canistersOf,
  cartChangeProblem,
  changeCart,
  confirmDay,
  createGame,
  frontLimit,
  handHammerTicks,
  hammerTicks,
  mixedBaseContents,
  movePerTick,
  noUpgrades,
  pourRate,
  productionPatienceSeconds,
  readUpgrades,
  restock,
  sealTicks,
  secondsToTicks,
  setDayReady,
  shakeTicks,
  shakerTicks,
  spawnCustomer,
  tick,
  tipFor,
  toUnits,
  upgradePack,
  upgradeTierAt,
  upgradeTiers,
  upgradedConfig,
  UPGRADE_IDS,
  type CartLine,
  type GameState,
  type Station,
  type UpgradeId,
  type Upgrades,
} from '@/src/sim'
import { finishedCanContents } from '@/src/sim/cans'
import { gameWithPlayers, openGame, testCan } from './simHelpers'
import { upgradeEffectText } from '@/src/ui/upgradeText'
import { createDriver } from './tutorialDriver'

/*
 * 6.9: store upgrades: the tiers and their prices, the days they're sold from, buying them through
 * the cart (in order, once each), and what each one does in play.
 */

/** Owning `tiers` of upgrade `id` (and nothing else). */
function owning(id: UpgradeId, tiers = 1): Upgrades {
  return { ...noUpgrades(), [id]: tiers }
}

/** The results of day `day` with `cash`, an empty cart and these upgrades. */
function atResults(day: number, cash = 5000, upgrades: Upgrades = noUpgrades()): GameState {
  const base = createGame(3)
  return {
    ...base,
    cash,
    upgrades,
    day: { ...base.day, number: day, phase: 'results', ticksLeft: null, cart: [] },
  }
}

function add(state: GameState, id: UpgradeId, tier: number, delta = 1) {
  const step = { day: state.day.number, step: 'next' as const }
  return changeCart(state, 'p1', { step, product: 'upgrade', pack: upgradePack(id, tier), delta })
}

function addOk(state: GameState, id: UpgradeId, tier: number): GameState {
  const added = add(state, id, tier)
  if (!added.ok) throw new Error(added.reason)
  return added.value
}

function station(state: GameState, type: Station['type']): Station {
  const found = state.layout.stations.find((s) => s.type === type)
  if (!found) throw new Error(type)
  return found
}

describe('the upgrade lines', () => {
  it('cover capacity, speed, customers and machines with 10–14 lines of 1–3 tiers', () => {
    const lines = CONFIG.upgrades
    expect(lines.length).toBeGreaterThanOrEqual(10)
    expect(lines.length).toBeLessThanOrEqual(14)
    expect(new Set(lines.map((l) => l.group))).toEqual(
      new Set(['capacity', 'speed', 'customers', 'machines'])
    )
    expect(lines.map((l) => l.id)).toEqual(UPGRADE_IDS)
    for (const line of lines) {
      expect(line.tiers.length, line.id).toBeGreaterThanOrEqual(1)
      expect(line.tiers.length, line.id).toBeLessThanOrEqual(3)
    }
  })

  it('makes each tier a little dearer and sold no earlier than the one before', () => {
    for (const line of CONFIG.upgrades) {
      line.tiers.forEach((tier, i) => {
        expect(Number.isInteger(tier.cost), line.id).toBe(true)
        if (i === 0) {
          // The first tier of each is cheap: $100–500 (most $100–400).
          expect(tier.cost, line.id).toBeGreaterThanOrEqual(100)
          expect(tier.cost, line.id).toBeLessThanOrEqual(500)
          return
        }
        const before = line.tiers[i - 1]
        expect(tier.cost, line.id).toBeGreaterThan(before.cost)
        expect(tier.fromDay, line.id).toBeGreaterThan(before.fromDay)
      })
    }
    const cheapest = Math.min(...CONFIG.upgrades.map((l) => l.tiers[0].cost))
    expect(cheapest).toBeGreaterThanOrEqual(100)
    expect(cheapest).toBeLessThanOrEqual(400)
  })

  it('spreads its unlocks over the campaign: something new on sale most days to day 17', () => {
    const days = new Set(upgradeTiers().map((t) => t.fromDay))
    expect(Math.min(...days)).toBe(2)
    const between = [...Array(16)].map((_, i) => i + 2).filter((d) => days.has(d))
    expect(between.length).toBeGreaterThanOrEqual(14)
    // Every day from 2 on, at least one tier costing at most $400 is on sale.
    for (let day = 2; day <= 30; day++) {
      expect(
        upgradeTiers().some((t) => t.fromDay <= day && t.cost <= 400),
        `day ${day}`
      ).toBe(true)
    }
  })

  it('lists every tier once in shop order, with its pack', () => {
    const tiers = upgradeTiers()
    expect(tiers.map((t) => t.pack)).toEqual(tiers.map((_, i) => i))
    expect(upgradeTierAt(upgradePack('canSupply', 1))).toMatchObject({ id: 'canSupply', tier: 1 })
    expect(upgradePack('autoLidTuneUp', 1)).toBe(-1)
  })
})

describe('buying upgrades', () => {
  it('buys each tier of each upgrade, in order, once, charged as equipment', () => {
    let state = atResults(30, 100_000)
    let spent = 0
    for (const line of CONFIG.upgrades) {
      line.tiers.forEach((tier, i) => {
        state = addOk(state, line.id, i)
        spent += tier.cost
      })
    }
    const bought = buyCart(state)
    if (!bought.ok) throw new Error(bought.reason)
    expect(bought.value.cash).toBe(100_000 - spent)
    expect(bought.value.stats.spentOnEquipment).toBe(spent)
    expect(bought.value.day.cart).toEqual([])
    for (const line of CONFIG.upgrades) {
      expect(bought.value.upgrades[line.id]).toBe(line.tiers.length)
    }
    // Every line maxed: nothing more to add.
    for (const line of CONFIG.upgrades) {
      expect(add(bought.value, line.id, line.tiers.length).ok).toBe(false)
      expect(add(bought.value, line.id, 0)).toEqual({
        ok: false,
        reason: `The store already has that ${line.name.toLowerCase()}.`,
      })
    }
  })

  it('refuses tiers out of order, twice, before their day, or beyond the cash', () => {
    const state = atResults(20, 1000)
    expect(add(state, 'canSupply', 1)).toEqual({
      ok: false,
      reason: 'Upgrades are bought in order.',
    })
    const first = addOk(state, 'canSupply', 0)
    expect(add(first, 'canSupply', 0)).toEqual({
      ok: false,
      reason: 'That upgrade is in the cart.',
    })
    expect(addOk(first, 'canSupply', 1).day.cart).toHaveLength(2)
    const early = atResults(1, 1000)
    expect(add(early, 'canSupply', 0)).toEqual({
      ok: false,
      reason: 'Bigger can supply 1 is sold from day 2.',
    })
    const broke = atResults(20, 100)
    expect(add(broke, 'canSupply', 0)).toEqual({ ok: false, reason: 'Not enough cash.' })
    // Owned tiers aren't sold again; the next one is.
    const owned = atResults(20, 1000, owning('canSupply'))
    expect(add(owned, 'canSupply', 0).ok).toBe(false)
    expect(add(owned, 'canSupply', 1).ok).toBe(true)
  })

  it('takes the later tiers of a line out with an earlier one, and leaves other lines', () => {
    let state = atResults(20)
    state = addOk(state, 'canSupply', 0)
    state = addOk(state, 'canSupply', 1)
    state = addOk(state, 'bench', 0)
    const removed = add(state, 'canSupply', 0, -1)
    if (!removed.ok) throw new Error(removed.reason)
    expect(removed.value.day.cart).toEqual([
      { product: 'upgrade', pack: upgradePack('bench', 0), count: 1 },
    ])
  })

  it('refuses a cart that skips a tier or names one twice (a forged cart)', () => {
    const state = atResults(20)
    const forged: CartLine[] = [{ product: 'upgrade', pack: upgradePack('shoes', 1), count: 1 }]
    expect(buyCart({ ...state, day: { ...state.day, cart: forged } })).toEqual({
      ok: false,
      reason: 'Upgrades are bought in order.',
    })
    const twice: CartLine[] = [{ product: 'upgrade', pack: upgradePack('shoes', 0), count: 2 }]
    expect(buyCart({ ...state, day: { ...state.day, cart: twice } })).toEqual({
      ok: false,
      reason: 'Each upgrade is bought once.',
    })
  })

  it("is owned from the next day, through the host's confirm", () => {
    let state = addOk(atResults(4), 'shoes', 0)
    state = setDayReady(state, 'p1', true, { day: 4, step: 'next' })
    state = setDayReady(state, 'p2', true, { day: 4, step: 'next' })
    expect(
      cartChangeProblem(state, {
        step: { day: 4, step: 'next' },
        product: 'upgrade',
        pack: upgradePack('shoes', 0),
        delta: 1,
      })
    ).toBe('That upgrade is in the cart.')
    const confirmed = confirmDay(state)
    if (!confirmed.ok) throw new Error(confirmed.reason)
    expect(confirmed.value.day.number).toBe(5)
    expect(confirmed.value.upgrades.shoes).toBe(1)
    const shoes = CONFIG.upgrades.find((u) => u.id === 'shoes')!
    expect(confirmed.value.cash).toBe(5000 - shoes.tiers[0].cost)
  })
})

describe('the config as upgrades make it', () => {
  it('is the config itself with none, the same object each time, and never stacks', () => {
    expect(upgradedConfig(CONFIG, noUpgrades())).toBe(CONFIG)
    const once = upgradedConfig(CONFIG, owning('canSupply', 2))
    expect(upgradedConfig(CONFIG, owning('canSupply', 2))).toBe(once)
    // Upgrading an upgraded config starts from its base: nothing is added twice.
    expect(upgradedConfig(once, owning('bench'))).toBe(upgradedConfig(CONFIG, owning('bench')))
    expect(upgradedConfig(once, noUpgrades())).toBe(CONFIG)
    expect(upgradedConfig(once, owning('canSupply', 2))).toBe(once)
  })

  it.each([
    ['canSupply', (c: typeof CONFIG) => c.front.emptyCans, [6, 8, 10]],
    ['canisters', (c: typeof CONFIG) => c.front.canisterOunces, [16, 24, 32]],
    ['shoes', (c: typeof CONFIG) => c.movementSpeed, [4, 4.4, 4.8]],
    // 8.5: mixers pour half as fast (from 2 and 3 oz/s), and the nozzles add half as much; a can
    // of 8 oz (from 4) then doubled every figure again.
    ['nozzles', (c: typeof CONFIG) => c.machines.mixer.pourOuncesPerSecond, [2, 2.4, 2.8]],
    ['nozzles', (c: typeof CONFIG) => c.machines.advancedMixer.pourOuncesPerSecond, [3, 3.4, 3.8]],
    ['bench', (c: typeof CONFIG) => c.customers.queuePatienceSeconds, [50, 60, 70]],
    // 8.5: from 120 s for one can.
    ['radio', (c: typeof CONFIG) => c.customers.productionPatienceSeconds[0], [180, 190, 200]],
    [
      'signage',
      (c: typeof CONFIG) => c.pricing.tips.map((t) => t.percent).join(),
      ['10,5', '12,7', '14,9'],
    ],
    ['shakerTuneUp', (c: typeof CONFIG) => c.machines.shaker.shakeSeconds, [15, 13, 11]],
    ['shakerTuneUp', (c: typeof CONFIG) => c.machines.dualShaker.shakeSeconds, [15, 13, 11]],
    ['shakerTuneUp', (c: typeof CONFIG) => c.machines.expressShaker.shakeSeconds, [10, 10, 10]],
    [
      'lidHammer',
      (c: typeof CONFIG) => handHammerTicks(station(createGame(1), 'lidStation'), c),
      [50, 40, 30],
    ],
    ['autoLidTuneUp', (c: typeof CONFIG) => c.machines.autoLidHammer.sealSeconds, [3, 2]],
  ] as [UpgradeId, (c: typeof CONFIG) => unknown, unknown[]][])(
    '%s sets its number tier by tier',
    (id, read, values) => {
      values.forEach((value, tiers) => {
        expect(read(upgradedConfig(CONFIG, owning(id, tiers)))).toEqual(value)
      })
    }
  )

  it('counts tiers past a line’s last as its last', () => {
    expect(upgradedConfig(CONFIG, owning('autoLidTuneUp', 5))).toBe(
      upgradedConfig(CONFIG, owning('autoLidTuneUp', 1))
    )
  })
})

describe('each upgrade in play', () => {
  /** An open game with nobody due, owning `upgrades`. */
  function playing(upgrades: Upgrades, change: (s: GameState) => GameState = (s) => s) {
    const game = openGame(1)
    return createDriver(change({ ...game, upgrades, day: { ...game.day, arrivals: [] } }))
  }

  it('bigger can supply: a case fills it to 8 cans, and 10 with the second tier', () => {
    for (const [tiers, cans] of [
      [1, 8],
      [2, 10],
    ]) {
      const d = playing(owning('canSupply', tiers), (s) => ({
        ...s,
        front: { ...s.front, emptyCans: 1 },
      }))
      d.standAt('p1', 'canCases')
      d.interact('p1', 'takeSupply')
      d.standAt('p1', 'canSupply')
      d.interact('p1', 'unloadCase')
      expect(d.state.front.emptyCans).toBe(cans)
    }
    // Without it, a full supply of 6 takes no case; with it, 6 isn't full any more.
    const d = playing(owning('canSupply'))
    expect(d.state.front.emptyCans).toBe(6)
    d.standAt('p1', 'canCases')
    d.interact('p1', 'takeSupply')
    d.standAt('p1', 'canSupply')
    d.interact('p1', 'unloadCase')
    expect(d.state.front.emptyCans).toBe(8)
  })

  it('bigger canisters: a cartridge fills a canister to 24 oz', () => {
    const d = playing(owning('canisters'))
    const mixer = station(d.state, 'mixer')
    d.standAt('p1', 'cartridgeRack')
    d.interact('p1', 'takeSupply', { supply: 'white' })
    d.standAt('p1', 'mixer')
    d.interact('p1', 'installCartridge')
    expect(canistersOf(d.state.front, mixer.id).white).toBe(toUnits(24))
    expect(frontLimit('white', upgradedConfig(CONFIG, owning('canisters', 2)))).toBe(toUnits(32))
    expect(canisterUnits(upgradedConfig(CONFIG, owning('canisters')))).toBe(2400)
  })

  it('comfy shoes: players walk 4.4 and then 4.8 tiles a second', () => {
    expect(movePerTick(upgradedConfig(CONFIG, owning('shoes')))).toBe(220)
    expect(movePerTick(upgradedConfig(CONFIG, owning('shoes', 2)))).toBe(240)
    const start = {
      ...gameWithPlayers(CONFIG, { p1: { x: 5500, y: 4500 }, p2: { x: 11500, y: 4500 } }),
      upgrades: owning('shoes'),
    }
    const next = tick(start, { p1: { moveX: 1, moveY: 0, action: 'none' } })
    expect(next.players[0].x - start.players[0].x).toBe(220)
  })

  it('quick-pour nozzles: every mixer pours 0.4 oz a second faster per tier', () => {
    // 8.5 halved it (to 0.2 oz a second per tier, as mixers poured 1 oz a second, from 2); the
    // 8 oz can doubled it back (mixers pour 2 oz a second).
    const game = createGame(1)
    const mixer = station(game, 'mixer')
    expect(pourRate(mixer)).toBe(10)
    expect(pourRate(mixer, upgradedConfig(CONFIG, owning('nozzles')))).toBe(12)
    expect(pourRate(mixer, upgradedConfig(CONFIG, owning('nozzles', 2)))).toBe(14)
    const advanced = { ...mixer, machine: 'advancedMixer' as const }
    // 3.4 oz a second: 17 hundredths a tick.
    expect(pourRate(advanced, upgradedConfig(CONFIG, owning('nozzles')))).toBe(17)
  })

  it('waiting bench: customers queue 10 s longer', () => {
    const game = openGame(1)
    for (const [tiers, seconds] of [
      [0, 50],
      [1, 60],
      [2, 70],
    ]) {
      const spawned = spawnCustomer({ ...game, upgrades: owning('bench', tiers) })
      if (!spawned.ok) throw new Error(spawned.reason)
      expect(spawned.value.customers[0].patienceTotal).toBe(secondsToTicks(seconds))
    }
  })

  it('store radio: customers wait 10 s longer for their paint', () => {
    const items = [{ color: 'WHT-01', sheen: 'matte' as const }]
    expect(productionPatienceSeconds(items, upgradedConfig(CONFIG, owning('radio')))).toBe(
      productionPatienceSeconds(items) + 10
    )
  })

  it('better signage: happy customers tip 12%, then 14%', () => {
    const happy = { patience: 90, patienceTotal: 100 }
    expect(tipFor(100, happy)).toBe(10)
    expect(tipFor(100, happy, upgradedConfig(CONFIG, owning('signage')))).toBe(12)
    expect(tipFor(100, happy, upgradedConfig(CONFIG, owning('signage', 2)))).toBe(14)
    expect(
      tipFor(100, { patience: 60, patienceTotal: 100 }, upgradedConfig(CONFIG, owning('signage')))
    ).toBe(7)
  })

  it('shaker tune-up: a can is shaken in 13 s, then 11 s', () => {
    const game = createGame(1)
    const shaker = station(game, 'shaker')
    expect(shakerTicks(shaker, upgradedConfig(CONFIG, owning('shakerTuneUp')))).toBe(260)
    expect(shakerTicks(shaker, upgradedConfig(CONFIG, owning('shakerTuneUp', 2)))).toBe(220)
    // In play: a sealed can put in the shaker is done 13 s later.
    const sealed = testCan(
      'can-1',
      { kind: 'slot', stationId: shaker.id, slot: 0 },
      {
        ...finishedCanContents('WHT-01', 'matte'),
        state: 'shaking',
        hammerTicks: hammerTicks(),
        shakeTicks: 0,
      }
    )
    let state: GameState = {
      ...openGame(1),
      upgrades: owning('shakerTuneUp'),
      cans: [sealed],
      nextCanId: 2,
    }
    state = { ...state, day: { ...state.day, arrivals: [] } }
    for (let i = 0; i < 259; i++) state = tick(state, {})
    expect(canInSlot(state, shaker.id, 0)?.shakeTicks).toBeLessThan(300)
    state = tick(state, {})
    expect(canInSlot(state, shaker.id, 0)?.shakeTicks).toBe(300)
  })

  it('shaker tune-up: an open base shakes for less time, in proportion (8.1)', () => {
    const shaker = station(createGame(1), 'shaker')
    // 3 s of a 15 s shake; tuned up to 13 s, the base takes 3 × 13 / 15 = 2.6 s. 8.5: 3 s (from
    // 6 s), so 60 and 52 ticks (from 120 and 104).
    const base = baseShakeTicks()
    expect(base).toBe(60)
    const tuned = Math.round((base * 260) / shakeTicks())
    expect(tuned).toBe(52)
    const unmixed = testCan(
      'can-1',
      { kind: 'slot', stationId: shaker.id, slot: 0 },
      { ...mixedBaseContents('satin'), state: 'baseShaking', sheen: null, shakeTicks: 0 }
    )
    let state: GameState = {
      ...openGame(1),
      upgrades: owning('shakerTuneUp'),
      cans: [unmixed],
      nextCanId: 2,
    }
    state = { ...state, day: { ...state.day, arrivals: [] } }
    for (let i = 0; i < tuned - 1; i++) state = tick(state, {})
    expect(canInSlot(state, shaker.id, 0)?.shakeTicks).toBeLessThan(base)
    state = tick(state, {})
    // Its progress counts toward the standard 3 s: done after 52 ticks, not 60.
    expect(canInSlot(state, shaker.id, 0)).toMatchObject({ state: 'baseShaking', shakeTicks: base })
  })

  it('lid station hammer: hammering by hand seals a lid in 2 s, then 1.5 s', () => {
    const lid = station(createGame(1), 'lidStation')
    expect(handHammerTicks(lid)).toBe(hammerTicks())
    expect(handHammerTicks(lid, upgradedConfig(CONFIG, owning('lidHammer', 2)))).toBe(30)
    const loose = testCan(
      'can-1',
      { kind: 'slot', stationId: lid.id, slot: 0 },
      {
        ...finishedCanContents('WHT-01', 'matte'),
        state: 'looseLid',
        hammerTicks: 0,
        shakeTicks: 0,
      }
    )
    const base = gameWithPlayers(CONFIG, { p1: { x: 5500, y: 2400 }, p2: { x: 11500, y: 4500 } })
    let state: GameState = { ...base, upgrades: owning('lidHammer'), cans: [loose], nextCanId: 2 }
    for (let i = 0; i < 39; i++) state = tick(state, { p1: { moveX: 0, moveY: 0, hold: true } })
    expect(canInSlot(state, lid.id, 0)?.state).toBe('hammering')
    state = tick(state, { p1: { moveX: 0, moveY: 0, hold: true } })
    expect(canInSlot(state, lid.id, 0)?.state).toBe('sealed')
  })

  it('auto-lid tune-up: an auto-lid hammer seals in 2 s', () => {
    const auto = { ...station(createGame(1), 'lidStation'), machine: 'autoLidHammer' as const }
    expect(sealTicks(auto)).toBe(60)
    expect(sealTicks(auto, upgradedConfig(CONFIG, owning('autoLidTuneUp')))).toBe(40)
  })
})

describe('the debug restock', () => {
  it('fills the front to the limits the upgrades give', () => {
    const base = createGame(1)
    const low = {
      ...base,
      upgrades: { ...owning('canSupply', 2), canisters: 1 },
      front: { ...base.front, emptyCans: 0 },
    }
    const full = restock(low)
    expect(full.front.emptyCans).toBe(10)
    expect(full.front.canisters.every((c) => c.ounces.white === toUnits(24))).toBe(true)
    expect(restock({ ...low, upgrades: noUpgrades() }).front.emptyCans).toBe(6)
  })
})

describe('reading upgrades from a save or snapshot', () => {
  it('reads known tiers, fills in missing ones, and refuses malformed values', () => {
    expect(readUpgrades({ canSupply: 2, shoes: 1, retired: 3 })).toEqual({
      ...noUpgrades(),
      canSupply: 2,
      shoes: 1,
    })
    expect(readUpgrades({ autoLidTuneUp: 9 })).toEqual({ ...noUpgrades(), autoLidTuneUp: 1 })
    for (const bad of [null, [], 'x', { canSupply: -1 }, { canSupply: 1.5 }, { canSupply: '1' }]) {
      expect(readUpgrades(bad), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe("the shop's effect lines", () => {
  it('read each number from the rules, now and with the next tier', () => {
    const lines: [UpgradeId, number, number | null, string][] = [
      ['canSupply', 0, 0, 'Can supply holds 6 cans → 8 cans.'],
      ['canSupply', 2, null, 'Can supply holds 10 cans.'],
      ['canisters', 0, 0, 'Canisters hold 16 oz → 24 oz.'],
      ['shoes', 1, 1, 'Walk 4.4 tiles/s → 4.8 tiles/s.'],
      // 8.5: from 2 oz/s → 2.4 oz/s, then 1 oz/s → 1.2 oz/s; the 8 oz can doubled it back.
      ['nozzles', 0, 0, 'Mixers pour 2 oz/s → 2.4 oz/s.'],
      ['bench', 1, 1, 'Line patience 60 s → 70 s.'],
      // 8.5: from 120 s → 130 s.
      ['radio', 0, 0, 'Paint patience (1 can) 180 s → 190 s.'],
      ['signage', 0, 0, 'Top tip 10% → 12%.'],
      ['shakerTuneUp', 1, 1, 'Shakers take 13 s → 11 s.'],
      ['lidHammer', 0, 0, 'Hand hammering takes 2.5 s → 2 s.'],
      ['autoLidTuneUp', 1, null, 'Auto-lid seals in 2 s.'],
    ]
    for (const [id, owned, next, text] of lines) {
      expect(upgradeEffectText(id, owned, next)).toBe(text)
    }
    // A retuned rule shows in the text with no change to the text's code.
    expect(
      upgradeEffectText('bench', 0, 0, {
        ...CONFIG,
        customers: { ...CONFIG.customers, queuePatienceSeconds: 40 },
      })
    ).toBe('Line patience 40 s → 50 s.')
  })
})
