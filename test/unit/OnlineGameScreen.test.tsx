import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  createKeyboardInput,
  selectPlayerHud,
  type LobbyView,
  type NetGame,
} from '../../src/session'
import { createGame } from '../../src/sim'
import OnlineGameScreen from '../../src/ui/OnlineGameScreen'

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
  getHud: (() => {
    const hud = selectPlayerHud(state, 'p1')
    return () => hud
  })(),
  subscribe: () => () => {},
  sendPanel: () => {},
  closeSheenPicker: () => {},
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

const MENU = { away: [], ready: [], countdown: null, menu: true }

describe('the online game screen', () => {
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

  it('has no menu for the guest', () => {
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
