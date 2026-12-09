import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  createKeyboardInput,
  selectPlayerHud,
  type LobbyView,
  type NetGame,
  createSignalChannel,
} from '../../src/session'
import { DEFAULT_KEY_BINDINGS, createSettingsStore, type SettingsStorage } from '../../src/session'
import { createGame } from '../../src/sim'
import { ControlsHelp } from '../../src/ui/GameInfoPanel'
import OnlineGameScreen from '../../src/ui/OnlineGameScreen'
import { SettingsContext } from '../../src/ui/settingsContext'

// The real canvas needs PixiJS and WebGL; jsdom has neither.
vi.mock('../../src/ui/useGameCanvas', () => ({
  useGameCanvas: () => ({ hostRef: { current: null }, error: null }),
}))

const state = createGame(1)
const GAME: NetGame = {
  role: 'host',
  selfId: 'p1',
  input: createKeyboardInput(),
  running: true,
  stop: () => {},
  getFrame: () => ({ previous: state, current: state, alpha: 1 }),
  latestState: () => state,
  getHud: (() => {
    const hud = selectPlayerHud(state, 'p1')
    return () => hud
  })(),
  subscribe: () => () => {},
  sendPanel: () => {},
  closeSheenPicker: () => {},
  closeSupplyPicker: () => {},
  setPour: () => {},
  signals: createSignalChannel({ selfId: 'p1', now: () => 0 }).board,
  sendSignal: () => {},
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

const MENU = { away: [], ready: [], countdown: null, menu: ['p1' as const], settings: [] }

describe('the online game screen', () => {
  it("sends the guest's Restock and + presses from the shop (5.8)", () => {
    const base = createGame(1)
    const low = { ...base, stock: { ...base.stock, emptyCans: 0 } }
    const sendPanel = vi.fn()
    const hud = selectPlayerHud(low, 'p2')
    render(
      <OnlineGameScreen
        game={{ ...GAME, role: 'guest', selfId: 'p2', getHud: () => hud, sendPanel }}
        view={{ ...VIEW, role: 'guest', selfId: 'p2' }}
        onLeave={() => {}}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Restock for today' }))
    expect(sendPanel).toHaveBeenLastCalledWith({ kind: 'restock', step: { day: 1, step: 'open' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Matte' }))
    expect(sendPanel).toHaveBeenLastCalledWith({
      kind: 'cartChange',
      step: { day: 1, step: 'open' },
      product: 'matte',
      pack: 0,
      delta: 1,
    })
  })

  it("opens the host's menu with Esc or the Menu button, and closes it with Esc", () => {
    const onOpenMenu = vi.fn()
    const onCloseMenu = vi.fn()
    const handlers = { onOpenMenu, onCloseMenu, onSave: () => {}, onLeave: () => {} }
    const { rerender } = render(<OnlineGameScreen game={GAME} view={VIEW} {...handlers} />)
    fireEvent.keyDown(window, { code: 'Escape' })
    expect(onOpenMenu).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Menu (Esc)' }))
    expect(onOpenMenu).toHaveBeenCalledTimes(2)

    rerender(<OnlineGameScreen game={GAME} view={{ ...VIEW, pause: MENU }} {...handlers} />)
    expect(screen.getByRole('heading', { name: 'Game menu' })).toBeInTheDocument()
    fireEvent.keyDown(window, { code: 'Escape' })
    expect(onCloseMenu).toHaveBeenCalledTimes(1)
    // Held keys repeat: only the first press counts.
    fireEvent.keyDown(window, { code: 'Escape', repeat: true })
    expect(onCloseMenu).toHaveBeenCalledTimes(1)
  })

  it('ignores Esc pressed with Ctrl, Cmd or Alt (browser shortcuts)', () => {
    const onOpenMenu = vi.fn()
    render(
      <OnlineGameScreen
        game={GAME}
        view={VIEW}
        onOpenMenu={onOpenMenu}
        onCloseMenu={() => {}}
        onLeave={() => {}}
      />
    )
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
      fireEvent.keyDown(window, { code: 'Escape', [modifier]: true })
    }
    expect(onOpenMenu).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { code: 'Escape' })
    expect(onOpenMenu).toHaveBeenCalledTimes(1)
  })

  it('has no menu without the menu handlers', () => {
    render(
      <OnlineGameScreen
        game={{ ...GAME, role: 'guest', selfId: 'p2' }}
        view={{ ...VIEW, role: 'guest', selfId: 'p2' }}
        onLeave={() => {}}
      />
    )
    expect(screen.queryByRole('button', { name: /Menu/ })).toBeNull()
    fireEvent.keyDown(window, { code: 'Escape' })
  })

  it('offers the connection details once the room has ended, not while playing', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const report = () => 'Hue And Me connection details\nRole: host'
    const { rerender } = render(
      <OnlineGameScreen game={GAME} view={VIEW} onLeave={() => {}} connectionReport={report} />
    )
    expect(screen.queryByRole('button', { name: 'Copy connection details' })).toBeNull()
    rerender(
      <OnlineGameScreen
        game={GAME}
        view={{ ...VIEW, phase: 'ended', error: 'Lost the connection to the host.' }}
        onLeave={() => {}}
        connectionReport={report}
      />
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy connection details' }))
    })
    expect(writeText).toHaveBeenCalledWith('Hue And Me connection details\nRole: host')
    Reflect.deleteProperty(navigator, 'clipboard')
  })
})

describe('the info panel (top left)', () => {
  function memoryStorage(): SettingsStorage & { data: Map<string, string> } {
    const data = new Map<string, string>()
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
  }

  function renderWith(storage: SettingsStorage, notice: string | null = null) {
    const store = createSettingsStore(storage)
    const result = render(
      <SettingsContext value={store}>
        <OnlineGameScreen game={GAME} view={{ ...VIEW, notice }} onLeave={() => {}} />
      </SettingsContext>
    )
    return { store, ...result }
  }

  it('minimizes to a small button showing the room, and stays minimized after a reload', () => {
    const storage = memoryStorage()
    const first = renderWith(storage)
    expect(screen.getByRole('heading', { name: 'Room ABC234' })).toBeInTheDocument()
    // Without a game menu to reach it from, Leave game is in the panel (the controls help is in
    // the game menu, 6.2).
    expect(screen.queryByText('Controls')).toBeNull()
    expect(screen.getByRole('button', { name: 'Leave game' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Minimize the info panel' }))
    expect(first.store.get().infoPanelMinimized).toBe(true)
    expect(screen.queryByRole('button', { name: 'Leave game' })).toBeNull()
    const restore = screen.getByRole('button', { name: /Room ABC234/ })
    expect(restore).toHaveAttribute('aria-expanded', 'false')
    first.unmount()

    // A new page (a new settings store on the same storage): still minimized.
    const second = renderWith(storage)
    expect(screen.queryByRole('button', { name: 'Leave game' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Room ABC234/ }))
    expect(second.store.get().infoPanelMinimized).toBe(false)
    expect(screen.getByRole('button', { name: 'Leave game' })).toBeInTheDocument()
  })

  it('still shows a notice while minimized', () => {
    const storage = memoryStorage()
    createSettingsStore(storage).update({ infoPanelMinimized: true })
    renderWith(storage, 'Lost the matchmaking server.')
    // The day panel's cart counts are statuses too: pick the notice out by its text.
    expect(
      screen
        .getAllByRole('status')
        .filter((s) => s.textContent?.includes('Lost the matchmaking server.'))
    ).toHaveLength(1)
  })

  it('says Interact does everything, with each of its keys and no pick up / place key', () => {
    // In the game menu since 6.2 (see gameMenu.test.tsx); the help itself here.
    render(<ControlsHelp bindings={DEFAULT_KEY_BINDINGS} layout={new Map()} />)
    const help = screen.getByText(/does everything/)
    expect(help).toHaveTextContent(/Interact \(E or Space\) does everything/)
    expect(help).not.toHaveTextContent(/pick up and put down|picks up and puts down/)
  })
})
