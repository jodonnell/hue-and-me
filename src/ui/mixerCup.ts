import { paintTarget, type CatalogColor } from '@/src/sim'

/*
 * The pigment mixer's cup on a prepared base (8.3), apart from the panel so it can be tested on
 * its own. The can comes to the mixer with its base in it (water and resin, half of a can of the
 * chosen amount); the pigments go on top.
 */

/**
 * The target to show first for a can with `base` in it: the first (they come ranked) whose
 * amount takes the base nearest to it (`paintTarget`'s water and resin), so a 2 oz base opens on
 * a 4 oz order rather than a full can. `null` with no targets.
 */
export function nearestBaseTarget<T extends { color: Readonly<CatalogColor>; amount: number }>(
  targets: readonly T[],
  base: number
): T | null {
  const off = (target: T) => {
    const wanted = paintTarget(target.color, target.amount)
    return Math.abs(wanted.water + wanted.resin - base)
  }
  let best: T | null = targets[0] ?? null
  let gap = best ? off(best) : Infinity
  for (const target of targets) {
    if (off(target) < gap) {
      best = target
      gap = off(target)
    }
  }
  return best
}
