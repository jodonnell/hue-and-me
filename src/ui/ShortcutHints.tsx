import { useCallback, useEffect, useRef, useState } from 'react'
import { isTyping, shortcutForKey, type KeyBindings, type ShortcutAction } from '@/src/session'
import { ACTION_LABELS, mainKeyLabel } from './prompts'
import { useKeyLayout } from './settingsContext'

interface ShortcutHintsProps {
  bindings: KeyBindings
  /** Whether the shortcut keys are listened for (not while paused or after the game ended). */
  active: boolean
}

const SHORTCUTS: readonly ShortcutAction[] = ['recipeBook', 'orders', 'ping']

/** How long the "coming soon" note stays up, in ms. */
export const COMING_SOON_MS = 2000

/**
 * Bottom-right HUD (the UI spec): the recipe book, orders and ping shortcuts with their bound keys.
 * None of them exist yet, so pressing the key (or clicking the hint) says "coming soon". While
 * `active`, their keys don't do what the browser would (Tab doesn't move focus).
 */
export function ShortcutHints({ bindings, active }: ShortcutHintsProps) {
  const layout = useKeyLayout()
  const [note, setNote] = useState<string | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const show = useCallback((action: ShortcutAction) => {
    setNote(`${ACTION_LABELS[action]}: coming soon`)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setNote(null), COMING_SOON_MS)
  }, [])
  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    },
    []
  )

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event) || event.ctrlKey || event.metaKey || event.altKey) return
      const action = shortcutForKey(event.code, bindings)
      if (!action) return
      event.preventDefault()
      if (!event.repeat) show(action)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, bindings, show])

  return (
    <section className="shortcut-hints" aria-label="Shortcuts">
      {note && (
        <p className="coming-soon" role="status">
          {note}
        </p>
      )}
      <ul>
        {SHORTCUTS.map((action) => (
          <li key={action}>
            <button
              type="button"
              className="shortcut-button"
              tabIndex={-1}
              onClick={(event) => {
                // Don't keep focus: Space (pick up / place) would press the button again.
                event.currentTarget.blur()
                show(action)
              }}
            >
              <kbd>{mainKeyLabel(bindings, action, layout)}</kbd> {ACTION_LABELS[action]}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
