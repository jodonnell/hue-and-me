import {
  INGREDIENT_IDS,
  paintTarget,
  type CatalogColor,
  type IngredientId,
  type Ounces,
} from '@/src/sim'

/*
 * The pigment mixer's cup on a prepared base (8.3), apart from the panel so it can be tested on
 * its own. The can comes to the mixer with its base in it (water and resin, half of a can of the
 * chosen amount); the pigments go on top, so their marks start where the base reaches.
 */

/**
 * Where each pigment of `pigments` should reach in the cup, poured in ingredient order on top of
 * the `base` already in it (hundredths of an ounce from the cup's bottom): a 4 oz can of Butter Up
 * on its 2 oz base marks White at 3.5 oz and Yellow at 4.
 */
export function pigmentMarks(
  base: number,
  pigments: Readonly<Ounces>
): { id: IngredientId; at: number }[] {
  const marks: { id: IngredientId; at: number }[] = []
  let level = Math.max(0, base)
  for (const id of INGREDIENT_IDS) {
    if (pigments[id] <= 0) continue
    level += pigments[id]
    marks.push({ id, at: level })
  }
  return marks
}

/**
 * The target to show first for a can with `base` in it: the first (they come ranked) whose
 * amount takes the base nearest to it (`paintTarget`'s water and resin), so a 2 oz base opens on
 * a 2 oz order rather than a full can. `null` with no targets.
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
