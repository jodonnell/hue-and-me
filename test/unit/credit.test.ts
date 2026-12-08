import { describe, expect, it } from 'vitest'
import { selectShop } from '@/src/session'
import {
  CONFIG,
  addLobbyPlayer,
  basicsCost,
  canMakePaint,
  captureCampaign,
  changeCart,
  confirmDay,
  confirmDayProblem,
  createGame,
  createGameFromCampaign,
  createLobbyAs,
  creditKit,
  creditKitTotal,
  creditOfferProblem,
  creditRepayment,
  dayStep,
  emptyStock,
  finishedCanContents,
  purchasesTotal,
  recordCredit,
  recordSale,
  setDayReady,
  startingStock,
  tick,
  type CartChange,
  type Config,
  type GameState,
} from '@/src/sim'
import { shopFor } from './playtestBot'
import { isPlainJson, testCan } from './simHelpers'

/*
 * 3.6: emergency supplier credit (the Pricing spec's default). Offered between days when the
 * players can't make any unlocked color from stock and can't afford what's missing; a basic kit
 * goes in the shared cart, the supplier pays for it, and it's repaid from the next sales with a
 * 20% surcharge. One credit account: getting stuck again while still owing adds a new kit to it.
 */

const ok = <T>(outcome: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.value
}

const BROKE: Config = { ...CONFIG, debug: { ...CONFIG.debug, startBroke: true } }

/** A new game before opening on day 1 with no cash and no supplies. */
const broke = (): GameState => createGame(4, BROKE)

const take = (state: GameState, delta = 1): CartChange => ({
  step: dayStep(state.day)!,
  product: 'credit',
  pack: 0,
  delta,
})

const readyBoth = (state: GameState) => setDayReady(setDayReady(state, 'p1', true), 'p2', true)

/** The cash the books say there should be, from `start`. */
const expectedCash = (s: GameState, start = 0) =>
  start +
  s.stats.sales +
  s.stats.tips -
  purchasesTotal(s.stats) +
  s.stats.creditTaken -
  s.stats.creditRepaid

/** A Sky Blue Matte can ($26) sold. */
function sellSkyBlue(state: GameState, id: string): GameState {
  const can = testCan(
    id,
    { kind: 'player', playerId: 'p1' },
    finishedCanContents('BLU-02', 'matte')
  )
  return recordSale({ ...state, cans: [...state.cans, can] }, [{ canId: id, price: 26 }])
}

describe('the offer', () => {
  it('is made when no unlocked color can be made and the basics cost more than the cash', () => {
    const s = broke()
    expect(s.cash).toBe(0)
    expect(canMakePaint(s)).toBe(false)
    // An empty can ($3), a Matte unit ($2) and 8 oz of White for White ($8).
    expect(basicsCost(s)).toBe(13)
    expect(creditOfferProblem(s)).toBeNull()
    expect(creditOfferProblem({ ...s, cash: 12 })).toBeNull()
    expect(creditOfferProblem({ ...s, cash: 13 })).toMatch(/afford/)
  })

  it("isn't made while paint can still be made from stock", () => {
    const s = createGame(4)
    expect(canMakePaint(s)).toBe(true)
    expect(creditOfferProblem({ ...s, cash: 0 })).toMatch(/make paint/)
    // One can, one Matte, 3 oz White and 1 oz Blue make Sky Blue.
    const one = {
      ...emptyStock(),
      emptyCans: 1,
      sheens: { ...emptyStock().sheens, matte: 1 },
      ounces: { ...emptyStock().ounces, white: 3, blue: 1 },
    }
    expect(canMakePaint({ ...s, stock: one })).toBe(true)
    expect(canMakePaint({ ...s, stock: { ...one, emptyCans: 0 } })).toBe(false)
    expect(canMakePaint({ ...s, stock: { ...one, ounces: { ...one.ounces, white: 2 } } })).toBe(
      false
    )
    // Only unlocked sheens count.
    const eggshellOnly = { ...one, sheens: { ...emptyStock().sheens, eggshell: 5 } }
    expect(canMakePaint({ ...s, stock: eggshellOnly })).toBe(false)
  })

  it('shows in the shop with the kit, its price and the repayment', () => {
    const shop = selectShop(broke())!
    expect(shop.credit).toEqual({
      addProblem: null,
      inCart: false,
      kit: [
        { product: 'emptyCans', units: 5 },
        { product: 'matte', units: 5 },
        { product: 'white', units: 16 },
        { product: 'blue', units: 8 },
      ],
      amount: 55,
      repay: 66,
      owed: 0,
    })
    expect(creditKitTotal(creditKit(emptyStock()))).toBeLessThanOrEqual(CONFIG.credit.maxAmount)
    expect(selectShop(createGame(4))!.credit.addProblem).not.toBeNull()
  })

  it('leaves out kit lines past the most credit allowed', () => {
    const capped: Config = { ...CONFIG, credit: { ...CONFIG.credit, maxAmount: 40 } }
    const kit = creditKit(emptyStock(), capped)
    expect(kit.map((l) => l.product)).toEqual(['emptyCans', 'matte', 'white'])
    expect(creditKitTotal(kit, capped)).toBe(39)
  })

  it('leaves out kit lines the store has no room for', () => {
    const full = { ...emptyStock(), ounces: { ...emptyStock().ounces, white: 60 } }
    expect(creditKit(full).map((l) => l.product)).toEqual(['emptyCans', 'matte', 'blue'])
  })
})

describe('taking the credit', () => {
  it('puts the kit in the cart once; either player can take it out', () => {
    let s = readyBoth(broke())
    s = tick(s, { p2: { moveX: 0, moveY: 0, action: 'cartChange', cart: take(s) } })
    expect(s.day.cart).toEqual([{ product: 'credit', pack: 0, count: 1 }])
    // A change clears both ready marks, so both agree to it.
    expect(s.day.ready).toEqual([])
    expect(changeCart(s, 'p1', take(s))).toEqual({
      ok: false,
      reason: 'The supplier credit is in the cart.',
    })
    // Its supplies show as on the way; the cash pays nothing.
    const shop = selectShop(s)!
    expect(shop.total).toBe(0)
    expect(shop.packages).toBe(0)
    expect(shop.products.find((p) => p.id === 'white')?.projected).toBe(16)
    expect(ok(changeCart(s, 'p1', take(s, -1))).day.cart).toEqual([])
  })

  it('is refused when not offered', () => {
    const s = createGame(4)
    expect(changeCart(s, 'p1', take(s))).toEqual({
      ok: false,
      reason: "Supplier credit is only for when you can't make paint.",
    })
  })

  it('delivers the kit when the host confirms, charging no cash and owing 20% more', () => {
    let s = broke()
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(confirmDay(readyBoth(s)))
    expect(s.day.cart).toEqual([])
    expect(s.cash).toBe(0)
    expect(s.creditOwed).toBe(66)
    expect(creditRepayment(55)).toBe(66)
    expect(s.stock.emptyCans).toBe(5)
    expect(s.stock.sheens.matte).toBe(5)
    expect(s.stock.ounces).toMatchObject({ white: 16, blue: 8, yellow: 0 })
    // Counted as purchases by category and as credit taken, today and in all.
    expect(s.stats).toMatchObject({
      spentOnCans: 14,
      spentOnSheens: 10,
      spentOnIngredients: 31,
      creditTaken: 55,
      creditRepaid: 0,
    })
    expect(s.day.stats.creditTaken).toBe(55)
    expect(s.cash).toBe(expectedCash(s))
    expect(isPlainJson(s)).toBe(true)
  })

  it('is bought with the rest of the cart, which the cash pays for', () => {
    let s = { ...broke(), cash: 10 }
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(changeCart(s, 'p2', { ...take(s), product: 'semiGloss', pack: 0, delta: 2 }))
    s = ok(confirmDay(readyBoth(s)))
    expect(s.cash).toBe(4)
    expect(s.stock.sheens).toMatchObject({ matte: 5, semiGloss: 2 })
    expect(s.creditOwed).toBe(66)
    expect(s.cash).toBe(expectedCash(s, 10))
  })

  it("is checked again at the confirm, which is refused if it's no longer offered", () => {
    let s = broke()
    s = ok(changeCart(s, 'p1', take(s)))
    // Somehow the stock refilled (the dev restock): no credit any more.
    const refilled = readyBoth({ ...s, stock: startingStock() })
    expect(confirmDayProblem(refilled)).toMatch(/make paint/)
    expect(confirmDay(refilled).ok).toBe(false)
  })

  it("isn't offered while the players aren't stuck, credit owed or not", () => {
    let s = broke()
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(confirmDay(readyBoth(s)))
    expect(s.creditOwed).toBe(66)
    // The kit's supplies are still there: paint can be made, so no second kit.
    const between = { ...s, day: { ...s.day, ticksLeft: null, ready: [] } }
    expect(creditOfferProblem(between)).toMatch(/make paint/)
    expect(changeCart(between, 'p1', take(between)).ok).toBe(false)
  })

  it('is offered again when stuck while still owed, adding to the same balance', () => {
    let s = broke()
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(confirmDay(readyBoth(s)))
    // The kit is used up, but only one can sold (the rest went to waste or walked out).
    s = sellSkyBlue(s, 'can-60')
    expect(s.creditOwed).toBe(40)
    let again: GameState = {
      ...s,
      stock: emptyStock(),
      day: { ...s.day, ticksLeft: null, ready: [] },
    }
    // Stuck again: no softlock, the supplier offers another kit.
    expect(canMakePaint(again)).toBe(false)
    expect(creditOfferProblem(again)).toBeNull()
    again = ok(changeCart(again, 'p1', take(again)))
    // One kit per cart.
    expect(changeCart(again, 'p2', take(again))).toEqual({
      ok: false,
      reason: 'The supplier credit is in the cart.',
    })
    again = ok(confirmDay(readyBoth(again)))
    expect(again.creditOwed).toBe(40 + 66)
    expect(again.stats.creditTaken).toBe(110)
    expect(again.stock.sheens.matte).toBe(5)
    expect(again.cash).toBe(expectedCash(again))
    // The next sales repay the whole balance, then the cash comes back.
    for (let i = 0; i < 5; i++) again = sellSkyBlue(again, `can-6${i + 1}`)
    expect(again.creditOwed).toBe(0)
    expect(again.stats.creditRepaid).toBe(132)
    expect(again.cash).toBe(6 * 26 - 132)
    expect(again.cash).toBe(expectedCash(again))
  })

  it('adds to what is owed in the ledger', () => {
    const s = { ...broke(), creditOwed: 40 }
    const next = ok(recordCredit(s, { cans: 10 }, 12))
    expect(next.creditOwed).toBe(52)
    expect(next.stats.creditTaken).toBe(10)
  })
})

describe('repaying the credit', () => {
  it('takes the next sales until it is paid off, once per sale', () => {
    let s: GameState = { ...broke(), creditOwed: 66 }
    s = sellSkyBlue(s, 'can-90')
    expect(s.cash).toBe(0)
    expect(s.creditOwed).toBe(40)
    // The same can can't be sold (or repay) twice.
    expect(recordSale(s, [{ canId: 'can-90', price: 26 }])).toBe(s)
    s = sellSkyBlue(s, 'can-91')
    expect(s.creditOwed).toBe(14)
    s = sellSkyBlue(s, 'can-92')
    expect(s.creditOwed).toBe(0)
    expect(s.cash).toBe(12)
    expect(s.stats).toMatchObject({ sales: 78, creditRepaid: 66, cansSold: 3 })
    expect(s.day.stats.creditRepaid).toBe(66)
    // Paid off: the next sale is all cash.
    s = sellSkyBlue(s, 'can-93')
    expect(s.cash).toBe(38)
    expect(s.stats.creditRepaid).toBe(66)
  })

  it('keeps the books whole across a day: taken, repaid with surcharge', () => {
    let s = broke()
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(confirmDay(readyBoth(s)))
    for (const id of ['can-80', 'can-81', 'can-82']) s = sellSkyBlue(s, id)
    expect(s.creditOwed).toBe(0)
    expect(s.stats.creditRepaid - s.stats.creditTaken).toBe(11)
    expect(s.cash).toBe(expectedCash(s))
  })
})

describe('saving', () => {
  it('keeps what is still owed', () => {
    const lobby = addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')
    let s = broke()
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(confirmDay(readyBoth(s)))
    s = sellSkyBlue(s, 'can-70')
    const campaign = captureCampaign(s, lobby)!
    expect(campaign.creditOwed).toBe(40)
    const loaded = createGameFromCampaign(2, campaign)
    expect(loaded.creditOwed).toBe(40)
    expect(loaded.stats.creditTaken).toBe(55)
    expect(creditOfferProblem({ ...loaded, stock: emptyStock(), cash: 0 })).toBeNull()
  })
})

describe('the playtest bot', () => {
  it('takes the supplier credit when stuck', () => {
    const s = shopFor(broke())
    expect(s.day.cart[0]).toEqual({ product: 'credit', pack: 0, count: 1 })
  })
})
