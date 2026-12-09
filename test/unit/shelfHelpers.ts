import {
  CONFIG,
  SHELF_PURCHASES,
  startingShelves,
  withShelfPurchase,
  type BuiltShelf,
  type Config,
} from '@/src/sim'

/** Every shelf unit built with the most slots. */
export function fullShelves(config: Config = CONFIG): BuiltShelf[] {
  return config.storage.shelves.map((u) => ({ id: u.id, slots: config.storage.upgradedSlots }))
}

/**
 * The shelf after each purchase, from the starting one: every front shelf, then every warehouse
 * shelf, then every upgrade (with the warehouse).
 */
export function shelfStages(config: Config = CONFIG): BuiltShelf[][] {
  const stages = [startingShelves(config)]
  for (const purchase of [...SHELF_PURCHASES]) {
    for (;;) {
      const next = withShelfPurchase(stages[stages.length - 1], purchase, config)
      if (!next.ok) break
      stages.push(next.shelves)
    }
  }
  return stages
}

/** Some of `shelfStages` (every fourth and the last), for checks that are slow per stage. */
export function sampleShelfStages(config: Config = CONFIG): BuiltShelf[][] {
  const stages = shelfStages(config)
  return stages.filter((_, i) => i % 4 === 0 || i === stages.length - 1)
}

/** Total slots of a shelf. */
export function slotsOf(shelves: readonly BuiltShelf[]): number {
  return shelves.reduce((sum, s) => sum + s.slots, 0)
}
