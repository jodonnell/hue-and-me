import { worldToScreen } from '@/src/render/iso'
import {
  DEFAULT_KEY_BINDINGS,
  screenDirectionToInput,
  createKeyboardTracker,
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
    }
    expect(directionFromKeys(new Set(['KeyI', 'KeyL']), bindings)).toEqual({ x: 1, y: -1 })
    expect(directionFromKeys(new Set(['KeyW']), bindings)).toEqual({ x: 0, y: 0 })
  })

  it('binds WASD and the arrow keys by default', () => {
    expect(Object.values(DEFAULT_KEY_BINDINGS).flat().sort()).toEqual(
      ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'KeyA', 'KeyD', 'KeyS', 'KeyW'].sort()
    )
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

  it('stops listening once disposed', () => {
    tracker.dispose()
    key('keydown', 'KeyS')
    expect(tracker.direction()).toEqual({ x: 0, y: 0 })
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
