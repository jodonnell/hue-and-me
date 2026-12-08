import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { canisterProblem, isCancelKey, type KeyBindings, type MixerPanelHud } from '@/src/session'
import {
  CONFIG,
  INGREDIENT_IDS,
  canCapacityUnits,
  colorByCode,
  formatOunces,
  matchMix,
  mixAccuracy,
  recipeOunces,
  sellsAs,
  toUnits,
  totalOunces,
  type CatalogColor,
  type IngredientId,
  type Ounces,
} from '@/src/sim'
import { IngredientSymbol } from './IngredientSymbol'
import { choiceKeyLabel, digitOf, ignoredKey, useFocusPanel, type PanelGame } from './panelKeys'
import { cssColor, ingredientName, keyLabel, mainKeyLabel, sheenName } from './prompts'
import { useKeyLayout, useSettings } from './settingsContext'

/*
 * The mixer panel as a dispenser (5.4, from the user's sketch): a row of canisters across the top,
 * one per unlocked ingredient, each with its key, symbol, name and the level of this mixer's own
 * canister (5.10: 8 oz, filled by a cartridge from the warehouse; "Low" when it's running out,
 * "Empty" with a hint to fetch one); the can in the middle drawn like a measuring cup with a line
 * every ounce up to the can's capacity, its paint stacked in the ingredients' colors; beside it
 * the recipe being aimed at (an order item for this can's sheen, or a pinned color), how far each
 * ingredient is from it in numbers, and a READY light once the can would sell.
 *
 * Holding a canister's key (or the mouse button or a finger on it) pours that ingredient until
 * it's let go; the session sends the held canister with each tick's input (`setPour`). Nothing
 * here relies on color alone: every amount is also written out ("3.1 oz of 3").
 */

/** The Empty button's key. */
const EMPTY_KEY = 'Backspace'

/** A recipe the panel can aim at: an order item for this can, or a pinned color. */
interface TargetOption {
  key: string
  color: CatalogColor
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
      label: `#${t.orderNumber}${t.mine ? ' (mine)' : ''}`,
      matched: t.matched,
    })
  }
  for (const code of pinned) {
    const color = colorByCode(code)
    if (color) options.push({ key: `pin:${code}`, color, label: 'Pinned', matched: false })
  }
  return options
}

/** An ingredient's display color (looks only; its symbol and name always go with it). */
function ingredientColor(id: IngredientId): string {
  return cssColor(CONFIG.ingredients.find((i) => i.id === id)?.swatch ?? null)
}

/** How one ingredient stands against the recipe, in words. */
function standing(poured: number, wanted: number): string {
  const off = poured - wanted
  if (Math.abs(off) <= toUnits(CONFIG.mixing.perfectToleranceOunces)) return 'spot on'
  if (Math.abs(off) <= toUnits(CONFIG.mixing.saleToleranceOunces)) {
    return off > 0 ? 'a little over' : 'a little under'
  }
  return off > 0 ? 'too much' : 'needs more'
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
  const recipe = target ? recipeOunces(target.color) : null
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

  /** Canisters empty or low (5.10), for the fetch-a-cartridge hint. */
  const refill = panel.ingredients
    .filter((e) => e.low || e.available < 1)
    .map((e) => `${ingredientName(e.id)} is ${e.available < 1 ? 'empty' : 'low'}`)
  const sells = target ? sellsAs(panel.ounces, target.color) : false
  const accuracy = target && inCan > 0 ? mixAccuracy(panel.ounces, target.color) : null
  const match = matchMix(panel.ounces)
  const ready = target ? sells : match.kind === 'color'
  const perfect =
    ready &&
    (target ? accuracy === 'perfect' : match.kind === 'color' && match.accuracy === 'perfect')

  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="production-panel mixer-panel dispenser"
      role="dialog"
      aria-label="Mixer"
    >
      <h2>
        Mixer
        {panel.sheen ? <span className="dispenser-sheen"> · {sheenName(panel.sheen)}</span> : null}
      </h2>
      <p className="panel-hint">
        Hold a canister&apos;s key (or press and hold it) to pour. It starts slow and keeps pouring
        a moment after you let go.
      </p>
      {refill.length > 0 && (
        <p className="panel-hint dispenser-refill" role="status">
          {refill.join(', ')}: fetch a cartridge from the warehouse rack.
        </p>
      )}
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
          pouring={panel.pouring}
          flow={panel.flow}
        />
        <div className="dispenser-side">
          <div
            className={`ready-light${ready ? ' on' : ''}${perfect ? ' perfect' : ''}`}
            role="status"
            aria-live="polite"
          >
            <span className="ready-lamp" aria-hidden="true" />
            {perfect ? 'PERFECT' : ready ? 'READY' : 'NOT READY'}
          </div>
          {targets.length > 0 ? (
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
                  <strong>{t.color.code}</strong> {t.color.name}
                  {t.matched ? <span className="dispenser-target-note"> · this can</span> : null}
                </button>
              ))}
            </div>
          ) : (
            <p className="panel-hint">
              No order for this sheen yet: pin a color in the book to aim at it.
            </p>
          )}
          <Readout ounces={panel.ounces} recipe={recipe} />
          <p className="dispenser-verdict" aria-live="polite">
            {verdict(panel.ounces, target?.color ?? null, accuracy, sells, match)}
          </p>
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

/** One line on how the can stands against the recipe it aims at. */
function verdict(
  ounces: Ounces,
  color: CatalogColor | null,
  accuracy: ReturnType<typeof mixAccuracy> | null,
  sells: boolean,
  match: ReturnType<typeof matchMix>
): string {
  const total = totalOunces(ounces)
  if (total === 0) return 'The can is empty.'
  if (color) {
    if (sells && accuracy === 'perfect') return `Perfect mix of ${color.name}: bonus tip!`
    if (sells) return `Close enough: sells as ${color.name}.`
    if (match.kind === 'color') return `That's ${match.color.name} now, not ${color.name}.`
    if (match.kind === 'custom') return 'Too far off: no customer will pay for this.'
    return `Keep pouring: not ${color.name} yet.`
  }
  if (match.kind === 'color') {
    return `${match.color.code} ${match.color.name}${match.accuracy === 'perfect' ? ' (perfect)' : ''}`
  }
  return match.kind === 'custom' ? 'Custom mix: it can’t be sold.' : 'Not a color yet.'
}

/** Each ingredient poured or in the recipe: "White 3.1 oz of 3 · spot on". */
function Readout({ ounces, recipe }: { ounces: Ounces; recipe: Ounces | null }) {
  const ids = INGREDIENT_IDS.filter((id) => ounces[id] > 0 || (recipe !== null && recipe[id] > 0))
  if (ids.length === 0) return null
  return (
    <ul className="dispenser-readout">
      {ids.map((id) => (
        <li key={id}>
          <IngredientSymbol ingredient={id} />
          <span className="readout-name">{ingredientName(id)}</span>{' '}
          <span className="readout-amount">
            {formatOunces(ounces[id])} oz
            {recipe ? ` of ${formatOunces(recipe[id])}` : ''}
          </span>
          {recipe ? (
            <span className="readout-standing"> · {standing(ounces[id], recipe[id])}</span>
          ) : null}
        </li>
      ))}
    </ul>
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
 * The can as a measuring cup: a line every ounce up to the can's capacity, the paint stacked in
 * ingredient order in each one's color, the recipe's marks (where each ingredient should reach
 * when poured in that order) as dashed lines, and a stream while pouring, thicker the faster it
 * flows (5.11: it eases up while a canister is held and thins out after it's let go).
 */
function MeasuringCup({
  ounces,
  recipe,
  pouring,
  flow,
}: {
  ounces: Ounces
  recipe: Ounces | null
  pouring: IngredientId | null
  flow: number
}) {
  const capacity = canCapacityUnits()
  const lines = Array.from({ length: CONFIG.mixing.canCapacityOunces }, (_, i) => i + 1)
  const share = (units: number) => `${(Math.min(units, capacity) / capacity) * 100}%`
  const segments = stacked(ounces).map(({ id, from, to }) => ({
    id,
    bottom: from,
    height: to - from,
  }))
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
        {segments.map((s) => (
          <span
            key={s.id}
            className="cup-paint"
            style={{
              bottom: share(s.bottom),
              height: share(s.height),
              background: ingredientColor(s.id),
            }}
          />
        ))}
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
          <span key={m.id} className="cup-mark" style={{ bottom: share(m.at) }}>
            <IngredientSymbol ingredient={m.id} />
          </span>
        ))}
      </div>
      <span className="cup-total">{formatOunces(total)} oz</span>
    </div>
  )
}
