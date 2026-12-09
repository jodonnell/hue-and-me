import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { isCancelKey, type KeyBindings, type MixerPanelHud } from '@/src/session'
import {
  CONFIG,
  amountParts,
  basePourProblem,
  scoopProblem,
  formatOunces,
  mixTotal,
  recipeUnits,
  type BaseLiquidId,
} from '@/src/sim'
import { choiceKeyLabel, digitOf, ignoredKey, useFocusPanel, type PanelGame } from './panelKeys'
import { keyLabel, mainKeyLabel, sheenName } from './prompts'
import { useKeyLayout } from './settingsContext'

/*
 * The base station's panel (8.1, a placeholder: 8.2 gives it its real look). Like the mixer's, it
 * is open while the sim holds the player at the station (`Player.mixerLock`): holding Water's or
 * Resin's key (or the mouse on it) pours it, like a canister (the session sends it with each
 * tick's input, `setPour`); Add a scoop drops one scoop of matting powder in. The scoops make the
 * sheen once the base is mixed in the shaker (High-Gloss none, up to Matte's four). It shows what
 * a full can's base takes, and what's in the warehouse (the station draws straight from it).
 */

/** The Empty button's key. */
const EMPTY_KEY = 'Backspace'

const LIQUIDS: readonly { id: BaseLiquidId; name: string }[] = [
  { id: 'water', name: 'Water' },
  { id: 'resin', name: 'Resin' },
]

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
  /** The keyboard key holding a liquid down, so only its release stops the pour. */
  const heldKey = useRef<string | null>(null)
  /** The pointer holding a liquid down, so its release anywhere stops the pour. */
  const heldPointer = useRef<number | null>(null)
  const held = useRef<BaseLiquidId | null>(null)
  const inCan = mixTotal(panel)
  const full = amountParts(recipeUnits())
  const problemFor = (id: BaseLiquidId) => basePourProblem(panel, id, panel.resinInStock)
  const scoopRefusal = scoopProblem(panel, panel.powderInStock)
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
          pour(liquid.id)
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
  const amountOf = (id: BaseLiquidId) => (id === 'water' ? panel.water : panel.resin)

  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="production-panel mixer-panel base-panel"
      role="dialog"
      aria-label="Base station"
    >
      <h2>Base station</h2>
      <p className="panel-hint">
        A full can&apos;s base: Water {formatOunces(full.water)} oz, Resin{' '}
        {formatOunces(full.resin)} oz. Scoops of matting powder set the sheen:{' '}
        {CONFIG.sheens.map((s) => `${s.name} ${s.scoops}`).join(', ')}. Then mix it in a shaker.
      </p>
      <div className="panel-choices">
        {LIQUIDS.map((liquid, index) => {
          const problem = problemFor(liquid.id)
          const key = choiceKeyLabel(index, layout)
          const pouring = panel.pouring === liquid.id
          return (
            <button
              key={liquid.id}
              type="button"
              className={`panel-choice${pouring ? ' pouring' : ''}`}
              disabled={disabled || problem !== null}
              title={problem ?? `Hold ${key} to pour ${liquid.name}`}
              aria-pressed={pouring}
              onPointerDown={press(liquid.id)}
              onPointerUp={release}
              onPointerCancel={release}
              onLostPointerCapture={release}
              onContextMenu={(event) => event.preventDefault()}
            >
              <kbd>{key}</kbd>
              <span className="panel-choice-name">{liquid.name}</span>
              <span className="panel-choice-detail">
                {formatOunces(amountOf(liquid.id))} oz in the can
                {liquid.id === 'resin' ? ` · ${formatOunces(panel.resinInStock)} oz in stock` : ''}
              </span>
            </button>
          )
        })}
        <button
          type="button"
          className="panel-choice"
          disabled={disabled || scoopRefusal !== null}
          title={scoopRefusal ?? `Press ${scoopKey} to add a scoop of matting powder`}
          onClick={scoop}
        >
          <kbd>{scoopKey}</kbd>
          <span className="panel-choice-name">Add a scoop</span>
          <span className="panel-choice-detail">
            {panel.scoops} scoop{panel.scoops === 1 ? '' : 's'}
            {panel.scoopSheen ? ` (${sheenName(panel.scoopSheen)})` : ''} · {panel.powderInStock} in
            stock
          </span>
        </button>
      </div>
      <p className="panel-hint">The can: {formatOunces(inCan)} oz</p>
      <div className="panel-actions">
        <button type="button" className="action-button" disabled={disabled} onClick={take}>
          Take the can (Enter)
        </button>
        <button
          type="button"
          className="small-button"
          disabled={disabled || (inCan === 0 && panel.scoops === 0)}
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
