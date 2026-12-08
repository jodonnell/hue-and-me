import { useEffect } from 'react'
import {
  isCancelKey,
  type KeyBindings,
  type KeyboardInput,
  type PlayerHud,
  type SheenPickerHud,
  type SupplyPickerHud,
} from '@/src/session'
import {
  CONFIG,
  canisterUnits,
  formatOunces,
  isIngredientProduct,
  isSheenProduct,
  type ProductId,
  type SheenId,
} from '@/src/sim'
import { MixerPanel } from './MixerPanel'
import { choiceKeyLabel, digitOf, ignoredKey, useFocusPanel, type PanelGame } from './panelKeys'
import { ingredientName, mainKeyLabel, sheenName } from './prompts'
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
  const open = hud.mixer !== null || hud.sheenPicker !== null || hud.supplyPicker !== null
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
  if (hud.supplyPicker) {
    return (
      <SupplyPicker
        key={hud.supplyPicker.stationId}
        picker={hud.supplyPicker}
        game={game}
        bindings={bindings}
        disabled={disabled}
      />
    )
  }
  return null
}

/**
 * The warehouse shelf's picker (5.10): which case of sheen, or which cartridge, to carry to the
 * front. Numbered keys or the mouse; Cancel closes it.
 */
function SupplyPicker({
  picker,
  game,
  bindings,
  disabled,
}: {
  picker: SupplyPickerHud
  game: PanelGame
  bindings: KeyBindings
  disabled: boolean
}) {
  const ref = useFocusPanel()
  const layout = useKeyLayout()
  const take = (supply: ProductId) => game.sendPanel({ kind: 'takeSupply', supply })
  const cartridges = picker.kind === 'cartridgeRack'

  useEffect(() => {
    if (disabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (ignoredKey(event)) return
      const digit = digitOf(event.code)
      const option = digit === null ? undefined : picker.options[digit - 1]
      if (option) {
        event.preventDefault()
        if (!event.repeat && option.stock > 0) take(option.id)
        return
      }
      if (isCancelKey(event.code, bindings)) {
        event.preventDefault()
        game.closeSupplyPicker()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const title = cartridges ? 'Take a cartridge' : 'Take a case of sheen'
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="production-panel sheen-picker supply-picker"
      role="dialog"
      aria-label={title}
    >
      <h2>{title}</h2>
      <p className="panel-hint">
        {cartridges
          ? `A cartridge fills one mixer canister to ${formatOunces(canisterUnits())} oz; whatever was left in it is lost.`
          : `A case fills that sheen at the sheen supply up to ${CONFIG.front.sheenUnits}.`}
      </p>
      <div className="panel-choices">
        {picker.options.map((option, index) => (
          <button
            key={option.id}
            type="button"
            className="panel-choice"
            disabled={disabled || option.stock < 1}
            onClick={() => take(option.id)}
          >
            <kbd>{choiceKeyLabel(index, layout)}</kbd>
            <span className="panel-choice-name">
              {isSheenProduct(option.id)
                ? sheenName(option.id)
                : isIngredientProduct(option.id)
                  ? ingredientName(option.id)
                  : 'Empty cans'}
            </span>
            <span className="panel-choice-detail">
              {option.stock < 1
                ? 'None in the warehouse'
                : cartridges
                  ? `${formatOunces(option.stock)} oz in stock`
                  : `${option.stock} in stock · ${option.front ?? 0} up front`}
            </span>
          </button>
        ))}
      </div>
      <div className="panel-actions">
        <button
          type="button"
          className="small-button"
          disabled={disabled}
          onClick={game.closeSupplyPicker}
        >
          Cancel ({mainKeyLabel(bindings, 'cancel', layout)})
        </button>
      </div>
    </section>
  )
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
              {option.stock > 0 ? `${option.stock} left` : 'Out up front: fetch a case'}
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
