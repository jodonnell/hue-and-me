import { fireEvent, render, screen } from '@testing-library/react'
import {
  DEFAULT_KEY_BINDINGS,
  createKeyboardInput,
  selectPlayerHud,
  type LobbyView,
  type MixerPanelHud,
  type NetGame,
  type PlayerHud,
  createSignalChannel,
} from '../../src/session'
import { createGame, toOunces } from '../../src/sim'
import OnlineGameScreen from '../../src/ui/OnlineGameScreen'
import { ProductionPanels } from '../../src/ui/ProductionPanels'

vi.mock('../../src/ui/useGameCanvas', () => ({
  useGameCanvas: () => ({ hostRef: { current: null }, error: null }),
}))

const BASE: PlayerHud = selectPlayerHud(createGame(1), 'p1')

const MIXER: MixerPanelHud = {
  stationId: 'mixer-1',
  canId: 'can-1',
  sheen: 'matte',
  ounces: toOunces({}),
  ingredients: [
    { id: 'white', available: 32 },
    { id: 'yellow', available: 16 },
    { id: 'blue', available: 1 },
  ],
}

function setup(hud: PlayerHud, disabled = false) {
  const game = { sendPanel: vi.fn(), closeSheenPicker: vi.fn() }
  const input = createKeyboardInput()
  const setBlocked = vi.spyOn(input, 'setBlocked')
  const result = render(
    <ProductionPanels
      hud={hud}
      game={game}
      input={input}
      bindings={DEFAULT_KEY_BINDINGS}
      disabled={disabled}
    />
  )
  return { game, setBlocked, ...result }
}

const press = (code: string) => fireEvent.keyDown(window, { code })

describe('the mixer panel', () => {
  it('shows a +1 oz button per unlocked ingredient and the ounces left to fill', () => {
    setup({ ...BASE, mixer: MIXER })
    const panel = screen.getByRole('dialog', { name: 'Mixer' })
    expect(panel).toHaveTextContent('4 oz left to fill')
    expect(screen.getByRole('button', { name: /\+1 oz White/ })).toHaveTextContent('0 oz')
    expect(screen.getByRole('button', { name: /\+1 oz Yellow/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Red/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Dispense/ })).toBeDisabled()
  })

  it('keeps entries local until Dispense, then sends them in one command', () => {
    const { game } = setup({ ...BASE, mixer: MIXER })
    press('Digit1')
    press('Digit1')
    fireEvent.click(screen.getByRole('button', { name: /\+1 oz White/ }))
    press('Numpad2')
    expect(game.sendPanel).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Mixer' })).toHaveTextContent('Full')
    expect(screen.getByRole('button', { name: /\+1 oz White/ })).toHaveTextContent('3 oz (+3)')
    // Full: no more entries.
    expect(screen.getByRole('button', { name: /\+1 oz White/ })).toBeDisabled()
    press('Enter')
    expect(game.sendPanel).toHaveBeenCalledTimes(1)
    expect(game.sendPanel).toHaveBeenCalledWith({
      kind: 'mixerDispense',
      pours: ['white', 'white', 'white', 'yellow'],
    })
  })

  it('does not enter more than the stock', () => {
    setup({ ...BASE, mixer: MIXER })
    press('Digit3')
    press('Digit3')
    expect(screen.getByRole('button', { name: /\+1 oz Blue/ })).toHaveTextContent('1 oz (+1)')
    expect(screen.getByRole('button', { name: /\+1 oz Blue/ })).toBeDisabled()
  })

  it('cancels with Esc or the Cancel button', () => {
    const { game } = setup({ ...BASE, mixer: MIXER })
    press('Escape')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel (Esc)' }))
    expect(game.sendPanel).toHaveBeenCalledTimes(2)
    expect(game.sendPanel).toHaveBeenNthCalledWith(1, { kind: 'mixerCancel' })
  })

  it('Empty pours the can out (a command) and clears the entries', () => {
    const { game } = setup({
      ...BASE,
      mixer: { ...MIXER, ounces: toOunces({ white: 2 }) },
    })
    press('Digit2')
    press('Backspace')
    expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'mixerEmpty' })
    expect(screen.getByRole('button', { name: /\+1 oz Yellow/ })).toHaveTextContent('0 oz')
  })

  it('Empty with only entries just clears them', () => {
    const { game } = setup({ ...BASE, mixer: MIXER })
    press('Digit1')
    fireEvent.click(screen.getByRole('button', { name: /Empty/ }))
    expect(game.sendPanel).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Mixer' })).toHaveTextContent('4 oz left to fill')
  })

  it('ignores keys while paused', () => {
    const { game } = setup({ ...BASE, mixer: MIXER }, true)
    press('Digit1')
    press('Escape')
    expect(game.sendPanel).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cancel (Esc)' })).toBeDisabled()
  })

  it('blocks the game keys while open and frees them when it closes', () => {
    const { setBlocked, rerender, game } = setup({ ...BASE, mixer: MIXER })
    expect(setBlocked).toHaveBeenLastCalledWith(true)
    const input = createKeyboardInput()
    rerender(
      <ProductionPanels hud={BASE} game={game} input={input} bindings={DEFAULT_KEY_BINDINGS} />
    )
    expect(setBlocked).toHaveBeenLastCalledWith(false)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('the sheen picker', () => {
  const picker = {
    options: [
      { id: 'matte' as const, stock: 0 },
      { id: 'semiGloss' as const, stock: 3 },
    ],
  }

  it('lists the unlocked sheens with their stock and picks one by key or click', () => {
    const { game } = setup({ ...BASE, sheenPicker: picker })
    expect(screen.getByRole('button', { name: /Matte/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Matte/ })).toHaveTextContent('Out of stock')
    press('Digit1')
    expect(game.sendPanel).not.toHaveBeenCalled()
    press('Digit2')
    fireEvent.click(screen.getByRole('button', { name: /Semi-Gloss/ }))
    expect(game.sendPanel).toHaveBeenCalledTimes(2)
    expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'chooseSheen', sheen: 'semiGloss' })
  })

  it('closes with nothing chosen on Esc or Cancel', () => {
    const { game } = setup({ ...BASE, sheenPicker: picker })
    press('Escape')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel (Esc)' }))
    expect(game.closeSheenPicker).toHaveBeenCalledTimes(2)
    expect(game.sendPanel).not.toHaveBeenCalled()
  })
})

describe('the online game screen with a panel open', () => {
  it('closes the mixer panel with Esc instead of opening the host menu', () => {
    const state = createGame(1)
    const hud = { ...selectPlayerHud(state, 'p1'), mixer: MIXER }
    const sendPanel = vi.fn()
    const game: NetGame = {
      role: 'host',
      selfId: 'p1',
      input: createKeyboardInput(),
      running: true,
      stop: () => {},
      getFrame: () => ({ previous: state, current: state, alpha: 1 }),
      latestState: () => state,
      getHud: () => hud,
      subscribe: () => () => {},
      sendPanel,
      closeSheenPicker: () => {},
      signals: createSignalChannel({ selfId: 'p1', now: () => 0 }).board,
      sendSignal: () => {},
    }
    const view = {
      role: 'host',
      phase: 'started',
      roomCode: 'ABC234',
      selfId: 'p1',
      lobby: { players: [] },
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
    } as unknown as LobbyView
    const onOpenMenu = vi.fn()
    render(
      <OnlineGameScreen
        game={game}
        view={view}
        onLeave={() => {}}
        onOpenMenu={onOpenMenu}
        onCloseMenu={() => {}}
      />
    )
    expect(screen.getByRole('region', { name: 'Player status' })).toHaveTextContent(
      'At the mixer panel'
    )
    press('Escape')
    expect(onOpenMenu).not.toHaveBeenCalled()
    expect(sendPanel).toHaveBeenCalledWith({ kind: 'mixerCancel' })
  })
})
