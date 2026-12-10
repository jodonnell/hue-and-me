// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  addLobbyPlayer,
  campaignUnlocks,
  captureCampaign,
  changeCart,
  colorByCode,
  confirmDay,
  createGame,
  createGameFromCampaign,
  createLobbyAs,
  dayForecast,
  daySchedule,
  dayStep,
  earnUnlocks,
  emptyStock,
  noUnlocks,
  pendingUnlocks,
  recipeOunces,
  restockTargets,
  setDayReady,
  shopForecast,
  spawnCustomer,
  startingUnlocks,
  tick,
  zeroStats,
  type Config,
  type GameState,
  type OrderItem,
  type StoreStats,
} from '@/src/sim'
import { selectShop } from '@/src/session'
import { openDay } from './simHelpers'

/*
 * 3.6: progression. Each rule in `CONFIG.unlocks` (days, lifetime sales, purchases) unlocks its
 * colors, ingredients, sheens and order sizes at the start of a day, never taking anything back;
 * customers order unlocked paint whether it's in stock or not.
 */

const ok = <T>(outcome: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.value
}

const totals = (patch: Partial<StoreStats> = {}): StoreStats => ({ ...zeroStats(), ...patch })
const RICH = totals({ sales: 100_000, spentOnCans: 100_000, cansSold: 1000 })

const readyBoth = (state: GameState) => setDayReady(setDayReady(state, 'p1', true), 'p2', true)

/** Day `day`'s results with these lifetime totals and what's unlocked by then. */
function atResults(day: number, stats: StoreStats, unlocks = campaignUnlocks(day, stats)) {
  const base = createGame(5)
  return {
    ...base,
    stats,
    unlocks,
    day: { ...base.day, number: day, phase: 'results' as const, ticksLeft: null },
  }
}

/** The next day's before opening, from `state`'s results. */
const nextDay = (state: GameState) => ok(confirmDay(readyBoth(state)))

describe('the unlock table', () => {
  it('unlocks every group and sheen, starting with the Days spec days 1–2 set', () => {
    const groups = new Set(CONFIG.unlocks.flatMap((r) => r.groups ?? []))
    const sheens = new Set(CONFIG.unlocks.flatMap((r) => r.sheens ?? []))
    expect([...groups].sort()).toEqual([...CONFIG.unlockGroups].sort())
    expect(sheens.size).toBe(CONFIG.sheens.length)
    // Every machine is sold once some rule unlocks it.
    const machines = new Set(CONFIG.unlocks.flatMap((r) => r.machines ?? []))
    expect(machines.size).toBe(Object.keys(CONFIG.machines).length)
    expect(new Set(CONFIG.unlocks.map((r) => r.id)).size).toBe(CONFIG.unlocks.length)
    expect(campaignUnlocks(1000, RICH)).toEqual(campaignUnlocks(1000, RICH, CONFIG))
    expect(campaignUnlocks(1000, RICH).colors).toHaveLength(CONFIG.colors.length)
    expect(startingUnlocks()).toEqual({
      ingredients: ['white', 'yellow', 'blue'],
      sheens: ['matte', 'semiGloss'],
      colors: ['WHT-01', 'BLU-02', 'YLW-02'],
      orderSize: 1,
      machines: ['shaker', 'mixer', 'lidStation'],
      // 5.10: the warehouse is part of the store from the start.
      expansions: ['warehouse'],
    })
  })

  it('never unlocks a color without the ingredients it needs', () => {
    for (let day = 1; day <= 25; day++) {
      for (const sales of [0, 600, 1600, 3200, 100_000]) {
        for (const spentOnCans of [0, 350]) {
          const unlocks = campaignUnlocks(day, totals({ sales, spentOnCans }))
          for (const code of unlocks.colors) {
            const recipe = recipeOunces(colorByCode(code)!)
            for (const [id, oz] of Object.entries(recipe)) {
              if (oz > 0) expect(unlocks.ingredients).toContain(id)
            }
          }
        }
      }
    }
  })

  it('never takes anything away', () => {
    const later = campaignUnlocks(12, RICH)
    expect(earnUnlocks(later, 1, zeroStats()).unlocks).toEqual(later)
    expect(earnUnlocks(later, 1, zeroStats()).earned).toEqual([])
  })
})

describe('each unlock trigger', () => {
  it('days: the early colors and Eggshell on day 3, not before', () => {
    const day2 = nextDay(atResults(1, zeroStats()))
    expect(day2.day.number).toBe(2)
    expect(day2.unlocks).toEqual(startingUnlocks())
    expect(day2.day.newUnlocks).toEqual([])
    const day3 = nextDay({ ...day2, day: { ...day2.day, phase: 'results', ticksLeft: null } })
    expect(day3.day.number).toBe(3)
    expect(day3.day.newUnlocks).toEqual(['early', 'eggshell'])
    expect(day3.unlocks.colors).toContain('GRN-01')
    expect(day3.unlocks.sheens).toEqual(['matte', 'semiGloss', 'eggshell'])
  })

  it('lifetime sales: Red from day 5 once sales reach $600, on a later day if they come later', () => {
    const short = nextDay(atResults(4, totals({ sales: 599 })))
    expect(short.day.number).toBe(5)
    expect(short.day.newUnlocks).toEqual(['twoCans'])
    expect(short.unlocks.ingredients).not.toContain('red')
    const enough = nextDay(atResults(4, totals({ sales: 600 })))
    expect(enough.day.newUnlocks).toEqual(['red', 'twoCans'])
    expect(enough.unlocks.ingredients).toContain('red')
    expect(enough.unlocks.colors).toContain('PNK-01')
    // Sales made on day 5 unlock Red on day 6.
    const day6 = nextDay({
      ...short,
      stats: totals({ sales: 700 }),
      day: { ...short.day, phase: 'results', ticksLeft: null },
    })
    expect(day6.day.newUnlocks).toEqual(['red'])
  })

  it("purchases: Satin from day 7 once $350 is spent, tonight's purchases included", () => {
    const short = nextDay(atResults(6, totals({ sales: 500, spentOnIngredients: 330 })))
    expect(short.day.newUnlocks).toEqual([])
    expect(short.unlocks.sheens).not.toContain('satin')
    // $27 of empty cans (10, 10% off) bought at the results counts towards the $350 before the
    // next day.
    let s: GameState = {
      ...atResults(6, totals({ sales: 500, spentOnIngredients: 330 })),
      stock: emptyStock(),
    }
    s = ok(changeCart(s, 'p1', { step: dayStep(s.day)!, product: 'emptyCans', pack: 0, delta: 10 }))
    const bought = nextDay(s)
    expect(bought.stats.spentOnCans).toBe(27)
    expect(bought.day.newUnlocks).toEqual(['satin'])
    expect(bought.unlocks.sheens).toContain('satin')
  })

  it('purchases: only supplies count towards Satin, not storage or equipment', () => {
    const s = atResults(
      6,
      totals({ sales: 500, spentOnIngredients: 300, spentOnStorage: 100, spentOnEquipment: 1500 })
    )
    expect(nextDay(s).unlocks.sheens).not.toContain('satin')
    const supplies = atResults(6, totals({ sales: 500, spentOnBase: 50, spentOnIngredients: 300 }))
    expect(nextDay(supplies).unlocks.sheens).toContain('satin')
  })

  it('notices: "Customers want harder colors" on day 21 only, unlocking nothing (5.6)', () => {
    const rule = CONFIG.unlocks.find((r) => r.id === 'harderColors')!
    expect(rule.notice).toBe('Customers want harder colors')
    // Announced the day the color weights start.
    expect(rule.fromDay).toBe(CONFIG.customers.colorWeights[0].fromDay)
    const at = (day: number) => nextDay(atResults(day - 1, RICH))
    const day21 = at(21)
    expect(day21.day.newUnlocks).toEqual(['harderColors'])
    expect(day21.unlocks).toEqual(at(20).unlocks)
    expect(at(20).day.newUnlocks).toEqual([])
    expect(at(22).day.newUnlocks).toEqual([])
    expect(at(26).day.newUnlocks).toEqual(['fourCans'])
    // Never "still to come", since it unlocks nothing.
    expect(pendingUnlocks(at(20).unlocks).map((r) => r.id)).not.toContain('harderColors')
    // Started from the dev switch: listed with everything else up to that day.
    const dev: Config = { ...CONFIG, debug: { ...CONFIG.debug, startDay: 21 } }
    expect(createGame(1, dev).day.newUnlocks).toContain('harderColors')
    expect(
      createGame(1, { ...dev, debug: { ...dev.debug, startDay: 20 } }).day.newUnlocks
    ).not.toContain('harderColors')
  })

  it('days and sales: Black and three-can orders from day 10, High-Gloss 13, complexity 4 at 16', () => {
    const day10 = nextDay(atResults(9, totals({ sales: 1600, spentOnCans: 100 })))
    expect(day10.day.newUnlocks).toEqual(['black', 'threeCans'])
    expect(day10.unlocks.orderSize).toBe(3)
    expect(day10.unlocks.ingredients).toContain('black')
    expect(day10.unlocks.colors).not.toContain('PUR-05')
    const day13 = nextDay(atResults(12, totals({ sales: 1600, spentOnCans: 100 })))
    expect(day13.day.newUnlocks).toEqual(['highGloss', 'automation'])
    expect(day13.unlocks.machines).toEqual([
      'shaker',
      'expressShaker',
      'dualShaker',
      'mixer',
      'advancedMixer',
      'lidStation',
      'autoLidHammer',
    ])
    const poor16 = nextDay(atResults(15, totals({ sales: 3199, spentOnCans: 100 })))
    expect(poor16.day.newUnlocks).toEqual([])
    const day16 = nextDay(atResults(15, totals({ sales: 3200, spentOnCans: 100 })))
    expect(day16.day.newUnlocks).toEqual(['late'])
    expect(day16.unlocks.colors).toContain('PUR-05')
    expect(day16.unlocks.colors).toHaveLength(CONFIG.colors.length)
  })

  it('order sizes: two-can orders from day 5, three from day 10 and four from day 26, in the schedule', () => {
    const at = (day: number) => campaignUnlocks(day, RICH)
    expect([1, 4, 5, 9, 10, 25, 26, 30].map((d) => at(d).orderSize)).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4,
    ])
    for (const day of [5, 10, 26]) {
      const sizes = daySchedule(11, day, at(day)).map((a) => a.cans)
      expect(Math.max(...sizes)).toBeLessThanOrEqual(at(day).orderSize)
    }
    // A debug spawn picks from the unlocked sizes too.
    const open = { ...createGame(3), unlocks: at(10), day: openDay(3) }
    const quiet: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
    const seen = new Set<number>()
    let s: GameState = open
    for (let i = 0; i < 20; i++) {
      s = ok(spawnCustomer({ ...s, customers: [] }, quiet))
      seen.add(s.customers[0].orderSize)
    }
    expect([...seen].sort()).toEqual([1, 2, 3])
  })
})

describe('starting a day', () => {
  it('a new game has the starting set, with nothing listed as new', () => {
    const game = createGame(1)
    expect(game.unlocks).toEqual(startingUnlocks())
    expect(game.day.newUnlocks).toEqual([])
  })

  it('a dev start day gets every rule up to it, listed as new, whatever the totals', () => {
    const dev: Config = { ...CONFIG, debug: { ...CONFIG.debug, startDay: 5 } }
    const game = createGame(1, dev)
    expect(game.day.number).toBe(5)
    expect(game.unlocks).toEqual(campaignUnlocks(5, RICH))
    expect(game.day.newUnlocks).toEqual(['early', 'eggshell', 'red', 'twoCans', 'storageMachines'])
  })

  it('a loaded campaign gets what it has earned by its day, keeping what it had', () => {
    const lobby = addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')
    const game = atResults(4, totals({ sales: 700 }))
    const campaign = captureCampaign(game, lobby)!
    expect(campaign.day).toBe(5)
    // Saved before the day started: day 4's unlocks.
    expect(campaign.unlocks.ingredients).not.toContain('red')
    const loaded = createGameFromCampaign(9, campaign)
    expect(loaded.day.number).toBe(5)
    expect(loaded.day.newUnlocks).toEqual(['red', 'twoCans'])
    expect(loaded.unlocks).toEqual(campaignUnlocks(5, totals({ sales: 700 })))
    // Something unlocked some other way (the debug toggle) stays.
    const extra = {
      ...campaign,
      unlocks: { ...campaign.unlocks, sheens: [...campaign.unlocks.sheens, 'satin' as const] },
    }
    expect(createGameFromCampaign(9, extra).unlocks.sheens).toContain('satin')
  })
})

describe('orders of unlocked paint', () => {
  it('ask for unlocked colors and sheens even when nothing is in stock', () => {
    const quiet: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
    const unlocks = campaignUnlocks(13, RICH)
    const base = createGame(8, quiet)
    // p1 at the register takes every order; the stock is empty.
    let s: GameState = {
      ...base,
      stock: emptyStock(),
      unlocks,
      day: openDay(8),
      players: base.players.map((p) =>
        p.id === 'p1' ? { ...p, x: 1500, y: 5500 } : { ...p, x: 9500, y: 3500 }
      ),
    }
    const items: OrderItem[] = []
    for (let n = 0; n < 12; n++) {
      s = ok(spawnCustomer({ ...s, customers: [], orders: [] }, quiet))
      for (let t = 0; t < 600 && s.orders.length === 0; t++) {
        s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, quiet)
        s = tick(s, {}, quiet)
      }
      expect(s.orders).toHaveLength(1)
      items.push(...s.orders[0].items)
    }
    for (const item of items) {
      expect(unlocks.colors).toContain(item.color)
      expect(unlocks.sheens).toContain(item.sheen)
    }
    // Colors and sheens with none of their supplies in stock are asked for all the same.
    expect(items.length).toBeGreaterThan(12)
    expect(items.some((i) => (recipeOunces(colorByCode(i.color)!).red ?? 0) > 0)).toBe(true)
    expect(items.some((i) => !['matte', 'semiGloss'].includes(i.sheen))).toBe(true)
    expect(s.stock).toEqual(emptyStock())
  })
})

describe('the forecast', () => {
  it("sizes orders from the unlocks, tomorrow's at the results", () => {
    expect(dayForecast(10, campaignUnlocks(10, RICH)).maxOrderSize).toBe(3)
    expect(dayForecast(10, noUnlocks()).maxOrderSize).toBe(1)
    const results = atResults(4, totals({ sales: 600 }))
    expect(shopForecast(results)).toMatchObject({ day: 5, maxOrderSize: 2 })
    // Red is on tomorrow's list of ingredients.
    expect(shopForecast(results).ingredients.map((i) => i.id)).toContain('red')
    // But the shop doesn't sell it until tomorrow, so restock doesn't buy it tonight.
    expect(selectShop(results)!.products.find((p) => p.id === 'red')!.unlocked).toBe(false)
    expect(restockTargets(results).map((t) => t.product)).not.toContain('red')
    expect(
      shopForecast(atResults(4, totals({ sales: 0 }))).ingredients.map((i) => i.id)
    ).not.toContain('red')
  })
})
