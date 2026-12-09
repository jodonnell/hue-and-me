import { useEffect } from 'react'
import {
  isCancelKey,
  type KeyBindings,
  type KeyboardInput,
  type PlayerHud,
  type SupplyPickerHud,
} from '@/src/session'
import { formatOunces, isIngredientProduct, type ProductId } from '@/src/sim'
import { BasePanel } from './BasePanel'
import { MixerPanel } from './MixerPanel'
import { choiceKeyLabel, digitOf, ignoredKey, useFocusPanel, type PanelGame } from './panelKeys'
import { ingredientName, mainKeyLabel } from './prompts'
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
 * The production panels on this player's screen: the mixer panel and the base station's (8.1;
 * while the sim holds the player there) and the cartridge rack's picker. All are usable by
 * keyboard and mouse; the game's keys are blocked while one is open.
 */
export function ProductionPanels({
  hud,
  game,
  input,
  bindings,
  disabled = false,
}: ProductionPanelsProps) {
  const open = hud.mixer !== null || hud.supplyPicker !== null
  useEffect(() => {
    input.setBlocked(open)
    return () => input.setBlocked(false)
  }, [input, open])

  if (hud.mixer?.kind === 'base') {
    return (
      <BasePanel
        key={hud.mixer.canId}
        panel={hud.mixer}
        game={game}
        bindings={bindings}
        disabled={disabled}
      />
    )
  }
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
 * The warehouse shelf's picker (5.10): which cartridge to carry to the front (8.4: at the base
 * shelf, a resin cartridge or a bag of matting powder). Numbered keys or the mouse; Cancel closes
 * it.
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

  const base = picker.kind === 'baseShelf'
  const title = base ? 'Take resin or powder' : 'Take a cartridge'
  const fills = (id: ProductId) => picker.options.find((o) => o.id === id)?.fillsTo ?? 0
  const hint = base
    ? `A resin cartridge fills the base station's canister to ${formatOunces(fills('resin'))} oz (whatever was left is lost); a bag tops its powder hopper up to ${fills('powder')} scoops.`
    : `A cartridge fills one mixer canister to ${formatOunces(picker.options[0]?.fillsTo ?? 0)} oz; whatever was left in it is lost.`
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="production-panel sheen-picker supply-picker"
      role="dialog"
      aria-label={title}
    >
      <h2>{title}</h2>
      <p className="panel-hint">{hint}</p>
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
            <span className="panel-choice-name">{supplyChoiceName(option.id)}</span>
            <span className="panel-choice-detail">
              {option.stock < 1
                ? 'None in the warehouse'
                : option.id === 'powder'
                  ? `${option.stock} ${option.stock === 1 ? 'scoop' : 'scoops'} in stock`
                  : `${formatOunces(option.stock)} oz in stock`}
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

/** A picker choice's name: an ingredient's, "Resin cartridge", "Matting powder" (8.4). */
function supplyChoiceName(id: ProductId): string {
  if (isIngredientProduct(id)) return ingredientName(id)
  if (id === 'resin') return 'Resin cartridge'
  if (id === 'powder') return 'Matting powder'
  return 'Empty cans'
}
