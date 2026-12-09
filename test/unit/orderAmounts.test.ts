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
  mixedBaseContents,
  orderAmounts,
  orderItemAmount,
  paintTarget,
  pigmentsOnly,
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
  type Mix,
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

/** A finished Matte can of exactly this paint (base and pigments). */
function paint(id: string, mix: Mix, location: CanLocation = HELD) {
  return testCan(id, location, { ...finishedCanContents('BLU-02', 'matte'), ...mix })
}

/** 8.1: a base of `water` and `resin` and these pigments (all in hundredths of an ounce). */
function mixOf(water: number, resin: number, pigments: Parameters<typeof toOunces>[0]): Mix {
  return { ounces: toOunces(pigments), water, resin }
}

/** Exactly `amount` of Sky Blue, base and pigments. */
const sky = (amount: number) => paintTarget(SKY_BLUE, amount)

/** An open Matte can in the mixer, on its way, holding this paint. */
function inMixer(mix: Mix, id = 'can-1'): Can {
  return testCan(
    id,
    { kind: 'slot', stationId: 'mixer-1', slot: 0 },
    { ...mixedBaseContents('matte'), state: 'mixing', ...mix }
  )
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
    const total = (ounces: Parameters<typeof toOunces>[0]) =>
      canAmount(pigmentsOnly(toOunces(ounces)))
    expect(total({ white: 0.4 })).toBe(100)
    expect(total({ white: 1.49 })).toBe(100)
    // Halfway: the larger.
    expect(total({ white: 1.5 })).toBe(200)
    expect(total({ white: 2.6, yellow: 0.3 })).toBe(300)
    expect(total({ white: 3, yellow: 1 })).toBe(400)
    expect(total({ white: 5 })).toBe(400)
    // 8.1: the base counts too.
    expect(canAmount(mixOf(50, 50, { white: 0.75, yellow: 0.25 }))).toBe(200)
    expect(canAmount(mixOf(100, 100, {}))).toBe(200)
    expect(canAmount(finishedCanContents('YLW-02', 'matte'))).toBe(400)
  })

  it('scale both tolerances with the amount, never below the minimums', () => {
    // 8.1: ±0.375 oz and ±0.125 oz at a full can (37.5 and 12.5 hundredths, rounded half up).
    expect(tolerancesAt(400)).toEqual({ sale: 38, perfect: 13 })
    expect(tolerancesAt(300)).toEqual({ sale: 29, perfect: 10 })
    // 2 oz's perfect would be ±0.07: the minimum (±0.08) instead.
    expect(tolerancesAt(200)).toEqual({ sale: 19, perfect: 8 })
    // 1 oz would be ±0.1 / ±0.03: the sale tolerance just at its minimum (±0.1), the perfect one
    // the minimum (±0.08).
    expect(tolerancesAt(100)).toEqual({ sale: 10, perfect: 8 })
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
  it('scales the recipe: 2 oz of Butter Up is 0.5 oz each of water and resin, 0.75 oz White and 0.25 oz Yellow', () => {
    expect(recipeForAmount(BUTTER_UP, 200)).toEqual(toOunces({ white: 1.5, yellow: 0.5 }))
    expect(paintTarget(BUTTER_UP, 200)).toEqual(mixOf(50, 50, { white: 0.75, yellow: 0.25 }))
    expect(matchMix(mixOf(50, 50, { white: 0.75, yellow: 0.25 }))).toEqual({
      kind: 'color',
      color: BUTTER_UP,
      accuracy: 'perfect',
      amount: 200,
    })
  })

  it.each([
    // amount, perfect, good, off (hundredths of an ounce White over by: the perfect tolerance,
    // the sale tolerance and just past it)
    [100, 8, 10, 11],
    [200, 8, 19, 20],
    [300, 10, 29, 30],
    [400, 13, 38, 39],
  ])(
    'at %i hundredths: perfect within the scaled tolerances, good within, else off',
    (amount, perfect, good, off) => {
      const target = paintTarget(BUTTER_UP, amount)
      const at = (over: number): Mix => ({
        ...target,
        ounces: { ...target.ounces, white: target.ounces.white + over },
      })
      // Under by as much is the same, the base's resin too.
      const under = (by: number): Mix => ({
        ...target,
        ounces: { ...target.ounces, yellow: target.ounces.yellow - by },
      })
      expect(mixAccuracy(at(perfect), BUTTER_UP, CONFIG, amount)).toBe('perfect')
      expect(mixAccuracy(at(good), BUTTER_UP, CONFIG, amount)).toBe('good')
      expect(mixAccuracy(at(off), BUTTER_UP, CONFIG, amount)).toBe('off')
      expect(mixAccuracy(under(good), BUTTER_UP, CONFIG, amount)).toBe('good')
      expect(
        mixAccuracy({ ...target, resin: target.resin - good }, BUTTER_UP, CONFIG, amount)
      ).toBe('good')
      expect(mixAccuracy({ ...target, resin: target.resin - off }, BUTTER_UP, CONFIG, amount)).toBe(
        'off'
      )
      // A can at the amount sells for an item of the amount, and never one 2 oz or more away.
      for (const other of orderAmounts()) {
        const sells = canMatchesItem(
          { ...at(perfect), sheen: 'matte' },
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
    const full = finishedCanContents('YLW-02', 'matte')
    const half = finishedCanContents('YLW-02', 'matte', CONFIG, 200)
    expect(canMatchesItem(full, item('YLW-02', 400))).toBe(true)
    expect(canMatchesItem(full, item('YLW-02', 200))).toBe(false)
    expect(canMatchesItem(half, item('YLW-02', 200))).toBe(true)
    expect(canMatchesItem(half, item('YLW-02', 400))).toBe(false)
  })

  it('still sells an underpoured full can as 4 oz, as before 7.2', () => {
    // A full can's base and 1.48 oz of Butter Up's pigments (3.48 oz): White 0.35 oz short of
    // 4 oz's W1.5 Y0.5, within ±0.375.
    const under = { ...mixOf(100, 100, { white: 1.15, yellow: 0.33 }), sheen: 'matte' as const }
    expect(sellsAs(under, BUTTER_UP, CONFIG, 400)).toBe(true)
    expect(canMatchesItem(under, item('YLW-02', 400))).toBe(true)
    // It's within 3 oz's tolerances too, so it fills either; shown as 3 oz, the nearer.
    expect(canMatchesItem(under, item('YLW-02', 300))).toBe(true)
    expect(canMatchesItem(under, item('YLW-02', 200))).toBe(false)
    expect(matchMix(under)).toMatchObject({ kind: 'color', color: BUTTER_UP, amount: 300 })
    const state = store(
      [order(1, [item('YLW-02', 400)])],
      [testCan('can-1', HELD, { ...finishedCanContents('YLW-02', 'matte'), ...under })]
    )
    expect(matchItemsToCans(state)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-1' }])
  })

  it('shows a can of two amounts as the nearest, and fills an item of either', () => {
    // 3.5 oz exactly: halfway, so shown as the larger.
    const between = { ...mixOf(88, 87, { white: 1.31, yellow: 0.44 }), sheen: 'matte' as const }
    expect(matchMix(between)).toMatchObject({ color: BUTTER_UP, amount: 400 })
    expect(canMatchesItem(between, item('YLW-02', 300))).toBe(true)
    expect(canMatchesItem(between, item('YLW-02', 400))).toBe(true)
  })

  it('pays the perfect-mix bonus by the tolerance at the item’s amount', () => {
    const can = (white: number, blue: number) => mixOf(50, 50, { white, blue })
    // 2 oz of Sky Blue (W0.75 B0.25 on its base): perfect within ±0.08 oz, sells within ±0.19.
    expect(mixBonusFor(can(0.8, 0.2), item('BLU-02', 200))).toBeGreaterThan(0)
    expect(sellsAs(can(0.85, 0.15), SKY_BLUE, CONFIG, 200)).toBe(true)
    expect(mixBonusFor(can(0.85, 0.15), item('BLU-02', 200))).toBe(0)
  })

  it('knows what a part-poured can can still become at an amount', () => {
    const white = mixOf(50, 50, { white: 0.75 })
    // A 2 oz base and 0.75 oz of White is on its way to 2 oz (or more) of Butter Up, not to 1 oz
    // of anything (too much of everything for that).
    expect(canStillBecome(white, CONFIG, 200)).toContain(BUTTER_UP)
    expect(canStillBecome(white, CONFIG, 400)).toContain(BUTTER_UP)
    expect(canStillBecome(white, CONFIG, 100)).toEqual([])
  })
})

describe('order items and cans of an amount', () => {
  it('counts a can on its way only for an item of an amount it can still become', () => {
    const mixing = (mix: Mix): Can =>
      testCan('can-1', HELD, { ...mixedBaseContents('matte'), state: 'mixing', ...mix })
    // A full base and 1.2 oz of White and Yellow, Butter Up's way round: past 2 oz's base and
    // White, so only 3 or 4 oz now.
    const can = mixing(mixOf(100, 100, { white: 1.1, yellow: 0.1 }))
    expect(canCountsForItem(can, item('YLW-02', 400))).toBe(true)
    expect(canCountsForItem(can, item('YLW-02', 300))).toBe(true)
    expect(canCountsForItem(can, item('YLW-02', 200))).toBe(false)
    // Too little paint yet to count for a full can (under 0.5 oz of pigments), but plenty for 1 oz.
    const little = mixing(mixOf(25, 25, { white: 0.25 }))
    expect(canCountsForItem(little, item('YLW-02', 400))).toBe(false)
    expect(canCountsForItem(little, item('YLW-02', 100))).toBe(true)
  })

  it('gives finished paint only to the order of its amount', () => {
    const state = store(
      [order(1, [item('BLU-02', 400)]), order(2, [item('BLU-02', 200)])],
      [paint('can-1', sky(200), { kind: 'slot', stationId: 'shelf-1', slot: 0 })]
    )
    expect(matchItemsToCans(state)).toEqual([{ orderNumber: 2, item: 0, canId: 'can-1' }])
    expect(refreshOrderStatuses(state).orders.map((o) => o.items[0].status)).toEqual([
      'toDo',
      'inProgress',
    ])
  })

  it('never makes a 4 oz order out of two 2 oz cans', () => {
    const state = store([order(1, [item('BLU-02', 400)])])
    const twoHalves = [paint('can-1', sky(200)), paint('can-2', sky(200))]
    const plan = planHandOver(state, twoHalves, state.customers[0])
    expect(plan.ok).toBe(false)
    if (!plan.ok) expect(plan.reason).toMatch(/Wrong amount: they asked for 4 oz of Sky Blue/)
  })

  it('serves a two-can order with a full can and a small one, each to its own item', () => {
    const state = store([order(1, [item('BLU-02', 200), item('BLU-02', 400)])])
    const cans = [paint('can-1', sky(400)), paint('can-2', sky(200))]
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
    const shelved = paint('can-1', sky(200), { kind: 'slot', stationId: 'shelf-1', slot: 0 })
    expect(canAmount(shelved)).toBe(200)
    for (const other of [100, 300, 400]) {
      const wrong = store([order(1, [item('BLU-02', other)])], [shelved])
      expect(matchItemsToCans(wrong)).toEqual([])
    }
    const right = store([order(1, [item('BLU-02', 200)])], [shelved])
    expect(matchItemsToCans(right)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-1' }])
  })

  it('names only a full can while it is mixed, and calls a mixer complete only for paint wanted', () => {
    const mixerStatus = (s: GameState) =>
      machineStatuses(s).find((m) => m.stationId === 'mixer-1')?.status
    // A 1 oz base and 0.5 oz of White, partway to 4 oz of Butter Up: it would sell as 1 oz of
    // White, but nobody wants that, so it's still being mixed, not complete, and shown as what's
    // been poured.
    const white = inMixer(mixOf(25, 25, { white: 0.5 }))
    expect(matchCan(white)).toMatchObject({ kind: 'partial' })
    const partway = store([order(1, [item('YLW-02', 400)])], [white])
    expect(mixerStatus(partway)).toBe('occupied')
    // If an order does want 1 oz of White, it's complete.
    const wanted = store([order(1, [item('WHT-01', 100)])], [white])
    expect(mixerStatus(wanted)).toBe('complete')
    // 2 oz of Sky Blue for a 2 oz order is complete; for a full one it's still being mixed.
    const half = inMixer(sky(200))
    expect(mixerStatus(store([order(1, [item('BLU-02', 200)])], [half]))).toBe('complete')
    expect(mixerStatus(store([order(1, [item('BLU-02', 400)])], [half]))).toBe('occupied')
    // A full can of a color is complete whatever is ordered.
    expect(mixerStatus(store([], [inMixer(sky(400))]))).toBe('complete')
  })

  it('calls a mixer complete only for an item no other can is set for', () => {
    const half = inMixer(sky(200))
    const mixerStatus = (s: GameState) =>
      machineStatuses(s).find((m) => m.stationId === 'mixer-1')?.status
    const wanted = [order(1, [item('BLU-02', 200)])]
    expect(mixerStatus(store(wanted, [half]))).toBe('complete')
    // The item is set aside in the pickup area already.
    const setAside: Can = {
      ...testCan(
        'can-2',
        { kind: 'slot', stationId: 'pickup-area', slot: 0 },
        { ...finishedCanContents('BLU-02', 'matte', CONFIG, 200), state: 'ready' }
      ),
      assignment: { order: 1, item: 0 },
    }
    const ready = store([order(1, [{ ...item('BLU-02', 200), status: 'ready' }])], [half, setAside])
    expect(mixerStatus(ready)).toBe('occupied')
    // Finished paint on the shelf is matched to it.
    const shelved = paint('can-2', sky(200), { kind: 'slot', stationId: 'shelf-1', slot: 0 })
    expect(mixerStatus(store(wanted, [half, shelved]))).toBe('occupied')
  })

  it('says a mixer is short of paint only if it can’t reach the smallest item the can could be', () => {
    // A 2 oz base and 0.75 oz of White.
    const white = inMixer(mixOf(50, 50, { white: 0.75 }))
    // Only 0.3 oz of Blue left in the mixer's canisters.
    const low = (s: GameState): GameState => ({
      ...s,
      front: {
        ...s.front,
        canisters: s.front.canisters.map((c) =>
          c.stationId === 'mixer-1' ? { ...c, ounces: toOunces({ blue: 0.3 }) } : c
        ),
      },
    })
    const mixerStatus = (s: GameState) =>
      machineStatuses(s).find((m) => m.stationId === 'mixer-1')?.status
    // Enough for 2 oz of Sky Blue (0.25 oz of Blue to go).
    expect(mixerStatus(low(store([order(1, [item('BLU-02', 200)])], [white])))).toBe('occupied')
    // Not for a full can of it (1.25 oz of pigments to go).
    expect(mixerStatus(low(store([order(1, [item('BLU-02', 400)])], [white])))).toBe(
      'missingIngredients'
    )
    expect(mixerStatus(low(store([], [white])))).toBe('missingIngredients')
  })

  it('sets desk cans out so a can of two amounts leaves the item another can needs', () => {
    const desk = (id: string, mix: Mix, slot: number) =>
      paint(id, mix, { kind: 'slot', stationId: 'front-counter', slot })
    // Sky Blue at 3 and 4 oz (3.48 oz, shown as 3 oz), then at 3 oz only (2.87 oz).
    const both = mixOf(88, 88, { white: 1.32, blue: 0.4 })
    const three = mixOf(70, 70, { white: 1.1, blue: 0.37 })
    for (const amount of [300, 400]) expect(sellsAs(both, SKY_BLUE, CONFIG, amount)).toBe(true)
    expect(matchMix(both)).toMatchObject({ color: SKY_BLUE, amount: 300 })
    expect(sellsAs(three, SKY_BLUE, CONFIG, 300)).toBe(true)
    expect(sellsAs(three, SKY_BLUE, CONFIG, 400)).toBe(false)
    const state = store(
      [order(1, [item('BLU-02', 300), item('BLU-02', 400)])],
      [desk('can-1', both, 0), desk('can-2', three, 1)]
    )
    expect(deskClaims(state).map((c) => [c.canId, c.item])).toEqual([
      ['can-1', 1],
      ['can-2', 0],
    ])
  })

  it('matches a 1 oz can by the same rules', () => {
    expect(matchMix(sky(100))).toMatchObject({ kind: 'color', color: SKY_BLUE, amount: 100 })
    // No Blue at all is not Sky Blue at 1 oz (0.12 oz short is past ±0.1).
    const noBlue = { ...sky(100), ounces: { ...sky(100).ounces, blue: 0 } }
    expect(sky(100).ounces.blue).toBe(12)
    expect(sellsAs(noBlue, SKY_BLUE, CONFIG, 100)).toBe(false)
  })
})
