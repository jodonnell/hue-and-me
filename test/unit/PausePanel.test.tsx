import { fireEvent, render, screen, within } from '@testing-library/react'
import type { LobbyView } from '../../src/session'
import { PausePanel } from '../../src/ui/PausePanel'
import { sampleSave } from './saveHelpers'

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
  campaign: null,
  saved: null,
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

/** Each player's mark as read out: name, then ready, not ready or disconnected. */
function statuses() {
  return within(screen.getByRole('list', { name: 'Who is ready' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.replace(/^[✓✕]/, ''))
}

describe('pause panel', () => {
  it('shows nothing while the game runs', () => {
    const { container } = render(<PausePanel view={BASE} selfId="p1" onLeave={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says who is missing, with no Ready button until they are back', () => {
    show({
      pause: { away: ['p2'], ready: [], countdown: null, menu: [], settings: [] },
      notice: 'Theo lost the connection. The game is paused until they are back.',
    })
    expect(screen.getByRole('heading', { name: 'Paused' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Theo lost the connection')
    expect(statuses()).toEqual(['Rosa (you): not ready', 'Theo: disconnected'])
    expect(screen.queryByRole('button', { name: /Ready/ })).toBeNull()
  })

  it('asks both players to get ready, then counts down', () => {
    const { onResumeReady } = show({
      pause: { away: [], ready: ['p2'], countdown: null, menu: [], settings: [] },
    })
    expect(screen.getByRole('status')).toHaveTextContent('The game is paused.')
    // The shared Ready control (6.3): the same layout and words as the lobby and day panel.
    expect(screen.getByRole('region', { name: 'Ready to carry on?' })).toBeInTheDocument()
    expect(statuses()).toEqual(['Rosa (you): not ready', 'Theo: ready'])
    const ready = screen.getByRole('button', { name: 'Ready' })
    expect(ready).toHaveAttribute('aria-pressed', 'false')
    // Enter presses it: it has the focus.
    expect(ready).toHaveFocus()
    fireEvent.click(ready)
    expect(onResumeReady).toHaveBeenCalledWith(true)
  })

  it('shows whom it waits for, and lets a player take the mark off', () => {
    const { onResumeReady } = show({
      pause: { away: [], ready: ['p1'], countdown: null, menu: [], settings: [] },
    })
    expect(screen.getByText('Waiting for Theo…')).toBeInTheDocument()
    expect(statuses()).toEqual(['Rosa (you): ready', 'Theo: not ready'])
    const ready = screen.getByRole('button', { name: 'Ready ✓' })
    expect(ready).toHaveAttribute('aria-pressed', 'true')
    expect(ready).toHaveClass('is-ready')
    fireEvent.click(ready)
    expect(onResumeReady).toHaveBeenCalledWith(false)
  })

  it('shows the countdown', () => {
    show({ pause: { away: [], ready: ['p1', 'p2'], countdown: 2, menu: [], settings: [] } })
    expect(screen.getByRole('status')).toHaveTextContent('Carrying on in 2…')
  })

  it('shows the guest trying to get back in', () => {
    show({
      role: 'guest',
      link: 'reconnecting',
      pause: { away: ['p1'], ready: [], countdown: null, menu: [], settings: [] },
      notice: 'Lost the connection to Rosa. Trying to get back into the game…',
    })
    expect(screen.getByRole('status')).toHaveTextContent('Trying to get back')
    expect(screen.queryByRole('button', { name: /Ready/ })).toBeNull()
  })

  it('offers to try again once the guest gave up, or to leave', () => {
    const { onRetry, onLeave } = show({
      role: 'guest',
      link: 'lost',
      pause: { away: ['p1'], ready: [], countdown: null, menu: [], settings: [] },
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
    show(
      { pause: { away: [], ready: [], countdown: null, menu: [], settings: [] } },
      { onResumeReady: undefined }
    )
    expect(screen.queryByRole('button', { name: /Ready/ })).toBeNull()
  })

  it("gives the host its menu: Resume, Save and Leave, and the save's code once saved", async () => {
    const onCloseMenu = vi.fn()
    const onSave = vi.fn()
    const { onLeave } = show(
      { pause: { away: [], ready: [], countdown: null, menu: ['p1' as const], settings: [] } },
      { onCloseMenu, onSave }
    )
    expect(screen.getByRole('heading', { name: 'Game menu' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ready/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(onCloseMenu).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Leave game' }))
    expect(onLeave).toHaveBeenCalled()
  })

  it('shows the host what was saved, with export buttons', () => {
    show(
      {
        pause: { away: [], ready: [], countdown: null, menu: ['p1' as const], settings: [] },
        saved: {
          save: sampleSave(),
          code: 'HUE1.00000000.AAAA',
          outcome: 'stored',
          delivered: true,
        },
      },
      { onCloseMenu: () => {}, onSave: () => {} }
    )
    expect(screen.getByText(/^Saved .*your partner got a copy/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download .hue' })).toBeInTheDocument()
  })

  it('tells the guest the host has the menu open, and that a copy was kept', () => {
    render(
      <PausePanel
        view={{
          ...BASE,
          role: 'guest',
          selfId: 'p2',
          pause: { away: [], ready: [], countdown: null, menu: ['p1'], settings: [] },
          saved: { save: sampleSave(), code: null, outcome: 'stored', delivered: true },
        }}
        selfId="p2"
        onLeave={() => {}}
        onResumeReady={() => {}}
      />
    )
    expect(screen.getByRole('heading', { name: 'Paused' })).toBeInTheDocument()
    expect(screen.getAllByRole('status')[0]).toHaveTextContent(
      "Rosa is in the game menu. The game carries on when they're done."
    )
    expect(screen.getByText(/A copy is in your Continue list/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ready|Save|Resume/ })).toBeNull()
  })

  it("tells the host when the partner hasn't had their copy yet", () => {
    show(
      {
        pause: { away: ['p2'], ready: [], countdown: null, menu: ['p1' as const], settings: [] },
        saved: { save: sampleSave(), code: null, outcome: 'stored', delivered: false },
      },
      { onCloseMenu: () => {}, onSave: () => {} }
    )
    expect(screen.getByText(/your partner will get a copy when they're back/)).toBeInTheDocument()
  })

  it("tells the guest when its copy wasn't kept", () => {
    const view = {
      role: 'guest' as const,
      pause: { away: [], ready: [], countdown: null, menu: ['p1' as const], settings: [] },
    }
    const { unmount } = render(
      <PausePanel
        view={{
          ...BASE,
          ...view,
          saved: { save: sampleSave(), code: null, outcome: 'newerKept', delivered: true },
        }}
        selfId="p2"
        onLeave={() => {}}
      />
    )
    expect(screen.getByText(/already has a later save of it/)).toBeInTheDocument()
    expect(screen.queryByText(/A copy is in your Continue list/)).toBeNull()
    unmount()
    render(
      <PausePanel
        view={{
          ...BASE,
          ...view,
          saved: { save: sampleSave(), code: null, outcome: 'evicted', delivered: true },
        }}
        selfId="p2"
        onLeave={() => {}}
      />
    )
    expect(screen.getByText(/full of your own saves/)).toBeInTheDocument()
  })
})
