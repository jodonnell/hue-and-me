import type { ArrangeHud } from '@/src/session'
import type { Direction } from '@/src/sim'

/*
 * Undo for the arrange tab (6.8): each player keeps the moves they made this step, newest last,
 * and Undo sends the newest back where it came from, as one more move the host checks (so undo is
 * as host-authoritative as any move). A move the partner has changed since can't be undone (the
 * station isn't where this player put it), so it's dropped with a note; the list starts empty at
 * each step (before opening, the results).
 */

/** Where a station stands: its footprint's top-left tile and the side it's worked from. */
export interface ArrangeSpot {
  x: number
  y: number
  facing: Direction
}

/** A move this player made: which station, from where, to where. */
export interface ArrangeRecord {
  stationId: string
  name: string
  from: ArrangeSpot
  to: ArrangeSpot
}

/** What Undo does: send `move` (the station back to `from`), or say why it can't. */
export type UndoStep =
  | { kind: 'move'; record: ArrangeRecord; rest: ArrangeRecord[] }
  | { kind: 'stale'; record: ArrangeRecord; rest: ArrangeRecord[]; note: string }
  | { kind: 'empty' }

function sameSpot(a: ArrangeSpot, b: ArrangeSpot): boolean {
  return a.x === b.x && a.y === b.y && a.facing === b.facing
}

/**
 * The newest move in `history` and what undoing it means now: putting the station back if it's
 * still where the move put it, otherwise dropping the move (the partner moved it since, or the
 * host refused the move).
 */
export function undoStep(history: readonly ArrangeRecord[], arrange: ArrangeHud): UndoStep {
  const record = history[history.length - 1]
  if (!record) return { kind: 'empty' }
  const rest = history.slice(0, -1)
  const station = arrange.stations.find((s) => s.id === record.stationId)
  if (station && sameSpot(station, record.to)) return { kind: 'move', record, rest }
  return {
    kind: 'stale',
    record,
    rest,
    note: `${record.name} has been moved since, so that move can't be undone.`,
  }
}

/**
 * `history` without the move the sim just refused (it never happened, so there's nothing to
 * undo): the newest record, if it's that move; otherwise `history` as it was.
 */
export function withoutRefused(
  history: readonly ArrangeRecord[],
  refused: { stationId: string } & ArrangeSpot
): readonly ArrangeRecord[] {
  const last = history[history.length - 1]
  return last && last.stationId === refused.stationId && sameSpot(last.to, refused)
    ? history.slice(0, -1)
    : history
}
