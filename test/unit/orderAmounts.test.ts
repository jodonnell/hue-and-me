import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  amountWeights,
  averageAmountShare,
  canAmount,
  canCountsForItem,
  canMatchesItem,
  canStillBecome,
  colorByCode,
  createGame,
  deskClaims,
  finishedCanContents,
  matchItemsToCans,
  machineStatuses,
  matchCan,
  matchMix,
  mixAccuracy,
  mixBonusFor,
  orderAmounts,
  orderItemAmount,
  planHandOver,
  recipeForAmount,
  refreshOrderStatuses,
  sellsAs,
  tolerancesAt,
  toOunces,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type OrderItem,
} from '@/src/sim'
import { openDay, testCan } from './simHelpers'

/*
 * 7.2: orders in any size. Each can in an order asks for 1, 2, 3 or 4 oz; a can of paint fills an
 * item when it sells as the item's color at the item's amount: the recipe scaled to that amount,
 * with the tolerances scaled too. A can may sell at two neighbouring amounts and fills either; it's
 * shown as the one nearest its total.
 */

const BUTTER_UP = colorByCode('YLW-02')!
const SKY_BLUE = colorByCode('BLU-02')!
const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const HELD: CanLocation = { kind: 'player', playerId: 'p1' }

function item(color: string, amount: number, sheen: OrderItem['sheen'] = 'matte'): OrderItem {
  return { color, sheen, amount, status: 'toDo' }
}

function order(number: number, items: OrderItem[]): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items,
    placedTick: 0,
    status: 'open',
    claims: [],
  }
}

function waiting(number: number, x: number): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(x),
    y: center(8),
    tile: { x, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 1500,
    patienceTotal: 1900,
    ordering: null,
    orderNumber: number,
    waitSpot: { x, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

/** A finished Matte can of exactly these ounces. */
function paint(id: string, ounces: Parameters<typeof toOunces>[0], location: CanLocation = HELD) {
  return testCan(id, location, {
    ...finishedCanContents('BLU-02', 'matte'),
    ounces: toOunces(ounces),
  })
}

function store(orders: Order[], cans: Can[] = []): GameState {
  const game = createGame(5, NO_ARRIVALS)
  return {
    ...game,
    day: openDay(),
    orders,
    customers: orders.map((o, i) => waiting(o.number, 4 + i)),
    nextOrderNumber: orders.length + 1,
    nextCustomerId: orders.length + 1,
    cans,
    nextCanId: 100,
  }
}

describe('order amounts', () => {
  it('are 1, 2, 3 and 4 oz, and a can is shown as the one nearest its total', () => {
    expect(orderAmounts()).toEqual([100, 200, 300, 400])
    expect(canAmount(toOunces({ white: 0.4 }))).toBe(100)
    expect(canAmount(toOunces({ white: 1.49 }))).toBe(100)
    // Halfway: the larger.
    expect(canAmount(toOunces({ white: 1.5 }))).toBe(200)
    expect(canAmount(toOunces({ white: 2.6, yellow: 0.3 }))).toBe(300)
    expect(canAmount(toOunces({ white: 3, yellow: 1 }))).toBe(400)
    expect(canAmount(toOunces({ white: 5 }))).toBe(400)
  })

  it('scale both tolerances with the amount, never below the minimums', () => {
    expect(tolerancesAt(400)).toEqual({ sale: 75, perfect: 25 })
    expect(tolerancesAt(300)).toEqual({ sale: 56, perfect: 19 })
    expect(tolerancesAt(200)).toEqual({ sale: 38, perfect: 13 })
    // 1 oz would be ±0.19 / ±0.06: the minimums (±0.2 / ±0.08) instead.
    expect(tolerancesAt(100)).toEqual({ sale: 20, perfect: 8 })
  })

  it('are drawn by the day’s weights: full cans on days 1–2, then 7 in 8 full (7.3)', () => {
    // 7.3: before the first row (day 3) every can is full.
    expect(amountWeights(2)).toEqual([
      { amount: 100, weight: 0 },
      { amount: 200, weight: 0 },
      { amount: 300, weight: 0 },
      { amount: 400, weight: 1 },
    ])
    expect(amountWeights(3)).toEqual([
      { amount: 100, weight: 1 },
      { amount: 200, weight: 1 },
      { amount: 300, weight: 2 },
      { amount: 400, weight: 28 },
    ])
    const counts = (day: number) => {
      const seen = new Map<number, number>()
      for (let n = 1; n <= 4000; n++) {
        const amount = orderItemAmount(7, day, n, n % 3)
        seen.set(amount, (seen.get(amount) ?? 0) + 1)
      }
      return seen
    }
    expect([...counts(1).entries()]).toEqual([[400, 4000]])
    expect([...counts(2).entries()]).toEqual([[400, 4000]])
    const later = counts(3)
    expect([...later.keys()].sort()).toEqual([100, 200, 300, 400])
    expect(later.get(400)! / 4000).toBeGreaterThan(0.85)
    expect(later.get(400)! / 4000).toBeLessThan(0.9)
    expect(later.get(300)! / 4000).toBeGreaterThan(0.045)
    expect(later.get(300)! / 4000).toBeLessThan(0.08)
    // No more common later in the campaign.
    expect(amountWeights(30)).toEqual(amountWeights(3))
    expect(averageAmountShare(1)).toBe(1)
    expect(averageAmountShare(3)).toBeCloseTo(121 / 128)
    // The same seed, order and item always ask for the same amount.
    expect(orderItemAmount(7, 1, 12, 0)).toBe(orderItemAmount(7, 1, 12, 0))
  })

  it('are all full cans without weights, or with every weight 0', () => {
    const none: Config = { ...CONFIG, customers: { ...CONFIG.customers, amountWeights: [] } }
    const zero: Config = {
      ...CONFIG,
      customers: {
        ...CONFIG.customers,
        amountWeights: [{ fromDay: 1, byOunces: { 1: 0, 2: 0, 3: 0, 4: 0 } }],
      },
    }
    for (const config of [none, zero]) {
      for (let n = 1; n < 50; n++) expect(orderItemAmount(3, 1, n, 0, config)).toBe(400)
      expect(averageAmountShare(1, config)).toBe(1)
    }
  })
})

describe('matching at each amount', () => {
  it('scales the recipe: 2 oz of Butter Up is 1.5 oz White and 0.5 oz Yellow', () => {
    expect(recipeForAmount(BUTTER_UP, 200)).toEqual(toOunces({ white: 1.5, yellow: 0.5 }))
    expect(matchMix(toOunces({ white: 1.5, yellow: 0.5 }))).toEqual({
      kind: 'color',
      color: BUTTER_UP,
      accuracy: 'perfect',
      amount: 200,
    })
  })

  it.each([
    // amount, perfect, good, off (White over by: perfect, sale tolerance and just past it)
    [100, 0.08, 0.2, 0.21],
    [200, 0.13, 0.38, 0.39],
    [300, 0.19, 0.56, 0.57],
    [400, 0.25, 0.75, 0.76],
  ])(
    'at %i hundredths: perfect within the scaled tolerances, good within, else off',
    (amount, perfect, good, off) => {
      const recipe = recipeForAmount(BUTTER_UP, amount)
      const at = (over: number) =>
        toOunces({ white: recipe.white / 100 + over, yellow: recipe.yellow / 100 })
      // Under by as much is the same.
      const under = (by: number) =>
        toOunces({ white: recipe.white / 100, yellow: recipe.yellow / 100 - by })
      expect(mixAccuracy(at(perfect), BUTTER_UP, CONFIG, amount)).toBe('perfect')
      expect(mixAccuracy(at(good), BUTTER_UP, CONFIG, amount)).toBe('good')
      expect(mixAccuracy(at(off), BUTTER_UP, CONFIG, amount)).toBe('off')
      expect(mixAccuracy(under(good), BUTTER_UP, CONFIG, amount)).toBe('good')
      // A can at the amount sells for an item of the amount, and never one 2 oz or more away.
      for (const other of orderAmounts()) {
        const sells = canMatchesItem(
          { ounces: at(perfect), sheen: 'matte' },
          item('YLW-02', other),
          CONFIG
        )
        if (other === amount) expect(sells).toBe(true)
        if (Math.abs(other - amount) >= 200) expect(sells).toBe(false)
      }
      expect(sellsAs(at(off), BUTTER_UP, CONFIG, amount)).toBe(false)
    }
  )

  it('refuses a full can for a small order, and a small can for a full one', () => {
    const full = { ounces: toOunces({ white: 3, yellow: 1 }), sheen: 'matte' as const }
    const half = { ounces: toOunces({ white: 1.5, yellow: 0.5 }), sheen: 'matte' as const }
    expect(canMatchesItem(full, item('YLW-02', 400))).toBe(true)
    expect(canMatchesItem(full, item('YLW-02', 200))).toBe(false)
    expect(canMatchesItem(half, item('YLW-02', 200))).toBe(true)
    expect(canMatchesItem(half, item('YLW-02', 400))).toBe(false)
  })

  it('still sells an underpoured full can as 4 oz, as before 7.2', () => {
    // 3.45 oz of Butter Up's paint: White 0.6 oz short of 4 oz's W3 Y1, within ±0.75.
    const under = { ounces: toOunces({ white: 2.4, yellow: 1.05 }), sheen: 'matte' as const }
    expect(sellsAs(under.ounces, BUTTER_UP, CONFIG, 400)).toBe(true)
    expect(canMatchesItem(under, item('YLW-02', 400))).toBe(true)
    // It's within 3 oz's tolerances too, so it fills either; shown as 3 oz, the nearer.
    expect(canMatchesItem(under, item('YLW-02', 300))).toBe(true)
    expect(canMatchesItem(under, item('YLW-02', 200))).toBe(false)
    expect(matchMix(under.ounces)).toMatchObject({ kind: 'color', color: BUTTER_UP, amount: 300 })
    const state = store(
      [order(1, [item('YLW-02', 400)])],
      [testCan('can-1', HELD, { ...finishedCanContents('YLW-02', 'matte'), ounces: under.ounces })]
    )
    expect(matchItemsToCans(state)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-1' }])
  })

  it('shows a can of two amounts as the nearest, and fills an item of either', () => {
    // 3.5 oz exactly: halfway, so shown as the larger.
    const between = { ounces: toOunces({ white: 2.6, yellow: 0.9 }), sheen: 'matte' as const }
    expect(matchMix(between.ounces)).toMatchObject({ color: BUTTER_UP, amount: 400 })
    expect(canMatchesItem(between, item('YLW-02', 300))).toBe(true)
    expect(canMatchesItem(between, item('YLW-02', 400))).toBe(true)
  })

  it('pays the perfect-mix bonus by the tolerance at the item’s amount', () => {
    const can = (white: number, blue: number) => ({ ounces: toOunces({ white, blue }) })
    // 2 oz of Sky Blue: perfect within ±0.13 oz.
    expect(mixBonusFor(can(1.6, 0.4), item('BLU-02', 200))).toBeGreaterThan(0)
    expect(mixBonusFor(can(1.7, 0.3), item('BLU-02', 200))).toBe(0)
  })

  it('knows what a part-poured can can still become at an amount', () => {
    const white = toOunces({ white: 1.5 })
    // 1.5 oz of White is on its way to 2 oz (or more) of Butter Up, not to 1 oz of anything.
    expect(canStillBecome(white, CONFIG, 200)).toContain(BUTTER_UP)
    expect(canStillBecome(white, CONFIG, 400)).toContain(BUTTER_UP)
    expect(canStillBecome(white, CONFIG, 100)).toEqual([])
  })
})

describe('order items and cans of an amount', () => {
  it('counts a can on its way only for an item of an amount it can still become', () => {
    const mixing = (ounces: Parameters<typeof toOunces>[0]): Can =>
      testCan('can-1', HELD, { sheen: 'matte', state: 'mixing', ounces: toOunces(ounces) })
    // 2.4 oz of White and Yellow, Butter Up's way round: past 2 oz, so only 3 or 4 oz now.
    const can = mixing({ white: 2.2, yellow: 0.2 })
    expect(canCountsForItem(can, item('YLW-02', 400))).toBe(true)
    expect(canCountsForItem(can, item('YLW-02', 300))).toBe(true)
    expect(canCountsForItem(can, item('YLW-02', 200))).toBe(false)
    // Too little paint yet to count for a full can (under 1 oz), but plenty for 1 oz.
    expect(canCountsForItem(mixing({ white: 0.5 }), item('YLW-02', 400))).toBe(false)
    expect(canCountsForItem(mixing({ white: 0.5 }), item('YLW-02', 100))).toBe(true)
  })

  it('gives finished paint only to the order of its amount', () => {
    const state = store(
      [order(1, [item('BLU-02', 400)]), order(2, [item('BLU-02', 200)])],
      [paint('can-1', { white: 1.5, blue: 0.5 }, { kind: 'slot', stationId: 'shelf-1', slot: 0 })]
    )
    expect(matchItemsToCans(state)).toEqual([{ orderNumber: 2, item: 0, canId: 'can-1' }])
    expect(refreshOrderStatuses(state).orders.map((o) => o.items[0].status)).toEqual([
      'toDo',
      'inProgress',
    ])
  })

  it('never makes a 4 oz order out of two 2 oz cans', () => {
    const state = store([order(1, [item('BLU-02', 400)])])
    const twoHalves = [
      paint('can-1', { white: 1.5, blue: 0.5 }),
      paint('can-2', { white: 1.5, blue: 0.5 }),
    ]
    const plan = planHandOver(state, twoHalves, state.customers[0])
    expect(plan.ok).toBe(false)
    if (!plan.ok) expect(plan.reason).toMatch(/Wrong amount: they asked for 4 oz of Sky Blue/)
  })

  it('serves a two-can order with a full can and a small one, each to its own item', () => {
    const state = store([order(1, [item('BLU-02', 200), item('BLU-02', 400)])])
    const cans = [paint('can-1', { white: 3, blue: 1 }), paint('can-2', { white: 1.5, blue: 0.5 })]
    const plan = planHandOver(state, cans, state.customers[0])
    expect(plan).toEqual({
      ok: true,
      value: [
        { canId: 'can-1', item: 1 },
        { canId: 'can-2', item: 0 },
      ],
    })
  })
})

describe('a can’s amount on its own', () => {
  it('keeps its amount on the shelf: a stored 2 oz can only fills a 2 oz order', () => {
    const shelved = paint(
      'can-1',
      { white: 1.5, blue: 0.5 },
      { kind: 'slot', stationId: 'shelf-1', slot: 0 }
    )
    expect(canAmount(shelved.ounces)).toBe(200)
    for (const other of [100, 300, 400]) {
      const wrong = store([order(1, [item('BLU-02', other)])], [shelved])
      expect(matchItemsToCans(wrong)).toEqual([])
    }
    const right = store([order(1, [item('BLU-02', 200)])], [shelved])
    expect(matchItemsToCans(right)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-1' }])
  })

  it('names only a full can while it is mixed, and calls a mixer complete only for paint wanted', () => {
    const inMixer = (ounces: Parameters<typeof toOunces>[0]) =>
      testCan(
        'can-1',
        { kind: 'slot', stationId: 'mixer-1', slot: 0 },
        { sheen: 'matte', state: 'mixing', ounces: toOunces(ounces) }
      )
    const mixerStatus = (s: GameState) =>
      machineStatuses(s).find((m) => m.stationId === 'mixer-1')?.status
    // 1 oz of White, partway to 4 oz of Butter Up: it would sell as 1 oz of White, but nobody
    // wants that, so it's still being mixed, not complete, and shown as what's been poured.
    const white = inMixer({ white: 1 })
    expect(matchCan(white)).toMatchObject({ kind: 'partial' })
    const partway = store([order(1, [item('YLW-02', 400)])], [white])
    expect(mixerStatus(partway)).toBe('occupied')
    // If an order does want 1 oz of White, it's complete.
    const wanted = store([order(1, [item('WHT-01', 100)])], [white])
    expect(mixerStatus(wanted)).toBe('complete')
    // 2 oz of Sky Blue for a 2 oz order is complete; for a full one it's still being mixed.
    const half = inMixer({ white: 1.5, blue: 0.5 })
    expect(mixerStatus(store([order(1, [item('BLU-02', 200)])], [half]))).toBe('complete')
    expect(mixerStatus(store([order(1, [item('BLU-02', 400)])], [half]))).toBe('occupied')
    // A full can of a color is complete whatever is ordered.
    expect(mixerStatus(store([], [inMixer({ white: 3, blue: 1 })]))).toBe('complete')
  })

  it('calls a mixer complete only for an item no other can is set for', () => {
    const half = testCan(
      'can-1',
      { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      { sheen: 'matte', state: 'mixing', ounces: toOunces({ white: 1.5, blue: 0.5 }) }
    )
    const mixerStatus = (s: GameState) =>
      machineStatuses(s).find((m) => m.stationId === 'mixer-1')?.status
    const wanted = [order(1, [item('BLU-02', 200)])]
    expect(mixerStatus(store(wanted, [half]))).toBe('complete')
    // The item is set aside in the pickup area already.
    const setAside: Can = {
      ...testCan(
        'can-2',
        { kind: 'slot', stationId: 'pickup-area', slot: 0 },
        {
          ...finishedCanContents('BLU-02', 'matte'),
          ounces: toOunces({ white: 1.5, blue: 0.5 }),
          state: 'ready',
        }
      ),
      assignment: { order: 1, item: 0 },
    }
    const ready = store([order(1, [{ ...item('BLU-02', 200), status: 'ready' }])], [half, setAside])
    expect(mixerStatus(ready)).toBe('occupied')
    // Finished paint on the shelf is matched to it.
    const shelved = paint(
      'can-2',
      { white: 1.5, blue: 0.5 },
      { kind: 'slot', stationId: 'shelf-1', slot: 0 }
    )
    expect(mixerStatus(store(wanted, [half, shelved]))).toBe('occupied')
  })

  it('says a mixer is short of paint only if it can’t reach the smallest item the can could be', () => {
    const white = testCan(
      'can-1',
      { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      { sheen: 'matte', state: 'mixing', ounces: toOunces({ white: 1.5 }) }
    )
    // Only 0.6 oz of Blue left in the mixer's canisters.
    const low = (s: GameState): GameState => ({
      ...s,
      front: {
        ...s.front,
        canisters: s.front.canisters.map((c) =>
          c.stationId === 'mixer-1' ? { ...c, ounces: toOunces({ blue: 0.6 }) } : c
        ),
      },
    })
    const mixerStatus = (s: GameState) =>
      machineStatuses(s).find((m) => m.stationId === 'mixer-1')?.status
    // Enough for 2 oz of Sky Blue (0.5 oz of Blue to go).
    expect(mixerStatus(low(store([order(1, [item('BLU-02', 200)])], [white])))).toBe('occupied')
    // Not for a full can of it (2.5 oz to go).
    expect(mixerStatus(low(store([order(1, [item('BLU-02', 400)])], [white])))).toBe(
      'missingIngredients'
    )
    expect(mixerStatus(low(store([], [white])))).toBe('missingIngredients')
  })

  it('sets desk cans out so a can of two amounts leaves the item another can needs', () => {
    const desk = (id: string, ounces: Parameters<typeof toOunces>[0], slot: number) =>
      paint(id, ounces, { kind: 'slot', stationId: 'front-counter', slot })
    // Sky Blue at 3 and 4 oz (shown as 3 oz), then at 3 oz only.
    const state = store(
      [order(1, [item('BLU-02', 300), item('BLU-02', 400)])],
      [desk('can-1', { white: 2.5, blue: 0.9 }, 0), desk('can-2', { white: 2.2, blue: 0.75 }, 1)]
    )
    expect(deskClaims(state).map((c) => [c.canId, c.item])).toEqual([
      ['can-1', 1],
      ['can-2', 0],
    ])
  })

  it('matches a 1 oz can by the same rules', () => {
    const tiny = toOunces({ white: 0.75, blue: 0.25 })
    expect(matchMix(tiny)).toMatchObject({ kind: 'color', color: SKY_BLUE, amount: 100 })
    // No Blue at all is not Sky Blue at 1 oz (0.25 oz short is past ±0.2).
    expect(sellsAs(toOunces({ white: 0.75 }), SKY_BLUE)).toBe(false)
  })
})
