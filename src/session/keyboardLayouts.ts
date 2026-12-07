import { BINDING_ACTIONS, type KeyBindings } from './keyboard'

/*
 * Keyboard layouts, for labelling keys. Bindings stay by position (`KeyboardEvent.code`, named
 * after the US QWERTY key in that spot), so WASD's shape stays under the left hand on any
 * layout; what changes is the label: the character the player's layout prints on that key. On
 * US Dvorak the key in QWERTY's E spot prints ".", so the prompt says ".", not "E".
 *
 * The layout comes from the browser where it can tell (`navigator.keyboard.getLayoutMap()`,
 * Chromium only), else from the "Keyboard layout" setting; Automatic with no answer from the
 * browser means QWERTY labels. The tables below are plain data (which character each position
 * prints, unshifted), like the browser's own layout map.
 */

/** Which character each key position prints: `KeyboardEvent.code` → character, unshifted. */
export type KeyLayoutMap = ReadonlyMap<string, string>

/** The layouts the setting can name. */
export type NamedKeyboardLayout = 'qwerty' | 'dvorak' | 'azerty' | 'colemak'

/** The "Keyboard layout" setting: ask the browser (`auto`), or a named layout. */
export type KeyboardLayoutSetting = 'auto' | NamedKeyboardLayout

/** Every choice of the setting, in the order Settings lists them. */
export const KEYBOARD_LAYOUT_SETTINGS: readonly KeyboardLayoutSetting[] = [
  'auto',
  'qwerty',
  'dvorak',
  'azerty',
  'colemak',
]

/** The named layouts, in the order Settings lists them. */
export const NAMED_KEYBOARD_LAYOUTS: readonly NamedKeyboardLayout[] = [
  'qwerty',
  'dvorak',
  'azerty',
  'colemak',
]

/** The positions with a printed character: the number row, letters and punctuation. */
const ROWS: readonly (readonly string[])[] = [
  [
    'Backquote',
    'Digit1',
    'Digit2',
    'Digit3',
    'Digit4',
    'Digit5',
    'Digit6',
    'Digit7',
    'Digit8',
    'Digit9',
    'Digit0',
    'Minus',
    'Equal',
  ],
  [
    'KeyQ',
    'KeyW',
    'KeyE',
    'KeyR',
    'KeyT',
    'KeyY',
    'KeyU',
    'KeyI',
    'KeyO',
    'KeyP',
    'BracketLeft',
    'BracketRight',
    'Backslash',
  ],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'],
  [
    'IntlBackslash',
    'KeyZ',
    'KeyX',
    'KeyC',
    'KeyV',
    'KeyB',
    'KeyN',
    'KeyM',
    'Comma',
    'Period',
    'Slash',
  ],
]

/**
 * A layout from its rows of printed characters, one character per position in `ROWS` (a space
 * leaves that position out).
 */
function layout(rows: readonly string[]): KeyLayoutMap {
  const map = new Map<string, string>()
  ROWS.forEach((codes, row) => {
    const chars = [...rows[row]]
    codes.forEach((code, i) => {
      const char = chars[i]
      if (char && char !== ' ') map.set(code, char)
    })
  })
  return map
}

/** Each named layout's printed characters (unshifted). */
export const KEYBOARD_LAYOUTS: Readonly<Record<NamedKeyboardLayout, KeyLayoutMap>> = {
  // US QWERTY: the codes' own names. US layouts have no ISO key (IntlBackslash) of their own.
  qwerty: layout(['`1234567890-=', 'qwertyuiop[]\\', "asdfghjkl;'", ' zxcvbnm,./']),
  // US Dvorak.
  dvorak: layout(['`1234567890[]', "',.pyfgcrl/=\\", 'aoeuidhtns-', ' ;qjkxbmwvz']),
  // French AZERTY: the number row prints symbols unshifted (the digits need Shift).
  azerty: layout(['²&é"\'(-è_çà)=', 'azertyuiop^$*', 'qsdfghjklmù', '<wxcvbn,;:!']),
  // Colemak.
  colemak: layout(['`1234567890-=', 'qwfpgjluy;[]\\', "arstdhneio'", ' zxcvbkm,./']),
}

/** The QWERTY table: what the codes are named after, and labels with no other layout known. */
export const QWERTY_LAYOUT: KeyLayoutMap = KEYBOARD_LAYOUTS.qwerty

/**
 * The layout to label keys with: a named layout from the setting wins (it's there for when the
 * browser can't tell or gets it wrong); Automatic uses what the browser reported, else QWERTY.
 */
export function effectiveKeyLayout(
  setting: KeyboardLayoutSetting,
  detected: KeyLayoutMap | null
): KeyLayoutMap {
  if (setting !== 'auto') return KEYBOARD_LAYOUTS[setting]
  return detected ?? QWERTY_LAYOUT
}

const LETTER_CODES = ROWS.flat().filter((code) => /^Key[A-Z]$/.test(code))

/**
 * Which named layout a browser-reported map is, judged on the letter keys (punctuation varies
 * between national variants of the same layout), or `null` for any other layout.
 */
export function namedLayoutOf(map: KeyLayoutMap): NamedKeyboardLayout | null {
  return (
    NAMED_KEYBOARD_LAYOUTS.find((name) => {
      const table = KEYBOARD_LAYOUTS[name]
      return LETTER_CODES.every((code) => map.get(code)?.toLowerCase() === table.get(code))
    }) ?? null
  )
}

/** Whether two bindings are the same keys in the same order. */
export function sameBindings(a: KeyBindings, b: KeyBindings): boolean {
  return BINDING_ACTIONS.every(
    (action) =>
      a[action].length === b[action].length && a[action].every((code, i) => b[action][i] === code)
  )
}

/** The bit of the browser's `KeyboardLayoutMap` used: it's map-like. */
export interface BrowserLayoutMap {
  forEach(callback: (value: string, key: string) => void): void
}

/** The bit of `navigator.keyboard` used (the Keyboard Map API; Chromium only). */
export interface BrowserKeyboard {
  getLayoutMap?: () => Promise<BrowserLayoutMap>
  addEventListener?: (type: string, listener: () => void) => void
  removeEventListener?: (type: string, listener: () => void) => void
}

type ListenerTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export interface KeyLayoutDetector {
  /** The layout the browser reports, or `null` (no API, refused, or not answered yet). */
  get(): KeyLayoutMap | null
  /** Calls `listener` whenever the reported layout changes; returns a function that stops it. */
  subscribe(listener: () => void): () => void
  /** Asks the browser again. Resolves once it has answered. */
  refresh(): Promise<void>
  /** Stops listening for layout changes. */
  dispose(): void
}

/** The longest character a reported key may print (longer is a key name, not a character). */
const MAX_REPORTED_CHARS = 2

function readMap(reported: BrowserLayoutMap): KeyLayoutMap | null {
  const map = new Map<string, string>()
  reported.forEach((value, key) => {
    if (typeof value !== 'string' || typeof key !== 'string') return
    const char = value.trim()
    if (char.length > 0 && [...char].length <= MAX_REPORTED_CHARS) map.set(key, char)
  })
  return map.size > 0 ? map : null
}

function sameMap(a: KeyLayoutMap | null, b: KeyLayoutMap | null): boolean {
  if (a === b) return true
  if (!a || !b || a.size !== b.size) return false
  for (const [code, char] of a) if (b.get(code) !== char) return false
  return true
}

/**
 * Asks the browser which layout is in use (`keyboard.getLayoutMap()`, normally
 * `navigator.keyboard`) now and again whenever it might have changed: on the keyboard's
 * `layoutchange` event where there is one, and when `focusTarget` (normally `window`) regains
 * focus, since layouts are usually switched in another app. Without the API (Firefox, Safari)
 * or if the browser refuses (e.g. in a cross-origin frame), it reports `null`.
 */
export function createKeyLayoutDetector(
  keyboard: BrowserKeyboard | null | undefined,
  focusTarget: ListenerTarget | null = null
): KeyLayoutDetector {
  let current: KeyLayoutMap | null = null
  let asked = 0
  let disposed = false
  const listeners = new Set<() => void>()
  const supported = typeof keyboard?.getLayoutMap === 'function'

  const refresh = async () => {
    if (!supported || disposed) return
    const ask = ++asked
    let next: KeyLayoutMap | null
    try {
      next = readMap(await keyboard.getLayoutMap!())
    } catch {
      next = null
    }
    // A later question's answer wins; nothing changes after dispose.
    if (ask !== asked || disposed || sameMap(current, next)) return
    current = next
    for (const listener of [...listeners]) listener()
  }
  const onChange = () => void refresh()

  if (supported) {
    keyboard.addEventListener?.('layoutchange', onChange)
    focusTarget?.addEventListener('focus', onChange)
    void refresh()
  }

  return {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh,
    dispose() {
      disposed = true
      if (!supported) return
      keyboard.removeEventListener?.('layoutchange', onChange)
      focusTarget?.removeEventListener('focus', onChange)
    },
  }
}
