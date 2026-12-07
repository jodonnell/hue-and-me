import { fireEvent, render, screen, within } from '@testing-library/react'
import type { LobbyView } from '../../src/session'
import { PausePanel } from '../../src/ui/PausePanel'

const BASE: LobbyView = {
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
}

function show(
  change: Partial<LobbyView>,
  handlers: Partial<Parameters<typeof PausePanel>[0]> = {}
) {
  const onLeave = vi.fn()
  const onResumeReady = vi.fn()
  const onRetry = vi.fn()
  render(
    <PausePanel
      view={{ ...BASE, ...change }}
      selfId="p1"
      onLeave={onLeave}
      onResumeReady={onResumeReady}
      onRetry={onRetry}
      {...handlers}
    />
  )
  return { onLeave, onResumeReady, onRetry }
}

function statuses() {
  return within(screen.getByRole('list', { name: 'Players' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
}

describe('pause panel', () => {
  it('shows nothing while the game runs', () => {
    const { container } = render(<PausePanel view={BASE} selfId="p1" onLeave={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says who is missing, with no Ready button until they are back', () => {
    show({
      pause: { away: ['p2'], ready: [], countdown: null },
      notice: 'Theo lost the connection. The game is paused until they are back.',
    })
    expect(screen.getByRole('heading', { name: 'Paused' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Theo lost the connection')
    expect(statuses()).toEqual(['Rosa (you)Not ready', 'TheoDisconnected'])
    expect(screen.queryByRole('button', { name: /Ready/ })).toBeNull()
  })

  it('asks both players to get ready, then counts down', () => {
    const { onResumeReady } = show({ pause: { away: [], ready: ['p2'], countdown: null } })
    expect(screen.getByRole('status')).toHaveTextContent('Press Ready when you are both set.')
    expect(statuses()).toEqual(['Rosa (you)Not ready', 'TheoReady'])
    const ready = screen.getByRole('button', { name: 'Ready' })
    expect(ready).toHaveFocus()
    fireEvent.click(ready)
    expect(onResumeReady).toHaveBeenCalledWith(true)
  })

  it('shows whom it waits for, and lets a player take the mark off', () => {
    const { onResumeReady } = show({ pause: { away: [], ready: ['p1'], countdown: null } })
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for Theo to be ready…')
    fireEvent.click(screen.getByRole('button', { name: 'Ready!' }))
    expect(onResumeReady).toHaveBeenCalledWith(false)
  })

  it('shows the countdown', () => {
    show({ pause: { away: [], ready: ['p1', 'p2'], countdown: 2 } })
    expect(screen.getByRole('status')).toHaveTextContent('Carrying on in 2…')
  })

  it('shows the guest trying to get back in', () => {
    show({
      role: 'guest',
      link: 'reconnecting',
      pause: { away: ['p1'], ready: [], countdown: null },
      notice: 'Lost the connection to Rosa. Trying to get back into the game…',
    })
    expect(screen.getByRole('status')).toHaveTextContent('Trying to get back')
    expect(screen.queryByRole('button', { name: /Ready/ })).toBeNull()
  })

  it('offers to try again once the guest gave up, or to leave', () => {
    const { onRetry, onLeave } = show({
      role: 'guest',
      link: 'lost',
      pause: { away: ['p1'], ready: [], countdown: null },
      notice: "Couldn't get back to Rosa.",
    })
    expect(screen.getByRole('heading', { name: 'Connection lost' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't get back to Rosa.")
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(onLeave).toHaveBeenCalled()
  })

  it('has no Ready button where readiness is automatic (seat shortcuts)', () => {
    show({ pause: { away: [], ready: [], countdown: null } }, { onResumeReady: undefined })
    expect(screen.queryByRole('button', { name: /Ready/ })).toBeNull()
  })
})
