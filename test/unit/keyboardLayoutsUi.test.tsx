import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  DEFAULT_KEY_BINDINGS,
  KEYBOARD_LAYOUTS,
  createKeyLayoutDetector,
  createKeyboardInput,
  createSettingsStore,
  selectPlayerHud,
  type KeyLayoutDetector,
  type KeyLayoutMap,
  type MixerPanelHud,
  type PlayerHud,
  type SettingsStore,
} from '@/src/session'
import { createGame, toOunces } from '@/src/sim'
import { MovementKeys } from '@/src/ui/MovementKeys'
import { PlayerHudPanel } from '@/src/ui/PlayerHudPanel'
import { movementKeyGroups } from '@/src/ui/prompts'
import { ProductionPanels } from '@/src/ui/ProductionPanels'
import { SettingsScreen } from '@/src/ui/SettingsScreen'
import { ShortcutHints } from '@/src/ui/ShortcutHints'
import { KeyLayoutDetectorContext, SettingsContext } from '@/src/ui/settingsContext'

/** A detector reporting `layout` (or nothing), switchable later. */
function detectorFor(layout: KeyLayoutMap | null) {
  let current = layout
  const keyboard = {
    getLayoutMap: () =>
      current
        ? Promise.resolve({ forEach: (cb: (v: string, k: string) => void) => current!.forEach(cb) })
        : Promise.reject(new Error('no layout')),
  }
  const detector = createKeyLayoutDetector(keyboard)
  return {
    detector,
    async switchTo(next: KeyLayoutMap) {
      current = next
      await act(() => detector.refresh())
    },
  }
}

const noDetection: KeyLayoutDetector = createKeyLayoutDetector(undefined)

function wrap(
  ui: ReactNode,
  store: SettingsStore = createSettingsStore(null),
  detector: KeyLayoutDetector = noDetection
) {
  const result = render(
    <SettingsContext value={store}>
      <KeyLayoutDetectorContext value={detector}>{ui}</KeyLayoutDetectorContext>
    </SettingsContext>
  )
  return { store, ...result }
}

const press = (code: string) => fireEvent.keyDown(window, { code, cancelable: true })

const layoutSelect = () => screen.getByRole('combobox', { name: 'Keyboard layout' })

describe('Settings with keyboard layouts', () => {
  it('Automatic without detection shows QWERTY labels and says so', () => {
    wrap(<SettingsScreen onBack={() => {}} />)
    expect(layoutSelect()).toHaveValue('auto')
    expect(screen.getByRole('option', { name: /Automatic/ })).toHaveTextContent(
      "Automatic (your browser can't tell: QWERTY)"
    )
    expect(screen.getByRole('button', { name: 'Interact key: E. Change' })).toBeInTheDocument()
    // QWERTY already has its letters in place: no preset to offer.
    expect(screen.queryByRole('button', { name: /Put actions on their letters/ })).toBeNull()
  })

  it('Automatic follows the detected layout', async () => {
    const { detector } = detectorFor(KEYBOARD_LAYOUTS.dvorak)
    await detector.refresh()
    wrap(<SettingsScreen onBack={() => {}} />, createSettingsStore(null), detector)
    expect(screen.getByRole('option', { name: /Automatic/ })).toHaveTextContent(
      'Automatic (Dvorak)'
    )
    expect(screen.getByRole('button', { name: 'Interact key: .. Change' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move down key: O. Change' })).toBeInTheDocument()
  })

  it('re-labels when the detected layout changes', async () => {
    const fake = detectorFor(KEYBOARD_LAYOUTS.qwerty)
    await fake.detector.refresh()
    wrap(<SettingsScreen onBack={() => {}} />, createSettingsStore(null), fake.detector)
    expect(screen.getByRole('button', { name: 'Move up key: W. Change' })).toBeInTheDocument()
    await fake.switchTo(KEYBOARD_LAYOUTS.azerty)
    expect(screen.getByRole('button', { name: 'Move up key: Z. Change' })).toBeInTheDocument()
  })

  it('a chosen layout overrides detection, and is stored', async () => {
    const { detector } = detectorFor(KEYBOARD_LAYOUTS.dvorak)
    await detector.refresh()
    const { store } = wrap(
      <SettingsScreen onBack={() => {}} />,
      createSettingsStore(null),
      detector
    )
    fireEvent.change(layoutSelect(), { target: { value: 'colemak' } })
    expect(store.get().keyboardLayout).toBe('colemak')
    expect(screen.getByRole('button', { name: 'Interact key: F. Change' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move down key: R. Change' })).toBeInTheDocument()
  })

  it('remapping on Dvorak names the key by what Dvorak prints', () => {
    const store = createSettingsStore(null)
    store.update({ keyboardLayout: 'dvorak' })
    wrap(<SettingsScreen onBack={() => {}} />, store)
    fireEvent.click(screen.getByRole('button', { name: 'Interact key: .. Change' }))
    // The key printed E on Dvorak is QWERTY's D position (Move right's).
    press('KeyD')
    expect(store.get().bindings.interact).toEqual(['KeyD', 'Space'])
    expect(store.get().bindings.moveRight).toEqual(['KeyE', 'ArrowRight'])
    expect(screen.getByRole('button', { name: 'Interact key: E. Change' })).toBeInTheDocument()
    expect(
      screen.getAllByRole('status').find((el) => el.classList.contains('settings-message'))
    ).toHaveTextContent('Interact: E. Move right now uses . instead.')
  })

  it('"Put actions on their letters" moves E, Q, F and G only, then hides; Reset controls goes back', () => {
    const store = createSettingsStore(null)
    store.update({ keyboardLayout: 'dvorak' })
    wrap(<SettingsScreen onBack={() => {}} />, store)
    const button = screen.getByRole('button', { name: 'Put actions on their letters (E, Q, F, G)' })
    fireEvent.click(button)
    expect(store.get().bindings.interact).toEqual(['KeyD', 'Space'])
    expect(store.get().bindings.moveUp).toEqual(['KeyW', 'ArrowUp'])
    expect(screen.getByRole('button', { name: 'Interact key: E. Change' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Active orders key: Q. Change' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Quick messages key: G. Change' })
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move up key: ,. Change' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move right key: .. Change' })).toBeInTheDocument()
    expect(
      screen.getAllByRole('status').find((el) => el.classList.contains('settings-message'))
    ).toHaveTextContent(
      'Interact, Active orders, Ping and Quick messages now use the keys printed E, Q, F, G. Move right now uses .'
    )
    // Applied: nothing more to change.
    expect(screen.queryByRole('button', { name: /Put actions on their letters/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reset controls' }))
    expect(store.get().bindings).toEqual(DEFAULT_KEY_BINDINGS)
    expect(screen.getByRole('button', { name: /Put actions on their letters/ })).toBeInTheDocument()
  })
})

const BASE: PlayerHud = selectPlayerHud(createGame(1), 'p1')

const MIXER: MixerPanelHud = {
  kind: 'mixer',
  stationId: 'mixer-1',
  canId: 'can-1',
  sheen: 'matte',
  state: 'baseMixed',
  ounces: toOunces({}),
  water: 100,
  resin: 100,
  scoops: 4,
  scoopSheen: 'matte',
  resinLeft: 800,
  powderLeft: 24,
  resinCapacity: 800,
  powderCapacity: 24,
  resinLow: false,
  powderLow: false,
  ingredients: [
    { id: 'white', available: 3200, capacity: 3200, low: false, inWarehouse: 0 },
    { id: 'yellow', available: 1600, capacity: 3200, low: false, inWarehouse: 0 },
    { id: 'blue', available: 1600, capacity: 3200, low: false, inWarehouse: 0 },
  ],
  pouring: null,
  flow: 0,
  targets: [],
}

function panels(hud: PlayerHud, layout: 'azerty' | 'dvorak' | 'colemak' | 'qwerty') {
  const store = createSettingsStore(null)
  store.update({ keyboardLayout: layout })
  const game = {
    sendPanel: vi.fn(),
    closeSupplyPicker: vi.fn(),
    setPour: vi.fn(),
  }
  wrap(
    <ProductionPanels
      hud={hud}
      game={game}
      input={createKeyboardInput()}
      bindings={DEFAULT_KEY_BINDINGS}
    />,
    store
  )
  return game
}

describe('panels and HUD on other layouts', () => {
  it.each(['qwerty', 'dvorak', 'azerty', 'colemak'] as const)(
    'the mixer panel shows digit keys on %s and takes the number row and number pad',
    (layout) => {
      const game = panels({ ...BASE, mixer: MIXER }, layout)
      expect(screen.getByRole('button', { name: /^White/ })).toHaveTextContent(/^1/)
      expect(screen.getByRole('button', { name: /^Blue/ })).toHaveTextContent(/^3/)
      press('Digit1')
      expect(game.setPour).toHaveBeenLastCalledWith('white')
      press('Numpad2')
      expect(game.setPour).toHaveBeenLastCalledWith('yellow')
      press('Numpad3')
      expect(game.setPour).toHaveBeenLastCalledWith('blue')
      press('Enter')
      expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'mixerTake' })
    }
  )

  it('labels the base station panel’s keys too (8.1)', () => {
    const base: MixerPanelHud = {
      ...MIXER,
      kind: 'base',
      stationId: 'base-station',
      sheen: null,
      state: 'empty',
      water: 0,
      resin: 0,
      scoops: 0,
      scoopSheen: 'highGloss',
      ingredients: [],
    }
    const game = panels({ ...BASE, mixer: base }, 'azerty')
    expect(screen.getByRole('button', { name: /Water/ })).toHaveTextContent(/^1/)
    expect(screen.getByRole('button', { name: /Resin/ })).toHaveTextContent(/^2/)
    expect(screen.getByRole('button', { name: /Matting powder/ })).toHaveTextContent(/^3/)
    press('Numpad2')
    expect(game.setPour).toHaveBeenLastCalledWith('resin')
    press('Digit3')
    expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'baseScoop' })
  })

  it('the HUD prompt and shortcut hints use the layout', () => {
    const store = createSettingsStore(null)
    store.update({ keyboardLayout: 'dvorak' })
    const hud: PlayerHud = {
      ...BASE,
      focus: {
        stationId: 'can-supply',
        stationType: 'canSupply',
        slot: null,
        action: 'takeCan',
        reason: null,
      },
    }
    wrap(
      <>
        <PlayerHudPanel name="You" hud={hud} bindings={DEFAULT_KEY_BINDINGS} />
        <ShortcutHints bindings={DEFAULT_KEY_BINDINGS} active={false} />
      </>,
      store
    )
    expect(screen.getByLabelText('Player status')).toHaveTextContent('. Take an empty can')
    expect(screen.getByRole('button', { name: /Active orders/ })).toHaveTextContent("'")
    expect(screen.getByRole('button', { name: /Ping/ })).toHaveTextContent('U')
  })
})

describe('movement keys in help text', () => {
  it('puts each set of keys in its own keycap, with "or" outside them', () => {
    const groups = movementKeyGroups(DEFAULT_KEY_BINDINGS, KEYBOARD_LAYOUTS.dvorak)
    expect(groups).toEqual([', A O E', '↑ ← ↓ →'])
    const { container } = render(
      <p>
        <MovementKeys groups={groups} />
      </p>
    )
    expect([...container.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(groups)
    expect(container).toHaveTextContent(', A O E or ↑ ← ↓ →')
    expect(movementKeyGroups({ ...DEFAULT_KEY_BINDINGS, moveDown: ['KeyS'] })).toEqual([
      'W/↑ A/← S D/→',
    ])
  })
})
