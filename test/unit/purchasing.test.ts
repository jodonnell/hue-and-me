import { describe, expect, it } from 'vitest'
import { createLocalGame, selectDayHud, selectPlayerHud } from '@/src/session'
import {
  CONFIG,
  addLobbyPlayer,
  allUnlocks,
  buyCart,
  captureCampaign,
  createLobbyAs,
  cartProblem,
  cartTotal,
  changeCart,
  confirmDay,
  createGame,
  dayDemand,
  dayForecast,
  daySchedule,
  dayStep,
  packPrice,
  purchasesTotal,
  supplyLinePrice,
  sanitizeInput,
  toUnits,
  setDayReady,
  shopForecast,
  startingStock,
  startingUnlocks,
  stockWarnings,
  tick,
  unlockSheen,
  type CartChange,
  type Config,
  type GameState,
  type PlayerId,
  type PlayerInput,
  type ProductId,
} from '@/src/sim'
import { isPlainJson } from './simHelpers'
import { runBots, shopFor } from './playtestBot'

/*
 * 3.4: the shared cart between days (edits from both players, refusals for cash, room and
 * locked products), buying it once on the host's confirm with the supplies delivered before the
 * next day, the forecast, and the HUD's low-stock warnings.
 */

const ok = <T>(outcome: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.value
}

/** Day `day`'s results with nothing happened (no cans, starting stock and cash). */
function atResults(day = 1, seed = 3): GameState {
  const base = createGame(seed)
  return {
    ...base,
    day: { ...base.day, number: day, phase: 'results', ticksLeft: null },
  }
}

const change = (state: GameState, product: ProductId, pack: number, delta: number): CartChange => ({
  step: dayStep(state.day)!,
  product,
  pack,
  delta,
})

/** A cart change as a player's command through `tick`. */
function press(state: GameState, playerId: PlayerId, cart: CartChange, config?: Config) {
  return tick(state, { [playerId]: { moveX: 0, moveY: 0, action: 'cartChange', cart } }, config)
}

const readyBoth = (state: GameState) => setDayReady(setDayReady(state, 'p1', true), 'p2', true)

describe('prices', () => {
  it('are material cost per unit, one package size each, whole dollars', () => {
    // 4.4: one package per product: 1 empty can, 8 oz of an ingredient; 8.1: 8 oz of resin, 8
    // scoops of matting powder.
    expect(packPrice('emptyCans')).toBe(3)
    expect(packPrice('resin')).toBe(8)
    expect(packPrice('powder')).toBe(8)
    expect(packPrice('white')).toBe(8)
    expect(packPrice('yellow')).toBe(16)
    expect(packPrice('black')).toBe(24)
  })

  it('take bulk discounts by themselves once a line passes a threshold', () => {
    // Cans: 5% off from 5 units, 10% from 10; whole dollars, rounded once, half up.
    expect([1, 4, 5, 9, 10, 20].map((n) => supplyLinePrice('emptyCans', n))).toEqual([
      3, 12, 14, 26, 27, 54,
    ])
    // 8.1: resin ($1 an ounce) and powder ($1 a scoop) in 8s: 5% from 16, 10% from 32.
    expect([1, 2, 3, 4].map((n) => supplyLinePrice('resin', n))).toEqual([8, 15, 23, 29])
    expect([1, 2, 3, 4].map((n) => supplyLinePrice('powder', n))).toEqual([8, 15, 23, 29])
    // Ingredients (8 oz packages): 5% from 16 oz, 10% from 32 oz.
    expect([1, 2, 3, 4].map((n) => supplyLinePrice('white', n))).toEqual([8, 15, 23, 29])
    expect([1, 2, 4].map((n) => supplyLinePrice('yellow', n))).toEqual([16, 30, 58])
    expect([1, 2, 4].map((n) => supplyLinePrice('black', n))).toEqual([24, 46, 86])
  })
})

describe('the shared cart', () => {
  it('takes edits from both players, one line per product and size, in shop order', () => {
    let s = readyBoth(atResults())
    expect(s.day.ready).toEqual(['p1', 'p2'])
    s = press(s, 'p2', change(s, 'white', 0, 1))
    // A change clears both ready marks.
    expect(s.day.ready).toEqual([])
    s = press(s, 'p1', change(s, 'emptyCans', 0, 1))
    s = press(s, 'p2', change(s, 'white', 0, 1))
    s = press(s, 'p1', change(s, 'powder', 0, 3))
    s = press(s, 'p2', change(s, 'resin', 0, 1))
    expect(s.day.cart).toEqual([
      { product: 'emptyCans', pack: 0, count: 1 },
      { product: 'resin', pack: 0, count: 1 },
      { product: 'powder', pack: 0, count: 3 },
      { product: 'white', pack: 0, count: 2 },
    ])
    // Taking out: down to none removes the line; taking out what isn't there changes nothing.
    s = press(s, 'p2', change(s, 'powder', 0, -5))
    s = press(s, 'p1', change(s, 'resin', 0, -1))
    const same = readyBoth(s)
    expect(press(same, 'p1', change(same, 'resin', 0, -1)).day).toEqual(same.day)
    expect(s.day.cart.map((l) => l.product)).toEqual(['emptyCans', 'white'])
    // 16 oz of White reaches the 5% discount: $15.20, so $15.
    expect(cartTotal(s.day.cart)).toBe(3 + 15)
    // Edits don't touch the cash or the stock until bought.
    expect(s.cash).toBe(CONFIG.pricing.startingCash)
    expect(s.stock).toEqual(atResults().stock)
    expect(isPlainJson(s)).toBe(true)
  })

  it('is open before opening (until the countdown) and at the results, never in the day', () => {
    let s = createGame(4)
    s = press(s, 'p1', change(s, 'emptyCans', 0, 2))
    expect(s.day.cart).toEqual([{ product: 'emptyCans', pack: 0, count: 2 }])
    // A change made for another step is refused.
    const stale: CartChange = {
      step: { day: 1, step: 'next' },
      product: 'white',
      pack: 0,
      delta: 1,
    }
    expect(changeCart(s, 'p1', stale).ok).toBe(false)
    const open = ok(confirmDay(readyBoth(s)))
    // The countdown started: the cart was bought, and no more changes.
    expect(open.day.cart).toEqual([])
    expect(changeCart(open, 'p1', { ...stale, step: { day: 1, step: 'open' } })).toEqual({
      ok: false,
      reason: 'The shop is closed now.',
    })
    expect(dayStep(open.day)).toBeNull()
  })

  it('refuses what the cash or the storage room cannot take, and locked products', () => {
    // 5.10: the room is the warehouse's (the base store's and the warehouse's, from day 1), and
    // only what's in the warehouse counts against it; plenty of cash to reach it.
    let s = { ...atResults(), cash: 10_000 }
    // Room: 10 empty cans in the warehouse (6 are up front) of 40.
    expect(changeCart(s, 'p1', change(s, 'emptyCans', 0, 31))).toEqual({
      ok: false,
      reason: 'No room: the store keeps 40 empty cans.',
    })
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 29)))
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 1)))
    expect(changeCart(s, 'p1', change(s, 'emptyCans', 0, 1)).ok).toBe(false)
    // 8.1: 64 oz of resin, 16 in the warehouse (8.4: 8 more in the base station's canister,
    // which doesn't count): 6 packages of 8 fit, a 7th doesn't.
    expect(changeCart(s, 'p2', change(s, 'resin', 0, 7))).toEqual({
      ok: false,
      reason: 'No room: the store keeps 64 oz of resin.',
    })
    s = ok(changeCart(s, 'p2', change(s, 'resin', 0, 6)))
    // 120 scoops of matting powder, 36 in the warehouse (24 in the hopper): 10 packages of 8 fit,
    // an 11th doesn't.
    s = ok(changeCart(s, 'p2', change(s, 'powder', 0, 10)))
    expect(changeCart(s, 'p2', change(s, 'powder', 0, 1))).toEqual({
      ok: false,
      reason: 'No room: the store keeps 120 scoops of matting powder.',
    })
    // 128 oz of each ingredient: White has 40 in the warehouse.
    s = ok(changeCart(s, 'p1', change(s, 'white', 0, 11)))
    expect(changeCart(s, 'p1', change(s, 'white', 0, 1))).toEqual({
      ok: false,
      reason: 'No room: the store keeps 128 oz of White.',
    })
    // Locked: Red isn't unlocked at the start.
    expect(changeCart(s, 'p1', change(s, 'red', 0, 1))).toEqual({
      ok: false,
      reason: "Red isn't unlocked yet.",
    })
    // Cash: spending exactly the cash is fine, a dollar more isn't.
    const tight = { ...s, cash: cartTotal(s.day.cart) + packPrice('yellow') }
    const exact = ok(changeCart(tight, 'p2', change(tight, 'yellow', 0, 1)))
    expect(cartTotal(exact.day.cart)).toBe(tight.cash)
    expect(changeCart(exact, 'p2', change(exact, 'blue', 0, 1))).toEqual({
      ok: false,
      reason: 'Not enough cash.',
    })
    // Taking out is always allowed.
    expect(changeCart(exact, 'p2', change(exact, 'white', 0, -2)).ok).toBe(true)
    // Malformed changes (each supply comes in one package, `pack` 0).
    for (const bad of [
      change(s, 'white', 1, 1),
      change(s, 'white', 0, 0),
      change(s, 'white', 0, 1.5),
      change(s, 'white', 0, CONFIG.purchasing.maxPacksPerLine + 1),
      { ...change(s, 'white', 0, 1), product: 'gold' as ProductId },
    ]) {
      expect(changeCart(s, 'p1', bad).ok, JSON.stringify(bad)).toBe(false)
    }
    expect(changeCart(s, 'p3' as PlayerId, change(s, 'white', 0, -1)).ok).toBe(false)
  })

  it('checks storage only for what the cart brings, so stock over the limit blocks nothing else', () => {
    let s = atResults()
    s = { ...s, stock: { ...s.stock, emptyCans: 45 } }
    s = ok(changeCart(s, 'p1', change(s, 'white', 0, 1)))
    expect(changeCart(s, 'p1', change(s, 'emptyCans', 0, 1)).ok).toBe(false)
    expect(cartProblem(s, s.day.cart)).toBeNull()
  })

  it('takes cart changes through guest-style input, and drops malformed ones', () => {
    const s = atResults()
    const raw: PlayerInput = {
      moveX: 0,
      moveY: 0,
      action: 'cartChange',
      cart: change(s, 'blue', 0, 2),
    }
    expect(sanitizeInput(raw)).toEqual(raw)
    for (const cart of [
      undefined,
      { ...change(s, 'blue', 0, 2), product: 'paint' },
      { ...change(s, 'blue', 0, 2), delta: 0 },
      { ...change(s, 'blue', 0, 2), pack: -1 },
      { ...change(s, 'blue', 0, 2), step: { day: 1, step: 'later' } },
    ]) {
      expect(sanitizeInput({ ...raw, cart }).action).toBe('none')
    }
    const next = tick(s, { p2: raw })
    expect(next.day.cart).toEqual([{ product: 'blue', pack: 0, count: 2 }])
  })
})

describe('buying the cart', () => {
  it('needs both players ready; any change after that clears their marks', () => {
    let s = atResults()
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 2)))
    expect(confirmDay(s)).toEqual({ ok: false, reason: 'Both players must be ready.' })
    s = readyBoth(s)
    s = ok(changeCart(s, 'p2', change(s, 'emptyCans', 0, 1)))
    expect(confirmDay(s).ok).toBe(false)
    s = readyBoth(s)
    expect(confirmDay(s).ok).toBe(true)
  })

  it('charges the cash once by category and delivers the supplies before the next day', () => {
    let s = atResults(2)
    // The warehouse's stock (the front's is untouched by buying: purchases land in the warehouse).
    const start = s.stock
    const front = s.front
    s = { ...s, stock: { ...s.stock, emptyCans: 10, ounces: { ...s.stock.ounces, white: 3200 } } }
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 4)))
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 1)))
    s = ok(changeCart(s, 'p2', change(s, 'resin', 0, 1)))
    s = ok(changeCart(s, 'p2', change(s, 'powder', 0, 2)))
    s = ok(changeCart(s, 'p2', change(s, 'white', 0, 4)))
    s = ok(changeCart(s, 'p1', change(s, 'yellow', 0, 1)))
    // One line per product: 5 cans (5% off), 8 oz of resin, 16 scoops of powder (5% off), 32 oz
    // White (10% off), 8 oz Yellow.
    expect(s.day.cart.map((l) => [l.product, l.count])).toEqual([
      ['emptyCans', 5],
      ['resin', 1],
      ['powder', 2],
      ['white', 4],
      ['yellow', 1],
    ])
    const cash = s.cash
    const next = ok(confirmDay(readyBoth(s)))
    expect(next.day).toMatchObject({ number: 3, phase: 'beforeOpening', cart: [], ready: [] })
    // 5 cans $14.25 → $14; resin $8 and powder $15.20 → $15 (the base, $23); 32 oz White
    // $28.80 → $29; 8 oz Yellow $16.
    expect(next.cash).toBe(cash - (14 + 23 + 29 + 16))
    expect(next.stats).toMatchObject({
      spentOnCans: 14,
      spentOnBase: 23,
      spentOnIngredients: 45,
      spentOnStorage: 0,
      spentOnEquipment: 0,
    })
    expect(purchasesTotal(next.stats)).toBe(82)
    // The spending counts in the new day's totals, the day the supplies are for.
    expect(purchasesTotal(next.day.stats)).toBe(82)
    expect(next.day.stats).toMatchObject({
      spentOnCans: 14,
      spentOnBase: 23,
      spentOnIngredients: 45,
      sales: 0,
    })
    expect(next.front).toEqual(front)
    expect(next.stock).toEqual({
      emptyCans: 10 + 5,
      // Hundredths of an ounce (resin and ingredients), scoops (powder).
      resin: start.resin + 800,
      powder: start.powder + 16,
      ounces: { ...start.ounces, white: 3200 + 3200, yellow: start.ounces.yellow + 800 },
    })
    // Exactly once: the cart is gone, so buying again (or confirming again) charges nothing.
    expect(ok(buyCart(next))).toBe(next)
    expect(confirmDay(next).ok).toBe(false)
  })

  it('lands what is bought in the warehouse, never up front (5.10)', () => {
    let s = atResults()
    // Even with the front running low, a purchase only fills the warehouse.
    s = { ...s, front: { ...s.front, emptyCans: 1 } }
    const front = s.front
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 5)))
    s = ok(changeCart(s, 'p1', change(s, 'resin', 0, 1)))
    s = ok(changeCart(s, 'p1', change(s, 'powder', 0, 2)))
    s = ok(changeCart(s, 'p2', change(s, 'blue', 0, 1)))
    const next = ok(confirmDay(readyBoth(s)))
    expect(next.front).toEqual(front)
    expect(next.stock.emptyCans).toBe(s.stock.emptyCans + 5)
    expect(next.stock.resin).toBe(s.stock.resin + 800)
    expect(next.stock.powder).toBe(s.stock.powder + 16)
    expect(next.stock.ounces.blue).toBe(s.stock.ounces.blue + 800)
  })

  it('buys before opening too, then counts down', () => {
    let s = createGame(8)
    s = ok(changeCart(s, 'p1', change(s, 'blue', 0, 4)))
    const price = supplyLinePrice('blue', 4)
    expect(price).toBe(58)
    const opened = ok(confirmDay(readyBoth(s)))
    expect(opened.cash).toBe(s.cash - price)
    expect(opened.stock.ounces.blue).toBe(s.stock.ounces.blue + 3200)
    expect(opened.day.ticksLeft).not.toBeNull()
    expect(opened.stats.spentOnIngredients).toBe(price)
    expect(opened.day.stats.spentOnIngredients).toBe(price)
    expect(purchasesTotal(opened.day.stats)).toBe(price)
  })

  it("adds results-time and before-opening purchases to the same day's totals", () => {
    let s = atResults()
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 2)))
    s = ok(confirmDay(readyBoth(s)))
    expect(purchasesTotal(s.day.stats)).toBe(6)
    s = ok(changeCart(s, 'p2', change(s, 'white', 0, 1)))
    s = ok(confirmDay(readyBoth(s)))
    expect(s.day).toMatchObject({ number: 2, cart: [] })
    expect(s.day.stats).toMatchObject({ spentOnCans: 6, spentOnIngredients: 8 })
    expect(purchasesTotal(s.stats)).toBe(14)
    expect(s.cash).toBe(CONFIG.pricing.startingCash - 14)
  })

  it('autosaves what was bought at the results: cash, stock and lifetime totals', () => {
    let s = atResults()
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 4)))
    const confirmed = ok(confirmDay(readyBoth(s)))
    const campaign = captureCampaign(
      confirmed,
      addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')
    )
    expect(campaign).toMatchObject({
      day: 2,
      cash: CONFIG.pricing.startingCash - 12,
      // 10 in the warehouse and 4 bought (the 6 up front are saved apart).
      stock: { emptyCans: 14 },
      front: { emptyCans: 6 },
      stats: { spentOnCans: 12 },
    })
  })

  it('applies the review first, then the cart, all in the one confirm', () => {
    let s = atResults()
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 1)))
    const confirmed = ok(confirmDay(readyBoth(s)))
    expect(confirmed.closing.day).toBe(1)
    expect(confirmed.stock.emptyCans).toBe(s.stock.emptyCans + 1)
  })

  it('refuses to confirm, changing nothing, a cart that can no longer be bought', () => {
    let s = atResults()
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 4)))
    s = readyBoth({ ...s, stock: { ...s.stock, emptyCans: 38 } })
    expect(confirmDay(s)).toEqual({ ok: false, reason: 'No room: the store keeps 40 empty cans.' })
    expect(buyCart(s).ok).toBe(false)
    const poor = readyBoth({ ...s, stock: startingStock(), cash: 5 })
    expect(confirmDay(poor)).toEqual({ ok: false, reason: 'Not enough cash.' })
  })

  it('works solo: the idle partner is ready, so one player shops and confirms', () => {
    let scheduled: (() => void) | null = null
    let time = 0
    const game = createLocalGame({
      readInput: () => ({ moveX: 0, moveY: 0 }),
      now: () => time,
      scheduleFrame: (callback) => {
        scheduled = callback
        return () => {}
      },
      seed: 2,
    })
    const frame = () => {
      time += 1000 / CONFIG.tickRate
      const run = scheduled
      scheduled = null
      run?.()
    }
    game.start()
    const step = game.getHud().day.shop!.step
    game.sendPanel({ kind: 'cartChange', step, product: 'emptyCans', pack: 0, delta: 1 })
    game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    frame()
    frame()
    expect(game.getHud().day.shop?.packages).toBe(1)
    expect(game.getHud().day.canConfirm).toBe(true)
    expect(game.confirmDay()).toBeNull()
    expect(game.getHud().cash).toBe(CONFIG.pricing.startingCash - 3)
    // Into the warehouse: the starting cans less the 6 up front, and the one bought.
    expect(game.latestState().stock.emptyCans).toBe(
      CONFIG.startingStock.emptyCans - CONFIG.front.emptyCans + 1
    )
    expect(game.latestState().front.emptyCans).toBe(CONFIG.front.emptyCans)
    game.stop()
  })

  it('keeps bots playing day after day by buying instead of the debug restock', () => {
    let s = createGame(11)
    for (let day = 1; day <= 4; day++) {
      const report = runBots(s, 9000, {
        bots: ['p1', 'p2'],
        untilResults: true,
        restock: false,
        buy: true,
      })
      s = report.state
      expect(s.day).toMatchObject({ number: day, phase: 'results' })
      // 8.1: the base step slows the bots enough to lose a few customers (three on day 4) whatever
      // the stock; 8.4's trips for resin and powder five on day 4. Never short of supplies, so
      // everyone else is served. 8.5 restores 0.
      const lost = report.lostInQueue + report.lostWaiting
      expect(lost, `day ${day}`).toBeLessThanOrEqual(5)
      expect(s.day.stats.customersServed).toBe(
        daySchedule(s.day.seed, day, s.unlocks).length - lost
      )
      // The host's side of the results: the bots' shopping, both ready, confirm.
      s = ok(confirmDay(readyBoth(shopFor(s))))
      expect(s.day.cart).toEqual([])
    }
    expect(purchasesTotal(s.stats)).toBeGreaterThan(0)
    expect(s.cash).toBe(
      CONFIG.pricing.startingCash + s.stats.sales + s.stats.tips - purchasesTotal(s.stats)
    )
  })
})

describe('the forecast', () => {
  it('is covered on the busiest day 1 by the starting supplies, within the storage limits', () => {
    // 4.4: day 1 is busier, so the store starts with enough for its upper forecast; day 2's
    // supplies are bought in the shop between them.
    const forecast = dayForecast(1, startingUnlocks())
    const start = startingStock()
    expect(start.emptyCans).toBeGreaterThanOrEqual(forecast.cans.max)
    // 8.1: resin in hundredths of an ounce, powder in scoops.
    expect(start.resin).toBeGreaterThanOrEqual(forecast.resin.max * 100)
    expect(start.powder).toBeGreaterThanOrEqual(forecast.powder.max)
    for (const ingredient of forecast.ingredients) {
      expect(start.ounces[ingredient.id]).toBeGreaterThanOrEqual(ingredient.max * 100)
    }
    const capacity = CONFIG.stockCapacity
    expect(start.emptyCans).toBeLessThanOrEqual(capacity.emptyCans)
    expect(start.resin).toBeLessThanOrEqual(capacity.resinOunces * 100)
    expect(start.powder).toBeLessThanOrEqual(capacity.powderScoops)
    expect(Math.max(...Object.values(start.ounces))).toBeLessThanOrEqual(
      capacity.ouncesPerIngredient * 100
    )
  })

  it('gives the demand range, base supplies and ingredients from what is unlocked', () => {
    expect(dayForecast(1, startingUnlocks())).toEqual({
      day: 1,
      cans: { min: 8, max: 10 },
      maxOrderSize: 1,
      // 8.1: 1 oz of resin a full can, and Matte's 4 scoops and Semi-Gloss's 1 picked evenly
      // (2.5 a can).
      resin: { min: 8, max: 10 },
      powder: { min: 20, max: 25 },
      // The three start colors' pigments use 5, 0.5 and 0.5 oz of White, Yellow and Blue in full
      // cans (7.3: every can is full on days 1–2).
      ingredients: [
        { id: 'white', min: 13, max: 17 },
        { id: 'yellow', min: 1, max: 2 },
        { id: 'blue', min: 1, max: 2 },
      ],
    })
    // Two-can orders unlock on day 5.
    const day5 = dayForecast(5, { ...unlockSheen(startingUnlocks(), 'eggshell'), orderSize: 2 })
    expect(day5).toMatchObject({ cans: { min: 9, max: 11 }, maxOrderSize: 2 })
    // With Eggshell's 3 scoops too: 8/3 a can.
    expect(day5.powder).toEqual({ min: 24, max: 30 })
  })

  it('weighs the ingredients by how often customers pick each color (5.6)', () => {
    const every = allUnlocks()
    const ounces = (day: number, config: Config = CONFIG) =>
      Object.fromEntries(dayForecast(day, every, config).ingredients.map((x) => [x.id, x.max]))
    // From day 21 the pure colors (4 oz of one ingredient, such as Inkognito's Black) are rarer
    // and the mixes (most with White in them) commoner than with even picks.
    const even: Config = { ...CONFIG, customers: { ...CONFIG.customers, colorWeights: [] } }
    expect(ounces(20)).toEqual(ounces(20, even))
    expect(ounces(21).black).toBeLessThan(ounces(21, even).black)
    // (5.10: at today's lower demand the rounding hides White's rise.)
    expect(ounces(21).white).toBeGreaterThanOrEqual(ounces(21, even).white)
    // Only Drama Queen (1 part each of White, Red, Blue and Black): 0.5 oz a full can of each
    // (8.1: the pigments are half the can).
    const onlyHardest: Config = {
      ...CONFIG,
      customers: {
        ...CONFIG.customers,
        colorWeights: [{ fromDay: 1, byComplexity: [0, 0, 0, 1] }],
        // Full cans only.
        amountWeights: [],
      },
    }
    const max = Math.ceil(dayDemand(21).cans.max / 2)
    expect(ounces(21, onlyHardest)).toEqual({
      white: max,
      yellow: undefined,
      blue: max,
      red: max,
      black: max,
    })
    // Every weight 0: even picks, as with no weights.
    const none: Config = {
      ...CONFIG,
      customers: {
        ...CONFIG.customers,
        colorWeights: [{ fromDay: 1, byComplexity: [0, 0, 0, 0] }],
      },
    }
    expect(ounces(21, none)).toEqual(ounces(21, even))
  })

  it("is for today before opening and tomorrow at the results, and never the seed's schedule", () => {
    expect(shopForecast(createGame(1)).day).toBe(1)
    expect(shopForecast(atResults(2))).toMatchObject({
      day: 3,
      cans: { min: 9, max: 10 },
    })
    // Different seeds, different schedules, the same forecast.
    const a = atResults(4, 1)
    const b = atResults(4, 2)
    expect(daySchedule(a.day.seed, 5, a.unlocks)).not.toEqual(daySchedule(b.day.seed, 5, b.unlocks))
    expect(shopForecast(a)).toEqual(shopForecast(b))
  })
})

describe('stock warnings', () => {
  it('flag unlocked supplies at or below the thresholds as low, and none left as out', () => {
    // The warehouse's stock (5.10): a well-stocked one warns of nothing.
    const s = { ...createGame(1), stock: startingStock() }
    expect(stockWarnings(s)).toEqual([])
    const low: GameState = {
      ...s,
      stock: {
        emptyCans: 4,
        // 8.1: 4 oz of resin is low (in hundredths of an ounce), no powder is out.
        resin: 400,
        powder: 0,
        ounces: { ...s.stock.ounces, white: 800, yellow: 900, blue: 0 },
      },
    }
    expect(stockWarnings(low)).toEqual([
      { product: 'emptyCans', amount: 4, level: 'low' },
      { product: 'resin', amount: 4, level: 'low' },
      { product: 'powder', amount: 0, level: 'out' },
      { product: 'white', amount: 8, level: 'low' },
      { product: 'blue', amount: 0, level: 'out' },
    ])
    expect(selectPlayerHud(low, 'p1').stockWarnings).toEqual(stockWarnings(low))
    // Just above the thresholds: no warning.
    const enough = { ...low, stock: { ...low.stock, resin: 401, powder: 9 } }
    expect(stockWarnings(enough).map((w) => w.product)).not.toContain('resin')
    expect(stockWarnings(enough).map((w) => w.product)).not.toContain('powder')
    expect(stockWarnings({ ...low, stock: { ...low.stock, powder: 8 } })).toContainEqual({
      product: 'powder',
      amount: 8,
      level: 'low',
    })
  })
})

describe('the shop in the HUD', () => {
  it('shows current and projected stock, prices, counts and why more is refused', () => {
    // 36 cans in the warehouse, so 4 more fill its room (5.10).
    let s = atResults()
    s = { ...s, stock: { ...s.stock, emptyCans: 36 } }
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 3)))
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 1)))
    s = ok(changeCart(s, 'p2', change(s, 'white', 0, 1)))
    const shop = selectDayHud(s, 'p2').shop!
    expect(shop).toMatchObject({
      step: { day: 1, step: 'next' },
      total: 3 * 4 + 8,
      cashAfter: CONFIG.pricing.startingCash - 20,
      problem: null,
      packages: 5,
      shelfCapacity: 2,
    })
    const cans = shop.products.find((p) => p.id === 'emptyCans')!
    expect(cans).toEqual({
      id: 'emptyCans',
      kind: 'emptyCans',
      unlocked: true,
      stock: 36,
      front: 6,
      projected: 40,
      packUnits: 1,
      packPrice: 3,
      count: 4,
      discounts: [
        { minUnits: 5, percent: 5 },
        { minUnits: 10, percent: 10 },
      ],
      discountPercent: 0,
      lineTotal: 12,
      addProblem: 'No room: the store keeps 40 empty cans.',
      blockedBy: 'room',
    })
    const white = shop.products.find((p) => p.id === 'white')!
    expect(white).toMatchObject({ packUnits: 8, packPrice: 8, count: 1, lineTotal: 8 })
    expect(white.discounts).toEqual([
      { minUnits: 16, percent: 5 },
      { minUnits: 32, percent: 10 },
    ])
    // The line's discount shows once it's reached: 16 oz of White, 5% off.
    s = ok(changeCart(s, 'p2', change(s, 'white', 0, 1)))
    const more = selectDayHud(s, 'p2').shop!.products.find((p) => p.id === 'white')!
    expect(more).toMatchObject({ count: 2, discountPercent: 5, lineTotal: 15, projected: 56 })
    // 8.1: resin (in ounces) and matting powder (in scoops), from the warehouse's 16 oz and 36
    // (8.4: 8 oz and 24 scoops up front, in the base station).
    s = ok(changeCart(s, 'p1', change(s, 'resin', 0, 2)))
    s = ok(changeCart(s, 'p1', change(s, 'powder', 0, 1)))
    const base = selectDayHud(s, 'p1').shop!.products
    expect(base.find((p) => p.id === 'resin')).toMatchObject({
      kind: 'resin',
      unlocked: true,
      stock: 16,
      front: 8,
      projected: 32,
      packUnits: 8,
      packPrice: 8,
      count: 2,
      discountPercent: 5,
      lineTotal: 15,
      addProblem: null,
    })
    expect(base.find((p) => p.id === 'powder')).toMatchObject({
      kind: 'powder',
      unlocked: true,
      stock: 36,
      front: 24,
      projected: 44,
      packUnits: 8,
      packPrice: 8,
      count: 1,
      lineTotal: 8,
      addProblem: null,
    })
    // Filled to the room: the button says why.
    const fullBase = { ...s, stock: { ...s.stock, resin: toUnits(64 - 16), powder: 112 } }
    const refused = selectDayHud(fullBase, 'p1').shop!.products
    expect(refused.find((p) => p.id === 'resin')).toMatchObject({
      projected: 64,
      addProblem: 'No room: the store keeps 64 oz of resin.',
      blockedBy: 'room',
    })
    expect(refused.find((p) => p.id === 'powder')).toMatchObject({
      projected: 120,
      addProblem: 'No room: the store keeps 120 scoops of matting powder.',
      blockedBy: 'room',
    })
    const red = shop.products.find((p) => p.id === 'red')!
    expect(red.unlocked).toBe(false)
    expect(red.addProblem).toBe('Locked')
    expect(red.blockedBy).toBe('other')
    // Closed while the store is open.
    expect(selectDayHud(createGame(1), 'p1').shop).not.toBeNull()
    const opened = { ...s, day: { ...s.day, phase: 'open' as const, ticksLeft: 10, cart: [] } }
    expect(selectDayHud(opened, 'p1').shop).toBeNull()
  })
})
