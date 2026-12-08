import { useEffect, useRef } from 'react'
import type { KeyLayoutMap, PanelCommand } from '@/src/session'
import type { IngredientId } from '@/src/sim'
import { keyLabel } from './prompts'

/*
 * What the production panels (sheen picker, mixer) share: what they need from the game, and their
 * numbered keys.
 */

/** What the panels need from the game: their buttons' commands and the held canister. */
export interface PanelGame {
  sendPanel(command: PanelCommand): void
  closeSheenPicker(): void
  /** Closes the warehouse shelf picker (5.10) with nothing chosen. */
  closeSupplyPicker(): void
  /** The mixer canister held down (hold to pour), or `null` once it's let go. */
  setPour(ingredient: IngredientId | null): void
}

/**
 * The digit a numbered choice answers to: 1–9 on the number row or the number pad. By position,
 * so on AZERTY the number-row key works with or without Shift.
 */
export function digitOf(code: string): number | null {
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(code)
  return match ? Number(match[1]) : null
}

/** The label of a numbered choice's key (the number row's; the number pad works too). */
export function choiceKeyLabel(index: number, layout: KeyLayoutMap): string {
  return keyLabel(`Digit${index + 1}`, layout)
}

/**
 * True for presses the panels shouldn't take: browser shortcuts (with Ctrl, Cmd or Alt held).
 * Auto-repeat is left to each panel (the mixer ignores it, so holding a canister key pours once).
 */
export function ignoredKey(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey
}

/**
 * Puts keyboard focus on the panel itself when it opens (so screen readers announce it, and the
 * panel's keys, not a button that happens to be focused, answer Enter).
 */
export function useFocusPanel() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return ref
}
