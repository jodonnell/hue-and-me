import { render, screen } from '@testing-library/react'
import {
  CARRIED_STACK_STEP,
  SLOT_GROUP_SPREAD,
  canGroupPlaces,
  groupOffset,
  interpolateCustomers,
  moneyFloats,
} from '@/src/render'
import { DEFAULT_KEY_BINDINGS, selectPlayerHud, type PlayerHud } from '@/src/session'
import {
  CONFIG,
  finishedCanContents,
  secondsToTicks,
  type Can,
  type Customer,
  type GameState,
} from '@/src/sim'
import { DayStats } from '@/src/ui/HudStats'
import { describeCarrying, hudPrompt, promptText } from '@/src/ui/prompts'
import { testCan, openGame } from './simHelpers'

/** The HUD prompt as a list (empty with nothing to do). */
const allPrompts = (...args: Parameters<typeof hudPrompt>) => [hudPrompt(...args)].filter(Boolean)

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

function waiting(number: number, x: number): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(x),
    y: center(8),
    tile: { x, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 1500,
    patienceTotal: 1900,
    ordering: null,
    orderNumber: number,
    waitSpot: { x, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

/** A store where p1 stands at customer #3 (who wants Sky Blue Matte) holding `cans`. */
function atCustomer(cans: Can[]): GameState {
  const game = openGame(1)
  return {
    ...game,
    players: game.players.map((p) =>
      p.id === 'p1' ? { ...p, x: center(4), y: center(8) - 400 } : p
    ),
    cans,
    customers: [waiting(3, 4)],
    orders: [
      {
        number: 3,
        customerId: 'customer-3',
        items: [
          { color: 'BLU-02', sheen: 'matte', amount: 800, status: 'toDo' },
          { color: 'BLU-02', sheen: 'matte', amount: 800, status: 'toDo' },
        ],
        placedTick: 0,
        status: 'open',
        claims: [],
        takenBy: null,
      },
    ],
    nextOrderNumber: 4,
    nextCustomerId: 4,
  }
}

const HELD = { kind: 'player', playerId: 'p1' } as const

describe('delivery prompts', () => {
  it('say what is handed over and to whom', () => {
    const one = selectPlayerHud(
      atCustomer([testCan('can-1', HELD, finishedCanContents('BLU-02', 'matte'))]),
      'p1'
    )
    expect(one.focus).toMatchObject({ stationType: 'customer', action: 'deliver' })
    expect(allPrompts(one, DEFAULT_KEY_BINDINGS)).toEqual([
      { key: 'E', text: 'Give Sky Blue to customer #3' },
    ])
    const bundle = selectPlayerHud(
      atCustomer(
        [0, 1].map((item) => ({
          ...testCan(`can-${item + 1}`, HELD, {
            ...finishedCanContents('BLU-02', 'matte'),
            state: 'ready',
          }),
          assignment: { order: 3, item },
        }))
      ),
      'p1'
    )
    expect(hudPrompt(bundle, DEFAULT_KEY_BINDINGS)?.text).toBe('Give 2 cans to customer #3')
    expect(describeCarrying(bundle.carrying!)).toBe('Bundle for customer #3: 2 cans')
  })

  it('give the reason for wrong paint instead of a key', () => {
    const wrong = selectPlayerHud(
      atCustomer([testCan('can-1', HELD, finishedCanContents('BLU-02', 'semiGloss'))]),
      'p1'
    )
    expect(allPrompts(wrong, DEFAULT_KEY_BINDINGS)).toEqual([
      { key: null, text: 'Wrong sheen: Matte needed.' },
    ])
  })

  it('word the pickup area by order', () => {
    expect(promptText('place', 'pickupArea', { orderNumber: 2, color: 'WHT-01', cans: 1 })).toBe(
      'Set White aside for customer #2'
    )
    expect(promptText('place', 'pickupArea', { orderNumber: 2, color: null, cans: 3 })).toBe(
      "Put customer #2's bundle in the pickup area"
    )
    expect(promptText('pickUp', 'pickupArea', { orderNumber: 2, color: null, cans: 2 })).toBe(
      "Pick up customer #2's bundle"
    )
    expect(promptText('pickUp', 'pickupArea', { orderNumber: null, color: null, cans: 1 })).toBe(
      'Pick up the can from the pickup area'
    )
  })

  it('show the shared cash in the HUD', () => {
    const hud: PlayerHud = { ...selectPlayerHud(openGame(1), 'p1'), cash: 187 }
    render(<DayStats day={hud.day} cash={hud.cash} />)
    expect(screen.getByText('Cash').nextElementSibling).toHaveTextContent('$187')
  })
})

describe('drawing delivery', () => {
  it('spreads a group along its slot and stacks a carried bundle', () => {
    const pickup = { kind: 'slot', stationId: 'pickup-area', slot: 0 } as const
    const cans = [
      testCan('can-1', pickup),
      testCan('can-2', { kind: 'slot', stationId: 'shelf-1', slot: 0 }),
      testCan('can-3', pickup),
    ]
    const places = canGroupPlaces(cans)
    expect(places.get('can-1')).toEqual({ index: 0, count: 2 })
    expect(places.get('can-2')).toEqual({ index: 0, count: 1 })
    expect(places.get('can-3')).toEqual({ index: 1, count: 2 })
    expect(groupOffset({ index: 0, count: 1 }, false)).toEqual({ dx: 0, dy: 0 })
    expect(groupOffset({ index: 0, count: 2 }, false)).toEqual({
      dx: -SLOT_GROUP_SPREAD / 2,
      dy: 0,
    })
    expect(groupOffset({ index: 2, count: 3 }, true)).toEqual({
      dx: 0,
      dy: -2 * CARRIED_STACK_STEP,
    })
  })

  it('floats payments up over their time, stacking those paid together', () => {
    const life = secondsToTicks(CONFIG.delivery.moneyFloatSeconds)
    const state = {
      tick: 11,
      moneyEvents: [
        { id: 1, tick: 10, amount: 26, kind: 'sale' as const, x: 4500, y: 8500 },
        { id: 2, tick: 10, amount: 3, kind: 'tip' as const, x: 4500, y: 8500 },
        { id: 3, tick: 10, amount: 1, kind: 'walkOut' as const, x: 4500, y: 8500 },
      ],
    }
    const floats = moneyFloats(state, 0.5)
    expect(floats.map((f) => [f.text, f.stack, f.x, f.y])).toEqual([
      ['+$26', 0, 4.5, 8.5],
      ['+$3 tip', 1, 4.5, 8.5],
      ['+$1 extra', 2, 4.5, 8.5],
    ])
    expect(floats[0].progress).toBeCloseTo(0.5 / life)
    expect(moneyFloats({ ...state, tick: 10 + life + 1 }, 0)[0].progress).toBe(1)
  })

  it('shows leaving customers happy or angry', () => {
    const game = openGame(1)
    const leaving = (exit: 'happy' | 'angry'): Customer => ({
      ...waiting(1, 4),
      phase: 'leaving',
      waitSpot: null,
      collectSpot: null,
      exit,
      patience: exit === 'happy' ? 100 : 0,
    })
    for (const exit of ['happy', 'angry'] as const) {
      const state = { ...game, customers: [leaving(exit)] }
      expect(interpolateCustomers({ previous: state, current: state, alpha: 1 })[0].mood).toBe(exit)
    }
  })
})
