import { describe, expect, it } from 'vitest'
import { createLocalGame, selectDayHud, selectPlayerHud } from '@/src/session'
import {
  CONFIG,
  addLobbyPlayer,
  buyCart,
  captureCampaign,
  createLobbyAs,
  cartProblem,
  cartTotal,
  changeCart,
  confirmDay,
  createGame,
  dayForecast,
  daySchedule,
  dayStep,
  packPrice,
  purchasesTotal,
  sanitizeInput,
  setDayReady,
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
  it('are material cost per unit, less 5% and 10% on medium and large packages, whole dollars', () => {
    expect([0, 1, 2].map((p) => packPrice('emptyCans', p))).toEqual([3, 14, 27])
    // Matte $2 a unit: 5 for $9.50 rounds half up to $10.
    expect([0, 1, 2].map((p) => packPrice('matte', p))).toEqual([2, 10, 18])
    expect([0, 1, 2].map((p) => packPrice('semiGloss', p))).toEqual([3, 14, 27])
    expect([0, 1, 2].map((p) => packPrice('white', p))).toEqual([8, 15, 29])
    expect([0, 1, 2].map((p) => packPrice('yellow', p))).toEqual([16, 30, 58])
    expect([0, 1, 2].map((p) => packPrice('black', p))).toEqual([24, 46, 86])
  })
})

describe('the shared cart', () => {
  it('takes edits from both players, one line per product and size, in shop order', () => {
    let s = readyBoth(atResults())
    expect(s.day.ready).toEqual(['p1', 'p2'])
    s = press(s, 'p2', change(s, 'white', 1, 1))
    // A change clears both ready marks.
    expect(s.day.ready).toEqual([])
    s = press(s, 'p1', change(s, 'emptyCans', 1, 1))
    s = press(s, 'p2', change(s, 'white', 1, 1))
    s = press(s, 'p1', change(s, 'matte', 0, 3))
    expect(s.day.cart).toEqual([
      { product: 'emptyCans', pack: 1, count: 1 },
      { product: 'matte', pack: 0, count: 3 },
      { product: 'white', pack: 1, count: 2 },
    ])
    // Taking out: down to none removes the line; taking out what isn't there changes nothing.
    s = press(s, 'p2', change(s, 'matte', 0, -5))
    const same = readyBoth(s)
    expect(press(same, 'p1', change(same, 'matte', 2, -1)).day).toEqual(same.day)
    expect(s.day.cart.map((l) => l.product)).toEqual(['emptyCans', 'white'])
    expect(cartTotal(s.day.cart)).toBe(14 + 2 * 15)
    // Edits don't touch the cash or the stock until bought.
    expect(s.cash).toBe(CONFIG.pricing.startingCash)
    expect(s.stock).toEqual(startingStock())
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
    let s = atResults()
    // Room: 12 empty cans of 20.
    expect(changeCart(s, 'p1', change(s, 'emptyCans', 2, 1))).toEqual({
      ok: false,
      reason: 'No room: the store keeps 20 empty cans.',
    })
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 1, 1)))
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 3)))
    expect(changeCart(s, 'p1', change(s, 'emptyCans', 0, 1)).ok).toBe(false)
    // Sheens share 30 units: 16 on hand.
    s = ok(changeCart(s, 'p2', change(s, 'matte', 2, 1)))
    expect(changeCart(s, 'p2', change(s, 'semiGloss', 1, 1))).toEqual({
      ok: false,
      reason: 'No room: the store keeps 30 sheen units in all.',
    })
    s = ok(changeCart(s, 'p2', change(s, 'semiGloss', 0, 4)))
    // 64 oz of each ingredient: White has 32.
    s = ok(changeCart(s, 'p1', change(s, 'white', 2, 1)))
    expect(changeCart(s, 'p1', change(s, 'white', 0, 1))).toEqual({
      ok: false,
      reason: 'No room: the store keeps 64 oz of White.',
    })
    // Locked: Eggshell and Red aren't unlocked at the start.
    expect(changeCart(s, 'p1', change(s, 'eggshell', 0, 1))).toEqual({
      ok: false,
      reason: "Eggshell isn't unlocked yet.",
    })
    expect(changeCart(s, 'p1', change(s, 'red', 0, 1)).ok).toBe(false)
    // Cash: spending exactly the cash is fine, a dollar more isn't.
    const tight = { ...s, cash: cartTotal(s.day.cart) + packPrice('yellow', 0) }
    const exact = ok(changeCart(tight, 'p2', change(tight, 'yellow', 0, 1)))
    expect(cartTotal(exact.day.cart)).toBe(tight.cash)
    expect(changeCart(exact, 'p2', change(exact, 'blue', 0, 1))).toEqual({
      ok: false,
      reason: 'Not enough cash.',
    })
    // Taking out is always allowed.
    expect(changeCart(exact, 'p2', change(exact, 'white', 2, -1)).ok).toBe(true)
    // Malformed changes.
    for (const bad of [
      change(s, 'white', 3, 1),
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
    s = { ...s, stock: { ...s.stock, emptyCans: 25 } }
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
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 1, 1)))
    s = ok(changeCart(s, 'p2', change(s, 'matte', 1, 1)))
    s = ok(changeCart(s, 'p2', change(s, 'white', 1, 2)))
    s = ok(changeCart(s, 'p1', change(s, 'yellow', 0, 1)))
    const cash = s.cash
    const next = ok(confirmDay(readyBoth(s)))
    expect(next.day).toMatchObject({ number: 3, phase: 'beforeOpening', cart: [], ready: [] })
    expect(next.cash).toBe(cash - (14 + 10 + 30 + 16))
    expect(next.stats).toMatchObject({
      spentOnCans: 14,
      spentOnSheens: 10,
      spentOnIngredients: 46,
      spentOnStorage: 0,
      spentOnEquipment: 0,
    })
    expect(purchasesTotal(next.stats)).toBe(70)
    // The spending counts in the new day's totals, the day the supplies are for.
    expect(purchasesTotal(next.day.stats)).toBe(70)
    expect(next.day.stats).toMatchObject({ spentOnCans: 14, spentOnIngredients: 46, sales: 0 })
    const start = startingStock()
    expect(next.stock).toEqual({
      emptyCans: start.emptyCans + 5,
      sheens: { ...start.sheens, matte: start.sheens.matte + 5 },
      ounces: { ...start.ounces, white: start.ounces.white + 32, yellow: start.ounces.yellow + 8 },
    })
    // Exactly once: the cart is gone, so buying again (or confirming again) charges nothing.
    expect(ok(buyCart(next))).toBe(next)
    expect(confirmDay(next).ok).toBe(false)
  })

  it('buys before opening too, then counts down', () => {
    let s = createGame(8)
    s = ok(changeCart(s, 'p1', change(s, 'blue', 2, 1)))
    const opened = ok(confirmDay(readyBoth(s)))
    expect(opened.cash).toBe(s.cash - packPrice('blue', 2))
    expect(opened.stock.ounces.blue).toBe(s.stock.ounces.blue + 32)
    expect(opened.day.ticksLeft).not.toBeNull()
    expect(opened.stats.spentOnIngredients).toBe(packPrice('blue', 2))
    expect(opened.day.stats.spentOnIngredients).toBe(packPrice('blue', 2))
    expect(purchasesTotal(opened.day.stats)).toBe(packPrice('blue', 2))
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
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 1, 1)))
    const confirmed = ok(confirmDay(readyBoth(s)))
    const campaign = captureCampaign(
      confirmed,
      addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')
    )
    expect(campaign).toMatchObject({
      day: 2,
      cash: CONFIG.pricing.startingCash - 14,
      stock: { emptyCans: 17 },
      stats: { spentOnCans: 14 },
    })
  })

  it('applies the review first, then the cart, all in the one confirm', () => {
    let s = atResults()
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 1)))
    const confirmed = ok(confirmDay(readyBoth(s)))
    expect(confirmed.closing.day).toBe(1)
    expect(confirmed.stock.emptyCans).toBe(13)
  })

  it('refuses to confirm, changing nothing, a cart that can no longer be bought', () => {
    let s = atResults()
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 1, 1)))
    s = readyBoth({ ...s, stock: { ...s.stock, emptyCans: 18 } })
    expect(confirmDay(s)).toEqual({ ok: false, reason: 'No room: the store keeps 20 empty cans.' })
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
    game.sendPanel({ kind: 'cartChange', step, product: 'emptyCans', pack: 1, delta: 1 })
    game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    frame()
    frame()
    expect(game.getHud().day.shop?.packages).toBe(1)
    expect(game.getHud().day.canConfirm).toBe(true)
    expect(game.confirmDay()).toBeNull()
    expect(game.getHud().cash).toBe(CONFIG.pricing.startingCash - 14)
    expect(game.getHud().day.stock.emptyCans).toBe(17)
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
      expect(report.lostInQueue + report.lostWaiting).toBe(0)
      expect(s.day.stats.customersServed).toBe(daySchedule(s.day.seed, day, s.unlocks).length)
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
  it('gives the demand range, sheens and ingredients from what is unlocked', () => {
    expect(dayForecast(1, startingUnlocks())).toEqual({
      day: 1,
      cans: { min: 3, max: 5 },
      maxOrderSize: 1,
      sheens: [
        { id: 'matte', min: 1, max: 3 },
        { id: 'semiGloss', min: 1, max: 3 },
      ],
      // The three start colors use 10, 1 and 1 oz of White, Yellow and Blue.
      ingredients: [
        { id: 'white', min: 10, max: 17 },
        { id: 'yellow', min: 1, max: 2 },
        { id: 'blue', min: 1, max: 2 },
      ],
    })
    // Two-can orders unlock on day 5.
    const day5 = dayForecast(5, { ...unlockSheen(startingUnlocks(), 'eggshell'), orderSize: 2 })
    expect(day5).toMatchObject({ cans: { min: 7, max: 9 }, maxOrderSize: 2 })
    expect(day5.sheens.map((x) => [x.id, x.min, x.max])).toEqual([
      ['matte', 2, 3],
      ['semiGloss', 2, 3],
      ['eggshell', 2, 3],
    ])
  })

  it("is for today before opening and tomorrow at the results, and never the seed's schedule", () => {
    expect(selectDayHud(createGame(1), 'p1').forecast.day).toBe(1)
    expect(selectDayHud(atResults(2), 'p1').forecast).toMatchObject({
      day: 3,
      cans: { min: 5, max: 7 },
    })
    // Different seeds, different schedules, the same forecast.
    const a = atResults(4, 1)
    const b = atResults(4, 2)
    expect(daySchedule(a.day.seed, 5, a.unlocks)).not.toEqual(daySchedule(b.day.seed, 5, b.unlocks))
    expect(selectDayHud(a, 'p1').forecast).toEqual(selectDayHud(b, 'p2').forecast)
  })
})

describe('stock warnings', () => {
  it('flag unlocked supplies at or below the thresholds as low, and none left as out', () => {
    const s = createGame(1)
    expect(stockWarnings(s)).toEqual([])
    const low: GameState = {
      ...s,
      stock: {
        emptyCans: 4,
        sheens: { ...s.stock.sheens, matte: 0, semiGloss: 3 },
        ounces: { ...s.stock.ounces, white: 8, yellow: 9, blue: 0 },
      },
    }
    expect(stockWarnings(low)).toEqual([
      { product: 'emptyCans', amount: 4, level: 'low' },
      { product: 'matte', amount: 0, level: 'out' },
      { product: 'white', amount: 8, level: 'low' },
      { product: 'blue', amount: 0, level: 'out' },
    ])
    expect(selectPlayerHud(low, 'p1').stockWarnings).toEqual(stockWarnings(low))
  })
})

describe('the shop in the HUD', () => {
  it('shows current and projected stock, prices, counts and why more is refused', () => {
    let s = atResults()
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 1, 1)))
    s = ok(changeCart(s, 'p1', change(s, 'emptyCans', 0, 3)))
    const shop = selectDayHud(s, 'p2').shop!
    expect(shop).toMatchObject({
      step: { day: 1, step: 'next' },
      total: 14 + 9,
      cashAfter: CONFIG.pricing.startingCash - 23,
      problem: null,
      packages: 4,
      shelfCapacity: 2,
    })
    const cans = shop.products.find((p) => p.id === 'emptyCans')!
    expect(cans).toMatchObject({ stock: 12, projected: 20, unlocked: true })
    expect(cans.packs.map((p) => [p.units, p.price, p.discountPercent, p.count])).toEqual([
      [1, 3, 0, 3],
      [5, 14, 5, 1],
      [10, 27, 10, 0],
    ])
    expect(cans.packs[0].addProblem).toBe('No room: the store keeps 20 empty cans.')
    const eggshell = shop.products.find((p) => p.id === 'eggshell')!
    expect(eggshell.unlocked).toBe(false)
    expect(eggshell.packs.every((p) => p.addProblem === 'Locked')).toBe(true)
    // Closed while the store is open.
    expect(selectDayHud(createGame(1), 'p1').shop).not.toBeNull()
    const opened = { ...s, day: { ...s.day, phase: 'open' as const, ticksLeft: 10, cart: [] } }
    expect(selectDayHud(opened, 'p1').shop).toBeNull()
  })
})
