import { useEffect, useId, useState } from 'react'
import {
  BINDING_ACTIONS,
  LOCKED_BINDING,
  SETTINGS_CONFIG,
  assignKey,
  clearKey,
  type BindResult,
  type BindingAction,
  type ReducedMotionSetting,
  type Settings,
} from '@/src/session'
import { ACTION_LABELS, keyLabel } from './prompts'
import { useSettings, useSettingsStore, useSystemReducedMotion } from './settingsContext'

interface SettingsScreenProps {
  onBack: () => void
}

/** Notes shown under an action's name. */
const ACTION_NOTES: Partial<Record<BindingAction, string>> = {
  interact: 'Hold to hammer',
  recipeBook: 'Coming soon',
  orders: 'Coming soon',
  ping: 'Coming soon',
}

const SLOTS = [0, 1] as const

type VolumeKey = 'masterVolume' | 'musicVolume' | 'effectsVolume'

const VOLUMES: readonly { key: VolumeKey; label: string }[] = [
  { key: 'masterVolume', label: 'Master volume' },
  { key: 'musicVolume', label: 'Music volume' },
  { key: 'effectsVolume', label: 'Effects volume' },
]

/** Says what a binding change did, or why it was refused. */
function bindMessage(action: BindingAction, code: string | null, result: BindResult): string {
  const name = ACTION_LABELS[action]
  if (!result.ok) {
    if (result.reason === 'locked') return 'Esc always opens and closes menus.'
    if (result.reason === 'lastKey' && result.action) {
      const owner = ACTION_LABELS[result.action]
      return result.action === action
        ? `${name} needs at least one key.`
        : `${code ? keyLabel(code) : 'That key'} is ${owner}'s only key: give ${owner} another key first.`
    }
    return `${code ? keyLabel(code) : 'That key'} can't be used. Try a letter, number, arrow or Space.`
  }
  if (!code) return `Removed ${name}'s second key.`
  const swapped = result.swapped
  if (!swapped) return `${name}: ${keyLabel(code)}.`
  const other = ACTION_LABELS[swapped.action]
  return swapped.key
    ? `${name}: ${keyLabel(code)}. ${other} now uses ${keyLabel(swapped.key)} instead.`
    : `${name}: ${keyLabel(code)} (taken from ${other}).`
}

/**
 * Settings (the UI spec's accessibility rules): remappable keys, volumes (stored for when sound arrives),
 * UI scale and reduced motion. Everything is saved in this browser as it changes.
 */
export function SettingsScreen({ onBack }: SettingsScreenProps) {
  const store = useSettingsStore()
  const settings = useSettings()
  const systemReduces = useSystemReducedMotion()
  const [capturing, setCapturing] = useState<{ action: BindingAction; slot: number } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const scaleId = useId()
  const motionId = useId()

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
      setMessage(bindMessage(capturing.action, event.code, result))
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
  }, [capturing, store])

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
    setMessage(bindMessage(action, null, result))
  }

  const update = (patch: Partial<Settings>) => store.update(patch)

  return (
    <main className="screen panel-screen settings-screen">
      <section className="panel" aria-labelledby="screen-title">
        <h1 id="screen-title">Settings</h1>
        <div className="panel-body">
          <section aria-labelledby="controls-title" className="settings-section">
            <h2 id="controls-title">Controls</h2>
            <p className="form-note">
              Choose a key, then press the new one. A key does one thing: picking a key another
              action uses swaps them.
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
                                {keyLabel(LOCKED_BINDING.code)}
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
                                    ? `${name} ${which}: ${keyLabel(code)}. Change`
                                    : `Add a ${which} for ${name}`
                                }
                                onClick={() => startCapture(action, slot)}
                              >
                                {waiting ? 'Press a key…' : code ? keyLabel(code) : 'Add'}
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
          </section>

          <section aria-labelledby="sound-title" className="settings-section">
            <h2 id="sound-title">Sound</h2>
            <p className="form-note">
              There's no sound yet; these levels are kept for when there is.
            </p>
            {VOLUMES.map(({ key, label }) => (
              <VolumeSlider
                key={key}
                label={label}
                value={settings[key]}
                onChange={(value) => update({ [key]: value })}
              />
            ))}
          </section>

          <section aria-labelledby="display-title" className="settings-section">
            <h2 id="display-title">Display</h2>
            <p className="setting-row">
              <label htmlFor={scaleId}>UI scale</label>
              <select
                id={scaleId}
                value={settings.uiScale}
                onChange={(event) => update({ uiScale: Number(event.target.value) })}
              >
                {SETTINGS_CONFIG.uiScales.map((scale) => (
                  <option key={scale} value={scale}>
                    {scale}%
                  </option>
                ))}
              </select>
            </p>
            <p className="setting-row">
              <label htmlFor={motionId}>Reduced motion</label>
              <select
                id={motionId}
                value={settings.reducedMotion}
                onChange={(event) =>
                  update({ reducedMotion: event.target.value as ReducedMotionSetting })
                }
              >
                <option value="system">Follow system (now {systemReduces ? 'on' : 'off'})</option>
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </p>
            <p className="form-note">
              Reduced motion stops the walking bob, the pulsing highlight and menu animations.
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
          Back to menu
        </button>
      </section>
    </main>
  )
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
