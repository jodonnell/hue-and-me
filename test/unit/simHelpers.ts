import { emptyCanContents, startingStock } from '@/src/sim/cans'
import { startingUnlocks } from '@/src/sim/unlocks'
import { noUpgrades } from '@/src/sim/upgrades'
import { CONFIG, type Config } from '@/src/sim/config'
import { PLAYER_IDS, createGame } from '@/src/sim/game'
import { newDay } from '@/src/sim/days'
import { createRng } from '@/src/sim/rng'
import { createStoreLayout } from '@/src/sim/store'
import { emptyFront, fillFront } from '@/src/sim/restocking'
import type {
  Can,
  CanLocation,
  DayState,
  CanContents,
  GameState,
  Player,
  PlayerId,
  Station,
  TilePoint,
} from '@/src/sim/types'

/**
 * A config whose store is the given rows (and no expansions), with optional stations and spawns.
 */
export function configWithStore(
  rows: string[],
  { stations = [], spawns }: { stations?: Station[]; spawns?: TilePoint[] } = {}
): Config {
  return {
    ...CONFIG,
    // A made-up store has no warehouse door to build the warehouse behind (5.10).
    startingExpansions: 0,
    store: {
      rows,
      stations,
      spawns: spawns ?? [
        { x: 1, y: 1 },
        { x: 1, y: 1 },
      ],
    },
  }
}

/**
 * A game in the given store with players placed at exact positions (position units). Skips
 * createGame's spawn checks so tests can set up overlaps on purpose.
 */
export function gameWithPlayers(
  config: Config,
  positions: Record<PlayerId, { x: number; y: number }>
): GameState {
  const players: Player[] = PLAYER_IDS.map((id) => ({
    id,
    ...positions[id],
    facingX: 0,
    facingY: 1,
    moving: false,
    disposalConfirm: null,
    mixerLock: null,
    carrying: null,
  }))
  const layout = createStoreLayout(config.store)
  const unlocks = startingUnlocks(config)
  // The front full from the starting stock, as in a new game (5.10).
  const supplies = fillFront(startingStock(config), emptyFront(), layout, unlocks, config)
  return {
    tick: 0,
    rng: createRng(1),
    layout,
    players,
    cans: [],
    nextCanId: 1,
    stock: supplies.stock,
    front: supplies.front,
    unlocks,
    upgrades: noUpgrades(),
    customers: [],
    orders: [],
    nextCustomerId: 1,
    nextOrderNumber: 1,
    day: openDay(),
    cash: config.pricing.startingCash,
    creditOwed: 0,
    stats: {
      cansSold: 0,
      sales: 0,
      tips: 0,
      customersServed: 0,
      customersLost: 0,
      materialCost: 0,
      waste: 0,
      walkOutTips: 0,
      spentOnCans: 0,
      spentOnBase: 0,
      spentOnIngredients: 0,
      spentOnStorage: 0,
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
      perfectMixes: 0,
      mixBonuses: 0,
    },
    closing: { day: 0, storedValue: 0, workInProgress: 0 },
    moneyEvents: [],
    nextMoneyEventId: 1,
    colorsSold: [],
    tutorial: null,
  }
}

/**
 * A day with the store open for a long while and nobody due: what tests that aren't about days
 * play in (Task 2's open store).
 */
export function openDay(seed = 1): DayState {
  return { ...newDay(1, seed), phase: 'open', ticksLeft: 1_000_000 }
}

/** A new game (`createGame`) with the store open (see `openDay`), for tests of working play. */
export function openGame(seed: number, config: Config = CONFIG): GameState {
  return { ...createGame(seed, config), day: openDay(seed) }
}

/** A can with the given id and location: a new empty can unless `contents` say otherwise. */
export function testCan(
  id: string,
  location: CanLocation,
  contents: Partial<CanContents> = {}
): Can {
  return { id, ...emptyCanContents(), ...contents, location, assignment: null }
}

export function player(state: GameState, id: PlayerId): Player {
  const found = state.players.find((p) => p.id === id)
  if (!found) throw new Error(`missing ${id}`)
  return found
}

/** A plain station for test layouts. */
export function testStation(overrides: Partial<Station> & Pick<Station, 'x' | 'y'>): Station {
  return {
    id: `station-${overrides.x}-${overrides.y}`,
    type: 'mixer',
    width: 1,
    height: 1,
    facing: 'south',
    customerFacing: 'none',
    interactive: true,
    slots: 1,
    machine: null,
    ...overrides,
  }
}

/** True if the value is plain JSON data: no undefined, NaN, Infinity, -0, classes, Maps or Sets. */
export function isPlainJson(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0)
  if (Array.isArray(value)) return value.every(isPlainJson)
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return false
    return Object.values(value).every(isPlainJson)
  }
  return false
}

/**
 * The timeout for tests that play the game for whole days (bots, soaks, the stress fill, a
 * networked game run a tick at a time), instead of the default 5 s. Their time is all
 * simulation, thousands of ticks of the full sim: 0.1–0.7 s each alone, but the full suite keeps
 * every core busy, and on a machine also running other work (another test run, a build) a
 * CPU-bound test was measured running 20–30 times slower than alone. Nothing in them waits on
 * the clock: the time they need is the work they do.
 */
export const SIMULATION_TIMEOUT_MS = 30_000

/**
 * Test options for one such test: `it('…', SIMULATION, () => …)`. Only on the tests that
 * simulate; the quick tests beside them keep the default.
 */
export const SIMULATION = { timeout: SIMULATION_TIMEOUT_MS }
