// @vitest-environment node
import {
  BINDING_ACTIONS,
  DEFAULT_KEY_BINDINGS,
  DEFAULT_SETTINGS,
  SETTINGS_CONFIG,
  assignKey,
  clearKey,
  createSettingsStore,
  isBindableKey,
  loadSettings,
  parseBindings,
  parsePinnedColors,
  parseSettings,
  reducedMotionOn,
  screenShakeOn,
  togglePinnedColor,
  type KeyBindings,
  type SettingsStorage,
} from '@/src/session'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  const storage: SettingsStorage & { data: Map<string, string> } = {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  }
  return storage
}

/** Every key bound, with no key bound twice. */
function expectNoConflicts(bindings: KeyBindings) {
  const all = BINDING_ACTIONS.flatMap((action) => bindings[action])
  expect(new Set(all).size).toBe(all.length)
  for (const action of BINDING_ACTIONS) {
    expect(bindings[action].length).toBeGreaterThan(0)
    expect(bindings[action].length).toBeLessThanOrEqual(SETTINGS_CONFIG.maxKeysPerAction)
  }
}

describe('isBindableKey', () => {
  it.each(['KeyR', 'Digit3', 'Numpad5', 'NumpadEnter', 'ArrowUp', 'Space', 'Tab', 'ShiftLeft'])(
    'allows %s',
    (code) => expect(isBindableKey(code)).toBe(true)
  )
  it.each(['Escape', 'MetaLeft', 'ControlLeft', 'AltRight', 'CapsLock', 'F5', 'F12', '', 'Key'])(
    'refuses %j',
    (code) => expect(isBindableKey(code)).toBe(false)
  )
})

describe('assignKey (remapping)', () => {
  it('changes an action’s main key', () => {
    const result = assignKey(DEFAULT_KEY_BINDINGS, 'interact', 0, 'KeyR')
    expect(result).toEqual({
      ok: true,
      bindings: { ...DEFAULT_KEY_BINDINGS, interact: ['KeyR', 'Space'] },
      swapped: null,
    })
  })

  it('adds and changes a second key', () => {
    const added = assignKey(DEFAULT_KEY_BINDINGS, 'interact', 1, 'KeyR')
    expect(added.ok && added.bindings.interact).toEqual(['KeyE', 'KeyR'])
    const changed = added.ok && assignKey(added.bindings, 'interact', 1, 'KeyT')
    expect(changed && changed.ok && changed.bindings.interact).toEqual(['KeyE', 'KeyT'])
  })

  it('swaps a key another action uses (no key is ever bound twice)', () => {
    const result = assignKey(DEFAULT_KEY_BINDINGS, 'moveUp', 0, 'KeyE')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.bindings.moveUp).toEqual(['KeyE', 'ArrowUp'])
    expect(result.bindings.interact).toEqual(['KeyW', 'Space'])
    expect(result.swapped).toEqual({ action: 'interact', key: 'KeyW' })
    expectNoConflicts(result.bindings)
  })

  it('takes a spare key from another action when adding a second key', () => {
    // ArrowUp is moveUp's second key; moveUp keeps W.
    const result = assignKey(DEFAULT_KEY_BINDINGS, 'ping', 1, 'ArrowUp')
    expect(result.ok && result.bindings.ping).toEqual(['KeyF', 'ArrowUp'])
    expect(result.ok && result.bindings.moveUp).toEqual(['KeyW'])
    expect(result.ok && result.swapped).toEqual({ action: 'moveUp', key: null })
  })

  it("refuses to take an action's only key when it has nothing to give back", () => {
    expect(assignKey(DEFAULT_KEY_BINDINGS, 'ping', 1, 'KeyQ')).toEqual({
      ok: false,
      reason: 'lastKey',
      action: 'orders',
    })
  })

  it('swaps within an action', () => {
    const result = assignKey(DEFAULT_KEY_BINDINGS, 'moveUp', 0, 'ArrowUp')
    expect(result.ok && result.bindings.moveUp).toEqual(['ArrowUp', 'KeyW'])
    expect(result.ok && result.swapped).toBeNull()
  })

  it('keeps the same bindings when the key is already there', () => {
    const result = assignKey(DEFAULT_KEY_BINDINGS, 'interact', 0, 'KeyE')
    expect(result.ok && result.bindings).toBe(DEFAULT_KEY_BINDINGS)
  })

  it('refuses keys that cannot be bound, and Esc as cancel', () => {
    expect(assignKey(DEFAULT_KEY_BINDINGS, 'interact', 0, 'Escape')).toMatchObject({
      ok: false,
      reason: 'notBindable',
    })
    expect(assignKey(DEFAULT_KEY_BINDINGS, 'ping', 0, 'MetaLeft')).toMatchObject({
      ok: false,
      reason: 'notBindable',
    })
    expect(assignKey(DEFAULT_KEY_BINDINGS, 'cancel', 0, 'KeyP')).toMatchObject({
      ok: false,
      reason: 'locked',
    })
    expect(assignKey(DEFAULT_KEY_BINDINGS, 'interact', 2, 'KeyP')).toMatchObject({ ok: false })
  })

  it('lets cancel have a second key besides Esc', () => {
    const result = assignKey(DEFAULT_KEY_BINDINGS, 'cancel', 1, 'KeyP')
    expect(result.ok && result.bindings.cancel).toEqual(['Escape', 'KeyP'])
  })

  it('never makes a conflict, whatever is pressed', () => {
    const codes = ['KeyE', 'KeyW', 'ArrowUp', 'Space', 'Tab', 'KeyQ', 'KeyF', 'KeyR', 'KeyI']
    let bindings = DEFAULT_KEY_BINDINGS
    let n = 0
    for (const action of BINDING_ACTIONS) {
      for (const slot of [0, 1]) {
        const result = assignKey(bindings, action, slot, codes[n++ % codes.length])
        if (result.ok) bindings = result.bindings
        expectNoConflicts(bindings)
      }
    }
  })
})

describe('clearKey', () => {
  it('removes a second key', () => {
    const result = clearKey(DEFAULT_KEY_BINDINGS, 'moveUp', 1)
    expect(result.ok && result.bindings.moveUp).toEqual(['KeyW'])
    // Interact can lose Space, its second key.
    const noSpace = clearKey(DEFAULT_KEY_BINDINGS, 'interact', 1)
    expect(noSpace.ok && noSpace.bindings.interact).toEqual(['KeyE'])
  })

  it("refuses to remove an action's only key, or Esc", () => {
    expect(clearKey(DEFAULT_KEY_BINDINGS, 'ping', 0)).toMatchObject({
      ok: false,
      reason: 'lastKey',
    })
    expect(clearKey(DEFAULT_KEY_BINDINGS, 'cancel', 0)).toMatchObject({
      ok: false,
      reason: 'locked',
    })
  })
})

describe('parseSettings (untrusted stored values)', () => {
  it.each([null, 3, 'x', [], undefined])('gives the defaults for %j', (value) => {
    expect(parseSettings(value)).toEqual(DEFAULT_SETTINGS)
  })

  it('reads what was written', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      bindings: { ...DEFAULT_KEY_BINDINGS, interact: ['KeyR'] },
      masterVolume: 30,
      musicVolume: 0,
      effectsVolume: 100,
      uiScale: 125,
      reducedMotion: 'on' as const,
      playerName: 'Rosa',
      apron: 'orange' as const,
    }
    expect(parseSettings(JSON.parse(JSON.stringify({ version: 2, ...settings })))).toEqual(settings)
  })

  it('loads settings stored with the old pick up / place key, dropping that binding', () => {
    // Version 1, from before the single interact key: Space picked up and put down.
    const old = {
      version: 1,
      bindings: {
        ...DEFAULT_KEY_BINDINGS,
        moveUp: ['KeyI', 'ArrowUp'],
        interact: ['KeyR'],
        pickUpPlace: ['Space'],
        ping: ['KeyG'],
      },
      uiScale: 125,
    }
    const parsed = parseSettings(JSON.parse(JSON.stringify(old)))
    expect(parsed.bindings).not.toHaveProperty('pickUpPlace')
    // The other choices are kept, and Space moves to Interact as its second key.
    expect(parsed.bindings.moveUp).toEqual(['KeyI', 'ArrowUp'])
    expect(parsed.bindings.ping).toEqual(['KeyG'])
    expect(parsed.bindings.interact).toEqual(['KeyR', 'Space'])
    expect(parsed.uiScale).toBe(125)
    expectNoConflicts(parsed.bindings)
    // Interact already has two keys, or the old key went elsewhere: it's simply dropped.
    const full = parseBindings({
      ...DEFAULT_KEY_BINDINGS,
      interact: ['KeyE', 'KeyR'],
      pickUpPlace: ['KeyM'],
    })
    expect(full.interact).toEqual(['KeyE', 'KeyR'])
    expect(BINDING_ACTIONS.flatMap((a) => full[a])).not.toContain('KeyM')
    const taken = parseBindings({
      ...DEFAULT_KEY_BINDINGS,
      interact: ['KeyE'],
      ping: ['Space'],
      pickUpPlace: ['Space', 'Bogus'],
    })
    expect(taken.interact).toEqual(['KeyE'])
    expect(taken.ping).toEqual(['Space'])
    expectNoConflicts(taken)
  })

  it('loads old settings through the store, with the stored bindings', () => {
    const storage = memoryStorage({
      [SETTINGS_CONFIG.storageKey]: JSON.stringify({
        version: 1,
        bindings: { ...DEFAULT_KEY_BINDINGS, interact: ['KeyE'], pickUpPlace: ['Space'] },
        masterVolume: 20,
      }),
    })
    const loaded = createSettingsStore(storage).get()
    expect(loaded.bindings).toEqual(DEFAULT_KEY_BINDINGS)
    expect(loaded.masterVolume).toBe(20)
  })

  it('reads whether the info panel is minimized: only `true` minimizes it', () => {
    expect(parseSettings({ infoPanelMinimized: true }).infoPanelMinimized).toBe(true)
    for (const value of [false, 'true', 1, null, {}]) {
      expect(parseSettings({ infoPanelMinimized: value }).infoPanelMinimized).toBe(false)
    }
    expect(DEFAULT_SETTINGS.infoPanelMinimized).toBe(false)
  })

  it('reads high contrast and screen shake (off and on by default), keeping older settings', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ highContrast: false, screenShake: true })
    expect(parseSettings({ highContrast: true, screenShake: false })).toMatchObject({
      highContrast: true,
      screenShake: false,
    })
    for (const value of ['true', 1, null, {}]) {
      expect(parseSettings({ highContrast: value, screenShake: value })).toMatchObject({
        highContrast: false,
        screenShake: true,
      })
    }
    // Version 2 settings had neither: they get the defaults and keep everything else.
    const storage = {
      data: new Map<string, string>(),
      getItem(key: string) {
        return this.data.get(key) ?? null
      },
      setItem(key: string, value: string) {
        this.data.set(key, value)
      },
    }
    storage.setItem(
      SETTINGS_CONFIG.storageKey,
      JSON.stringify({ version: 2, uiScale: 125, reducedMotion: 'on' })
    )
    const store = createSettingsStore(storage)
    expect(store.get()).toMatchObject({
      uiScale: 125,
      reducedMotion: 'on',
      highContrast: false,
      screenShake: true,
    })
    store.update({ highContrast: true })
    expect(JSON.parse(storage.getItem(SETTINGS_CONFIG.storageKey)!)).toMatchObject({
      version: 6,
      highContrast: true,
    })
    // Reset all turns high contrast off again.
    store.resetAll()
    expect(store.get().highContrast).toBe(false)
  })

  it('keeps the graphics choice (version 6); older and odd ones get auto, and `miniature` is gone', () => {
    const defaults = { graphics: 'auto' }
    expect(parseSettings({ version: 5, muted: true })).toMatchObject({ ...defaults, muted: true })
    expect(parseSettings({ graphics: 'ultra' })).toMatchObject(defaults)
    const stored = parseSettings({ graphics: 'low', miniature: true })
    expect(stored.graphics).toBe('low')
    expect(stored).not.toHaveProperty('miniature')
  })

  it('keeps mute (version 4); older settings come back unmuted', () => {
    const storage = memoryStorage()
    storage.setItem(
      SETTINGS_CONFIG.storageKey,
      JSON.stringify({ version: 3, masterVolume: 40, effectsVolume: 60 })
    )
    const store = createSettingsStore(storage)
    expect(store.get()).toMatchObject({ muted: false, masterVolume: 40, effectsVolume: 60 })
    store.update({ muted: true })
    expect(JSON.parse(storage.getItem(SETTINGS_CONFIG.storageKey)!)).toMatchObject({
      version: 6,
      muted: true,
    })
    expect(createSettingsStore(storage).get().muted).toBe(true)
    expect(parseSettings({ muted: 'yes' }).muted).toBe(false)
    store.resetAll()
    expect(store.get().muted).toBe(false)
  })

  it('remembers the tutorial as seen (version 5), through Reset all', () => {
    const storage = memoryStorage()
    storage.setItem(SETTINGS_CONFIG.storageKey, JSON.stringify({ version: 4, muted: true }))
    const store = createSettingsStore(storage)
    expect(store.get()).toMatchObject({ tutorialSeen: false, muted: true })
    store.update({ tutorialSeen: true })
    expect(JSON.parse(storage.getItem(SETTINGS_CONFIG.storageKey)!)).toMatchObject({
      version: 6,
      tutorialSeen: true,
    })
    store.resetAll()
    expect(createSettingsStore(storage).get()).toMatchObject({ tutorialSeen: true })
    expect(parseSettings({ tutorialSeen: 'yes' })).toMatchObject({ tutorialSeen: false })
  })

  it('drops the removed warehouse tip marker (6.1) from older settings', () => {
    const storage = memoryStorage()
    storage.setItem(
      SETTINGS_CONFIG.storageKey,
      JSON.stringify({ version: 5, warehouseTipSeen: true, tutorialSeen: true, muted: true })
    )
    const store = createSettingsStore(storage)
    expect(store.get()).toMatchObject({ tutorialSeen: true, muted: true })
    expect(store.get()).not.toHaveProperty('warehouseTipSeen')
    store.update({ muted: false })
    expect(JSON.parse(storage.getItem(SETTINGS_CONFIG.storageKey)!)).not.toHaveProperty(
      'warehouseTipSeen'
    )
  })

  it('never shakes the view with reduced motion', () => {
    expect(screenShakeOn(true, false)).toBe(true)
    expect(screenShakeOn(true, true)).toBe(false)
    expect(screenShakeOn(false, false)).toBe(false)
  })

  it('drops unknown fields and fixes bad ones one by one', () => {
    const parsed = parseSettings({
      version: 99,
      extra: 'x',
      masterVolume: 250,
      musicVolume: -4,
      effectsVolume: '50',
      uiScale: 101,
      reducedMotion: 'sometimes',
      playerName: '  Theo\u0000  ',
      apron: 'purple',
    })
    expect(parsed).toEqual({
      ...DEFAULT_SETTINGS,
      masterVolume: 100,
      musicVolume: 0,
      playerName: 'Theo',
    })
    expect(parsed).not.toHaveProperty('extra')
    expect(parsed).not.toHaveProperty('version')
  })

  it('cleans up stored bindings: bad keys, duplicates, too many keys, a missing Esc', () => {
    const bindings = parseBindings({
      ...DEFAULT_KEY_BINDINGS,
      moveUp: ['KeyW', 'KeyW', 'ArrowUp', 'KeyI'],
      interact: ['KeyW', 'MetaLeft', 'KeyR', 7],
      cancel: ['KeyP'],
      ping: 'KeyF',
      __proto__: { polluted: true },
    })
    expect(bindings.moveUp).toEqual(['KeyW', 'ArrowUp'])
    expect(bindings.interact).toEqual(['KeyR'])
    expect(bindings.cancel).toEqual(['Escape', 'KeyP'])
    // A missing or malformed action gets its default keys if they're free.
    expect(bindings.ping).toEqual(['KeyF'])
    expectNoConflicts(bindings)
  })

  it('gives an action a free spare key when its default is taken, keeping the rest', () => {
    // Ping's only default (F) is taken by interact, and ping has nothing usable.
    const bindings = parseBindings({ ...DEFAULT_KEY_BINDINGS, interact: ['KeyF'], ping: [] })
    expect(bindings.interact).toEqual(['KeyF'])
    // A is taken (move left): B is the first free letter.
    expect(bindings.ping).toEqual(['KeyB'])
    expect(bindings.moveUp).toEqual(DEFAULT_KEY_BINDINGS.moveUp)
    expectNoConflicts(bindings)
  })
})

describe('the settings store (persistence and reset)', () => {
  it('starts from the defaults with nothing stored', () => {
    expect(createSettingsStore(memoryStorage()).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('stores every change under one key and reads it back in a new store', () => {
    const storage = memoryStorage()
    const store = createSettingsStore(storage)
    const listener = vi.fn()
    store.subscribe(listener)
    const result = assignKey(store.get().bindings, 'interact', 0, 'KeyR')
    if (result.ok) store.update({ bindings: result.bindings })
    store.update({ uiScale: 125, reducedMotion: 'off', masterVolume: 40 })
    expect(listener).toHaveBeenCalledTimes(2)
    expect([...storage.data.keys()]).toEqual([SETTINGS_CONFIG.storageKey])
    expect(JSON.parse(storage.data.get(SETTINGS_CONFIG.storageKey)!)).toMatchObject({
      version: SETTINGS_CONFIG.version,
    })

    const again = createSettingsStore(storage).get()
    expect(again.bindings.interact).toEqual(['KeyR', 'Space'])
    expect(again.uiScale).toBe(125)
    expect(again.reducedMotion).toBe('off')
    expect(again.masterVolume).toBe(40)
  })

  it('checks updates like stored values', () => {
    const store = createSettingsStore(memoryStorage())
    store.update({ uiScale: 333, masterVolume: 1e9 })
    expect(store.get().uiScale).toBe(100)
    expect(store.get().masterVolume).toBe(100)
  })

  it('resets the controls only, or everything but the remembered name, apron and panel', () => {
    const storage = memoryStorage()
    const store = createSettingsStore(storage)
    store.update({
      bindings: { ...DEFAULT_KEY_BINDINGS, interact: ['KeyR'] },
      uiScale: 150,
      playerName: 'Rosa',
      apron: 'orange',
      infoPanelMinimized: true,
    })
    store.resetBindings()
    expect(store.get().bindings).toEqual(DEFAULT_KEY_BINDINGS)
    expect(store.get().uiScale).toBe(150)

    store.update({ bindings: { ...DEFAULT_KEY_BINDINGS, interact: ['KeyR'] } })
    store.resetAll()
    expect(store.get()).toEqual({
      ...DEFAULT_SETTINGS,
      playerName: 'Rosa',
      apron: 'orange',
      infoPanelMinimized: true,
    })
    expect(createSettingsStore(storage).get().bindings).toEqual(DEFAULT_KEY_BINDINGS)
  })

  it('never throws on broken or blocked storage', () => {
    const throwing: SettingsStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
    }
    const store = createSettingsStore(throwing)
    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    store.update({ uiScale: 90 })
    expect(store.get().uiScale).toBe(90)

    for (const raw of ['{', '"x"', 'null', 'x'.repeat(SETTINGS_CONFIG.maxStoredChars + 1)]) {
      expect(loadSettings(memoryStorage({ [SETTINGS_CONFIG.storageKey]: raw }))).toEqual(
        DEFAULT_SETTINGS
      )
    }
    expect(createSettingsStore(null).get()).toEqual(DEFAULT_SETTINGS)
  })
})

describe('pinned colors (the color book)', () => {
  it('pins a color last, unpins it, and refuses unknown codes', () => {
    expect(togglePinnedColor([], 'BLU-02')).toEqual({ ok: true, pins: ['BLU-02'] })
    expect(togglePinnedColor(['BLU-02'], 'WHT-01')).toEqual({
      ok: true,
      pins: ['BLU-02', 'WHT-01'],
    })
    expect(togglePinnedColor(['BLU-02', 'WHT-01'], 'BLU-02')).toEqual({
      ok: true,
      pins: ['WHT-01'],
    })
    expect(togglePinnedColor([], 'NOPE-99')).toEqual({ ok: false, reason: 'unknown' })
  })

  it(`holds at most ${SETTINGS_CONFIG.maxPinnedColors} pins`, () => {
    const full = ['WHT-01', 'BLU-02', 'YLW-02', 'YLW-01', 'BLU-01', 'BLU-03']
    expect(full).toHaveLength(SETTINGS_CONFIG.maxPinnedColors)
    expect(togglePinnedColor(full, 'GRN-01')).toEqual({ ok: false, reason: 'full' })
    // Unpinning still works when full.
    expect(togglePinnedColor(full, 'WHT-01')).toMatchObject({ ok: true })
  })

  it('reads stored pins defensively: catalog codes only, once each, capped', () => {
    expect(parsePinnedColors(undefined)).toEqual([])
    expect(parsePinnedColors('BLU-02')).toEqual([])
    expect(parsePinnedColors(['BLU-02', 7, null, 'BLU-02', 'nope', 'RED-01'])).toEqual([
      'BLU-02',
      'RED-01',
    ])
    const many = ['WHT-01', 'BLU-02', 'YLW-02', 'YLW-01', 'BLU-01', 'BLU-03', 'GRN-01', 'GRN-02']
    expect(parsePinnedColors(many)).toEqual(many.slice(0, SETTINGS_CONFIG.maxPinnedColors))
    expect(parseSettings({ pinnedColors: { 0: 'BLU-02' } }).pinnedColors).toEqual([])
  })

  it('keeps pins in this browser, and through Reset all', () => {
    const storage = memoryStorage()
    const store = createSettingsStore(storage)
    store.update({ pinnedColors: ['PNK-01', 'BLU-02'] })
    expect(createSettingsStore(storage).get().pinnedColors).toEqual(['PNK-01', 'BLU-02'])
    store.resetAll()
    expect(store.get().pinnedColors).toEqual(['PNK-01', 'BLU-02'])
    store.update({ pinnedColors: ['PNK-01', 'nope'] })
    expect(store.get().pinnedColors).toEqual(['PNK-01'])
  })
})

describe('reducedMotionOn', () => {
  it('follows the system unless set', () => {
    expect(reducedMotionOn('system', true)).toBe(true)
    expect(reducedMotionOn('system', false)).toBe(false)
    expect(reducedMotionOn('on', false)).toBe(true)
    expect(reducedMotionOn('off', true)).toBe(false)
  })
})
