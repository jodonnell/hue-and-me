/* The words of the shared Ready control (`ReadyControl.tsx`, 6.3). */

/** One player's mark, as the control lists it. */
export interface ReadyMark {
  id: string
  name: string
  ready: boolean
  /** This player (shown with "(you)"). */
  self?: boolean
  /** Disconnected: can't be ready until they're back. */
  away?: boolean
}

/** The button's words: the action before it's pressed, the state after. */
export function readyButtonLabel(ready: boolean): string {
  return ready ? 'Ready ✓' : 'Ready'
}

/**
 * The line under the marks: "Waiting for <names>…" when this player is ready and someone else
 * isn't, `allReady` when everyone is, and nothing otherwise (the marks say it).
 */
export function readyNote(marks: readonly ReadyMark[], allReady: string | null = null) {
  const me = marks.find((m) => m.self)
  const others = marks.filter((m) => !m.self)
  if (!me?.ready || others.length === 0) return null
  const waiting = others.filter((m) => !m.ready || m.away)
  if (waiting.length === 0) return allReady
  return `Waiting for ${waiting.map((m) => m.name).join(' and ')}…`
}
