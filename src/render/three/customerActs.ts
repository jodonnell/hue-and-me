import {
  CONFIG,
  canHolder,
  carriedCans,
  deskClaims,
  findFocus,
  planDelivery,
  type Can,
  type Config,
  type Customer,
  type CustomerExit,
  type GameState,
  type PlayerId,
  type Station,
} from '@/src/sim'
import { createOnceKeys, createStateFollower } from '../effects'
import { dabColor } from '../lidDab'
import type { WorldSpot } from '../scene'
import { BODY, CARRY, HOP, STAMP, type Side } from './acting'
import { farSide, toOwn, type WorkPlan } from './work'

/*
 * What the customers do besides waiting (3.3 to 3.6 of the characters plan), worked out from the game
 * state, so both screens show the same: pointing at the paint as they order, a hop as they're served
 * and the paint they carry out, a stamp as they give up, and turning to a player who brings their
 * paint. The hop and the stamp come from the change between two states, as the players' one-shot
 * gestures do (`gestures.ts`). Pure, no three.js.
 */

export type CustomerMomentKind = 'hop' | 'stamp'

/** A customer's one-shot move: a hop on being served, a stamp on giving up. */
export interface CustomerMoment {
  kind: CustomerMomentKind
  customerId: string
  /** It happens once for each customer. */
  key: string
}

/**
 * The customers who were served (a hop) or gave up (a stamp), from `prev` to `next`. Those sent out
 * at lights out haven't given up, with patience left: they only walk out, with no stamp.
 */
export function customerMoments(prev: GameState, next: GameState): CustomerMoment[] {
  if (prev === next || next.tick <= prev.tick || prev.day.number !== next.day.number) return []
  if (prev.customers === next.customers) return []
  const moments: CustomerMoment[] = []
  const before = new Map(prev.customers.map((c) => [c.id, c]))
  for (const customer of next.customers) {
    const old = before.get(customer.id)
    if (!old || old.phase === 'leaving' || customer.phase !== 'leaving') continue
    if (customer.exit === 'happy') {
      moments.push({ kind: 'hop', customerId: customer.id, key: `served:${customer.id}` })
    } else if (customer.exit === 'angry' && customer.patience <= 0) {
      moments.push({ kind: 'stamp', customerId: customer.id, key: `gaveUp:${customer.id}` })
    }
  }
  return moments
}

/** How long a moment plays, in ms. */
export function momentLength(kind: CustomerMomentKind): number {
  return kind === 'hop' ? HOP.ms : STAMP.ms
}

/** The paint one customer was handed in a change: the colours of the cans (their lids' dabs). */
export interface Handed {
  customerId: string
  colors: number[]
}

/** The cans one customer was handed in a change, as they were in the state before. */
export interface HandedCans {
  customerId: string
  cans: Readonly<Can>[]
}

/**
 * The cans handed to customers from `prev` to `next`, and to whom: carried to them, a bundle handed
 * over across the desk, or paint they took from the desk themselves. The cans leave the game as
 * they're paid for, so they come from `prev`. Cans thrown away aren't anyone's.
 */
export function handedCans(
  prev: GameState,
  next: GameState,
  config: Config = CONFIG
): HandedCans[] {
  if (prev === next || next.tick <= prev.tick || prev.day.number !== next.day.number) return []
  if (prev.cans === next.cans) return []
  const now = new Set(next.cans.map((c) => c.id))
  const gone = prev.cans.filter((c) => !now.has(c.id))
  if (gone.length === 0) return []
  let claims: ReturnType<typeof deskClaims> | null = null
  const handed: HandedCans[] = []
  for (const can of gone) {
    const to = receiver(prev, can, () => (claims ??= deskClaims(prev, config)), config)
    if (!to || !gotPaint(prev, next, to)) continue
    const entry = handed.find((h) => h.customerId === to.id)
    if (entry) entry.cans.push(can)
    else handed.push({ customerId: to.id, cans: [can] })
  }
  return handed
}

/** The paint handed to customers from `prev` to `next` (`handedCans`), as the colours of the cans. */
export function handedPaint(prev: GameState, next: GameState, config: Config = CONFIG): Handed[] {
  const handed: Handed[] = []
  for (const { customerId, cans } of handedCans(prev, next, config)) {
    const colors: number[] = []
    for (const can of cans) {
      const color = dabColor(can, config)
      if (color !== null) colors.push(color)
    }
    if (colors.length > 0) handed.push({ customerId, colors })
  }
  return handed
}

/** Who a can that's gone went to, if a customer could have had it. */
function receiver(
  state: GameState,
  can: Readonly<Can>,
  claims: () => ReturnType<typeof deskClaims>,
  config: Config
): Customer | undefined {
  const holder = canHolder(can)
  if (holder) {
    const focus = findFocus(state, holder, config)
    if (focus?.action !== 'deliver') return undefined
    return state.customers.find((c) => c.id === focus.stationId)
  }
  const order = can.assignment?.order
  if (order !== undefined) return state.customers.find((c) => c.orderNumber === order)
  const claim = claims().find((c) => c.canId === can.id)
  return claim && state.customers.find((c) => c.id === claim.customerId)
}

/** Whether `customer` was given paint from `prev` to `next`: served, or more of their order delivered. */
function gotPaint(prev: GameState, next: GameState, customer: Readonly<Customer>): boolean {
  const now = next.customers.find((c) => c.id === customer.id)
  if (!now) return false
  if (now.phase === 'leaving') return now.exit === 'happy'
  const delivered = (state: GameState) =>
    state.orders
      .find((o) => o.number === customer.orderNumber)
      ?.items.filter((item) => item.status === 'delivered').length ?? 0
  return delivered(next) > delivered(prev)
}

const has = (state: GameState, id: string) => state.customers.some((c) => c.id === id)

/** A moment playing: what, and when it started (page time, ms). */
export interface MomentPlaying {
  kind: CustomerMomentKind
  startMs: number
}

export interface CustomerTracker {
  /**
   * Feeds the state drawn this frame at page time `nowMs`; returns each customer's moment still
   * playing, the paint each has been handed, and how those leaving that state leave (the same maps
   * each call, updated in place). All from the one state, so a guest, whose drawn customers are
   * pieced together from newer states, has them hop, walk off and carry their paint together.
   */
  update(
    state: GameState,
    nowMs: number
  ): {
    moments: ReadonlyMap<string, Readonly<MomentPlaying>>
    paint: ReadonlyMap<string, readonly number[]>
    leaving: ReadonlyMap<string, CustomerExit>
  }
  /** Ends a customer's moment for good. */
  end(customerId: string): void
}

/**
 * Keeps each customer's moment going, and remembers the paint handed to each, as long as they're in
 * the store: a long gap or an older state is taken in silently, and each moment plays once however
 * the states come (`createEffectTracker`). A screen that missed a hand-over shows them leaving with
 * nothing in their hands.
 */
export function createCustomerTracker(config: Config = CONFIG): CustomerTracker {
  const follow = createStateFollower()
  const once = createOnceKeys()
  const moments = new Map<string, MomentPlaying>()
  const paint = new Map<string, number[]>()
  const leaving = new Map<string, CustomerExit>()
  let seen: readonly Customer[] | null = null
  return {
    update(state, nowMs) {
      const before = follow(state)
      if (before) {
        for (const moment of customerMoments(before, state)) {
          if (!once(moment.key)) continue
          moments.set(moment.customerId, { kind: moment.kind, startMs: nowMs })
        }
        for (const { customerId, colors } of handedPaint(before, state, config)) {
          const held = paint.get(customerId) ?? []
          for (const color of colors) if (held.length < CARRY.most) held.push(color)
          paint.set(customerId, held)
        }
      }
      for (const [id, { kind, startMs }] of moments) {
        if (nowMs - startMs >= momentLength(kind)) moments.delete(id)
      }
      // Whoever has gone leaves nothing behind.
      if (state.customers !== seen) {
        seen = state.customers
        for (const id of moments.keys()) if (!has(state, id)) moments.delete(id)
        for (const id of paint.keys()) if (!has(state, id)) paint.delete(id)
        leaving.clear()
        for (const c of state.customers)
          if (c.phase === 'leaving' && c.exit) leaving.set(c.id, c.exit)
      }
      return { moments, paint, leaving }
    },
    end(customerId) {
      moments.delete(customerId)
    },
  }
}

/** How high a customer ordering points, past the register (world pixels), and how far beyond it. */
const POINT = { z: 78, beyond: 2.6, aside: 0.55 } as const

/**
 * A customer ordering at `register` (3.3): facing it, pointing past it with the arm nearer the camera
 * towards the paint behind the desk, a little to that side so it's not at the player, and looking at
 * whoever's taking the order (`player`), or the register.
 */
export function planOrdering(
  customer: { x: number; y: number },
  register: Readonly<Pick<Station, 'x' | 'y' | 'width' | 'height'>>,
  player: { x: number; y: number } | null,
  plan: WorkPlan
): void {
  const mx = register.x + register.width / 2
  const my = register.y + register.height / 2
  const far = Math.hypot(mx - customer.x, my - customer.y)
  const dx = far > 0.05 ? (mx - customer.x) / far : 0
  const dy = far > 0.05 ? (my - customer.y) / far : -1
  plan.heading = Math.atan2(dx, dy)
  const { aim } = plan
  aim.side = farSide(plan.heading) === 'left' ? 'right' : 'left'
  // Their left is along (cos, -sin) of the heading.
  const left = aim.side === 'left' ? 1 : -1
  const reach = far + POINT.beyond
  spot.x = customer.x + dx * reach + Math.cos(plan.heading) * POINT.aside * left
  spot.y = customer.y + dy * reach - Math.sin(plan.heading) * POINT.aside * left
  spot.z = POINT.z
  toOwn(customer, plan.heading, spot, aim.at)
  spot.x = player?.x ?? mx
  spot.y = player?.y ?? my
  spot.z = BODY.headZ
  toOwn(customer, plan.heading, spot, aim.look)
  aim.amount = 0
  aim.reach = 1
}

const spot: WorldSpot = { x: 0, y: 0, z: 0 }

/** The hand a folded umbrella hangs from (5.2): their right. */
export const UMBRELLA_HAND: Side = 'right'

/**
 * The hand a customer's first can of paint goes in: the one nearer the camera, or with an umbrella the
 * umbrella's own, so the other is free to wave.
 */
export function firstCanHand(heading: number, umbrella: boolean): Side {
  if (umbrella) return UMBRELLA_HAND
  return farSide(heading) === 'left' ? 'right' : 'left'
}

/**
 * Which arm a served customer raises: never one with an umbrella, so it doesn't hang by their face;
 * else an empty one if they carry one can, else the nearer the camera.
 */
export function hopArm(heading: number, cans: number, umbrella = false): Side {
  const first = firstCanHand(heading, umbrella)
  const other = first === 'left' ? 'right' : 'left'
  return umbrella || cans === 1 ? other : first
}

/**
 * Noticing a player who brings their paint (3.6): one carrying paint they'd take, within `far`
 * tiles, walking their way or already close.
 */
export const NOTICE = { far: 4.5, near: 1.8, facing: 0.5 } as const

export function comingWith(
  customer: { x: number; y: number },
  player: { x: number; y: number; facingX: number; facingY: number; moving: boolean }
): boolean {
  const dx = customer.x - player.x
  const dy = customer.y - player.y
  const away = Math.hypot(dx, dy)
  if (away > NOTICE.far) return false
  if (away <= NOTICE.near) return true
  const facing = Math.hypot(player.facingX, player.facingY)
  if (!player.moving || facing === 0) return false
  return (dx * player.facingX + dy * player.facingY) / (away * facing) >= NOTICE.facing
}

/**
 * For each customer waiting for paint, the players carrying paint they'd take (`planDelivery`), in
 * `state`. Only players with paint in hand are asked.
 */
export function paintBearers(state: GameState, config: Config = CONFIG): Map<string, PlayerId[]> {
  const found = new Map<string, PlayerId[]>()
  const carrying = state.players.filter((p) => carriedCans(state, p.id).length > 0)
  if (carrying.length === 0) return found
  for (const customer of state.customers) {
    if (customer.phase !== 'waiting' || customer.orderNumber === null) continue
    for (const player of carrying) {
      if (!planDelivery(state, player.id, customer, config).ok) continue
      const list = found.get(customer.id)
      if (list) list.push(player.id)
      else found.set(customer.id, [player.id])
    }
  }
  return found
}

/**
 * Whether the store is calm enough for anyone to flinch at thunder (3.6): not with this many
 * customers in, nor while anyone hops or stamps.
 */
export const BUSY_CUSTOMERS = 8

export function calmForThunder(customers: number, momentsPlaying: number): boolean {
  return customers < BUSY_CUSTOMERS && momentsPlaying === 0
}
