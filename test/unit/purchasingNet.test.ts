// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage, decodeSnapshotState } from '@/src/net'
import { CONFIG, createGame, packPrice, type GameState } from '@/src/sim'
import { netGamePair } from './netGameHelpers'

/*
 * 3.4 in networked play: the guest's cart changes go through its input (validated by the host),
 * the cart reaches the guest in snapshots, refusals change nothing, and the host's confirm buys
 * the cart once, with the supplies and cash the guest then sees.
 */

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

/** Day 1's results with a cart of 4 empty cans and 32 oz of White. */
function atResults(): GameState {
  const base = createGame(5)
  return {
    ...base,
    // 216 oz of White in the warehouse (5.10: its room, 256 oz, from day 1).
    stock: { ...base.stock, ounces: { ...base.stock.ounces, white: 21_600 } },
    day: {
      ...base.day,
      phase: 'results',
      ticksLeft: null,
      cart: [
        { product: 'emptyCans', pack: 0, count: 4 },
        { product: 'white', pack: 0, count: 2 },
      ],
    },
  }
}

describe('the cart in snapshots', () => {
  it('uses protocol 18 or later (the shared cart)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(18)
  })

  it('carries the cart, and refuses broken carts without throwing', () => {
    const { layout, ...rest } = atResults()
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const line = { product: 'white', pack: 0, count: 1 }
    const broken: unknown[] = [
      { ...rest, day: { ...rest.day, cart: undefined } },
      { ...rest, day: { ...rest.day, cart: {} } },
      // Unknown product, package size or count.
      { ...rest, day: { ...rest.day, cart: [{ ...line, product: 'gold' }] } },
      // Each supply comes in one package, `pack` 0.
      { ...rest, day: { ...rest.day, cart: [{ ...line, pack: 1 }] } },
      { ...rest, day: { ...rest.day, cart: [{ ...line, pack: '0' }] } },
      { ...rest, day: { ...rest.day, cart: [{ ...line, count: 0 }] } },
      {
        ...rest,
        day: { ...rest.day, cart: [{ ...line, count: CONFIG.purchasing.maxPacksPerLine + 1 }] },
      },
      // Repeated or out of shop order.
      { ...rest, day: { ...rest.day, cart: [line, line] } },
      { ...rest, day: { ...rest.day, cart: [...rest.day.cart].reverse() } },
      // Only while waiting for ready marks.
      { ...rest, day: { ...rest.day, phase: 'open', ticksLeft: 100 } },
      { ...rest, day: { ...rest.day, phase: 'beforeOpening', ticksLeft: 20 } },
      { ...rest, day: { ...rest.day, cart: [null] } },
    ]
    for (const value of broken) {
      expect(() => decodeSnapshotState(json(value), layout)).not.toThrow()
      expect(decodeSnapshotState(json(value), layout), JSON.stringify(value)).toBeNull()
    }
  })
})

describe('cart changes from the guest', () => {
  const decode = (input: Record<string, unknown>) =>
    decodeGuestMessage(
      JSON.stringify({
        t: 'input',
        input: { seq: 1, moveX: 0, moveY: 0, action: 'cartChange', seenFocus: null, ...input },
      })
    )
  const cart = { step: { day: 2, step: 'next' }, product: 'powder', pack: 0, delta: -1 }

  it('carry the step, the product, the package size and how many', () => {
    expect(decode({ cart })).toEqual({
      t: 'input',
      input: { seq: 1, moveX: 0, moveY: 0, action: 'cartChange', seenFocus: null, cart },
    })
  })

  it('are refused when malformed', () => {
    for (const bad of [
      {},
      { cart: { ...cart, step: undefined } },
      { cart: { ...cart, step: { day: 100_001, step: 'next' } } },
      { cart: { ...cart, product: 'paint' } },
      { cart: { ...cart, pack: -1 } },
      { cart: { ...cart, pack: 0.5 } },
      { cart: { ...cart, pack: 1 } },
      { cart: { ...cart, delta: 0 } },
      { cart: { ...cart, delta: CONFIG.purchasing.maxPacksPerLine + 1 } },
      { cart: { ...cart, delta: '1' } },
      { cart: [cart.step, cart.product, cart.pack, cart.delta] },
      { cart, seenFocus: { action: 'takeCan' } },
    ]) {
      expect(decode(bad), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe('the shop in networked play', () => {
  it("takes both players' changes, refuses what can't be bought, and buys once", async () => {
    const pair = await netGamePair({ initialState: atResults(), config: CONFIG })
    await pair.run(200)
    const guest = pair.guest
    const step = { day: 1, step: 'next' as const }
    expect(guest.getHud().day.shop).toMatchObject({ step, packages: 6, total: 12 + 15 })

    // Both ready; the guest adds 16 oz more White: 216 + 32 + 16 = 264 oz is over 256, refused.
    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    }
    await pair.run(200)
    guest.sendPanel({ kind: 'cartChange', step, product: 'white', pack: 0, delta: 1 })
    await pair.run(200)
    expect(pair.host.state.day.ready).toEqual(['p1', 'p2'])
    expect(pair.host.state.day.cart).toEqual(atResults().day.cart)
    expect(guest.getHud().day.shop?.products.find((p) => p.id === 'white')?.addProblem).toBe(
      'No room: the store keeps 256 oz of White.'
    )

    // The guest adds matting powder and the host Blue: both ready marks clear.
    guest.sendPanel({ kind: 'cartChange', step, product: 'powder', pack: 0, delta: 2 })
    pair.host.sendPanel({ kind: 'cartChange', step, product: 'blue', pack: 0, delta: 2 })
    await pair.run(200)
    expect(pair.host.state.day).toMatchObject({
      ready: [],
      cart: [
        { product: 'emptyCans', pack: 0, count: 4 },
        { product: 'powder', pack: 0, count: 2 },
        { product: 'white', pack: 0, count: 2 },
        { product: 'blue', pack: 0, count: 2 },
      ],
    })
    // 16 scoops of powder and 32 oz each of White and Blue get 5% off.
    const total = 12 + 15 + 15 + 30
    expect(guest.getHud().day.shop).toMatchObject({
      total,
      cashAfter: CONFIG.pricing.startingCash - total,
    })
    expect(pair.host.confirmDay()).toBe('Both players must be ready.')

    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    }
    await pair.run(200)
    expect(pair.host.confirmDay()).toBeNull()
    // A second confirm does nothing more, and a late change for day 1 is ignored on day 2.
    expect(pair.host.confirmDay()).toBe('Both players must be ready.')
    guest.sendPanel({ kind: 'cartChange', step, product: 'blue', pack: 0, delta: 1 })
    await pair.run(300)
    const state = pair.host.state
    expect(state.day).toMatchObject({ number: 2, phase: 'beforeOpening', cart: [] })
    expect(state.cash).toBe(CONFIG.pricing.startingCash - total)
    expect(state.stats).toMatchObject({
      spentOnCans: 12,
      spentOnBase: 15,
      spentOnIngredients: 45,
    })
    // Into the warehouse; the front is as it was.
    const start = atResults().stock
    expect(state.front).toEqual(atResults().front)
    expect(state.stock).toEqual({
      emptyCans: start.emptyCans + 4,
      resin: start.resin,
      powder: start.powder + 16,
      ounces: { ...start.ounces, white: start.ounces.white + 3200, blue: start.ounces.blue + 3200 },
    })
    // The guest sees the delivery and the cash.
    expect(guest.getHud().cash).toBe(state.cash)
    expect(guest.latestState().stock).toEqual(state.stock)
    expect(guest.getHud().day.shop).toMatchObject({ step: { day: 2, step: 'open' }, packages: 0 })
    expect(packPrice('blue')).toBe(16)
  })
})
