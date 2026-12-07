/**
 * Centralized game configuration.
 *
 * Every tunable number in the game (speeds, rates, prices, timers, recipes, capacities,
 * unlocks) lives here rather than inline, so balancing never means hunting through rules code.
 * Later chunks extend this object.
 */
const values = {
  /** Player walking speed, in tiles per second. */
  movementSpeed: 4,
  /** Fixed simulation steps per second, run by the host. */
  tickRate: 20,
  /** Snapshots per second the host sends to the guest. Must divide `tickRate` evenly. */
  snapshotRate: 20,
}

type DeepReadonly<T> = { readonly [K in keyof T]: DeepReadonly<T[K]> }

/** Shape of the game config. Read-only so rules code can't change balance at runtime. */
export type Config = DeepReadonly<typeof values>

export const CONFIG: Config = values

/** Length of one fixed simulation step, in milliseconds. */
export function tickDurationMs(config: Config = CONFIG): number {
  return 1000 / config.tickRate
}

/** Number of simulation ticks between two snapshots sent to the guest. */
export function ticksPerSnapshot(config: Config = CONFIG): number {
  return config.tickRate / config.snapshotRate
}
