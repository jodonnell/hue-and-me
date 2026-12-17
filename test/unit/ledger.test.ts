import { describe, expect, it } from 'vitest'
import { decodeSnapshotState } from '@/src/net'
import { SAVE_FORMAT_VERSION, parseSave } from '@/src/save'
import {
  CONFIG,
  addLobbyPlayer,
  amountParts,
  baseShakeTicks,
  captureCampaign,
  cansValue,
  confirmDay,
  createGame,
  createGameFromCampaign,
  createLobbyAs,
  dayResults,
  dayStep,
  emptyMixerCan,
  emptyStock,
  finishShaking,
  finishedCanContents,
  hammerLid,
  hammerTicks,
  materialCost,
  mixedBaseContents,
  noOunces,
  pourBaseLiquid,
  recipeUnits,
  scoopPowder,
  scoopsForSheen,
  toOunces,
  toUnits,
  handOver,
  keptValue,
  operatingProfit,
  pourIngredient,
  purchasesTotal,
  putLid,
  recordCredit,
  recordPurchase,
  recordSale,
  recordTip,
  recordWaste,
  restock,
  setDayReady,
  shakeCan,
  shakeTicks,
  startShaking,
  stockValue,
  suppliesOnHand,
  takeEmptyCan,
  throwAwayCans,
  tick,
  updateCan,
  zeroStats,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type PlayerId,
  type PurchaseCategory,
  type StoreStats,
} from '@/src/sim'
import { runBots } from './playtestBot'
import { isPlainJson, openGame, SIMULATION, testCan } from './simHelpers'

/*
 * 3.3: accounting. Sales are credited once, purchases charged once, consumption never charges,
 * and every can's material cost ends up exactly once in cost of goods sold, waste or the value
 * of what's kept, across days and saves.
 */

/** A short day with no arrivals of its own: 10 s open, 5 s after hours, 3 s lights out. */
const SHORT: Config = {
  ...CONFIG,
  days: { ...CONFIG.days, openSeconds: 10, afterHoursSeconds: 5, lightsOutSeconds: 3 },
  customers: { ...CONFIG.customers, arrivals: false },
}
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const START = CONFIG.pricing.startingCash
const SKY_BLUE = finishedCanContents('BLU-02', 'matte').cost
const WHITE = finishedCanContents('WHT-01', 'matte').cost
/** A Matte base with 4 oz of White in it, still being mixed: the can, 4 scoops, 2 oz of resin and the White. */
const MIXING = 3 + 4 + 1 + 2

const slot = (stationId: string, n = 0): CanLocation => ({ kind: 'slot', stationId, slot: n })
const hands = (playerId: PlayerId): CanLocation => ({ kind: 'player', playerId })
const finished = (id: string, code: string, location: CanLocation): Can => ({
  id,
  ...finishedCanContents(code, 'matte'),
  location,
  assignment: null,
})

function waiting(id: number, orderNumber: number, patch: Partial<Customer> = {}): Customer {
  return {
    id: `customer-${id}`,
    look: 0,
    x: center(4 + id),
    y: center(9),
    tile: { x: 4 + id, y: 9 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 100_000,
    patienceTotal: 100_000,
    ordering: null,
    orderNumber,
    waitSpot: { x: 4 + id, y: 9 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
    ...patch,
  }
}

function order(number: number, color: string, placedTick: number): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items: [{ color, sheen: 'matte', amount: 800, status: 'inProgress' }],
    placedTick,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

function ok<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason)
  return result.value
}

const readyBoth = (state: GameState) =>
  tick(
    state,
    Object.fromEntries(
      (['p1', 'p2'] as const).map((id) => [
        id,
        { moveX: 0, moveY: 0, action: 'dayReady', ready: true, readyFor: dayStep(state.day)! },
      ])
    ),
    SHORT
  )

function runUntil(state: GameState, phase: GameState['day']['phase'], config = SHORT) {
  let s = state
  for (let i = 0; i < 20_000 && s.day.phase !== phase; i++) s = tick(s, {}, config)
  expect(s.day.phase).toBe(phase)
  return s
}

const open = (state: GameState) => runUntil(ok(confirmDay(readyBoth(state), SHORT)), 'open')

function deliver(state: GameState, canId: string, customerId: string, walkedOut: boolean) {
  const can = state.cans.find((c) => c.id === canId)!
  const customer = state.customers.find((c) => c.id === customerId)!
  return ok(handOver(state, [can], customer, walkedOut, SHORT))
}

/** Puts a can in a player's hands (test setup: where they'd have picked it up). */
const intoHands = (state: GameState, canId: string, playerId: PlayerId): GameState => ({
  ...state,
  cans: state.cans.map((c) => (c.id === canId ? { ...c, location: hands(playerId) } : c)),
})

/** Throws away what p1 carries at the real disposal bin: two interacts through the tick. */
function binWhatP1Holds(state: GameState): GameState {
  let s: GameState = {
    ...state,
    players: state.players.map((p) =>
      p.id === 'p1'
        ? { ...p, x: 12_500, y: 2400, facingX: 0, facingY: -1, mixerLock: null }
        : { ...p, x: 11_500, y: 4500 }
    ),
  }
  for (let i = 0; i < 2; i++) s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, SHORT)
  return s
}

/** Saves the game as the host would and continues it, through the save format. */
function saveAndContinue(state: GameState, seed: number, config: Config = SHORT): GameState {
  const lobby = addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')
  const campaign = captureCampaign(state, lobby, config)!
  const parsed = parseSave(
    JSON.parse(
      JSON.stringify({
        version: SAVE_FORMAT_VERSION,
        id: '0123456789abcdef',
        label: 'Rosa & Theo',
        createdAt: 1,
        savedAt: 2,
        roomCode: null,
        selfId: 'p1',
        fromPartner: false,
        campaign,
      })
    )
  )
  if (!parsed.ok) throw new Error(parsed.error)
  return createGameFromCampaign(seed, parsed.save.campaign, config)
}

/** Moves a can to `location` (test setup: where a player would have carried it). */
const moveCan = (state: GameState, canId: string, location: CanLocation): GameState => ({
  ...state,
  cans: state.cans.map((c) => (c.id === canId ? { ...c, location } : c)),
})

/** Makes a White Matte can from stock, the way production does, and finishes it. */
function makeWhite(state: GameState, location: CanLocation): GameState {
  // 8.1: the base at the base station (water, resin and powder from the warehouse), shaken, then
  // the pigments at the mixer from its White canister (5.10), then put where it's wanted.
  const parts = amountParts(recipeUnits(SHORT), SHORT)
  const taken = ok(takeEmptyCan(state, slot('base-station'), SHORT))
  const id = taken.can.id
  let s = ok(pourBaseLiquid(taken.state, id, 'water', parts.water, SHORT)).state
  s = ok(pourBaseLiquid(s, id, 'resin', parts.resin, SHORT)).state
  for (let i = 0; i < scoopsForSheen('matte', SHORT); i++) s = ok(scoopPowder(s, id, SHORT))
  s = ok(updateCan(s, id, (c) => startShaking(c)))
  s = ok(updateCan(s, id, (c) => shakeCan(c, baseShakeTicks(SHORT), SHORT)))
  s = ok(updateCan(s, id, (c) => finishShaking(c, SHORT)))
  s = moveCan(s, id, slot('mixer-1'))
  s = ok(pourIngredient(s, id, 'white', parts.pigments, SHORT)).state
  s = moveCan(s, id, location)
  s = ok(updateCan(s, taken.can.id, (c) => putLid(c)))
  s = ok(updateCan(s, taken.can.id, (c) => hammerLid(c, hammerTicks(SHORT), SHORT)))
  s = ok(updateCan(s, taken.can.id, (c) => startShaking(c)))
  s = ok(updateCan(s, taken.can.id, (c) => shakeCan(c, shakeTicks(SHORT), SHORT)))
  return ok(updateCan(s, taken.can.id, (c) => finishShaking(c, SHORT)))
}

const money = (stats: StoreStats) => ({
  cansSold: stats.cansSold,
  sales: stats.sales,
  tips: stats.tips,
  walkOutTips: stats.walkOutTips,
  materialCost: stats.materialCost,
  waste: stats.waste,
  spentOnCans: stats.spentOnCans,
  spentOnBase: stats.spentOnBase,
  spentOnIngredients: stats.spentOnIngredients,
  spentOnStorage: stats.spentOnStorage,
  spentOnEquipment: stats.spentOnEquipment,
  creditTaken: stats.creditTaken,
  creditRepaid: stats.creditRepaid,
})

/**
 * Cash is the starting cash plus sales and tips, less purchases, plus supplier credit taken (its
 * supplies are counted as purchases but no cash is paid) less credit repaid from sales.
 */
const expectedCash = (state: GameState) =>
  START +
  state.stats.sales +
  state.stats.tips -
  purchasesTotal(state.stats) +
  state.stats.creditTaken -
  state.stats.creditRepaid

describe('recordPurchase', () => {
  it('charges the cash once and totals by category, today and for the campaign', () => {
    const start = openGame(1)
    const bought = ok(recordPurchase(start, { category: 'ingredients', amount: 16 }))
    expect(bought.cash).toBe(START - 16)
    expect(bought.stats.spentOnIngredients).toBe(16)
    expect(bought.day.stats.spentOnIngredients).toBe(16)
    const more = ok(recordPurchase(bought, { category: 'storage', amount: 100 }))
    expect(more.cash).toBe(START - 116)
    expect(money(more.stats)).toEqual({
      ...money(zeroStats()),
      spentOnIngredients: 16,
      spentOnStorage: 100,
      spentOnEquipment: 0,
    })
    expect(purchasesTotal(more.stats)).toBe(116)
    // Nothing about stock or cans changes: the caller adds what was bought.
    expect(more.stock).toEqual(start.stock)
    expect(more.cans).toEqual(start.cans)
  })

  it('refuses, changing nothing, when the cash is short or the amount is invalid', () => {
    const start = openGame(1)
    expect(recordPurchase(start, { category: 'cans', amount: START + 1 })).toEqual({
      ok: false,
      reason: 'Not enough cash.',
    })
    for (const amount of [-1, 2.5, Number.NaN, Infinity]) {
      expect(recordPurchase(start, { category: 'cans', amount })).toEqual({
        ok: false,
        reason: 'Invalid price.',
      })
    }
    const bogus = { category: 'yachts' as PurchaseCategory, amount: 1 }
    expect(recordPurchase(start, bogus).ok).toBe(false)
    // Spending every last dollar is fine; nothing is free money.
    expect(ok(recordPurchase(start, { category: 'cans', amount: START })).cash).toBe(0)
    expect(ok(recordPurchase(start, { category: 'cans', amount: 0 }))).toBe(start)
  })

  it('leaves operating profit alone (purchases are assets, not costs of the day)', () => {
    let s = runUntil(open(createGame(2, SHORT)), 'results')
    const before = dayResults(s, SHORT)
    s = ok(recordPurchase(s, { category: 'base', amount: 30 }))
    const after = dayResults(s, SHORT)
    expect(after.operatingProfit).toBe(before.operatingProfit)
    expect(purchasesTotal(s.day.stats)).toBe(30)
    expect(after.cash).toBe(before.cash - 30)
  })
})

describe('sales, tips and waste', () => {
  it('credits a sale once: the can leaves with it, and a repeat or missing can pays nothing', () => {
    const start: GameState = {
      ...openGame(1),
      cans: [finished('can-1', 'BLU-02', hands('p1')), finished('can-2', 'WHT-01', hands('p2'))],
      nextCanId: 3,
    }
    const sold = recordSale(start, [
      { canId: 'can-1', price: 26, color: 'WHT-01' },
      { canId: 'can-1', price: 26, color: 'WHT-01' },
      { canId: 'can-9', price: 99, color: 'WHT-01' },
    ])
    expect(sold.cash).toBe(START + 26)
    expect(sold.cans.map((c) => c.id)).toEqual(['can-2'])
    expect(money(sold.stats)).toEqual({
      ...money(zeroStats()),
      cansSold: 1,
      sales: 26,
      materialCost: SKY_BLUE,
    })
    expect(sold.day.stats).toEqual(sold.stats)
    // Sold again: it's gone, so nothing more is paid.
    expect(recordSale(sold, [{ canId: 'can-1', price: 26, color: 'WHT-01' }])).toBe(sold)
  })

  it('pays tips into the cash with the walk-out tip counted inside them', () => {
    const s = recordTip(openGame(1), 3, 1)
    expect(s.cash).toBe(START + 4)
    expect(s.stats).toMatchObject({ tips: 4, walkOutTips: 1 })
  })

  it('keeps the cash identity with supplier credit, sales repaying it and tips paid in cash', () => {
    let s: GameState = {
      ...openGame(1),
      cans: [finished('can-1', 'BLU-02', hands('p1')), finished('can-2', 'WHT-01', hands('p2'))],
      nextCanId: 3,
    }
    s = ok(recordCredit(s, { cans: 14, base: 10, ingredients: 31 }, 66))
    expect(s.cash).toBe(START)
    expect(s.cash).toBe(expectedCash(s))
    // A sale with a tip: half the sale goes to the credit (3.7), the rest and the tip to the cash.
    s = recordTip(recordSale(s, [{ canId: 'can-1', price: 26, color: 'WHT-01' }]), 3, 0)
    expect(s.creditOwed).toBe(66 - 13)
    expect(s.cash).toBe(START + 13 + 3)
    expect(s.cash).toBe(expectedCash(s))
    s = recordTip(recordSale(s, [{ canId: 'can-2', price: 50, color: 'WHT-01' }]), 2, 1)
    expect(s.creditOwed).toBe(66 - 13 - 25)
    expect(s.cash).toBe(START + 13 + 3 + 25 + 3)
    expect(s.cash).toBe(expectedCash(s))
    expect(money(s.stats)).toMatchObject({ creditTaken: 55, creditRepaid: 38, tips: 6 })
    expect(s.day.stats).toEqual(s.stats)
  })

  it('records waste without touching the cash, and throws cans away once', () => {
    const start: GameState = {
      ...openGame(1),
      cans: [finished('can-1', 'BLU-02', hands('p1'))],
      nextCanId: 2,
    }
    expect(recordWaste(start, 0)).toBe(start)
    const thrown = throwAwayCans(start, ['can-1', 'can-1'])
    expect(thrown.wasted).toBe(SKY_BLUE)
    expect(thrown.state.cash).toBe(START)
    expect(thrown.state.cans).toEqual([])
    expect(thrown.state.stats.waste).toBe(SKY_BLUE)
    expect(throwAwayCans(thrown.state, ['can-1']).state.stats.waste).toBe(SKY_BLUE)
  })
})

describe('consumption', () => {
  it('taking cans, base supplies and ingredients from stock never touches the cash or the totals', () => {
    const start = openGame(4)
    const made = makeWhite(start, slot('front-counter'))
    expect(made.cash).toBe(start.cash)
    expect(made.stats).toEqual(start.stats)
    expect(made.day.stats).toEqual(start.day.stats)
    // The stock's value moved into the can, dollar for dollar.
    expect(made.cans[0].cost).toBe(WHITE)
    // 5.10: the can and the White from the front (the can supply and the mixer's canister); 8.4:
    // the resin and powder from the base station's canister and hopper. The warehouse is untouched.
    expect(made.stock).toEqual(start.stock)
    expect(made.front.resin).toBe(start.front.resin - amountParts(recipeUnits()).resin)
    expect(made.front.powder).toBe(start.front.powder - scoopsForSheen('matte'))
    expect(stockValue(suppliesOnHand(start)) - stockValue(suppliesOnHand(made))).toBe(WHITE)
  })

  it('taking a can at the supply through the tick charges nothing', () => {
    const start: GameState = {
      ...openGame(4),
      players: openGame(4).players.map((p) =>
        p.id === 'p1' ? { ...p, x: 1500, y: 2400, facingX: 0, facingY: -1 } : p
      ),
    }
    const taken = tick(start, { p1: { moveX: 0, moveY: 0, action: 'interact' } })
    expect(taken.cans).toHaveLength(1)
    expect(taken.front.emptyCans).toBe(start.front.emptyCans - 1)
    expect(taken.stock).toEqual(start.stock)
    expect(taken.cash).toBe(start.cash)
    expect(taken.stats).toEqual(start.stats)
  })

  it('the debug restock is not a purchase: no cash, no totals', () => {
    const start = openGame(4)
    const low = { ...start, stock: { ...start.stock, emptyCans: 0 } }
    const full = restock(low)
    expect(full.stock.emptyCans).toBe(CONFIG.startingStock.emptyCans)
    expect(full.cash).toBe(low.cash)
    expect(full.stats).toEqual(low.stats)
    expect(full.day.stats).toEqual(low.day.stats)
    expect(full.closing).toEqual(low.closing)
  })

  it('values the stock at material cost', () => {
    // 16 cans at $3, 48 oz of resin at $0.50, 60 scoops of powder at $1, 96 oz White at $0.50,
    // 48 oz each of Yellow and Blue at $1: in the warehouse and up front together (5.10).
    expect(stockValue(suppliesOnHand(createGame(1)))).toBe(48 + 24 + 60 + 48 + 48 + 48)
    // 8.1: resin by the ounce (kept in hundredths), powder by the scoop.
    expect(stockValue({ ...emptyStock(), resin: 1600 })).toBe(8)
    expect(stockValue({ ...emptyStock(), resin: 300 })).toBe(2)
    expect(stockValue({ ...emptyStock(), powder: 8 })).toBe(8)
  })

  it("costs a can's resin by the ounce and its powder by the scoop (8.1)", () => {
    const none = { ounces: noOunces(), resin: 0, scoops: 0 }
    expect(materialCost(none)).toBe(CONFIG.pricing.canCost)
    // Resin is kept in hundredths of an ounce at $0.50 an ounce; the total rounds once, half up.
    expect(materialCost({ ...none, resin: 200 })).toBe(3 + 1)
    expect(materialCost({ ...none, resin: 300 })).toBe(3 + 2)
    expect(materialCost({ ...none, resin: 280 })).toBe(3 + 1)
    // A scoop of matting powder is $1, whatever the can's amount.
    expect(materialCost({ ...none, scoops: 4 })).toBe(3 + 4)
    // A full can of White Matte: the can, 4 scoops ($4), 2 oz of resin ($1) and 4 oz of White ($2).
    expect(materialCost({ ounces: toOunces({ white: 4 }), resin: 200, scoops: 4 })).toBe(
      3 + 4 + 1 + 2
    )
    expect(WHITE).toBe(10)
    // Sky Blue Matte: 3 oz White ($1.50), 1 oz Blue ($1) and 2 oz resin ($1): $10.50, so $11.
    expect(SKY_BLUE).toBe(11)
    // Water is free.
    expect(mixedBaseContents('highGloss').cost).toBe(3 + 1)
  })
})

describe('the books over several days and saves', () => {
  it('gets every total and the cash exactly right in a scripted run', () => {
    // Day 1: two cans sold (one walked out), paint poured out, a can binned.
    let s = open(createGame(3, SHORT))
    const now = s.tick
    s = {
      ...s,
      customers: [
        waiting(1, 1, { patience: 1500, patienceTotal: 1900 }),
        waiting(2, 2, { patience: 1000, patienceTotal: 1900 }),
      ],
      orders: [order(1, 'BLU-02', now - 200), order(2, 'WHT-01', now - 300)],
      nextCustomerId: 3,
      nextOrderNumber: 3,
      cans: [
        finished('can-1', 'BLU-02', hands('p1')),
        finished('can-2', 'WHT-01', hands('p2')),
        finished('can-3', 'BLU-02', slot('shelf-1', 0)),
        testCan('can-4', slot('mixer-1'), {
          ...mixedBaseContents('matte', SHORT),
          state: 'mixing',
          ounces: toOunces({ white: 4 }),
          cost: MIXING,
        }),
        finished('can-5', 'WHT-01', slot('front-counter', 0)),
      ],
      nextCanId: 6,
    }
    const madeDay1 = cansValue(s.cans)
    expect(madeDay1).toBe(SKY_BLUE + WHITE + SKY_BLUE + MIXING + WHITE)
    s = deliver(s, 'can-1', 'customer-1', false)
    s = deliver(s, 'can-2', 'customer-2', true)
    s = {
      ...s,
      players: s.players.map((p) =>
        p.id === 'p1'
          ? {
              ...p,
              mixerLock: {
                stationId: 'mixer-1',
                slot: 0,
                canId: 'can-4',
                pouring: null,
                flow: null,
              },
            }
          : p
      ),
    }
    s = ok(emptyMixerCan(s, 'p1', SHORT))
    s = binWhatP1Holds(intoHands(s, 'can-5', 'p1'))
    expect(s.cans.map((c) => c.id)).toEqual(['can-3', 'can-4'])
    s = runUntil(s, 'results')
    // Sky Blue $26 with a 10% tip ($2.60, so $3); White $20 with 5% ($1) and $1 for walking out.
    // Both are perfect mixes (exactly the recipe): 10% more as a bonus tip, $3 and $2 (5.4).
    const day1 = {
      ...money(zeroStats()),
      cansSold: 2,
      sales: 46,
      tips: 5 + 3 + 2,
      walkOutTips: 1,
      materialCost: SKY_BLUE + WHITE,
      // A Matte base with 4 oz of White poured out (8.1: all but the can), and a White can binned.
      waste: MIXING - 3 + WHITE,
    }
    expect(money(s.day.stats)).toEqual(day1)
    expect(dayResults(s, SHORT)).toMatchObject({
      storedValue: SKY_BLUE,
      // The poured-out can: an empty can.
      workInProgress: 3,
      operatingProfit: 46 + 10 - (SKY_BLUE + WHITE) - (MIXING - 3 + WHITE),
      cash: START + 56,
    })
    s = ok(confirmDay(readyBoth(s), SHORT))
    expect(s.closing).toEqual({ day: 1, storedValue: SKY_BLUE, workInProgress: 3 })
    expect(s.cash).toBe(START + 56)

    // Saved and continued before day 2: every total, the cash and the closing figures kept.
    const continued = saveAndContinue(s, 11)
    expect(continued.stats).toEqual(s.stats)
    expect(continued.cash).toBe(s.cash)
    expect(continued.closing).toEqual(s.closing)
    s = continued

    // Between days: supplies bought, a purchase the cash can't cover refused.
    s = ok(recordPurchase(s, { category: 'cans', amount: 15 }))
    s = ok(recordPurchase(s, { category: 'ingredients', amount: 16 }))
    expect(recordPurchase(s, { category: 'storage', amount: 1000 }).ok).toBe(false)
    expect(s.cash).toBe(START + 56 - 31)

    // Day 2: the stored Sky Blue sold by walking out; a White made from stock; the empty can
    // thrown away in the review.
    s = open(s)
    const stored = s.cans.find((c) => c.state === 'finished')!
    s = {
      ...s,
      customers: [waiting(1, 1)],
      orders: [order(1, 'BLU-02', s.tick - 100)],
      nextCustomerId: 2,
      nextOrderNumber: 2,
    }
    const cashBefore = s.cash
    s = makeWhite(s, slot('front-counter', 1))
    expect(s.cash).toBe(cashBefore)
    s = deliver(intoHands(s, stored.id, 'p1'), stored.id, 'customer-1', true)
    s = runUntil(s, 'results')
    const emptyCan = s.cans.find((c) => c.state === 'empty')!
    s = tick(
      s,
      {
        p2: {
          moveX: 0,
          moveY: 0,
          action: 'reviewCan',
          review: { day: 2, canId: emptyCan.id, keep: false },
        },
      },
      SHORT
    )
    const day2 = {
      ...money(zeroStats()),
      cansSold: 1,
      sales: 26,
      // Full patience: 10% ($2.60, so $3), and 5% ($1.30, so $1) for walking out; a perfect
      // mix: $3 more.
      tips: 4 + 3,
      walkOutTips: 1,
      materialCost: SKY_BLUE,
      spentOnCans: 15,
      spentOnIngredients: 16,
    }
    expect(money(s.day.stats)).toEqual(day2)
    expect(dayResults(s, SHORT)).toMatchObject({
      // The empty can the review throws away.
      waste: 3,
      storedValue: WHITE,
      workInProgress: 0,
      operatingProfit: 26 + 7 - SKY_BLUE - 3,
      cash: START + 56 - 31 + 33,
    })

    // Saved at the results (the review carried out as it stands), and continued at day 3.
    const lifetime = {
      cansSold: 3,
      sales: 72,
      tips: 17,
      walkOutTips: 2,
      materialCost: SKY_BLUE + WHITE + SKY_BLUE,
      waste: MIXING - 3 + WHITE + 3,
      spentOnCans: 15,
      spentOnBase: 0,
      spentOnIngredients: 16,
      spentOnStorage: 0,
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
    }
    const day3 = saveAndContinue(s, 12)
    expect(day3.day.number).toBe(3)
    expect(money(day3.stats)).toEqual(lifetime)
    expect(day3.cash).toBe(START + 72 + 17 - 31)
    expect(day3.cash).toBe(expectedCash(day3))
    expect(day3.closing).toEqual({ day: 2, storedValue: WHITE, workInProgress: 0 })
    // Confirming in the running game records the same as the save did.
    const confirmed = ok(confirmDay(readyBoth(s), SHORT))
    expect(money(confirmed.stats)).toEqual(lifetime)
    expect(confirmed.closing).toEqual(day3.closing)
    expect(confirmed.cash).toBe(day3.cash)
    // Every can's material cost ended up exactly once: sold, wasted or still in a kept can.
    const made = madeDay1 + WHITE
    expect(lifetime.materialCost + lifetime.waste + cansValue(day3.cans)).toBe(made)
    expect(isPlainJson(day3)).toBe(true)
  })

  it(
    'keeps the books balanced while bots play several days, with purchases and saves',
    SIMULATION,
    () => {
      for (const seed of [1, 2]) {
        let s = createGame(seed)
        // Supplies that came in at cost (purchases), so the material balance can be checked.
        let added = 0
        // Cans made, and cans emptied at the mixer, so far (save codes number cans afresh, so
        // counted here): each rounds its cost to the dollar once.
        let madeCans = 0
        let emptied = 0
        // Cartridges installed (5.10): each one's lost remainder is rounded to the dollar once.
        let installed = 0
        // Everything on hand: the warehouse and the front (5.10).
        const v0 = stockValue(suppliesOnHand(s))
        let rng = seed * 7919
        const next = () => (rng = (rng * 48271) % 2147483647)
        const balanced = (state: GameState) => {
          expect(state.cash).toBe(expectedCash(state))
          // Exact but for rounding: each can's cost is rounded to whole dollars once, and since
          // 5.4 a can may hold fractions of an ounce: its cost is rounded to the dollar, at most
          // 50¢ off for each can filled (made) or poured out (emptied), and the stock's own value;
          // 5.10: and for each cartridge installed (the waste of what was left in the canister).
          const material =
            stockValue(suppliesOnHand(state)) + cansValue(state.cans) + state.stats.materialCost
          expect(Math.abs(material - (v0 + added - state.stats.waste))).toBeLessThanOrEqual(
            (madeCans + emptied + installed + 1) / 2
          )
          expect(operatingProfit(state.stats)).toBe(
            state.stats.sales + state.stats.tips - state.stats.materialCost - state.stats.waste
          )
        }
        for (let day = 1; day <= 3; day++) {
          const report = runBots(s, 9000, {
            bots: ['p1', 'p2'],
            untilResults: true,
            restock: false,
          })
          madeCans += report.state.nextCanId - s.nextCanId
          emptied += report.mixesRedone
          installed += report.cartridgesInstalled
          s = report.state
          expect(s.day).toMatchObject({ number: day, phase: 'results' })
          expect(s.day.stats.cansSold).toBeGreaterThan(0)
          balanced(s)
          // The review: whatever the results start with, sometimes throwing a kept can away.
          const kept = s.cans.filter((c) => !s.day.discard.includes(c.id))
          if (kept.length > 0 && next() % 2 === 0) {
            const marked = new Set([...s.day.discard, kept[0].id])
            const discard = s.cans.filter((c) => marked.has(c.id)).map((c) => c.id)
            s = { ...s, day: { ...s.day, discard } }
          }
          const results = dayResults(s, CONFIG)
          s = setDayReady(setDayReady(s, 'p1', true), 'p2', true)
          s = ok(confirmDay(s))
          balanced(s)
          // What the review kept is recorded once, matching what confirming leaves.
          expect(s.closing).toEqual({ day, ...keptValue(s.cans) })
          expect(s.closing.storedValue).toBe(results.storedValue)
          expect(s.closing.workInProgress).toBe(results.workInProgress)
          expect(s.closing.storedValue + s.closing.workInProgress).toBe(cansValue(s.cans))
          // Between days: buy empty cans, White, and resin and powder for the bases (8.1), at a
          // price that may include a discount.
          const cans = 1 + (next() % 5)
          const price = cans * CONFIG.pricing.canCost - (next() % 2)
          s = ok(recordPurchase(s, { category: 'cans', amount: price }))
          s = { ...s, stock: { ...s.stock, emptyCans: s.stock.emptyCans + cans } }
          added += cans * CONFIG.pricing.canCost
          // 16 oz of White at $0.50.
          const ounces = 16
          s = ok(recordPurchase(s, { category: 'ingredients', amount: ounces / 2 }))
          const white = s.stock.ounces.white + toUnits(ounces)
          s = { ...s, stock: { ...s.stock, ounces: { ...s.stock.ounces, white } } }
          added += ounces / 2
          // 32 oz of resin at $0.50 and 16 scoops of powder at $1.
          const resin = 32
          const scoops = 16
          s = ok(recordPurchase(s, { category: 'base', amount: resin / 2 + scoops }))
          s = {
            ...s,
            stock: {
              ...s.stock,
              resin: s.stock.resin + toUnits(resin),
              powder: s.stock.powder + scoops,
            },
          }
          added +=
            resin * CONFIG.pricing.resinCostPerOunce + scoops * CONFIG.pricing.powderCostPerScoop
          expect(recordPurchase(s, { category: 'storage', amount: s.cash + 1 }).ok).toBe(false)
          balanced(s)
          const restored = saveAndContinue(s, seed + day, CONFIG)
          expect(restored.stats).toEqual(s.stats)
          expect(restored.cash).toBe(s.cash)
          expect(restored.closing).toEqual(s.closing)
          expect(cansValue(restored.cans)).toBe(cansValue(s.cans))
          s = restored
          balanced(s)
        }
      }
    }
  )
})

describe('the closing figures in saves', () => {
  it('count a can left in the mixer as work in progress, as it is', () => {
    let s = runUntil(open(createGame(6, SHORT)), 'results')
    const base = mixedBaseContents('matte', SHORT)
    const ounces = toOunces({ white: 6 })
    s = {
      ...s,
      cans: [
        testCan('can-1', slot('mixer-1'), {
          ...base,
          state: 'mixing',
          ounces,
          cost: materialCost({ ...base, ounces }, SHORT),
        }),
      ],
      nextCanId: 2,
    }
    const lobby = addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')
    const campaign = captureCampaign(s, lobby, SHORT)!
    // The can ($3), a Matte base (4 scoops, $4, and 2 oz of resin, $1) and 6 oz of White ($3).
    expect(campaign.storedCans.map((c) => c.cost)).toEqual([3 + 4 + 1 + 3])
    expect(campaign.closing).toEqual({ day: 1, storedValue: 0, workInProgress: 3 + 4 + 1 + 3 })
    expect(campaign.stock.ounces.white).toBe(s.stock.ounces.white)
    expect(ok(confirmDay(readyBoth(s), SHORT)).closing).toEqual(campaign.closing)
  })
})

describe('the closing figures in snapshots', () => {
  const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

  it('are sent to the guest and checked without throwing', () => {
    const base = createGame(5)
    const state: GameState = {
      ...base,
      day: { ...base.day, number: 3 },
      closing: { day: 2, storedValue: 19, workInProgress: 5 },
    }
    const { layout, ...rest } = state
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    for (const closing of [
      undefined,
      null,
      { day: 3, storedValue: 0, workInProgress: 0 },
      { day: -1, storedValue: 0, workInProgress: 0 },
      { day: 1, storedValue: -1, workInProgress: 0 },
      { day: 1, storedValue: 0, workInProgress: 1.5 },
      { day: 1, storedValue: 0 },
    ]) {
      expect(decodeSnapshotState(json({ ...rest, closing }), layout)).toBeNull()
    }
    const noWalkOut: Record<string, unknown> = { ...rest.stats }
    delete noWalkOut.walkOutTips
    expect(decodeSnapshotState(json({ ...rest, stats: noWalkOut }), layout)).toBeNull()
  })
})
