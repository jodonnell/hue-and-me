// @vitest-environment node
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
  emptyFront,
  emptyStock,
  finishedCanContents,
  purchasesTotal,
  recordCredit,
  recordPurchase,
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
 * goes in the shared cart, the supplier pays for it, and it's repaid from half of each of the
 * next sales with a 20% surcharge (3.7). One credit account: getting stuck again while still
 * owing adds a new kit to it.
 */

/** The kit's price at shop prices (8.1): 5 cans ($14), 16 oz of resin ($8), 8 scoops of powder
 * ($8), 16 oz each of White ($8), Yellow ($16) and Blue ($16). */
const KIT = 70
/** What the kit costs to repay: 20% more. */
const OWED = 84
/** What one Sky Blue sale ($26) repays: half of it. */
const REPAID_PER_SALE = 13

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
  return recordSale({ ...state, cans: [...state.cans, can] }, [
    { canId: id, price: 26, color: 'WHT-01' },
  ])
}

describe('the offer', () => {
  it('is made when no unlocked color can be made and the basics cost more than the cash', () => {
    const s = broke()
    expect(s.cash).toBe(0)
    expect(canMakePaint(s)).toBe(false)
    // An empty can ($3), a pack of resin ($8) and of powder ($8) for a base, and 16 oz of White
    // for White ($8).
    expect(basicsCost(s)).toBe(27)
    expect(creditOfferProblem(s)).toBeNull()
    expect(creditOfferProblem({ ...s, cash: 26 })).toBeNull()
    expect(creditOfferProblem({ ...s, cash: 27 })).toMatch(/afford/)
  })

  it("isn't made while paint can still be made from stock", () => {
    const s = createGame(4)
    expect(canMakePaint(s)).toBe(true)
    expect(creditOfferProblem({ ...s, cash: 0 })).toMatch(/make paint/)
    // 5.10: the warehouse and the front count together; with nothing up front, the warehouse's.
    const bare = { ...s, front: emptyFront() }
    // 8.4: the base station's resin and powder up front count too: with the front full, an empty
    // warehouse still makes paint; without the station's resin and powder, the warehouse's do.
    const empty = emptyStock()
    expect(canMakePaint({ ...s, stock: empty })).toBe(true)
    const noBase = { ...s, front: { ...s.front, resin: 0, powder: 0 } }
    expect(canMakePaint({ ...noBase, stock: empty })).toBe(false)
    expect(canMakePaint({ ...noBase, stock: { ...empty, resin: 200, powder: 1 } })).toBe(true)
    expect(canMakePaint({ ...noBase, stock: { ...empty, resin: 200 } })).toBe(false)
    // 8.1: one can, 2 oz of resin, a scoop of powder (Semi-Gloss), 3 oz White and 1 oz Blue
    // make a full can of Sky Blue (hundredths of an ounce).
    const one = {
      ...emptyStock(),
      emptyCans: 1,
      resin: 200,
      powder: 1,
      ounces: { ...emptyStock().ounces, white: 300, blue: 100 },
    }
    expect(canMakePaint({ ...bare, stock: one })).toBe(true)
    expect(canMakePaint({ ...bare, stock: { ...one, emptyCans: 0 } })).toBe(false)
    expect(canMakePaint({ ...bare, stock: { ...one, resin: 199 } })).toBe(false)
    expect(canMakePaint({ ...bare, stock: { ...one, powder: 0 } })).toBe(false)
    expect(
      canMakePaint({ ...bare, stock: { ...one, ounces: { ...one.ounces, white: 299 } } })
    ).toBe(false)
    // Only unlocked sheens count: with just Matte unlocked a base takes 4 scoops.
    const matteOnly = { ...bare, unlocks: { ...s.unlocks, sheens: ['matte' as const] } }
    expect(canMakePaint({ ...matteOnly, stock: one })).toBe(false)
    expect(canMakePaint({ ...matteOnly, stock: { ...one, powder: 4 } })).toBe(true)
  })

  it("adds what's up front to the warehouse's, a canister's leftovers and a cartridge too (8.5)", () => {
    const s = createGame(4)
    const bare = { ...s, front: emptyFront() }
    const one = {
      ...emptyStock(),
      emptyCans: 1,
      resin: 200,
      powder: 1,
      ounces: { ...emptyStock().ounces, white: 300, blue: 100 },
    }
    // An ounce of resin in the base station and one in the warehouse make a whole base:
    // pour the canister dry with the can left in the station, put the cartridge in, pour on.
    const split = { ...bare, front: { ...bare.front, resin: 100 }, stock: { ...one, resin: 100 } }
    expect(canMakePaint(split)).toBe(true)
    expect(basicsCost(split)).toBe(0)
    // With half an ounce short, buying it (one 16 oz pack, $8) is what's missing.
    const short = { ...split, stock: { ...one, resin: 50 } }
    expect(canMakePaint(short)).toBe(false)
    expect(basicsCost(short)).toBe(8)
    // The same for a pigment: White split between a mixer's canister and the warehouse.
    const mixer = s.front.canisters[0]
    const whiteSplit = {
      ...bare,
      front: {
        ...bare.front,
        canisters: [{ ...mixer, ounces: { ...emptyStock().ounces, white: 200 } }],
      },
      stock: { ...one, ounces: { ...one.ounces, white: 100 } },
    }
    expect(canMakePaint(whiteSplit)).toBe(true)
    expect(
      canMakePaint({ ...whiteSplit, stock: { ...one, ounces: { ...one.ounces, white: 99 } } })
    ).toBe(false)
    // Empty cans and powder up front count with the warehouse's (a case or a bag tops them up),
    // in basicsCost too (8.5: it counted only the warehouse's).
    const upFront = {
      ...bare,
      front: { ...bare.front, emptyCans: 1, powder: 1, resin: 200 },
      stock: { ...one, emptyCans: 0, powder: 0, resin: 0 },
    }
    expect(canMakePaint(upFront)).toBe(true)
    expect(basicsCost(upFront)).toBe(0)
    expect(basicsCost({ ...upFront, front: { ...upFront.front, resin: 0 } })).toBe(8)
  })

  it('shows in the shop with the kit, its price and the repayment', () => {
    const shop = selectShop(broke())!
    expect(shop.credit).toEqual({
      addProblem: null,
      inCart: false,
      kit: [
        { product: 'emptyCans', units: 5 },
        { product: 'resin', units: 16 },
        { product: 'powder', units: 8 },
        { product: 'white', units: 16 },
        { product: 'yellow', units: 16 },
        { product: 'blue', units: 16 },
      ],
      amount: KIT,
      repay: OWED,
      owed: 0,
      repayPercent: CONFIG.credit.repayPercent,
    })
    expect(creditKitTotal(creditKit(emptyStock()))).toBeLessThanOrEqual(CONFIG.credit.maxAmount)
    expect(selectShop(createGame(4))!.credit.addProblem).not.toBeNull()
  })

  it('leaves out kit lines past the most credit allowed', () => {
    const capped: Config = { ...CONFIG, credit: { ...CONFIG.credit, maxAmount: 45 } }
    const kit = creditKit(emptyStock(), capped)
    expect(kit.map((l) => l.product)).toEqual(['emptyCans', 'resin', 'powder', 'white'])
    expect(creditKitTotal(kit, capped)).toBe(38)
  })

  it('leaves out kit lines the store has no room for', () => {
    const full = { ...emptyStock(), ounces: { ...emptyStock().ounces, white: 12000 } }
    expect(creditKit(full).map((l) => l.product)).toEqual([
      'emptyCans',
      'resin',
      'powder',
      'yellow',
      'blue',
    ])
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
    expect(shop.products.find((p) => p.id === 'resin')?.projected).toBe(16)
    expect(shop.products.find((p) => p.id === 'powder')?.projected).toBe(8)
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
    expect(s.creditOwed).toBe(OWED)
    expect(creditRepayment(KIT)).toBe(OWED)
    expect(s.stock.emptyCans).toBe(5)
    expect(s.stock.resin).toBe(1600)
    expect(s.stock.powder).toBe(8)
    expect(s.stock.ounces).toMatchObject({ white: 1600, yellow: 1600, blue: 1600, red: 0 })
    // Counted as purchases by category and as credit taken, today and in all.
    expect(s.stats).toMatchObject({
      spentOnCans: 14,
      spentOnBase: 16,
      spentOnIngredients: 40,
      creditTaken: KIT,
      creditRepaid: 0,
    })
    expect(s.day.stats.creditTaken).toBe(KIT)
    expect(s.cash).toBe(expectedCash(s))
    expect(isPlainJson(s)).toBe(true)
  })

  it('is bought with the rest of the cart, which the cash pays for', () => {
    let s = { ...broke(), cash: 10 }
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(changeCart(s, 'p2', { ...take(s), product: 'powder', pack: 0, delta: 1 }))
    s = ok(confirmDay(readyBoth(s)))
    expect(s.cash).toBe(2)
    expect(s.stock.powder).toBe(16)
    expect(s.creditOwed).toBe(OWED)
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
    expect(s.creditOwed).toBe(OWED)
    // The kit's supplies are still there: paint can be made, so no second kit.
    const between = { ...s, day: { ...s.day, ticksLeft: null, ready: [] } }
    expect(creditOfferProblem(between)).toMatch(/make paint/)
    expect(changeCart(between, 'p1', take(between)).ok).toBe(false)
  })

  it('is offered again when stuck while still owed, adding to the same balance', () => {
    let s = broke()
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(confirmDay(readyBoth(s)))
    // The kit is used up, but only one can sold (the rest went to waste or walked out), and
    // the cash it brought spent.
    s = sellSkyBlue(s, 'can-60')
    expect(s.creditOwed).toBe(OWED - REPAID_PER_SALE)
    s = ok(recordPurchase(s, { category: 'ingredients', amount: s.cash }))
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
    expect(again.creditOwed).toBe(OWED - REPAID_PER_SALE + OWED)
    expect(again.stats.creditTaken).toBe(2 * KIT)
    expect(again.stock.powder).toBe(8)
    expect(again.cash).toBe(expectedCash(again))
    // Half of each of the next sales repays the whole balance.
    for (let i = 0; again.creditOwed > 0 && i < 20; i++) again = sellSkyBlue(again, `can-7${i}`)
    expect(again.creditOwed).toBe(0)
    expect(again.stats.creditRepaid).toBe(2 * OWED)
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
  it('takes half of each of the next sales until it is paid off, once per sale', () => {
    expect(CONFIG.credit.repayPercent).toBe(50)
    let s: GameState = { ...broke(), creditOwed: 30 }
    s = sellSkyBlue(s, 'can-90')
    expect(s.cash).toBe(13)
    expect(s.creditOwed).toBe(17)
    // The same can can't be sold (or repay) twice.
    expect(recordSale(s, [{ canId: 'can-90', price: 26, color: 'WHT-01' }])).toBe(s)
    s = sellSkyBlue(s, 'can-91')
    expect(s.creditOwed).toBe(4)
    // Never more than what's owed.
    s = sellSkyBlue(s, 'can-92')
    expect(s.creditOwed).toBe(0)
    expect(s.cash).toBe(78 - 30)
    expect(s.stats).toMatchObject({ sales: 78, creditRepaid: 30, cansSold: 3 })
    expect(s.day.stats.creditRepaid).toBe(30)
    // Paid off: the next sale is all cash.
    s = sellSkyBlue(s, 'can-93')
    expect(s.cash).toBe(78 - 30 + 26)
    expect(s.stats.creditRepaid).toBe(30)
  })

  it('rounds the share repaid once per sale, half up', () => {
    const third: Config = { ...CONFIG, credit: { ...CONFIG.credit, repayPercent: 30 } }
    const can = testCan(
      'can-1',
      { kind: 'player', playerId: 'p1' },
      finishedCanContents('WHT-01', 'matte')
    )
    const s = { ...broke(), creditOwed: 30, cans: [can] }
    // 30% of $25 is $7.50: $8.
    const sold = recordSale(s, [{ canId: 'can-1', price: 25, color: 'WHT-01' }], third)
    expect(sold.creditOwed).toBe(22)
    expect(sold.cash).toBe(17)
  })

  it('keeps the books whole across a day: taken, repaid with surcharge', () => {
    let s = broke()
    s = ok(changeCart(s, 'p1', take(s)))
    s = ok(confirmDay(readyBoth(s)))
    for (let i = 0; s.creditOwed > 0 && i < 20; i++) s = sellSkyBlue(s, `can-8${i}`)
    expect(s.creditOwed).toBe(0)
    expect(s.stats.creditRepaid - s.stats.creditTaken).toBe(OWED - KIT)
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
    expect(campaign.creditOwed).toBe(OWED - REPAID_PER_SALE)
    const loaded = createGameFromCampaign(2, campaign)
    expect(loaded.creditOwed).toBe(OWED - REPAID_PER_SALE)
    expect(loaded.stats.creditTaken).toBe(KIT)
    expect(creditOfferProblem({ ...loaded, stock: emptyStock(), cash: 0 })).toBeNull()
  })
})

describe('the playtest bot', () => {
  it('takes the supplier credit when stuck', () => {
    const s = shopFor(broke())
    expect(s.day.cart[0]).toEqual({ product: 'credit', pack: 0, count: 1 })
  })
})
