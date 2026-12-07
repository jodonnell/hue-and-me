import type { CanBase, CanState, FocusAction, StationType } from '@/src/sim'
import type { KeyBindings, PlayerHud } from '@/src/session'

/*
 * Words for the HUD: what the player is carrying and what their command keys would do. The sim
 * decides the action (its focus); this only describes it.
 */

/** How stations are named in prompts, and whether cans go "on" or "in" them. */
const STATION_WORDS: Record<StationType, { name: string; preposition: 'on' | 'in' }> = {
  pickupArea: { name: 'pickup area', preposition: 'in' },
  register: { name: 'register', preposition: 'on' },
  frontCounter: { name: 'front counter', preposition: 'on' },
  counter: { name: 'counter', preposition: 'on' },
  baseSupply: { name: 'base supply', preposition: 'in' },
  sheenSupply: { name: 'sheen supply', preposition: 'in' },
  mixer: { name: 'mixer', preposition: 'in' },
  lidStation: { name: 'lid station', preposition: 'on' },
  shaker: { name: 'shaker', preposition: 'in' },
  shelf: { name: 'shelf', preposition: 'on' },
  disposalBin: { name: 'disposal bin', preposition: 'in' },
  brushAisle: { name: 'brush aisle', preposition: 'on' },
  sampleAisle: { name: 'sample aisle', preposition: 'on' },
}

const BASE_NAMES: Record<CanBase, string> = { white: 'White' }
const STATE_NAMES: Record<CanState, string> = { open: 'open' }

/** "White base can (open)". */
export function describeCan(can: { base: CanBase; state: CanState }): string {
  return `${BASE_NAMES[can.base]} base can (${STATE_NAMES[can.state]})`
}

export function promptText(action: FocusAction, stationType: StationType): string {
  const { name, preposition } = STATION_WORDS[stationType]
  switch (action) {
    case 'takeBase':
      return 'Take a White base can'
    case 'pickUp':
      return `Pick up the can from the ${name}`
    case 'place':
      return `Put the can ${preposition} the ${name}`
    case 'dispose':
      return 'Throw the can away'
    case 'confirmDispose':
      return 'Press again to confirm: throw the can away'
  }
}

/** A short label for a `KeyboardEvent.code`: "KeyE" → "E", "Digit1" → "1", "Space" → "Space". */
export function keyLabel(code: string): string {
  const match = /^(?:Key|Digit)(.)$/.exec(code)
  if (match) return match[1]
  const arrows: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Escape: 'Esc',
  }
  return arrows[code] ?? code
}

/** The key to show for the player's focus and what it does, or `null` with nothing to do. */
export function hudPrompt(
  hud: PlayerHud,
  bindings: KeyBindings
): { key: string; text: string } | null {
  if (!hud.focus) return null
  const code = bindings[hud.focus.command][0]
  return {
    key: code ? keyLabel(code) : '(unbound)',
    text: promptText(hud.focus.action, hud.focus.stationType),
  }
}
