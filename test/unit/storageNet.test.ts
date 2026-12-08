import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage, decodeLayout, decodeSnapshotState } from '@/src/net'
import {
  CONFIG,
  createGame,
  finishedCanContents,
  shelfCapacity,
  withShelfCapacity,
  type Can,
  type CanLocation,
  type GameState,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'

/*
 * 3.5 in networked play: a shelf upgrade from the guest's cart, built once on the host's confirm
 * and drawn by the guest from the layout it's sent; snapshots and guest input with upgraded
 * shelves checked without throwing.
 */

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>
const slot = (stationId: string, n: number): CanLocation => ({ kind: 'slot', stationId, slot: n })
const can = (id: string, location: CanLocation): Can => ({
  id,
  ...finishedCanContents('BLU-02', 'matte'),
  location,
  assignment: null,
})

/** The first two shelf upgrades' price (to 4, then 8 cans). */
const UPGRADES_TO_8 = CONFIG.storageUpgrades[0].cost + CONFIG.storageUpgrades[1].cost

function atResults(cash = 2000): GameState {
  const base = createGame(5)
  return {
    ...base,
    cash,
    cans: [can('can-1', slot('shelf-1', 1))],
    nextCanId: 2,
    day: { ...base.day, phase: 'results', ticksLeft: null },
  }
}

describe('shelf upgrades in snapshots and input', () => {
  it('uses protocol 19 or later (shelf upgrades)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(19)
  })

  it('carry an upgraded shelf and its cans, and refuse a shelf no upgrade gives', () => {
    const base = atResults()
    const { layout, ...rest } = {
      ...base,
      layout: withShelfCapacity(base.layout, 16),
      cans: [can('can-1', slot('shelf-3', 3))],
      day: { ...base.day, cart: [{ product: 'shelf' as const, pack: 3, count: 1 }] },
    }
    const sentLayout = decodeLayout(json(layout))
    expect(sentLayout).toEqual(layout)
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    // Against the starting layout, shelf-3 doesn't exist.
    expect(decodeSnapshotState(json(rest), base.layout)).toBeNull()

    const odd = {
      ...layout,
      stations: layout.stations.map((s) => (s.id === 'shelf-3' ? { ...s, slots: 3 } : s)),
    }
    const broken: [unknown, GameState['layout']][] = [
      // 15 slots: no upgrade gives that.
      [rest, odd],
      // An upgrade bought twice, or one that doesn't exist.
      [{ ...rest, day: { ...rest.day, cart: [{ product: 'shelf', pack: 3, count: 2 }] } }, layout],
      [{ ...rest, day: { ...rest.day, cart: [{ product: 'shelf', pack: 4, count: 1 }] } }, layout],
      [
        { ...rest, day: { ...rest.day, cart: [{ product: 'shelves', pack: 0, count: 1 }] } },
        layout,
      ],
    ]
    for (const [value, against] of broken) {
      expect(() => decodeSnapshotState(json(value), against)).not.toThrow()
      expect(decodeSnapshotState(json(value), against), JSON.stringify(value)).toBeNull()
    }
  })

  it('takes a shelf upgrade from the guest, and refuses malformed ones', () => {
    const decode = (cart: unknown) =>
      decodeGuestMessage(
        JSON.stringify({
          t: 'input',
          input: { seq: 1, moveX: 0, moveY: 0, action: 'cartChange', seenFocus: null, cart },
        })
      )
    const cart = { step: { day: 2, step: 'next' }, product: 'shelf', pack: 3, delta: 1 }
    expect(decode(cart)).toMatchObject({ input: { action: 'cartChange', cart } })
    for (const bad of [
      { ...cart, product: 'shelves' },
      { ...cart, pack: CONFIG.storageUpgrades.length },
      { ...cart, pack: -1 },
      { ...cart, delta: 0 },
    ]) {
      expect(decode(bad), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe('shelf upgrades in networked play', () => {
  it("builds the guest's upgrade once on the host's confirm, and the guest draws it", async () => {
    const pair = await netGamePair({ initialState: atResults(), config: CONFIG })
    await pair.run(200)
    const guest = pair.guest
    const step = { day: 1, step: 'next' as const }
    guest.sendPanel({ kind: 'cartChange', step, product: 'shelf', pack: 0, delta: 1 })
    await pair.run(200)
    guest.sendPanel({ kind: 'cartChange', step, product: 'shelf', pack: 1, delta: 1 })
    // Skipping one is refused by the host.
    pair.host.sendPanel({ kind: 'cartChange', step, product: 'shelf', pack: 3, delta: 1 })
    await pair.run(200)
    expect(pair.host.state.day.cart).toEqual([
      { product: 'shelf', pack: 0, count: 1 },
      { product: 'shelf', pack: 1, count: 1 },
    ])
    expect(guest.getHud().day.shop).toMatchObject({
      total: UPGRADES_TO_8,
      shelfCapacity: 2,
      projectedShelfCapacity: 8,
    })

    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    }
    await pair.run(200)
    expect(pair.host.confirmDay()).toBeNull()
    expect(pair.host.confirmDay()).toBe('Both players must be ready.')
    await pair.run(300)
    const state = pair.host.state
    expect(state.day.number).toBe(2)
    expect(state.cash).toBe(2000 - UPGRADES_TO_8)
    expect(state.stats.spentOnStorage).toBe(UPGRADES_TO_8)
    expect(shelfCapacity(state.layout)).toBe(8)
    // The shelf's can kept its slot.
    expect(state.cans.map((c) => c.location)).toEqual([slot('shelf-1', 1)])
    // The guest gets the new layout and draws from it.
    expect(shelfCapacity(guest.getFrame().current.layout)).toBe(8)
    expect(guest.getHud().day.shop).toMatchObject({ shelfCapacity: 8, projectedShelfCapacity: 8 })
    expect(guest.getHud().cash).toBe(2000 - UPGRADES_TO_8)
  })

  it('takes a snapshot at the same tick as the last, layout and state (a confirm between ticks)', async () => {
    const pair = await netGamePair({ initialState: atResults(), config: CONFIG })
    await pair.run(200)
    const guest = pair.guest
    const { layout, ...state } = pair.host.state
    const bigger = withShelfCapacity(layout, 8, CONFIG)
    // The host sends the layout only once: a snapshot at the tick the guest already has.
    const tick = guest.getFrame().current.tick
    guest.receive({ ack: 0, layout: bigger, state: { ...state, tick, cash: 123 } })
    expect(shelfCapacity(guest.layout)).toBe(8)
    // Its state is taken too, not only its layout.
    expect(guest.getHud().cash).toBe(123)
    expect(shelfCapacity(guest.getFrame().current.layout)).toBe(8)
    // Later snapshots carry no layout; the guest keeps drawing the bigger shelf.
    await pair.run(200)
    expect(shelfCapacity(guest.getFrame().current.layout)).toBe(8)
  })
})
