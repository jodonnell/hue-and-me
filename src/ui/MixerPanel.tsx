import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { canisterProblem, isCancelKey, type KeyBindings, type MixerPanelHud } from '@/src/session'
import {
  CONFIG,
  INGREDIENT_IDS,
  canCapacityUnits,
  colorByCode,
  formatOunces,
  recipeForAmount,
  recipeParts,
  recipeUnits,
  swatchColor,
  toUnits,
  totalOunces,
  type CatalogColor,
  type IngredientId,
  type Ounces,
} from '@/src/sim'
import { PartsList } from './ColorBook'
import { IngredientSymbol } from './IngredientSymbol'
import { choiceKeyLabel, digitOf, ignoredKey, useFocusPanel, type PanelGame } from './panelKeys'
import { cssColor, ingredientName, keyLabel, mainKeyLabel, partsText } from './prompts'
import { useKeyLayout, useSettings } from './settingsContext'

/*
 * The mixer panel as a dispenser (5.4, from the user's sketch): a row of canisters across the top,
 * one per unlocked ingredient, each with its key, symbol, name and the level of this mixer's own
 * canister (5.10: 8 oz, filled by a cartridge from the warehouse; "Low" when it's running out,
 * "Empty" with a hint to fetch one); the can in the middle drawn like a measuring cup with a line
 * every ounce up to the can's capacity, its paint stacked in the ingredients' colors; beside it
 * the recipes to aim at (an order item for this can's sheen, or a pinned color) with the chosen
 * one's parts (7.1: "3 parts White, 1 part Yellow"), whose marks on the cup show where each
 * ingredient should reach in ounces for the amount the order asks for (7.2; a pinned color is a
 * full can).
 *
 * Holding a canister's key (or the mouse button or a finger on it) pours that ingredient until
 * it's let go; the session sends the held canister with each tick's input (`setPour`). Nothing
 * here relies on color alone: every ingredient has its symbol and name.
 */

/** The Empty button's key. */
const EMPTY_KEY = 'Backspace'

/** A recipe the panel can aim at: an order item for this can, or a pinned color. */
interface TargetOption {
  key: string
  color: CatalogColor
  /** The amount to pour (7.2), in hundredths of an ounce: the order item's, or a full can. */
  amount: number
  /** "#3 Sky Blue" or "Pinned". */
  label: string
  /** The sim already counts this can for that order item. */
  matched: boolean
}

function targetOptions(panel: Readonly<MixerPanelHud>, pinned: readonly string[]): TargetOption[] {
  const options: TargetOption[] = []
  for (const t of panel.targets) {
    const color = colorByCode(t.color)
    if (!color) continue
    options.push({
      key: `order:${t.orderNumber}/${t.item}`,
      color,
      amount: t.amount,
      label: `#${t.orderNumber}${t.mine ? ' (mine)' : ''}`,
      matched: t.matched,
    })
  }
  for (const code of pinned) {
    const color = colorByCode(code)
    if (color) {
      options.push({
        key: `pin:${code}`,
        color,
        amount: recipeUnits(),
        label: 'Pinned',
        matched: false,
      })
    }
  }
  return options
}

/** An ingredient's display color (looks only; its symbol and name always go with it). */
function ingredientColor(id: IngredientId): string {
  return cssColor(CONFIG.ingredients.find((i) => i.id === id)?.swatch ?? null)
}

export function MixerPanel({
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
  const ref = useFocusPanel()
  const layout = useKeyLayout()
  const { pinnedColors } = useSettings()
  const [choice, setChoice] = useState<string | null>(null)
  /** The keyboard key holding a canister down, so only its release stops the pour. */
  const heldKey = useRef<string | null>(null)
  /** The pointer holding a canister down, so its release anywhere stops the pour. */
  const heldPointer = useRef<number | null>(null)
  /** The canister held down (by key or pointer), if any. */
  const held = useRef<IngredientId | null>(null)
  const targets = targetOptions(panel, pinnedColors)
  const target = targets.find((t) => t.key === choice) ?? targets[0] ?? null
  // 7.2: the marks are the recipe scaled to the chosen order's amount (2 oz of Butter Up: White
  // up to 1.5, then Yellow to 2).
  const recipe = target ? recipeForAmount(target.color, target.amount) : null
  const inCan = totalOunces(panel.ounces)

  const pour = (id: IngredientId | null) => {
    held.current = disabled ? null : id
    if (id === null) {
      heldKey.current = null
      heldPointer.current = null
    }
    game.setPour(held.current)
  }
  const empty = () => {
    if (inCan > 0) game.sendPanel({ kind: 'mixerEmpty' })
  }
  const cancel = () => game.sendPanel({ kind: 'mixerCancel' })
  // Hands the can over as it is.
  const take = () => game.sendPanel({ kind: 'mixerTake' })

  // Never leave a canister pouring: not when the panel closes, pauses or the window loses focus.
  useEffect(() => () => game.setPour(null), [game])
  useEffect(() => {
    if (disabled) game.setPour(null)
  }, [disabled, game])

  useEffect(() => {
    if (disabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (ignoredKey(event)) return
      // The panel's own keys come first, so a second Cancel key can't take them.
      const digit = digitOf(event.code)
      const entry = digit === null ? undefined : panel.ingredients[digit - 1]
      if (entry) {
        event.preventDefault()
        if (!event.repeat) {
          pour(entry.id)
          heldPointer.current = null
          heldKey.current = event.code
        }
      } else if (event.code === EMPTY_KEY) {
        event.preventDefault()
        if (!event.repeat) empty()
      } else if (event.code === 'Enter' || event.code === 'NumpadEnter') {
        // Always Take, even with a button focused (Space presses a focused button).
        event.preventDefault()
        if (!event.repeat) take()
      } else if (isCancelKey(event.code, bindings)) {
        event.preventDefault()
        cancel()
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === heldKey.current) pour(null)
    }
    // A pointer let go anywhere (a canister disabled mid-pour never hears its own pointerup).
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerId === heldPointer.current) pour(null)
    }
    const onBlur = () => pour(null)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      window.removeEventListener('blur', onBlur)
    }
  })

  // The held canister can't pour any more (out of stock, the can full): let go of it.
  useEffect(() => {
    if (held.current !== null && canisterProblem(panel, held.current) !== null) {
      held.current = null
      heldKey.current = null
      heldPointer.current = null
      game.setPour(null)
    }
  })

  const press = (id: IngredientId) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    pour(id)
    heldKey.current = null
    heldPointer.current = event.pointerId
  }
  const release = () => pour(null)

  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="production-panel mixer-panel dispenser"
      role="dialog"
      aria-label="Mixer"
    >
      <div className="dispenser-canisters" role="group" aria-label="Canisters">
        {panel.ingredients.map((entry, index) => {
          const problem = canisterProblem(panel, entry.id)
          const level = entry.capacity > 0 ? Math.min(1, entry.available / entry.capacity) : 0
          const pouring = panel.pouring === entry.id
          const out = entry.available < 1
          const name = ingredientName(entry.id)
          const key = choiceKeyLabel(index, layout)
          return (
            <button
              key={entry.id}
              type="button"
              className={`canister${pouring ? ' pouring' : ''}${entry.low ? ' low' : ''}${out ? ' out' : ''}`}
              disabled={disabled || problem !== null}
              title={problem ?? `Hold ${key} to pour ${name}`}
              aria-pressed={pouring}
              aria-label={`${name}: ${formatOunces(entry.available)} oz of ${formatOunces(entry.capacity)} in the canister${entry.low ? ', low' : ''}${out ? ', empty' : ''}. Hold ${key} to pour.`}
              onPointerDown={press(entry.id)}
              onPointerUp={release}
              onPointerCancel={release}
              onLostPointerCapture={release}
              onContextMenu={(event) => event.preventDefault()}
            >
              <kbd>{key}</kbd>
              <span className="canister-tank" aria-hidden="true">
                <span
                  className="canister-level"
                  style={{
                    height: `${Math.round(level * 100)}%`,
                    background: ingredientColor(entry.id),
                  }}
                />
              </span>
              <IngredientSymbol ingredient={entry.id} />
              <span className="canister-name">{name}</span>
              <span className="canister-stock">
                {formatOunces(entry.available)}/{formatOunces(entry.capacity)} oz
              </span>
              {out ? (
                <span className="canister-warning">Empty</span>
              ) : entry.low ? (
                <span className="canister-warning">Low</span>
              ) : null}
            </button>
          )
        })}
      </div>
      <div className="dispenser-body">
        <MeasuringCup
          ounces={panel.ounces}
          recipe={recipe}
          parts={target ? recipeParts(target.color) : null}
          pouring={
            panel.pouring && INGREDIENT_IDS.some((id) => id === panel.pouring)
              ? (panel.pouring as IngredientId)
              : null
          }
          flow={panel.flow}
        />
        <div className="dispenser-side">
          {targets.length > 0 && (
            <div className="dispenser-targets" role="radiogroup" aria-label="Recipe to aim at">
              {targets.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="radio"
                  aria-checked={t.key === target?.key}
                  className={`dispenser-target${t.key === target?.key ? ' chosen' : ''}`}
                  disabled={disabled}
                  onClick={() => setChoice(t.key)}
                >
                  <span className="dispenser-target-for">{t.label}</span>{' '}
                  <span className="dispenser-target-amount">{formatOunces(t.amount)} oz</span>{' '}
                  <strong>{t.color.name}</strong>
                  {t.matched ? <span className="dispenser-target-note"> · this can</span> : null}
                </button>
              ))}
            </div>
          )}
          {target && (
            <p className="dispenser-recipe">
              <PartsList parts={recipeParts(target.color)} />
            </p>
          )}
        </div>
      </div>
      <div className="panel-actions">
        <button type="button" className="action-button" disabled={disabled} onClick={take}>
          Take the can (Enter)
        </button>
        <button
          type="button"
          className="small-button"
          disabled={disabled || inCan === 0}
          title={inCan > 0 ? 'Pours the paint in the can away' : undefined}
          onClick={empty}
        >
          Empty ({keyLabel(EMPTY_KEY, layout)})
        </button>
        <button type="button" className="small-button" disabled={disabled} onClick={cancel}>
          Leave it ({mainKeyLabel(bindings, 'cancel', layout)})
        </button>
      </div>
    </section>
  )
}

/** Each ingredient with paint, stacked in ingredient order: where it starts and ends. */
function stacked(ounces: Ounces): { id: IngredientId; from: number; to: number }[] {
  const ids = INGREDIENT_IDS.filter((id) => ounces[id] > 0)
  return ids.map((id, i) => {
    const from = ids.slice(0, i).reduce((sum, before) => sum + ounces[before], 0)
    return { id, from, to: from + ounces[id] }
  })
}

/** The stream's width in pixels at a flow (0..1 of the full rate): 2 px trickling to 8 px full. */
function streamWidth(flow: number): number {
  return Math.round(2 + 6 * Math.min(1, Math.max(0, flow)))
}

/**
 * The can as a measuring cup: a line every ounce up to the can's capacity, the paint as one
 * mixed color (the sim's `swatchColor`, as the cans in the store are drawn: white with a little
 * blue is a bluer white), the recipe's marks (its parts scaled to the target's amount: where each
 * ingredient should reach when poured in that order) as dashed lines, and a stream while
 * pouring, thicker the faster it flows (5.11: it eases up while a canister is held and thins out
 * after it's let go).
 */
function MeasuringCup({
  ounces,
  recipe,
  parts,
  pouring,
  flow,
}: {
  ounces: Ounces
  /** The recipe scaled to the can's amount, in hundredths of an ounce. */
  recipe: Ounces | null
  /** The same recipe in parts, for the marks' labels. */
  parts: Readonly<Record<IngredientId, number>> | null
  pouring: IngredientId | null
  flow: number
}) {
  const capacity = canCapacityUnits()
  const lines = Array.from({ length: CONFIG.mixing.canCapacityOunces }, (_, i) => i + 1)
  const share = (units: number) => `${(Math.min(units, capacity) / capacity) * 100}%`
  const mixed = swatchColor(ounces)
  const marks = recipe ? stacked(recipe).map(({ id, to }) => ({ id, at: to })) : []
  const total = totalOunces(ounces)
  return (
    <div
      className="measuring-cup"
      role="img"
      aria-label={`The can: ${formatOunces(total)} oz of ${formatOunces(capacity)}`}
    >
      {pouring && (
        <span
          className="cup-stream"
          data-flow={Math.round(flow * 100)}
          style={{
            background: ingredientColor(pouring),
            width: `${streamWidth(flow)}px`,
            marginLeft: `${-streamWidth(flow) / 2}px`,
          }}
        />
      )}
      <div className="cup-body">
        {mixed !== null && (
          <span
            className="cup-paint"
            style={{ bottom: 0, height: share(total), background: cssColor(mixed) }}
          />
        )}
        {lines.map((oz) => (
          <span
            key={oz}
            // The brim's label sits under its line, inside the cup.
            className={oz === lines.length ? 'cup-line cup-line-brim' : 'cup-line'}
            style={{ bottom: share(toUnits(oz)) }}
          >
            <span className="cup-line-label">{oz} oz</span>
          </span>
        ))}
        {marks.map((m) => (
          <span
            key={m.id}
            className="cup-mark"
            style={{ bottom: share(m.at) }}
            title={`${ingredientName(m.id)}: ${partsText(parts?.[m.id] ?? 0)}, up to ${formatOunces(m.at)} oz`}
          >
            <IngredientSymbol ingredient={m.id} />
          </span>
        ))}
      </div>
      <span className="cup-total">{formatOunces(total)} oz</span>
    </div>
  )
}
