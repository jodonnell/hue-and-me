// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage } from '@/src/net'
import { selectDayHud } from '@/src/session'
import {
  CONFIG,
  cartPackages,
  cartTotal,
  createGame,
  emptyFront,
  dayStep,
  forecastDayNumber,
  dayForecast,
  projectedStock,
  restockCart,
  restockTargets,
  restockedCart,
  sanitizeInput,
  setDayReady,
  stockAmount,
  tick,
  type CartLine,
  type Config,
  type GameState,
  type PlayerId,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'

/*
 * 5.8: "Restock for tomorrow" fills the shared cart with what the forecast day's top estimate
 * needs on hand (never shown on screen), capped by the cash and the storage room, as a player
 * command either player sends (the host works the cart out), and the host's confirm buys it.
 */

/**
 * Day `day`'s results after a day that used up most of the supplies (and everything up front,
 * 5.10, so the warehouse's stock is all the store has).
 */
function usedUp(day = 1, cart: CartLine[] = []): GameState {
  const base = createGame(4)
  return {
    ...base,
    front: emptyFront(),
    stock: {
      emptyCans: 3,
      // 8.1: 6 oz of resin (hundredths of an ounce) and 5 scoops of powder.
      resin: 600,
      powder: 5,
      ounces: { ...base.stock.ounces, white: 1300, yellow: 0, blue: 850 },
    },
    day: { ...base.day, number: day, phase: 'results', ticksLeft: null, cart },
  }
}

const ok = <T>(outcome: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.value
}

/** "Restock" pressed by `playerId` as a command through `tick`. */
function press(state: GameState, playerId: PlayerId, config?: Config) {
  const restock = dayStep(state.day)!
  return tick(state, { [playerId]: { moveX: 0, moveY: 0, action: 'restock', restock } }, config)
}

describe('what restock aims for', () => {
  it("is the forecast day's top estimate of every supply the shop sells now", () => {
    const state = usedUp()
    const forecast = dayForecast(forecastDayNumber(state.day), state.unlocks)
    expect(forecast.day).toBe(2)
    expect(restockTargets(state)).toEqual([
      { product: 'emptyCans', units: forecast.cans.max },
      // 8.1: resin (in ounces) and matting powder (in scoops) from the forecast.
      { product: 'resin', units: forecast.resin.max },
      { product: 'powder', units: forecast.powder.max },
      ...forecast.ingredients.map((i) => ({ product: i.id, units: i.max })),
    ])
    expect(forecast.resin.max).toBeGreaterThan(0)
    expect(forecast.powder.max).toBeGreaterThan(0)
    // Nothing locked: Red isn't sold on day 2.
    expect(restockTargets(state).map((t) => t.product)).not.toContain('red')
  })

  it('tops the cart up to every target, counting the stock and what is in the cart already', () => {
    const state = { ...usedUp(1, [{ product: 'blue', pack: 0, count: 3 }]), cash: 1000 }
    const cart = restockedCart(state)
    const after = projectedStock(state.stock, cart)
    for (const { product, units } of restockTargets(state)) {
      const have = stockAmount(after, product)
      expect(have, product).toBeGreaterThanOrEqual(units)
      // At most one package over (16 oz of resin or an ingredient, 8 scoops of powder).
      const pack = product === 'emptyCans' ? 1 : product === 'powder' ? 8 : 16
      if (stockAmount(state.stock, product) < units && product !== 'blue') {
        expect(have - units, product).toBeLessThan(pack)
      }
    }
    // 8.1: resin and powder were short, so the cart brings them.
    expect(cart.find((l) => l.product === 'resin')?.count).toBeGreaterThan(0)
    expect(cart.find((l) => l.product === 'powder')?.count).toBeGreaterThan(0)
    // Never takes anything out: the 3 packages of Blue stay, though the stock didn't need them.
    expect(cart.find((l) => l.product === 'blue')?.count).toBe(3)
    expect(cartTotal(cart)).toBeLessThanOrEqual(state.cash)
  })

  it('counts what is up front as on hand (5.10)', () => {
    // 8.5: no cans in the warehouse (from 3), so the 6 up front still leave some to buy now that
    // day 2 forecasts at most 8 cans (from 10).
    const used = usedUp()
    const bare = { ...used, stock: { ...used.stock, emptyCans: 0 }, cash: 1000 }
    const withFront = { ...bare, front: { ...emptyFront(), emptyCans: 6 } }
    const cans = (state: GameState) =>
      restockedCart(state).find((l) => l.product === 'emptyCans')?.count ?? 0
    expect(cans(withFront)).toBeGreaterThan(0)
    expect(cans(withFront)).toBe(cans(bare) - 6)
  })

  it('adds nothing once the store is stocked for the day', () => {
    const state = createGame(4)
    expect(restockedCart(state)).toEqual([])
    expect(selectDayHud(state, 'p1').shop?.restock).toEqual({
      packages: 0,
      total: 0,
      stocked: true,
    })
    expect(restockCart(state, 'p1', dayStep(state.day)!)).toEqual({
      ok: false,
      reason: 'Nothing to restock.',
    })
  })

  it('shares out the cash across supplies when it runs short', () => {
    const state = { ...usedUp(), cash: 20 }
    const cart = restockedCart(state)
    expect(cartTotal(cart)).toBeLessThanOrEqual(20)
    // Every supply that's short and costs at most $8 a package gets one before any gets three.
    const count = (product: string) => cart.find((l) => l.product === product)?.count ?? 0
    expect(count('emptyCans')).toBeGreaterThanOrEqual(1)
    expect(count('resin')).toBeGreaterThanOrEqual(1)
    expect(count('powder')).toBeGreaterThanOrEqual(1)
    expect(Math.max(...cart.map((l) => l.count))).toBeLessThanOrEqual(3)
    const hud = selectDayHud(state, 'p1').shop!
    expect(hud.restock).toEqual({
      packages: cartPackages(cart),
      total: cartTotal(cart),
      stocked: false,
    })
  })

  it('stays within the storage room', () => {
    // The warehouse (owned from day 1, 5.10) adds no room here.
    const small: Config = {
      ...CONFIG,
      stockCapacity: {
        emptyCans: 6,
        resinOunces: 24,
        powderScoops: 14,
        ouncesPerIngredient: 40,
      },
      expansions: CONFIG.expansions.map((e) =>
        e.id === 'warehouse'
          ? {
              ...e,
              capacity: { emptyCans: 0, resinOunces: 0, powderScoops: 0, ouncesPerIngredient: 0 },
            }
          : e
      ),
    }
    const state = usedUp()
    const cart = restockedCart(state, small)
    const after = projectedStock(state.stock, cart, small)
    expect(after.emptyCans).toBeLessThanOrEqual(6)
    for (const id of ['white', 'yellow', 'blue'] as const) {
      expect(after.ounces[id]).toBeLessThanOrEqual(4000)
    }
    // 3 cans on hand, room for 3 more; White had 13 oz: one 16 oz package fits in 40, two don't.
    expect(cart.find((l) => l.product === 'emptyCans')?.count).toBe(3)
    expect(cart.find((l) => l.product === 'white')?.count).toBe(1)
    // 8.1: 6 oz of resin and 5 scoops of powder on hand: one package of each fits (22 oz of 24,
    // 13 scoops of 14), a second doesn't, though the forecast wants more.
    expect(cart.find((l) => l.product === 'resin')?.count).toBe(1)
    expect(cart.find((l) => l.product === 'powder')?.count).toBe(1)
  })

  it('aims for today before opening, with what is unlocked today', () => {
    const base = createGame(4)
    // None in the warehouse nor up front.
    const state = {
      ...base,
      stock: { ...base.stock, emptyCans: 0 },
      front: { ...base.front, emptyCans: 0 },
    }
    const cans = restockTargets(state).find((t) => t.product === 'emptyCans')!
    expect(cans.units).toBe(dayForecast(1, state.unlocks).cans.max)
    expect(restockedCart(state)).toEqual([{ product: 'emptyCans', pack: 0, count: cans.units }])
  })
})

describe('the restock command', () => {
  it('fills the cart from either player and clears both ready marks', () => {
    const state = setDayReady(setDayReady(usedUp(), 'p1', true), 'p2', true)
    const next = press(state, 'p2')
    expect(next.day.cart).toEqual(restockedCart(state))
    expect(next.day.cart.length).toBeGreaterThan(0)
    expect(next.day.ready).toEqual([])
    // Pressed again: nothing more to add, nothing changes.
    expect(press(next, 'p1').day).toEqual(next.day)
  })

  it('is ignored at another step and while the store is open', () => {
    const state = usedUp()
    const late = tick(state, {
      p1: { moveX: 0, moveY: 0, action: 'restock', restock: { day: 2, step: 'open' } },
    })
    expect(late.day.cart).toEqual([])
    const open = { ...state, day: { ...state.day, phase: 'open' as const, ticksLeft: 100 } }
    expect(
      restockCart(open, 'p1', { day: 1, step: 'next' }, CONFIG).ok,
      'refused during the day'
    ).toBe(false)
    expect(restockCart(state, 'p3' as PlayerId, dayStep(state.day)!).ok).toBe(false)
  })

  it('drops malformed input', () => {
    for (const restock of [
      undefined,
      null,
      { day: 0, step: 'next' },
      { day: 1, step: 'x' },
      'next',
    ]) {
      expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'restock', restock }).action).toBe('none')
    }
    expect(
      sanitizeInput({ moveX: 0, moveY: 0, action: 'restock', restock: { day: 1, step: 'next' } })
    ).toEqual({ moveX: 0, moveY: 0, action: 'restock', restock: { day: 1, step: 'next' } })
  })
})

describe('restock from the guest', () => {
  const decode = (input: Record<string, unknown>) =>
    decodeGuestMessage(
      JSON.stringify({
        t: 'input',
        input: { seq: 1, moveX: 0, moveY: 0, action: 'restock', seenFocus: null, ...input },
      })
    )

  it('uses protocol 28 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(28)
  })

  it('carries the step, and is refused when malformed', () => {
    const restock = { day: 2, step: 'next' }
    expect(decode({ restock })).toEqual({
      t: 'input',
      input: { seq: 1, moveX: 0, moveY: 0, action: 'restock', seenFocus: null, restock },
    })
    for (const bad of [
      {},
      { restock: { day: 100_001, step: 'next' } },
      { restock: { day: 1, step: 'later' } },
      { restock: [1, 'next'] },
      { restock, seenFocus: { action: 'takeCan' } },
    ]) {
      expect(decode(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  it('fills the shared cart in networked play; both edit it, and the host buys it once', async () => {
    const start = usedUp()
    const pair = await netGamePair({ initialState: start, config: CONFIG })
    await pair.run(200)
    const { host, guest } = pair
    const step = { day: 1, step: 'next' as const }
    const offer = guest.getHud().day.shop!.restock
    expect(offer.packages).toBeGreaterThan(0)

    guest.sendPanel({ kind: 'restock', step })
    await pair.run(200)
    const restocked = restockedCart(start)
    expect(host.state.day.cart).toEqual(restocked)
    expect(guest.getHud().day.shop).toMatchObject({
      packages: offer.packages,
      total: offer.total,
      restock: { packages: 0, stocked: true },
    })

    // The host takes a can back out, the guest adds matting powder: both count.
    host.sendPanel({ kind: 'cartChange', step, product: 'emptyCans', pack: 0, delta: -1 })
    await pair.run(100)
    guest.sendPanel({ kind: 'cartChange', step, product: 'powder', pack: 0, delta: 1 })
    await pair.run(200)
    const cans = restocked.find((l) => l.product === 'emptyCans')!.count
    const powder = restocked.find((l) => l.product === 'powder')!.count
    expect(host.state.day.cart.find((l) => l.product === 'emptyCans')?.count).toBe(cans - 1)
    expect(host.state.day.cart.find((l) => l.product === 'powder')?.count).toBe(powder + 1)
    const cart = host.state.day.cart
    const total = cartTotal(cart)

    for (const game of [host, guest])
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    await pair.run(200)
    expect(host.confirmDay()).toBeNull()
    await pair.run(300)
    const state = host.state
    expect(state.day).toMatchObject({ number: 2, phase: 'beforeOpening', cart: [] })
    expect(state.cash).toBe(start.cash - total)
    expect(state.stock).toEqual(projectedStock(start.stock, cart))
    expect(guest.latestState().stock).toEqual(state.stock)
    expect(ok(restockCart(start, 'p2', step)).day.cart).toEqual(restocked)
  })
})
