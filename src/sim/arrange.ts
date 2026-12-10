import { tileKey } from './grid'
import { ok, refuse, type Outcome } from './outcome'
import { CONFIG, type Config } from './config'
import { dayStep, sameDayStep } from './days'
import {
  DIRECTIONS,
  isDirection,
  isMovableStation,
  placementProblem,
  turnedFootprint,
} from './equipment'
import { stationLabel } from './stationNames'
import { log } from './log'
import { cartMachines, projectedLayout } from './purchasing'
import { clearPlayersFromStations } from './storage'
import { footprintTiles, reachableTiles } from './store'
import type { Direction, GameState, MachineMove, PlayerId, Station, StoreLayout } from './types'

/*
 * Arranging the store between days (the Warehouse spec's grid-based placement; 6.8: everything
 * inside, not just the machines bought).
 *
 * When. At the same times as the shared cart: before opening (until the countdown starts) and at
 * the results, never during a day. A move carries the step it was made at (`MachineMove.step`)
 * and is ignored at any other, so a late click can't move anything once the day has started.
 *
 * What. Either player moves or turns any station that isn't part of the front desk or the retail
 * aisles (`isMovableStation`, `CONFIG.arrange.fixedStations`): the machines (the starting mixer,
 * lid station and shaker too), the can supply and base station, the bin, worktables, supply racks, the
 * storage shelves and the warehouse's shelves and racks. A move is one player command the host
 * checks (`moveMachine`, the command's old name): the station's footprint's top-left tile goes to
 * a tile and it's worked from the side given (turning is a move to the same tile with another
 * side; a station keeps its length along its working side, `turnedFootprint`). A station moves
 * with whatever is in or on it: cans belong to its slots wherever it stands (a mixer keeps its
 * canisters), and work carries on. Undo is the same command back to where it was (the arrange
 * view keeps each player's own moves), so the host checks it like any other.
 *
 * Checks. The station must fit where it goes (`placementProblem`: free staff floor, never the
 * customer floor; its own working spot; every station, the opening and every door still reachable,
 * whatever shelf upgrades and expansions come later; nobody shut in where they stand), and the
 * machines in the cart must still fit once it's there. Nothing moves during the tutorial. A refused move changes nothing and says why. A player standing where it goes
 * steps aside. A move clears both ready marks, like a cart change, so both players agree to the
 * layout the day opens with.
 */

/** The layout with the move made, the same layout if it changes nothing, or why it can't be. */
function movedLayout(
  state: GameState,
  move: Readonly<MachineMove>,
  config: Config
): Outcome<StoreLayout> {
  if (state.tutorial) return refuse('Things can be moved once the tutorial is over.')
  const step = dayStep(state.day)
  if (!step) return refuse('Things can only be moved before opening or at the results.')
  if (!sameDayStep(move.step, step)) return refuse('That move was made for an earlier step.')
  const station = state.layout.stations.find((s) => s.id === move.stationId)
  if (!station) return refuse('Unknown station.')
  if (!isMovableStation(station, config)) {
    const name = stationLabel(station, config)
    return refuse(`${name.charAt(0).toUpperCase()}${name.slice(1)} stays where it is.`)
  }
  const { x, y, facing } = move
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !isDirection(facing)) {
    return refuse('Invalid place.')
  }
  if (station.x === x && station.y === y && station.facing === facing) return ok(state.layout)
  const moved = { ...station, ...turnedFootprint(station, { x, y, facing }) }
  const others = { ...state.layout, stations: state.layout.stations.filter((s) => s !== station) }
  const problem = placementProblem(others, moved, config)
  if (problem) return refuse(problem)
  const layout = {
    ...state.layout,
    stations: state.layout.stations.map((s) => (s === station ? moved : s)),
  }
  if (shutsSomeoneIn(state, layout, moved, config)) return refuse('It would shut someone in.')
  const { cart } = state.day
  if (cartMachines(cart).length > 0 && projectedLayout({ layout }, cart, config).dropped.length) {
    return refuse('The machines in the cart would have no room.')
  }
  return ok(layout)
}

/**
 * Whether a player who could walk out (to the spawns, so to everything else) couldn't once
 * `layout` is the store's: one left standing in a pocket the move closes off. A player standing
 * where the station now goes steps aside to a tile that can be walked to (`clearPlayersFromStations`).
 */
function shutsSomeoneIn(
  state: GameState,
  layout: StoreLayout,
  moved: Readonly<Station>,
  config: Config
): boolean {
  const scale = config.positionScale
  const tiles = state.players
    .map((p) => ({ x: Math.floor(p.x / scale), y: Math.floor(p.y / scale) }))
    .filter((t) => !footprintTiles(moved).some((f) => f.x === t.x && f.y === t.y))
  if (tiles.length === 0) return false
  const after = reachableTiles(layout, config)
  const cut = tiles.filter((t) => !after.has(tileKey(t)))
  if (cut.length === 0) return false
  // Someone already shut in (it can't happen, but never make it worse) doesn't stop a move.
  const before = reachableTiles(state.layout, config)
  return cut.some((t) => before.has(tileKey(t)))
}

/**
 * Why `move` would be refused now, or `null` if it would be made (for the arrange grid; the sim
 * checks again when the command arrives).
 */
export function moveMachineProblem(
  state: GameState,
  move: Readonly<MachineMove>,
  config: Config = CONFIG
): string | null {
  const moved = movedLayout(state, move, config)
  return moved.ok ? null : moved.reason
}

/**
 * A player moves or turns a station (see the top of the file). A move that changes
 * nothing changes nothing; one that's made clears both ready marks and moves anyone standing
 * where the machine now is to the nearest free tile.
 */
export function moveMachine(
  state: GameState,
  playerId: PlayerId,
  move: Readonly<MachineMove>,
  config: Config = CONFIG
): Outcome<GameState> {
  if (!state.players.some((p) => p.id === playerId)) return refuse('Unknown player.')
  const moved = movedLayout(state, move, config)
  if (!moved.ok) return moved
  const layout = moved.value
  if (layout === state.layout) return ok(state)
  log.info('Station moved', {
    playerId,
    stationId: move.stationId,
    x: move.x,
    y: move.y,
    facing: move.facing,
  })
  return ok(
    clearPlayersFromStations({ ...state, layout, day: { ...state.day, ready: [] } }, config)
  )
}

/** A place a station could be moved to, and why it can't (or `null` if it can). */
export interface MachineMoveOption {
  x: number
  y: number
  facing: Direction
  problem: string | null
}

/**
 * Why the station can't be put down at a place, from its move option (`machineMoveOptions`):
 * the option's own problem, or, for a place the options don't list (they're worked out for the
 * staff floor only), that it isn't on the staff floor.
 */
export function moveOptionProblem(option: Readonly<MachineMoveOption> | undefined): string | null {
  return option ? option.problem : 'Only on the staff floor: behind the desk or in the back rooms.'
}

/**
 * Every place in the given tiles (and every working side) the station `stationId` could be moved
 * to now, with why each would be refused (`null` where it can go, and where it already is).
 * Empty for a station that can't be moved or when it's no time to move one.
 */
export function machineMoveOptions(
  state: GameState,
  stationId: string,
  tiles: { x: number; y: number; width: number; height: number },
  config: Config = CONFIG
): MachineMoveOption[] {
  const step = dayStep(state.day)
  const station = state.layout.stations.find((s) => s.id === stationId)
  if (!step || !station || !isMovableStation(station, config)) return []
  const options: MachineMoveOption[] = []
  for (let y = tiles.y; y < tiles.y + tiles.height; y++) {
    for (let x = tiles.x; x < tiles.x + tiles.width; x++) {
      for (const facing of DIRECTIONS) {
        options.push({
          x,
          y,
          facing,
          problem: moveMachineProblem(state, { step, stationId, x, y, facing }, config),
        })
      }
    }
  }
  return options
}
