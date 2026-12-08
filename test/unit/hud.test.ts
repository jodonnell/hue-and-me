import { playerHudEqual, selectPlayerHud, type PlayerHud } from '@/src/session/hud'
import { startingStock } from '@/src/sim/cans'
import { startingUnlocks } from '@/src/sim/unlocks'
import { CONFIG } from '@/src/sim/config'
import { zeroStats } from '@/src/sim/ledger'
import { dayForecast } from '@/src/sim/purchasing'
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
      sheenPicker: null,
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
        forecast: dayForecast(1, startingUnlocks(CONFIG)),
        forecastNotYet: [],
        stats: zeroStats(),
        today: { revenue: 0, served: 0, lost: 0, satisfactionPercent: null },
        totals: zeroStats(),
        stock: startingStock(CONFIG),
        results: null,
        review: null,
        shop: null,
        newUnlocks: [],
        // Everything but the starting set is still to come (5.6: notices aren't unlocks).
        comingUnlocks: CONFIG.unlocks
          .slice(1)
          .filter((rule) => !rule.notice)
          .map((rule) => rule.id),
        arrange: null,
        endDay: null,
      },
      stockWarnings: [],
      storeExpanded: false,
      warehouseUnlocked: false,
      tutorial: null,
    })
  })

  it('shows the carried can and why the shaker refuses it', () => {
    const hud = selectPlayerHud(
      game({ x: 7500, y: 2400 }, [
        testCan('can-4', { kind: 'player', playerId: 'p1' }, { sheen: 'matte' }),
      ]),
      'p1'
    )
    expect(hud.carrying).toEqual({
      id: 'can-4',
      sheen: 'matte',
      ounces: { white: 0, yellow: 0, blue: 0, red: 0, black: 0 },
      state: 'empty',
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
