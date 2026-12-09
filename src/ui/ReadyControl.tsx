import type { ReactNode } from 'react'
import { readyButtonLabel, readyNote, type ReadyMark } from './readyMarks'

export type { ReadyMark } from './readyMarks'

/*
 * One Ready control for every place players vote to go on (6.3): the lobby, the pause screen, the
 * between-days panel and the End day vote. A big button that says the action ("Ready") until
 * pressed, then shows the state (filled, coloured, "Ready ✓"); pressing it again takes it back.
 * Beside it each player's status in the same form (name, then a check or an empty circle), and
 * "Waiting for <partner>…" when only you are ready. Solo games skip the vote: the same button
 * names what one press does ("End day", "Open the store") and goes straight on.
 */

interface ReadyControlProps {
  /** What the vote is for, shown above the button ("Ready to start?"); also the group's name. */
  label: string
  /** Every player's mark, this player's first. */
  marks: readonly ReadyMark[]
  /** Pressed: ready (or not). Without it there's no button, only the marks. */
  onReady?: (ready: boolean) => void
  /** Playing alone: no vote and no marks, one press of a button with these words goes on. */
  soloLabel?: string
  /** Shown once everyone is ready (e.g. "Both ready: lights out."). */
  allReady?: string | null
  disabled?: boolean
  /** The button takes focus when it appears, so Enter presses it. */
  autoFocus?: boolean
  /** More buttons beside Ready (the host's confirm). */
  children?: ReactNode
  className?: string
}

export function ReadyControl({
  label,
  marks,
  onReady,
  soloLabel,
  allReady = null,
  disabled = false,
  autoFocus = false,
  children,
  className,
}: ReadyControlProps) {
  const selfReady = marks.find((m) => m.self)?.ready ?? false
  const solo = soloLabel !== undefined
  const note = solo ? null : readyNote(marks, allReady)
  return (
    <section
      className={className ? `ready-control ${className}` : 'ready-control'}
      aria-label={label}
    >
      <p className="ready-control-label" aria-hidden="true">
        {label}
      </p>
      <div className="ready-control-row">
        {onReady && (
          <button
            type="button"
            className={
              selfReady && !solo ? 'ready-control-button is-ready' : 'ready-control-button'
            }
            aria-pressed={solo ? undefined : selfReady}
            disabled={disabled}
            autoFocus={autoFocus}
            onClick={(event) => {
              // Solo, a press goes on at once, and the next step's button appears in the same
              // place: the second click of a double-click mustn't press that one too.
              if (solo && event.detail > 1) return
              onReady(solo ? true : !selfReady)
            }}
          >
            {solo ? soloLabel : readyButtonLabel(selfReady)}
          </button>
        )}
        {children}
        {!solo && (
          <ul className="ready-marks" aria-label="Who is ready">
            {marks.map((mark) => (
              <li
                key={mark.id}
                className={`ready-mark${mark.ready && !mark.away ? ' is-ready' : ''}${mark.away ? ' is-away' : ''}`}
              >
                <span className="ready-mark-icon" aria-hidden="true">
                  {mark.away ? '✕' : mark.ready ? '✓' : ''}
                </span>
                <span className="ready-mark-name">
                  {mark.name}
                  {mark.self && <span className="you-tag"> (you)</span>}
                </span>
                <span className="visually-hidden">
                  {mark.away ? ': disconnected' : mark.ready ? ': ready' : ': not ready'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {note && (
        <p className="ready-control-note" role="status">
          {note}
        </p>
      )}
    </section>
  )
}
