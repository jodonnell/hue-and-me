import type { Station, StoreDefinition } from './types'

/**
 * The starting store (Phase 2). One character per tile; see `TILE_LEGEND` in `store.ts`:
 * `#` wall, `W` locked warehouse door, `,` employee floor, `o` employee floor kept open for
 * equipment, `O` employee opening in the front counter, `.` customer floor, `q` customer queue,
 * `E` entrance. North (row 0) is the back wall; customers come in from the south.
 *
 * Stations stand on floor tiles and are solid. `facing` is the side players work from.
 */
const startingStore: StoreDefinition = {
  rows: [
    '##########W###',
    '#,,,,,,,,,,,,#',
    '#,,,,,,,,,,,,#',
    '#,,,,,,,ooo,,#',
    '#,,,,,,,ooo,,#',
    '#,,,,,,,,,,,,#',
    '#,,,,,,,,,,,O#',
    '#..q.........#',
    '#..q.........#',
    '#..q.........#',
    '#..q.........#',
    '#............#',
    '######EE######',
  ],
  stations: [
    // Back wall: supplies and production equipment, worked from the south.
    station({ id: 'white-base', type: 'baseSupply', x: 1, y: 1, facing: 'south' }),
    station({ id: 'sheen-supply', type: 'sheenSupply', x: 2, y: 1, facing: 'south' }),
    station({ id: 'mixer-1', type: 'mixer', x: 4, y: 1, facing: 'south', slots: 1 }),
    station({ id: 'lid-station-1', type: 'lidStation', x: 5, y: 1, facing: 'south', slots: 1 }),
    station({ id: 'shaker-1', type: 'shaker', x: 7, y: 1, facing: 'south', slots: 1 }),
    station({ id: 'shelf-1', type: 'shelf', x: 8, y: 1, width: 2, facing: 'south', slots: 2 }),
    station({ id: 'disposal-bin', type: 'disposalBin', x: 12, y: 1, facing: 'south' }),
    // Front desk, worked from the north (employee) side.
    station({
      id: 'pickup-area',
      type: 'pickupArea',
      x: 1,
      y: 6,
      width: 2,
      facing: 'north',
      customerFacing: 'south',
      slots: 3,
    }),
    station({
      id: 'register',
      type: 'register',
      x: 3,
      y: 6,
      facing: 'north',
      customerFacing: 'south',
    }),
    station({
      id: 'front-counter',
      type: 'frontCounter',
      x: 4,
      y: 6,
      width: 4,
      facing: 'north',
      slots: 4,
    }),
    station({
      id: 'front-desk-end',
      type: 'counter',
      x: 8,
      y: 6,
      width: 4,
      facing: 'north',
      interactive: false,
    }),
    // Decorative retail aisles on the customer side.
    station({
      id: 'brush-aisle',
      type: 'brushAisle',
      x: 6,
      y: 8,
      height: 2,
      facing: 'east',
      interactive: false,
    }),
    station({
      id: 'sample-aisle',
      type: 'sampleAisle',
      x: 9,
      y: 8,
      height: 2,
      facing: 'west',
      interactive: false,
    }),
  ],
  spawns: [
    { x: 5, y: 5 },
    { x: 7, y: 5 },
  ],
}

type StationSpec = Pick<Station, 'id' | 'type' | 'x' | 'y' | 'facing'> & Partial<Station>

/** A station with the common defaults: 1×1, interactive, no slots, not used by customers. */
function station(spec: StationSpec): Station {
  return {
    width: 1,
    height: 1,
    customerFacing: 'none',
    interactive: true,
    slots: 0,
    ...spec,
  }
}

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
  /**
   * Integer position units per tile. Positions are whole numbers of these units so movement is
   * exact on every machine. Should make `movementSpeed * positionScale / tickRate` a whole number.
   */
  positionScale: 1000,
  /** Half the width of a player's square collision box, in position units (0.6 tiles wide). */
  playerHalfSize: 300,
  /**
   * How far a player can reach to use a station, in position units: the distance from the
   * player's centre to a slot (or the station's middle) on the edge of the station's working side.
   */
  interactionReach: 1000,
  /** Time to confirm throwing a can away with a second interact at the disposal bin, in seconds. */
  disposalConfirmSeconds: 1.5,
  /** Longest player name, in characters (Unicode code points), after cleaning. */
  nameMaxLength: 16,
  /**
   * After a pause (a player's connection dropped), seconds counted down once both players are
   * back and ready, before the game carries on. 0 carries on at once.
   */
  resumeCountdownSeconds: 3,
  /** The starting store layout and spawn tiles. */
  store: startingStore,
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

/** Distance a player walks along one axis per tick, in position units (a whole number). */
export function movePerTick(config: Config = CONFIG): number {
  return Math.round((config.movementSpeed * config.positionScale) / config.tickRate)
}

/**
 * Per-axis distance per tick when walking diagonally, so diagonals are no faster than straight
 * lines (rounded to a whole number of position units).
 */
export function diagonalMovePerTick(config: Config = CONFIG): number {
  return Math.round(movePerTick(config) * Math.SQRT1_2)
}

/** Ticks a started disposal stays open for its confirming interact. */
export function disposalConfirmTicks(config: Config = CONFIG): number {
  return Math.max(1, Math.round(config.disposalConfirmSeconds * config.tickRate))
}
