import type { Axis, KeyCommand, PlayerAction, PlayerInput } from '@/src/sim'

/*
 * Keyboard input, from keys to the sim's `PlayerInput`. Keys are named by
 * `KeyboardEvent.code` (physical position, e.g. "KeyW"), so WASD works on any keyboard layout.
 * Bindings are plain data so Settings can remap them (`settings.ts` checks and stores them; the
 * tracker reads the current bindings on every key, so a change applies at once). Movement keys are held and give
 * a direction on screen; `screenDirectionToInput` turns that into world movement for the
 * renderer's view. The command key (interact, which does everything from picking up to
 * delivering) is one-shot: each press is queued and handed to the sim once, one per tick; it is
 * also tracked as held, for hammering.
 */

export type MoveAction = 'moveUp' | 'moveDown' | 'moveLeft' | 'moveRight'

/** The sim command bound to keys (the mixer panel's commands come from its buttons and keys). */
export type CommandAction = KeyCommand

/**
 * Keys for the screen's shortcuts (the Controls spec): the recipe book (the color book), active
 * orders, ping (points out what the player faces to the partner), quick messages (opens the list
 * of messages, sent with 1–8), and zoom (once the warehouse makes the store bigger than the
 * screen, the camera follows the player; zoom shows the whole store instead, and back).
 */
export type ShortcutAction = 'recipeBook' | 'orders' | 'ping' | 'quickMessage' | 'zoom'

/**
 * Keys handled by the screen rather than the sim: `cancel` (the Controls spec's Esc) opens and closes the
 * host's game menu, and the shortcuts.
 */
export type MenuAction = 'cancel' | ShortcutAction

/** Every action a key can be bound to. Hammering is holding `interact`, not a binding of its own. */
export type BindingAction = MoveAction | CommandAction | MenuAction

/** Keys bound to each action, by `KeyboardEvent.code`; any of them triggers it. */
export type KeyBindings = Readonly<Record<BindingAction, readonly string[]>>

/** Every bindable action, in the order Settings lists them. */
export const BINDING_ACTIONS: readonly BindingAction[] = [
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
  'interact',
  'recipeBook',
  'orders',
  'ping',
  'quickMessage',
  'zoom',
  'cancel',
]

/**
 * The default keys for every action (the Controls spec's table). The one place they are set.
 * Space, the old pick up / place key, is Interact's second key.
 */
export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  moveUp: ['KeyW', 'ArrowUp'],
  moveDown: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  interact: ['KeyE', 'Space'],
  recipeBook: ['Tab'],
  orders: ['KeyQ'],
  ping: ['KeyF'],
  quickMessage: ['KeyG'],
  zoom: ['KeyZ'],
  cancel: ['Escape'],
}

const SHORTCUT_ACTIONS: readonly ShortcutAction[] = [
  'recipeBook',
  'orders',
  'ping',
  'quickMessage',
  'zoom',
]

const COMMAND_ACTIONS: readonly CommandAction[] = ['interact']

/** Presses kept waiting for the sim at most; older ones are dropped first. */
export const MAX_QUEUED_COMMANDS = 3

/** The command a key triggers, if any. */
export function commandForKey(
  code: string,
  bindings: KeyBindings = DEFAULT_KEY_BINDINGS
): CommandAction | null {
  return COMMAND_ACTIONS.find((action) => bindings[action].includes(code)) ?? null
}

/** The shortcut (recipe book, orders, ping, quick messages, zoom) a key triggers, if any. */
export function shortcutForKey(
  code: string,
  bindings: KeyBindings = DEFAULT_KEY_BINDINGS
): ShortcutAction | null {
  return SHORTCUT_ACTIONS.find((action) => bindings[action].includes(code)) ?? null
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
  /** Whether an interact key is held down right now (hammering is "hold interact"). */
  interactHeld?(): boolean
  /** Stops listening and forgets held keys. */
  dispose(): void
  /**
   * While suspended (a panel is open), keys are left alone (not tracked, not kept from the page)
   * and held keys are forgotten, so the panel's buttons and keys work and nobody walks.
   */
  suspend?(suspended: boolean): void
}

/** The actions that drive the player (the tracker's keys). */
const PLAYER_ACTIONS: readonly BindingAction[] = [
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
  ...COMMAND_ACTIONS,
]

type ListenerTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
type VisibilityTarget = ListenerTarget & Pick<Document, 'visibilityState'>

/** True when the event comes from a text field, where typing must not move the player. */
export function isTyping(event: Event): boolean {
  const el = event.target as { tagName?: unknown; isContentEditable?: unknown } | null
  if (!el || typeof el !== 'object') return false
  return (
    el.isContentEditable === true ||
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT'
  )
}

/** Fixed bindings, or a function giving the current ones (read on every key event). */
export type BindingsSource = KeyBindings | (() => KeyBindings)

/**
 * Tracks held keys and command presses on `target` (normally `window`), using the bindings
 * `bindings` gives at the time of each key (so remapped keys apply straight away). Bound keys don't scroll
 * the page. Held keys are dropped whenever their key-up events may never arrive: when the window
 * loses focus, when the page is hidden (`visibility`, normally `document`), and when Meta is
 * released (macOS sends no key-up for keys let go while Cmd is held). Command presses are queued
 * (auto-repeat ignored, at most `MAX_QUEUED_COMMANDS`) and dropped on blur or hide. Interact keys
 * are also tracked as held (`interactHeld`), for hammering.
 */
export function createKeyboardTracker(
  target: ListenerTarget,
  bindings: BindingsSource = DEFAULT_KEY_BINDINGS,
  visibility: VisibilityTarget | null = typeof document === 'undefined' ? null : document
): KeyboardTracker {
  const current = typeof bindings === 'function' ? bindings : () => bindings
  const pressed = new Set<string>()
  const commands: CommandAction[] = []
  let suspended = false

  const onKeyDown = (event: Event) => {
    if (suspended) return
    const { code, ctrlKey, metaKey, altKey } = event as KeyboardEvent
    const keys = current()
    // Only the keys that drive the player; menu keys are the screen's.
    const bound = PLAYER_ACTIONS.some((action) => keys[action].includes(code))
    // Shortcuts like Cmd+A belong to the browser, and their key-up may never arrive.
    if (!bound || isTyping(event) || ctrlKey || metaKey || altKey) return
    event.preventDefault()
    const command = commandForKey(code, keys)
    if (command) {
      // Interact is also held (to hammer); its key-up is tracked like a movement key's.
      if (command === 'interact') pressed.add(code)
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
    direction: () => directionFromKeys(pressed, current()),
    takeCommand: () => commands.shift() ?? 'none',
    interactHeld: () => held(pressed, current().interact),
    dispose() {
      target.removeEventListener('keydown', onKeyDown)
      target.removeEventListener('keyup', onKeyUp)
      target.removeEventListener('blur', onBlur)
      visibility?.removeEventListener('visibilitychange', onVisibilityChange)
      releaseAll()
    },
    suspend(next) {
      suspended = next
      if (next) releaseAll()
    },
  }
}

/**
 * The controlled player's input, read once per tick from whichever keyboard tracker is plugged
 * in: held keys give movement (and `hold` while interact is down) and one queued press gives the
 * command. Idle with none plugged in.
 * Lets a game be created before the screen attaches keyboard listeners (and after it detaches
 * them).
 */
export interface KeyboardInput {
  read(): PlayerInput
  plug(tracker: KeyboardTracker | null): void
  /** Forgets command presses not yet handed out (e.g. made while the game was paused). */
  discardCommands(): void
  /**
   * Blocks the game's keys while a panel (sheen picker, mixer panel) or the game menu is open: no
   * movement or key commands, and the keys are left to the panel or menu (see
   * `KeyboardTracker.suspend`). Each `source` blocks on its own; keys work again once none does.
   */
  setBlocked(blocked: boolean, source?: InputBlocker): void
}

/** What is blocking the game's keys: a production panel, or the game menu (and Settings). */
export type InputBlocker = 'panel' | 'menu'

export function createKeyboardInput(): KeyboardInput {
  let tracker: KeyboardTracker | null = null
  const blockers = new Set<InputBlocker>()
  let blocked = false
  return {
    read() {
      if (!tracker || blocked) return { moveX: 0, moveY: 0, action: 'none' }
      const { x, y } = tracker.direction()
      const input: PlayerInput = { ...screenDirectionToInput(x, y), action: tracker.takeCommand() }
      if (tracker.interactHeld?.()) input.hold = true
      return input
    },
    discardCommands() {
      // The queue holds at most `MAX_QUEUED_COMMANDS`; the bound guards against an odd tracker.
      for (let i = 0; i <= MAX_QUEUED_COMMANDS && tracker; i++) {
        if (tracker.takeCommand() === 'none') return
      }
    },
    plug(next) {
      if (tracker !== next) tracker?.suspend?.(false)
      tracker = next
      tracker?.suspend?.(blocked)
    },
    setBlocked(next, source = 'panel') {
      if (next) blockers.add(source)
      else blockers.delete(source)
      if (blocked === blockers.size > 0) return
      blocked = blockers.size > 0
      tracker?.suspend?.(blocked)
    },
  }
}
