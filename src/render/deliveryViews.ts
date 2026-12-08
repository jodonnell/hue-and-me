import { CONFIG, secondsToTicks, type Can, type Config, type GameState } from '@/src/sim'

/*
 * What the renderer draws for delivery: where each can of a group (a bundle in the pickup area
 * or in a player's hands) sits, and the floating payment amounts. Pure (no Pixi), so it's tested
 * without WebGL.
 */

/** A can's place in the group sharing its slot or hands: index from 0, and the group's size. */
export interface CanGroupPlace {
  index: number
  count: number
}

/** Each can's place within the group at its location (alone: index 0 of 1), in can order. */
export function canGroupPlaces(cans: readonly Can[]): Map<string, CanGroupPlace> {
  const groups = new Map<string, string[]>()
  for (const can of cans) {
    const loc = can.location
    const key =
      loc.kind === 'player' ? `player:${loc.playerId}` : `slot:${loc.stationId}:${loc.slot}`
    const list = groups.get(key) ?? []
    list.push(can.id)
    groups.set(key, list)
  }
  const places = new Map<string, CanGroupPlace>()
  for (const ids of groups.values()) {
    ids.forEach((id, index) => places.set(id, { index, count: ids.length }))
  }
  return places
}

/** Screen pixels between the cans of a group in a pickup area slot. */
export const SLOT_GROUP_SPREAD = 16
/** How far each can of a carried bundle sits above the one below it, in screen pixels. */
export const CARRIED_STACK_STEP = 24

/** Offset of a can within its group: spread along a slot, or stacked up in a player's hands. */
export function groupOffset(place: CanGroupPlace, carried: boolean): { dx: number; dy: number } {
  if (place.count <= 1) return { dx: 0, dy: 0 }
  if (carried) return { dx: 0, dy: -place.index * CARRIED_STACK_STEP }
  return { dx: (place.index - (place.count - 1) / 2) * SLOT_GROUP_SPREAD, dy: 0 }
}

/** A floating payment amount as drawn this frame. */
export interface MoneyFloatView {
  id: number
  /** "+$26", "+$3 tip", "+$1 extra" (the walk-out tip) or "Perfect mix! +$3" (5.4). */
  text: string
  kind: 'sale' | 'tip' | 'walkOut' | 'perfect'
  /** Where it floats up from (the customer), in tiles. */
  x: number
  y: number
  /** 0 when paid, rising to 1 when it's gone. */
  progress: number
  /** Which of the amounts paid together at one spot this is (0 lowest), so they don't overlap. */
  stack: number
}

/** What a floating amount says: "+$26", "+$3 tip", "+$1 extra" or "Perfect mix! +$3". */
function moneyText(kind: MoneyFloatView['kind'], amount: number): string {
  if (kind === 'tip') return `+$${amount} tip`
  if (kind === 'perfect') return `Perfect mix! +$${amount}`
  if (kind === 'walkOut') return `+$${amount} extra`
  return `+$${amount}`
}

/**
 * The floating amounts in `state` (paid within `CONFIG.delivery.moneyFloatSeconds`), with how far
 * along each is, `alpha` of a tick after `state.tick`.
 */
export function moneyFloats(
  state: Pick<GameState, 'tick' | 'moneyEvents'>,
  alpha: number,
  config: Config = CONFIG
): MoneyFloatView[] {
  const life = secondsToTicks(config.delivery.moneyFloatSeconds, config)
  const a = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 0
  const stacks = new Map<string, number>()
  return state.moneyEvents.map((event) => {
    const spot = `${event.tick}:${event.x}:${event.y}`
    const stack = stacks.get(spot) ?? 0
    stacks.set(spot, stack + 1)
    // Paid during the step from `event.tick`, so first drawn at `event.tick + 1`.
    const age = Math.max(0, state.tick - event.tick - 1 + a)
    return {
      id: event.id,
      text: moneyText(event.kind, event.amount),
      kind: event.kind,
      x: event.x / config.positionScale,
      y: event.y / config.positionScale,
      progress: Math.min(1, Math.max(0, age / life)),
      stack,
    }
  })
}
