import { render, screen } from '@testing-library/react'
import { DEFAULT_KEY_BINDINGS, type PlayerHud } from '@/src/session'
import {
  dayForecast,
  startingStock,
  startingUnlocks,
  type CanState,
  type FocusAction,
  type Ounces,
  type SheenId,
  type StationType,
} from '@/src/sim'
import { PlayerHudPanel } from '@/src/ui/PlayerHudPanel'
import { describeCan, hudPrompt, keyLabel, movementKeysText, promptText } from '@/src/ui/prompts'

function hud(
  focus: {
    action: FocusAction
    stationType: StationType
  } | null,
  carrying = false
): PlayerHud {
  return {
    playerId: 'p1',
    carrying: carrying
      ? {
          id: 'can-1',
          sheen: null,
          ounces: { ...NO_PAINT },
          state: 'empty',
          count: 1,
          orderNumber: null,
        }
      : null,
    focus: focus && { stationId: 'x', slot: null, reason: null, ...focus },
    mixer: null,
    sheenPicker: null,
    notice: null,
    unlocks: { colors: [], sheens: [] },
    tickets: [],
    cash: 150,
    day: {
      number: 1,
      phase: 'open',
      secondsLeft: 200,
      awaitingReady: false,
      readyFor: null,
      selfReady: false,
      partnerReady: false,
      canConfirm: false,
      forecast: dayForecast(1, startingUnlocks()),
      stats: {
        cansSold: 0,
        sales: 0,
        tips: 0,
        customersServed: 0,
        customersLost: 0,
        materialCost: 0,
        waste: 0,
        walkOutTips: 0,
        spentOnCans: 0,
        spentOnSheens: 0,
        spentOnIngredients: 0,
        spentOnStorage: 0,
        spentOnEquipment: 0,
        creditTaken: 0,
        creditRepaid: 0,
        fulfilmentTicks: 0,
        satisfaction: 0,
        perfectMixes: 0,
        mixBonuses: 0,
      },
      totals: {
        cansSold: 0,
        sales: 0,
        tips: 0,
        customersServed: 0,
        customersLost: 0,
        materialCost: 0,
        waste: 0,
        walkOutTips: 0,
        spentOnCans: 0,
        spentOnSheens: 0,
        spentOnIngredients: 0,
        spentOnStorage: 0,
        spentOnEquipment: 0,
        creditTaken: 0,
        creditRepaid: 0,
        fulfilmentTicks: 0,
        satisfaction: 0,
        perfectMixes: 0,
        mixBonuses: 0,
      },
      stock: startingStock(),
      results: null,
      review: null,
      shop: null,
      newUnlocks: [],
      comingUnlocks: [],
      arrange: null,
      endDay: null,
      forecastNotYet: [],
      today: { revenue: 0, served: 0, lost: 0, satisfactionPercent: null },
    },
    stockWarnings: [],
    storeExpanded: false,
    warehouseUnlocked: false,
    tutorial: null,
  }
}

const NO_PAINT: Ounces = { white: 0, yellow: 0, blue: 0, red: 0, black: 0 }

describe('prompt text', () => {
  it.each([
    ['takeCan', 'canSupply', 'Take an empty can'],
    ['pickUp', 'frontCounter', 'Pick up the can from the front counter'],
    ['place', 'shaker', 'Put in the shaker'],
    ['place', 'mixer', 'Put in the mixer'],
    ['place', 'lidStation', 'Lid it (hold to hammer it shut)'],
    ['pickUp', 'mixer', 'Take the can'],
    ['pickUp', 'shaker', 'Take the can out'],
    ['pickUp', 'lidStation', 'Take the sealed can'],
    ['place', 'shelf', 'Put the can on the shelf'],
    ['place', 'pickupArea', 'Put the can in the pickup area'],
    ['dispose', 'disposalBin', 'Throw the can away'],
    ['confirmDispose', 'disposalBin', 'Press again to confirm: throw the can away'],
    ['handOver', 'pickupArea', 'Hand the customer their paint'],
  ] as const)('%s at %s reads "%s"', (action, type, text) => {
    expect(promptText(action, type)).toBe(text)
  })

  it('names keys briefly', () => {
    expect(keyLabel('KeyE')).toBe('E')
    expect(keyLabel('Digit3')).toBe('3')
    expect(keyLabel('Space')).toBe('Space')
    expect(keyLabel('ArrowUp')).toBe('↑')
  })

  it('lists the movement keys', () => {
    expect(movementKeysText(DEFAULT_KEY_BINDINGS)).toBe('W A S D or ↑ ← ↓ →')
    const mains = {
      ...DEFAULT_KEY_BINDINGS,
      moveUp: ['KeyI'],
      moveDown: ['KeyK'],
      moveLeft: ['KeyJ'],
      moveRight: ['KeyL'],
    }
    expect(movementKeysText(mains)).toBe('I J K L')
    // Only some directions have a second key: each direction's keys, none hidden.
    expect(movementKeysText({ ...mains, moveUp: ['KeyI', 'ArrowUp'] })).toBe('I/↑ J K L')
    expect(movementKeysText({ ...DEFAULT_KEY_BINDINGS, moveDown: ['KeyS'] })).toBe('W/↑ A/← S D/→')
    expect(movementKeysText({ ...mains, moveLeft: [] })).toBe('I (unbound) K L')
  })

  it('describes cans', () => {
    const can = (state: CanState, ounces: Partial<Ounces> = {}, sheen: SheenId | null = 'matte') =>
      describeCan({ state, sheen, ounces: { ...NO_PAINT, ...ounces } })
    expect(can('empty', {}, null)).toBe('Empty can')
    expect(can('empty')).toBe('Empty can (Matte)')
    expect(can('mixing', { white: 210, blue: 34 })).toBe('W2.1 B0.3 (2.4 oz), Matte (mixing)')
    expect(can('mixing', { white: 100, red: 300 }, 'semiGloss')).toBe(
      'Custom mix, Semi-Gloss (mixing)'
    )
    expect(can('hammering', { white: 300, blue: 100 })).toBe(
      'BLU-02 Sky Blue, Matte (part hammered)'
    )
    // Within the sale tolerance: it sells as the color.
    expect(can('finished', { white: 380, blue: 30 }, 'highGloss')).toBe(
      'WHT-01 White, High-Gloss (finished)'
    )
    // Lidded short of any color: a custom mix.
    expect(can('looseLid', { white: 200 })).toBe('Custom mix, Matte (loose lid)')
  })

  it('shows the bound key for the focus command', () => {
    const take = hud({ action: 'takeCan', stationType: 'canSupply' })
    expect(hudPrompt(take, DEFAULT_KEY_BINDINGS)).toEqual({
      key: 'E',
      text: 'Take an empty can',
    })
    const remapped = { ...DEFAULT_KEY_BINDINGS, interact: ['KeyF'] }
    expect(hudPrompt(take, remapped)?.key).toBe('F')
    expect(hudPrompt(hud(null), DEFAULT_KEY_BINDINGS)).toBeNull()
  })
})

describe('PlayerHudPanel', () => {
  it('shows the name, the carried can and the prompt', () => {
    render(
      <PlayerHudPanel
        name="You"
        bindings={DEFAULT_KEY_BINDINGS}
        hud={hud({ action: 'place', stationType: 'frontCounter' }, true)}
      />
    )
    const panel = screen.getByRole('region', { name: 'Player status' })
    expect(panel).toHaveTextContent('You')
    expect(panel).toHaveTextContent('Carrying: Empty can')
    expect(panel).toHaveTextContent('E Put the can on the front counter')
  })

  it('shows empty hands and no prompt', () => {
    render(<PlayerHudPanel name="You" bindings={DEFAULT_KEY_BINDINGS} hud={hud(null)} />)
    expect(screen.getByText('Hands free')).toBeInTheDocument()
    expect(screen.getByText('Nothing to do here')).toBeInTheDocument()
  })
})

describe('production prompts', () => {
  it('names the sheen and mixer actions', () => {
    expect(promptText('chooseSheen', 'sheenSupply')).toBe('Choose a sheen')
    expect(promptText('openMixer', 'mixer')).toBe('Open the mixer panel')
  })

  it('shows why nothing can be done, with no key, and one prompt at the mixer', () => {
    const base = hud(null)
    const out: PlayerHud = {
      ...base,
      focus: {
        stationId: 'can-supply',
        stationType: 'canSupply',
        slot: null,
        action: 'unavailable',
        reason: 'Out of empty cans.',
      },
    }
    expect(hudPrompt(out, DEFAULT_KEY_BINDINGS)).toEqual({ key: null, text: 'Out of empty cans.' })
    const mixer: PlayerHud = {
      ...base,
      focus: { ...out.focus!, stationType: 'mixer', action: 'pickUp', reason: null },
    }
    expect(hudPrompt(mixer, DEFAULT_KEY_BINDINGS)).toEqual({ key: 'E', text: 'Take the can' })
    render(<PlayerHudPanel name="Rosa" hud={mixer} bindings={DEFAULT_KEY_BINDINGS} />)
    const prompt = screen.getByRole('region', { name: 'Player status' })
    expect(prompt).toHaveTextContent('E Take the can')
    expect(prompt).not.toHaveTextContent('Space')
  })
})
