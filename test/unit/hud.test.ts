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
      // 5.10: the front takes 8 oz of each from the starting stock, which keeps 16 in the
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
          { ...mixedBaseContents('matte'), ounces: { ...ZERO, white: 50 }, state: 'mixing' }
        ),
      ]),
      'p1'
    )
    expect(hud.carrying).toEqual({
      id: 'can-4',
      sheen: 'matte',
      ounces: { white: 50, yellow: 0, blue: 0, red: 0, black: 0 },
      water: 100,
      resin: 100,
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
