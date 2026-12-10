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
