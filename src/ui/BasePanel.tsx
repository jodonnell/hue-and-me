import { useState, type CSSProperties } from 'react'
import { type KeyBindings, type MixerPanelHud } from '@/src/session'
import {
  basePourProblem,
  canCapacityUnits,
  formatOunces,
  maxScoops,
  mixTotal,
  scoopProblem,
  scoopsForSheen,
  type BaseLiquidId,
  type SheenId,
} from '@/src/sim'
import {
  POWDER_LAYER_PX,
  POWDER_SPECK,
  baseIngredient,
  baseLayers,
  mixedBaseLook,
  type BaseIngredientId,
} from '@/src/render/baseLook'
import { BaseSymbol } from './BaseSymbol'
import { baseMarks, baseTargets, scoopText } from './baseText'
import { CanisterButton, MeasuringCupFrame, PanelActions } from './DispenserParts'
import { cupShare, useHoldToPour } from './holdToPour'
import { choiceKeyLabel, useFocusPanel, type PanelGame } from './panelKeys'
import { cssAlpha, cssColor, sheenName } from './prompts'
import { useKeyLayout } from './settingsContext'

/*
 * The base station's panel (8.2), in the simplified mixer panel's style (all visual: no hints or
 * readouts beyond what the mixer shows). Across the top its three containers, the same size: the
 * water tank (free, always full), the resin canister and the matting powder hopper, each with its
 * key, symbol, name and level. Holding Water's or Resin's key (or the mouse on it) pours it, with
 * the mixer's eased flow (the session sends it with each tick's input, `setPour`); each press of
 * the powder's key (or click) adds one scoop. In the middle the can as a measuring cup: clear
 * water, milky resin over it and the powder as a fine white layer on top, distinct until the base
 * is mixed in the shaker (`baseLook.ts`), with marks where the water and then the resin should
 * reach for the chosen order's amount (or a full can). Beside it the orders to aim at, and the
 * scoops in the can and the sheen they make ("2 scoops · Satin") over a row of pips, the chosen
 * order's sheen marked on them. Nothing relies on colour alone: every ingredient has its symbol
 * and name.
 */

const LIQUIDS: readonly BaseLiquidId[] = ['water', 'resin']

export function BasePanel({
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
  const [choice, setChoice] = useState<string | null>(null)
  const targets = baseTargets(panel)
  const target = targets.find((t) => t.key === choice) ?? targets[0]
  const inCan = mixTotal(panel)
  const problemFor = (id: BaseLiquidId) => basePourProblem(panel, id, panel.resinLeft)
  const scoopRefusal = scoopProblem(panel, panel.powderLeft)
  const scoopKey = choiceKeyLabel(LIQUIDS.length, layout)

  const scoop = () => {
    if (scoopRefusal === null) game.sendPanel({ kind: 'baseScoop' })
  }
  const empty = () => {
    if (inCan > 0 || panel.scoops > 0) game.sendPanel({ kind: 'mixerEmpty' })
  }
  const cancel = () => game.sendPanel({ kind: 'mixerCancel' })
  const take = () => game.sendPanel({ kind: 'mixerTake' })
  const { hold } = useHoldToPour<BaseLiquidId>({
    game,
    bindings,
    disabled,
    canisterForDigit: (digit) => LIQUIDS[digit - 1],
    digitAction: (digit) => (digit === LIQUIDS.length + 1 ? scoop : undefined),
    problem: problemFor,
    empty,
    take,
    cancel,
  })

  const share = (have: number, of: number) => (of > 0 ? Math.max(0, Math.min(1, have / of)) : 0)
  const resinOut = panel.resinLeft < 1
  const powderOut = panel.powderLeft < 1
  const pouring = panel.pouring === 'water' || panel.pouring === 'resin' ? panel.pouring : null

  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="production-panel mixer-panel dispenser base-panel"
      role="dialog"
      aria-label="Base station"
    >
      <div className="dispenser-canisters" role="group" aria-label="Base ingredients">
        {LIQUIDS.map((id, index) => {
          const problem = problemFor(id)
          const key = choiceKeyLabel(index, layout)
          const name = baseIngredient(id).name
          const water = id === 'water'
          const level = water ? 1 : share(panel.resinLeft, panel.resinCapacity)
          const out = !water && resinOut
          const low = !water && panel.resinLow
          return (
            <CanisterButton
              key={id}
              variant="base-canister"
              pouring={pouring === id}
              low={low}
              out={out}
              disabled={disabled || problem !== null}
              title={problem ?? `Hold ${key} to pour ${name}`}
              label={`${name}: ${
                water
                  ? 'free, always full'
                  : `${formatOunces(panel.resinLeft)} oz of ${formatOunces(panel.resinCapacity)} in the canister${low ? ', low' : ''}${out ? ', empty' : ''}`
              }. Hold ${key} to pour.`}
              keyText={key}
              tank={<ContainerLevel ingredient={id} level={level} />}
              symbol={<BaseSymbol ingredient={id} />}
              name={name}
              stock={
                water
                  ? '∞'
                  : `${formatOunces(panel.resinLeft)}/${formatOunces(panel.resinCapacity)} oz`
              }
              hold={hold(id)}
            />
          )
        })}
        <CanisterButton
          variant="base-canister"
          low={panel.powderLow}
          out={powderOut}
          disabled={disabled || scoopRefusal !== null}
          title={scoopRefusal ?? `Press ${scoopKey} to add a scoop of matting powder`}
          label={`Matting powder: ${panel.powderLeft} scoops of ${panel.powderCapacity} in the hopper${panel.powderLow ? ', low' : ''}${powderOut ? ', empty' : ''}. Press ${scoopKey} to add a scoop.`}
          keyText={scoopKey}
          tank={
            <ContainerLevel
              ingredient="powder"
              level={share(panel.powderLeft, panel.powderCapacity)}
            />
          }
          symbol={<BaseSymbol ingredient="powder" />}
          name="Powder"
          stock={`${panel.powderLeft}/${panel.powderCapacity}`}
          onClick={scoop}
        />
      </div>
      <div className="dispenser-body">
        <BaseCup
          water={panel.water}
          resin={panel.resin}
          scoops={panel.scoops}
          mixed={panel.state === 'baseMixed'}
          marks={baseMarks(target.amount)}
          pouring={pouring}
          flow={panel.flow}
        />
        <div className="dispenser-side">
          <div className="dispenser-targets" role="radiogroup" aria-label="Base to aim at">
            {targets.map((t) => (
              <button
                key={t.key}
                type="button"
                role="radio"
                aria-checked={t.key === target.key}
                className={`dispenser-target${t.key === target.key ? ' chosen' : ''}`}
                disabled={disabled}
                onClick={() => setChoice(t.key)}
              >
                <span className="dispenser-target-for">{t.label}</span>{' '}
                <span className="dispenser-target-amount">{formatOunces(t.amount)} oz</span>
                {t.sheen ? (
                  <>
                    {' '}
                    <strong>{sheenName(t.sheen)}</strong>
                  </>
                ) : null}
              </button>
            ))}
          </div>
          <ScoopCount
            scoops={panel.scoops}
            sheen={panel.scoopSheen}
            want={target.sheen ? scoopsForSheen(target.sheen) : null}
          />
        </div>
      </div>
      <PanelActions
        disabled={disabled}
        canEmpty={inCan > 0 || panel.scoops > 0}
        emptyTitle="Pours the base in the can away"
        bindings={bindings}
        layout={layout}
        take={take}
        empty={empty}
        cancel={cancel}
      />
    </section>
  )
}

/** How a base ingredient fills something: its colour at its opacity; the powder speckled. */
function fillStyle(id: BaseIngredientId): CSSProperties {
  const look = baseIngredient(id)
  if (id === 'powder') {
    return {
      backgroundColor: cssColor(look.color),
      backgroundImage: `radial-gradient(${cssColor(POWDER_SPECK)} 0.8px, transparent 1.2px)`,
      backgroundSize: '5px 4px',
    }
  }
  return { background: cssAlpha(look.color, look.opacity) }
}

/** A container's level on its button: clear water, milky resin, or the white powder. */
function ContainerLevel({ ingredient, level }: { ingredient: BaseIngredientId; level: number }) {
  return (
    <span className={`canister-tank base-tank base-tank-${ingredient}`} aria-hidden="true">
      <span
        className="canister-level"
        style={{ height: `${Math.round(level * 100)}%`, ...fillStyle(ingredient) }}
      />
    </span>
  )
}

/**
 * The scoops in the can and the sheen they make ("2 scoops · Satin"), over a pip per scoop a base
 * can take: a filled pip for each scoop in, and the pips up to the chosen order's sheen outlined.
 */
function ScoopCount({
  scoops,
  sheen,
  want,
}: {
  scoops: number
  sheen: SheenId | null
  /** The scoops the chosen order's sheen takes, if an order is chosen. */
  want: number | null
}) {
  const pips = Array.from({ length: maxScoops() }, (_, i) => i + 1)
  return (
    <div className="base-scoops">
      <span className="base-scoops-pips" aria-hidden="true">
        {pips.map((n) => (
          <span
            key={n}
            className={`base-scoop-pip${n <= scoops ? ' in' : ''}${want !== null && n <= want ? ' wanted' : ''}`}
          />
        ))}
      </span>
      <strong className="base-scoops-text">{scoopText(scoops, sheen)}</strong>
    </div>
  )
}

/**
 * The can as a measuring cup for the base (8.2): a line every ounce up to the can's capacity,
 * the faint graduations on its back wall showing through anything clear. Unmixed, the water is
 * clear at the bottom, the resin milky over it and the powder a fine white layer on top, a few
 * pixels per scoop; mixed, it's one uniform off-white, cloudier and less shiny with more powder.
 * Dashed marks show where the water, then the resin, should reach.
 */
export function BaseCup({
  water,
  resin,
  scoops,
  mixed,
  marks,
  pouring,
  flow,
}: {
  water: number
  resin: number
  scoops: number
  mixed: boolean
  marks: readonly { id: BaseLiquidId; at: number }[]
  pouring: BaseLiquidId | null
  flow: number
}) {
  const total = water + resin
  const look = mixedBaseLook(scoops)
  return (
    <MeasuringCupFrame
      variant="base-cup"
      label={`The can: ${formatOunces(total)} oz of ${formatOunces(canCapacityUnits())}, ${scoopText(scoops, null)} of powder${mixed ? ', mixed' : ''}`}
      mixed={mixed}
      stream={
        pouring && {
          className: `base-stream-${pouring}`,
          color: cssColor(baseIngredient(pouring).color),
        }
      }
      flow={flow}
      total={total}
      marks={marks.map((m) => ({
        key: m.id,
        at: m.at,
        title: `${baseIngredient(m.id).name} up to ${formatOunces(m.at)} oz`,
        symbol: <BaseSymbol ingredient={m.id} />,
      }))}
    >
      {mixed ? (
        total > 0 && (
          <span
            className="cup-paint base-mixed"
            data-opacity={look.opacity.toFixed(2)}
            data-gloss={look.gloss.toFixed(2)}
            style={{
              bottom: 0,
              height: cupShare(total),
              background: cssAlpha(look.color, look.opacity),
            }}
          >
            <span className="base-gloss" style={{ opacity: look.gloss }} />
          </span>
        )
      ) : (
        <>
          {baseLayers({ water, resin }).map((layer) => (
            <span
              key={layer.id}
              className={`cup-paint base-layer base-layer-${layer.id}`}
              style={{
                bottom: cupShare(layer.from),
                height: cupShare(layer.to - layer.from),
                ...fillStyle(layer.id),
              }}
            />
          ))}
          {scoops > 0 && (
            <span
              className="base-powder"
              data-scoops={scoops}
              style={{
                bottom: cupShare(total),
                height: `${scoops * POWDER_LAYER_PX}px`,
                ...fillStyle('powder'),
              }}
            />
          )}
        </>
      )}
    </MeasuringCupFrame>
  )
}
