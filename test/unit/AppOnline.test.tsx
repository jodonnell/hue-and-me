import { act, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../../src/App'
import { createFakeNetwork } from '../../src/net'
import type { LobbyView, NetGame } from '../../src/session'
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
      {view.error && <p role="alert">{view.error}</p>}
      <button type="button" onClick={onLeave}>
        Leave game
      </button>
    </div>
  ),
}))

async function settle(network: ReturnType<typeof createFakeNetwork>) {
  await act(async () => {
    await network.flush()
  })
}

describe('online lobby screens', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('lets a host and a guest meet, set up and start', async () => {
    const network = createFakeNetwork()
    const hostView = within(render(<App createTransport={network.transport} />).container)
    const guestView = within(render(<App createTransport={network.transport} />).container)

    // The host opens a room.
    fireEvent.click(hostView.getByRole('button', { name: /^Host Game/ }))
    expect(hostView.getByRole('status')).toHaveTextContent('Opening a room')
    await settle(network)
    const code = hostView.getByLabelText(/^Room code/).textContent ?? ''
    expect(code).toMatch(/^[A-Z2-9]{6}$/)
    expect(hostView.getByLabelText('Invite link')).toHaveValue(
      `http://localhost:3000/?room=${code}`
    )
    expect(hostView.getByRole('button', { name: 'Start game' })).toBeDisabled()

    // The guest types the code (lower case, with a dash) and joins.
    fireEvent.click(guestView.getByRole('button', { name: /^Join Game/ }))
    fireEvent.change(guestView.getByLabelText('Room code'), {
      target: { value: `${code.slice(0, 3).toLowerCase()}-${code.slice(3)}` },
    })
    fireEvent.click(guestView.getByRole('button', { name: 'Join' }))
    await settle(network)
    for (const view of [hostView, guestView]) {
      const players = within(view.getByRole('list', { name: 'Players' })).getAllByRole('listitem')
      expect(players.map((p) => p.textContent)).toEqual([
        expect.stringContaining('Player 1'),
        expect.stringContaining('Player 2'),
      ])
    }

    // The guest renames themselves; the host sees it.
    const nameInput = guestView.getByLabelText('Your name')
    fireEvent.change(nameInput, { target: { value: 'Theo' } })
    fireEvent.blur(nameInput)
    await settle(network)
    expect(hostView.getByRole('list', { name: 'Players' })).toHaveTextContent('Theo')

    // The host's apron is taken for the guest.
    expect(guestView.getByRole('button', { name: /^Teal apron/ })).toBeDisabled()
    expect(guestView.getByRole('button', { name: /^Orange apron/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    // Both ready up; the host starts.
    fireEvent.click(hostView.getByRole('button', { name: 'Ready' }))
    await settle(network)
    // The shared Ready control (6.3): the host sees whom it waits for, the guest the host's check.
    expect(hostView.getByRole('button', { name: 'Ready ✓' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(hostView.getByText('Waiting for Theo…')).toBeInTheDocument()
    expect(
      within(guestView.getByRole('list', { name: 'Who is ready' })).getByText('Player 1')
        .parentElement
    ).toHaveClass('is-ready')
    fireEvent.click(guestView.getByRole('button', { name: 'Ready' }))
    await settle(network)
    expect(guestView.getByText('Waiting for the host to start…')).toBeInTheDocument()
    fireEvent.click(hostView.getByRole('button', { name: 'Start game' }))
    await settle(network)
    // Both go into the game: lobby players are the sim's players, with their names and aprons.
    expect(hostView.getByText(/host plays p1 with/)).toHaveTextContent(
      'p1:Player 1:teal p2:Theo:orange'
    )
    expect(guestView.getByText(/guest plays p2 with/)).toHaveTextContent(
      'p1:Player 1:teal p2:Theo:orange'
    )

    // The host leaves: the guest is told, on the game screen.
    fireEvent.click(hostView.getByRole('button', { name: 'Leave game' }))
    await settle(network)
    expect(guestView.getByRole('alert')).toHaveTextContent('The host closed the room.')
    fireEvent.click(guestView.getByRole('button', { name: 'Leave game' }))
    expect(guestView.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
  })

  it('checks the code before trying to join', () => {
    render(<App createTransport={createFakeNetwork().transport} />)
    fireEvent.click(screen.getByRole('button', { name: /^Join Game/ }))
    fireEvent.change(screen.getByLabelText('Room code'), { target: { value: 'O0O' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    expect(screen.getByRole('alert')).toHaveTextContent('A room code is 6 letters and numbers')
  })

  it('opens Join Game from an invite link and tidies the address on the way out', () => {
    window.history.replaceState(null, '', '/?room=abc234')
    render(<App createTransport={createFakeNetwork().transport} />)
    expect(screen.getByRole('heading', { name: 'Join Game' })).toBeInTheDocument()
    expect(screen.getByLabelText('Room code')).toHaveValue('ABC234')
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(window.location.search).toBe('')
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
    // The used invite doesn't come back the next time Join Game opens.
    fireEvent.click(screen.getByRole('button', { name: /^Join Game/ }))
    expect(screen.getByLabelText('Room code')).toHaveValue('')
  })

  it('shows why joining failed', async () => {
    const network = createFakeNetwork()
    render(<App createTransport={network.transport} />)
    fireEvent.click(screen.getByRole('button', { name: /^Join Game/ }))
    fireEvent.change(screen.getByLabelText('Room code'), { target: { value: 'ABC234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    expect(screen.getByRole('status')).toHaveTextContent('Connecting to room ABC234')
    await settle(network)
    expect(screen.getByRole('alert')).toHaveTextContent('No room with code ABC234 is open')
  })
})
