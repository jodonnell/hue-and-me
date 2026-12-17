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
 * 7.2: orders in any size. Each can in an order asks for 2, 4, 6 or 8 oz; a can of paint fills an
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
    takenBy: null,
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
  it('are 2, 4, 6 and 8 oz, and a can is shown as the one nearest its total', () => {
    expect(orderAmounts()).toEqual([200, 400, 600, 800])
    const total = (ounces: Parameters<typeof toOunces>[0]) =>
      canAmount(pigmentsOnly(toOunces(ounces)))
    expect(total({ white: 0.8 })).toBe(200)
    expect(total({ white: 2.98 })).toBe(200)
    // Halfway: the larger.
    expect(total({ white: 3 })).toBe(400)
    expect(total({ white: 5.2, yellow: 0.6 })).toBe(600)
    expect(total({ white: 6, yellow: 2 })).toBe(800)
    expect(total({ white: 10 })).toBe(800)
    // 8.1: the base counts too.
    expect(canAmount(mixOf(100, 100, { white: 1.5, yellow: 0.5 }))).toBe(400)
    expect(canAmount(mixOf(200, 200, {}))).toBe(400)
    expect(canAmount(finishedCanContents('YLW-02', 'matte'))).toBe(800)
  })

  it('scale both tolerances with the amount, never below the minimums', () => {
    // 8.1: ±0.75 oz and ±0.25 oz at a full can (75 and 25 hundredths).
    expect(tolerancesAt(800)).toEqual({ sale: 75, perfect: 25 })
    // 6 oz: 56.25 and 18.75 hundredths, rounded half up.
    expect(tolerancesAt(600)).toEqual({ sale: 56, perfect: 19 })
    // 4 oz's perfect would be ±0.125: the minimum (±0.16) instead.
    expect(tolerancesAt(400)).toEqual({ sale: 38, perfect: 16 })
    // 2 oz would be ±0.19 / ±0.06: the minimums (±0.2 and ±0.16) instead.
    expect(tolerancesAt(200)).toEqual({ sale: 20, perfect: 16 })
  })

  it('are drawn by the day’s weights: full cans on days 1–2, then 7 in 8 full (7.3)', () => {
    // 7.3: before the first row (day 3) every can is full.
    expect(amountWeights(2)).toEqual([
      { amount: 200, weight: 0 },
      { amount: 400, weight: 0 },
      { amount: 600, weight: 0 },
      { amount: 800, weight: 1 },
    ])
    expect(amountWeights(3)).toEqual([
      { amount: 200, weight: 1 },
      { amount: 400, weight: 1 },
      { amount: 600, weight: 2 },
      { amount: 800, weight: 28 },
    ])
    const counts = (day: number) => {
      const seen = new Map<number, number>()
      for (let n = 1; n <= 4000; n++) {
        const amount = orderItemAmount(7, day, n, n % 3)
        seen.set(amount, (seen.get(amount) ?? 0) + 1)
      }
      return seen
    }
    expect([...counts(1).entries()]).toEqual([[800, 4000]])
    expect([...counts(2).entries()]).toEqual([[800, 4000]])
    const later = counts(3)
    expect([...later.keys()].sort()).toEqual([200, 400, 600, 800])
    expect(later.get(800)! / 4000).toBeGreaterThan(0.85)
    expect(later.get(800)! / 4000).toBeLessThan(0.9)
    expect(later.get(600)! / 4000).toBeGreaterThan(0.045)
    expect(later.get(600)! / 4000).toBeLessThan(0.08)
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
        amountWeights: [{ fromDay: 1, byOunces: { 2: 0, 4: 0, 6: 0, 8: 0 } }],
      },
    }
    for (const config of [none, zero]) {
      for (let n = 1; n < 50; n++) expect(orderItemAmount(3, 1, n, 0, config)).toBe(800)
      expect(averageAmountShare(1, config)).toBe(1)
    }
  })
})

describe('matching at each amount', () => {
  it('scales the recipe: 4 oz of Butter Up is 1 oz each of water and resin, 1.5 oz White and 0.5 oz Yellow', () => {
    expect(recipeForAmount(BUTTER_UP, 400)).toEqual(toOunces({ white: 3, yellow: 1 }))
    expect(paintTarget(BUTTER_UP, 400)).toEqual(mixOf(100, 100, { white: 1.5, yellow: 0.5 }))
    expect(matchMix(mixOf(100, 100, { white: 1.5, yellow: 0.5 }))).toEqual({
      kind: 'color',
      color: BUTTER_UP,
      accuracy: 'perfect',
      amount: 400,
    })
  })

  it.each([
    // amount, perfect, good, off (hundredths of an ounce White over by: the perfect tolerance,
    // the sale tolerance and just past it)
    [200, 16, 20, 21],
    [400, 16, 38, 39],
    [600, 19, 56, 57],
    [800, 25, 75, 76],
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
      // A can at the amount sells for an item of the amount, and never one 4 oz or more away.
      for (const other of orderAmounts()) {
        const sells = canMatchesItem(
          { ...at(perfect), sheen: 'matte' },
          item('YLW-02', other),
          CONFIG
        )
        if (other === amount) expect(sells).toBe(true)
        if (Math.abs(other - amount) >= 400) expect(sells).toBe(false)
      }
      expect(sellsAs(at(off), BUTTER_UP, CONFIG, amount)).toBe(false)
    }
  )

  it('refuses a full can for a small order, and a small can for a full one', () => {
    const full = finishedCanContents('YLW-02', 'matte')
    const half = finishedCanContents('YLW-02', 'matte', CONFIG, 400)
    expect(canMatchesItem(full, item('YLW-02', 800))).toBe(true)
    expect(canMatchesItem(full, item('YLW-02', 400))).toBe(false)
    expect(canMatchesItem(half, item('YLW-02', 400))).toBe(true)
    expect(canMatchesItem(half, item('YLW-02', 800))).toBe(false)
  })

  it('still sells an underpoured full can as 8 oz, as before 7.2', () => {
    // A full can's base and 2.96 oz of Butter Up's pigments (6.96 oz): White 0.7 oz short of
    // 8 oz's W3 Y1, within ±0.75.
    const under = { ...mixOf(200, 200, { white: 2.3, yellow: 0.66 }), sheen: 'matte' as const }
    expect(sellsAs(under, BUTTER_UP, CONFIG, 800)).toBe(true)
    expect(canMatchesItem(under, item('YLW-02', 800))).toBe(true)
    // It's within 6 oz's tolerances too, so it fills either; shown as 6 oz, the nearer.
    expect(canMatchesItem(under, item('YLW-02', 600))).toBe(true)
    expect(canMatchesItem(under, item('YLW-02', 400))).toBe(false)
    expect(matchMix(under)).toMatchObject({ kind: 'color', color: BUTTER_UP, amount: 600 })
    const state = store(
      [order(1, [item('YLW-02', 800)])],
      [testCan('can-1', HELD, { ...finishedCanContents('YLW-02', 'matte'), ...under })]
    )
    expect(matchItemsToCans(state)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-1' }])
  })

  it('shows a can of two amounts as the nearest, and fills an item of either', () => {
    // 7 oz exactly: halfway, so shown as the larger.
    const between = { ...mixOf(176, 174, { white: 2.62, yellow: 0.88 }), sheen: 'matte' as const }
    expect(matchMix(between)).toMatchObject({ color: BUTTER_UP, amount: 800 })
    expect(canMatchesItem(between, item('YLW-02', 600))).toBe(true)
    expect(canMatchesItem(between, item('YLW-02', 800))).toBe(true)
  })

  it('pays the perfect-mix bonus by the tolerance at the item’s amount', () => {
    const can = (white: number, blue: number) => mixOf(100, 100, { white, blue })
    // 4 oz of Sky Blue (W1.5 B0.5 on its base): perfect within ±0.16 oz, sells within ±0.38.
    expect(mixBonusFor(can(1.6, 0.4), item('BLU-02', 400))).toBeGreaterThan(0)
    expect(sellsAs(can(1.7, 0.3), SKY_BLUE, CONFIG, 400)).toBe(true)
    expect(mixBonusFor(can(1.7, 0.3), item('BLU-02', 400))).toBe(0)
  })

  it('knows what a part-poured can can still become at an amount', () => {
    const white = mixOf(100, 100, { white: 1.5 })
    // A 4 oz base and 1.5 oz of White is on its way to 4 oz (or more) of Butter Up, not to 2 oz
    // of anything (too much of everything for that).
    expect(canStillBecome(white, CONFIG, 400)).toContain(BUTTER_UP)
    expect(canStillBecome(white, CONFIG, 800)).toContain(BUTTER_UP)
    expect(canStillBecome(white, CONFIG, 200)).toEqual([])
  })
})

describe('order items and cans of an amount', () => {
  it('counts a can on its way only for an item of an amount it can still become', () => {
    const mixing = (mix: Mix): Can =>
      testCan('can-1', HELD, { ...mixedBaseContents('matte'), state: 'mixing', ...mix })
    // A full base and 2.4 oz of White and Yellow, Butter Up's way round: past 4 oz's base and
    // White, so only 6 or 8 oz now.
    const can = mixing(mixOf(200, 200, { white: 2.2, yellow: 0.2 }))
    expect(canCountsForItem(can, item('YLW-02', 800))).toBe(true)
    expect(canCountsForItem(can, item('YLW-02', 600))).toBe(true)
    expect(canCountsForItem(can, item('YLW-02', 400))).toBe(false)
    // Too little paint yet to count for a full can (under 1 oz of pigments), but plenty for 2 oz.
    const little = mixing(mixOf(50, 50, { white: 0.5 }))
    expect(canCountsForItem(little, item('YLW-02', 800))).toBe(false)
    expect(canCountsForItem(little, item('YLW-02', 200))).toBe(true)
  })

  it('gives finished paint only to the order of its amount', () => {
    const state = store(
      [order(1, [item('BLU-02', 800)]), order(2, [item('BLU-02', 400)])],
      [paint('can-1', sky(400), { kind: 'slot', stationId: 'shelf-1', slot: 0 })]
    )
    expect(matchItemsToCans(state)).toEqual([{ orderNumber: 2, item: 0, canId: 'can-1' }])
    expect(refreshOrderStatuses(state).orders.map((o) => o.items[0].status)).toEqual([
      'toDo',
      'inProgress',
    ])
  })

  it('never makes an 8 oz order out of two 4 oz cans', () => {
    const state = store([order(1, [item('BLU-02', 800)])])
    const twoHalves = [paint('can-1', sky(400)), paint('can-2', sky(400))]
    const plan = planHandOver(state, twoHalves, state.customers[0])
    expect(plan.ok).toBe(false)
    if (!plan.ok) expect(plan.reason).toMatch(/Wrong amount: they asked for 8 oz of Sky Blue/)
  })

  it('serves a two-can order with a full can and a small one, each to its own item', () => {
    const state = store([order(1, [item('BLU-02', 400), item('BLU-02', 800)])])
    const cans = [paint('can-1', sky(800)), paint('can-2', sky(400))]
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
  it('keeps its amount on the shelf: a stored 4 oz can only fills a 4 oz order', () => {
    const shelved = paint('can-1', sky(400), { kind: 'slot', stationId: 'shelf-1', slot: 0 })
    expect(canAmount(shelved)).toBe(400)
    for (const other of [200, 600, 800]) {
      const wrong = store([order(1, [item('BLU-02', other)])], [shelved])
      expect(matchItemsToCans(wrong)).toEqual([])
    }
    const right = store([order(1, [item('BLU-02', 400)])], [shelved])
    expect(matchItemsToCans(right)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-1' }])
  })

  it('names only a full can while it is mixed, and calls a mixer complete only for paint wanted', () => {
    const mixerStatus = (s: GameState) =>
      machineStatuses(s).find((m) => m.stationId === 'mixer-1')?.status
    // A 2 oz base and 1 oz of White, partway to 8 oz of Butter Up: it would sell as 2 oz of
    // White, but nobody wants that, so it's still being mixed, not complete, and shown as what's
    // been poured.
    const white = inMixer(mixOf(50, 50, { white: 1 }))
    expect(matchCan(white)).toMatchObject({ kind: 'partial' })
    const partway = store([order(1, [item('YLW-02', 800)])], [white])
    expect(mixerStatus(partway)).toBe('occupied')
    // If an order does want 2 oz of White, it's complete.
    const wanted = store([order(1, [item('WHT-01', 200)])], [white])
    expect(mixerStatus(wanted)).toBe('complete')
    // 4 oz of Sky Blue for a 4 oz order is complete; for a full one it's still being mixed.
    const half = inMixer(sky(400))
    expect(mixerStatus(store([order(1, [item('BLU-02', 400)])], [half]))).toBe('complete')
    expect(mixerStatus(store([order(1, [item('BLU-02', 800)])], [half]))).toBe('occupied')
    // A full can of a color is complete whatever is ordered.
    expect(mixerStatus(store([], [inMixer(sky(800))]))).toBe('complete')
  })

  it('calls a mixer complete only for an item no other can is set for', () => {
    const half = inMixer(sky(400))
    const mixerStatus = (s: GameState) =>
      machineStatuses(s).find((m) => m.stationId === 'mixer-1')?.status
    const wanted = [order(1, [item('BLU-02', 400)])]
    expect(mixerStatus(store(wanted, [half]))).toBe('complete')
    // The item is set aside in the pickup area already.
    const setAside: Can = {
      ...testCan(
        'can-2',
        { kind: 'slot', stationId: 'pickup-area', slot: 0 },
        { ...finishedCanContents('BLU-02', 'matte', CONFIG, 400), state: 'ready' }
      ),
      assignment: { order: 1, item: 0 },
    }
    const ready = store([order(1, [{ ...item('BLU-02', 400), status: 'ready' }])], [half, setAside])
    expect(mixerStatus(ready)).toBe('occupied')
    // Finished paint on the shelf is matched to it.
    const shelved = paint('can-2', sky(400), { kind: 'slot', stationId: 'shelf-1', slot: 0 })
    expect(mixerStatus(store(wanted, [half, shelved]))).toBe('occupied')
  })

  it('says a mixer is short of paint only if it can’t reach the smallest item the can could be', () => {
    // A 4 oz base and 1.5 oz of White.
    const white = inMixer(mixOf(100, 100, { white: 1.5 }))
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
    // Enough for 4 oz of Sky Blue (0.5 oz of Blue to go).
    expect(mixerStatus(low(store([order(1, [item('BLU-02', 400)])], [white])))).toBe('occupied')
    // Not for a full can of it (2.5 oz of pigments to go).
    expect(mixerStatus(low(store([order(1, [item('BLU-02', 800)])], [white])))).toBe(
      'missingIngredients'
    )
    expect(mixerStatus(low(store([], [white])))).toBe('missingIngredients')
  })

  it('sets desk cans out so a can of two amounts leaves the item another can needs', () => {
    const desk = (id: string, mix: Mix, slot: number) =>
      paint(id, mix, { kind: 'slot', stationId: 'front-counter', slot })
    // Sky Blue at 6 and 8 oz (6.96 oz, shown as 6 oz), then at 6 oz only (5.74 oz).
    const both = mixOf(176, 176, { white: 2.64, blue: 0.8 })
    const six = mixOf(140, 140, { white: 2.2, blue: 0.74 })
    for (const amount of [600, 800]) expect(sellsAs(both, SKY_BLUE, CONFIG, amount)).toBe(true)
    expect(matchMix(both)).toMatchObject({ color: SKY_BLUE, amount: 600 })
    expect(sellsAs(six, SKY_BLUE, CONFIG, 600)).toBe(true)
    expect(sellsAs(six, SKY_BLUE, CONFIG, 800)).toBe(false)
    const state = store(
      [order(1, [item('BLU-02', 600), item('BLU-02', 800)])],
      [desk('can-1', both, 0), desk('can-2', six, 1)]
    )
    expect(deskClaims(state).map((c) => [c.canId, c.item])).toEqual([
      ['can-1', 1],
      ['can-2', 0],
    ])
  })

  it('matches a 2 oz can by the same rules', () => {
    expect(matchMix(sky(200))).toMatchObject({ kind: 'color', color: SKY_BLUE, amount: 200 })
    // No Blue at all is not Sky Blue at 2 oz (0.25 oz short is past ±0.2).
    const noBlue = { ...sky(200), ounces: { ...sky(200).ounces, blue: 0 } }
    expect(sky(200).ounces.blue).toBe(25)
    expect(sellsAs(noBlue, SKY_BLUE, CONFIG, 200)).toBe(false)
  })
})
