import { act, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../../src/App'
import { createFakeNetwork } from '../../src/net'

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
    fireEvent.click(hostView.getByRole('button', { name: 'Ready up' }))
    fireEvent.click(guestView.getByRole('button', { name: 'Ready up' }))
    await settle(network)
    expect(guestView.getByText('Waiting for the host to start…')).toBeInTheDocument()
    fireEvent.click(hostView.getByRole('button', { name: 'Start game' }))
    await settle(network)
    expect(hostView.getByText(/The shop is open/)).toBeInTheDocument()
    expect(guestView.getByText(/The shop is open/)).toBeInTheDocument()

    // The host leaves: the guest is told.
    fireEvent.click(hostView.getByRole('button', { name: 'Leave room' }))
    await settle(network)
    expect(guestView.getByRole('alert')).toHaveTextContent('The host closed the room.')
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
