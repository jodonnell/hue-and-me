import { act, render, within } from '@testing-library/react'
import App from '../../src/App'
import { NET_CONFIG, createFakeNetwork } from '../../src/net'
import {
  DEFAULT_KEY_BINDINGS,
  createSettingsStore,
  type ClaimSeat,
  type SeatStorage,
  type SettingsStore,
} from '../../src/session'
import { manualTimers } from './netHelpers'
// Loaded up front: the game screen is lazy (`React.lazy`), and loading it on first use takes real
// time (seconds on a busy machine), which no fake clock covers. Cached, it renders as soon as the
// session reaches the game.
import '../../src/ui/OnlineGameScreen'

// The real game screen runs; only the Pixi view (WebGL) is left out.
vi.mock('@/src/render', () => ({
  mountGameView: () => ({ ready: new Promise<void>(() => {}), destroy: () => {} }),
}))

/**
 * Two `?seat=` tabs over the in-memory network, sharing a manual clock, each with its own
 * settings (as two browsers would have).
 */
function setup() {
  const network = createFakeNetwork()
  const clock = manualTimers()
  const data = new Map<string, string>()
  const storage: SeatStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  }
  const held = new Set<number>()
  const claimSeat: ClaimSeat = async (seat) => {
    if (held.has(seat)) return null
    held.add(seat)
    return () => held.delete(seat)
  }
  const open = (query: string, settings: SettingsStore) => {
    window.history.replaceState(null, '', `/${query}`)
    return within(
      render(
        <App
          createTransport={network.transport}
          createTabTransport={network.transport}
          seatOptions={{ storage, claimSeat, timers: clock.timers, now: clock.now }}
          settings={settings}
        />
      ).container
    )
  }
  /** Moves time on in game ticks, delivering messages as it goes. */
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      await act(async () => {
        clock.advance(Math.min(50, ms - t))
        await network.flush()
      })
    }
  }
  return { open, run, network }
}

function key(type: 'keydown' | 'keyup', code: string) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true }))
  })
}

async function hold(run: (ms: number) => Promise<void>, codes: string[], ms: number) {
  for (const code of codes) key('keydown', code)
  await run(ms)
  for (const code of codes) key('keyup', code)
}

describe('remapped keys in a networked game', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it("drive the guest with its own keys, and the host's second cancel key opens the menu", async () => {
    const s = setup()
    const hostSettings = createSettingsStore(null)
    hostSettings.update({ bindings: { ...DEFAULT_KEY_BINDINGS, cancel: ['Escape', 'KeyP'] } })
    const guestSettings = createSettingsStore(null)
    // Its own keys only (both tabs hear every key in one jsdom window): IJKL to walk, R to act.
    guestSettings.update({
      bindings: {
        ...DEFAULT_KEY_BINDINGS,
        moveUp: ['KeyI'],
        moveDown: ['KeyK'],
        moveLeft: ['KeyJ'],
        moveRight: ['KeyL'],
        interact: ['KeyR'],
      },
    })
    const one = s.open('?seat=1', hostSettings)
    await s.run(0)
    const two = s.open('?seat=2', guestSettings)
    await s.run(NET_CONFIG.seatRetryMs)
    const guestHud = two.getByRole('region', { name: 'Player status' })
    one.getByRole('region', { name: 'Player status' })
    // Day 1 before opening: both mark ready, the host opens the store, and it counts down.
    expect(one.getByRole('timer')).toHaveTextContent('Before opening')
    act(() => two.getByRole('button', { name: 'Ready' }).click())
    act(() => one.getByRole('button', { name: 'Ready' }).click())
    await s.run(300)
    expect(two.queryByRole('button', { name: 'Open the store' })).toBeNull()
    expect(two.getByText(/Waiting for Seat 1 to open the store/)).toBeInTheDocument()
    act(() => one.getByRole('button', { name: 'Open the store' }).click())
    await s.run(3200)
    expect(two.getByRole('timer')).toHaveTextContent(/Open · (4:00|3:5\d)/)

    // The guest (p2, spawning at 7,5) walks north (screen up+right), then west (up+left) to the
    // can supply.
    await hold(s.run, ['KeyI', 'KeyL'], 800)
    await hold(s.run, ['KeyI', 'KeyJ'], 1800)
    await s.run(200)
    expect(guestHud).toHaveTextContent('R Take an empty can')

    // E is no longer the guest's key; R is. Commands aren't predicted, so the can in the guest's
    // hands comes from the host's state.
    key('keydown', 'KeyE')
    key('keyup', 'KeyE')
    await s.run(300)
    expect(guestHud).toHaveTextContent('Hands free')
    key('keydown', 'KeyR')
    key('keyup', 'KeyR')
    await s.run(300)
    expect(guestHud).toHaveTextContent('Carrying: Empty can')

    // The host's second cancel key opens its game menu.
    key('keydown', 'KeyP')
    await s.run(100)
    expect(await one.findByRole('heading', { name: 'Game menu' })).toBeInTheDocument()
    // The controls help is in the game menu (6.2), folded, with this player's keys.
    const help = one.getByText('Controls').closest('details')
    expect(help).not.toHaveAttribute('open')
    expect(help).toHaveTextContent(/Interact \(E or Space\) does everything/)
  })
})
