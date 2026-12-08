import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { isTyping, shortcutForKey, type KeyBindings, type ShortcutAction } from '@/src/session'
import { ACTION_LABELS, SHORTCUT_SHORT_LABELS, mainKeyLabel } from './prompts'
import { useKeyLayout } from './settingsContext'

interface ShortcutHintsProps {
  bindings: KeyBindings
  /** Whether the shortcut keys are listened for (not while paused or after the game ended). */
  active: boolean
  /** Opens or closes the color book (the recipe-book key, or clicking its hint). */
  onRecipeBook?: () => void
  /** Whether the color book is open (its hint shows as pressed). */
  recipeBookOpen?: boolean
  /** Opens or closes the order list (the orders key, or clicking its hint). */
  onOrders?: () => void
  /** Whether the order list is open (its hint shows as pressed). */
  ordersOpen?: boolean
  /** Pings what this player is focused on or facing (the ping key, or clicking its hint). */
  onPing?: () => void
  /** Opens or closes the quick message list (its key, or clicking its hint). */
  onQuickMessage?: () => void
  /** Whether the quick message list is open (its hint shows as pressed). */
  quickMessageOpen?: boolean
  /**
   * Toggles the camera between following this player and showing the whole store (the zoom key,
   * or clicking its hint). Only once the store is bigger than the starting one: without it the
   * zoom hint is left out and its key does nothing.
   */
  onZoom?: () => void
  /** Whether the camera shows the whole store (the zoom hint shows as pressed). */
  zoomedOut?: boolean
  /**
   * Tab (the browser's key) moves focus instead of working as a shortcut: while the day panel is
   * open, so its tabs, shop and arrange grid can be used from the keyboard. Its hint still works.
   */
  tabMovesFocus?: boolean
  /** Shown above the shortcuts (the quick message list, pings and stock warnings). */
  children?: ReactNode
}

const SHORTCUTS: readonly ShortcutAction[] = [
  'recipeBook',
  'orders',
  'ping',
  'quickMessage',
  'zoom',
]

/** How long the "coming soon" note stays up, in ms. */
export const COMING_SOON_MS = 2000

/**
 * Bottom-right HUD (the UI spec): the recipe book, orders, ping, quick message and zoom shortcuts
 * with their bound keys. The recipe-book key (or clicking its hint) opens and closes the color
 * book, the orders key the order list, the ping key pings, the quick message key opens the quick
 * message list, the zoom key (once the store has grown) the camera's whole-store view; a shortcut
 * given no handler says "coming soon". While `active`, their keys don't do what the browser would
 * (Tab doesn't move focus), except Tab while `tabMovesFocus`.
 */
export function ShortcutHints({
  bindings,
  active,
  onRecipeBook,
  recipeBookOpen = false,
  onOrders,
  ordersOpen = false,
  onPing,
  onQuickMessage,
  quickMessageOpen = false,
  onZoom,
  zoomedOut = false,
  tabMovesFocus = false,
  children,
}: ShortcutHintsProps) {
  const layout = useKeyLayout()
  const [note, setNote] = useState<string | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const show = useCallback(
    (action: ShortcutAction) => {
      if (action === 'recipeBook' && onRecipeBook) {
        onRecipeBook()
        return
      }
      if (action === 'orders' && onOrders) {
        onOrders()
        return
      }
      if (action === 'ping' && onPing) {
        onPing()
        return
      }
      if (action === 'quickMessage' && onQuickMessage) {
        onQuickMessage()
        return
      }
      if (action === 'zoom') {
        onZoom?.()
        return
      }
      setNote(`${ACTION_LABELS[action]}: coming soon`)
      if (hideTimer.current) clearTimeout(hideTimer.current)
      hideTimer.current = setTimeout(() => setNote(null), COMING_SOON_MS)
    },
    [onRecipeBook, onOrders, onPing, onQuickMessage, onZoom]
  )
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
      if (tabMovesFocus && event.key === 'Tab') return
      const action = shortcutForKey(event.code, bindings)
      if (!action || (action === 'zoom' && !onZoom)) return
      event.preventDefault()
      if (!event.repeat) show(action)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, bindings, show, tabMovesFocus, onZoom])

  return (
    <section className="shortcut-hints" aria-label="Shortcuts">
      {children}
      {note && (
        <p className="coming-soon" role="status">
          {note}
        </p>
      )}
      <ul>
        {SHORTCUTS.filter((action) => action !== 'zoom' || onZoom).map((action) => (
          <li key={action}>
            <button
              type="button"
              className="shortcut-button"
              tabIndex={-1}
              aria-pressed={
                action === 'recipeBook' && onRecipeBook
                  ? recipeBookOpen
                  : action === 'orders' && onOrders
                    ? ordersOpen
                    : action === 'quickMessage' && onQuickMessage
                      ? quickMessageOpen
                      : action === 'zoom'
                        ? zoomedOut
                        : undefined
              }
              aria-label={`${mainKeyLabel(bindings, action, layout)} ${ACTION_LABELS[action]}`}
              title={ACTION_LABELS[action]}
              onClick={(event) => {
                // Don't keep focus: Space (a second Interact key) would press the button again.
                event.currentTarget.blur()
                // Like the keys: nothing while paused or with a panel open.
                if (active) show(action)
              }}
            >
              <kbd>{mainKeyLabel(bindings, action, layout)}</kbd> {SHORTCUT_SHORT_LABELS[action]}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
