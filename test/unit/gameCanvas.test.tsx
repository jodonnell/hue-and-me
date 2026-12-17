import { act, render } from '@testing-library/react'
import type { GameViewOptions } from '@/src/render'
import { GRAPHICS_STEPS } from '@/src/render/three/quality'
import { createKeyboardInput, createLocalGame, createSettingsStore } from '@/src/session'
import { hudInsets } from '@/src/ui/hudLayout'
import { SettingsContext } from '@/src/ui/settingsContext'
import { useGameCanvas } from '@/src/ui/useGameCanvas'

// Record what the game view is given instead of starting PixiJS.
const mounted: GameViewOptions[] = []
let ready: Promise<void> = Promise.resolve()
vi.mock('@/src/render', () => ({
  GRAPHICS_STEPS,
  mountGameView: (_host: HTMLElement, options: GameViewOptions) => {
    mounted.push(options)
    return { ready, destroy: () => {} }
  },
}))

const input = createKeyboardInput()
const game = createLocalGame({ readInput: input.read })
const OPTIONS: GameViewOptions = { source: game }

function Canvas() {
  const { hostRef, loading, error } = useGameCanvas(OPTIONS, input)
  return (
    <div ref={hostRef}>
      {loading && 'loading'}
      {error}
    </div>
  )
}

describe('the game canvas and the settings', () => {
  // jsdom lays nothing out: give the canvas's host a window's size.
  beforeAll(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(720)
  })
  afterAll(() => vi.restoreAllMocks())

  it('passes high contrast, screen shake and the HUD room to the view, live', () => {
    const settings = createSettingsStore(null)
    render(
      <SettingsContext.Provider value={settings}>
        <Canvas />
      </SettingsContext.Provider>
    )
    const view = mounted.at(-1)!
    expect(view.highContrast?.()).toBe(false)
    expect(view.screenShake?.()).toBe(true)
    expect(view.quality?.()).toBeNull()
    expect(view.miniature?.()).toBe(false)
    // jsdom's root font is 16 px: the top band of the HUD layout.
    expect(view.hud?.().insets).toEqual(hudInsets(16, 1280))
    expect(view.hud?.().obstacles).toHaveLength(5)
    // The same object frame after frame, until something changes.
    expect(view.hud?.()).toBe(view.hud?.())

    act(() => settings.update({ highContrast: true }))
    expect(view.highContrast?.()).toBe(true)
    // Reduced motion turns the shake off whatever the shake setting says.
    act(() => settings.update({ reducedMotion: 'on' }))
    expect(view.screenShake?.()).toBe(false)
    act(() => settings.update({ reducedMotion: 'off', screenShake: false }))
    expect(view.screenShake?.()).toBe(false)
    act(() => settings.update({ graphics: 'high', miniature: true }))
    expect(view.quality?.()).toBe(0)
    expect(view.miniature?.()).toBe(true)
    act(() => settings.update({ graphics: 'low' }))
    expect(view.quality?.()).toBe(GRAPHICS_STEPS.low)
    // Still the same view: settings never remount it.
    expect(mounted.at(-1)).toBe(view)
  })

  it('makes room for the info panel only while it is open', () => {
    const settings = createSettingsStore(null)
    render(
      <SettingsContext.Provider value={settings}>
        <Canvas />
      </SettingsContext.Provider>
    )
    const view = mounted.at(-1)!
    const open = view.hud!().obstacles[0].height
    act(() => settings.update({ infoPanelMinimized: true }))
    expect(view.hud!().obstacles[0].height).toBeLessThan(open)
  })
})

describe('loading the store', () => {
  const mount = () =>
    render(
      <SettingsContext.Provider value={createSettingsStore(null)}>
        <Canvas />
      </SettingsContext.Provider>
    )

  it('goes on until the store has been drawn', async () => {
    let drawn = () => {}
    ready = new Promise((resolve) => (drawn = resolve))
    const { container } = mount()
    expect(container).toHaveTextContent('loading')
    await act(async () => drawn())
    expect(container).not.toHaveTextContent('loading')
  })

  it('ends, and says why, if it cannot start', async () => {
    ready = Promise.reject(new Error('no WebGL'))
    const { container } = mount()
    await act(async () => {})
    expect(container).toHaveTextContent('no WebGL')
    expect(container).not.toHaveTextContent('loading')
  })
})
