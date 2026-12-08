import { act, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../../src/App'
import { createFakeNetwork } from '../../src/net'
import { createSettingsStore, type SettingsStore } from '../../src/session'

async function settle(network: ReturnType<typeof createFakeNetwork>) {
  await act(async () => {
    await network.flush()
  })
}

function renderApp(settings: SettingsStore, network = createFakeNetwork()) {
  const view = render(<App createTransport={network.transport} settings={settings} />)
  return { network, view: within(view.container), unmount: view.unmount }
}

describe('settings in the app', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--ui-scale')
    delete document.documentElement.dataset.reducedMotion
    delete document.documentElement.dataset.highContrast
  })

  it('opens Settings from the menu, and applies UI scale and reduced motion to the page', () => {
    const settings = createSettingsStore(null)
    renderApp(settings)
    const root = document.documentElement
    expect(root.style.getPropertyValue('--ui-scale')).toBe('1')
    // jsdom has no matchMedia, so "follow system" means off.
    expect(root.dataset.reducedMotion).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: /^Settings/ }))
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('UI scale'), { target: { value: '150' } })
    fireEvent.change(screen.getByLabelText('Reduced motion'), { target: { value: 'on' } })
    expect(root.style.getPropertyValue('--ui-scale')).toBe('1.5')
    expect(root.dataset.reducedMotion).toBe('true')
    // High contrast switches the overlay's colors at once (index.css keys on the attribute).
    expect(root.dataset.highContrast).toBe('false')
    fireEvent.change(screen.getByLabelText('High contrast'), { target: { value: 'on' } })
    expect(root.dataset.highContrast).toBe('true')
    expect(settings.get().highContrast).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
  })

  it('remembers the name and apron picked in a lobby for the next one', async () => {
    const settings = createSettingsStore(null)
    const { network, view, unmount } = renderApp(settings)
    fireEvent.click(view.getByRole('button', { name: /^Host Game/ }))
    await settle(network)
    const name = view.getByLabelText('Your name')
    expect(name).toHaveValue('Player 1')
    fireEvent.change(name, { target: { value: '  Rosa ' } })
    fireEvent.blur(name)
    fireEvent.click(view.getByRole('button', { name: /^Orange apron/ }))
    await settle(network)
    expect(settings.get()).toMatchObject({ playerName: 'Rosa', apron: 'orange' })
    fireEvent.click(view.getByRole('button', { name: 'Leave room' }))
    unmount()

    // Next time, the lobby starts with them.
    const again = renderApp(settings)
    fireEvent.click(again.view.getByRole('button', { name: /^Host Game/ }))
    await settle(again.network)
    expect(again.view.getByLabelText('Your name')).toHaveValue('Rosa')
    expect(again.view.getByRole('button', { name: /^Orange apron/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it("asks for the guest's remembered apron when it's free", async () => {
    const network = createFakeNetwork()
    const hostSettings = createSettingsStore(null)
    hostSettings.update({ apron: 'orange' })
    const guestSettings = createSettingsStore(null)
    guestSettings.update({ playerName: 'Theo', apron: 'teal' })
    const host = renderApp(hostSettings, network)
    const guest = renderApp(guestSettings, network)

    fireEvent.click(host.view.getByRole('button', { name: /^Host Game/ }))
    await settle(network)
    const code = host.view.getByLabelText(/^Room code/).textContent ?? ''
    fireEvent.click(guest.view.getByRole('button', { name: /^Join Game/ }))
    fireEvent.change(guest.view.getByLabelText('Room code'), { target: { value: code } })
    fireEvent.click(guest.view.getByRole('button', { name: 'Join' }))
    await settle(network)

    const players = within(host.view.getByRole('list', { name: 'Players' }))
    expect(players.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Player 1.*Orange apron/),
      expect.stringMatching(/Theo.*Teal apron/),
    ])
  })

  it("has the guest ask for its remembered apron when the host's pick would differ", async () => {
    const network = createFakeNetwork()
    const guestSettings = createSettingsStore(null)
    guestSettings.update({ apron: 'orange' })
    const host = renderApp(createSettingsStore(null), network)
    const guest = renderApp(guestSettings, network)

    fireEvent.click(host.view.getByRole('button', { name: /^Host Game/ }))
    await settle(network)
    // The host takes its apron off, so the guest is handed the first free one (teal).
    fireEvent.click(host.view.getByRole('button', { name: /^Teal apron/ }))
    await settle(network)
    const code = host.view.getByLabelText(/^Room code/).textContent ?? ''
    fireEvent.click(guest.view.getByRole('button', { name: /^Join Game/ }))
    fireEvent.change(guest.view.getByLabelText('Room code'), { target: { value: code } })
    fireEvent.click(guest.view.getByRole('button', { name: 'Join' }))
    await settle(network)

    expect(guest.view.getByRole('button', { name: /^Orange apron/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    const players = within(host.view.getByRole('list', { name: 'Players' }))
    expect(players.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Player 1.*No apron/),
      expect.stringMatching(/Player 2.*Orange apron/),
    ])
  })
})
