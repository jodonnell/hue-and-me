import { useEffect, useState } from 'react'
import { isCancelKey, type KeyBindings, type KeyLayoutMap, type TutorialHud } from '@/src/session'
import type { TutorialCommand } from '@/src/sim'
import { tutorialCardText, type TutorialPart } from './tutorialText'

/*
 * The tutorial's instruction card (5.5): the step, what to do (keys as keycaps, in the player's
 * layout), who has done an "each of you" step, and Skip step / Skip tutorial (which ends it for
 * both, after a confirm). Once it's over: Back to menu. It can be folded down to a small button
 * so it never stands in the way; it opens again by itself at the next step.
 */

interface TutorialCardProps {
  tutorial: TutorialHud
  bindings: KeyBindings
  layout: KeyLayoutMap
  /** Playing alone (no partner to wait for). */
  solo: boolean
  /** This player opens the store in the shop step (the host, or solo). */
  host: boolean
  partnerName: string
  onCommand: (command: TutorialCommand) => void
  onLeave: () => void
  disabled?: boolean
  /** Sit on the left (the color book or the order list has the right side). */
  left?: boolean
}

function Parts({ parts }: { parts: readonly TutorialPart[] }) {
  return parts.map((part, index) =>
    typeof part === 'string' ? <span key={index}>{part}</span> : <kbd key={index}>{part.key}</kbd>
  )
}

export function TutorialCard(props: TutorialCardProps) {
  // A fresh card for each step: open again, with no skip question left over.
  return <TutorialCardContent key={props.tutorial.step} {...props} />
}

function TutorialCardContent({
  tutorial,
  bindings,
  layout,
  solo,
  host,
  partnerName,
  onCommand,
  onLeave,
  disabled = false,
  left = false,
}: TutorialCardProps) {
  const [folded, setFolded] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const { step } = tutorial
  const done = step === 'done'
  // While "Skip the tutorial?" is asked, the cancel key (Esc) says no before it opens the menu.
  useEffect(() => {
    if (!confirming) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (!isCancelKey(event.code, bindings)) return
      event.preventDefault()
      setConfirming(false)
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [confirming, bindings])
  const text = tutorialCardText(step, bindings, layout, {
    solo,
    host,
    skippedAll: tutorial.skippedAll,
  })
  const label = done ? 'Tutorial' : `Tutorial ${tutorial.number}/${tutorial.count}`
  if (folded) {
    return (
      <button
        type="button"
        className={`tutorial-card tutorial-folded small-button${left ? ' tutorial-left' : ''}`}
        aria-label={`Show the tutorial: ${text.title}`}
        onClick={(event) => {
          event.currentTarget.blur()
          setFolded(false)
        }}
      >
        {label}: {text.title}
      </button>
    )
  }
  return (
    <section
      className={left ? 'tutorial-card tutorial-left' : 'tutorial-card'}
      aria-labelledby="tutorial-title"
      aria-live="polite"
    >
      <p className="tutorial-step">{label}</p>
      <h2 id="tutorial-title">{text.title}</h2>
      {text.lines
        .filter((line) => line.length > 0)
        .map((line, index) => (
          <p key={index}>
            <Parts parts={line} />
          </p>
        ))}
      {tutorial.forEach && !solo && !done && (
        <p className="tutorial-each">
          <span className={tutorial.selfDone ? 'tutorial-tick' : undefined}>
            You {tutorial.selfDone ? '✓ done' : '…'}
          </span>
          {' · '}
          <span className={tutorial.partnerDone ? 'tutorial-tick' : undefined}>
            {partnerName} {tutorial.partnerDone ? '✓ done' : '…'}
          </span>
        </p>
      )}
      {confirming ? (
        <div className="tutorial-actions" role="group" aria-label="Skip the tutorial?">
          <p>
            {solo
              ? 'Skip the rest of the tutorial?'
              : 'Skip the rest of the tutorial for both of you?'}
          </p>
          <button
            type="button"
            className="small-button"
            disabled={disabled}
            onClick={() => {
              setConfirming(false)
              onCommand({ kind: 'skipAll', step })
            }}
          >
            Yes, skip it
          </button>
          <button type="button" className="small-button" onClick={() => setConfirming(false)}>
            No, carry on
          </button>
        </div>
      ) : (
        <div className="tutorial-actions">
          {done ? (
            <button type="button" className="action-button" onClick={onLeave}>
              Back to menu
            </button>
          ) : (
            <>
              <button
                type="button"
                className="small-button"
                disabled={disabled}
                onClick={(event) => {
                  event.currentTarget.blur()
                  onCommand({ kind: 'skip', step })
                }}
              >
                Skip step
              </button>
              <button
                type="button"
                className="small-button"
                disabled={disabled}
                onClick={() => setConfirming(true)}
              >
                Skip tutorial
              </button>
            </>
          )}
          <button
            type="button"
            className="small-button"
            onClick={(event) => {
              event.currentTarget.blur()
              setFolded(true)
            }}
          >
            Hide
          </button>
        </div>
      )}
    </section>
  )
}
