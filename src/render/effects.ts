import {
  activePours,
  CONFIG,
  canChange,
  isAutoLid,
  productionOpen,
  type Config,
  type GameState,
  type PourId,
} from '@/src/sim'
import {
  ART_HEIGHTS,
  BASE_TANK_TOP,
  MIXER_CANISTER_TOP,
  baseTankSpots,
  mixerCanisterSpots,
} from './artHeights'
import { BASE_INGREDIENTS } from './baseLook'
import { hammerBlows } from './machineIcons'
import { slotSpot, type WorldSpot } from './scene'

/*
 * Visual effects (the Audio spec's "paint drips, can bounce, hammer particles, shaker vibration,
 * floating revenue, completion checkmarks"), worked out from sim state alone so both players see
 * them for the same things and they can be tested without PixiJS:
 * - one-shot effects come from the change between two successive states (`effectEvents`, using
 *   the sim's `canChange`, the same events the sounds use): a can bouncing as it's put down,
 *   sparks at each hammer blow, a checkmark when a lid is hammered shut (and the lid dropping
 *   flush, `shut`), a can finishes shaking or a customer leaves served;
 * - lasting effects are read from one state (`pourStreams`): paint arcing from the ingredient's
 *   canister into the can while a mixer pours.
 * The shaker's vibration and the floating amounts are drawn by `machineGauges` and `gameView`.
 * `effectViews.ts` draws the sparks and checkmarks, `three/store3d.ts` the rest; with reduced motion only still, fading marks remain.
 */

/** Timings and sizes of the effects (rendering only). Durations in ms, sizes in world pixels. */
export const EFFECTS_CONFIG = {
  /** A state more than this many ticks after the last is taken in silently (as the sounds). */
  maxGapTicks: 40,
  /** One-shot events remembered (so a guest's re-sent state never replays one). */
  rememberedKeys: 512,
  /** At most this many effects at once: older ones make way (the pool's size). */
  maxActive: 48,
  bounce: { durationMs: 320, height: 12, squash: 0.14 },
  sparks: { durationMs: 380, count: 8, speed: 0.3, gravity: 0.0012, size: 7 },
  check: { durationMs: 1100, popMs: 220, rise: 14, radius: 15, fadeFrom: 0.65 },
  /**
   * A lid hammered shut (characters 4.1): it drops flush over `dropMs`, rebounds a hair over
   * `settleMs`, and a glint runs once round the rim over `glintMs`, from when it lands.
   */
  shut: { dropMs: 70, settleMs: 110, rebound: 0.8, glintMs: 520, durationMs: 70 + 520 },
  /** How high poured paint arcs over its higher end (world pixels), from canister to can. */
  pourArc: 22,
  /** Where checkmarks stand, beside what finished (screen pixels right, world pixels up). */
  checkSide: 58,
  checkAboveCan: -4,
  checkAboveCustomer: ART_HEIGHTS.customerBadge + 16,
} as const

export type EffectKind = 'bounce' | 'sparks' | 'check' | 'shut'

/** A one-shot effect, fired by a change between two states. */
export interface EffectEvent {
  kind: EffectKind
  /**
   * For events that happen once (a lid sealed, a can shaken, a customer served): shown at most
   * once however the states arrive. Repeatable ones (a blow, a can put down) have none.
   */
  key?: string
  /** Where it happens: tiles, and world pixels above the floor. */
  spot: WorldSpot
  /** The can it belongs to (a bounce moves that can). */
  canId?: string
}

/** What one change makes, from `prev` to `next`; nothing without a previous state or across days. */
export function effectEvents(
  prev: GameState | null,
  next: GameState,
  config: Config = CONFIG
): EffectEvent[] {
  if (!prev || prev === next || next.tick <= prev.tick) return []
  if (prev.day.number !== next.day.number) return []
  const events: EffectEvent[] = []
  const stations = new Map(next.layout.stations.map((s) => [s.id, s]))

  if (prev.cans !== next.cans) {
    const oldCans = new Map(prev.cans.map((c) => [c.id, c]))
    for (const can of next.cans) {
      const old = oldCans.get(can.id)
      if (!old || can.location.kind !== 'slot') continue
      const station = stations.get(can.location.stationId)
      if (!station) continue
      const spot = slotSpot(station, can.location.slot)
      const above = (z: number): WorldSpot => ({ ...spot, z: spot.z + z })
      const change = canChange(old, can, config)
      if (change.putDownBy) events.push({ kind: 'bounce', spot, canId: can.id })
      if (change.sealed) {
        events.push({
          kind: 'check',
          key: `sealed:${can.id}`,
          spot: above(ART_HEIGHTS.can + EFFECTS_CONFIG.checkAboveCan),
          canId: can.id,
        })
        // The lid going on with the last blow, by hand or by the auto-lid hammer.
        events.push({
          kind: 'shut',
          key: `shut:${can.id}`,
          spot: above(ART_HEIGHTS.can),
          canId: can.id,
        })
      } else if (
        !isAutoLid(station, config) &&
        hammerBlows(can.hammerTicks, config) > hammerBlows(old.hammerTicks, config)
      ) {
        events.push({ kind: 'sparks', spot: above(ART_HEIGHTS.can), canId: can.id })
      }
      if (change.shaken) {
        events.push({
          kind: 'check',
          key: `shaken:${can.id}`,
          spot: above(ART_HEIGHTS.can + EFFECTS_CONFIG.checkAboveCan),
          canId: can.id,
        })
      }
    }
  }

  if (prev.customers !== next.customers) {
    const before = new Map(prev.customers.map((c) => [c.id, c]))
    for (const customer of next.customers) {
      const old = before.get(customer.id)
      if (!old || old.phase === 'leaving') continue
      if (customer.phase !== 'leaving' || customer.exit !== 'happy') continue
      events.push({
        kind: 'check',
        key: `served:${customer.id}`,
        spot: {
          x: customer.x / config.positionScale,
          y: customer.y / config.positionScale,
          z: EFFECTS_CONFIG.checkAboveCustomer,
        },
      })
    }
  }
  return events
}

/** An effect playing: its event and when it started (page time, ms). */
export interface ActiveEffect {
  event: EffectEvent
  startMs: number
}

export interface EffectTracker {
  /**
   * Feeds the state drawn this frame at page time `nowMs`; returns the effects still playing
   * (the same array each call, updated in place).
   */
  update(state: GameState, nowMs: number): readonly ActiveEffect[]
}

const DURATIONS: Record<EffectKind, number> = {
  bounce: EFFECTS_CONFIG.bounce.durationMs,
  sparks: EFFECTS_CONFIG.sparks.durationMs,
  check: EFFECTS_CONFIG.check.durationMs,
  shut: EFFECTS_CONFIG.shut.durationMs,
}

/** How long an effect of `kind` plays, in ms. */
export function effectDuration(kind: EffectKind): number {
  return DURATIONS[kind]
}

/**
 * Keeps the one-shot effects going: diffs each new state against the last, never replays a keyed
 * event, takes a long gap (a hidden tab, a reconnect) or a state older than the last in silently,
 * starts each new effect at `nowMs` and drops finished ones. A new bounce of a can replaces its
 * last one. At most `EFFECTS_CONFIG.maxActive` play at once (the oldest make way).
 */
export function createEffectTracker(config: Config = CONFIG): EffectTracker {
  const follow = createStateFollower()
  const once = createOnceKeys()
  const active: ActiveEffect[] = []

  return {
    update(state, nowMs) {
      const before = follow(state)
      if (before) {
        for (const event of effectEvents(before, state, config)) {
          if (event.key !== undefined && !once(event.key)) continue
          if (event.kind === 'bounce') {
            const index = active.findIndex(
              (a) => a.event.kind === 'bounce' && a.event.canId === event.canId
            )
            if (index >= 0) active.splice(index, 1)
          }
          if (active.length >= EFFECTS_CONFIG.maxActive) active.shift()
          active.push({ event, startMs: nowMs })
        }
      }
      let write = 0
      for (let read = 0; read < active.length; read++) {
        const effect = active[read]
        if (nowMs - effect.startMs < DURATIONS[effect.event.kind]) active[write++] = effect
      }
      active.length = write
      return active
    },
  }
}

/**
 * Follows the states drawn, one a frame, for one-shot things worked out from the change between
 * two: returns the state to compare `state` with, or `null` if there's nothing new to show. That's
 * the same state again, the first, one older than the last (a guest's different source, which is
 * passed over unless it's far back: a new game) or one after a long gap (a hidden tab, a
 * reconnect), which is taken in silently.
 */
export function createStateFollower(): (state: GameState) => GameState | null {
  let last: GameState | null = null
  return (state) => {
    if (state === last) return null
    const before = last
    // A state far ahead becomes the new baseline; one older than the last is ignored unless it's
    // far back.
    if (!last || state.tick > last.tick || state.tick < last.tick - EFFECTS_CONFIG.maxGapTicks) {
      last = state
    }
    const ticks = before ? state.tick - before.tick : 0
    return before && ticks > 0 && ticks <= EFFECTS_CONFIG.maxGapTicks ? before : null
  }
}

/**
 * Remembers the keys of things that happen once (a lid sealed, an order revealed): `true` the first
 * time a key comes, `false` after, so a guest's re-sent state never replays one. Only the latest
 * `EFFECTS_CONFIG.rememberedKeys` are kept.
 */
export function createOnceKeys(): (key: string) => boolean {
  const seen = new Set<string>()
  return (key) => {
    if (seen.has(key)) return false
    seen.add(key)
    if (seen.size > EFFECTS_CONFIG.rememberedKeys) {
      const oldest = seen.values().next().value
      if (oldest !== undefined) seen.delete(oldest)
    }
    return true
  }
}

/** Paint running from a mixer into its can: where, and the color of the ingredient pouring. */
export interface PourStream {
  stationId: string
  /** The top of the canister the ingredient pours from. */
  from: WorldSpot
  /** The top of the can it pours into. */
  to: WorldSpot
  /** A pigment, or (8.2) the base station's water or resin. */
  ingredient: PourId
  color: number
  /** How fast it pours (5.11): the share of the mixer's full rate, above 0 and up to 1. */
  flow: number
}

/**
 * The mixers pouring right now: a canister's key held at the panel on the last tick (5.4), only
 * while production runs; 8.2: the base station's water or resin too.
 */
export function pourStreams(state: GameState, config: Config = CONFIG): PourStream[] {
  const pours = activePours(state)
  if (pours.length === 0 || !productionOpen(state)) return []
  const streams: PourStream[] = []
  for (const pour of pours) {
    const station = state.layout.stations.find((s) => s.id === pour.stationId)
    // 8.2: the base station's water and resin pour from their containers too.
    const liquid = BASE_INGREDIENTS.findIndex((i) => i.id === pour.ingredient)
    if (station?.type === 'baseStation' && liquid >= 0) {
      const tank = baseTankSpots(station.width, station.height, station.facing)[liquid]
      const can = slotSpot(station, pour.slot)
      streams.push({
        stationId: station.id,
        from: { x: station.x + tank.u, y: station.y + tank.v, z: BASE_TANK_TOP },
        to: { ...can, z: can.z + ART_HEIGHTS.can },
        ingredient: pour.ingredient,
        color: BASE_INGREDIENTS[liquid].color,
        flow: pour.flow,
      })
      continue
    }
    const ingredient = config.ingredients.find((i) => i.id === pour.ingredient)?.id
    if (!station || station.type !== 'mixer' || !ingredient) continue
    const index = config.ingredients.findIndex((i) => i.id === ingredient)
    if (index < 0) continue
    // The canisters on the mixer are the unlocked ingredients', in order (`supplyStock.ts`).
    const shown = config.ingredients.filter((i) => state.unlocks.ingredients.includes(i.id))
    const at = shown.findIndex((i) => i.id === ingredient)
    if (at < 0) continue
    const canister = mixerCanisterSpots(shown.length, station.width, station.height)[at]
    const can = slotSpot(station, pour.slot)
    streams.push({
      stationId: station.id,
      from: {
        x: station.x + canister.u,
        y: station.y + canister.v,
        z: MIXER_CANISTER_TOP,
      },
      to: { ...can, z: can.z + ART_HEIGHTS.can },
      ingredient,
      color: config.ingredients[index].swatch,
      flow: pour.flow,
    })
  }
  return streams
}

/** A bouncing can's offset (world pixels) and squash this frame. */
export interface Bounce {
  dy: number
  scaleX: number
  scaleY: number
}

/**
 * The offset and squash of a can `elapsedMs` after it was put down, written into `out` (no
 * allocation per frame): it lands squashed, hops once and settles with a smaller squash. At rest
 * (no offset, no squash) once it's over.
 */
export function bounceAt(elapsedMs: number, out: Bounce): Bounce {
  const { durationMs, height, squash } = EFFECTS_CONFIG.bounce
  out.dy = 0
  out.scaleX = 1
  out.scaleY = 1
  if (!(elapsedMs >= 0 && elapsedMs < durationMs)) return out
  const t = elapsedMs / durationMs
  const hop = t < 0.15 ? 0 : t < 0.75 ? Math.sin(((t - 0.15) / 0.6) * Math.PI) : 0
  const landing = Math.max(0, 1 - t / 0.15) + 0.5 * Math.max(0, 1 - Math.abs(t - 0.75) / 0.1)
  out.dy = -hop * height
  out.scaleX = 1 + landing * squash
  out.scaleY = 1 - landing * squash
  return out
}

/**
 * Where a drop of paint is, `k` (0..1) of the way along a pour's arc, written into `out`: a
 * parabola from the canister's top to the can's, rising `EFFECTS_CONFIG.pourArc` over the
 * higher end.
 */
export function pourPoint(stream: PourStream, k: number, out: WorldSpot): WorldSpot {
  const t = Math.min(1, Math.max(0, k))
  const { from, to } = stream
  const peak = Math.max(from.z, to.z) + EFFECTS_CONFIG.pourArc
  // A quadratic through from (t=0), to (t=1) and its control point at the peak.
  const control = 2 * peak - (from.z + to.z) / 2
  out.x = from.x + (to.x - from.x) * t
  out.y = from.y + (to.y - from.y) * t
  out.z = (1 - t) * (1 - t) * from.z + 2 * (1 - t) * t * control + t * t * to.z
  return out
}
