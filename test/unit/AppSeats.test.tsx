import { act, fireEvent, render, within } from '@testing-library/react'
import App from '../../src/App'
import { NET_CONFIG, createFakeNetwork, peerIdForRoom } from '../../src/net'
import type { ClaimSeat, LobbyView, NetGame, SeatStorage } from '../../src/session'
import { manualTimers } from './netHelpers'
// Loaded up front (the stub below): the screen is lazy (`React.lazy`), and loading it on first use
// takes real time, which no fake clock covers. Cached, it renders as soon as the game starts.
import '../../src/ui/OnlineGameScreen'

// The real game screen loads PixiJS, which needs WebGL; jsdom has none.
vi.mock('../../src/ui/OnlineGameScreen', () => ({
  default: ({ game, view, onLeave }: { game: NetGame; view: LobbyView; onLeave: () => void }) => (
    <div>
      <h1>Online game (stub)</h1>
      <p>
        {game.role} plays {game.selfId} with{' '}
        {view.lobby?.players.map((p) => `${p.id}:${p.name}:${p.apron}`).join(' ')}
      </p>
      <button type="button" onClick={onLeave}>
        Leave game
      </button>
    </div>
  ),
}))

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
  const peer = vi.fn(network.transport)
  const tabs = vi.fn(network.transport)
  const open = (query: string) => {
    window.history.replaceState(null, '', `/${query}`)
    return within(
      render(
        <App
          createTransport={peer}
          createTabTransport={tabs}
          seatOptions={{ storage, claimSeat, timers: clock.timers }}
        />
      ).container
    )
  }
  const settle = async (ms = 0) => {
    await act(async () => {
      await network.flush()
      clock.advance(ms)
      await network.flush()
    })
  }
  return { network, clock, held, peer, tabs, open, settle }
}

describe('seat shortcuts', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('put two tabs straight into a game together, seat 2 first', async () => {
    const s = setup()
    const two = s.open('?seat=2')
    await s.settle()
    expect(two.getByRole('heading', { name: 'Seat 2' })).toBeInTheDocument()
    expect(two.getByRole('status')).toHaveTextContent('Waiting for seat 1…')
    await s.settle(NET_CONFIG.seatRetryMs)
    const one = s.open('?seat=1')
    await s.settle()
    await s.settle(NET_CONFIG.seatRetryMs)
    expect(one.getByText(/host plays p1 with/)).toHaveTextContent('p1:Seat 1:teal p2:Seat 2:orange')
    expect(two.getByText(/guest plays p2 with/)).toBeInTheDocument()
    expect(s.network.listeningIds()).toEqual([peerIdForRoom(NET_CONFIG.seatRoomCode)])
    expect(s.tabs).toHaveBeenCalledTimes(2)
    expect(s.peer).not.toHaveBeenCalled()
  })

  it('use PeerJS with &net=peer', async () => {
    const s = setup()
    const one = s.open('?seat=1&net=peer')
    await s.settle()
    const two = s.open('?seat=2&net=peer')
    await s.settle()
    expect(one.getByText(/host plays p1/)).toBeInTheDocument()
    expect(two.getByText(/guest plays p2/)).toBeInTheDocument()
    expect(s.peer).toHaveBeenCalledTimes(2)
    expect(s.tabs).not.toHaveBeenCalled()
  })

  it('refuse a second tab for the same seat', async () => {
    const s = setup()
    const first = s.open('?seat=1')
    await s.settle()
    const again = s.open('?seat=1')
    await s.settle()
    expect(again.getByRole('alert')).toHaveTextContent('Seat 1 is already open in another tab')
    // Once the first tab gives the seat up, Try again takes it.
    fireEvent.click(first.getByRole('button', { name: 'Back to menu' }))
    await s.settle()
    fireEvent.click(again.getByRole('button', { name: 'Try again' }))
    await s.settle()
    expect(again.queryByRole('alert')).toBeNull()
    expect(again.getByRole('status')).toHaveTextContent('Waiting for seat 2…')
  })

  it('go back to a plain menu and give the seat up', async () => {
    const s = setup()
    const one = s.open('?seat=1&net=peer')
    await s.settle()
    fireEvent.click(one.getByRole('button', { name: 'Back to menu' }))
    expect(one.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
    expect(window.location.search).toBe('')
    expect(s.held.size).toBe(0)
    expect(s.network.listeningIds()).toEqual([])
  })

  it('fall back to the menu for an unknown seat', () => {
    const s = setup()
    const view = s.open('?seat=3')
    expect(view.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
    expect(s.tabs).not.toHaveBeenCalled()
  })
})
