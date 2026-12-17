import { act, fireEvent, render, screen } from '@testing-library/react'
import type { GameViewOptions } from '@/src/render'
import {
  DEFAULT_KEY_BINDINGS,
  createKeyboardInput,
  createSettingsStore,
  selectPlayerHud,
  type KeyBindings,
  type KeyboardInput,
  type SettingsStore,
} from '@/src/session'
import { createGame } from '@/src/sim'
import { ShortcutHints, COMING_SOON_MS } from '@/src/ui/ShortcutHints'
import { PlayerHudPanel } from '@/src/ui/PlayerHudPanel'
import { SettingsContext } from '@/src/ui/settingsContext'
import { useGameCanvas } from '@/src/ui/useGameCanvas'

// The game view needs PixiJS and WebGL; record what it's given instead.
const mounted: GameViewOptions[] = []
vi.mock('@/src/render', () => ({
  mountGameView: (_host: HTMLElement, options: GameViewOptions) => {
    mounted.push(options)
    return { ready: new Promise<void>(() => {}), destroy: () => {} }
  },
}))

const REMAPPED: KeyBindings = {
  ...DEFAULT_KEY_BINDINGS,
  interact: ['KeyR'],
  moveUp: ['KeyI', 'ArrowUp'],
  orders: ['KeyO'],
}

function press(code: string, type: 'keydown' | 'keyup' = 'keydown') {
  const event = new KeyboardEvent(type, { code, cancelable: true })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
}

function Canvas({ input, options }: { input: KeyboardInput; options: GameViewOptions }) {
  const { hostRef } = useGameCanvas(options, input)
  return <div ref={hostRef} />
}

describe('the game keyboard follows the settings', () => {
  const options = { source: { getFrame: () => ({}) } } as unknown as GameViewOptions

  function renderCanvas(store: SettingsStore) {
    const input = createKeyboardInput()
    const view = render(
      <SettingsContext value={store}>
        <Canvas input={input} options={options} />
      </SettingsContext>
    )
    return { input, ...view }
  }

  it('drives the player with remapped keys (as both local and online play do)', () => {
    const store = createSettingsStore(null)
    store.update({ bindings: REMAPPED })
    const { input, unmount } = renderCanvas(store)
    press('KeyR')
    expect(input.read().action).toBe('interact')
    press('KeyE')
    expect(input.read().action).toBe('none')
    press('KeyI')
    // Screen up is world north-west.
    expect(input.read()).toMatchObject({ moveX: -1, moveY: -1 })
    press('KeyI', 'keyup')
    unmount()
  })

  it('picks up a remap made while the game is running', () => {
    const store = createSettingsStore(null)
    const { input, unmount } = renderCanvas(store)
    press('KeyE')
    expect(input.read().action).toBe('interact')
    act(() => store.update({ bindings: REMAPPED }))
    press('KeyE')
    press('KeyR')
    expect(input.read().action).toBe('interact')
    expect(input.read().action).toBe('none')
    unmount()
  })

  it('passes reduced motion to the renderer, live', () => {
    mounted.length = 0
    const store = createSettingsStore(null)
    store.update({ reducedMotion: 'on' })
    const { unmount } = renderCanvas(store)
    const view = mounted.at(-1)!
    expect(view.reducedMotion?.()).toBe(true)
    act(() => store.update({ reducedMotion: 'off' }))
    expect(view.reducedMotion?.()).toBe(false)
    unmount()
  })
})

describe('the HUD', () => {
  it('shows the carried can and the prompt with the remapped key', () => {
    // A player holding a can, standing at the can supply would read "R Take…"; here: carrying,
    // with the focus on placing it.
    const state = createGame(1)
    const hud = {
      ...selectPlayerHud(state, 'p1'),
      carrying: {
        id: 'can-1',
        sheen: null,
        ounces: { white: 0, yellow: 0, blue: 0, red: 0, black: 0 },
        water: 0,
        resin: 0,
        state: 'empty' as const,
        count: 1,
        orderNumber: null,
      },
      focus: {
        stationId: 'supply',
        stationType: 'canSupply' as const,
        slot: null,
        action: 'takeCan' as const,
        reason: null,
      },
    }
    render(<PlayerHudPanel name="Rosa" hud={hud} bindings={REMAPPED} />)
    const panel = screen.getByRole('region', { name: 'Player status' })
    expect(panel).toHaveTextContent('Rosa')
    expect(panel).toHaveTextContent('Carrying: Empty can')
    expect(panel).toHaveTextContent('R Take an empty can')
  })

  it('shows the shortcuts with their keys and says "coming soon" when pressed', () => {
    vi.useFakeTimers()
    try {
      const onOrders = vi.fn()
      const { rerender } = render(<ShortcutHints bindings={REMAPPED} active onOrders={onOrders} />)
      const hints = screen.getByRole('region', { name: 'Shortcuts' })
      // Short names on screen; the full ones are the buttons' names.
      expect(hints).toHaveTextContent('Tab Recipes')
      expect(hints).toHaveTextContent('O Orders')
      expect(hints).toHaveTextContent('F Ping')
      expect(screen.getByRole('button', { name: 'Tab Recipe book' })).toHaveAttribute(
        'title',
        'Recipe book'
      )
      expect(screen.getByRole('button', { name: 'O Active orders' })).toBeInTheDocument()

      // Tab doesn't move focus during play.
      expect(press('Tab').defaultPrevented).toBe(true)
      expect(screen.getByRole('status')).toHaveTextContent('Recipe book: coming soon')
      act(() => vi.advanceTimersByTime(COMING_SOON_MS))
      // The orders key opens the order list.
      expect(press('KeyO').defaultPrevented).toBe(true)
      expect(onOrders).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('status')).toBeNull()
      // Q is no longer the orders key.
      expect(press('KeyQ').defaultPrevented).toBe(false)
      expect(onOrders).toHaveBeenCalledTimes(1)

      fireEvent.click(screen.getByRole('button', { name: 'F Ping' }))
      expect(screen.getByRole('status')).toHaveTextContent('Ping: coming soon')

      // Paused: the keys are left alone.
      rerender(<ShortcutHints bindings={REMAPPED} active={false} onOrders={onOrders} />)
      expect(press('Tab').defaultPrevented).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the zoom shortcut only once the store has grown, and toggles the whole-store view', () => {
    const onZoom = vi.fn()
    const { rerender } = render(<ShortcutHints bindings={DEFAULT_KEY_BINDINGS} active />)
    expect(screen.queryByRole('button', { name: 'Z Zoom out' })).toBeNull()
    // Without the warehouse the key does nothing.
    expect(press('KeyZ').defaultPrevented).toBe(false)
    rerender(<ShortcutHints bindings={DEFAULT_KEY_BINDINGS} active onZoom={onZoom} zoomedOut />)
    const hint = screen.getByRole('button', { name: 'Z Zoom out' })
    expect(hint).toHaveAttribute('aria-pressed', 'true')
    expect(press('KeyZ').defaultPrevented).toBe(true)
    expect(onZoom).toHaveBeenCalledTimes(1)
    fireEvent.click(hint)
    expect(onZoom).toHaveBeenCalledTimes(2)
    // A remapped zoom key.
    rerender(
      <ShortcutHints
        bindings={{ ...DEFAULT_KEY_BINDINGS, zoom: ['KeyX'] }}
        active
        onZoom={onZoom}
      />
    )
    expect(screen.getByRole('button', { name: 'X Zoom out' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    press('KeyX')
    expect(onZoom).toHaveBeenCalledTimes(3)
  })
})
