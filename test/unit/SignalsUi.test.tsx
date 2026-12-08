import { act, fireEvent, render, screen } from '@testing-library/react'
import { NET_CONFIG } from '@/src/net'
import { edgeArrow } from '@/src/render/pingPlacement'
import {
  BINDING_ACTIONS,
  DEFAULT_KEY_BINDINGS,
  SIGNAL_CONFIG,
  SIGNAL_LIMIT_NOTE,
  createSettingsStore,
  createSignalChannel,
  parseBindings,
  type KeyBindings,
  type TicketHud,
} from '@/src/session'
import { createGame, type GameState } from '@/src/sim'
import { OrdersPanel } from '@/src/ui/OrderTickets'
import { ACTION_LABELS } from '@/src/ui/prompts'
import { SettingsContext } from '@/src/ui/settingsContext'
import { ShortcutHints } from '@/src/ui/ShortcutHints'
import { QuickMessageMenu, SignalFeed } from '@/src/ui/Signals'
import { signalText } from '@/src/ui/signalText'
import { StockWarnings } from '@/src/ui/StockWarnings'

/*
 * 4.5 on screen: the ping and quick message keys (bound, remappable, labelled by layout), the
 * quick message list, the feed both players read, ping buttons on tickets and stock warnings, and
 * the edge arrows for pings off screen.
 */

function press(code: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { code, cancelable: true, ...init })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
}

const NAMES = { p1: 'Jacob', p2: 'Rosa' }

describe('the ping and quick message keys', () => {
  it('are F and G by default, in Settings and the shortcut hints', () => {
    expect(DEFAULT_KEY_BINDINGS.ping).toEqual(['KeyF'])
    expect(DEFAULT_KEY_BINDINGS.quickMessage).toEqual(['KeyG'])
    expect(BINDING_ACTIONS).toContain('quickMessage')
    expect(ACTION_LABELS.quickMessage).toBe('Quick messages')
  })

  it('stored settings from before quick messages get G (or a free key if G was taken)', () => {
    const old: Record<string, readonly string[]> = { ...DEFAULT_KEY_BINDINGS }
    delete old.quickMessage
    expect(parseBindings(old).quickMessage).toEqual(['KeyG'])
    // G was given to orders: quick messages get the first free spare key instead.
    const taken = parseBindings({ ...old, orders: ['KeyG'] })
    expect(taken.orders).toEqual(['KeyG'])
    expect(taken.quickMessage).toHaveLength(1)
    expect(taken.quickMessage[0]).not.toBe('KeyG')
  })

  it('ping and quick messages work from their keys and hints, remapped and by layout', () => {
    const onPing = vi.fn()
    const onQuick = vi.fn()
    const remapped: KeyBindings = {
      ...DEFAULT_KEY_BINDINGS,
      ping: ['KeyU'],
      quickMessage: ['KeyY'],
    }
    const store = createSettingsStore(null)
    store.update({ keyboardLayout: 'dvorak' })
    const { rerender } = render(
      <SettingsContext value={store}>
        <ShortcutHints
          bindings={remapped}
          active
          onPing={onPing}
          onQuickMessage={onQuick}
          quickMessageOpen
        />
      </SettingsContext>
    )
    // Dvorak prints G on the U key and F on the Y key.
    expect(screen.getByRole('button', { name: 'G Ping' })).toBeInTheDocument()
    const quick = screen.getByRole('button', { name: 'F Quick messages' })
    expect(quick).toHaveAttribute('aria-pressed', 'true')
    expect(press('KeyU').defaultPrevented).toBe(true)
    expect(onPing).toHaveBeenCalledTimes(1)
    expect(press('KeyY').defaultPrevented).toBe(true)
    expect(onQuick).toHaveBeenCalledTimes(1)
    // The old keys do nothing; nor do held repeats or modifier combinations.
    press('KeyF')
    press('KeyU', { repeat: true })
    press('KeyU', { ctrlKey: true })
    expect(onPing).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'G Ping' }))
    expect(onPing).toHaveBeenCalledTimes(2)
    // Paused or behind a panel: nothing.
    rerender(
      <SettingsContext value={store}>
        <ShortcutHints
          bindings={remapped}
          active={false}
          onPing={onPing}
          onQuickMessage={onQuick}
        />
      </SettingsContext>
    )
    press('KeyU')
    fireEvent.click(screen.getByRole('button', { name: 'G Ping' }))
    expect(onPing).toHaveBeenCalledTimes(2)
  })
})

describe('the quick message list', () => {
  it('lists the eight messages with numbers and icons; 1–8 send and close', () => {
    const onSend = vi.fn()
    const onClose = vi.fn()
    render(
      <QuickMessageMenu bindings={DEFAULT_KEY_BINDINGS} onSend={onSend} onClose={onClose} active />
    )
    const list = screen.getByRole('region', { name: 'Quick messages' })
    expect(list).toHaveTextContent("1✓ I'll take this order")
    expect(list).toHaveTextContent('8▤ Paint in storage')
    expect(press('Digit2').defaultPrevented).toBe(true)
    expect(onSend).toHaveBeenLastCalledWith('paintReady')
    expect(onClose).toHaveBeenCalledTimes(1)
    press('Numpad8')
    expect(onSend).toHaveBeenLastCalledWith('paintInStorage')
    // 9 isn't a message.
    expect(press('Digit9').defaultPrevented).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: /Take this customer/ }))
    expect(onSend).toHaveBeenLastCalledWith('takeCustomer')
    expect(onSend).toHaveBeenCalledTimes(3)
  })

  it('Esc closes it; while inactive its keys and buttons do nothing', () => {
    const onSend = vi.fn()
    const onClose = vi.fn()
    const { rerender } = render(
      <QuickMessageMenu bindings={DEFAULT_KEY_BINDINGS} onSend={onSend} onClose={onClose} active />
    )
    expect(press('Escape').defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)
    rerender(
      <QuickMessageMenu
        bindings={DEFAULT_KEY_BINDINGS}
        onSend={onSend}
        onClose={onClose}
        active={false}
      />
    )
    press('Digit1')
    press('Escape')
    expect(screen.getByRole('button', { name: /Need help/ })).toBeDisabled()
    expect(onSend).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('the quick message list’s keys beside the others', () => {
  it('Esc still closes it while paused, when messages can’t be sent', () => {
    const onSend = vi.fn()
    const onClose = vi.fn()
    render(
      <QuickMessageMenu
        bindings={DEFAULT_KEY_BINDINGS}
        onSend={onSend}
        onClose={onClose}
        active={false}
        escActive
      />
    )
    expect(press('Digit1').defaultPrevented).toBe(false)
    expect(onSend).not.toHaveBeenCalled()
    expect(press('Escape').defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('leaves a digit bound to a game action to that action', () => {
    const onSend = vi.fn()
    const bindings: KeyBindings = { ...DEFAULT_KEY_BINDINGS, interact: ['KeyE', 'Digit1'] }
    render(<QuickMessageMenu bindings={bindings} onSend={onSend} onClose={() => {}} active />)
    expect(press('Digit1').defaultPrevented).toBe(false)
    expect(onSend).not.toHaveBeenCalled()
    // The number pad's 1 still sends the first message.
    press('Numpad1')
    expect(onSend).toHaveBeenCalledWith('illTakeOrder')
  })

  it('one Esc closes one thing: an Esc another overlay took is left alone', () => {
    const onClose = vi.fn()
    render(
      <QuickMessageMenu
        bindings={DEFAULT_KEY_BINDINGS}
        onSend={() => {}}
        onClose={onClose}
        active
      />
    )
    const taken = new KeyboardEvent('keydown', { code: 'Escape', cancelable: true })
    taken.preventDefault()
    act(() => {
      window.dispatchEvent(taken)
    })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('the order list leaves an Esc another overlay took', () => {
    const onClose = vi.fn()
    render(
      <OrdersPanel
        tickets={[]}
        selected={null}
        onSelect={() => {}}
        onClaim={() => {}}
        onClose={onClose}
        bindings={DEFAULT_KEY_BINDINGS}
        partnerName="Rosa"
        escActive
        claimsEnabled
      />
    )
    const taken = new KeyboardEvent('keydown', { code: 'Escape', cancelable: true })
    taken.preventDefault()
    act(() => {
      window.dispatchEvent(taken)
    })
    expect(onClose).not.toHaveBeenCalled()
    press('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('the feed', () => {
  function scene(): GameState {
    const game = createGame(2)
    return {
      ...game,
      players: game.players.map((p) =>
        p.id === 'p1' ? { ...p, x: 5500, y: 2500, facingX: 0, facingY: -1 } : p
      ),
    }
  }

  it('says who pinged what, and each quick message, with icons, for both players', () => {
    const channel = createSignalChannel({ selfId: 'p1', now: () => 0 })
    render(<SignalFeed board={channel.board} names={NAMES} />)
    const state = scene()
    act(() => {
      channel.send({ kind: 'ping' }, state)
      channel.receive(
        {
          kind: 'message',
          message: 'paintReady',
          target: { kind: 'station', stationId: 'shaker-1', slot: 0 },
        },
        state,
        false
      )
      channel.receive({ kind: 'message', message: 'checkWarehouse', target: null }, state, false)
    })
    const lines = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(lines).toEqual([
      '◎ You pinged the lid station',
      '★ Rosa: Paint is ready (the shaker)',
      '⌂ Rosa: Check warehouse',
    ])
    expect(screen.getByRole('log')).toHaveAttribute('aria-live', 'polite')
  })

  it('shows the rate limit note, and lets lines go once their time is up', () => {
    vi.useFakeTimers()
    try {
      let now = 0
      const channel = createSignalChannel({ selfId: 'p1', now: () => now })
      render(<SignalFeed board={channel.board} names={NAMES} />)
      const state = scene()
      act(() => {
        for (let i = 0; i <= NET_CONFIG.signalLimit; i++) channel.send({ kind: 'ping' }, state)
      })
      expect(screen.getByRole('status')).toHaveTextContent(SIGNAL_LIMIT_NOTE)
      expect(screen.getAllByRole('listitem')).toHaveLength(NET_CONFIG.signalLimit)
      now = SIGNAL_CONFIG.showMs
      act(() => vi.advanceTimersByTime(500))
      expect(screen.queryByRole('listitem')).toBeNull()
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('words: pings, messages with and without a target, the partner’s name', () => {
    const ping = { kind: 'ping' as const, target: { kind: 'order' as const, orderNumber: 3 } }
    expect(signalText({ signal: ping, subject: 'order #3', self: false, from: 'p1' }, NAMES)).toBe(
      'Jacob pinged order #3'
    )
    expect(
      signalText(
        {
          signal: { kind: 'message', message: 'needHelp', target: null },
          subject: null,
          self: true,
          from: 'p1',
        },
        NAMES
      )
    ).toBe('You: Need help')
  })
})

describe('pinging from the HUD', () => {
  const ticket: TicketHud = {
    orderNumber: 4,
    customerId: 'customer-4',
    daySeed: 1,
    day: 1,
    items: [],
    total: 26,
    status: 'toDo',
    patienceSeconds: 60,
    patienceTotalSeconds: 100,
    mood: 'happy',
    mine: false,
    partners: false,
  }

  it('a ticket in the order list has a Ping button', () => {
    const onPing = vi.fn()
    const { rerender } = render(
      <OrdersPanel
        tickets={[ticket]}
        selected={null}
        onSelect={() => {}}
        onClaim={() => {}}
        onClose={() => {}}
        bindings={DEFAULT_KEY_BINDINGS}
        partnerName="Rosa"
        escActive
        claimsEnabled
        onPing={onPing}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Ping order 4 to Rosa' }))
    expect(onPing).toHaveBeenCalledWith(4)
    rerender(
      <OrdersPanel
        tickets={[ticket]}
        selected={null}
        onSelect={() => {}}
        onClaim={() => {}}
        onClose={() => {}}
        bindings={DEFAULT_KEY_BINDINGS}
        partnerName="Rosa"
        escActive
        claimsEnabled={false}
        onPing={onPing}
      />
    )
    expect(screen.getByRole('button', { name: 'Ping order 4 to Rosa' })).toBeDisabled()
  })

  it('a stock warning has a Ping button', () => {
    const onPing = vi.fn()
    render(
      <StockWarnings
        warnings={[{ product: 'blue', amount: 0, level: 'out' }]}
        onPing={onPing}
        pingEnabled
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Ping the Blue shortage to your partner' }))
    expect(onPing).toHaveBeenCalledWith('blue')
  })
})

describe('edge arrows for pings off screen', () => {
  const view = { width: 800, height: 600 }

  it('none while the ping is on screen', () => {
    expect(edgeArrow({ x: 400, y: 300 }, view, 40)).toBeNull()
    expect(edgeArrow({ x: 760, y: 560 }, view, 40)).toBeNull()
  })

  it('at the edge towards it, pointing at it', () => {
    expect(edgeArrow({ x: 2000, y: 300 }, view, 40)).toEqual({ x: 760, y: 300, angle: 0 })
    const up = edgeArrow({ x: 400, y: -500 }, view, 40)!
    expect(up.x).toBeCloseTo(400)
    expect(up.y).toBeCloseTo(40)
    expect(up.angle).toBeCloseTo(-Math.PI / 2)
    // Diagonal: whichever edge the line reaches first.
    const corner = edgeArrow({ x: -1000, y: 1700 }, view, 40)!
    expect(corner.y).toBeCloseTo(560)
    expect(corner.x).toBeGreaterThan(40)
    expect(corner.x).toBeLessThan(400)
  })
})
