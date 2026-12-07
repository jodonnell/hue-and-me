import { act, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../../src/App'
import {
  NET_CONFIG,
  createFakeNetwork,
  recordAttempts,
  type Connection,
  type Transport,
} from '../../src/net'
import { createGuestLobby, createHostLobby, type LobbyView, type NetGame } from '../../src/session'
import { manualTimers, memoryStorage, scriptedBytes } from './netHelpers'
import { createRejoinTokens } from '../../src/session'

// The real game screen loads PixiJS, which needs WebGL; jsdom has none.
vi.mock('../../src/ui/OnlineGameScreen', () => ({
  default: ({ view }: { game: NetGame; view: LobbyView }) => <p>Online game {view.phase}</p>,
}))

const tokens = () => createRejoinTokens(memoryStorage())

describe("the lobby's connection report", () => {
  it("tells a failed join's stage and error, and the guest's build and browser", async () => {
    const network = createFakeNetwork()
    const clock = manualTimers()
    const guest = createGuestLobby({
      transport: network.transport(),
      roomCode: 'ABC234',
      timers: clock.timers,
      now: clock.now,
      tokens: tokens(),
    })
    await network.flush()
    expect(guest.getView().phase).toBe('ended')
    const text = guest.connectionReport()
    expect(text).toMatch(/^Hue And Me connection details\n/)
    expect(text).toContain('Build: dev (protocol ')
    expect(text).toMatch(/Browser: .+ on .+/)
    expect(text).toContain('Role: guest, room ABC234, ended (peerUnavailable)')
    expect(text).toContain('Transport: in-memory (tests)')
    expect(text).toContain(
      'failed at offer/answer (peerUnavailable: No peer is listening on hue-and-me-ABC234.)'
    )
  })

  it('shows both sides of a join that worked', async () => {
    const network = createFakeNetwork()
    const clock = manualTimers()
    const host = createHostLobby({
      transport: network.transport(),
      randomBytes: scriptedBytes(NET_CONFIG.roomCodeAlphabet, ['HUE234']),
      timers: clock.timers,
      now: clock.now,
    })
    await network.flush()
    expect(host.connectionReport()).toContain('No guest has tried to connect yet.')
    const guest = createGuestLobby({
      transport: network.transport(),
      roomCode: 'HUE234',
      timers: clock.timers,
      now: clock.now,
      tokens: tokens(),
    })
    await network.flush()
    expect(guest.getView().phase).toBe('lobby')
    const hostText = host.connectionReport()
    expect(hostText).toContain('Role: host, room HUE234, lobby')
    expect(hostText).toContain('Broker:\n  +0.00s listening')
    expect(hostText).toMatch(/Attempt 1 \(incoming guest, started .*\): opened after 0\.00s/)
    expect(guest.connectionReport()).toMatch(/Attempt 1 \(join, .*\): opened after 0\.00s/)
    host.leave()
    guest.leave()
  })

  it('says when the guest gave up waiting, rather than the connection failing', async () => {
    const clock = manualTimers()
    // A host that never answers: connect waits until it is aborted.
    const silent: Transport = recordAttempts(
      {
        listen: () => Promise.reject(new Error('unused')),
        connect: (_id, options) =>
          new Promise<Connection>((_resolve, reject) =>
            options?.signal?.addEventListener('abort', () => reject(new Error('cancelled')))
          ),
      },
      'memory'
    )
    const guest = createGuestLobby({
      transport: silent,
      roomCode: 'ABC234',
      timers: clock.timers,
      now: clock.now,
      tokens: tokens(),
    })
    await Promise.resolve()
    clock.advance(NET_CONFIG.connectTimeoutMs)
    await Promise.resolve()
    expect(guest.getView().phase).toBe('ended')
    expect(guest.connectionReport()).toContain(
      `given up at offer/answer (timed out after ${NET_CONFIG.connectTimeoutMs / 1000} s)`
    )
  })

  it('still makes a report with a transport that records nothing', async () => {
    const guest = createGuestLobby({
      transport: {
        listen: () => Promise.reject(new Error('unused')),
        connect: () => Promise.reject(new Error('no network')),
      },
      roomCode: 'ABC234',
      tokens: tokens(),
    })
    await Promise.resolve()
    await Promise.resolve()
    const text = guest.connectionReport()
    expect(text).toContain('Transport: unknown (records no details)')
    expect(text).toContain('No attempts yet.')
  })
})

describe('the Copy connection details button', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard')
    window.history.replaceState(null, '', '/')
  })

  async function settle(network: ReturnType<typeof createFakeNetwork>) {
    await act(async () => {
      await network.flush()
    })
  }

  function failedJoin() {
    const network = createFakeNetwork()
    render(<App createTransport={network.transport} />)
    fireEvent.click(screen.getByRole('button', { name: /^Join Game/ }))
    fireEvent.change(screen.getByLabelText('Room code'), { target: { value: 'ABC234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    return network
  }

  it('copies the report from the join error screen', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await settle(failedJoin())
    expect(screen.getByRole('alert')).toHaveTextContent('No room with code ABC234 is open')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy connection details' }))
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = (writeText.mock.calls[0] as unknown as [string])[0]
    expect(copied).toContain('Hue And Me connection details')
    expect(copied).toContain('Role: guest, room ABC234, ended (peerUnavailable)')
    expect(screen.getByRole('status')).toHaveTextContent('Connection details copied')
  })

  it('shows the report as text to copy by hand where the clipboard is unavailable', async () => {
    await settle(failedJoin())
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy connection details' }))
    })
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't copy here")
    const text = screen.getByLabelText('Connection details') as HTMLTextAreaElement
    expect(text.value).toContain('failed at offer/answer (peerUnavailable')
    expect(text).toHaveFocus()
  })

  it('is in the lobby for both the host and the guest', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const network = createFakeNetwork()
    const hostView = within(render(<App createTransport={network.transport} />).container)
    const guestView = within(render(<App createTransport={network.transport} />).container)
    fireEvent.click(hostView.getByRole('button', { name: /^Host Game/ }))
    await settle(network)
    const code = hostView.getByLabelText(/^Room code/).textContent ?? ''
    fireEvent.click(guestView.getByRole('button', { name: /^Join Game/ }))
    fireEvent.change(guestView.getByLabelText('Room code'), { target: { value: code } })
    fireEvent.click(guestView.getByRole('button', { name: 'Join' }))
    await settle(network)
    expect(guestView.getByRole('list', { name: 'Players' })).toHaveTextContent('Player 2')

    await act(async () => {
      fireEvent.click(hostView.getByRole('button', { name: 'Copy connection details' }))
    })
    await act(async () => {
      fireEvent.click(guestView.getByRole('button', { name: 'Copy connection details' }))
    })
    const [hostText, guestText] = (writeText.mock.calls as unknown as [string][]).map((c) => c[0])
    expect(hostText).toContain(`Role: host, room ${code}, lobby`)
    expect(hostText).toContain('(incoming guest')
    expect(guestText).toContain(`Role: guest, room ${code}, lobby`)
    expect(guestText).toContain('(join')
  })
})
