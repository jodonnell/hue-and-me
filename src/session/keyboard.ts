import type { Axis, PlayerInput } from '@/src/sim'

/*
 * Keyboard input, from held keys to the sim's `PlayerInput`. Keys are named by
 * `KeyboardEvent.code` (physical position, e.g. "KeyW"), so WASD works on any keyboard layout.
 * Bindings are plain data so Settings (chunk 1.9) can remap them. Keys give a direction on
 * screen; `screenDirectionToInput` turns that into world movement for the renderer's view.
 */

export type MoveAction = 'moveUp' | 'moveDown' | 'moveLeft' | 'moveRight'

/** Keys bound to each action; any of them triggers it. */
export type KeyBindings = Readonly<Record<MoveAction, readonly string[]>>

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  moveUp: ['KeyW', 'ArrowUp'],
  moveDown: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
}

/** A direction on screen: x right, y down, each -1, 0 or 1. */
export interface ScreenDirection {
  x: -1 | 0 | 1
  y: -1 | 0 | 1
}

function held(pressed: ReadonlySet<string>, keys: readonly string[]): boolean {
  return keys.some((key) => pressed.has(key))
}

/** The screen direction the pressed keys ask for. Opposite keys cancel out. */
export function directionFromKeys(
  pressed: ReadonlySet<string>,
  bindings: KeyBindings = DEFAULT_KEY_BINDINGS
): ScreenDirection {
  const x = Number(held(pressed, bindings.moveRight)) - Number(held(pressed, bindings.moveLeft))
  const y = Number(held(pressed, bindings.moveDown)) - Number(held(pressed, bindings.moveUp))
  return { x: x as ScreenDirection['x'], y: y as ScreenDirection['y'] }
}

/**
 * Turns a direction on screen (x right, y down; only the sign counts) into the sim's movement
 * input, so pressing "up" walks up the screen. Matches the renderer's isometric view from the
 * south-east (`worldToScreen` in `src/render/iso.ts`): screen up is world north-west, screen
 * right is world north-east, and up+right is due north.
 */
export function screenDirectionToInput(screenX: number, screenY: number): PlayerInput {
  const sx = Math.sign(screenX)
  const sy = Math.sign(screenY)
  return { moveX: toAxis(sx + sy), moveY: toAxis(sy - sx) }
}

function toAxis(value: number): Axis {
  return value > 0 ? 1 : value < 0 ? -1 : 0
}

export interface KeyboardTracker {
  /** The direction the currently held keys ask for. */
  direction(): ScreenDirection
  /** Stops listening and forgets held keys. */
  dispose(): void
}

type ListenerTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
type VisibilityTarget = ListenerTarget & Pick<Document, 'visibilityState'>

/** True when the event comes from a text field, where typing must not move the player. */
function isTyping(event: Event): boolean {
  const el = event.target as { tagName?: unknown; isContentEditable?: unknown } | null
  if (!el || typeof el !== 'object') return false
  return (
    el.isContentEditable === true ||
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT'
  )
}

/**
 * Tracks held keys on `target` (normally `window`). Bound keys don't scroll the page. Held keys
 * are dropped whenever their key-up events may never arrive: when the window loses focus, when
 * the page is hidden (`visibility`, normally `document`), and when Meta is released (macOS sends
 * no key-up for keys let go while Cmd is held).
 */
export function createKeyboardTracker(
  target: ListenerTarget,
  bindings: KeyBindings = DEFAULT_KEY_BINDINGS,
  visibility: VisibilityTarget | null = typeof document === 'undefined' ? null : document
): KeyboardTracker {
  const bound = new Set(Object.values(bindings).flat())
  const pressed = new Set<string>()

  const onKeyDown = (event: Event) => {
    const { code, ctrlKey, metaKey, altKey } = event as KeyboardEvent
    // Shortcuts like Cmd+A belong to the browser, and their key-up may never arrive.
    if (!bound.has(code) || isTyping(event) || ctrlKey || metaKey || altKey) return
    event.preventDefault()
    pressed.add(code)
  }
  const onKeyUp = (event: Event) => {
    const { code, key } = event as KeyboardEvent
    if (key === 'Meta') pressed.clear()
    else pressed.delete(code)
  }
  const onBlur = () => pressed.clear()
  const onVisibilityChange = () => {
    if (visibility?.visibilityState === 'hidden') pressed.clear()
  }

  target.addEventListener('keydown', onKeyDown)
  target.addEventListener('keyup', onKeyUp)
  target.addEventListener('blur', onBlur)
  visibility?.addEventListener('visibilitychange', onVisibilityChange)

  return {
    direction: () => directionFromKeys(pressed, bindings),
    dispose() {
      target.removeEventListener('keydown', onKeyDown)
      target.removeEventListener('keyup', onKeyUp)
      target.removeEventListener('blur', onBlur)
      visibility?.removeEventListener('visibilitychange', onVisibilityChange)
      pressed.clear()
    },
  }
}
