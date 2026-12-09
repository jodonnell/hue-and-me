import {
  canBeHammered,
  canInSlot,
  carriedCan,
  finishShaking,
  hammerLid,
  inShaker,
  putLid,
  shakeCan,
  shakeTotal,
  shakingDone,
  startShaking,
} from './cans'
import type { Outcome } from './cans'
import { CONFIG, hammerTicks, shakeTicks, type Config } from './config'
import { handHammerTicks, isAutoLid, progressStep, sealTicks, shakerTicks } from './equipment'
import { log } from './log'
import { panelProblem, slotBusyReason } from './mixer'
import type { Can, CanContents, Focus, GameState, PlayerId, Station } from './types'

/*
 * The lid station and the shaker (Mixing spec steps 3 to 6).
 *
 * Lid station: it only takes a full can with a sheen (or one whose lid is already on but not yet
 * hammered shut). Putting the can down puts its loose lid on; holding interact hammers it, one tick of progress
 * for each tick it's held (`PlayerInput.hold`, sent every tick), so letting go, walking away or
 * the game pausing stops it at once and the progress stays with the can. Either player can carry
 * on. Two players hammering the same can in one tick still make one tick of progress.
 *
 * One press of interact puts the can down and lids it, and holding on hammers from the next tick
 * (see `tick`); a sealed can there is picked up with interact.
 *
 * Shaker: putting a sealed can in starts it; anything else is refused. It shakes on its own for
 * exactly `shakeTicks(config)` ticks, counted from the tick after the one it was put in, then
 * stays occupied (the can stays `shaking`, at full progress) until someone takes the can out,
 * which makes it finished. The can can't be taken out early.
 *
 * 8.1: the shaker also takes an open base (`base`) for its short base shake (`baseShakeSeconds`,
 * shortened in a faster shaker in proportion); taken out, the base is mixed and has its sheen.
 *
 * Bought machines (see `equipment.ts`) work the same way at their own pace: an express shaker
 * shakes a can in less time, a dual shaker holds two cans that each run on their own, and an
 * auto-lid hammer takes a can like a lid station, puts its loose lid on and hammers it shut by
 * itself (`advanceAutoLids`); nobody can take the can out (or hammer it) until it's sealed.
 */

/** States the shaker refuses as already shaken (`shaking` is only ever in a shaker). */
const SHAKEN_OR_SHAKING: ReadonlySet<Can['state']> = new Set([
  'shaking',
  'baseShaking',
  'finished',
  'ready',
  'stored',
])

/**
 * Why `can` may not go into a slot of `station`, in words a player can read, or `null` if it may.
 * Only the base station (8.1: a can whose base isn't mixed yet), the mixer (a mixed base, no
 * lid), the lid station and the shaker (sealed paint, or an open base) are choosy.
 */
export function placeProblem(
  station: Readonly<Station>,
  can: Readonly<CanContents>
): string | null {
  switch (station.type) {
    case 'mixer':
    case 'baseStation':
      return panelProblem(station, can)
    case 'lidStation':
      if (canBeHammered(can)) return null
      if (SHAKEN_OR_SHAKING.has(can.state) || can.state === 'sealed') return 'Already sealed.'
      return putLidProblem(can)
    case 'shaker': {
      if (can.state === 'sealed' || can.state === 'base') {
        const started = startShaking(can)
        return started.ok ? null : started.reason
      }
      if (SHAKEN_OR_SHAKING.has(can.state)) return 'Already shaken.'
      if (can.state === 'empty') return 'Prepare a base first.'
      if (can.state === 'baseMixed') return 'The base is already mixed.'
      return 'Seal the can first.'
    }
    default:
      return null
  }
}

function putLidProblem(can: Readonly<CanContents>): string | null {
  const lidded = putLid(can)
  return lidded.ok ? null : lidded.reason
}

/**
 * Why nobody but `playerId` may take the can out of this slot right now, or `null` if they may:
 * the mixer is pouring or the partner has its panel open, or the shaker hasn't finished.
 */
export function slotLockedReason(
  state: GameState,
  station: Readonly<Station>,
  slot: number,
  playerId: PlayerId,
  config: Config = CONFIG
): string | null {
  const busy = slotBusyReason(state, station.id, slot, playerId)
  if (busy) return busy
  if (isAutoLid(station, config)) {
    const can = canInSlot(state, station.id, slot)
    if (can && canBeHammered(can)) return 'The auto-lid hammer is sealing it.'
  }
  if (station.type === 'shaker') {
    const can = canInSlot(state, station.id, slot)
    if (can && inShaker(can) && !shakingDone(can, config)) return 'Still shaking.'
  }
  return null
}

/**
 * Why a player can't do anything at an `unavailable` slot focus (see `placeProblem` and
 * `slotLockedReason`), or `null`.
 */
export function slotUnavailableReason(
  state: GameState,
  station: Readonly<Station>,
  slot: number,
  playerId: PlayerId,
  config: Config = CONFIG
): string | null {
  const inSlot = canInSlot(state, station.id, slot)
  const holding = carriedCan(state, playerId)
  if (holding) {
    if (inSlot) return station.type === 'shaker' ? 'Shaker is busy.' : null
    return placeProblem(station, holding)
  }
  return inSlot ? slotLockedReason(state, station, slot, playerId, config) : null
}

/**
 * The interact action for the can in a lid station slot (empty-handed): hammer a loose lid, put
 * a lid on a can that has none (only a can restored from an older save sits there without one),
 * otherwise pick it up (a sealed can).
 */
export function lidAction(can: Readonly<Can>): 'putLid' | 'hammer' | 'pickUp' {
  if (canBeHammered(can)) return 'hammer'
  return putLid(can).ok ? 'putLid' : 'pickUp'
}

function replaceCan(state: GameState, can: Can): GameState {
  return { ...state, cans: state.cans.map((c) => (c.id === can.id ? can : c)) }
}

/** Puts a loose lid on the can in a lid station slot. */
export function lidCanAt(
  state: GameState,
  station: Readonly<Station>,
  slot: number
): Outcome<GameState> {
  if (station.type !== 'lidStation') return { ok: false, reason: 'No lid station here.' }
  const can = canInSlot(state, station.id, slot)
  if (!can) return { ok: false, reason: 'The lid station is empty.' }
  const result = putLid(can)
  return result.ok ? { ok: true, value: replaceCan(state, result.value) } : result
}

/**
 * Puts a can into a station slot, as interact's place action does after its checks: onto the lid
 * station, a can without a lid gets its loose lid; into the shaker, a sealed can starts shaking.
 * Refused if `placeProblem` objects. (Opening the mixer panel is up to the caller.)
 */
export function placeCanIn(
  state: GameState,
  can: Readonly<Can>,
  station: Readonly<Station>,
  slot: number
): Outcome<GameState> {
  const problem = placeProblem(station, can)
  if (problem) return { ok: false, reason: problem }
  let placed: Can = { ...can, location: { kind: 'slot', stationId: station.id, slot } }
  if (station.type === 'lidStation' && !canBeHammered(placed)) {
    const lidded = putLid(placed)
    if (!lidded.ok) return lidded
    placed = lidded.value
  }
  if (station.type === 'shaker') {
    const started = startShaking(placed)
    if (!started.ok) return started
    placed = started.value
    log.info('Shaker started', { canId: can.id, stationId: station.id, state: placed.state })
  }
  return { ok: true, value: replaceCan(state, placed) }
}

/**
 * Takes the can out of a station slot into a player's hands, as interact's pick-up action does after
 * its checks: out of the shaker, a shaken can is finished. Refused while `slotLockedReason` says
 * so.
 */
export function takeCanFrom(
  state: GameState,
  playerId: PlayerId,
  station: Readonly<Station>,
  slot: number,
  config: Config = CONFIG
): Outcome<GameState> {
  const can = canInSlot(state, station.id, slot)
  if (!can) return { ok: false, reason: 'The slot is empty.' }
  const locked = slotLockedReason(state, station, slot, playerId, config)
  if (locked) return { ok: false, reason: locked }
  let taken: Can = { ...can, location: { kind: 'player', playerId } }
  if (inShaker(can)) {
    const finished = finishShaking(taken, config)
    if (!finished.ok) return finished
    taken = finished.value
    log.info(can.state === 'baseShaking' ? 'Base mixed' : 'Can finished', {
      canId: can.id,
      playerId,
    })
  }
  return { ok: true, value: replaceCan(state, taken) }
}

/**
 * One tick of hammering. `hammering` lists, in player order, each player who held or pressed
 * interact this tick with the hammer focus they had at the start of the tick (`null` for the
 * others). Each is re-checked against the state now (an earlier command this tick may have
 * taken the can): the player's hands are empty and the same can still sits in that lid station
 * slot with its lid not yet hammered shut. A can gets at most one tick's progress per tick,
 * however many players hammer it (6.9: at the lid station's pace, `handHammerTicks`).
 */
export function advanceHammering(
  state: GameState,
  hammering: readonly { playerId: PlayerId; focus: Readonly<Focus> | null }[],
  config: Config = CONFIG
): GameState {
  let next = state
  const done = new Set<string>()
  for (const { playerId, focus } of hammering) {
    if (!focus || focus.action !== 'hammer' || focus.slot === null) continue
    const player = next.players.find((p) => p.id === playerId)
    if (!player || player.mixerLock || carriedCan(next, playerId)) continue
    const station = next.layout.stations.find((s) => s.id === focus.stationId)
    if (!station || station.type !== 'lidStation' || isAutoLid(station, config)) continue
    const can = canInSlot(next, station.id, focus.slot)
    if (!can || !canBeHammered(can) || done.has(can.id)) continue
    // 6.9: a lid station with the hammer upgrade hammers at its own (faster) pace.
    const step = progressStep(next.tick, hammerTicks(config), handHammerTicks(station, config))
    if (step < 1) continue
    const result = hammerLid(can, step, config)
    if (!result.ok) continue
    done.add(can.id)
    next = replaceCan(next, result.value)
    if (result.value.state === 'sealed') log.info('Lid sealed', { canId: can.id, playerId })
  }
  return next
}

/** The station a can sits in, if it's in a slot. */
function stationOfCan(state: GameState, can: Readonly<Can>): Station | undefined {
  const { location } = can
  return location.kind === 'slot'
    ? state.layout.stations.find((s) => s.id === location.stationId)
    : undefined
}

/**
 * Ticks a can takes in `station`, a shaker (8.1): its own run (`shakeTotal`: a base's short shake
 * or paint's full one) sped up (or slowed) in proportion with the machine's paint shake, so a
 * tuned-up or express shaker shortens both runs.
 */
export function shakerRunTicks(
  can: Readonly<Pick<CanContents, 'state'>>,
  station: Readonly<Station>,
  config: Config = CONFIG
): number {
  const total = shakeTotal(can, config)
  const standard = shakeTicks(config)
  if (!(standard > 0)) return total
  return Math.max(1, Math.round((total * shakerTicks(station, config)) / standard))
}

/**
 * Advances every shaker by one tick: each can that was already shaking when the tick began
 * (`before`) and isn't done yet is shaken on, by one tick in a standard shaker, or at its own
 * pace in a faster one (`progressStep`). A can put in during this tick starts counting on the
 * next one, so it's done exactly its shaker's time (`shakerTicks`) after it went in.
 */
export function advanceShakers(
  before: GameState,
  state: GameState,
  config: Config = CONFIG
): GameState {
  const running = new Set(
    before.cans
      .filter((c) => inShaker(c) && c.location.kind === 'slot' && !shakingDone(c, config))
      .map((c) => c.id)
  )
  if (running.size === 0) return state
  let changed = false
  const cans = state.cans.map((c) => {
    if (!running.has(c.id) || !inShaker(c) || c.location.kind !== 'slot') return c
    const station = stationOfCan(state, c)
    // Only a shaker shakes (a shaking can anywhere else is left as it is).
    if (station?.type !== 'shaker') return c
    const step = progressStep(
      before.tick,
      shakeTotal(c, config),
      shakerRunTicks(c, station, config)
    )
    if (step < 1) return c
    const result = shakeCan(c, step, config)
    if (!result.ok) return c
    changed = true
    if (shakingDone(result.value, config)) log.info('Shaker done', { canId: c.id })
    return result.value
  })
  return changed ? { ...state, cans } : state
}

/**
 * Advances every auto-lid hammer by one tick: each can with a loose lid that was already in one
 * when the tick began (`before`) is hammered on at the machine's pace (`progressStep`, so it's
 * sealed about `sealTicks` after it went in), with nobody holding interact.
 */
export function advanceAutoLids(
  before: GameState,
  state: GameState,
  config: Config = CONFIG
): GameState {
  const running = new Set(
    before.cans
      .filter((c) => {
        const station = stationOfCan(before, c)
        return station !== undefined && isAutoLid(station, config) && canBeHammered(c)
      })
      .map((c) => c.id)
  )
  if (running.size === 0) return state
  let changed = false
  const standard = hammerTicks(config)
  const cans = state.cans.map((c) => {
    if (!running.has(c.id) || !canBeHammered(c)) return c
    const station = stationOfCan(state, c)
    if (!station || !isAutoLid(station, config)) return c
    const step = progressStep(before.tick, standard, sealTicks(station, config))
    if (step < 1) return c
    const result = hammerLid(c, step, config)
    if (!result.ok) return c
    changed = true
    if (result.value.state === 'sealed') log.info('Lid sealed', { canId: c.id, by: station.id })
    return result.value
  })
  return changed ? { ...state, cans } : state
}
