// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeSnapshotState } from '@/src/net'
import { CONFIG, createGame, type Config, type GameState } from '@/src/sim'
import { netGamePair } from './netGameHelpers'

/*
 * 3.6 in networked play: the unlocks and the day's new ones reach the guest in snapshots, and the
 * guest can put the supplier credit in the shared cart; the host's confirm takes it once, and the
 * guest sees what's owed.
 */

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

const BROKE: Config = { ...CONFIG, debug: { ...CONFIG.debug, startBroke: true } }

describe('progression and credit in snapshots', () => {
  it('uses protocol 20 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(20)
  })

  it('carry the unlocks, the new ones, the credit in the cart and what is owed', () => {
    const dev: Config = { ...BROKE, debug: { ...BROKE.debug, startDay: 5 } }
    const base = createGame(3, dev)
    const state: GameState = {
      ...base,
      creditOwed: 12,
      day: { ...base.day, cart: [{ product: 'credit', pack: 0, count: 1 }] },
    }
    const { layout, ...rest } = state
    expect(rest.day.newUnlocks).toEqual(['early', 'eggshell', 'red', 'twoCans', 'storageMachines'])
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const twice = {
      ...rest,
      day: { ...rest.day, cart: [{ product: 'credit', pack: 0, count: 2 }] },
    }
    expect(decodeSnapshotState(json(twice), layout)).toBeNull()
    const pack1 = {
      ...rest,
      day: { ...rest.day, cart: [{ product: 'credit', pack: 1, count: 1 }] },
    }
    expect(decodeSnapshotState(json(pack1), layout)).toBeNull()
  })
})

describe('supplier credit in networked play', () => {
  it('the guest takes it, the host confirms once, and the guest sees it delivered', async () => {
    const pair = await netGamePair({ initialState: createGame(6, BROKE), config: BROKE })
    await pair.run(200)
    const guest = pair.guest
    const step = { day: 1, step: 'open' as const }
    expect(guest.getHud().day.shop?.credit).toMatchObject({ addProblem: null, amount: 70 })

    guest.sendPanel({ kind: 'cartChange', step, product: 'credit', pack: 0, delta: 1 })
    // A second press (from either) is refused: one kit.
    pair.host.sendPanel({ kind: 'cartChange', step, product: 'credit', pack: 0, delta: 1 })
    await pair.run(200)
    expect(pair.host.state.day.cart).toEqual([{ product: 'credit', pack: 0, count: 1 }])
    expect(guest.getHud().day.shop?.credit.inCart).toBe(true)

    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    }
    await pair.run(200)
    expect(pair.host.confirmDay()).toBeNull()
    expect(pair.host.confirmDay()).not.toBeNull()
    await pair.run(200)
    const state = pair.host.state
    expect(state.creditOwed).toBe(84)
    expect(state.stats.creditTaken).toBe(70)
    expect(state.cash).toBe(0)
    expect(state.stock.emptyCans).toBe(5)
    // The guest sees the kit delivered and the credit taken (the shop is closed: counting down).
    expect(guest.latestState().stock.emptyCans).toBe(5)
    expect(guest.getHud().day.totals).toMatchObject({ creditTaken: 70, spentOnCans: 14 })
  })
})
