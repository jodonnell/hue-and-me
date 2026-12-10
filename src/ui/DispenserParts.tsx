import type { ReactNode } from 'react'
import type { KeyBindings, KeyLayoutMap } from '@/src/session'
import { CONFIG, formatOunces, toUnits } from '@/src/sim'
import { EMPTY_KEY, cupShare, streamWidth, type HoldHandlers } from './holdToPour'
import { keyLabel, mainKeyLabel } from './prompts'

/*
 * The dispenser panels' shared parts (the mixer, 5.4, and the base station, 8.2): their canister
 * buttons, the Take / Empty / Leave it row, and the can drawn as a measuring cup.
 */

/**
 * A canister across the dispenser's top: its key, its level (`tank`), symbol, name and stock,
 * and "Low" or "Empty" when it's running out. Held down to pour (`hold`), or pressed (`onClick`).
 */
export function CanisterButton({
  variant,
  pouring,
  low,
  out,
  disabled,
  title,
  label,
  keyText,
  tank,
  symbol,
  name,
  stock,
  hold,
  onClick,
}: {
  /** An extra class ("base-canister"). */
  variant?: string
  /** Whether it's pouring; left out for a canister that isn't held. */
  pouring?: boolean
  low: boolean
  out: boolean
  disabled: boolean
  title: string
  label: string
  keyText: string
  tank: ReactNode
  symbol: ReactNode
  name: string
  stock: ReactNode
  hold?: HoldHandlers
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      className={`canister${variant ? ` ${variant}` : ''}${pouring ? ' pouring' : ''}${low ? ' low' : ''}${out ? ' out' : ''}`}
      disabled={disabled}
      title={title}
      aria-pressed={pouring}
      aria-label={label}
      onClick={onClick}
      {...hold}
    >
      <kbd>{keyText}</kbd>
      {tank}
      {symbol}
      <span className="canister-name">{name}</span>
      <span className="canister-stock">{stock}</span>
      {out ? (
        <span className="canister-warning">Empty</span>
      ) : low ? (
        <span className="canister-warning">Low</span>
      ) : null}
    </button>
  )
}

/** The dispenser's buttons: Take the can, Empty it, or Leave it. */
export function PanelActions({
  disabled,
  canEmpty,
  emptyTitle,
  bindings,
  layout,
  take,
  empty,
  cancel,
}: {
  disabled: boolean
  /** There's something in the can to pour away. */
  canEmpty: boolean
  /** The Empty button's title while there's something to pour away. */
  emptyTitle: string
  bindings: KeyBindings
  layout: KeyLayoutMap
  take(): void
  empty(): void
  cancel(): void
}) {
  return (
    <div className="panel-actions">
      <button type="button" className="action-button" disabled={disabled} onClick={take}>
        Take the can (Enter)
      </button>
      <button
        type="button"
        className="small-button"
        disabled={disabled || !canEmpty}
        title={canEmpty ? emptyTitle : undefined}
        onClick={empty}
      >
        Empty ({keyLabel(EMPTY_KEY, layout)})
      </button>
      <button type="button" className="small-button" disabled={disabled} onClick={cancel}>
        Leave it ({mainKeyLabel(bindings, 'cancel', layout)})
      </button>
    </div>
  )
}

/** A dashed mark on the cup: where an ingredient should reach. */
export interface CupMark {
  key: string
  /** Hundredths of an ounce from the bottom. */
  at: number
  title: string
  symbol: ReactNode
}

/**
 * The can as a measuring cup: a stream while pouring (thicker the faster it flows), what's in the
 * can (`children`), a line every ounce up to the can's capacity (the brim's label under its line,
 * inside the cup), the marks, and the total under it.
 */
export function MeasuringCupFrame({
  variant,
  label,
  mixed,
  stream,
  flow,
  total,
  marks,
  children,
}: {
  /** The cup's own class ("mixer-cup"). */
  variant: string
  label: string
  /** For the base cup's `data-mixed`; left out on the mixer's. */
  mixed?: boolean
  /** The stream's extra class and colour while pouring. */
  stream: { className?: string; color: string } | null
  flow: number
  /** What's in the can, in hundredths of an ounce. */
  total: number
  marks: readonly CupMark[]
  children: ReactNode
}) {
  const lines = Array.from({ length: CONFIG.mixing.canCapacityOunces }, (_, i) => i + 1)
  return (
    <div className={`measuring-cup ${variant}`} role="img" aria-label={label} data-mixed={mixed}>
      {stream && (
        <span
          className={stream.className ? `cup-stream ${stream.className}` : 'cup-stream'}
          data-flow={Math.round(flow * 100)}
          style={{
            background: stream.color,
            width: `${streamWidth(flow)}px`,
            marginLeft: `${-streamWidth(flow) / 2}px`,
          }}
        />
      )}
      <div className="cup-body">
        {children}
        {lines.map((oz) => (
          <span
            key={oz}
            className={oz === lines.length ? 'cup-line cup-line-brim' : 'cup-line'}
            style={{ bottom: cupShare(toUnits(oz)) }}
          >
            <span className="cup-line-label">{oz} oz</span>
          </span>
        ))}
        {marks.map((m) => (
          <span key={m.key} className="cup-mark" style={{ bottom: cupShare(m.at) }} title={m.title}>
            {m.symbol}
          </span>
        ))}
      </div>
      <span className="cup-total">{formatOunces(total)} oz</span>
    </div>
  )
}
