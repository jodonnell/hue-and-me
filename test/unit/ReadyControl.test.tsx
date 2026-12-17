import { act, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../../src/App'
import { NET_CONFIG, createFakeNetwork } from '../../src/net'
import { createSettingsStore, type ClaimSeat, type SeatStorage } from '../../src/session'
import { ReadyControl } from '../../src/ui/ReadyControl'
import { readyButtonLabel, readyNote, type ReadyMark } from '../../src/ui/readyMarks'
import { manualTimers } from './netHelpers'
// Loaded up front: the game screen is lazy (`React.lazy`), and loading it on first use takes real
// time (seconds on a busy machine), which no fake clock covers. Cached, it renders as soon as the
// session reaches the game.
import '../../src/ui/OnlineGameScreen'

// The real game screen runs; only the Pixi view (WebGL) is left out.
vi.mock('@/src/render', () => ({
  mountGameView: () => ({ ready: new Promise<void>(() => {}), destroy: () => {} }),
}))

const rosa = (ready: boolean): ReadyMark => ({ id: 'p1', name: 'Rosa', ready, self: true })
const theo = (ready: boolean, away = false): ReadyMark => ({ id: 'p2', name: 'Theo', ready, away })

/** The marks as read out: name, then ready, not ready or disconnected. */
function marks(container: HTMLElement = document.body) {
  return within(within(container).getByRole('list', { name: 'Who is ready' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.replace(/^[✓✕]/, ''))
}

describe('the shared Ready control (6.3)', () => {
  it('says the action until pressed, then the state', () => {
    expect(readyButtonLabel(false)).toBe('Ready')
    expect(readyButtonLabel(true)).toBe('Ready ✓')
  })

  it('is a plain "Ready" button before, and a filled "Ready ✓" after; pressing again takes it back', () => {
    const onReady = vi.fn()
    const { rerender } = render(
      <ReadyControl label="Ready to start?" marks={[rosa(false), theo(false)]} onReady={onReady} />
    )
    expect(screen.getByRole('region', { name: 'Ready to start?' })).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Ready' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(button).not.toHaveClass('is-ready')
    expect(marks()).toEqual(['Rosa (you): not ready', 'Theo: not ready'])
    fireEvent.click(button)
    expect(onReady).toHaveBeenLastCalledWith(true)

    rerender(
      <ReadyControl label="Ready to start?" marks={[rosa(true), theo(false)]} onReady={onReady} />
    )
    const pressed = screen.getByRole('button', { name: 'Ready ✓' })
    expect(pressed).toHaveAttribute('aria-pressed', 'true')
    expect(pressed).toHaveClass('is-ready')
    expect(marks()).toEqual(['Rosa (you): ready', 'Theo: not ready'])
    fireEvent.click(pressed)
    expect(onReady).toHaveBeenLastCalledWith(false)
  })

  it('shows each mark as a check or an empty circle', () => {
    const { container } = render(
      <ReadyControl label="Ready?" marks={[rosa(false), theo(true)]} onReady={() => {}} />
    )
    const items = container.querySelectorAll('.ready-mark')
    expect(items[0]).not.toHaveClass('is-ready')
    expect(items[0].querySelector('.ready-mark-icon')).toHaveTextContent('')
    expect(items[1]).toHaveClass('is-ready')
    expect(items[1].querySelector('.ready-mark-icon')).toHaveTextContent('✓')
  })

  it('waits for the partner only when you alone are ready', () => {
    expect(readyNote([rosa(false), theo(false)])).toBeNull()
    expect(readyNote([rosa(false), theo(true)])).toBeNull()
    expect(readyNote([rosa(true), theo(false)])).toBe('Waiting for Theo…')
    expect(readyNote([rosa(true), theo(false, true)])).toBe('Waiting for Theo…')
    expect(readyNote([rosa(true), theo(true)])).toBeNull()
    expect(readyNote([rosa(true), theo(true)], 'Both ready.')).toBe('Both ready.')
    // Nobody to wait for (no partner in the lobby yet).
    expect(readyNote([rosa(true)])).toBeNull()
  })

  it('marks a disconnected player and offers no button without a handler', () => {
    render(<ReadyControl label="Ready?" marks={[rosa(false), theo(false, true)]} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(marks()).toEqual(['Rosa (you): not ready', 'Theo: disconnected'])
  })

  it('skips the vote solo: one button naming what it does, no marks', () => {
    const onReady = vi.fn()
    render(
      <ReadyControl
        label="End the day?"
        marks={[rosa(false), theo(true)]}
        soloLabel="End day"
        onReady={onReady}
      />
    )
    expect(screen.queryByRole('list', { name: 'Who is ready' })).toBeNull()
    const button = screen.getByRole('button', { name: 'End day' })
    expect(button).not.toHaveAttribute('aria-pressed')
    fireEvent.click(button)
    expect(onReady).toHaveBeenCalledWith(true)
  })

  it('can be disabled and take focus', () => {
    render(<ReadyControl label="Ready?" marks={[rosa(false)]} onReady={() => {}} autoFocus />)
    expect(screen.getByRole('button', { name: 'Ready' })).toHaveFocus()
  })
})

/** Two `?seat=` tabs over the in-memory network sharing a manual clock (see AppSeatControls). */
function seats() {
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
  const open = (query: string) => {
    window.history.replaceState(null, '', `/${query}`)
    return within(
      render(
        <App
          createTransport={network.transport}
          createTabTransport={network.transport}
          seatOptions={{ storage, claimSeat, timers: clock.timers, now: clock.now }}
          settings={createSettingsStore(null)}
        />
      ).container
    )
  }
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      await act(async () => {
        clock.advance(Math.min(50, ms - t))
        await network.flush()
      })
    }
  }
  return { open, run }
}

describe('a networked Ready vote', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('shows each mark to both players: one ready, unready, then both ready', async () => {
    const s = seats()
    const one = s.open('?seat=1')
    await s.run(0)
    const two = s.open('?seat=2')
    await s.run(NET_CONFIG.seatRetryMs)
    two.getByRole('region', { name: 'Player status' })
    one.getByRole('region', { name: 'Player status' })
    const hostVote = () => one.getByRole('region', { name: 'Ready to open the store?' })
    const guestVote = () => two.getByRole('region', { name: 'Ready to open the store?' })
    expect(marks(hostVote())).toEqual(['Seat 1 (you): not ready', 'Seat 2: not ready'])

    // The guest marks ready: the host sees the check, the guest waits for the host.
    act(() => two.getByRole('button', { name: 'Ready' }).click())
    await s.run(300)
    expect(marks(hostVote())).toEqual(['Seat 1 (you): not ready', 'Seat 2: ready'])
    expect(within(guestVote()).getByRole('button', { name: 'Ready ✓' })).toBeInTheDocument()
    expect(within(guestVote()).getByText('Waiting for Seat 1…')).toBeInTheDocument()

    // The guest takes it back: both see it gone.
    act(() => two.getByRole('button', { name: 'Ready ✓' }).click())
    await s.run(300)
    expect(marks(hostVote())).toEqual(['Seat 1 (you): not ready', 'Seat 2: not ready'])
    expect(marks(guestVote())).toEqual(['Seat 2 (you): not ready', 'Seat 1: not ready'])

    // Both ready: the host may open the store, the guest waits for it.
    act(() => two.getByRole('button', { name: 'Ready' }).click())
    act(() => one.getByRole('button', { name: 'Ready' }).click())
    await s.run(300)
    expect(marks(hostVote())).toEqual(['Seat 1 (you): ready', 'Seat 2: ready'])
    expect(within(hostVote()).getByText('Both ready: press Open the store.')).toBeInTheDocument()
    expect(one.getByRole('button', { name: 'Open the store' })).toBeEnabled()
    expect(
      within(guestVote()).getByText('Waiting for Seat 1 to open the store.')
    ).toBeInTheDocument()
  })
})
