import {
  DEFAULT_KEY_BINDINGS,
  DEFAULT_SETTINGS,
  KEYBOARD_LAYOUTS,
  LETTER_ACTIONS,
  QWERTY_LAYOUT,
  assignKey,
  createKeyLayoutDetector,
  createSettingsStore,
  effectiveKeyLayout,
  letterKeyBindings,
  namedLayoutOf,
  parseSettings,
  sameBindings,
  type BrowserKeyboard,
  type BrowserLayoutMap,
  type KeyLayoutMap,
  type SettingsStorage,
  selectPlayerHud,
} from '@/src/session'
import { hudPrompt, keyLabel, mainKeyLabel, movementKeysText } from '@/src/ui/prompts'
import { createGame } from '@/src/sim'

const { dvorak, azerty, colemak } = KEYBOARD_LAYOUTS

/** A browser layout map, as `getLayoutMap()` resolves it. */
function browserMap(map: KeyLayoutMap): BrowserLayoutMap {
  return { forEach: (callback) => map.forEach((value, key) => callback(value, key)) }
}

/** A fake `navigator.keyboard` whose layout can be switched. */
function fakeKeyboard(initial: KeyLayoutMap) {
  let layout = initial
  const listeners = new Set<() => void>()
  const keyboard = {
    getLayoutMap: vi.fn(() => Promise.resolve(browserMap(layout))),
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'layoutchange') listeners.add(listener)
    },
    removeEventListener: (type: string, listener: () => void) => {
      if (type === 'layoutchange') listeners.delete(listener)
    },
  } satisfies BrowserKeyboard
  return {
    keyboard,
    listeners,
    switchTo(next: KeyLayoutMap) {
      layout = next
      for (const listener of [...listeners]) listener()
    },
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('key labels on each layout', () => {
  it('QWERTY: the codes’ own names', () => {
    expect(keyLabel('KeyE', QWERTY_LAYOUT)).toBe('E')
    expect(movementKeysText(DEFAULT_KEY_BINDINGS, QWERTY_LAYOUT)).toBe('W A S D or ↑ ← ↓ →')
    expect(keyLabel('Semicolon', QWERTY_LAYOUT)).toBe(';')
    expect(keyLabel('Quote', QWERTY_LAYOUT)).toBe("'")
    expect(keyLabel('Minus', QWERTY_LAYOUT)).toBe('-')
    expect(keyLabel('IntlBackslash', QWERTY_LAYOUT)).toBe('ISO \\')
  })

  it('Dvorak: the default keys are labelled with what Dvorak prints there', () => {
    expect(movementKeysText(DEFAULT_KEY_BINDINGS, dvorak)).toBe(', A O E or ↑ ← ↓ →')
    expect(mainKeyLabel(DEFAULT_KEY_BINDINGS, 'interact', dvorak)).toBe('.')
    expect(mainKeyLabel(DEFAULT_KEY_BINDINGS, 'orders', dvorak)).toBe("'")
    expect(mainKeyLabel(DEFAULT_KEY_BINDINGS, 'ping', dvorak)).toBe('U')
    // Punctuation moves too.
    expect(keyLabel('Semicolon', dvorak)).toBe('S')
    expect(keyLabel('Quote', dvorak)).toBe('-')
    expect(keyLabel('Minus', dvorak)).toBe('[')
    expect(keyLabel('Slash', dvorak)).toBe('Z')
    expect(keyLabel('Digit1', dvorak)).toBe('1')
  })

  it('AZERTY: ZQSD, and the number row keeps its digits', () => {
    expect(movementKeysText(DEFAULT_KEY_BINDINGS, azerty)).toBe('Z Q S D or ↑ ← ↓ →')
    expect(mainKeyLabel(DEFAULT_KEY_BINDINGS, 'interact', azerty)).toBe('E')
    expect(mainKeyLabel(DEFAULT_KEY_BINDINGS, 'orders', azerty)).toBe('A')
    // The number row prints &é"'( unshifted, but every keycap carries its digit (the mixer's keys).
    for (let digit = 1; digit <= 9; digit++)
      expect(keyLabel(`Digit${digit}`, azerty)).toBe(`${digit}`)
    expect(azerty.get('Digit1')).toBe('&')
    expect(azerty.get('Digit2')).toBe('é')
    expect(keyLabel('Numpad1', azerty)).toBe('Num 1')
    expect(keyLabel('Semicolon', azerty)).toBe('M')
    expect(keyLabel('KeyM', azerty)).toBe(',')
    expect(keyLabel('Quote', azerty)).toBe('Ù')
    expect(keyLabel('Minus', azerty)).toBe(')')
    expect(keyLabel('IntlBackslash', azerty)).toBe('<')
  })

  it('Colemak: WASD sits on W A R S', () => {
    expect(movementKeysText(DEFAULT_KEY_BINDINGS, colemak)).toBe('W A R S or ↑ ← ↓ →')
    expect(mainKeyLabel(DEFAULT_KEY_BINDINGS, 'interact', colemak)).toBe('F')
    expect(mainKeyLabel(DEFAULT_KEY_BINDINGS, 'ping', colemak)).toBe('T')
    expect(keyLabel('Semicolon', colemak)).toBe('O')
    expect(keyLabel('KeyP', colemak)).toBe(';')
    expect(keyLabel('Digit5', colemak)).toBe('5')
  })

  it('keys with no printed character are named the same on every layout', () => {
    for (const layout of Object.values(KEYBOARD_LAYOUTS)) {
      expect(keyLabel('Space', layout)).toBe('Space')
      expect(keyLabel('ArrowUp', layout)).toBe('↑')
      expect(keyLabel('Escape', layout)).toBe('Esc')
      expect(keyLabel('Tab', layout)).toBe('Tab')
      expect(keyLabel('NumpadEnter', layout)).toBe('Num Enter')
    }
  })

  it('shows HUD prompts with the layout’s label', () => {
    const hud = {
      ...selectPlayerHud(createGame(1), 'p1'),
      focus: {
        stationId: 'can-supply',
        stationType: 'canSupply' as const,
        slot: null,
        action: 'takeCan' as const,
        reason: null,
      },
    }
    expect(hudPrompt(hud, DEFAULT_KEY_BINDINGS, dvorak)?.key).toBe('.')
    expect(hudPrompt(hud, DEFAULT_KEY_BINDINGS, colemak)?.key).toBe('F')
  })

  it('labels a key remapped on a non-QWERTY layout by what that layout prints', () => {
    // A Dvorak player presses the key printed E (QWERTY's D spot) for Interact.
    const result = assignKey(DEFAULT_KEY_BINDINGS, 'interact', 0, 'KeyD')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(mainKeyLabel(result.bindings, 'interact', dvorak)).toBe('E')
    // It was Move right's key, which now has Interact's old one: printed "." on Dvorak.
    expect(mainKeyLabel(result.bindings, 'moveRight', dvorak)).toBe('.')
  })

  it('uses a browser-reported layout as given, capitalizing letters', () => {
    const german = new Map([
      ['KeyY', 'z'],
      ['KeyZ', 'y'],
      ['Semicolon', 'ö'],
      ['Minus', 'ß'],
    ])
    expect(keyLabel('KeyY', german)).toBe('Z')
    expect(keyLabel('Semicolon', german)).toBe('Ö')
    expect(keyLabel('Minus', german)).toBe('ß')
    // Positions the browser left out fall back to their names.
    expect(keyLabel('KeyQ', german)).toBe('Q')
    expect(keyLabel('Comma', german)).toBe(',')
  })
})

describe('which layout labels follow', () => {
  it('Automatic uses the browser’s layout, or QWERTY when it can’t tell', () => {
    expect(effectiveKeyLayout('auto', dvorak)).toBe(dvorak)
    expect(effectiveKeyLayout('auto', null)).toBe(QWERTY_LAYOUT)
  })

  it('a named layout in Settings overrides what the browser reports', () => {
    expect(effectiveKeyLayout('azerty', dvorak)).toBe(azerty)
    expect(effectiveKeyLayout('dvorak', null)).toBe(dvorak)
    expect(effectiveKeyLayout('qwerty', colemak)).toBe(QWERTY_LAYOUT)
  })

  it('recognizes the named layouts in a browser-reported map', () => {
    for (const [name, table] of Object.entries(KEYBOARD_LAYOUTS)) {
      // The browser may differ on punctuation (national variants): only letters count.
      const reported = new Map(table)
      reported.set('Backquote', '§')
      expect(namedLayoutOf(reported)).toBe(name)
    }
    expect(namedLayoutOf(new Map([['KeyY', 'z']]))).toBeNull()
  })
})

describe('detecting the layout', () => {
  it('reads the browser’s layout map where getLayoutMap exists', async () => {
    const { keyboard } = fakeKeyboard(dvorak)
    const detector = createKeyLayoutDetector(keyboard)
    expect(detector.get()).toBeNull()
    await detector.refresh()
    expect(detector.get()?.get('KeyE')).toBe('.')
    expect(namedLayoutOf(detector.get()!)).toBe('dvorak')
    detector.dispose()
  })

  it('reports nothing without getLayoutMap, or when the browser refuses', async () => {
    const none = createKeyLayoutDetector(undefined)
    await none.refresh()
    expect(none.get()).toBeNull()

    const noApi = createKeyLayoutDetector({})
    await noApi.refresh()
    expect(noApi.get()).toBeNull()

    const refusing = createKeyLayoutDetector({
      getLayoutMap: () => Promise.reject(new Error('not allowed in this frame')),
    })
    await refusing.refresh()
    expect(refusing.get()).toBeNull()
  })

  it('checks again on layoutchange and on focus, telling listeners only of real changes', async () => {
    const fake = fakeKeyboard(QWERTY_LAYOUT)
    const focus = new EventTarget()
    const detector = createKeyLayoutDetector(fake.keyboard, focus)
    const listener = vi.fn()
    detector.subscribe(listener)
    await flush()
    expect(namedLayoutOf(detector.get()!)).toBe('qwerty')
    expect(listener).toHaveBeenCalledTimes(1)
    const first = detector.get()

    // The same layout again: nothing changes, not even the object.
    focus.dispatchEvent(new Event('focus'))
    await flush()
    expect(detector.get()).toBe(first)
    expect(listener).toHaveBeenCalledTimes(1)

    fake.switchTo(colemak)
    await flush()
    expect(namedLayoutOf(detector.get()!)).toBe('colemak')
    expect(listener).toHaveBeenCalledTimes(2)

    detector.dispose()
    expect(fake.listeners.size).toBe(0)
  })

  it('drops odd entries in what the browser reports', async () => {
    const detector = createKeyLayoutDetector({
      getLayoutMap: () =>
        Promise.resolve(
          browserMap(
            new Map([
              ['KeyA', 'q'],
              ['KeyB', ''],
              ['KeyC', 'Dead'],
            ])
          )
        ),
    })
    await detector.refresh()
    expect([...detector.get()!]).toEqual([['KeyA', 'q']])
  })
})

describe('putting actions on their letters (the optional preset)', () => {
  it('moves the action letters (E, Q, F, G), never movement on its own', () => {
    expect(LETTER_ACTIONS).toEqual([
      { action: 'interact', letter: 'E' },
      { action: 'orders', letter: 'Q' },
      { action: 'ping', letter: 'F' },
      { action: 'quickMessage', letter: 'G' },
    ])
  })

  it('Dvorak: Interact on the key printed E, swapping Move right onto Interact’s old key', () => {
    const keys = letterKeyBindings(DEFAULT_KEY_BINDINGS, dvorak)!
    // Interact keeps Space as its second key.
    expect(keys.interact).toEqual(['KeyD', 'Space'])
    expect(keys.orders).toEqual(['KeyX'])
    expect(keys.ping).toEqual(['KeyY'])
    expect(mainKeyLabel(keys, 'interact', dvorak)).toBe('E')
    expect(mainKeyLabel(keys, 'orders', dvorak)).toBe('Q')
    expect(mainKeyLabel(keys, 'ping', dvorak)).toBe('F')
    expect(keys.quickMessage).toEqual(['KeyU'])
    expect(mainKeyLabel(keys, 'quickMessage', dvorak)).toBe('G')
    // Movement stays by position, except the one key E sat on, which takes Interact's old key.
    expect(keys.moveUp).toEqual(['KeyW', 'ArrowUp'])
    expect(keys.moveLeft).toEqual(['KeyA', 'ArrowLeft'])
    expect(keys.moveDown).toEqual(['KeyS', 'ArrowDown'])
    expect(keys.moveRight).toEqual(['KeyE', 'ArrowRight'])
    expect(keys.cancel).toEqual(['Escape'])
  })

  it('AZERTY and Colemak: the letters move, movement keeps its keys where it can', () => {
    const fr = letterKeyBindings(DEFAULT_KEY_BINDINGS, azerty)!
    expect(
      ['interact', 'orders', 'ping'].map((a) => mainKeyLabel(fr, a as 'ping', azerty))
    ).toEqual(['E', 'Q', 'F'])
    // Q is printed on Move left's key on AZERTY: Move left takes Active orders' old key.
    expect(fr.moveLeft).toEqual(['KeyQ', 'ArrowLeft'])
    expect(fr.moveUp).toEqual(['KeyW', 'ArrowUp'])
    const cm = letterKeyBindings(DEFAULT_KEY_BINDINGS, colemak)!
    expect(cm.interact).toEqual(['KeyK', 'Space'])
    expect(cm.ping).toEqual(['KeyE'])
    expect(movementKeysText(cm, colemak)).toBe('W A R S or ↑ ← ↓ →')
  })

  it('changes nothing on QWERTY, or once applied', () => {
    expect(
      sameBindings(letterKeyBindings(DEFAULT_KEY_BINDINGS, QWERTY_LAYOUT)!, DEFAULT_KEY_BINDINGS)
    ).toBe(true)
    for (const layout of [dvorak, azerty, colemak]) {
      const once = letterKeyBindings(DEFAULT_KEY_BINDINGS, layout)!
      expect(sameBindings(letterKeyBindings(once, layout)!, once)).toBe(true)
    }
  })

  it('starts from the current bindings', () => {
    const custom = { ...DEFAULT_KEY_BINDINGS, interact: ['KeyE', 'KeyM'] }
    expect(letterKeyBindings(custom, dvorak)!.interact).toEqual(['KeyD', 'KeyM'])
  })

  it('gives nothing for a layout missing a letter, or printing one on a key that can’t be bound', () => {
    expect(letterKeyBindings(DEFAULT_KEY_BINDINGS, new Map([['KeyA', 'e']]))).toBeNull()
    const odd = new Map([
      ['KeyE', 'e'],
      ['KeyQ', 'q'],
      ['F5', 'f'],
    ])
    expect(letterKeyBindings(DEFAULT_KEY_BINDINGS, odd)).toBeNull()
  })
})

describe('the Keyboard layout setting', () => {
  it('defaults to Automatic, and old stored settings without it still load', () => {
    expect(DEFAULT_SETTINGS.keyboardLayout).toBe('auto')
    const old = parseSettings({ version: 1, uiScale: 125 })
    expect(old.keyboardLayout).toBe('auto')
    expect(old.uiScale).toBe(125)
  })

  it('reads the named layouts and drops anything else', () => {
    for (const choice of ['auto', 'qwerty', 'dvorak', 'azerty', 'colemak'] as const) {
      expect(parseSettings({ keyboardLayout: choice }).keyboardLayout).toBe(choice)
    }
    for (const bad of ['Dvorak', 'qwertz', 3, null, { dvorak: true }]) {
      expect(parseSettings({ keyboardLayout: bad }).keyboardLayout).toBe('auto')
    }
  })

  it('is stored, and reset with everything else', () => {
    const data = new Map<string, string>()
    const storage: SettingsStorage = {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
    }
    const store = createSettingsStore(storage)
    store.update({ keyboardLayout: 'dvorak' })
    expect(createSettingsStore(storage).get().keyboardLayout).toBe('dvorak')
    store.resetBindings()
    expect(store.get().keyboardLayout).toBe('dvorak')
    store.resetAll()
    expect(store.get().keyboardLayout).toBe('auto')
  })
})
