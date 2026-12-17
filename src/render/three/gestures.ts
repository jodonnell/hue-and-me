import {
  CONFIG,
  canChange,
  canHolder,
  findFocus,
  interactionPoint,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type PlayerId,
  type Station,
} from '@/src/sim'
import { createOnceKeys, createStateFollower } from '../effects'
import { slotSpot, type WorldSpot } from '../scene'
import { BODY, NOD_MS, REACH, type PoseName } from './acting'

/*
 * The players' short one-shot moves, worked out from the change between two states drawn, as the
 * one-shot effects are (`effects.ts`), so both screens show them for the same things: a reach to
 * where a can, a group of cans, a case or a cartridge was picked up or put down (a station's slot,
 * the can supply, a shelf, the bin, or a customer it was handed to), and a nod as an order is
 * revealed. The sim has already moved things by then: the reach is only a follow-through, from
 * the spot back to the body. Pure, no three.js.
 */

export type GestureKind = 'pickUp' | 'putDown' | 'nod'

export interface Gesture {
  kind: GestureKind
  playerId: PlayerId
  /**
   * Where: what was picked up or put down (its foot, as a can stands), or the head of the customer
   * whose order was revealed. Tiles, and world pixels up.
   */
  spot: WorldSpot
  /** A nod's register, if the player stands at one. */
  stationId: string | null
  /** For one that happens once (an order revealed). */
  key?: string
}

/** How high a customer takes what they're given (world pixels): about where it's held. */
const HANDED_AT = 36

/** What each player picked up, put down or nodded at, from `prev` to `next`: one each at most. */
export function gestureEvents(
  prev: GameState,
  next: GameState,
  config: Config = CONFIG
): Gesture[] {
  if (prev === next || next.tick <= prev.tick || prev.day.number !== next.day.number) return []
  const gestures: Gesture[] = []
  const stations = new Map(next.layout.stations.map((s) => [s.id, s]))
  const add = (kind: GestureKind, playerId: PlayerId, spot: WorldSpot | null) => {
    if (!spot || gestures.some((g) => g.playerId === playerId)) return
    gestures.push({ kind, playerId, spot, stationId: null })
  }
  const inSlot = (location: CanLocation) => {
    const station = location.kind === 'slot' && stations.get(location.stationId)
    return station && location.kind === 'slot' ? slotSpot(station, location.slot) : null
  }

  if (prev.cans !== next.cans) {
    const before = new Map(prev.cans.map((c) => [c.id, c]))
    const now = new Set<string>()
    /** Pickup area slots handed over from, each by one player. */
    const handedOver = new Set<string>()
    for (const can of next.cans) {
      now.add(can.id)
      const old = before.get(can.id)
      const { pickedUpBy, putDownBy } = canChange(old, can, config)
      // Off a station, or new from the can supply.
      if (pickedUpBy) {
        add('pickUp', pickedUpBy, old ? inSlot(old.location) : focusSpot(prev, pickedUpBy, config))
      }
      if (putDownBy) add('putDown', putDownBy, inSlot(can.location))
    }
    for (const old of prev.cans) {
      if (now.has(old.id)) continue
      // Gone: handed to a customer, or thrown away.
      const holder = canHolder(old)
      if (holder) {
        add('putDown', holder, focusSpot(prev, holder, config))
        continue
      }
      // Handed over across the desk, from the pickup area, by one of those at it: the first in the
      // players' order, so both screens agree (nothing says whose hands did it, if both could have).
      if (old.location.kind !== 'slot') continue
      const { stationId, slot } = old.location
      const place = `${stationId}/${slot}`
      if (handedOver.has(place)) continue
      handedOver.add(place)
      const giver = prev.players.find((player) => {
        const focus = findFocus(prev, player.id, config)
        return focus?.action === 'handOver' && focus.stationId === stationId && focus.slot === slot
      })
      if (!giver) continue
      const order = old.assignment?.order
      const taker = prev.customers.find((c) => order !== undefined && c.orderNumber === order)
      add(
        'putDown',
        giver.id,
        taker ? customerSpot(taker, HANDED_AT, config) : inSlot(old.location)
      )
    }
  }

  // Cases and cartridges, taken off a shelf, unloaded, fitted or put back.
  if (prev.players !== next.players) {
    for (const player of next.players) {
      const old = prev.players.find((p) => p.id === player.id)
      if (!old || old.carrying === player.carrying) continue
      add(player.carrying ? 'pickUp' : 'putDown', player.id, focusSpot(prev, player.id, config))
    }
  }

  if (prev.customers !== next.customers) {
    for (const old of prev.customers) {
      const taker = old.phase === 'ordering' ? old.ordering?.playerId : undefined
      const customer = taker && next.customers.find((c) => c.id === old.id)
      if (!taker || !customer || customer.phase === 'ordering' || customer.orderNumber === null) {
        continue
      }
      const player = prev.players.find((p) => p.id === taker)
      // (A nod comes after any reach in the same change: the order's the news.)
      const index = gestures.findIndex((g) => g.playerId === taker)
      if (index >= 0) gestures.splice(index, 1)
      gestures.push({
        kind: 'nod',
        playerId: taker,
        // Where they stood to order.
        spot: customerSpot(old, BODY.headZ, config),
        stationId: player ? (registerAt(prev, player, config)?.id ?? null) : null,
        key: `nod:${customer.id}`,
      })
    }
  }
  return gestures
}

/** A customer's middle, `z` world pixels up. */
function customerSpot(customer: Readonly<Customer>, z: number, config: Config): WorldSpot {
  return { x: customer.x / config.positionScale, y: customer.y / config.positionScale, z }
}

/** What `playerId` had in focus in `state`, which the sim acted on the next tick. */
function focusSpot(state: GameState, playerId: PlayerId, config: Config): WorldSpot | null {
  const focus = findFocus(state, playerId, config)
  if (!focus) return null
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  if (station) return slotSpot(station, focus.slot)
  const customer = state.customers.find((c) => c.id === focus.stationId)
  return customer ? customerSpot(customer, HANDED_AT, config) : null
}

/** The register `player` stands at, if any. */
export function registerAt(
  state: GameState,
  player: { x: number; y: number },
  config: Config = CONFIG
): Station | null {
  let found: Station | null = null
  let nearest = config.interactionReach
  for (const station of state.layout.stations) {
    if (station.type !== 'register') continue
    const spot = interactionPoint(station, null, config)
    const away = Math.hypot(player.x - spot.x, player.y - spot.y)
    if (away > nearest) continue
    nearest = away
    found = station
  }
  return found
}

/** A gesture playing: what it is, and when it started (page time, ms). */
export interface ActiveGesture {
  gesture: Gesture
  startMs: number
}

export interface GestureTracker {
  /**
   * Feeds the state drawn this frame at page time `nowMs`; returns each player's gesture still
   * playing (the same map each call, updated in place).
   */
  update(state: GameState, nowMs: number): ReadonlyMap<PlayerId, Readonly<ActiveGesture>>
  /** Ends `playerId`'s gesture for good (`gestureCut`). */
  end(playerId: PlayerId): void
}

/**
 * Whether a gesture is over for good this frame, rather than paused: walking ends any, and so does
 * reduced motion; a reach ends with a tool in hand (`pose` is the one they're in), and a nod with
 * any other pose. Otherwise a player who stops again would take it up where its clock had got to,
 * from wherever they now stand.
 */
export function gestureCut(
  kind: GestureKind,
  { moving, still, pose }: { moving: boolean; still: boolean; pose: PoseName }
): boolean {
  if (moving || still) return true
  return kind === 'nod' ? pose !== 'nod' : pose === 'hammer'
}

/** How long a gesture of `kind` plays, in ms. */
export function gestureLength(kind: GestureKind): number {
  return kind === 'nod' ? NOD_MS : REACH.ms
}

/**
 * Keeps each player's latest gesture going, as `createEffectTracker` keeps effects: a long gap or an
 * older state is taken in silently, and an order revealed is nodded at once however the states come.
 */
export function createGestureTracker(config: Config = CONFIG): GestureTracker {
  const follow = createStateFollower()
  const once = createOnceKeys()
  const playing = new Map<PlayerId, ActiveGesture>()
  return {
    update(state, nowMs) {
      const before = follow(state)
      if (before) {
        for (const gesture of gestureEvents(before, state, config)) {
          if (gesture.key !== undefined && !once(gesture.key)) continue
          playing.set(gesture.playerId, { gesture, startMs: nowMs })
        }
      }
      for (const [id, { gesture, startMs }] of playing) {
        if (nowMs - startMs >= gestureLength(gesture.kind)) playing.delete(id)
      }
      return playing
    },
    end(playerId) {
      playing.delete(playerId)
    },
  }
}
