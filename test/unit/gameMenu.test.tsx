import { hudFitRoom } from '@/src/ui/hudLayout'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  createKeyboardInput,
  createSettingsStore,
  selectPlayerHud,
  type KeyboardInput,
  type LobbyView,
  type LocalGame,
  type NetGame,
  type SettingsStore,
  createSignalChannel,
} from '../../src/session'
import { createGame, type MenuScreen, type PauseState } from '../../src/sim'
import LocalTestScreen from '../../src/ui/LocalTestScreen'
import OnlineGameScreen from '../../src/ui/OnlineGameScreen'
import { SettingsContext, useApplyDisplaySettings } from '../../src/ui/settingsContext'
import { memoryStorage } from './netHelpers'

/*
 * Subtask 2.13: Settings in game. Both players (and solo) get an Esc menu with Settings, Resume
 * and Leave; changes apply at once; Esc goes back one step at a time, after whatever is on top.
 */

// The game view needs PixiJS and WebGL; jsdom has neither.
vi.mock('../../src/render', () => ({
  mountGameView: () => ({
    ready: Promise.resolve(),
    destroy: () => {},
  }),
}))

// The local game the solo screen makes, so tests can see whether it's paused.
const localGames: LocalGame[] = []
vi.mock('../../src/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/session')>()
  return {
    ...actual,
    createLocalGame: (options: Parameters<typeof actual.createLocalGame>[0]) => {
      const game = actual.createLocalGame(options)
      localGames.push(game)
      return game
    },
  }
})

const state = createGame(1)

function netGame(role: 'host' | 'guest', input: KeyboardInput = createKeyboardInput()): NetGame {
  const selfId = role === 'host' ? 'p1' : 'p2'
  const hud = selectPlayerHud(state, selfId)
  return {
    role,
    selfId,
    input,
    running: true,
    stop: () => {},
    getFrame: () => ({ previous: state, current: state, alpha: 1 }),
    latestState: () => state,
    getHud: () => hud,
    subscribe: () => () => {},
    sendPanel: () => {},
    closeSheenPicker: () => {},
    closeSupplyPicker: () => {},
    setPour: () => {},
    signals: createSignalChannel({ selfId: 'p1', now: () => 0 }).board,
    sendSignal: () => {},
  }
}

function view(role: 'host' | 'guest', pause: PauseState | null = null): LobbyView {
  return {
    role,
    phase: 'started',
    roomCode: 'ABC234',
    selfId: role === 'host' ? 'p1' : 'p2',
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
    pause,
    link: 'connected',
    campaign: null,
    saved: null,
  }
}

function menuPause(menu: PauseState['menu'], settings: PauseState['settings'] = []): PauseState {
  return { away: [], ready: ['p1', 'p2'], countdown: null, menu, settings }
}

/** Provides the settings and applies the display ones, as `App` does. */
function Shell({ store, children }: { store: SettingsStore; children: ReactNode }) {
  useApplyDisplaySettings(store)
  return <SettingsContext value={store}>{children}</SettingsContext>
}

function press(code: string) {
  const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
}

function tab(shiftKey = false) {
  const event = new KeyboardEvent('keydown', {
    key: 'Tab',
    code: 'Tab',
    shiftKey,
    bubbles: true,
    cancelable: true,
  })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
}

/** An online game screen whose lobby keeps the pause the way the host would. */
function renderOnline(role: 'host' | 'guest', input?: KeyboardInput) {
  const store = createSettingsStore(memoryStorage())
  const game = netGame(role, input)
  const self = game.selfId
  let pause: PauseState | null = null
  const onOpenMenu = vi.fn((screen: MenuScreen = 'menu') => {
    const others = pause?.menu.filter((id) => id !== self) ?? []
    pause = menuPause(
      [...others, self].sort() as PauseState['menu'],
      screen === 'settings' ? [self] : []
    )
    draw()
  })
  const onCloseMenu = vi.fn(() => {
    pause = null
    draw()
  })
  const onLeave = vi.fn()
  const onSave = role === 'host' ? vi.fn() : undefined
  const ui = () => (
    <Shell store={store}>
      <OnlineGameScreen
        game={game}
        view={view(role, pause)}
        onLeave={onLeave}
        onOpenMenu={onOpenMenu}
        onCloseMenu={onCloseMenu}
        onSave={onSave}
      />
    </Shell>
  )
  const result = render(ui())
  function draw() {
    result.rerender(ui())
  }
  return { store, onOpenMenu, onCloseMenu, onLeave, onSave, game }
}

describe("the guest's game menu", () => {
  it('opens with Esc or the Menu button: Settings, Resume and Leave game, no Save', () => {
    const ui = renderOnline('guest')
    press('Escape')
    expect(ui.onOpenMenu).toHaveBeenLastCalledWith('menu')
    const menu = screen.getByRole('dialog', { name: 'Game menu' })
    expect(within(menu).getByRole('button', { name: 'Resume' })).toHaveFocus()
    expect(within(menu).getByRole('button', { name: 'Settings' })).toBeInTheDocument()
    expect(within(menu).getByRole('button', { name: 'Leave game' })).toBeInTheDocument()
    expect(within(menu).queryByRole('button', { name: 'Save' })).toBeNull()
    expect(within(menu).queryByRole('button', { name: /Ready/ })).toBeNull()
    fireEvent.click(within(menu).getByRole('button', { name: 'Leave game' }))
    expect(ui.onLeave).toHaveBeenCalled()

    press('Escape')
    expect(ui.onCloseMenu).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('heading', { name: 'Game menu' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Menu (Esc)' }))
    expect(screen.getByRole('heading', { name: 'Game menu' })).toBeInTheDocument()
  })

  it('opens Settings, and Esc goes back to the menu, then resumes', () => {
    const ui = renderOnline('guest')
    press('Escape')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(ui.onOpenMenu).toHaveBeenLastCalledWith('settings')
    const dialog = screen.getByRole('dialog', { name: 'Settings' })
    expect(within(dialog).getByRole('region', { name: 'Settings' })).toHaveFocus()
    // The menu panel makes way for Settings.
    expect(screen.queryByRole('heading', { name: 'Game menu' })).toBeNull()

    press('Escape')
    expect(ui.onOpenMenu).toHaveBeenLastCalledWith('menu')
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to game menu' }))
    expect(screen.getByRole('heading', { name: 'Game menu' })).toBeInTheDocument()
    press('Escape')
    expect(ui.onCloseMenu).toHaveBeenCalledTimes(1)
  })

  it('lets a key being chosen take Esc first, and never passes the keys to the game', () => {
    // The screen plugs the game's keyboard into `input`, following this browser's settings.
    const input = createKeyboardInput()
    const ui = renderOnline('guest', input)

    press('Escape')
    // In the menu, Interact's keys press buttons, not the game.
    press('KeyE')
    expect(press('Space').defaultPrevented).toBe(false)
    expect(input.read().action).toBe('none')

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Interact key: E. Change' }))
    press('Escape')
    expect(screen.getByText('Kept the old key.')).toBeInTheDocument()
    // Still in Settings: the Esc was the key chooser's.
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument()
    expect(ui.onOpenMenu).toHaveBeenLastCalledWith('settings')

    fireEvent.click(screen.getByRole('button', { name: 'Interact key: E. Change' }))
    press('KeyR')
    expect(ui.store.get().bindings.interact).toContain('KeyR')
    expect(input.read().action).toBe('none')

    press('Escape')
    // Back in the menu: its controls help (6.2) shows the new key.
    expect(screen.getByText(/does everything/)).toHaveTextContent(/Interact \(R or Space\)/)
    press('Escape')
    expect(ui.onCloseMenu).toHaveBeenCalledTimes(1)
    // Back in the game: the new key works at once.
    press('KeyR')
    expect(input.read().action).toBe('interact')
  })

  it('applies the UI scale, reduced motion and keyboard layout without leaving the game', () => {
    const ui = renderOnline('guest')
    press('Escape')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.change(screen.getByLabelText('UI scale'), { target: { value: '125' } })
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.25')
    // With the room the HUD needs, for a smaller rem in a smaller window (6.2).
    const fit = hudFitRoom()
    expect(document.documentElement.style.getPropertyValue('--ui-fit-width')).toBe(`${fit.width}`)
    expect(document.documentElement.style.getPropertyValue('--ui-fit-height')).toBe(`${fit.height}`)
    fireEvent.change(screen.getByLabelText('Reduced motion'), { target: { value: 'on' } })
    expect(document.documentElement.dataset.reducedMotion).toBe('true')
    fireEvent.change(screen.getByLabelText('Keyboard layout'), { target: { value: 'dvorak' } })
    expect(ui.store.get().keyboardLayout).toBe('dvorak')
    press('Escape')
    // Dvorak prints "." where QWERTY's E sits (the game menu's controls help, 6.2).
    expect(screen.getByText(/does everything/)).toHaveTextContent(/Interact \(\. or Space\)/)
    press('Escape')
    document.documentElement.style.removeProperty('--ui-scale')
    delete document.documentElement.dataset.reducedMotion
  })
})

describe('the menu and Settings are modal', () => {
  it('keeps Tab inside the game menu, and inside Settings', () => {
    renderOnline('guest')
    press('Escape')
    const menu = screen.getByRole('dialog', { name: 'Game menu' })
    expect(menu).toHaveAttribute('aria-modal', 'true')
    const resume = within(menu).getByRole('button', { name: 'Resume' })
    const leave = within(menu).getByRole('button', { name: 'Leave game' })
    expect(resume).toHaveFocus()
    expect(tab(true).defaultPrevented).toBe(true)
    expect(leave).toHaveFocus()
    tab()
    expect(resume).toHaveFocus()
    // Focus wandered off (a click on the store): Tab brings it back.
    act(() => resume.blur())
    tab()
    expect(resume).toHaveFocus()

    fireEvent.click(within(menu).getByRole('button', { name: 'Settings' }))
    const dialog = screen.getByRole('dialog', { name: 'Settings' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    // From the panel itself, Shift+Tab goes to the last control; Tab from there wraps around.
    tab(true)
    const back = within(dialog).getByRole('button', { name: 'Back to game menu' })
    expect(back).toHaveFocus()
    tab()
    expect(within(dialog).getByLabelText('Keyboard layout')).toHaveFocus()
  })

  it('lets Tab be chosen as a key in Settings without moving focus', () => {
    const ui = renderOnline('guest')
    press('Escape')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const button = screen.getByRole('button', { name: 'Interact key: E. Change' })
    fireEvent.click(button)
    tab()
    expect(ui.store.get().bindings.interact).toContain('Tab')
  })

  it('traps Tab in the solo menu too', () => {
    render(
      <Shell store={createSettingsStore(memoryStorage())}>
        <LocalTestScreen title="Solo" onBack={() => {}} />
      </Shell>
    )
    press('Escape')
    const menu = screen.getByRole('dialog', { name: 'Game menu' })
    tab(true)
    // Last in the menu: the debug buttons (in vite dev) under the controls help (6.2).
    expect(within(menu).getByRole('button', { name: 'Spawn customer (debug)' })).toHaveFocus()
    tab()
    expect(within(menu).getByRole('button', { name: 'Resume' })).toHaveFocus()
  })
})

describe("the host's game menu", () => {
  it('has Settings as well as Resume, Save and Leave', () => {
    const ui = renderOnline('host')
    press('Escape')
    const menu = screen.getByRole('dialog', { name: 'Game menu' })
    for (const name of ['Resume', 'Settings', 'Save', 'Leave game']) {
      expect(within(menu).getByRole('button', { name })).toBeInTheDocument()
    }
    fireEvent.click(within(menu).getByRole('button', { name: 'Settings' }))
    expect(ui.onOpenMenu).toHaveBeenLastCalledWith('settings')
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument()
  })
})

describe('the partner sees why the game is paused', () => {
  function show(role: 'host' | 'guest', pause: PauseState) {
    render(
      <OnlineGameScreen
        game={netGame(role)}
        view={view(role, pause)}
        onLeave={() => {}}
        onOpenMenu={() => {}}
        onCloseMenu={() => {}}
      />
    )
    return screen.getByRole('region', { name: 'Paused' })
  }

  it('the host sees the guest in the menu, then in Settings', () => {
    expect(show('host', menuPause(['p2']))).toHaveTextContent('Theo is in the game menu.')
  })

  it('the guest sees the host in Settings', () => {
    expect(show('guest', menuPause(['p1'], ['p1']))).toHaveTextContent('Rosa is changing settings.')
  })

  it('both menus open: each sees the other is there too', () => {
    render(
      <OnlineGameScreen
        game={netGame('host')}
        view={view('host', menuPause(['p1', 'p2'], ['p2']))}
        onLeave={() => {}}
        onOpenMenu={() => {}}
        onCloseMenu={() => {}}
      />
    )
    expect(screen.getByRole('dialog', { name: 'Game menu' })).toHaveTextContent(
      "Theo is changing settings too. The game carries on once you've both closed the menu."
    )
  })

  it("lets this player open their own menu during the partner's", () => {
    const onOpenMenu = vi.fn()
    render(
      <OnlineGameScreen
        game={netGame('guest')}
        view={view('guest', menuPause(['p1']))}
        onLeave={() => {}}
        onOpenMenu={onOpenMenu}
        onCloseMenu={() => {}}
      />
    )
    press('Escape')
    expect(onOpenMenu).toHaveBeenCalledWith('menu')
  })
})

describe('the solo game menu', () => {
  function renderSolo() {
    const store = createSettingsStore(memoryStorage())
    const onBack = vi.fn()
    render(
      <Shell store={store}>
        <LocalTestScreen title="Solo" onBack={onBack} />
      </Shell>
    )
    const game = localGames[localGames.length - 1]
    return { store, onBack, game }
  }

  it('pauses the game while the menu or Settings is open, and resumes with Esc', () => {
    const { game, onBack } = renderSolo()
    expect(game.paused).toBe(false)
    press('Escape')
    expect(screen.getByRole('dialog', { name: 'Game menu' })).toBeInTheDocument()
    expect(game.paused).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument()
    expect(game.paused).toBe(true)
    press('Escape')
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveFocus()
    press('Escape')
    expect(screen.queryByRole('heading', { name: 'Game menu' })).toBeNull()
    expect(game.paused).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Menu (Esc)' }))
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Game menu' })).getByRole('button', {
        name: 'Back to menu',
      })
    )
    expect(onBack).toHaveBeenCalled()
  })

  it('applies a rebound key and the UI scale live', () => {
    const { store } = renderSolo()
    press('Escape')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Recipe book key: Tab. Change' }))
    press('KeyB')
    expect(store.get().bindings.recipeBook).toEqual(['KeyB'])
    fireEvent.change(screen.getByLabelText('UI scale'), { target: { value: '110' } })
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.1')
    press('Escape')
    press('Escape')
    // The new key opens the color book straight away.
    press('KeyB')
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
    document.documentElement.style.removeProperty('--ui-scale')
  })

  it('leaves Esc to an open color book, then opens the menu', () => {
    renderSolo()
    press('Tab')
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
    press('Escape')
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Game menu' })).toBeNull()
    press('Escape')
    expect(screen.getByRole('heading', { name: 'Game menu' })).toBeInTheDocument()
  })

  it('resumes with Esc when the menu was opened over the color book, which stays open', () => {
    renderSolo()
    press('Tab')
    fireEvent.click(screen.getByRole('button', { name: 'Menu (Esc)' }))
    press('Escape')
    expect(screen.queryByRole('heading', { name: 'Game menu' })).toBeNull()
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
  })
})
