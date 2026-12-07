import type { Axis, PlayerAction, PlayerInput } from '@/src/sim'

/*
 * Keyboard input, from keys to the sim's `PlayerInput`. Keys are named by
 * `KeyboardEvent.code` (physical position, e.g. "KeyW"), so WASD works on any keyboard layout.
 * Bindings are plain data so Settings (chunk 1.9) can remap them. Movement keys are held and give
 * a direction on screen; `screenDirectionToInput` turns that into world movement for the
 * renderer's view. Command keys (interact, pick up / place) are one-shot: each press is queued and
 * handed to the sim once, one per tick.
 */

export type MoveAction = 'moveUp' | 'moveDown' | 'moveLeft' | 'moveRight'

/** Sim commands bound to keys (every `PlayerAction` except `none`). */
export type CommandAction = Exclude<PlayerAction, 'none'>

/**
 * Keys handled by the screen rather than the sim: `cancel` (Phase 3's Esc) opens and closes the
 * host's game menu.
 */
export type MenuAction = 'cancel'

/** Keys bound to each action; any of them triggers it. */
export type KeyBindings = Readonly<
  Record<MoveAction | CommandAction | MenuAction, readonly string[]>
>

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  moveUp: ['KeyW', 'ArrowUp'],
  moveDown: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  interact: ['KeyE'],
  pickUpPlace: ['Space'],
  cancel: ['Escape'],
}

const COMMAND_ACTIONS: readonly CommandAction[] = ['interact', 'pickUpPlace']

/** Presses kept waiting for the sim at most; older ones are dropped first. */
export const MAX_QUEUED_COMMANDS = 3

/** The command a key triggers, if any. */
export function commandForKey(
  code: string,
  bindings: KeyBindings = DEFAULT_KEY_BINDINGS
): CommandAction | null {
  return COMMAND_ACTIONS.find((action) => bindings[action].includes(code)) ?? null
}

/** Whether a key is bound to `cancel` (opens or closes the host's game menu). */
export function isCancelKey(code: string, bindings: KeyBindings = DEFAULT_KEY_BINDINGS): boolean {
  return bindings.cancel.includes(code)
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
  /** The oldest command press not yet handed out (and forgets it), or `none`. */
  takeCommand(): PlayerAction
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
 * Tracks held keys and command presses on `target` (normally `window`). Bound keys don't scroll
 * the page. Held keys are dropped whenever their key-up events may never arrive: when the window
 * loses focus, when the page is hidden (`visibility`, normally `document`), and when Meta is
 * released (macOS sends no key-up for keys let go while Cmd is held). Command presses are queued
 * (auto-repeat ignored, at most `MAX_QUEUED_COMMANDS`) and dropped on blur or hide.
 */
export function createKeyboardTracker(
  target: ListenerTarget,
  bindings: KeyBindings = DEFAULT_KEY_BINDINGS,
  visibility: VisibilityTarget | null = typeof document === 'undefined' ? null : document
): KeyboardTracker {
  // Only the keys that drive the player; menu keys are the screen's.
  const bound = new Set(
    [
      bindings.moveUp,
      bindings.moveDown,
      bindings.moveLeft,
      bindings.moveRight,
      bindings.interact,
      bindings.pickUpPlace,
    ].flat()
  )
  const pressed = new Set<string>()
  const commands: CommandAction[] = []

  const onKeyDown = (event: Event) => {
    const { code, ctrlKey, metaKey, altKey } = event as KeyboardEvent
    // Shortcuts like Cmd+A belong to the browser, and their key-up may never arrive.
    if (!bound.has(code) || isTyping(event) || ctrlKey || metaKey || altKey) return
    event.preventDefault()
    const command = commandForKey(code, bindings)
    if (command) {
      if ((event as KeyboardEvent).repeat) return
      commands.push(command)
      if (commands.length > MAX_QUEUED_COMMANDS) commands.shift()
      return
    }
    pressed.add(code)
  }
  const onKeyUp = (event: Event) => {
    const { code, key } = event as KeyboardEvent
    if (key === 'Meta') pressed.clear()
    else pressed.delete(code)
  }
  const releaseAll = () => {
    pressed.clear()
    commands.length = 0
  }
  const onBlur = releaseAll
  const onVisibilityChange = () => {
    if (visibility?.visibilityState === 'hidden') releaseAll()
  }

  target.addEventListener('keydown', onKeyDown)
  target.addEventListener('keyup', onKeyUp)
  target.addEventListener('blur', onBlur)
  visibility?.addEventListener('visibilitychange', onVisibilityChange)

  return {
    direction: () => directionFromKeys(pressed, bindings),
    takeCommand: () => commands.shift() ?? 'none',
    dispose() {
      target.removeEventListener('keydown', onKeyDown)
      target.removeEventListener('keyup', onKeyUp)
      target.removeEventListener('blur', onBlur)
      visibility?.removeEventListener('visibilitychange', onVisibilityChange)
      releaseAll()
    },
  }
}

/**
 * The controlled player's input, read once per tick from whichever keyboard tracker is plugged
 * in: held keys give movement and one queued press gives the command. Idle with none plugged in.
 * Lets a game be created before the screen attaches keyboard listeners (and after it detaches
 * them).
 */
export interface KeyboardInput {
  read(): PlayerInput
  plug(tracker: KeyboardTracker | null): void
  /** Forgets command presses not yet handed out (e.g. made while the game was paused). */
  discardCommands(): void
}

export function createKeyboardInput(): KeyboardInput {
  let tracker: KeyboardTracker | null = null
  return {
    read() {
      if (!tracker) return { moveX: 0, moveY: 0, action: 'none' }
      const { x, y } = tracker.direction()
      return { ...screenDirectionToInput(x, y), action: tracker.takeCommand() }
    },
    discardCommands() {
      // The queue holds at most `MAX_QUEUED_COMMANDS`; the bound guards against an odd tracker.
      for (let i = 0; i <= MAX_QUEUED_COMMANDS && tracker; i++) {
        if (tracker.takeCommand() === 'none') return
      }
    },
    plug(next) {
      tracker = next
    },
  }
}
