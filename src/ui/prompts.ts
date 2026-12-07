import type { CanBase, CanState, FocusAction, StationType } from '@/src/sim'
import type { BindingAction, KeyBindings, PlayerHud } from '@/src/session'

/*
 * Words for the HUD: what the player is carrying and what their command keys would do. The sim
 * decides the action (its focus); this only describes it.
 */

/** How stations are named in prompts, and whether cans go "on" or "in" them. */
const STATION_WORDS: Record<StationType, { name: string; preposition: 'on' | 'in' }> = {
  pickupArea: { name: 'pickup area', preposition: 'in' },
  register: { name: 'register', preposition: 'on' },
  frontCounter: { name: 'front counter', preposition: 'on' },
  counter: { name: 'counter', preposition: 'on' },
  baseSupply: { name: 'base supply', preposition: 'in' },
  sheenSupply: { name: 'sheen supply', preposition: 'in' },
  mixer: { name: 'mixer', preposition: 'in' },
  lidStation: { name: 'lid station', preposition: 'on' },
  shaker: { name: 'shaker', preposition: 'in' },
  shelf: { name: 'shelf', preposition: 'on' },
  disposalBin: { name: 'disposal bin', preposition: 'in' },
  brushAisle: { name: 'brush aisle', preposition: 'on' },
  sampleAisle: { name: 'sample aisle', preposition: 'on' },
}

const BASE_NAMES: Record<CanBase, string> = { white: 'White' }
const STATE_NAMES: Record<CanState, string> = { open: 'open' }

/** "White base can (open)". */
export function describeCan(can: { base: CanBase; state: CanState }): string {
  return `${BASE_NAMES[can.base]} base can (${STATE_NAMES[can.state]})`
}

export function promptText(action: FocusAction, stationType: StationType): string {
  const { name, preposition } = STATION_WORDS[stationType]
  switch (action) {
    case 'takeBase':
      return 'Take a White base can'
    case 'pickUp':
      return `Pick up the can from the ${name}`
    case 'place':
      return `Put the can ${preposition} the ${name}`
    case 'dispose':
      return 'Throw the can away'
    case 'confirmDispose':
      return 'Press again to confirm: throw the can away'
  }
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Escape: 'Esc',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  Backspace: 'Backspace',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  IntlBackslash: 'ISO \\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
  NumpadEnter: 'Num Enter',
}

/**
 * A short label for a `KeyboardEvent.code`: "KeyE" → "E", "Digit1" → "1", "Numpad1" → "Num 1",
 * "ArrowUp" → "↑", "Space" → "Space". Codes name a key's position (US layout), so on other layouts
 * the label may differ from the key's printed letter.
 */
export function keyLabel(code: string): string {
  const match = /^(?:Key|Digit)(.)$/.exec(code)
  if (match) return match[1]
  const numpad = /^Numpad(\d)$/.exec(code)
  if (numpad) return `Num ${numpad[1]}`
  return KEY_NAMES[code] ?? code
}

/** What each bindable action is called in Settings and the HUD. */
export const ACTION_LABELS: Record<BindingAction, string> = {
  moveUp: 'Move up',
  moveDown: 'Move down',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  interact: 'Interact',
  pickUpPlace: 'Pick up / place',
  recipeBook: 'Recipe book',
  orders: 'Active orders',
  ping: 'Ping',
  cancel: 'Cancel / menu',
}

/** The main key of an action, labelled, or "unbound". */
export function mainKeyLabel(bindings: KeyBindings, action: BindingAction): string {
  const code = bindings[action][0]
  return code ? keyLabel(code) : 'unbound'
}

/**
 * How to walk with the bound keys, up, left, down, right: "W A S D or ↑ ← ↓ →" when every
 * direction has a second key (or "W A S D" when none has), otherwise each direction's keys:
 * "I/↑ A S D".
 */
export function movementKeysText(bindings: KeyBindings): string {
  const order = ['moveUp', 'moveLeft', 'moveDown', 'moveRight'] as const
  const keys = order.map((action) => bindings[action])
  const counts = new Set(keys.map((codes) => Math.min(codes.length, 2)))
  if (counts.size === 1 && !counts.has(0)) {
    return [0, 1]
      .filter((slot) => slot < keys[0].length)
      .map((slot) => keys.map((codes) => keyLabel(codes[slot])).join(' '))
      .join(' or ')
  }
  return keys
    .map((codes) => (codes.length > 0 ? codes.map(keyLabel).join('/') : '(unbound)'))
    .join(' ')
}

/** The key to show for the player's focus and what it does, or `null` with nothing to do. */
export function hudPrompt(
  hud: PlayerHud,
  bindings: KeyBindings
): { key: string; text: string } | null {
  if (!hud.focus) return null
  const code = bindings[hud.focus.command][0]
  return {
    key: code ? keyLabel(code) : '(unbound)',
    text: promptText(hud.focus.action, hud.focus.stationType),
  }
}
