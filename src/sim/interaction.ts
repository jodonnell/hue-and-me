import { takeEmptyCan } from './cans'
import { CONFIG, disposalConfirmTicks, type Config } from './config'
import { log } from './log'
import type {
  Can,
  CanLocation,
  Focus,
  FocusAction,
  GameState,
  Player,
  PlayerAction,
  PlayerId,
  Station,
} from './types'

/*
 * Cans, carrying and station interaction.
 *
 * Commands never name their target. The sim works out each player's focus, the nearest thing
 * within reach that the player can act on right now (`findFocus`), and a command acts on that
 * focus only. The renderer highlights the same focus and the HUD describes it, so the prompt and
 * the action never disagree, and a guest can't act on anything out of reach.
 *
 * Within a tick, every player's focus is worked out from the state they were looking at (the
 * state before the tick), then commands run one at a time in player order, each re-checked
 * against the cans as they are by then. So when two players grab the same can in the same tick,
 * the first gets it and the second's command is rejected.
 */

/** The command each focus action responds to. */
export const FOCUS_ACTION_COMMAND: Readonly<Record<FocusAction, Exclude<PlayerAction, 'none'>>> = {
  takeCan: 'interact',
  pickUp: 'pickUpPlace',
  place: 'pickUpPlace',
  dispose: 'interact',
  confirmDispose: 'interact',
}

/** Every focus action. */
export const FOCUS_ACTIONS = Object.keys(FOCUS_ACTION_COMMAND) as readonly FocusAction[]

/** True if two focuses name the same station, slot and action (`null` matches only `null`). */
export function sameFocus(a: Readonly<Focus> | null, b: Readonly<Focus> | null): boolean {
  if (a === null || b === null) return a === b
  return a.stationId === b.stationId && a.slot === b.slot && a.action === b.action
}

/**
 * True if a command made with `seen` in focus may act on `actual`, the sim's focus now: the same
 * focus, or one exception. A quick second interact at the disposal bin was pressed while the
 * player still saw `dispose` (the confirm hadn't come back from the host yet), but the host now
 * has `confirmDispose` at that same bin; that is exactly the double press the confirm asks for.
 */
export function seenFocusMatches(seen: Readonly<Focus> | null, actual: Readonly<Focus> | null) {
  if (sameFocus(seen, actual)) return true
  return (
    seen !== null &&
    actual !== null &&
    seen.action === 'dispose' &&
    actual.action === 'confirmDispose' &&
    seen.stationId === actual.stationId &&
    seen.slot === actual.slot
  )
}

/** The can a player is holding, if any. */
export function carriedCan(state: GameState, playerId: PlayerId): Can | undefined {
  return state.cans.find((c) => c.location.kind === 'player' && c.location.playerId === playerId)
}

/** The can in a station's slot, if any. */
export function canInSlot(state: GameState, stationId: string, slot: number): Can | undefined {
  return state.cans.find(
    (c) =>
      c.location.kind === 'slot' && c.location.stationId === stationId && c.location.slot === slot
  )
}

/**
 * Where a player reaches to use a slot (or, with `slot` null, the station itself): a point on the
 * edge of the station's working side, in position units. Slots are spread evenly along that edge,
 * slot 0 at the west (or north) end.
 */
export function interactionPoint(
  station: Readonly<Station>,
  slot: number | null,
  config: Config = CONFIG
): { x: number; y: number } {
  const scale = config.positionScale
  const count = slot === null ? 1 : Math.max(1, station.slots)
  const index = slot ?? 0
  const along = (start: number, length: number) =>
    start * scale + Math.floor(((2 * index + 1) * length * scale) / (2 * count))
  switch (station.facing) {
    case 'north':
      return { x: along(station.x, station.width), y: station.y * scale }
    case 'south':
      return { x: along(station.x, station.width), y: (station.y + station.height) * scale }
    case 'west':
      return { x: station.x * scale, y: along(station.y, station.height) }
    case 'east':
      return { x: (station.x + station.width) * scale, y: along(station.y, station.height) }
  }
}

/** True if the player stands on the station's working side (not behind or beside it). */
function onWorkingSide(station: Readonly<Station>, player: Readonly<Player>, config: Config) {
  const scale = config.positionScale
  switch (station.facing) {
    case 'north':
      return player.y < station.y * scale
    case 'south':
      return player.y > (station.y + station.height) * scale
    case 'west':
      return player.x < station.x * scale
    case 'east':
      return player.x > (station.x + station.width) * scale
  }
}

/** True if the player has started throwing `can` away at `station` and may still confirm. */
function disposalArmed(state: GameState, player: Readonly<Player>, can: Can, station: Station) {
  const confirm = player.disposalConfirm
  return (
    confirm !== null &&
    confirm.canId === can.id &&
    confirm.stationId === station.id &&
    state.tick <= confirm.untilTick
  )
}

/** What a player could do at a station right now, per slot (or `null` for the station itself). */
function actionsAt(
  state: GameState,
  player: Readonly<Player>,
  carried: Can | undefined,
  station: Station
): { slot: number | null; action: FocusAction }[] {
  if (station.slots > 0) {
    const result: { slot: number; action: FocusAction }[] = []
    for (let slot = 0; slot < station.slots; slot++) {
      const occupied = canInSlot(state, station.id, slot) !== undefined
      if (carried && !occupied) result.push({ slot, action: 'place' })
      if (!carried && occupied) result.push({ slot, action: 'pickUp' })
    }
    return result
  }
  // Out of empty cans there's nothing to do at the supply (no prompt), as for any idle station.
  if (station.type === 'canSupply' && !carried && state.stock.emptyCans > 0) {
    return [{ slot: null, action: 'takeCan' }]
  }
  if (station.type === 'disposalBin' && carried) {
    const action = disposalArmed(state, player, carried, station) ? 'confirmDispose' : 'dispose'
    return [{ slot: null, action }]
  }
  return []
}

/**
 * The player's focus: the nearest slot or station within `interactionReach` that they can act on
 * with what they're holding (an empty slot when carrying, an occupied one when not, the can
 * supply when empty-handed and it has cans, the disposal bin when carrying). The player must stand on the station's
 * working side. Ties go to the earlier station in the layout, then the lower slot. `null` if
 * there's nothing to do.
 */
export function findFocus(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): Focus | null {
  const player = state.players.find((p) => p.id === playerId)
  if (!player) return null
  const carried = carriedCan(state, playerId)
  const reachSquared = config.interactionReach * config.interactionReach
  let best: Focus | null = null
  let bestDistance = Infinity
  for (const station of state.layout.stations) {
    if (!station.interactive || !onWorkingSide(station, player, config)) continue
    for (const { slot, action } of actionsAt(state, player, carried, station)) {
      const point = interactionPoint(station, slot, config)
      const dx = point.x - player.x
      const dy = point.y - player.y
      const distance = dx * dx + dy * dy
      if (distance <= reachSquared && distance < bestDistance) {
        best = { stationId: station.id, slot, action }
        bestDistance = distance
      }
    }
  }
  return best
}

function reject(playerId: PlayerId, action: PlayerAction, reason: string): void {
  log.debug('Command rejected', { playerId, action, reason })
}

function moveCan(state: GameState, id: string, location: CanLocation): GameState {
  return { ...state, cans: state.cans.map((c) => (c.id === id ? { ...c, location } : c)) }
}

function setDisposalConfirm(
  state: GameState,
  playerId: PlayerId,
  disposalConfirm: Player['disposalConfirm']
): GameState {
  return {
    ...state,
    players: state.players.map((p) => (p.id === playerId ? { ...p, disposalConfirm } : p)),
  }
}

/**
 * Applies one player's command to `focus`, the focus that player had when the tick began, and
 * returns the new state (or `state` itself if the command is rejected). Everything is checked
 * against `state` as it is now, since an earlier command this tick may have changed it: the
 * command must match the focus's key, the player must (not) be holding a can, and a slot must
 * still be occupied (or empty).
 */
export function applyAction(
  state: GameState,
  playerId: PlayerId,
  action: PlayerAction,
  focus: Focus | null,
  config: Config = CONFIG
): GameState {
  if (action === 'none') return state
  if (!focus) {
    reject(playerId, action, 'nothing in reach')
    return state
  }
  if (FOCUS_ACTION_COMMAND[focus.action] !== action) {
    reject(playerId, action, `wrong key for ${focus.action}`)
    return state
  }
  const player = state.players.find((p) => p.id === playerId)
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  if (!player || !station) {
    reject(playerId, action, 'unknown player or station')
    return state
  }
  const carried = carriedCan(state, playerId)

  switch (focus.action) {
    case 'takeCan': {
      if (carried) {
        reject(playerId, action, 'hands full')
        return state
      }
      const taken = takeEmptyCan(state, { kind: 'player', playerId }, config)
      if (!taken.ok) {
        reject(playerId, action, taken.reason)
        return state
      }
      log.info('Can created', { playerId, canId: taken.value.can.id })
      return taken.value.state
    }
    case 'pickUp':
    case 'place': {
      const slot = focus.slot
      if (slot === null || !Number.isInteger(slot) || slot < 0 || slot >= station.slots) {
        reject(playerId, action, 'no such slot')
        return state
      }
      const inSlot = canInSlot(state, station.id, slot)
      if (focus.action === 'pickUp') {
        if (carried || !inSlot) {
          reject(playerId, action, carried ? 'hands full' : 'slot is empty')
          return state
        }
        return moveCan(state, inSlot.id, { kind: 'player', playerId })
      }
      if (!carried || inSlot) {
        reject(playerId, action, carried ? 'slot is taken' : 'nothing to place')
        return state
      }
      return moveCan(state, carried.id, { kind: 'slot', stationId: station.id, slot })
    }
    case 'dispose':
    case 'confirmDispose': {
      if (!carried) {
        reject(playerId, action, 'nothing to throw away')
        return state
      }
      if (disposalArmed(state, player, carried, station)) {
        log.info('Can thrown away', { playerId, canId: carried.id })
        const without = { ...state, cans: state.cans.filter((c) => c.id !== carried.id) }
        return setDisposalConfirm(without, playerId, null)
      }
      return setDisposalConfirm(state, playerId, {
        canId: carried.id,
        stationId: station.id,
        untilTick: state.tick + disposalConfirmTicks(config),
      })
    }
  }
}

/**
 * Drops started disposals that can no longer be confirmed: the window ran out (`state.tick` is
 * the tick about to run), the player no longer holds that can, or the bin is out of focus.
 */
export function expireDisposalConfirms(state: GameState, config: Config = CONFIG): GameState {
  if (state.players.every((p) => p.disposalConfirm === null)) return state
  const players = state.players.map((p) => {
    const confirm = p.disposalConfirm
    if (!confirm) return p
    const stillValid =
      state.tick <= confirm.untilTick &&
      carriedCan(state, p.id)?.id === confirm.canId &&
      findFocus(state, p.id, config)?.stationId === confirm.stationId
    return stillValid ? p : { ...p, disposalConfirm: null }
  })
  return { ...state, players }
}
