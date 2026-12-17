import { act, fireEvent, render, screen, within } from '@testing-library/react'
import {
  DEFAULT_KEY_BINDINGS,
  QWERTY_LAYOUT,
  createKeyboardInput,
  createKeyboardTracker,
  createSettingsStore,
  selectPlayerHud,
  type KeyBindings,
  type LobbyView,
  type MixerPanelHud,
  createSignalChannel,
  type NetGame,
  type SettingsStore,
} from '../../src/session'
import { CONFIG, createGame, toOunces } from '../../src/sim'
import { ColorBook } from '../../src/ui/ColorBook'
import { IngredientSymbol } from '../../src/ui/IngredientSymbol'
import OnlineGameScreen from '../../src/ui/OnlineGameScreen'
import { ProductionPanels } from '../../src/ui/ProductionPanels'
import { KeyLayoutDetectorContext, SettingsContext } from '../../src/ui/settingsContext'

vi.mock('../../src/ui/useGameCanvas', () => ({
  useGameCanvas: () => ({ hostRef: { current: null }, error: null }),
}))

const state = createGame(1)
const HUD = selectPlayerHud(state, 'p1')

function makeGame(): NetGame {
  return {
    role: 'host',
    selfId: 'p1',
    input: createKeyboardInput(),
    running: true,
    stop: vi.fn(),
    getFrame: () => ({ previous: state, current: state, alpha: 1 }),
    latestState: () => state,
    getHud: () => HUD,
    subscribe: () => () => {},
    sendPanel: vi.fn(),
    closeSheenPicker: () => {},
    closeSupplyPicker: () => {},
    signals: createSignalChannel({ selfId: 'p1', now: () => 0 }).board,
    sendSignal: () => {},
  }
}

const VIEW: LobbyView = {
  role: 'host',
  phase: 'started',
  roomCode: 'ABC234',
  selfId: 'p1',
  lobby: {
    players: [
      { id: 'p1', name: 'Rosa', apron: 'teal', ready: true },
      { id: 'p2', name: 'Theo', apron: 'orange', ready: true },
    ],
  },
  canStart: false,
  error: null,
  refused: null,
  connectError: null,
  notice: null,
  game: null,
  pause: null,
  link: 'connected',
  campaign: null,
  saved: null,
}

// Labels as on a QWERTY keyboard, whatever jsdom reports.
const onCloseSpy = vi.fn()

const QWERTY_DETECTOR = {
  get: () => QWERTY_LAYOUT,
  subscribe: () => () => {},
  refresh: () => Promise.resolve(),
}

function renderGame(settings: SettingsStore = createSettingsStore(null), view = VIEW) {
  const game = makeGame()
  const handlers = {
    onOpenMenu: vi.fn(),
    onCloseMenu: vi.fn(),
    onSave: () => {},
    onLeave: () => {},
  }
  const ui = (v: LobbyView) => (
    <SettingsContext value={settings}>
      <KeyLayoutDetectorContext value={QWERTY_DETECTOR}>
        <OnlineGameScreen game={game} view={v} {...handlers} />
      </KeyLayoutDetectorContext>
    </SettingsContext>
  )
  const result = render(ui(view))
  return { game, handlers, settings, rerender: (v: LobbyView) => result.rerender(ui(v)) }
}

function press(code: string, init: KeyboardEventInit = {}, target: EventTarget = window) {
  const event = new KeyboardEvent('keydown', { code, cancelable: true, bubbles: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

const book = () => screen.getByRole('complementary', { name: 'Color book' })
const queryBook = () => screen.queryByRole('complementary', { name: 'Color book' })
const search = () => screen.getByRole('searchbox', { name: 'Search by code or name' })
const listed = () =>
  within(book())
    .getAllByRole('listitem')
    .map((item) => item.querySelector('.color-code')?.textContent)

describe('the color book', () => {
  it('opens with Tab (and its hint), with the cursor in the search box, and closes with Tab', () => {
    renderGame()
    expect(queryBook()).toBeNull()
    expect(screen.getByRole('button', { name: 'Tab Recipe book' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(press('Tab').defaultPrevented).toBe(true)
    expect(book()).toBeInTheDocument()
    expect(search()).toHaveFocus()
    expect(screen.queryByText(/coming soon/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Tab Recipe book' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    // Tab in the search box closes it too.
    press('Tab', { key: 'Tab' }, search())
    expect(queryBook()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Tab Recipe book' }))
    expect(book()).toBeInTheDocument()
    fireEvent.click(within(book()).getByRole('button', { name: 'Close (Tab)' }))
    expect(queryBook()).toBeNull()
  })

  it('lists every color with swatch, code, name, parts per ingredient and price', () => {
    renderGame()
    press('Tab')
    expect(listed()).toHaveLength(CONFIG.colors.length)
    const sky = within(book()).getByText('BLU-02').closest('li') as HTMLElement
    expect(sky).toHaveTextContent('BLU-02 Sky Blue')
    // 7.1: recipes are in parts, not ounces.
    expect(sky).toHaveTextContent('3 parts White')
    expect(sky).toHaveTextContent('1 part Blue')
    expect(sky).not.toHaveTextContent(/oz/)
    expect(sky).toHaveTextContent('$26')
    expect(sky.querySelector('.color-swatch')).not.toBeNull()
    expect(sky.querySelectorAll('svg.ingredient-symbol')).toHaveLength(2)
  })

  it('searches by code and by name', () => {
    renderGame()
    press('Tab')
    fireEvent.change(search(), { target: { value: 'blu02' } })
    expect(listed()).toEqual(['BLU-02'])
    fireEvent.change(search(), { target: { value: 'cotton candy' } })
    expect(listed()).toEqual(['PNK-01'])
    fireEvent.change(search(), { target: { value: 'nothing like this' } })
    expect(within(book()).queryAllByRole('listitem')).toHaveLength(0)
    expect(book()).toHaveTextContent('No colors match that search.')
  })

  it('marks locked colors with what unlocks them, after the unlocked ones', () => {
    renderGame()
    press('Tab')
    expect(listed().slice(0, 3)).toEqual(['WHT-01', 'BLU-02', 'YLW-02'])
    const red = within(book()).getByText('RED-01').closest('li') as HTMLElement
    expect(red).toHaveClass('is-locked')
    expect(red).toHaveTextContent('Locked · Unlocks on day 5 once lifetime sales reach $600')
    const sky = within(book()).getByText('BLU-02').closest('li') as HTMLElement
    expect(sky).not.toHaveTextContent('Locked')
  })

  it('shows prices with the chosen sheen and each sheen premium', () => {
    renderGame()
    press('Tab')
    const sheens = within(book()).getByRole('group', { name: 'Prices with' })
    expect(sheens).toHaveTextContent('Matte +$0')
    expect(sheens).toHaveTextContent('Semi-Gloss +$5')
    expect(sheens).toHaveTextContent('High-Gloss +$12 (locked)')
    fireEvent.click(within(sheens).getByRole('button', { name: /Semi-Gloss/ }))
    const pink = within(book()).getByText('PNK-01').closest('li') as HTMLElement
    expect(pink).toHaveTextContent('$31')
  })

  it('pins colors (listed first, kept in this browser), up to the limit', () => {
    const settings = createSettingsStore(null)
    renderGame(settings)
    press('Tab')
    fireEvent.click(screen.getByRole('button', { name: 'Pin PNK-01 Cotton Candy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pin YLW-02 Butter Up' }))
    expect(listed().slice(0, 3)).toEqual(['PNK-01', 'YLW-02', 'WHT-01'])
    expect(settings.get().pinnedColors).toEqual(['PNK-01', 'YLW-02'])
    expect(screen.getByRole('button', { name: 'Unpin PNK-01 Cotton Candy' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Unpin PNK-01 Cotton Candy' }))
    expect(settings.get().pinnedColors).toEqual(['YLW-02'])

    for (const code of ['WHT-01', 'BLU-02', 'YLW-01', 'BLU-01', 'BLU-03']) {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Pin ${code}`) }))
    }
    expect(settings.get().pinnedColors).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: 'Pin GRN-01 Green Light' }))
    expect(settings.get().pinnedColors).toHaveLength(6)
    // The day panel's cart counts are statuses too: pick the notice out by its text.
    expect(
      screen
        .getAllByRole('status')
        .filter((s) => s.textContent?.includes('Up to 6 pins: unpin one first.'))
    ).toHaveLength(1)
  })

  it("doesn't pause the game: no menu, movement keys still walk once out of the search box", () => {
    const { game, handlers } = renderGame()
    const setBlocked = vi.spyOn(game.input, 'setBlocked')
    const tracker = createKeyboardTracker(window)
    game.input.plug(tracker)
    try {
      press('Tab')
      // Typing in the search box searches; it doesn't walk.
      press('KeyW', { key: 'w' }, search())
      expect(game.input.read()).toMatchObject({ moveX: 0, moveY: 0 })
      // Enter leaves the search box; the book stays open and W walks.
      press('Enter', { key: 'Enter' }, search())
      expect(search()).not.toHaveFocus()
      expect(book()).toBeInTheDocument()
      press('KeyW', { key: 'w' })
      expect(game.input.read()).not.toMatchObject({ moveX: 0, moveY: 0 })
      press('KeyE', { key: 'e' })
      expect(game.input.read().action).toBe('interact')

      expect(setBlocked).not.toHaveBeenCalledWith(true)
      expect(handlers.onOpenMenu).not.toHaveBeenCalled()
      expect(game.stop).not.toHaveBeenCalled()
      expect(screen.queryByRole('heading', { name: 'Game menu' })).toBeNull()
    } finally {
      tracker.dispose()
    }
  })

  it("Esc closes the book instead of opening the host's menu", () => {
    const { handlers } = renderGame()
    press('Tab')
    press('Escape', { key: 'Escape' }, search())
    expect(queryBook()).toBeNull()
    expect(handlers.onOpenMenu).not.toHaveBeenCalled()
    // With the book closed, Esc opens the menu as before.
    press('Escape', { key: 'Escape' })
    expect(handlers.onOpenMenu).toHaveBeenCalledTimes(1)
  })

  it('leaves Tab alone while paused, like the other shortcuts', () => {
    const MENU = { away: [], ready: [], countdown: null, menu: ['p1' as const], settings: [] }
    renderGame(createSettingsStore(null), { ...VIEW, pause: MENU })
    expect(press('Tab').defaultPrevented).toBe(false)
    expect(queryBook()).toBeNull()
  })

  it('a remapped book key that types a letter types it in the search box', () => {
    const settings = createSettingsStore(null)
    const bindings: KeyBindings = {
      ...DEFAULT_KEY_BINDINGS,
      recipeBook: ['KeyR'],
      interact: ['Tab'],
    }
    settings.update({ bindings })
    renderGame(settings)
    press('KeyR', { key: 'r' })
    expect(book()).toBeInTheDocument()
    const typed = press('KeyR', { key: 'r' }, search())
    expect(typed.defaultPrevented).toBe(false)
    expect(book()).toBeInTheDocument()
  })

  it("a second Cancel key that types or edits doesn't close the book from the search box", () => {
    const settings = createSettingsStore(null)
    for (const second of ['KeyX', 'Backspace']) {
      const bindings: KeyBindings = { ...DEFAULT_KEY_BINDINGS, cancel: ['Escape', second] }
      settings.update({ bindings })
      const { unmount } = render(
        <SettingsContext value={settings}>
          <ColorBook
            unlocks={HUD.unlocks}
            bindings={bindings}
            onClose={onCloseSpy}
            escActive
            searchEnabled
          />
        </SettingsContext>
      )
      const typed = press(second, { key: second === 'KeyX' ? 'x' : 'Backspace' }, search())
      expect(typed.defaultPrevented).toBe(false)
      expect(onCloseSpy).not.toHaveBeenCalled()
      // Out of the search box it closes the book; Esc always does.
      press(second, { key: 'x' })
      expect(onCloseSpy).toHaveBeenCalledTimes(1)
      press('Escape', { key: 'Escape' }, search())
      expect(onCloseSpy).toHaveBeenCalledTimes(2)
      onCloseSpy.mockClear()
      unmount()
    }
  })

  it('Esc closes the book while paused for a dropped connection', () => {
    const DROP = { away: ['p2' as const], ready: [], countdown: null, menu: [], settings: [] }
    const { handlers, rerender } = renderGame()
    press('Tab')
    rerender({ ...VIEW, pause: DROP })
    expect(book()).toBeInTheDocument()
    press('Escape', { key: 'Escape' })
    expect(queryBook()).toBeNull()
    expect(handlers.onOpenMenu).not.toHaveBeenCalled()
  })

  it('clicking the recipe-book hint does nothing while paused', () => {
    const MENU = { away: [], ready: [], countdown: null, menu: ['p1' as const], settings: [] }
    renderGame(createSettingsStore(null), { ...VIEW, pause: MENU })
    fireEvent.click(screen.getByRole('button', { name: 'Tab Recipe book' }))
    expect(queryBook()).toBeNull()
  })

  it('never fills in the mixer: the panel offers pins as recipes to aim at and sends nothing', () => {
    const settings = createSettingsStore(null)
    settings.update({ pinnedColors: ['BLU-02'] })
    const mixer: MixerPanelHud = {
      stationId: 'mixer-1',
      canId: 'can-1',
      sheen: 'matte',
      ounces: toOunces({}),
      ingredients: [
        { id: 'white', available: 6400, capacity: 6400, low: false },
        { id: 'blue', available: 3200, capacity: 6400, low: false },
      ],
      pouring: null,
      flow: 0,
      targets: [],
    }
    const game = {
      sendPanel: vi.fn(),
      closeSheenPicker: vi.fn(),
      closeSupplyPicker: vi.fn(),
      setPour: vi.fn(),
    }
    render(
      <SettingsContext value={settings}>
        <ProductionPanels
          hud={{ ...HUD, mixer }}
          game={game}
          input={createKeyboardInput()}
          bindings={DEFAULT_KEY_BINDINGS}
        />
      </SettingsContext>
    )
    const pinned = screen.getByRole('radio', { name: /Pinned 8 oz Sky Blue/ })
    expect(pinned).toBeChecked()
    fireEvent.click(pinned)
    // The measuring cup has no recipe marks: the recipe in parts says how much to pour.
    const cup = screen.getByRole('img', { name: /^The can/ })
    expect(cup.querySelectorAll('.cup-mark')).toHaveLength(0)
    expect(game.sendPanel).not.toHaveBeenCalled()
    expect(game.setPour).not.toHaveBeenCalledWith(expect.anything())
  })

  it('works on its own with the search box off while a panel is open', () => {
    render(
      <ColorBook
        unlocks={HUD.unlocks}
        bindings={DEFAULT_KEY_BINDINGS}
        onClose={() => {}}
        escActive={false}
        searchEnabled={false}
      />
    )
    expect(search()).toBeDisabled()
    expect(search()).not.toHaveFocus()
  })
})

describe('ingredient symbols', () => {
  it('draw a different shape for every ingredient', () => {
    const shapes = CONFIG.ingredients.map((ingredient) => {
      const { container, unmount } = render(<IngredientSymbol ingredient={ingredient.id} />)
      const html = container.querySelector('svg')?.innerHTML ?? ''
      unmount()
      return html
    })
    expect(new Set(shapes).size).toBe(CONFIG.ingredients.length)
    expect(shapes.every((html) => html.length > 0)).toBe(true)
  })
})
