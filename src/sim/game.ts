import { startingStock, startingUnlocks } from './cans'
import { CONFIG, type Config } from './config'
import {
  applyAction,
  expireDisposalConfirms,
  focusForCommand,
  isKeyCommand,
  seenFocusMatches,
} from './interaction'
import { log } from './log'
import { advancePours, applyMixerCommand, expireMixerLocks, movementInput } from './mixer'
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
      disposalConfirm: null,
      mixerLock: null,
    }
  })
  players.forEach((p, index) => {
    if (!isPlayerPlacementFree(layout, p, players.slice(0, index), config)) {
      throw new Error(
        `Spawn tile for player ${p.id} is blocked: the player would overlap a wall, station or the other player`
      )
    }
  })
  return {
    tick: 0,
    rng: createRng(seed),
    layout,
    players,
    cans: [],
    nextCanId: 1,
    stock: startingStock(config),
    unlocks: startingUnlocks(config),
    pours: [],
  }
}

/**
 * Runs one fixed simulation step and returns the new state; the input state is not modified.
 * Every input is validated here (see `sanitizeInput`), so untrusted guest input can be passed
 * straight in; a player without input stands still and does nothing.
 *
 * Order within a tick:
 * 1. Each player's focus for the key they pressed is found from the state as it was before the
 *    tick (what they saw). A command that carries the focus its player saw (`seenFocus`, sent by
 *    a networked guest) is dropped unless that still matches (see `seenFocusMatches`). Mixer
 *    panel commands have no focus: they act on the mixer the player is held at.
 * 2. Commands run one at a time in player order (p1, then p2), each re-checked against the state
 *    left by the one before, so two players can never take the same can.
 * 3. Players move in array order, each seeing the others' latest positions. A player at the
 *    mixer panel (after the commands) stays put.
 * 4. Mixers pour whatever is due at the new tick.
 * 5. Started disposals that can no longer be confirmed are dropped, and players whose mixer
 *    panel's can is gone are let go.
 */
export function tick(state: GameState, inputs: TickInputs, config: Config = CONFIG): GameState {
  // Anything other than a plain object (null, an array, a primitive) counts as no input.
  const valid = typeof inputs === 'object' && inputs !== null && !Array.isArray(inputs)
  const playerInputs = state.players.map(({ id }) =>
    valid && Object.hasOwn(inputs, id) ? sanitizeInput(inputs[id], config) : IDLE_INPUT
  )
  const focuses = state.players.map(({ id }, index) => {
    const action = playerInputs[index].action ?? 'none'
    return isKeyCommand(action) ? focusForCommand(state, id, action, config) : null
  })

  let next = state
  state.players.forEach(({ id }, index) => {
    const input = playerInputs[index]
    let action = input.action ?? 'none'
    if (action === 'none') return
    if (!isKeyCommand(action)) {
      next = applyMixerCommand(next, id, input, config)
      return
    }
    if (input.seenFocus !== undefined && !seenFocusMatches(input.seenFocus, focuses[index])) {
      log.debug('Command rejected', { playerId: id, action, reason: 'focus changed' })
      action = 'none'
    }
    next = applyAction(next, id, action, focuses[index], config, { sheen: input.sheen })
  })

  let players = next.players
  state.players.forEach(({ id }, index) => {
    const self = players.find((p) => p.id === id)
    if (!self) return
    const move = movementInput(self, playerInputs[index])
    const moved = movePlayer(next.layout, players, id, move, config)
    players = players.map((p) => (p.id === id ? moved : p))
  })
  const moved = advancePours({ ...next, tick: state.tick + 1, players }, config)
  return expireMixerLocks(expireDisposalConfirms(moved, config))
}
