import { useEffect, useRef, useState } from 'react'
import {
  addPourProblem,
  countPours,
  dispensePanelProblem,
  isCancelKey,
  ouncesLeft,
  type KeyBindings,
  type KeyLayoutMap,
  type KeyboardInput,
  type MixerPanelHud,
  type PanelCommand,
  type PlayerHud,
  type SheenPickerHud,
} from '@/src/session'
import {
  CONFIG,
  colorByCode,
  recipeOunces,
  totalOunces,
  type IngredientId,
  type SheenId,
} from '@/src/sim'
import { RecipeParts } from './ColorBook'
import { IngredientSymbol } from './IngredientSymbol'
import { describeCan, ingredientName, keyLabel, mainKeyLabel, sheenName } from './prompts'
import { useKeyLayout, useSettings } from './settingsContext'

/** What the panels need from the game: their buttons' commands. */
export interface PanelGame {
  sendPanel(command: PanelCommand): void
  closeSheenPicker(): void
}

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
 * The digit a numbered choice answers to: 1–9 on the number row or the number pad. By position,
 * so on AZERTY the number-row key works with or without Shift.
 */
function digitOf(code: string): number | null {
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(code)
  return match ? Number(match[1]) : null
}

/** The label of a numbered choice's key (the number row's; the number pad works too). */
function choiceKeyLabel(index: number, layout: KeyLayoutMap): string {
  return keyLabel(`Digit${index + 1}`, layout)
}

/** True for presses the panels shouldn't take (browser shortcuts, typing, auto-repeat). */
function ignoredKey(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey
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

/**
 * Puts keyboard focus on the panel itself when it opens (so screen readers announce it, and the
 * panel's keys, not a button that happens to be focused, answer Enter).
 */
function useFocusPanel() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return ref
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

/** The Empty button's key. */
const EMPTY_KEY = 'Backspace'

function MixerPanel({
  panel,
  game,
  bindings,
  disabled,
}: {
  panel: MixerPanelHud
  game: PanelGame
  bindings: KeyBindings
  disabled: boolean
}) {
  // The pours entered so far: only on this machine until Dispense.
  const [pours, setPours] = useState<IngredientId[]>([])
  const ref = useFocusPanel()
  const layout = useKeyLayout()
  const counts = countPours(pours)
  const left = ouncesLeft(panel, pours)
  const inCan = totalOunces(panel.ounces)
  const dispenseProblem = dispensePanelProblem(panel, pours)
  const canEmpty = inCan > 0 || pours.length > 0

  const add = (id: IngredientId) => {
    if (addPourProblem(panel, pours, id) === null) setPours([...pours, id])
  }
  const empty = () => {
    if (inCan > 0) game.sendPanel({ kind: 'mixerEmpty' })
    setPours([])
  }
  const dispense = () => {
    if (dispenseProblem === null) game.sendPanel({ kind: 'mixerDispense', pours })
  }
  const cancel = () => game.sendPanel({ kind: 'mixerCancel' })
  // Hands the can back as it is (what's entered and not dispensed is forgotten).
  const take = () => game.sendPanel({ kind: 'mixerTake' })

  useEffect(() => {
    if (disabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (ignoredKey(event)) return
      // The panel's own keys come first, so a second Cancel key can't take them.
      const digit = digitOf(event.code)
      const entry = digit === null ? undefined : panel.ingredients[digit - 1]
      if (entry) {
        event.preventDefault()
        if (!event.repeat) add(entry.id)
      } else if (event.code === EMPTY_KEY) {
        event.preventDefault()
        if (!event.repeat) empty()
      } else if (event.code === 'Enter' || event.code === 'NumpadEnter') {
        // Always Dispense, even with a button focused (Space presses a focused button).
        event.preventDefault()
        if (!event.repeat) dispense()
      } else if (isCancelKey(event.code, bindings)) {
        event.preventDefault()
        cancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const poured = describeCan({
    sheen: panel.sheen,
    ounces: panel.ounces,
    state: inCan > 0 ? 'mixing' : 'empty',
  })

  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="production-panel mixer-panel"
      role="dialog"
      aria-label="Mixer"
    >
      <h2>Mixer</h2>
      <p className="panel-hint">In the can: {poured}</p>
      <p className="mixer-left" aria-live="polite">
        {left === 0 ? 'Full' : `${left} oz left to fill`} (of {CONFIG.canSizeOunces} oz)
      </p>
      <div className="panel-choices">
        {panel.ingredients.map((entry, index) => {
          const added = counts[entry.id] ?? 0
          const problem = addPourProblem(panel, pours, entry.id)
          return (
            <button
              key={entry.id}
              type="button"
              className="panel-choice"
              disabled={disabled || problem !== null}
              title={problem ?? undefined}
              onClick={() => add(entry.id)}
            >
              <kbd>{choiceKeyLabel(index, layout)}</kbd>
              <IngredientSymbol ingredient={entry.id} />
              <span className="panel-choice-name">+1 oz {ingredientName(entry.id)}</span>
              <span className="panel-choice-detail">
                {panel.ounces[entry.id] + added} oz{added > 0 ? ` (+${added})` : ''} ·{' '}
                {Math.max(0, entry.available - added)} in stock
              </span>
            </button>
          )
        })}
      </div>
      <PinnedRecipes />
      {dispenseProblem && pours.length > 0 && (
        <p className="panel-problem" role="status">
          {dispenseProblem}
        </p>
      )}
      <div className="panel-actions">
        <button
          type="button"
          className="action-button"
          disabled={disabled || dispenseProblem !== null}
          onClick={dispense}
        >
          Dispense (Enter)
        </button>
        <button
          type="button"
          className="small-button"
          disabled={disabled || !canEmpty}
          title={inCan > 0 ? 'Pours the paint in the can away' : undefined}
          onClick={empty}
        >
          Empty ({keyLabel(EMPTY_KEY, layout)})
        </button>
        <button
          type="button"
          className="small-button"
          disabled={disabled}
          title="Closes the panel and hands you the can as it is"
          onClick={take}
        >
          Take the can
        </button>
        <button type="button" className="small-button" disabled={disabled} onClick={cancel}>
          Cancel ({mainKeyLabel(bindings, 'cancel', layout)})
        </button>
      </div>
    </section>
  )
}

/**
 * This player's pinned colors from the color book, as a read-only reminder in the mixer panel.
 * Never fills anything in: the pours are still entered by hand.
 */
function PinnedRecipes() {
  const { pinnedColors } = useSettings()
  const colors = pinnedColors.flatMap((code) => colorByCode(code) ?? [])
  if (colors.length === 0) return null
  return (
    <section className="pinned-recipes" aria-label="Pinned colors">
      <h3>Pinned</h3>
      <ul>
        {colors.map((color) => (
          <li key={color.code}>
            <strong>{color.code}</strong> {color.name}:{' '}
            <RecipeParts ounces={recipeOunces(color)} compact />
          </li>
        ))}
      </ul>
    </section>
  )
}
