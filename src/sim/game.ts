import { CONFIG, type Config } from './config'
import { IDLE_INPUT, isPlayerPlacementFree, movePlayer, sanitizeInput } from './movement'
import { createRng } from './rng'
import { createStoreLayout } from './store'
import type { GameState, Player, PlayerId, TickInputs } from './types'

export const PLAYER_IDS: readonly PlayerId[] = ['p1', 'p2']

/** Centre of a tile, in position units. */
export function tileCenter(tile: number, config: Config = CONFIG): number {
  return tile * config.positionScale + Math.floor(config.positionScale / 2)
}

/** A new game in the starting store with both players at their spawn tiles, behind the desk. */
export function createGame(seed: number, config: Config = CONFIG): GameState {
  const layout = createStoreLayout(config.store)
  const players: Player[] = PLAYER_IDS.map((id, index) => {
    const spawn = config.store.spawns[index]
    if (!spawn) throw new Error(`Store has no spawn tile for player ${id}`)
    return {
      id,
      x: tileCenter(spawn.x, config),
      y: tileCenter(spawn.y, config),
      facingX: 0,
      facingY: 1,
      moving: false,
    }
  })
  players.forEach((p, index) => {
    if (!isPlayerPlacementFree(layout, p, players.slice(0, index), config)) {
      throw new Error(
        `Spawn tile for player ${p.id} is blocked: the player would overlap a wall, station or the other player`
      )
    }
  })
  return { tick: 0, rng: createRng(seed), layout, players }
}

/**
 * Runs one fixed simulation step and returns the new state; the input state is not modified.
 * Players move in array order, each seeing the others' latest positions. Every input is
 * validated here (see `sanitizeInput`), so untrusted guest input can be passed straight in; a
 * player without input stands still.
 */
export function tick(state: GameState, inputs: TickInputs, config: Config = CONFIG): GameState {
  // Anything other than a plain object (null, an array, a primitive) counts as no input.
  const valid = typeof inputs === 'object' && inputs !== null && !Array.isArray(inputs)
  let players = state.players
  for (const { id } of state.players) {
    const input = valid && Object.hasOwn(inputs, id) ? sanitizeInput(inputs[id]) : IDLE_INPUT
    const moved = movePlayer(state.layout, players, id, input, config)
    players = players.map((p) => (p.id === id ? moved : p))
  }
  return { ...state, tick: state.tick + 1, players }
}
