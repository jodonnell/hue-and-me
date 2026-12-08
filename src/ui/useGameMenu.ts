import { useEffect } from 'react'
import { isCancelKey, type KeyBindings, type KeyboardInput } from '@/src/session'

/** What this player's game menu shows: nothing, the menu, or Settings opened from it. */
export type MenuView = 'closed' | 'menu' | 'settings'

interface GameMenuKeysOptions {
  /** This player's menu as it is now. */
  view: MenuView
  /**
   * Whether Esc may open the menu now (playing, and nothing else open that takes Esc first: a
   * production panel, the color book or the order list). Esc in an open menu always works.
   */
  canOpen: boolean
  bindings: KeyBindings
  /** The game's keyboard: blocked while the menu is open, so menu keys never reach the game. */
  input: KeyboardInput
  onOpen: () => void
  /** Resume: closes the menu. */
  onClose: () => void
  /** Settings → back to the menu. */
  onBack: () => void
}

/**
 * The game menu's keys, the same on every game screen. The cancel key (Esc) opens the menu,
 * goes back from Settings to the menu, and resumes from the menu; whatever is on top takes it
 * first (a key being chosen in Settings catches its own Esc before this sees it). While the menu
 * is open the game's keys are blocked, so Space, Enter and letters press the menu's buttons and
 * never walk or interact, and presses made meanwhile are dropped.
 */
export function useGameMenuKeys({
  view,
  canOpen,
  bindings,
  input,
  onOpen,
  onClose,
  onBack,
}: GameMenuKeysOptions): void {
  const open = view !== 'closed'

  useEffect(() => {
    input.setBlocked(open, 'menu')
    return () => input.setBlocked(false, 'menu')
  }, [input, open])

  useEffect(() => {
    if (!open && !canOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      // Browser shortcuts (Ctrl/Cmd/Alt + a key) are not the cancel key.
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.repeat || event.defaultPrevented || !isCancelKey(event.code, bindings)) return
      event.preventDefault()
      if (view === 'settings') onBack()
      else if (view === 'menu') onClose()
      else onOpen()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, canOpen, view, bindings, onOpen, onClose, onBack])
}
