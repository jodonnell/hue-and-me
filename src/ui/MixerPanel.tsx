import { useState } from 'react'
import { canisterProblem, type KeyBindings, type MixerPanelHud } from '@/src/session'
import {
  CONFIG,
  INGREDIENT_IDS,
  canCapacityUnits,
  colorByCode,
  formatOunces,
  mixTotal,
  paintTarget,
  recipeParts,
  recipeUnits,
  type CatalogColor,
  type IngredientId,
} from '@/src/sim'
import { canPaintLook } from '@/src/render/baseLook'
import { PartsList } from './ColorBook'
import { IngredientSymbol } from './IngredientSymbol'
import { CanisterButton, MeasuringCupFrame, PanelActions } from './DispenserParts'
import { cupShare, useHoldToPour } from './holdToPour'
import { choiceKeyLabel, useFocusPanel, type PanelGame } from './panelKeys'
import { nearestBaseTarget, pigmentMarks } from './mixerCup'
import { cssAlpha, cssColor, ingredientName, partsText } from './prompts'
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
 * 8.3: the can arrives with its prepared base in it (water and resin, mixed), so the cup starts
 * half full against the chosen amount; the pigments' marks stand on top of the base (2 oz of
 * pigments on a 4 oz can's 2 oz base), the pigments raise the fill, and the whole can is one
 * colour drawn from the base's off-white towards the pigments' own mix, exactly the catalog
 * swatch once the pigments are half the can (`canPaintLook`).
 *
 * Holding a canister's key (or the mouse button or a finger on it) pours that ingredient until
 * it's let go; the session sends the held canister with each tick's input (`setPour`). Nothing
 * here relies on color alone: every ingredient has its symbol and name.
 */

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
  const targets = targetOptions(panel, pinnedColors)
  const base = panel.water + panel.resin
  // 8.3: until one is picked, the target whose amount takes the base in the can.
  const target = targets.find((t) => t.key === choice) ?? nearestBaseTarget(targets, base)
  // 7.2, 8.3: the marks are the pigments for the chosen order's amount, on top of the base (a
  // 4 oz can of Butter Up on its 2 oz base: White up to 3.5, then Yellow to 4).
  const marks = target ? pigmentMarks(base, paintTarget(target.color, target.amount).ounces) : []
  const inCan = mixTotal(panel)

  const empty = () => {
    if (inCan > 0) game.sendPanel({ kind: 'mixerEmpty' })
  }
  const cancel = () => game.sendPanel({ kind: 'mixerCancel' })
  // Hands the can over as it is.
  const take = () => game.sendPanel({ kind: 'mixerTake' })
  const { hold } = useHoldToPour<IngredientId>({
    game,
    bindings,
    disabled,
    canisterForDigit: (digit) => panel.ingredients[digit - 1]?.id,
    problem: (id) => canisterProblem(panel, id),
    empty,
    take,
    cancel,
  })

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
            <CanisterButton
              key={entry.id}
              pouring={pouring}
              low={entry.low}
              out={out}
              disabled={disabled || problem !== null}
              title={problem ?? `Hold ${key} to pour ${name}`}
              label={`${name}: ${formatOunces(entry.available)} oz of ${formatOunces(entry.capacity)} in the canister${entry.low ? ', low' : ''}${out ? ', empty' : ''}. Hold ${key} to pour.`}
              keyText={key}
              tank={
                <span className="canister-tank" aria-hidden="true">
                  <span
                    className="canister-level"
                    style={{
                      height: `${Math.round(level * 100)}%`,
                      background: ingredientColor(entry.id),
                    }}
                  />
                </span>
              }
              symbol={<IngredientSymbol ingredient={entry.id} />}
              name={name}
              stock={`${formatOunces(entry.available)}/${formatOunces(entry.capacity)} oz`}
              hold={hold(entry.id)}
            />
          )
        })}
      </div>
      <div className="dispenser-body">
        <MeasuringCup
          panel={panel}
          marks={marks}
          parts={target ? recipeParts(target.color) : null}
          pouring={INGREDIENT_IDS.find((id) => id === panel.pouring) ?? null}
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
      <PanelActions
        disabled={disabled}
        canEmpty={inCan > 0}
        emptyTitle="Pours the paint in the can away"
        bindings={bindings}
        layout={layout}
        take={take}
        empty={empty}
        cancel={cancel}
      />
    </section>
  )
}

/**
 * The can as a measuring cup: a line every ounce up to the can's capacity, the faint graduations
 * on its back wall showing through, everything in the can (8.3: its base and the pigments on it)
 * as one mixed colour (`canPaintLook`: a translucent off-white base, the pigments' own mix once
 * they're half the can, as the mixer's icon in the store shows it), the pigments' marks (the recipe
 * scaled to the target's amount, on top of the base: where each ingredient should reach when
 * poured in that order) as dashed lines, and a stream while pouring, thicker the faster it flows
 * (5.11: it eases up while a canister is held and thins out after it's let go).
 */
function MeasuringCup({
  panel,
  marks,
  parts,
  pouring,
  flow,
}: {
  panel: Readonly<MixerPanelHud>
  /** Where each pigment should reach, in hundredths of an ounce from the bottom. */
  marks: readonly { id: IngredientId; at: number }[]
  /** The same recipe in parts, for the marks' labels. */
  parts: Readonly<Record<IngredientId, number>> | null
  pouring: IngredientId | null
  flow: number
}) {
  const look = canPaintLook(panel)
  const total = mixTotal(panel)
  return (
    <MeasuringCupFrame
      variant="mixer-cup"
      label={`The can: ${formatOunces(total)} oz of ${formatOunces(canCapacityUnits())}`}
      stream={pouring && { color: ingredientColor(pouring) }}
      flow={flow}
      total={total}
      marks={marks.map((m) => ({
        key: m.id,
        at: m.at,
        title: `${ingredientName(m.id)}: ${partsText(parts?.[m.id] ?? 0)}, up to ${formatOunces(m.at)} oz`,
        symbol: <IngredientSymbol ingredient={m.id} />,
      }))}
    >
      {look !== null && (
        <span
          className="cup-paint"
          data-opacity={look.opacity.toFixed(2)}
          style={{
            bottom: 0,
            height: cupShare(total),
            background: cssAlpha(look.color, look.opacity),
          }}
        >
          <span className="base-gloss" style={{ opacity: look.gloss }} />
        </span>
      )}
    </MeasuringCupFrame>
  )
}
