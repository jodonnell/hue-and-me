import {
  CONFIG,
  findFocus,
  interactionPoint,
  isAutoLid,
  productionOpen,
  type Config,
  type GameState,
  type Player,
  type PlayerId,
  type Station,
} from '@/src/sim'
import { EFFECTS_CONFIG } from '../effects'

/*
 * What each player is busy with, worked out from sim state alone, so both screens agree. Pouring and
 * taking an order are written in the state. Hammering isn't: a can's `hammerTicks` rises, but nothing
 * says whose hands did it, so it's worked out from who could have struck: the sim goes by the focus
 * each player had the tick before.
 *
 * That needs both players and the can as they were at one moment. A guest draws itself now but the
 * rest a little ago, so blows are followed in the host's own states (`RenderFrame.hostState`), and
 * what's drawn only says whether the hammerer is still standing there to be shown at it.
 *
 * With two players in reach, it's whoever put the can down or was there alone before. Only the sim
 * could tell if the other one hammers instead: the state is the same either way. A screen that has
 * just joined missed all that and goes by who's nearer, so it may show the wrong one of the two, but
 * only until that lid is sealed. Pure, no three.js.
 */

export type Doing = 'nothing' | 'pouring' | 'hammering' | 'takingOrder'

export interface Work {
  doing: Doing
  /** The station it's done at, and the can it's done to, if any. */
  stationId: string | null
  canId: string | null
}

export interface WorkTracker {
  /**
   * Feeds the state drawn this frame, and the host's own that it's drawn from if that's another;
   * returns what each player is doing (the same objects each call, updated in place).
   */
  update(drawn: GameState, host?: GameState): ReadonlyMap<PlayerId, Readonly<Work>>
}

/** Hammering goes on for this many ticks after a blow, so a short gap doesn't stop the arm. */
export const HOLD_TICKS = 5

/** A can at a lid station worked by hand. */
interface Lid {
  stationId: string
  slot: number
  /** Who is hammering it, or is the likeliest to. */
  by: PlayerId | null
  /** The tick of the last blow. */
  struck: number
}

export function createWorkTracker(config: Config = CONFIG): WorkTracker {
  const works = new Map<PlayerId, Work>()
  const lids = new Map<string, Lid>()
  /** The host's state before this one. */
  let before: GameState | null = null

  function handStation(state: GameState, stationId: string): Station | null {
    const station = state.layout.stations.find((s) => s.id === stationId)
    return station?.type === 'lidStation' && !isAutoLid(station, config) ? station : null
  }

  /** Whose hammer it may have been, with `old` the state before the blow. */
  function credit(old: GameState, lid: Lid, station: Station): void {
    const there = old.players.filter((p) => {
      const focus = findFocus(old, p.id, config)
      return focus?.action === 'hammer' && focus.stationId === station.id && focus.slot === lid.slot
    })
    if (there.length === 1) {
      lid.by = there[0].id
      return
    }
    // It stays theirs while they're in reach, however near the other one comes.
    if (there.some((p) => p.id === lid.by)) return
    const spot = interactionPoint(station, lid.slot, config)
    const away = (p: Player) => Math.hypot(p.x - spot.x, p.y - spot.y)
    lid.by = null
    let nearest = Infinity
    for (const player of there) {
      if (away(player) >= nearest) continue
      nearest = away(player)
      lid.by = player.id
    }
  }

  /** Looks for blows between the host's last state and this one. */
  function follow(state: GameState): void {
    if (state === before) return
    const old = before
    before = state
    const ticks = old ? state.tick - old.tick : 0
    // A new game, a new day or a long gap (a hidden tab): start afresh.
    if (
      !old ||
      ticks < 0 ||
      ticks > EFFECTS_CONFIG.maxGapTicks ||
      old.day.number !== state.day.number
    ) {
      lids.clear()
      return
    }
    for (const id of lids.keys()) {
      const can = state.cans.find((c) => c.id === id)
      if (can?.location.kind !== 'slot') lids.delete(id)
    }
    for (const can of state.cans) {
      if (can.location.kind !== 'slot') continue
      const station = handStation(state, can.location.stationId)
      const was = station && old.cans.find((c) => c.id === can.id)
      if (!was) continue
      const { stationId, slot } = can.location
      const putDown = was.location.kind === 'player'
      if (!putDown && can.hammerTicks <= was.hammerTicks) continue
      let lid = lids.get(can.id)
      if (!lid) {
        lid = { stationId, slot, by: null, struck: -Infinity }
        lids.set(can.id, lid)
      }
      if (was.location.kind === 'player') {
        lid.by = was.location.playerId
      } else {
        credit(old, lid, station)
        lid.struck = state.tick
      }
    }
  }

  /** The register `player` is taking an order at, if they haven't walked off meanwhile. */
  function orderingAt(state: GameState, player: Player): Station | null {
    const theirs = state.customers.some(
      (c) => c.phase === 'ordering' && c.ordering?.playerId === player.id
    )
    if (!theirs) return null
    for (const station of state.layout.stations) {
      if (station.type !== 'register') continue
      const spot = interactionPoint(station, null, config)
      const away = Math.hypot(player.x - spot.x, player.y - spot.y)
      if (away <= config.interactionReach) return station
    }
    return null
  }

  function workOf(drawn: GameState, host: GameState, player: Player, work: Work): void {
    work.doing = 'nothing'
    work.stationId = work.canId = null
    // Walking wins over everything.
    if (!productionOpen(drawn) || player.moving) return
    if (player.mixerLock?.pouring) {
      work.doing = 'pouring'
      work.stationId = player.mixerLock.stationId
      work.canId = player.mixerLock.canId
      return
    }
    const register = orderingAt(drawn, player)
    if (register) {
      work.doing = 'takingOrder'
      work.stationId = register.id
      return
    }
    for (const [canId, lid] of lids) {
      if (lid.by !== player.id || host.tick - lid.struck > HOLD_TICKS) continue
      // Not if they've walked off, as drawn, with their last blows still on the way.
      const focus = findFocus(drawn, player.id, config)
      if (focus?.stationId !== lid.stationId || focus.slot !== lid.slot) continue
      work.doing = 'hammering'
      work.stationId = lid.stationId
      work.canId = canId
      return
    }
  }

  return {
    update(drawn, host = drawn) {
      follow(host)
      for (const id of works.keys()) if (!drawn.players.some((p) => p.id === id)) works.delete(id)
      for (const player of drawn.players) {
        let work = works.get(player.id)
        if (!work) works.set(player.id, (work = { doing: 'nothing', stationId: null, canId: null }))
        workOf(drawn, host, player, work)
      }
      return works
    },
  }
}
