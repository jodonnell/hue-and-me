import type { Outcome } from './cans'
import { CONFIG, type Config } from './config'
import { dayStep, sameDayStep } from './days'
import {
  DIRECTIONS,
  isDirection,
  isMovableMachine,
  machineFootprint,
  placementProblem,
} from './equipment'
import { log } from './log'
import { cartMachines, projectedLayout } from './purchasing'
import { clearPlayersFromStations } from './storage'
import type { Direction, GameState, MachineMove, PlayerId, StoreLayout } from './types'

/*
 * Arranging the equipment between days (the Warehouse spec): grid-based placement in the open
 * area behind the front desk.
 *
 * When. At the same times as the shared cart: before opening (until the countdown starts) and at
 * the results, never during a day. A move carries the step it was made at (`MachineMove.step`)
 * and is ignored at any other, so a late click can't move a machine once the day has started.
 *
 * What. Either player moves or turns any machine they bought (`moveMachine`, a player command the
 * host checks): its footprint's top-left tile goes to a tile of the grid and it's worked from the
 * side given (turning is a move to the same tile with another side). The starting mixer, lid
 * station and shaker stay where they are, by the supplies. A machine moves with whatever is in
 * it: cans in a machine belong to its slots, wherever it stands, and its work carries on.
 *
 * Checks. The machine must fit where it goes (`placementProblem`: free equipment floor, its own
 * working spot, every station, the opening and the door still reachable, whatever shelf upgrades
 * come later), and the machines in the cart must still fit once it's there. A refused move
 * changes nothing and says why. A player standing where it goes steps aside. A move clears both
 * ready marks, like a cart change, so both players agree to the layout the day opens with.
 */

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

/** The layout with the move made, the same layout if it changes nothing, or why it can't be. */
function movedLayout(
  state: GameState,
  move: Readonly<MachineMove>,
  config: Config
): Outcome<StoreLayout> {
  const step = dayStep(state.day)
  if (!step) return refuse('Machines can only be moved before opening or at the results.')
  if (!sameDayStep(move.step, step)) return refuse('That move was made for an earlier step.')
  const station = state.layout.stations.find((s) => s.id === move.stationId)
  if (!station?.machine) return refuse('Unknown machine.')
  if (!isMovableMachine(station, config)) {
    return refuse('The starting machines stay by the supplies.')
  }
  const { x, y, facing } = move
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !isDirection(facing)) {
    return refuse('Invalid place.')
  }
  if (station.x === x && station.y === y && station.facing === facing) return ok(state.layout)
  const moved = { ...station, ...machineFootprint(station.machine, { x, y, facing }, config) }
  const others = { ...state.layout, stations: state.layout.stations.filter((s) => s !== station) }
  const problem = placementProblem(others, moved, config)
  if (problem) return refuse(problem)
  const layout = {
    ...state.layout,
    stations: state.layout.stations.map((s) => (s === station ? moved : s)),
  }
  const { cart } = state.day
  if (cartMachines(cart).length > 0 && projectedLayout({ layout }, cart, config).dropped.length) {
    return refuse('The machines in the cart would have no room.')
  }
  return ok(layout)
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
 * A player moves or turns a bought machine (see the top of the file). A move that changes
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
  log.info('Machine moved', {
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

/** A place a machine could be moved to, and why it can't (or `null` if it can). */
export interface MachineMoveOption {
  x: number
  y: number
  facing: Direction
  problem: string | null
}

/**
 * Every place in the given tiles (and every working side) the machine `stationId` could be moved
 * to now, with why each would be refused (`null` where it can go, and where it already is).
 * Empty for a machine that can't be moved or when it's no time to move one.
 */
export function machineMoveOptions(
  state: GameState,
  stationId: string,
  tiles: { x: number; y: number; width: number; height: number },
  config: Config = CONFIG
): MachineMoveOption[] {
  const step = dayStep(state.day)
  const station = state.layout.stations.find((s) => s.id === stationId)
  if (!step || !station || !isMovableMachine(station, config)) return []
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
