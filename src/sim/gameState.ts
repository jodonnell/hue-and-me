import type { Can, GameState, Player, PlayerId, Station } from './types'

/**
 * Small lookups and updates on a `GameState` shared by the rule files: find a can or player by
 * id, swap in a changed can, patch a player.
 */

/** The can with `id`, if there is one. */
export function findCan(state: Pick<GameState, 'cans'>, id: string): Can | undefined {
  return state.cans.find((c) => c.id === id)
}

/** `state` with the can of the same id replaced by `can`. */
export function replaceCan(state: GameState, can: Can): GameState {
  return { ...state, cans: state.cans.map((c) => (c.id === can.id ? can : c)) }
}

/** The player with `playerId`, if there is one. */
export function findPlayer(
  state: Pick<GameState, 'players'>,
  playerId: PlayerId
): Player | undefined {
  return state.players.find((p) => p.id === playerId)
}

/** `state` with `patch` applied to the player with `playerId` (no change if there's none). */
export function updatePlayer(
  state: GameState,
  playerId: PlayerId,
  patch: Partial<Player>
): GameState {
  return {
    ...state,
    players: state.players.map((p) => (p.id === playerId ? { ...p, ...patch } : p)),
  }
}

/** True if the player is holding a can (or a bundle of them). */
export function holdsCan(state: Pick<GameState, 'cans'>, playerId: PlayerId): boolean {
  return state.cans.some((c) => c.location.kind === 'player' && c.location.playerId === playerId)
}

/** The station a can sits in, if it's in a slot. */
export function stationOfCan(state: GameState, can: Readonly<Can>): Station | undefined {
  const { location } = can
  return location.kind === 'slot'
    ? state.layout.stations.find((s) => s.id === location.stationId)
    : undefined
}
