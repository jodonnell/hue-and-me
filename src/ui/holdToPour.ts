import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from 'react'
import { isCancelKey, type KeyBindings } from '@/src/session'
import { canCapacityUnits, type PourId } from '@/src/sim'
import { digitOf, ignoredKey, type PanelGame } from './panelKeys'

/*
 * What the dispenser panels (the mixer, 5.4, and the base station, 8.2) share: holding a
 * canister's key, the mouse button or a finger on it pours until it's let go (the session sends
 * the held canister with each tick's input, `setPour`). Their buttons and cup are in
 * `DispenserParts.tsx`.
 */

/** The Empty button's key. */
export const EMPTY_KEY = 'Backspace'

/** A canister button's handlers for holding it down with the mouse or a finger. */
export interface HoldHandlers {
  onPointerDown(event: ReactPointerEvent<HTMLButtonElement>): void
  onPointerUp(): void
  onPointerCancel(): void
  onLostPointerCapture(): void
  onContextMenu(event: SyntheticEvent): void
}

/**
 * Holding a canister down to pour it: by its numbered key (only that key's release stops the
 * pour) or the pointer (its release anywhere does). Never leaves a canister pouring: not when the
 * panel closes, pauses or the window loses focus, nor once the held canister can't pour any more
 * (`problem`). The panel's other keys: Empty (Backspace), Take (Enter, even with a button
 * focused, since Space presses a focused button) and Cancel; `digitAction` gives a numbered key
 * that isn't a canister its action (the base station's scoop).
 */
export function useHoldToPour<Id extends PourId>({
  game,
  bindings,
  disabled,
  canisterForDigit,
  digitAction,
  problem,
  empty,
  take,
  cancel,
}: {
  game: PanelGame
  bindings: KeyBindings
  disabled: boolean
  /** The canister a numbered key (1–9) pours, if any. */
  canisterForDigit(digit: number): Id | undefined
  /** What another numbered key does, if anything. */
  digitAction?: (digit: number) => (() => void) | undefined
  /** Why a canister can't pour now, or `null` if it can. */
  problem(id: Id): string | null
  empty(): void
  take(): void
  cancel(): void
}): { hold(id: Id): HoldHandlers } {
  /** The keyboard key holding a canister down, so only its release stops the pour. */
  const heldKey = useRef<string | null>(null)
  /** The pointer holding a canister down, so its release anywhere stops the pour. */
  const heldPointer = useRef<number | null>(null)
  /** The canister held down (by key or pointer), if any. */
  const held = useRef<Id | null>(null)

  const pour = (id: Id | null) => {
    held.current = disabled ? null : id
    if (id === null) {
      heldKey.current = null
      heldPointer.current = null
    }
    game.setPour(held.current)
  }

  useEffect(() => () => game.setPour(null), [game])
  useEffect(() => {
    if (disabled) game.setPour(null)
  }, [disabled, game])

  useEffect(() => {
    if (disabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (ignoredKey(event)) return
      // The panel's own keys come first, so a second Cancel key can't take them.
      const digit = digitOf(event.code)
      const canister = digit === null ? undefined : canisterForDigit(digit)
      const action = digit === null || canister ? undefined : digitAction?.(digit)
      if (canister) {
        event.preventDefault()
        if (!event.repeat) {
          pour(canister)
          heldPointer.current = null
          heldKey.current = event.code
        }
      } else if (action) {
        event.preventDefault()
        if (!event.repeat) action()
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
    // A pointer let go anywhere (a canister disabled mid-pour never hears its own pointerup).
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

  // The held canister can't pour any more (out of stock, the can full): let go of it.
  useEffect(() => {
    if (held.current !== null && problem(held.current) !== null) pour(null)
  })

  const release = () => pour(null)
  const hold = (id: Id): HoldHandlers => ({
    onPointerDown: (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture?.(event.pointerId)
      pour(id)
      heldKey.current = null
      heldPointer.current = event.pointerId
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onContextMenu: (event) => event.preventDefault(),
  })
  return { hold }
}

/** The stream's width in pixels at a flow (0..1 of the full rate): 2 px trickling to 8 px full. */
export function streamWidth(flow: number): number {
  return Math.round(2 + 6 * Math.min(1, Math.max(0, flow)))
}

/** How high an amount (hundredths of an ounce) reaches in the cup, as a CSS percentage. */
export function cupShare(units: number): string {
  const capacity = canCapacityUnits()
  return `${(Math.min(units, capacity) / capacity) * 100}%`
}
