import { worldToScreen } from '@/src/render/iso'
import {
  DEFAULT_KEY_BINDINGS,
  MAX_QUEUED_COMMANDS,
  commandForKey,
  createKeyboardInput,
  screenDirectionToInput,
  createKeyboardTracker,
  isCancelKey,
  shortcutForKey,
  BINDING_ACTIONS,
  directionFromKeys,
  type KeyBindings,
} from '@/src/session/keyboard'

describe('directionFromKeys', () => {
  it.each([
    [[], 0, 0],
    [['KeyW'], 0, -1],
    [['ArrowUp'], 0, -1],
    [['KeyS'], 0, 1],
    [['ArrowDown'], 0, 1],
    [['KeyA'], -1, 0],
    [['ArrowLeft'], -1, 0],
    [['KeyD'], 1, 0],
    [['ArrowRight'], 1, 0],
    [['KeyW', 'KeyD'], 1, -1],
    [['ArrowDown', 'KeyA'], -1, 1],
    [['KeyW', 'KeyS'], 0, 0],
    [['KeyA', 'ArrowRight'], 0, 0],
    [['KeyW', 'ArrowUp'], 0, -1],
    [['KeyQ', 'Space'], 0, 0],
  ])('%j → (%i, %i)', (keys, x, y) => {
    expect(directionFromKeys(new Set(keys))).toEqual({ x, y })
  })

  it('follows custom bindings', () => {
    const bindings: KeyBindings = {
      moveUp: ['KeyI'],
      moveDown: ['KeyK'],
      moveLeft: ['KeyJ'],
      moveRight: ['KeyL'],
      interact: ['KeyU', 'KeyO'],
      recipeBook: ['KeyT'],
      orders: ['KeyY'],
      ping: ['KeyG'],
      quickMessage: ['KeyN'],
      zoom: ['KeyH'],
      cancel: ['KeyP'],
    }
    expect(directionFromKeys(new Set(['KeyI', 'KeyL']), bindings)).toEqual({ x: 1, y: -1 })
    expect(directionFromKeys(new Set(['KeyW']), bindings)).toEqual({ x: 0, y: 0 })
  })

  it('binds WASD, the arrow keys, E, Space, Tab, Q, F, G, Z and Esc by default', () => {
    expect(Object.values(DEFAULT_KEY_BINDINGS).flat().sort()).toEqual(
      [
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'KeyA',
        'KeyD',
        'KeyS',
        'KeyW',
        'KeyE',
        'Space',
        'Tab',
        'KeyQ',
        'KeyF',
        'KeyG',
        'KeyZ',
        'Escape',
      ].sort()
    )
    expect(DEFAULT_KEY_BINDINGS.cancel).toEqual(['Escape'])
    // One interact key does everything; Space (the old pick up / place key) is its second key.
    expect(DEFAULT_KEY_BINDINGS.interact).toEqual(['KeyE', 'Space'])
    expect(BINDING_ACTIONS).not.toContain('pickUpPlace')
    expect(DEFAULT_KEY_BINDINGS.recipeBook).toEqual(['Tab'])
    expect(DEFAULT_KEY_BINDINGS.orders).toEqual(['KeyQ'])
    expect(DEFAULT_KEY_BINDINGS.ping).toEqual(['KeyF'])
  })

  it('lists every bound action once', () => {
    expect([...BINDING_ACTIONS].sort()).toEqual(Object.keys(DEFAULT_KEY_BINDINGS).sort())
  })
})

describe('shortcutForKey', () => {
  it('maps Tab, Q and F to the recipe book, orders and ping', () => {
    expect(shortcutForKey('Tab')).toBe('recipeBook')
    expect(shortcutForKey('KeyQ')).toBe('orders')
    expect(shortcutForKey('KeyF')).toBe('ping')
    expect(shortcutForKey('KeyE')).toBeNull()
    expect(shortcutForKey('KeyP', { ...DEFAULT_KEY_BINDINGS, ping: ['KeyP'] })).toBe('ping')
  })
})

describe('commandForKey', () => {
  it('maps E and Space to interact', () => {
    expect(commandForKey('KeyE')).toBe('interact')
    expect(commandForKey('Space')).toBe('interact')
    expect(commandForKey('KeyW')).toBeNull()
  })

  it('follows custom bindings', () => {
    const bindings: KeyBindings = { ...DEFAULT_KEY_BINDINGS, interact: ['KeyF'] }
    expect(commandForKey('KeyF', bindings)).toBe('interact')
    expect(commandForKey('KeyE', bindings)).toBeNull()
  })
})

describe('createKeyboardTracker', () => {
  function key(type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent(type, { code, cancelable: true, ...init })
    window.dispatchEvent(event)
    return event
  }

  let tracker: ReturnType<typeof createKeyboardTracker>
  beforeEach(() => {
    tracker = createKeyboardTracker(window)
  })
  afterEach(() => tracker.dispose())

  it('tracks held keys', () => {
    key('keydown', 'KeyW')
    key('keydown', 'KeyD')
    expect(tracker.direction()).toEqual({ x: 1, y: -1 })
    key('keyup', 'KeyW')
    expect(tracker.direction()).toEqual({ x: 1, y: 0 })
    key('keyup', 'KeyD')
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
  })

  it('stops the page scrolling for bound keys only', () => {
    expect(key('keydown', 'ArrowDown').defaultPrevented).toBe(true)
    expect(key('keydown', 'KeyZ').defaultPrevented).toBe(false)
  })

  it('leaves the cancel key (Esc) to the screen', () => {
    expect(key('keydown', 'Escape').defaultPrevented).toBe(false)
    expect(tracker.takeCommand()).toBe('none')
    expect(isCancelKey('Escape')).toBe(true)
    expect(isCancelKey('KeyE')).toBe(false)
  })

  it('ignores browser shortcuts', () => {
    const event = key('keydown', 'KeyA', { metaKey: true })
    expect(event.defaultPrevented).toBe(false)
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
  })

  it('ignores typing in text fields', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }))
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
    input.remove()
  })

  it('releases every key when the window loses focus', () => {
    key('keydown', 'KeyS')
    window.dispatchEvent(new Event('blur'))
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
  })

  it('releases every key when Meta goes up (macOS drops key-ups while Cmd is held)', () => {
    key('keydown', 'KeyD')
    key('keydown', 'KeyW')
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'MetaLeft', key: 'Meta' }))
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
  })

  it('releases every key when the page is hidden, but not when it becomes visible', () => {
    const setVisibility = (value: DocumentVisibilityState) =>
      Object.defineProperty(document, 'visibilityState', { value, configurable: true })
    try {
      key('keydown', 'KeyS')
      setVisibility('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      expect(tracker.direction()).toEqual({ x: 0, y: 1 })
      setVisibility('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      expect(tracker.direction()).toEqual({ x: 0, y: 0 })
    } finally {
      delete (document as { visibilityState?: unknown }).visibilityState
    }
  })

  it('queues command presses and hands each out once, oldest first', () => {
    key('keydown', 'KeyE')
    key('keyup', 'KeyE')
    key('keydown', 'Space')
    expect(tracker.takeCommand()).toBe('interact')
    expect(tracker.takeCommand()).toBe('interact')
    expect(tracker.takeCommand()).toBe('none')
  })

  it('does not treat command keys as movement, and stops Space scrolling the page', () => {
    expect(key('keydown', 'Space').defaultPrevented).toBe(true)
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
  })

  it('ignores auto-repeat for commands', () => {
    key('keydown', 'KeyE')
    key('keydown', 'KeyE', { repeat: true })
    key('keydown', 'KeyE', { repeat: true })
    expect(tracker.takeCommand()).toBe('interact')
    expect(tracker.takeCommand()).toBe('none')
  })

  it('keeps only the latest few presses', () => {
    for (let i = 0; i < MAX_QUEUED_COMMANDS; i++) key('keydown', 'KeyE')
    key('keydown', 'Space')
    const taken = Array.from({ length: MAX_QUEUED_COMMANDS + 1 }, () => tracker.takeCommand())
    expect(taken.at(-2)).toBe('interact')
    expect(taken.at(-1)).toBe('none')
  })

  it('drops queued presses when the window loses focus', () => {
    key('keydown', 'KeyE')
    window.dispatchEvent(new Event('blur'))
    expect(tracker.takeCommand()).toBe('none')
  })

  it('ignores command keys typed in text fields or with modifiers', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', bubbles: true }))
    input.remove()
    key('keydown', 'Space', { ctrlKey: true })
    expect(tracker.takeCommand()).toBe('none')
  })

  it('leaves the shortcut keys (Tab, Q, F) to the screen', () => {
    expect(key('keydown', 'Tab').defaultPrevented).toBe(false)
    expect(key('keydown', 'KeyQ').defaultPrevented).toBe(false)
    expect(tracker.takeCommand()).toBe('none')
  })

  it('stops listening once disposed', () => {
    tracker.dispose()
    key('keydown', 'KeyS')
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
  })
})

describe('createKeyboardTracker with changing bindings', () => {
  it('uses the bindings as they are at each key press', () => {
    let bindings: KeyBindings = DEFAULT_KEY_BINDINGS
    const tracker = createKeyboardTracker(window, () => bindings)
    const press = (code: string) =>
      window.dispatchEvent(new KeyboardEvent('keydown', { code, cancelable: true }))
    press('KeyR')
    expect(tracker.takeCommand()).toBe('none')
    bindings = { ...DEFAULT_KEY_BINDINGS, interact: ['KeyR'], moveUp: ['KeyI', 'ArrowUp'] }
    press('KeyR')
    press('KeyE')
    expect(tracker.takeCommand()).toBe('interact')
    expect(tracker.takeCommand()).toBe('none')
    press('KeyI')
    expect(tracker.direction()).toEqual({ x: 0, y: -1 })
    press('KeyW')
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyI' }))
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
    tracker.dispose()
  })
})

describe('screenDirectionToInput', () => {
  it.each([
    ['none', 0, 0, 0, 0],
    ['up', 0, -1, -1, -1],
    ['down', 0, 1, 1, 1],
    ['right', 1, 0, 1, -1],
    ['left', -1, 0, -1, 1],
    ['up-right', 1, -1, 0, -1],
    ['up-left', -1, -1, -1, 0],
    ['down-right', 1, 1, 1, 0],
    ['down-left', -1, 1, 0, 1],
  ])('maps screen %s to world movement', (_name, sx, sy, moveX, moveY) => {
    expect(screenDirectionToInput(sx, sy)).toEqual({ moveX, moveY })
  })

  it('walks the way the key points on screen in the renderer projection', () => {
    for (const [sx, sy] of [
      [0, -1],
      [0, 1],
      [1, 0],
      [-1, 0],
      [1, -1],
      [-1, 1],
    ]) {
      const { moveX, moveY } = screenDirectionToInput(sx, sy)
      const moved = worldToScreen(moveX, moveY)
      expect(Math.sign(moved.x)).toBe(Math.sign(sx))
      expect(Math.sign(moved.y)).toBe(Math.sign(sy))
    }
  })

  it('treats any magnitude by its sign', () => {
    expect(screenDirectionToInput(5, -0.2)).toEqual(screenDirectionToInput(1, -1))
  })
})

describe('createKeyboardInput', () => {
  it('is idle with no tracker plugged in', () => {
    expect(createKeyboardInput().read()).toEqual({ moveX: 0, moveY: 0, action: 'none' })
  })

  it('reads movement and one command per read from the plugged-in tracker', () => {
    const input = createKeyboardInput()
    const tracker = createKeyboardTracker(window)
    input.plug(tracker)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))
    // Interact is still held, so it's also reported as held (for hammering).
    const down = screenDirectionToInput(0, 1)
    expect(input.read()).toEqual({ ...down, action: 'interact', hold: true })
    expect(input.read()).toEqual({ ...down, action: 'none', hold: true })
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' }))
    expect(input.read()).toEqual({ ...down, action: 'none' })
    input.plug(null)
    expect(input.read()).toEqual({ moveX: 0, moveY: 0, action: 'none' })
    tracker.dispose()
  })

  it('reports interact held until it is released, the window loses focus or a panel opens', () => {
    const input = createKeyboardInput()
    const tracker = createKeyboardTracker(window)
    input.plug(tracker)
    const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))
    press()
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', repeat: true }))
    expect(input.read()).toEqual({ moveX: 0, moveY: 0, action: 'interact', hold: true })
    // Auto-repeat keeps it held without queueing more presses.
    expect(input.read()).toEqual({ moveX: 0, moveY: 0, action: 'none', hold: true })
    window.dispatchEvent(new Event('blur'))
    expect(input.read().hold).toBeUndefined()
    press()
    input.setBlocked(true)
    expect(input.read().hold).toBeUndefined()
    input.setBlocked(false)
    expect(input.read().hold).toBeUndefined()
    tracker.dispose()
  })

  it('stays blocked until neither a panel nor the game menu blocks it', () => {
    const input = createKeyboardInput()
    const tracker = createKeyboardTracker(window)
    input.plug(tracker)
    const walk = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
    input.setBlocked(true, 'panel')
    input.setBlocked(true, 'menu')
    input.setBlocked(false, 'panel')
    walk()
    expect(input.read()).toEqual({ moveX: 0, moveY: 0, action: 'none' })
    input.setBlocked(false, 'menu')
    walk()
    expect(input.read()).not.toMatchObject({ moveX: 0, moveY: 0 })
    tracker.dispose()
  })

  it('follows a remapped interact key for holding', () => {
    const bindings = { ...DEFAULT_KEY_BINDINGS, interact: ['KeyR'] }
    const tracker = createKeyboardTracker(window, bindings)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))
    expect(tracker.interactHeld?.()).toBe(false)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }))
    expect(tracker.interactHeld?.()).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR' }))
    expect(tracker.interactHeld?.()).toBe(false)
    tracker.dispose()
  })
})
