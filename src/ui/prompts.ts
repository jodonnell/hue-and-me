import {
  CONFIG,
  matchMix,
  totalOunces,
  type CanState,
  type FocusAction,
  type IngredientId,
  type Ounces,
  type SheenId,
  type StationType,
} from '@/src/sim'
import type { BindingAction, FocusHud, KeyBindings, PlayerHud } from '@/src/session'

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
  canSupply: { name: 'can supply', preposition: 'in' },
  sheenSupply: { name: 'sheen supply', preposition: 'in' },
  mixer: { name: 'mixer', preposition: 'in' },
  lidStation: { name: 'lid station', preposition: 'on' },
  shaker: { name: 'shaker', preposition: 'in' },
  shelf: { name: 'shelf', preposition: 'on' },
  disposalBin: { name: 'disposal bin', preposition: 'in' },
  brushAisle: { name: 'brush aisle', preposition: 'on' },
  sampleAisle: { name: 'sample aisle', preposition: 'on' },
}

const STATE_NAMES: Record<CanState, string> = {
  empty: 'empty',
  mixing: 'mixing',
  looseLid: 'loose lid',
  hammering: 'part hammered',
  sealed: 'sealed',
  shaking: 'shaking',
  finished: 'finished',
  ready: 'ready',
  stored: 'stored',
}

/** A sheen's display name. */
export function sheenName(sheen: SheenId): string {
  return CONFIG.sheens.find((s) => s.id === sheen)?.name ?? sheen
}

/**
 * "Empty can", "Empty can (Matte)", "2/4 oz, Matte (mixing)", "Custom mix, Matte (loose lid)",
 * "BLU-02 Sky Blue, Satin (finished)". Colors are named by code and name, never by look alone.
 */
export function describeCan(can: {
  sheen: SheenId | null
  ounces: Ounces
  state: CanState
}): string {
  const sheen = can.sheen === null ? null : sheenName(can.sheen)
  if (can.state === 'empty') return sheen ? `Empty can (${sheen})` : 'Empty can'
  const match = matchMix(can.ounces)
  const paint =
    match.kind === 'color'
      ? `${match.color.code} ${match.color.name}`
      : match.kind === 'custom'
        ? 'Custom mix'
        : `${totalOunces(can.ounces)}/${CONFIG.canSizeOunces} oz`
  return `${paint}${sheen ? `, ${sheen}` : ''} (${STATE_NAMES[can.state]})`
}

export function promptText(action: FocusAction, stationType: StationType): string {
  const { name, preposition } = STATION_WORDS[stationType]
  switch (action) {
    case 'takeCan':
      return 'Take an empty can'
    case 'pickUp':
      return `Pick up the can from the ${name}`
    case 'place':
      return `Put the can ${preposition} the ${name}`
    case 'chooseSheen':
      return 'Choose a sheen'
    case 'openMixer':
      return 'Open the mixer panel'
    case 'unavailable':
      return `Nothing to do at the ${name}`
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

/** One HUD prompt: the key to press (none when nothing can be done) and what it does or why not. */
export interface HudPrompt {
  key: string | null
  text: string
}

function focusPrompt(focus: FocusHud, bindings: KeyBindings): HudPrompt {
  if (focus.action === 'unavailable') {
    return { key: null, text: focus.reason ?? promptText(focus.action, focus.stationType) }
  }
  const code = bindings[focus.command][0]
  return {
    key: code ? keyLabel(code) : '(unbound)',
    text: promptText(focus.action, focus.stationType),
  }
}

/** The key to show for the player's focus and what it does, or `null` with nothing to do. */
export function hudPrompt(hud: PlayerHud, bindings: KeyBindings): HudPrompt | null {
  return hud.focus ? focusPrompt(hud.focus, bindings) : null
}

/** Every prompt for the player's focus: the main one, then the other key's (e.g. pick up). */
export function hudPrompts(hud: PlayerHud, bindings: KeyBindings): HudPrompt[] {
  return [hud.focus, hud.otherFocus]
    .filter((f): f is FocusHud => f !== null)
    .map((f) => focusPrompt(f, bindings))
}

/** An ingredient's display name. */
export function ingredientName(id: IngredientId): string {
  return CONFIG.ingredients.find((i) => i.id === id)?.name ?? id
}
