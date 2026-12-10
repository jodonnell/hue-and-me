import { log } from './log'
import type { PlayerAction, PlayerId } from './types'

/** A transition's outcome: the new value, or why it was refused. */
export type Outcome<T> = { ok: true; value: T } | { ok: false; reason: string }

/** A successful outcome carrying `value`. */
export function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

/** A refused outcome, with the reason shown to the player. */
export function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

/** Logs why a player's command was refused (a debug line; the state is left as it was). */
export function rejectCommand(playerId: PlayerId, action: PlayerAction, reason: string): void {
  log.debug('Command rejected', { playerId, action, reason })
}

/**
 * A player's command settled: the outcome's value, or `unchanged` when it was refused (logging
 * why with `rejectCommand`).
 */
export function settle<T>(
  unchanged: T,
  outcome: Outcome<T>,
  playerId: PlayerId,
  action: PlayerAction
): T {
  if (outcome.ok) return outcome.value
  rejectCommand(playerId, action, outcome.reason)
  return unchanged
}
