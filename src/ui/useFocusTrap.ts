import { useEffect, type RefObject } from 'react'

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Keeps Tab inside `ref`'s element while `active` (a modal: the game menu, Settings over a game):
 * Tab from the last control goes to the first, Shift+Tab from the first to the last, and Tab with
 * focus outside (say, after clicking the store) comes back in. A key being chosen in Settings
 * catches its own Tab before this sees it.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active = true): void {
  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return
      const root = ref.current
      if (!root) return
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      const at = document.activeElement
      const inside = at instanceof Node && root.contains(at)
      // Inside but on no control (the dialog itself): Shift+Tab wraps to the last one, and Tab
      // goes on to the first by itself.
      const index = at instanceof HTMLElement ? items.indexOf(at) : -1
      let next: HTMLElement | null = null
      if (!inside) next = event.shiftKey ? last : first
      else if (event.shiftKey && index <= 0) next = last
      else if (!event.shiftKey && at === last) next = first
      if (!next) return
      event.preventDefault()
      next.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [ref, active])
}
