import { fireEvent, render, screen } from '@testing-library/react'
import {
  DEFAULT_KEY_BINDINGS,
  DEFAULT_SETTINGS,
  SETTINGS_CONFIG,
  createSettingsStore,
  type SettingsStorage,
  type SettingsStore,
} from '@/src/session'
import { SettingsScreen } from '@/src/ui/SettingsScreen'
import { SettingsContext } from '@/src/ui/settingsContext'

function memoryStorage(): SettingsStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

function renderSettings(store: SettingsStore = createSettingsStore(memoryStorage())) {
  const result = render(
    <SettingsContext value={store}>
      <SettingsScreen onBack={() => {}} />
    </SettingsContext>
  )
  return { store, ...result }
}

function press(code: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { code, cancelable: true, bubbles: true, ...init })
  fireEvent(window, event)
  return event
}

/** The message under the key table (the volume readouts are statuses too). */
const status = () =>
  screen.getAllByRole('status').find((el) => el.classList.contains('settings-message'))

describe('the Settings screen', () => {
  it('lists every action with its keys', () => {
    renderSettings()
    expect(screen.getByRole('button', { name: 'Move up key: W. Change' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Move up second key: ↑. Change' })
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Interact key: E. Change' })).toBeInTheDocument()
    // Space, the old pick up / place key, is Interact's second key; that action is gone.
    expect(
      screen.getByRole('button', { name: 'Interact second key: Space. Change' })
    ).toBeInTheDocument()
    expect(screen.queryByText(/Pick up/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Recipe book key: Tab. Change' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Active orders key: Q. Change' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ping key: F. Change' })).toBeInTheDocument()
    // Esc is fixed as cancel; only a second key can be added.
    expect(screen.queryByRole('button', { name: /^Cancel \/ menu key:/ })).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Add a second key for Cancel / menu' })
    ).toBeInTheDocument()
  })

  it('remaps a key from the next key press, and stores it', () => {
    const { store } = renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Interact key: E. Change' }))
    expect(status()).toHaveTextContent('Press a key for Interact')
    const event = press('KeyR')
    expect(event.defaultPrevented).toBe(true)
    expect(screen.getByRole('button', { name: 'Interact key: R. Change' })).toBeInTheDocument()
    expect(store.get().bindings.interact).toEqual(['KeyR', 'Space'])
    expect(status()).toHaveTextContent('Interact: R.')
    // Capture is over: further keys change nothing.
    press('KeyT')
    expect(store.get().bindings.interact).toEqual(['KeyR', 'Space'])
  })

  it('swaps on a conflict and says so', () => {
    const { store } = renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Move up key: W. Change' }))
    press('KeyE')
    expect(store.get().bindings.moveUp).toEqual(['KeyE', 'ArrowUp'])
    expect(store.get().bindings.interact).toEqual(['KeyW', 'Space'])
    expect(status()).toHaveTextContent('Move up: E. Interact now uses W instead.')
  })

  it("refuses to take an action's only key", () => {
    const { store } = renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Add a second key for Ping' }))
    press('KeyQ')
    expect(store.get().bindings).toBe(DEFAULT_KEY_BINDINGS)
    expect(status()).toHaveTextContent(
      "Q is Active orders's only key: give Active orders another key first."
    )
  })

  it('cancels with Esc, and keeps listening after a key that cannot be used', () => {
    const { store } = renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Ping key: F. Change' }))
    press('CapsLock')
    expect(status()).toHaveTextContent("CapsLock can't be used")
    // Browser shortcuts are left alone.
    expect(press('KeyR', { metaKey: true }).defaultPrevented).toBe(false)
    press('Escape')
    expect(status()).toHaveTextContent('Kept the old key.')
    press('KeyR')
    expect(store.get().bindings.ping).toEqual(['KeyF'])
  })

  it('adds and removes a second key', () => {
    const { store } = renderSettings()
    fireEvent.click(screen.getByRole('button', { name: "Remove Interact's second key" }))
    expect(store.get().bindings.interact).toEqual(['KeyE'])
    fireEvent.click(screen.getByRole('button', { name: 'Add a second key for Interact' }))
    press('KeyR')
    expect(store.get().bindings.interact).toEqual(['KeyE', 'KeyR'])
  })

  it('resets the controls to the defaults', () => {
    const { store } = renderSettings()
    store.update({ bindings: { ...DEFAULT_KEY_BINDINGS, interact: ['KeyR'] }, uiScale: 125 })
    fireEvent.click(screen.getByRole('button', { name: 'Reset controls' }))
    expect(store.get().bindings).toEqual(DEFAULT_KEY_BINDINGS)
    expect(store.get().uiScale).toBe(125)
    expect(screen.getByRole('button', { name: 'Interact key: E. Change' })).toBeInTheDocument()
  })

  it('sets volumes, UI scale and reduced motion, and resets them all', () => {
    const storage = memoryStorage()
    const { store, unmount } = renderSettings(createSettingsStore(storage))
    fireEvent.change(screen.getByLabelText('Music volume'), { target: { value: '25' } })
    fireEvent.change(screen.getByLabelText('UI scale'), { target: { value: '125' } })
    fireEvent.change(screen.getByLabelText('Graphics'), { target: { value: 'medium' } })
    fireEvent.change(screen.getByLabelText('Miniature look'), { target: { value: 'on' } })
    fireEvent.change(screen.getByLabelText('Reduced motion'), { target: { value: 'on' } })
    fireEvent.change(screen.getByLabelText('High contrast'), { target: { value: 'on' } })
    fireEvent.change(screen.getByLabelText('Screen shake'), { target: { value: 'off' } })
    fireEvent.change(screen.getByLabelText('Mute'), { target: { value: 'on' } })
    expect(store.get()).toMatchObject({
      muted: true,
      musicVolume: 25,
      uiScale: 125,
      reducedMotion: 'on',
      highContrast: true,
      screenShake: false,
    })
    unmount()

    // Read back from storage, as after a reload.
    expect(JSON.parse(storage.data.get(SETTINGS_CONFIG.storageKey)!)).toMatchObject({
      version: 6,
      graphics: 'medium',
      miniature: true,
      muted: true,
      musicVolume: 25,
      uiScale: 125,
      reducedMotion: 'on',
      highContrast: true,
      screenShake: false,
    })
    const reloaded = createSettingsStore(storage)
    renderSettings(reloaded)
    expect(screen.getByRole('heading', { name: 'Accessibility' })).toBeInTheDocument()
    expect(screen.getByLabelText('High contrast')).toHaveValue('on')
    expect(screen.getByLabelText('Screen shake')).toHaveValue('off')
    expect(screen.getByLabelText('Mute')).toHaveValue('on')
    expect(screen.getByLabelText('UI scale')).toHaveValue('125')
    expect(screen.getByLabelText('Music volume')).toHaveValue('25')
    fireEvent.click(screen.getByRole('button', { name: 'Reset all settings' }))
    expect(reloaded.get()).toEqual(DEFAULT_SETTINGS)
  })
})
