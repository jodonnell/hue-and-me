import { pageStorage } from '@/src/net'
import { APRONS, CONFIG, cleanName, type Apron } from '@/src/sim'
import {
  BINDING_ACTIONS,
  DEFAULT_KEY_BINDINGS,
  type BindingAction,
  type KeyBindings,
} from './keyboard'
import {
  KEYBOARD_LAYOUT_SETTINGS,
  type KeyLayoutMap,
  type KeyboardLayoutSetting,
} from './keyboardLayouts'
import { createNotifier } from './viewStore'

/*
 * This browser's settings: key bindings, keyboard layout, volumes and mute, UI scale, reduced motion, high
 * contrast, screen shake, the name and
 * apron to start a lobby with, the colors pinned in the color book and whether the in-game info
 * panel is minimized. They are the player's own: kept in this browser's `localStorage`
 * under one key, never sent to the partner. What's stored is untrusted (another version of the
 * game, an extension, a hand edit), so it is read back through `parseSettings`, which never
 * throws: unknown fields are dropped and anything unusable falls back to its default.
 *
 * Settings live in `session` rather than `save` because the bindings' actions are session types
 * (input preferences, not game rules) and `save` may only import `sim`.
 */

export type ReducedMotionSetting = 'system' | 'on' | 'off'

/** How much the 3D store draws: by how quick the frames are, or always the same. */
export const GRAPHICS_SETTINGS = ['auto', 'high', 'medium', 'low'] as const
export type GraphicsSetting = (typeof GRAPHICS_SETTINGS)[number]

export interface Settings {
  bindings: KeyBindings
  /**
   * Which layout key labels follow: `auto` asks the browser (QWERTY labels if it can't tell), or a
   * named layout. Labels only: bindings stay by key position.
   */
  keyboardLayout: KeyboardLayoutSetting
  /** Volumes, 0–100 (see `effectsGain` in `sounds.ts` and `musicGain` in `music.ts`). */
  masterVolume: number
  musicVolume: number
  effectsVolume: number
  /** Silences every sound, whatever the volumes. */
  muted: boolean
  /** Size of the HTML overlay (menus, HUD), in percent: one of `SETTINGS_CONFIG.uiScales`. */
  uiScale: number
  graphics: GraphicsSetting
  /** The store looks like a miniature: a little blurred at the top and bottom of the screen. */
  miniature: boolean
  /** Drop bobbing, pulsing and transitions: follow the system setting, or always on or off. */
  reducedMotion: ReducedMotionSetting
  /**
   * High-contrast colors for the HUD and the store: black and white with strong outlines, solid
   * backgrounds behind text, no pale pastels.
   */
  highContrast: boolean
  /**
   * A small shake of the view when something goes wrong (a customer walks out angry, lights out
   * with customers still waiting). Never with reduced motion.
   */
  screenShake: boolean
  /** The name last used in a lobby ('' for none): new lobbies start with it. */
  playerName: string
  /** The apron last picked in a lobby: new lobbies ask for it if it's free. */
  apron: Apron | null
  /**
   * Catalog color codes this player pinned in the color book, oldest first (at most
   * `SETTINGS_CONFIG.maxPinnedColors`). The book lists them first; the mixer panel shows them.
   */
  pinnedColors: readonly string[]
  /**
   * Whether the in-game info panel (top left: room code, controls, debug buttons) is folded down
   * to a small button.
   */
  infoPanelMinimized: boolean
  /**
   * Whether this player has started (or turned down) the tutorial: until then the main menu
   * suggests it (5.5).
   */
  tutorialSeen: boolean
}

export const SETTINGS_CONFIG = {
  /** The `localStorage` key holding the settings. */
  storageKey: 'hue-and-me-settings',
  /**
   * Bump when the stored shape changes, and read the older shape in `parseSettings`. 2: the
   * pick up / place binding is gone (its key becomes Interact's second key, see `parseBindings`).
   * 3: high contrast and screen shake (older settings get their defaults). 4: mute (older
   * settings aren't muted). 5: the tutorial nudge and warehouse tip markers (older settings
   * haven't seen either). The warehouse tip is gone (6.1): a stored `warehouseTipSeen` is ignored.
   * 6: graphics and the miniature look (older settings get their defaults).
   */
  version: 6,
  /** Longest stored value read back, in characters (far above what is written). */
  maxStoredChars: 16 * 1024,
  /** Most keys one action can have (a main key and a second key). */
  maxKeysPerAction: 2,
  /** UI scale choices, in percent. */
  uiScales: [80, 90, 100, 110, 125, 150] as readonly number[],
  /** Most colors pinned in the color book at once. */
  maxPinnedColors: 6,
} as const

export const DEFAULT_SETTINGS: Settings = {
  bindings: DEFAULT_KEY_BINDINGS,
  keyboardLayout: 'auto',
  masterVolume: 80,
  musicVolume: 70,
  effectsVolume: 80,
  muted: false,
  uiScale: 100,
  graphics: 'auto',
  miniature: false,
  reducedMotion: 'system',
  highContrast: false,
  screenShake: true,
  playerName: '',
  apron: null,
  pinnedColors: [],
  infoPanelMinimized: false,
  tutorialSeen: false,
}

/**
 * The binding that can't be changed: Esc is always `cancel`'s main key, so there is always a way
 * out of a menu (and out of choosing a key in Settings).
 */
export const LOCKED_BINDING = { action: 'cancel', slot: 0, code: 'Escape' } as const

const NAMED_KEYS = new Set([
  'Space',
  'Tab',
  'Enter',
  'Backspace',
  'ShiftLeft',
  'ShiftRight',
  'Minus',
  'Equal',
  'BracketLeft',
  'BracketRight',
  'Backslash',
  'IntlBackslash',
  'Semicolon',
  'Quote',
  'Backquote',
  'Comma',
  'Period',
  'Slash',
  'Insert',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

/**
 * Whether a key (`KeyboardEvent.code`) can be bound: letters, digits, the number pad, arrows,
 * punctuation, Shift, Space, Tab, Enter and the editing keys. Not Esc (always cancel), Ctrl, Alt,
 * Cmd/Windows, Caps Lock (macOS sends no key-up for it) or the function keys (the browser's).
 */
export function isBindableKey(code: string): boolean {
  return (
    NAMED_KEYS.has(code) ||
    /^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right))$/.test(code) ||
    /^Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter)$/.test(code)
  )
}

/** The action a key is bound to, if any. */
export function actionForKey(bindings: KeyBindings, code: string): BindingAction | null {
  return BINDING_ACTIONS.find((action) => bindings[action].includes(code)) ?? null
}

function isLocked(action: BindingAction, slot: number): boolean {
  return action === LOCKED_BINDING.action && slot === LOCKED_BINDING.slot
}

/** What became of a key binding change. */
export type BindResult =
  | {
      ok: true
      bindings: KeyBindings
      /**
       * The action the key was taken from, and the key it got in exchange (the one replaced),
       * or `null` if it had a spare key and simply lost this one. `null` if no other action had it.
       */
      swapped: { action: BindingAction; key: string | null } | null
    }
  | {
      ok: false
      /**
       * `notBindable`: the key can't be bound (see `isBindableKey`); `locked`: Esc as cancel's
       * main key can't change; `lastKey`: it would leave `action` with no key at all.
       */
      reason: 'notBindable' | 'locked' | 'lastKey'
      action?: BindingAction
    }

/**
 * Binds `code` to `action` as its main (`slot` 0) or second (`slot` 1) key. A key does one thing
 * only: if another action has it, the two swap (that action gets the key this one had in that
 * slot). With no key to give back, the other action just loses it, unless it was that action's
 * only key (refused: `lastKey`).
 */
export function assignKey(
  bindings: KeyBindings,
  action: BindingAction,
  slot: number,
  code: string
): BindResult {
  const keys = bindings[action]
  if (!Number.isInteger(slot) || slot < 0 || slot >= SETTINGS_CONFIG.maxKeysPerAction) {
    return { ok: false, reason: 'notBindable' }
  }
  // A new second key goes after the main one.
  const at = Math.min(slot, keys.length)
  if (isLocked(action, at)) return { ok: false, reason: 'locked' }
  if (!isBindableKey(code)) return { ok: false, reason: 'notBindable' }
  const old = keys[at] ?? null
  if (old === code) return { ok: true, bindings, swapped: null }

  const next: Record<BindingAction, string[]> = { ...bindings } as Record<BindingAction, string[]>
  const owner = actionForKey(bindings, code)
  if (owner === action) {
    // Already this action's other key: they change places (or it stays put if there's no other).
    if (old === null) return { ok: true, bindings, swapped: null }
    next[action] = keys.map((key) => (key === code ? old : key === old ? code : key))
    return { ok: true, bindings: next, swapped: null }
  }
  let swapped: { action: BindingAction; key: string | null } | null = null
  if (owner) {
    const ownerKeys = bindings[owner]
    if (old === null && ownerKeys.length <= 1)
      return { ok: false, reason: 'lastKey', action: owner }
    next[owner] =
      old === null
        ? ownerKeys.filter((key) => key !== code)
        : ownerKeys.map((key) => (key === code ? old : key))
    swapped = { action: owner, key: old }
  }
  const mine = [...keys]
  mine[at] = code
  next[action] = mine
  return { ok: true, bindings: next, swapped }
}

/** Removes `action`'s key in `slot`. Refused for an action's only key and for Esc as cancel. */
export function clearKey(bindings: KeyBindings, action: BindingAction, slot: number): BindResult {
  const keys = bindings[action]
  if (slot < 0 || slot >= keys.length) return { ok: true, bindings, swapped: null }
  if (isLocked(action, slot)) return { ok: false, reason: 'locked' }
  if (keys.length <= 1) return { ok: false, reason: 'lastKey', action }
  return {
    ok: true,
    bindings: { ...bindings, [action]: keys.filter((_, i) => i !== slot) },
    swapped: null,
  }
}

const MOVE_ACTIONS: readonly BindingAction[] = ['moveUp', 'moveDown', 'moveLeft', 'moveRight']

/**
 * Actions left where they are by "Put actions on their letters": zoom's Z is printed on a
 * movement key on AZERTY (where W is), so it stays by position, next to movement.
 */
const POSITIONAL_ACTIONS: readonly BindingAction[] = [...MOVE_ACTIONS, 'zoom']

/**
 * The actions "Put actions on their letters" moves, with their letters: every action whose
 * default key is a letter, except movement (which keeps its shape by position) and zoom.
 */
export const LETTER_ACTIONS: readonly { action: BindingAction; letter: string }[] =
  BINDING_ACTIONS.filter((action) => !POSITIONAL_ACTIONS.includes(action)).flatMap((action) => {
    const letter = /^Key([A-Z])$/.exec(DEFAULT_KEY_BINDINGS[action][0] ?? '')?.[1]
    return letter ? [{ action, letter }] : []
  })

/**
 * `bindings` with each of `LETTER_ACTIONS` moved, as its main key, onto the key that prints its
 * letter in `map` ("Put actions on their letters"): on Dvorak, Interact goes to the key printed
 * E. Movement stays by position. A key another action has is swapped as in Settings (on Dvorak
 * Move right gets Interact's old key). `null` if the layout lacks one of the letters, prints it
 * on a key that can't be bound, or a swap is refused.
 */
export function letterKeyBindings(bindings: KeyBindings, map: KeyLayoutMap): KeyBindings | null {
  const byChar = new Map<string, string>()
  for (const [code, char] of map) {
    const lower = char.toLowerCase()
    if (!byChar.has(lower)) byChar.set(lower, code)
  }
  let result = bindings
  for (const { action, letter } of LETTER_ACTIONS) {
    const code = byChar.get(letter.toLowerCase())
    if (code === undefined || !isBindableKey(code)) return null
    const assigned = assignKey(result, action, 0, code)
    if (!assigned.ok) return null
    result = assigned.bindings
  }
  return result
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The action older settings had for picking up and putting down (Space by default). Interact
 * does that now; its stored keys are read only to hand Interact a second key.
 */
const OLD_PICK_UP_ACTION = 'pickUpPlace'

/**
 * Reads stored bindings; anything that can't make a usable set gives the defaults. Bindings
 * stored before the single interact key may hold `pickUpPlace`: it's dropped, and its first key
 * that's still free becomes Interact's second key if Interact has room (so Space keeps working).
 */
export function parseBindings(value: unknown): KeyBindings {
  if (!isRecord(value)) return DEFAULT_KEY_BINDINGS
  const used = new Set<string>([LOCKED_BINDING.code])
  const result = {} as Record<BindingAction, string[]>
  for (const action of BINDING_ACTIONS) {
    const raw = Object.hasOwn(value, action) ? value[action] : undefined
    const keys: string[] = action === LOCKED_BINDING.action ? [LOCKED_BINDING.code] : []
    if (Array.isArray(raw)) {
      for (const code of raw) {
        if (keys.length >= SETTINGS_CONFIG.maxKeysPerAction) break
        if (typeof code !== 'string' || !isBindableKey(code) || used.has(code)) continue
        keys.push(code)
        used.add(code)
      }
    }
    result[action] = keys
  }
  const old = Object.hasOwn(value, OLD_PICK_UP_ACTION) ? value[OLD_PICK_UP_ACTION] : undefined
  if (Array.isArray(old) && result.interact.length < SETTINGS_CONFIG.maxKeysPerAction) {
    const code = old.find(
      (c): c is string => typeof c === 'string' && isBindableKey(c) && !used.has(c)
    )
    if (code !== undefined) {
      result.interact.push(code)
      used.add(code)
    }
  }
  // An action left without keys (e.g. one added since these were saved) gets its free defaults,
  // or else the first free spare key, so the player's other choices are kept.
  for (const action of BINDING_ACTIONS) {
    if (result[action].length > 0) continue
    const free = DEFAULT_KEY_BINDINGS[action].filter((code) => !used.has(code))
    const spare = SPARE_KEYS.find((code) => !used.has(code))
    for (const code of free.length > 0 ? free : spare ? [spare] : []) {
      result[action].push(code)
      used.add(code)
    }
    if (result[action].length === 0) return DEFAULT_KEY_BINDINGS
  }
  return result
}

/** Keys handed to an action that would otherwise have none: letters, then digits. */
const SPARE_KEYS: readonly string[] = [
  ...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`),
  ...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
]

function volume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(100, Math.max(0, Math.round(value)))
}

/**
 * Reads stored pins: catalog codes only (a color since removed is dropped), each once, at most
 * `SETTINGS_CONFIG.maxPinnedColors`, oldest kept.
 */
export function parsePinnedColors(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const pins: string[] = []
  for (const code of value) {
    if (pins.length >= SETTINGS_CONFIG.maxPinnedColors) break
    if (typeof code !== 'string' || pins.includes(code)) continue
    if (CONFIG.colors.some((color) => color.code === code)) pins.push(code)
  }
  return pins
}

/** What became of pinning or unpinning a color. */
export type PinResult = { ok: true; pins: string[] } | { ok: false; reason: 'full' | 'unknown' }

/**
 * Pins a color (added last) or unpins it if pinned. Refused for a code not in the catalog, and
 * when `SETTINGS_CONFIG.maxPinnedColors` are already pinned (`full`: unpin one first).
 */
export function togglePinnedColor(pins: readonly string[], code: string): PinResult {
  if (pins.includes(code)) return { ok: true, pins: pins.filter((c) => c !== code) }
  if (!CONFIG.colors.some((color) => color.code === code)) return { ok: false, reason: 'unknown' }
  if (pins.length >= SETTINGS_CONFIG.maxPinnedColors) return { ok: false, reason: 'full' }
  return { ok: true, pins: [...pins, code] }
}

/** A stored on/off setting: a boolean, else the default. */
function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Reads stored settings (any value at all), field by field; never throws. */
export function parseSettings(value: unknown): Settings {
  if (!isRecord(value)) return DEFAULT_SETTINGS
  const get = (key: string): unknown => (Object.hasOwn(value, key) ? value[key] : undefined)
  const d = DEFAULT_SETTINGS
  const uiScale = get('uiScale')
  const graphics = get('graphics')
  const reducedMotion = get('reducedMotion')
  const name = get('playerName')
  const apron = get('apron')
  const keyboardLayout = get('keyboardLayout')
  return {
    bindings: parseBindings(get('bindings')),
    keyboardLayout: KEYBOARD_LAYOUT_SETTINGS.find((l) => l === keyboardLayout) ?? d.keyboardLayout,
    masterVolume: volume(get('masterVolume'), d.masterVolume),
    musicVolume: volume(get('musicVolume'), d.musicVolume),
    effectsVolume: volume(get('effectsVolume'), d.effectsVolume),
    muted: flag(get('muted'), d.muted),
    uiScale:
      typeof uiScale === 'number' && SETTINGS_CONFIG.uiScales.includes(uiScale)
        ? uiScale
        : d.uiScale,
    graphics: GRAPHICS_SETTINGS.find((g) => g === graphics) ?? d.graphics,
    miniature: flag(get('miniature'), d.miniature),
    reducedMotion:
      reducedMotion === 'on' || reducedMotion === 'off' || reducedMotion === 'system'
        ? reducedMotion
        : d.reducedMotion,
    highContrast: flag(get('highContrast'), d.highContrast),
    screenShake: flag(get('screenShake'), d.screenShake),
    playerName: typeof name === 'string' && name.length <= 256 ? cleanName(name) : '',
    apron: APRONS.find((a) => a === apron) ?? null,
    pinnedColors: parsePinnedColors(get('pinnedColors')),
    infoPanelMinimized: get('infoPanelMinimized') === true,
    tutorialSeen: get('tutorialSeen') === true,
  }
}

/** Whether to reduce motion, given the setting and the system's preference. */
export function reducedMotionOn(setting: ReducedMotionSetting, systemPrefers: boolean): boolean {
  return setting === 'on' || (setting === 'system' && systemPrefers)
}

/** Whether the view may shake: the setting is on and motion isn't reduced. */
export function screenShakeOn(screenShake: boolean, reducedMotion: boolean): boolean {
  return screenShake && !reducedMotion
}

/** The bit of `localStorage` settings need. */
export interface SettingsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface SettingsStore {
  /** The current settings (the same object until they change). */
  get(): Settings
  /** Calls `listener` after every change; returns a function that stops it. */
  subscribe(listener: () => void): () => void
  /** Changes some settings (checked like stored ones) and stores them all. */
  update(patch: Partial<Settings>): void
  /** Puts the key bindings back to the defaults. */
  resetBindings(): void
  /**
   * Puts every setting back to its default, except the remembered name, apron, pins, whether
   * the info panel is minimized and whether the tutorial was seen.
   */
  resetAll(): void
}

/** Reads the stored settings (defaults if there are none or they can't be read). */
export function loadSettings(storage: SettingsStorage | null): Settings {
  let raw: string | null
  try {
    raw = storage?.getItem(SETTINGS_CONFIG.storageKey) ?? null
  } catch {
    return DEFAULT_SETTINGS
  }
  if (!raw || raw.length > SETTINGS_CONFIG.maxStoredChars) return DEFAULT_SETTINGS
  try {
    return parseSettings(JSON.parse(raw))
  } catch {
    return DEFAULT_SETTINGS
  }
}

/**
 * This browser's settings, read once from `storage` (default `localStorage`; `null` keeps them
 * in memory only) and written back on every change. If storage refuses, changes still apply
 * until the page closes.
 */
export function createSettingsStore(
  storage: SettingsStorage | null = pageStorage()
): SettingsStore {
  let settings = loadSettings(storage)
  const listeners = createNotifier()

  const set = (next: Settings) => {
    settings = next
    try {
      storage?.setItem(
        SETTINGS_CONFIG.storageKey,
        JSON.stringify({ version: SETTINGS_CONFIG.version, ...settings })
      )
    } catch {
      // Full or blocked: the change lasts until the page closes.
    }
    listeners.emit()
  }

  return {
    get: () => settings,
    subscribe: (listener) => listeners.add(listener),
    update(patch) {
      set(parseSettings({ ...settings, ...patch }))
    },
    resetBindings() {
      set({ ...settings, bindings: DEFAULT_KEY_BINDINGS })
    },
    resetAll() {
      set({
        ...DEFAULT_SETTINGS,
        playerName: settings.playerName,
        apron: settings.apron,
        pinnedColors: settings.pinnedColors,
        infoPanelMinimized: settings.infoPanelMinimized,
        tutorialSeen: settings.tutorialSeen,
      })
    },
  }
}
