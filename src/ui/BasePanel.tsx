import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { isCancelKey, type KeyBindings, type MixerPanelHud } from '@/src/session'
import {
  CONFIG,
  basePourProblem,
  canCapacityUnits,
  formatOunces,
  maxScoops,
  mixTotal,
  scoopProblem,
  scoopsForSheen,
  toUnits,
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
import { choiceKeyLabel, digitOf, ignoredKey, useFocusPanel, type PanelGame } from './panelKeys'
import { cssAlpha, cssColor, keyLabel, mainKeyLabel, sheenName } from './prompts'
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

/** The Empty button's key. */
const EMPTY_KEY = 'Backspace'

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
  /** The keyboard key holding a liquid down, so only its release stops the pour. */
  const heldKey = useRef<string | null>(null)
  /** The pointer holding a liquid down, so its release anywhere stops the pour. */
  const heldPointer = useRef<number | null>(null)
  const held = useRef<BaseLiquidId | null>(null)
  const targets = baseTargets(panel)
  const target = targets.find((t) => t.key === choice) ?? targets[0]
  const inCan = mixTotal(panel)
  const problemFor = (id: BaseLiquidId) => basePourProblem(panel, id, panel.resinLeft)
  const scoopRefusal = scoopProblem(panel, panel.powderLeft)
  const scoopKey = choiceKeyLabel(LIQUIDS.length, layout)

  const pour = (id: BaseLiquidId | null) => {
    held.current = disabled ? null : id
    if (id === null) {
      heldKey.current = null
      heldPointer.current = null
    }
    game.setPour(held.current)
  }
  const scoop = () => {
    if (scoopRefusal === null) game.sendPanel({ kind: 'baseScoop' })
  }
  const empty = () => {
    if (inCan > 0 || panel.scoops > 0) game.sendPanel({ kind: 'mixerEmpty' })
  }
  const cancel = () => game.sendPanel({ kind: 'mixerCancel' })
  const take = () => game.sendPanel({ kind: 'mixerTake' })

  // Never leave a liquid pouring: not when the panel closes, pauses or the window loses focus.
  useEffect(() => () => game.setPour(null), [game])
  useEffect(() => {
    if (disabled) game.setPour(null)
  }, [disabled, game])

  useEffect(() => {
    if (disabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (ignoredKey(event)) return
      const digit = digitOf(event.code)
      const liquid = digit === null ? undefined : LIQUIDS[digit - 1]
      if (liquid) {
        event.preventDefault()
        if (!event.repeat) {
          pour(liquid)
          heldPointer.current = null
          heldKey.current = event.code
        }
      } else if (digit === LIQUIDS.length + 1) {
        event.preventDefault()
        if (!event.repeat) scoop()
      } else if (event.code === EMPTY_KEY) {
        event.preventDefault()
        if (!event.repeat) empty()
      } else if (event.code === 'Enter' || event.code === 'NumpadEnter') {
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

  // The held liquid can't pour any more (out of resin, the can full): let go of it.
  useEffect(() => {
    if (held.current !== null && problemFor(held.current) !== null) pour(null)
  })

  const press = (id: BaseLiquidId) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    pour(id)
    heldKey.current = null
    heldPointer.current = event.pointerId
  }
  const release = () => pour(null)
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
            <button
              key={id}
              type="button"
              className={`canister base-canister${pouring === id ? ' pouring' : ''}${low ? ' low' : ''}${out ? ' out' : ''}`}
              disabled={disabled || problem !== null}
              title={problem ?? `Hold ${key} to pour ${name}`}
              aria-pressed={pouring === id}
              aria-label={`${name}: ${
                water
                  ? 'free, always full'
                  : `${formatOunces(panel.resinLeft)} oz of ${formatOunces(panel.resinCapacity)} in the canister${low ? ', low' : ''}${out ? ', empty' : ''}`
              }. Hold ${key} to pour.`}
              onPointerDown={press(id)}
              onPointerUp={release}
              onPointerCancel={release}
              onLostPointerCapture={release}
              onContextMenu={(event) => event.preventDefault()}
            >
              <kbd>{key}</kbd>
              <ContainerLevel ingredient={id} level={level} />
              <BaseSymbol ingredient={id} />
              <span className="canister-name">{name}</span>
              <span className="canister-stock">
                {water
                  ? '∞'
                  : `${formatOunces(panel.resinLeft)}/${formatOunces(panel.resinCapacity)} oz`}
              </span>
              {out ? (
                <span className="canister-warning">Empty</span>
              ) : low ? (
                <span className="canister-warning">Low</span>
              ) : null}
            </button>
          )
        })}
        <button
          type="button"
          className={`canister base-canister${panel.powderLow ? ' low' : ''}${powderOut ? ' out' : ''}`}
          disabled={disabled || scoopRefusal !== null}
          title={scoopRefusal ?? `Press ${scoopKey} to add a scoop of matting powder`}
          aria-label={`Matting powder: ${panel.powderLeft} scoops of ${panel.powderCapacity} in the hopper${panel.powderLow ? ', low' : ''}${powderOut ? ', empty' : ''}. Press ${scoopKey} to add a scoop.`}
          onClick={scoop}
        >
          <kbd>{scoopKey}</kbd>
          <ContainerLevel
            ingredient="powder"
            level={share(panel.powderLeft, panel.powderCapacity)}
          />
          <BaseSymbol ingredient="powder" />
          <span className="canister-name">Powder</span>
          <span className="canister-stock">
            {panel.powderLeft}/{panel.powderCapacity}
          </span>
          {powderOut ? (
            <span className="canister-warning">Empty</span>
          ) : panel.powderLow ? (
            <span className="canister-warning">Low</span>
          ) : null}
        </button>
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
      <div className="panel-actions">
        <button type="button" className="action-button" disabled={disabled} onClick={take}>
          Take the can (Enter)
        </button>
        <button
          type="button"
          className="small-button"
          disabled={disabled || (inCan === 0 && panel.scoops === 0)}
          title={inCan > 0 || panel.scoops > 0 ? 'Pours the base in the can away' : undefined}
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

/** The stream's width in pixels at a flow (0..1 of the full rate), as on the mixer's cup. */
function streamWidth(flow: number): number {
  return Math.round(2 + 6 * Math.min(1, Math.max(0, flow)))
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
  const capacity = canCapacityUnits()
  const lines = Array.from({ length: CONFIG.mixing.canCapacityOunces }, (_, i) => i + 1)
  const share = (units: number) => `${(Math.min(units, capacity) / capacity) * 100}%`
  const total = water + resin
  const look = mixedBaseLook(scoops)
  return (
    <div
      className="measuring-cup base-cup"
      role="img"
      aria-label={`The can: ${formatOunces(total)} oz of ${formatOunces(capacity)}, ${scoopText(scoops, null)} of powder${mixed ? ', mixed' : ''}`}
      data-mixed={mixed}
    >
      {pouring && (
        <span
          className={`cup-stream base-stream-${pouring}`}
          data-flow={Math.round(flow * 100)}
          style={{
            background: cssColor(baseIngredient(pouring).color),
            width: `${streamWidth(flow)}px`,
            marginLeft: `${-streamWidth(flow) / 2}px`,
          }}
        />
      )}
      <div className="cup-body">
        {mixed ? (
          total > 0 && (
            <span
              className="cup-paint base-mixed"
              data-opacity={look.opacity.toFixed(2)}
              data-gloss={look.gloss.toFixed(2)}
              style={{
                bottom: 0,
                height: share(total),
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
                  bottom: share(layer.from),
                  height: share(layer.to - layer.from),
                  ...fillStyle(layer.id),
                }}
              />
            ))}
            {scoops > 0 && (
              <span
                className="base-powder"
                data-scoops={scoops}
                style={{
                  bottom: share(total),
                  height: `${scoops * POWDER_LAYER_PX}px`,
                  ...fillStyle('powder'),
                }}
              />
            )}
          </>
        )}
        {lines.map((oz) => (
          <span
            key={oz}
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
            title={`${baseIngredient(m.id).name} up to ${formatOunces(m.at)} oz`}
          >
            <BaseSymbol ingredient={m.id} />
          </span>
        ))}
      </div>
      <span className="cup-total">{formatOunces(total)} oz</span>
    </div>
  )
}
