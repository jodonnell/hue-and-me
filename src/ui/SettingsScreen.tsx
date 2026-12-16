import { useEffect, useId, useRef, useState } from 'react'
import {
  BINDING_ACTIONS,
  GRAPHICS_SETTINGS,
  LETTER_ACTIONS,
  KEYBOARD_LAYOUT_SETTINGS,
  LOCKED_BINDING,
  QWERTY_LAYOUT,
  SETTINGS_CONFIG,
  assignKey,
  clearKey,
  effectiveKeyLayout,
  letterKeyBindings,
  namedLayoutOf,
  sameBindings,
  type BindResult,
  type BindingAction,
  type GraphicsSetting,
  type KeyBindings,
  type KeyLayoutMap,
  type NamedKeyboardLayout,
  type ReducedMotionSetting,
  type Settings,
} from '@/src/session'
import { ACTION_LABELS, keyLabel } from './prompts'
import { useFocusTrap } from './useFocusTrap'
import {
  useDetectedKeyLayout,
  useSettings,
  useSettingsStore,
  useSystemReducedMotion,
} from './settingsContext'

interface SettingsScreenProps {
  onBack: () => void
  /**
   * Opened from the game menu: shown over the paused game (as a dialog, taking focus) with
   * "Back to game menu", instead of as its own screen. Changes apply at once either way.
   */
  inGame?: boolean
}

/** Notes shown under an action's name. */
const ACTION_NOTES: Partial<Record<BindingAction, string>> = {
  interact: 'Does everything; hold to hammer',
  recipeBook: 'Opens the color book',
  orders: 'Opens the order list',
  ping: 'Points out what you face (or your spot) to your partner',
  quickMessage: 'Opens the quick messages; 1–8 sends one',
  zoom: 'Show the whole store once it is bigger than the screen',
}

const SLOTS = [0, 1] as const

type VolumeKey = 'masterVolume' | 'musicVolume' | 'effectsVolume'

const VOLUMES: readonly { key: VolumeKey; label: string }[] = [
  { key: 'masterVolume', label: 'Master volume' },
  { key: 'musicVolume', label: 'Music volume' },
  { key: 'effectsVolume', label: 'Effects volume' },
]

/** What the named keyboard layouts are called. */
const LAYOUT_NAMES: Record<NamedKeyboardLayout, string> = {
  qwerty: 'QWERTY',
  dvorak: 'Dvorak',
  azerty: 'AZERTY',
  colemak: 'Colemak',
}

const GRAPHICS_NAMES: Record<GraphicsSetting, string> = {
  auto: 'Auto',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

/** The Automatic choice's name, saying what the browser reported. */
function automaticLayoutName(detected: KeyLayoutMap | null): string {
  if (!detected) return "Automatic (your browser can't tell: QWERTY)"
  const named = namedLayoutOf(detected)
  return `Automatic (${named ? LAYOUT_NAMES[named] : 'from your browser'})`
}

/** The letters "Put actions on their letters" uses: "E, Q, F, G". */
const LETTERS_TEXT = LETTER_ACTIONS.map(({ letter }) => letter).join(', ')

/** Says what "Put actions on their letters" did, including any key it had to swap away. */
function lettersMessage(before: KeyBindings, after: KeyBindings, layout: KeyLayoutMap): string {
  const moved = LETTER_ACTIONS.map(({ action }) => ACTION_LABELS[action])
  const list = `${moved.slice(0, -1).join(', ')} and ${moved[moved.length - 1]}`
  const swapped = BINDING_ACTIONS.filter(
    (action) =>
      !LETTER_ACTIONS.some((entry) => entry.action === action) &&
      before[action][0] !== after[action][0]
  ).map((action) => `${ACTION_LABELS[action]} now uses ${keyLabel(after[action][0], layout)}.`)
  return [`${list} now use the keys printed ${LETTERS_TEXT}.`, ...swapped].join(' ')
}

/** Says what a binding change did, or why it was refused. */
function bindMessage(
  action: BindingAction,
  code: string | null,
  result: BindResult,
  layout: KeyLayoutMap = QWERTY_LAYOUT
): string {
  const keyLabelOf = (key: string) => keyLabel(key, layout)
  const name = ACTION_LABELS[action]
  if (!result.ok) {
    if (result.reason === 'locked') return 'Esc always opens and closes menus.'
    if (result.reason === 'lastKey' && result.action) {
      const owner = ACTION_LABELS[result.action]
      return result.action === action
        ? `${name} needs at least one key.`
        : `${code ? keyLabelOf(code) : 'That key'} is ${owner}'s only key: give ${owner} another key first.`
    }
    return `${code ? keyLabelOf(code) : 'That key'} can't be used. Try a letter, number, arrow or Space.`
  }
  if (!code) return `Removed ${name}'s second key.`
  const swapped = result.swapped
  if (!swapped) return `${name}: ${keyLabelOf(code)}.`
  const other = ACTION_LABELS[swapped.action]
  return swapped.key
    ? `${name}: ${keyLabelOf(code)}. ${other} now uses ${keyLabelOf(swapped.key)} instead.`
    : `${name}: ${keyLabelOf(code)} (taken from ${other}).`
}

/**
 * Settings (the UI spec's accessibility rules): remappable keys, volumes and mute,
 * UI scale and reduced motion. Everything is saved in this browser as it changes, and applies at
 * once, also in a game (from the game menu, `inGame`).
 */
export function SettingsScreen({ onBack, inGame = false }: SettingsScreenProps) {
  const store = useSettingsStore()
  const settings = useSettings()
  const systemReduces = useSystemReducedMotion()
  const [capturing, setCapturing] = useState<{ action: BindingAction; slot: number } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const scaleId = useId()
  const graphicsId = useId()
  const miniatureId = useId()
  const motionId = useId()
  const contrastId = useId()
  const shakeId = useId()
  const muteId = useId()
  const layoutId = useId()
  const titleId = useId()
  const panelRef = useRef<HTMLElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  // Over a game, Tab stays inside Settings.
  useFocusTrap(dialogRef, inGame)
  const detected = useDetectedKeyLayout()
  const layout = effectiveKeyLayout(settings.keyboardLayout, detected)
  const letterBindings = letterKeyBindings(settings.bindings, layout)
  // Only offered when it would change something (not on QWERTY, nor once applied).
  const offerLetters = letterBindings !== null && !sameBindings(letterBindings, settings.bindings)

  // While choosing a key, the next key press is the new key (Esc cancels). It's caught before
  // anything else sees it, so Tab, Space or Enter don't move focus or press a button.
  useEffect(() => {
    if (!capturing) return
    const onKeyDown = (event: KeyboardEvent) => {
      // Leave browser shortcuts (Cmd+R, Ctrl+Tab…) alone.
      if (event.ctrlKey || event.metaKey || event.altKey) return
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      if (event.code === LOCKED_BINDING.code) {
        setCapturing(null)
        setMessage('Kept the old key.')
        return
      }
      const result = assignKey(store.get().bindings, capturing.action, capturing.slot, event.code)
      setMessage(bindMessage(capturing.action, event.code, result, layout))
      // A key that can't be used: keep listening for another.
      if (!result.ok && result.reason === 'notBindable') return
      if (result.ok) store.update({ bindings: result.bindings })
      setCapturing(null)
    }
    const stop = () => setCapturing(null)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', stop)
    }
  }, [capturing, store, layout])

  const startCapture = (action: BindingAction, slot: number) => {
    if (capturing?.action === action && capturing.slot === slot) {
      setCapturing(null)
      setMessage('Kept the old key.')
      return
    }
    setCapturing({ action, slot })
    setMessage(`Press a key for ${ACTION_LABELS[action]} (Esc to cancel).`)
  }

  const remove = (action: BindingAction, slot: number) => {
    setCapturing(null)
    const result = clearKey(store.get().bindings, action, slot)
    if (result.ok) store.update({ bindings: result.bindings })
    setMessage(bindMessage(action, null, result, layout))
  }

  const update = (patch: Partial<Settings>) => store.update(patch)

  // Over a game, keyboard players start inside Settings rather than on the menu behind it.
  useEffect(() => {
    if (inGame) panelRef.current?.focus()
  }, [inGame])

  const panel = (
    <section
      ref={panelRef}
      className="panel"
      aria-labelledby={inGame ? titleId : 'screen-title'}
      tabIndex={inGame ? -1 : undefined}
    >
      <h1 id={inGame ? titleId : 'screen-title'}>Settings</h1>
      <div className="panel-body">
        <section aria-labelledby="controls-title" className="settings-section">
          <h2 id="controls-title">Controls</h2>
          <p className="form-note">
            Choose a key, then press the new one. A key does one thing: picking a key another action
            uses swaps them.
          </p>
          <SelectSetting
            id={layoutId}
            label="Keyboard layout"
            value={settings.keyboardLayout}
            options={KEYBOARD_LAYOUT_SETTINGS.map((choice) => ({
              value: choice,
              label: choice === 'auto' ? automaticLayoutName(detected) : LAYOUT_NAMES[choice],
            }))}
            onChange={(keyboardLayout) => update({ keyboardLayout })}
          />
          <p className="form-note">
            Keys work by where they sit on the keyboard, so the movement keys keep their shape on
            any layout; the labels show what your layout prints on them. Pick your layout if they're
            wrong.
          </p>
          <table className="bindings-table">
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">Key</th>
                <th scope="col">Second key</th>
              </tr>
            </thead>
            <tbody>
              {BINDING_ACTIONS.map((action) => {
                const keys = settings.bindings[action]
                return (
                  <tr key={action}>
                    <th scope="row">
                      {ACTION_LABELS[action]}
                      {ACTION_NOTES[action] && (
                        <span className="binding-note">{ACTION_NOTES[action]}</span>
                      )}
                    </th>
                    {SLOTS.map((slot) => {
                      const code = keys[slot]
                      const name = ACTION_LABELS[action]
                      const which = slot === 0 ? 'key' : 'second key'
                      if (action === LOCKED_BINDING.action && slot === LOCKED_BINDING.slot) {
                        return (
                          <td key={slot}>
                            <kbd className="binding-fixed" title="Esc always opens menus">
                              {keyLabel(LOCKED_BINDING.code, layout)}
                            </kbd>
                          </td>
                        )
                      }
                      // The second key can be added once there is a main key.
                      if (slot > keys.length) return <td key={slot} />
                      const waiting = capturing?.action === action && capturing.slot === slot
                      return (
                        <td key={slot}>
                          <span className="binding-cell">
                            <button
                              type="button"
                              className={waiting ? 'key-button is-waiting' : 'key-button'}
                              aria-pressed={waiting}
                              aria-label={
                                code
                                  ? `${name} ${which}: ${keyLabel(code, layout)}. Change`
                                  : `Add a ${which} for ${name}`
                              }
                              onClick={() => startCapture(action, slot)}
                            >
                              {waiting ? 'Press a key…' : code ? keyLabel(code, layout) : 'Add'}
                            </button>
                            {code && slot === 1 && (
                              <button
                                type="button"
                                className="key-remove"
                                aria-label={`Remove ${name}'s second key`}
                                onClick={() => remove(action, slot)}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="settings-message" role="status" aria-live="polite">
            {message}
          </p>
          <button
            type="button"
            className="small-button"
            onClick={() => {
              setCapturing(null)
              store.resetBindings()
              setMessage('Controls are back to the defaults.')
            }}
          >
            Reset controls
          </button>
          {offerLetters && (
            <button
              type="button"
              className="small-button"
              onClick={() => {
                setCapturing(null)
                store.update({ bindings: letterBindings })
                setMessage(lettersMessage(settings.bindings, letterBindings, layout))
              }}
            >
              Put actions on their letters ({LETTERS_TEXT})
            </button>
          )}
        </section>

        <section aria-labelledby="sound-title" className="settings-section">
          <h2 id="sound-title">Sound</h2>
          <OnOffSetting
            id={muteId}
            label="Mute"
            value={settings.muted}
            onChange={(muted) => update({ muted })}
          />
          {VOLUMES.map(({ key, label }) => (
            <VolumeSlider
              key={key}
              label={label}
              value={settings[key]}
              onChange={(value) => update({ [key]: value })}
            />
          ))}
          <p className="form-note">Sound and music start after your first click or key press.</p>
        </section>

        <section aria-labelledby="display-title" className="settings-section">
          <h2 id="display-title">Display</h2>
          <SelectSetting
            id={scaleId}
            label="UI scale"
            value={settings.uiScale}
            options={SETTINGS_CONFIG.uiScales.map((scale) => ({
              value: scale,
              label: `${scale}%`,
            }))}
            onChange={(uiScale) => update({ uiScale })}
          />
          <SelectSetting
            id={graphicsId}
            label="Graphics"
            value={settings.graphics}
            options={GRAPHICS_SETTINGS.map((value) => ({ value, label: GRAPHICS_NAMES[value] }))}
            onChange={(graphics) => update({ graphics })}
          />
          <OnOffSetting
            id={miniatureId}
            label="Miniature look"
            value={settings.miniature}
            onChange={(miniature) => update({ miniature })}
          />
          <p className="form-note">
            Auto graphics draw less when the game runs slowly. The miniature look blurs the top and
            bottom of the screen a little, so the store looks like a model. Neither changes the flat
            store, drawn where 3D can't start.
          </p>
        </section>

        <section aria-labelledby="access-title" className="settings-section">
          <h2 id="access-title">Accessibility</h2>
          <OnOffSetting
            id={contrastId}
            label="High contrast"
            value={settings.highContrast}
            onChange={(highContrast) => update({ highContrast })}
          />
          <SelectSetting<ReducedMotionSetting>
            id={motionId}
            label="Reduced motion"
            value={settings.reducedMotion}
            options={[
              { value: 'system', label: `Follow system (now ${systemReduces ? 'on' : 'off'})` },
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
            onChange={(reducedMotion) => update({ reducedMotion })}
          />
          <OnOffSetting
            id={shakeId}
            label="Screen shake"
            value={settings.screenShake}
            onFirst
            onChange={(screenShake) => update({ screenShake })}
          />
          <p className="form-note">
            High contrast draws the HUD black on white with strong outlines, and the store bolder.
            Reduced motion stops the walking bob, the pulsing highlight, menu animations and screen
            shake. Screen shake gives the view a small jolt when a customer walks out unserved.
          </p>
        </section>

        <button
          type="button"
          className="small-button"
          onClick={() => {
            setCapturing(null)
            store.resetAll()
            setMessage('Every setting is back to its default.')
          }}
        >
          Reset all settings
        </button>
      </div>
      <button type="button" className="back-button" onClick={onBack}>
        {inGame ? 'Back to game menu' : 'Back to menu'}
      </button>
    </section>
  )

  if (inGame) {
    return (
      <div
        ref={dialogRef}
        className="game-settings settings-screen"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {panel}
      </div>
    )
  }
  return <main className="screen panel-screen settings-screen">{panel}</main>
}

interface VolumeSliderProps {
  label: string
  value: number
  onChange: (value: number) => void
}

function VolumeSlider({ label, value, onChange }: VolumeSliderProps) {
  const id = useId()
  return (
    <p className="setting-row">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output htmlFor={id}>{value}%</output>
    </p>
  )
}

/**
 * A setting picked from a list: its label and a select. The select's value is turned back into
 * the option's own (a number stays a number); anything else is ignored.
 */
function SelectSetting<T extends string | number>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <p className="setting-row">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={(event) => {
          const picked = options.find((option) => String(option.value) === event.target.value)
          if (picked) onChange(picked.value)
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </p>
  )
}

/** A setting that's on or off: Off then On, or On first (`onFirst`) where on is the default. */
function OnOffSetting({
  id,
  label,
  value,
  onFirst = false,
  onChange,
}: {
  id: string
  label: string
  value: boolean
  onFirst?: boolean
  onChange: (value: boolean) => void
}) {
  const off = { value: 'off', label: 'Off' } as const
  const on = { value: 'on', label: 'On' } as const
  return (
    <SelectSetting<'on' | 'off'>
      id={id}
      label={label}
      value={value ? 'on' : 'off'}
      options={onFirst ? [on, off] : [off, on]}
      onChange={(picked) => onChange(picked === 'on')}
    />
  )
}
