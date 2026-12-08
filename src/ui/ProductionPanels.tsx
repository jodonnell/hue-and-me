import { useEffect } from 'react'
import {
  isCancelKey,
  type KeyBindings,
  type KeyboardInput,
  type PlayerHud,
  type SheenPickerHud,
} from '@/src/session'
import type { SheenId } from '@/src/sim'
import { MixerPanel } from './MixerPanel'
import { choiceKeyLabel, digitOf, ignoredKey, useFocusPanel, type PanelGame } from './panelKeys'
import { mainKeyLabel, sheenName } from './prompts'
import { useKeyLayout } from './settingsContext'

export type { PanelGame } from './panelKeys'

interface ProductionPanelsProps {
  hud: PlayerHud
  game: PanelGame
  /** The game's keyboard input: blocked while a panel is open, so nobody walks. */
  input: KeyboardInput
  bindings: KeyBindings
  /** While paused: shown but not usable. */
  disabled?: boolean
}

/**
 * The production panels on this player's screen: the sheen picker (Interact at the sheen supply
 * with an empty can) and the mixer panel (while the sim holds the player at the mixer). Both are
 * usable by keyboard and mouse; the game's keys are blocked while one is open.
 */
export function ProductionPanels({
  hud,
  game,
  input,
  bindings,
  disabled = false,
}: ProductionPanelsProps) {
  const open = hud.mixer !== null || hud.sheenPicker !== null
  useEffect(() => {
    input.setBlocked(open)
    return () => input.setBlocked(false)
  }, [input, open])

  if (hud.mixer) {
    return (
      <MixerPanel
        key={hud.mixer.canId}
        panel={hud.mixer}
        game={game}
        bindings={bindings}
        disabled={disabled}
      />
    )
  }
  if (hud.sheenPicker) {
    return (
      <SheenPicker picker={hud.sheenPicker} game={game} bindings={bindings} disabled={disabled} />
    )
  }
  return null
}

function SheenPicker({
  picker,
  game,
  bindings,
  disabled,
}: {
  picker: SheenPickerHud
  game: PanelGame
  bindings: KeyBindings
  disabled: boolean
}) {
  const ref = useFocusPanel()
  const layout = useKeyLayout()
  const choose = (sheen: SheenId) => game.sendPanel({ kind: 'chooseSheen', sheen })

  useEffect(() => {
    if (disabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (ignoredKey(event)) return
      // The panel's own keys come first, so a second Cancel key can't take them.
      const digit = digitOf(event.code)
      const option = digit === null ? undefined : picker.options[digit - 1]
      if (option) {
        event.preventDefault()
        if (!event.repeat && option.stock > 0) choose(option.id)
        return
      }
      if (isCancelKey(event.code, bindings)) {
        event.preventDefault()
        game.closeSheenPicker()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="production-panel sheen-picker"
      role="dialog"
      aria-label="Choose a sheen"
    >
      <h2>Choose a sheen</h2>
      <p className="panel-hint">Uses one unit of the sheen you pick.</p>
      <div className="panel-choices">
        {picker.options.map((option, index) => (
          <button
            key={option.id}
            type="button"
            className="panel-choice"
            disabled={disabled || option.stock < 1}
            onClick={() => choose(option.id)}
          >
            <kbd>{choiceKeyLabel(index, layout)}</kbd>
            <span className="panel-choice-name">{sheenName(option.id)}</span>
            <span className="panel-choice-detail">
              {option.stock > 0 ? `${option.stock} left` : 'Out of stock'}
            </span>
          </button>
        ))}
      </div>
      <div className="panel-actions">
        <button
          type="button"
          className="small-button"
          disabled={disabled}
          onClick={game.closeSheenPicker}
        >
          Cancel ({mainKeyLabel(bindings, 'cancel', layout)})
        </button>
      </div>
    </section>
  )
}
