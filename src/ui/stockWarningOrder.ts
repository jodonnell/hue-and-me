import type { FrontWarning, StockWarning } from '@/src/sim'

/*
 * The order the bottom-right stock warnings are shown in (see `StockWarnings.tsx`).
 */

/** Canister warnings of one ingredient on several mixers as one (the worst, with the count). */
function groupFront(
  warnings: readonly FrontWarning[]
): { warning: FrontWarning; mixers: number }[] {
  const groups: { warning: FrontWarning; mixers: number }[] = []
  for (const w of warnings) {
    const same = groups.find((g) => g.warning.product === w.product)
    if (!same) groups.push({ warning: w, mixers: 1 })
    else {
      same.mixers++
      if (w.level === 'out') same.warning = w
    }
  }
  return groups
}

export type StockWarningEntry =
  | { kind: 'front'; warning: FrontWarning; mixers: number }
  | { kind: 'stored'; warning: StockWarning }

/**
 * The warnings in the order shown: out before low, the front before the warehouse at the same
 * level; a warehouse warning left out when the front one already says to buy more.
 */
export function stockWarningOrder(
  warnings: readonly StockWarning[],
  front: readonly FrontWarning[]
): StockWarningEntry[] {
  const fronts = groupFront(front)
  // "Buy more" up front already says the warehouse has none (its Ping moves to that line).
  const told = new Set(
    fronts.filter((g) => g.warning.inWarehouse <= 0).map((g) => g.warning.product)
  )
  const entries: StockWarningEntry[] = [
    ...fronts.map((g): StockWarningEntry => ({ kind: 'front', ...g })),
    ...warnings
      .filter((w) => !told.has(w.product))
      .map((warning): StockWarningEntry => ({ kind: 'stored', warning })),
  ]
  const rank = (e: StockWarningEntry) => (e.warning.level === 'out' ? 0 : 1)
  // Stable: the front stays ahead of the warehouse at the same level.
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
    .map(({ e }) => e)
}
