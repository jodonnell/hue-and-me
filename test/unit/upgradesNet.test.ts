// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeSnapshotState } from '@/src/net'
import { CONFIG, createGame, noUpgrades, upgradePack, type GameState } from '@/src/sim'
import { netGamePair } from './netGameHelpers'

/*
 * 6.9: store upgrades in networked play: owned upgrades travel in snapshots (and set the limits
 * the guest checks the front against), a guest's purchase goes through the cart and the host's
 * confirm once, and the guest predicts its walking at the upgraded speed.
 */

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

/** Day 3's results with plenty of cash. */
function atResults(): GameState {
  const base = createGame(5)
  return {
    ...base,
    cash: 2000,
    day: { ...base.day, number: 3, phase: 'results', ticksLeft: null, cart: [] },
  }
}

describe('store upgrades in snapshots', () => {
  it('uses protocol 32 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(32)
  })

  it('carry the upgrades, check the front against the limits they give, refuse bad ones', () => {
    const base = createGame(5)
    const upgraded: GameState = {
      ...base,
      upgrades: { ...noUpgrades(), canSupply: 2 },
      front: { ...base.front, emptyCans: 10 },
    }
    const { layout, ...rest } = upgraded
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    // Ten cans up front without the upgrade is more than the can supply holds.
    expect(decodeSnapshotState(json({ ...rest, upgrades: noUpgrades() }), layout)).toBeNull()
    for (const bad of [undefined, null, { canSupply: -1 }, { canSupply: 'x' }]) {
      expect(decodeSnapshotState(json({ ...rest, upgrades: bad }), layout)).toBeNull()
    }
    // An upgrade tier in the cart.
    const pack = upgradePack('shoes', 0)
    const carted = {
      ...rest,
      day: {
        ...rest.day,
        phase: 'results',
        ticksLeft: null,
        cart: [{ product: 'upgrade', pack, count: 1 }],
      },
    }
    expect(decodeSnapshotState(json(carted), layout)?.day.cart).toEqual([
      { product: 'upgrade', pack, count: 1 },
    ])
    const unknown = {
      ...carted,
      day: { ...carted.day, cart: [{ product: 'upgrade', pack: 999, count: 1 }] },
    }
    expect(decodeSnapshotState(json(unknown), layout)).toBeNull()
  })
})

describe('buying an upgrade in networked play', () => {
  it("takes the guest's tier once, and the guest then walks as fast as the host says", async () => {
    // With some delay, so the guest's own moves are predicted before the host's word comes back.
    const pair = await netGamePair({
      initialState: atResults(),
      config: CONFIG,
      conditions: { latencyMs: 120 },
    })
    await pair.run(600)
    const guest = pair.guest
    const step = { day: 3, step: 'next' as const }
    const pack = upgradePack('shoes', 0)
    const cost = CONFIG.upgrades.find((l) => l.id === 'shoes')?.tiers[0].cost ?? 0
    guest.sendPanel({ kind: 'cartChange', step, product: 'upgrade', pack, delta: 1 })
    // A second add of the same tier is refused (it's in the cart).
    guest.sendPanel({ kind: 'cartChange', step, product: 'upgrade', pack, delta: 1 })
    await pair.run(600)
    expect(pair.host.state.day.cart).toEqual([{ product: 'upgrade', pack, count: 1 }])
    const line = guest.getHud().day.shop?.storeUpgrades.find((u) => u.id === 'shoes')
    expect(line).toMatchObject({ owned: 0, inCart: 1, lastInCart: pack })
    expect(line?.next?.tier).toBe(1)

    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    }
    await pair.run(600)
    expect(pair.host.confirmDay()).toBeNull()
    expect(pair.host.confirmDay()).not.toBeNull()
    await pair.run(600)
    expect(pair.host.state.upgrades.shoes).toBe(1)
    expect(pair.host.state.cash).toBe(2000 - cost)
    expect(pair.host.state.stats.spentOnEquipment).toBe(cost)
    expect(guest.latestState().upgrades.shoes).toBe(1)
    expect(guest.getHud().cash).toBe(2000 - cost)

    // Before opening, the guest walks west: it predicts 220 units a tick, as the host moves it.
    const xs: number[] = []
    pair.guestKeys.walk(-1, 0)
    for (let i = 0; i < 6; i++) {
      await pair.run(50)
      xs.push(guest.latestState().players.find((p) => p.id === 'p2')?.x ?? 0)
    }
    pair.guestKeys.walk(0, 0)
    const steps = xs.slice(1).map((x, i) => xs[i] - x)
    expect(
      steps.every((d) => d === 220),
      steps.join()
    ).toBe(true)
    await pair.run(1000)
    const host = pair.host.state.players.find((p) => p.id === 'p2')
    const predicted = guest.latestState().players.find((p) => p.id === 'p2')
    expect(predicted?.x).toBe(host?.x)
  })
})
