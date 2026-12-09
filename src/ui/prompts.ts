import {
  CONFIG,
  formatOunces,
  matchCan,
  mixText,
  mixTotal,
  type CanState,
  type FocusAction,
  type IngredientId,
  type MachineKind,
  type Ounces,
  type SheenId,
} from '@/src/sim'
import {
  QWERTY_LAYOUT,
  type BindingAction,
  type CarriedCanHud,
  type FocusDetail,
  type FocusHud,
  type FocusTargetType,
  type KeyBindings,
  type KeyLayoutMap,
  type PlayerHud,
  type ShortcutAction,
} from '@/src/session'

/*
 * Words for the HUD: what the player is carrying and what their interact key would do. The sim
 * decides the action (its focus); this only describes it.
 */

/** How stations are named in prompts, and whether cans go "on" or "in" them. */
const STATION_WORDS: Record<FocusTargetType, { name: string; preposition: 'on' | 'in' }> = {
  customer: { name: 'customer', preposition: 'on' },
  pickupArea: { name: 'pickup area', preposition: 'in' },
  register: { name: 'register', preposition: 'on' },
  frontCounter: { name: 'front counter', preposition: 'on' },
  counter: { name: 'counter', preposition: 'on' },
  canSupply: { name: 'can supply', preposition: 'in' },
  baseStation: { name: 'base station', preposition: 'in' },
  mixer: { name: 'mixer', preposition: 'in' },
  lidStation: { name: 'lid station', preposition: 'on' },
  shaker: { name: 'shaker', preposition: 'in' },
  shelf: { name: 'shelf', preposition: 'on' },
  disposalBin: { name: 'disposal bin', preposition: 'in' },
  brushAisle: { name: 'brush aisle', preposition: 'on' },
  sampleAisle: { name: 'sample aisle', preposition: 'on' },
  worktable: { name: 'worktable', preposition: 'on' },
  supplyRack: { name: 'supply rack', preposition: 'on' },
  bulkStorage: { name: 'bulk storage', preposition: 'in' },
  canCases: { name: 'can case shelf', preposition: 'on' },
  cartridgeRack: { name: 'cartridge rack', preposition: 'on' },
  baseShelf: { name: 'base supply shelf', preposition: 'on' },
}

const STATE_NAMES: Record<CanState, string> = {
  empty: 'empty',
  base: 'base, not mixed',
  baseShaking: 'base in the shaker',
  baseMixed: 'mixed base',
  mixing: 'mixing',
  looseLid: 'loose lid',
  hammering: 'part hammered',
  sealed: 'sealed',
  shaking: 'shaking',
  finished: 'finished',
  ready: 'ready',
  stored: 'stored',
}

/** Short sheen labels for tight spaces (the ticket strip); the full name goes alongside. */
export const SHEEN_SHORT_NAMES = Object.fromEntries(
  CONFIG.sheens.map((s) => [s.id, s.shortName])
) as Record<SheenId, string>

/** A sheen's display name. */
export function sheenName(sheen: SheenId): string {
  return CONFIG.sheens.find((s) => s.id === sheen)?.name ?? sheen
}

/**
 * "Empty can", "Water 1 · Resin 1 (2 oz) (base, not mixed)", "Base 2 oz, Matte (mixed base)",
 * "Water 1 · Resin 1 · W1.2 B0.9 (4.1 oz), Matte (mixing)", "Custom mix, Matte
 * (loose lid)", "4 oz BLU-02 Sky Blue, Satin (finished)" (7.2: its amount). Colors are named by code and name, never by
 * look alone.
 */
export function describeCan(can: {
  sheen: SheenId | null
  ounces: Ounces
  water: number
  resin: number
  state: CanState
}): string {
  const sheen = can.sheen === null ? null : sheenName(can.sheen)
  if (can.state === 'empty') return sheen ? `Empty can (${sheen})` : 'Empty can'
  if (can.state === 'baseMixed') {
    return `Base ${formatOunces(mixTotal(can))} oz${sheen ? `, ${sheen}` : ''} (mixed base)`
  }
  const match = matchCan(can)
  const paint =
    match.kind === 'color'
      ? `${formatOunces(match.amount)} oz ${match.color.code} ${match.color.name}`
      : match.kind === 'custom'
        ? 'Custom mix'
        : `${mixText(can)} (${formatOunces(mixTotal(can))} oz)`
  return `${paint}${sheen ? `, ${sheen}` : ''} (${STATE_NAMES[can.state]})`
}

/** What a carried bundle is, for the HUD: "Bundle for customer #3: 2 cans" (else `null`). */
export function describeBundle(carrying: CarriedCanHud): string | null {
  if (carrying.orderNumber !== null) {
    const cans = carrying.count === 1 ? '1 can' : `${carrying.count} cans`
    return `Bundle for customer #${carrying.orderNumber}: ${cans}`
  }
  return carrying.count > 1 ? `${carrying.count} cans of left-over paint` : null
}

/** What the player carries, for the HUD's "Carrying:" line. */
export function describeCarrying(carrying: CarriedCanHud): string {
  return describeBundle(carrying) ?? describeCan(carrying)
}

/** "Sky Blue", "2 cans", or "the can": what a prompt hands over. */
function paintWords(detail: FocusDetail | null | undefined): string {
  if (!detail) return 'the can'
  if (detail.cans > 1) return `${detail.cans} cans`
  const color = detail.color ? CONFIG.colors.find((c) => c.code === detail.color) : undefined
  return color ? color.name : 'the can'
}

export function promptText(
  action: FocusAction,
  stationType: FocusTargetType,
  detail?: FocusDetail | null,
  machine?: MachineKind | null
): string {
  const { preposition } = STATION_WORDS[stationType]
  // A machine goes by its own name ("express shaker"); the standard ones by their station's.
  const name = machine
    ? CONFIG.machines[machine].name.toLowerCase()
    : STATION_WORDS[stationType].name
  const autoLid = machine === 'autoLidHammer'
  const order = detail?.orderNumber ?? null
  switch (action) {
    case 'takeCan':
      return 'Take an empty can'
    case 'pickUp':
      if (stationType === 'pickupArea' && order !== null) {
        return `Pick up customer #${order}'s bundle`
      }
      if (stationType === 'mixer') return 'Take the can'
      if (stationType === 'shaker') return 'Take the can out'
      if (stationType === 'lidStation') return 'Take the sealed can'
      if (stationType === 'shelf' && detail?.color) {
        const forWhom = order !== null ? ` for customer #${order}` : ''
        return `Pick up ${paintWords(detail)} from the shelf${forWhom}`
      }
      return `Pick up the can from the ${name}`
    case 'place':
      if (stationType === 'pickupArea' && order !== null) {
        return detail && detail.cans > 1
          ? `Put customer #${order}'s bundle in the pickup area`
          : `Set ${paintWords(detail)} aside for customer #${order}`
      }
      if (stationType === 'frontCounter' && order !== null) {
        return `Set ${paintWords(detail)} out for customer #${order}`
      }
      if (stationType === 'mixer' || stationType === 'baseStation') return `Put in the ${name}`
      if (autoLid) return `Put on the ${name} (it seals it by itself)`
      if (stationType === 'lidStation') return 'Lid it (hold to hammer it shut)'
      if (stationType === 'shaker') return `Put in the ${name}`
      return `Put the can ${preposition} the ${name}`
    case 'deliver':
      return order !== null
        ? `Give ${paintWords(detail)} to customer #${order}`
        : `Give ${paintWords(detail)} to the customer`
    case 'handOver':
      return order !== null
        ? `Hand customer #${order} their paint`
        : 'Hand the customer their paint'
    case 'openMixer':
      return stationType === 'baseStation' ? 'Open the base station' : 'Open the mixer panel'
    case 'putLid':
      return 'Put the lid on (hold to hammer it shut)'
    case 'hammer':
      return 'Hold to hammer the lid shut'
    case 'takeOrder':
      return "Take the customer's order"
    case 'unavailable':
      return `Nothing to do at the ${name}`
    case 'dispose':
      return 'Throw the can away'
    case 'confirmDispose':
      return 'Press again to confirm: throw the can away'
    case 'takeSupply':
      if (stationType === 'canCases') return 'Take a case of empty cans'
      if (stationType === 'baseShelf') return 'Take resin or powder…'
      return 'Take a cartridge…'
    case 'unloadCase':
      if (stationType === 'baseStation') return 'Empty the bag into the powder hopper'
      return 'Unload the case (fills the can supply)'
    case 'installCartridge':
      if (stationType === 'baseStation') {
        return 'Install the resin cartridge (whatever is left in the canister is lost)'
      }
      return 'Install the cartridge (whatever is left in the canister is lost)'
    case 'returnSupply':
      return 'Put it back on the shelf'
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

/** Shows a printed character as a key label: letters in capitals, like most keycaps. */
function printedLabel(char: string): string {
  const upper = char.toLocaleUpperCase()
  return /^\p{L}$/u.test(char) && [...upper].length === 1 ? upper : char
}

/**
 * A short label for a `KeyboardEvent.code`, as printed on that key in `layout` (default US
 * QWERTY): "KeyE" → "E" on QWERTY, "." on Dvorak; "Numpad1" → "Num 1", "ArrowUp" → "↑",
 * "Space" → "Space". Number-row keys are labelled with their digit on every layout: each keycap
 * carries it, even where (AZERTY) it needs Shift, and the game takes the key either way.
 */
export function keyLabel(code: string, layout: KeyLayoutMap = QWERTY_LAYOUT): string {
  const digit = /^Digit(\d)$/.exec(code)
  if (digit) return digit[1]
  const numpad = /^Numpad(\d)$/.exec(code)
  if (numpad) return `Num ${numpad[1]}`
  const printed = layout.get(code)
  if (printed) return printedLabel(printed)
  const letter = /^Key([A-Z])$/.exec(code)
  if (letter) return letter[1]
  return KEY_NAMES[code] ?? code
}

/** What each bindable action is called in Settings and the HUD. */
export const ACTION_LABELS: Record<BindingAction, string> = {
  moveUp: 'Move up',
  moveDown: 'Move down',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  interact: 'Interact',
  recipeBook: 'Recipe book',
  orders: 'Active orders',
  ping: 'Ping',
  quickMessage: 'Quick messages',
  zoom: 'Zoom out',
  cancel: 'Cancel / menu',
}

/** The main key of an action, labelled, or "unbound". */
export function mainKeyLabel(
  bindings: KeyBindings,
  action: BindingAction,
  layout: KeyLayoutMap = QWERTY_LAYOUT
): string {
  const code = bindings[action][0]
  return code ? keyLabel(code, layout) : 'unbound'
}

/**
 * How to walk with the bound keys, up, left, down, right, as alternatives: ["W A S D", "↑ ← ↓ →"]
 * when every direction has a second key (["W A S D"] when none has), otherwise each direction's
 * keys in one group: ["I/↑ A S D"].
 */
export function movementKeyGroups(
  bindings: KeyBindings,
  layout: KeyLayoutMap = QWERTY_LAYOUT
): string[] {
  const label = (code: string) => keyLabel(code, layout)
  const order = ['moveUp', 'moveLeft', 'moveDown', 'moveRight'] as const
  const keys = order.map((action) => bindings[action])
  const counts = new Set(keys.map((codes) => Math.min(codes.length, 2)))
  if (counts.size === 1 && !counts.has(0)) {
    return [0, 1]
      .filter((slot) => slot < keys[0].length)
      .map((slot) => keys.map((codes) => label(codes[slot])).join(' '))
  }
  return [
    keys.map((codes) => (codes.length > 0 ? codes.map(label).join('/') : '(unbound)')).join(' '),
  ]
}

/** The movement keys as text: "W A S D or ↑ ← ↓ →" (see `movementKeyGroups`). */
export function movementKeysText(
  bindings: KeyBindings,
  layout: KeyLayoutMap = QWERTY_LAYOUT
): string {
  return movementKeyGroups(bindings, layout).join(' or ')
}

/** One HUD prompt: the key to press (none when nothing can be done) and what it does or why not. */
export interface HudPrompt {
  key: string | null
  text: string
}

function focusPrompt(focus: FocusHud, bindings: KeyBindings, layout: KeyLayoutMap): HudPrompt {
  if (focus.action === 'unavailable') {
    return {
      key: null,
      text: focus.reason ?? promptText(focus.action, focus.stationType, null, focus.machine),
    }
  }
  const code = bindings.interact[0]
  return {
    key: code ? keyLabel(code, layout) : '(unbound)',
    text: promptText(focus.action, focus.stationType, focus.detail, focus.machine),
  }
}

/** The key to show for the player's focus and what it does, or `null` with nothing to do. */
export function hudPrompt(
  hud: PlayerHud,
  bindings: KeyBindings,
  layout: KeyLayoutMap = QWERTY_LAYOUT
): HudPrompt | null {
  return hud.focus ? focusPrompt(hud.focus, bindings, layout) : null
}

/** An ingredient's display name. */
export function ingredientName(id: IngredientId): string {
  return CONFIG.ingredients.find((i) => i.id === id)?.name ?? id
}

/** A recipe's share in words (7.1: recipes are in parts, not ounces): "3 parts", "1 part". */
export function partsText(parts: number): string {
  return `${parts} ${parts === 1 ? 'part' : 'parts'}`
}

/** A display color as CSS. */
export function cssColor(rgb: number | null): string {
  return rgb === null ? 'transparent' : `#${rgb.toString(16).padStart(6, '0')}`
}

/** A CSS colour with an alpha, from 0xRRGGBB. */
export function cssAlpha(rgb: number, alpha: number): string {
  const r = (rgb >> 16) & 0xff
  const g = (rgb >> 8) & 0xff
  const b = rgb & 0xff
  return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 100) / 100})`
}

/**
 * Short names for the hints, so they fit two to a row in the bottom-right corner; each hint's
 * accessible name and tooltip keep the full one ("Tab Recipe book").
 */
export const SHORTCUT_SHORT_LABELS: Record<ShortcutAction, string> = {
  recipeBook: 'Recipes',
  orders: 'Orders',
  ping: 'Ping',
  quickMessage: 'Messages',
  zoom: 'Zoom',
}
