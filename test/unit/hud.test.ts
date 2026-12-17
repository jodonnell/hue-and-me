// @vitest-environment node
import { playerHudEqual, selectPlayerHud, shareHud, type PlayerHud } from '@/src/session/hud'
import { startingUnlocks } from '@/src/sim/unlocks'
import { mixedBaseContents } from '@/src/sim/cans'
import { CONFIG } from '@/src/sim/config'
import { zeroStats } from '@/src/sim/ledger'
import type { GameState } from '@/src/sim/types'
import { gameWithPlayers, testCan } from './simHelpers'

const ZERO = { white: 0, yellow: 0, blue: 0, red: 0, black: 0 }

function game(p1: { x: number; y: number }, cans: GameState['cans'] = []): GameState {
  return { ...gameWithPlayers(CONFIG, { p1, p2: { x: 11500, y: 4500 } }), cans }
}

describe('selectPlayerHud', () => {
  it('describes the focus with its station type', () => {
    expect(selectPlayerHud(game({ x: 1500, y: 2400 }), 'p1')).toEqual({
      playerId: 'p1',
      carrying: null,
      carryingSupply: null,
      focus: {
        stationId: 'can-supply',
        stationType: 'canSupply',
        machine: null,
        slot: null,
        action: 'takeCan',
        reason: null,
        detail: null,
      },
      mixer: null,
      supplyPicker: null,
      notice: null,
      unlocks: { colors: startingUnlocks(CONFIG).colors, sheens: ['matte', 'semiGloss'] },
      tickets: [],
      cash: 150,
      day: {
        number: 1,
        phase: 'open',
        secondsLeft: 50_000,
        dayProgress: 0,
        awaitingReady: false,
        readyFor: null,
        selfReady: false,
        partnerReady: false,
        canConfirm: false,
        stats: zeroStats(),
        today: { revenue: 0, served: 0, lost: 0, satisfactionPercent: null },
        totals: zeroStats(),
        results: null,
        review: null,
        shop: null,
        newUnlocks: [],
        arrange: null,
        endDay: null,
      },
      // 5.10: the front takes 16 oz of each from the starting stock, which keeps 32 in the
      // warehouse.
      stockWarnings: [],
      frontWarnings: [],
      storeExpanded: false,
      tutorial: null,
    })
  })

  it('shows the carried can and why the shaker refuses it', () => {
    const hud = selectPlayerHud(
      game({ x: 7500, y: 2400 }, [
        testCan(
          'can-4',
          { kind: 'player', playerId: 'p1' },
          { ...mixedBaseContents('matte'), ounces: { ...ZERO, white: 100 }, state: 'mixing' }
        ),
      ]),
      'p1'
    )
    expect(hud.carrying).toEqual({
      id: 'can-4',
      sheen: 'matte',
      ounces: { white: 100, yellow: 0, blue: 0, red: 0, black: 0 },
      water: 200,
      resin: 200,
      state: 'mixing',
      count: 1,
      orderNumber: null,
    })
    expect(hud.focus).toMatchObject({
      stationType: 'shaker',
      action: 'unavailable',
      reason: 'Seal the can first.',
    })
  })

  it('has no focus with nothing in reach', () => {
    expect(selectPlayerHud(game({ x: 5500, y: 4000 }), 'p1').focus).toBeNull()
  })
})

describe('playerHudEqual', () => {
  const base: PlayerHud = selectPlayerHud(game({ x: 1500, y: 2400 }), 'p1')

  it('compares by value', () => {
    expect(playerHudEqual(base, structuredClone(base))).toBe(true)
    expect(playerHudEqual(base, { ...base, focus: null })).toBe(false)
    expect(playerHudEqual(base, { ...base, playerId: 'p2' })).toBe(false)
    const can = {
      id: 'can-1',
      sheen: null,
      ounces: { ...ZERO },
      water: 0,
      resin: 0,
      state: 'empty',
      count: 1,
      orderNumber: null,
    } as const
    const carrying: PlayerHud = { ...base, carrying: can }
    expect(playerHudEqual(carrying, structuredClone(carrying))).toBe(true)
    for (const changed of [
      { ...can, id: 'can-2' },
      { ...can, sheen: 'matte' as const },
      { ...can, ounces: { ...ZERO, blue: 1 } },
      { ...can, water: 100 },
      { ...can, resin: 100 },
      { ...can, state: 'mixing' as const },
    ]) {
      expect(playerHudEqual(carrying, { ...carrying, carrying: changed })).toBe(false)
    }
    expect(playerHudEqual(base, { ...base, focus: { ...base.focus!, action: 'pickUp' } })).toBe(
      false
    )
    // Unlocks (for the color book).
    const more = { colors: [...base.unlocks.colors, 'RED-01'], sheens: base.unlocks.sheens }
    expect(playerHudEqual(base, { ...base, unlocks: more })).toBe(false)
    const sheens = {
      colors: base.unlocks.colors,
      sheens: [...base.unlocks.sheens, 'satin' as const],
    }
    expect(playerHudEqual(base, { ...base, unlocks: sheens })).toBe(false)
  })
})

describe('shareHud (5.7)', () => {
  const base: PlayerHud = selectPlayerHud(game({ x: 1500, y: 2400 }), 'p1')
  const ticket = (orderNumber: number, patienceSeconds: number): PlayerHud['tickets'][number] => ({
    orderNumber,
    customerId: `customer-${orderNumber}`,
    items: [
      { color: 'WHT-01', sheen: 'matte', amount: 400, price: 20, status: 'toDo', onShelf: false },
    ],
    total: 20,
    status: 'toDo',
    patienceSeconds,
    patienceTotalSeconds: 90,
    mood: 'happy',
    mine: false,
    partners: false,
  })
  const withTickets: PlayerHud = { ...base, tickets: [ticket(1, 80), ticket(2, 70)] }

  it('keeps the previous value when nothing shown changed', () => {
    expect(shareHud(withTickets, structuredClone(withTickets))).toBe(withTickets)
  })

  it('keeps the unchanged parts, so memoized components skip them', () => {
    const next = structuredClone(withTickets)
    next.tickets[1] = { ...next.tickets[1], patienceSeconds: 69 }
    const shared = shareHud(withTickets, next)
    expect(shared).not.toBe(withTickets)
    expect(shared.tickets).not.toBe(withTickets.tickets)
    expect(shared.tickets[0]).toBe(withTickets.tickets[0])
    expect(shared.tickets[1]).toBe(next.tickets[1])
    expect(shared.day).toBe(withTickets.day)
    expect(shared.unlocks).toBe(withTickets.unlocks)
    expect(shared.focus).toBe(withTickets.focus)
    expect(shared.stockWarnings).toBe(withTickets.stockWarnings)
    expect(playerHudEqual(shared, next)).toBe(true)
  })

  it('keeps the ticket list when only something else changed', () => {
    const next = { ...structuredClone(withTickets), cash: 999 }
    const shared = shareHud(withTickets, next)
    expect(shared.cash).toBe(999)
    expect(shared.tickets).toBe(withTickets.tickets)
  })
})

describe('HUD comparison covers every field', () => {
  const base: PlayerHud = selectPlayerHud(game({ x: 1500, y: 2400 }), 'p1')
  const sample: PlayerHud = {
    ...base,
    carrying: {
      id: 'can-1',
      sheen: 'matte',
      ounces: { ...ZERO, blue: 100 },
      water: 10,
      resin: 20,
      state: 'base',
      count: 2,
      orderNumber: 3,
    },
    carryingSupply: 'emptyCans',
    focus: {
      stationId: 'shaker-1',
      stationType: 'shaker',
      machine: 'shaker',
      slot: 0,
      action: 'place',
      reason: 'Busy.',
      detail: { orderNumber: 3, color: 'WHT-01', cans: 1 },
    },
    mixer: {
      kind: 'mixer',
      stationId: 'mixer-1',
      canId: 'can-1',
      sheen: 'matte',
      state: 'base',
      ounces: { ...ZERO, red: 50 },
      water: 1,
      resin: 2,
      scoops: 3,
      scoopSheen: 'satin',
      resinLeft: 4,
      powderLeft: 5,
      resinCapacity: 6,
      powderCapacity: 7,
      resinLow: true,
      powderLow: false,
      ingredients: [{ id: 'white', available: 1, capacity: 2, low: false, inWarehouse: 3 }],
      pouring: 'white',
      flow: 0.5,
      targets: [
        {
          orderNumber: 3,
          item: 0,
          color: 'WHT-01',
          amount: 400,
          sheen: 'matte',
          matched: false,
          mine: true,
        },
      ],
    },
    supplyPicker: {
      stationId: 'rack-1',
      kind: 'cartridgeRack',
      options: [{ id: 'white', stock: 1, fillsTo: 2 }],
    },
    notice: 'Hello',
    tickets: [
      {
        orderNumber: 3,
        customerId: 'customer-3',
        items: [
          {
            color: 'WHT-01',
            sheen: 'matte',
            amount: 400,
            price: 20,
            status: 'toDo',
            onShelf: true,
          },
        ],
        total: 20,
        status: 'toDo',
        patienceSeconds: 10,
        patienceTotalSeconds: 90,
        mood: 'happy',
        mine: true,
        partners: false,
      },
    ],
  }

  /** Every leaf (a primitive or `null`) of `value`, by path. */
  function leaves(value: unknown, path: (string | number)[] = []): (string | number)[][] {
    if (typeof value !== 'object' || value === null) return [path]
    return Object.entries(value).flatMap(([key, child]) =>
      leaves(child, [...path, Array.isArray(value) ? Number(key) : key])
    )
  }

  /** A copy of `hud` with the value at `path` changed by `change`. */
  function changed(hud: PlayerHud, path: (string | number)[], change: (old: unknown) => unknown) {
    const copy = structuredClone(hud) as unknown as Record<string | number, unknown>
    let parent = copy
    for (const key of path.slice(0, -1)) parent = parent[key] as Record<string | number, unknown>
    const last = path[path.length - 1]
    parent[last] = change(parent[last])
    return copy as unknown as PlayerHud
  }

  it('notices a change to any field, however deep', () => {
    const paths = leaves(sample)
    expect(paths.length).toBeGreaterThan(80)
    for (const path of paths) {
      const next = changed(sample, path, () => Symbol('changed'))
      expect(playerHudEqual(sample, next), path.join('.')).toBe(false)
      expect(shareHud(sample, next), path.join('.')).not.toBe(sample)
    }
  })

  it('notices a field added to any part', () => {
    const objects = leaves(sample)
      .map((path) => path.slice(0, -1))
      .filter((path, i, all) => all.findIndex((p) => p.join('.') === path.join('.')) === i)
    for (const path of objects) {
      const next =
        path.length === 0
          ? ({ ...structuredClone(sample), added: 1 } as PlayerHud)
          : changed(sample, path, (old) =>
              Array.isArray(old) ? [...(old as unknown[]), 1] : { ...(old as object), added: 1 }
            )
      expect(playerHudEqual(sample, next), path.join('.')).toBe(false)
    }
  })
})
