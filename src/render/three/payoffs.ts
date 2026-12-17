import {
  CONFIG,
  mixBonusFor,
  type Can,
  type Config,
  type GameState,
  type MoneyEvent,
  type OrderItem,
  type StoreLayout,
} from '@/src/sim'
import { ART_HEIGHTS } from '../artHeights'
import { canPaintColor } from '../baseLook'
import { EFFECTS_CONFIG, createOnceKeys, createStateFollower } from '../effects'
import { TILE_HEIGHT, TILE_WIDTH } from '../iso'
import { registerLayout } from '../registerArt'
import { slotSpot, type WorldSpot } from '../scene'
import { handedCans } from './customerActs'

/*
 * The payoff moments (4.1 to 4.3 of the characters plan), worked out from the game state, so both
 * screens show them alike: a lid dropping flush with a glint running round its rim as it's hammered
 * shut, a burst of drops in a perfect mix's own colour as it's handed over, and coins hopping from a
 * customer to the register as they pay. Where things are and when; `payoffViews.ts` draws them.
 * Pure, no three.js.
 */

// ---- 4.1: the lid goes on ----------------------------------------------------------------------

/** A lid going on: how much of its loose pose is left (1 loose, 0 flush), and a rebound (world pixels). */
export interface LidPose {
  loose: number
  lift: number
}

/**
 * The lid `elapsedMs` after the blow that shut it (`EFFECTS_CONFIG.shut`), written into `out`: it
 * comes down faster and faster from where it sat loose, lands flush, and rebounds a hair.
 */
export function lidShut(elapsedMs: number, out: LidPose): LidPose {
  const { dropMs, settleMs, rebound } = EFFECTS_CONFIG.shut
  out.loose = 0
  out.lift = 0
  if (!(elapsedMs >= 0)) out.loose = 1
  else if (elapsedMs < dropMs) {
    const k = elapsedMs / dropMs
    out.loose = 1 - k * k
  } else if (elapsedMs < dropMs + settleMs) {
    out.lift = rebound * Math.sin(((elapsedMs - dropMs) / settleMs) * Math.PI)
  }
  return out
}

/**
 * The glint running round a rim: a bright head and a fading trail of `trail` points behind it, one
 * turn from the back of the rim, clockwise as seen. Sizes in tiles.
 */
export const GLINT = {
  trail: 4,
  /** Between the points of the trail, round the rim (radians). */
  spacing: 0.3,
  size: 0.06,
  /** How bright the head is at its brightest: a glint, not a flash (additive, 1 is white). */
  brightness: 0.7,
  /** Where it starts round the rim: the back, furthest from the camera (radians, x to z). */
  from: (-3 * Math.PI) / 4,
  /** Where a still one shines: the front right, as seen. */
  still: Math.PI / 6,
} as const

/** A point of light this frame: round a rim (radians), how bright (0 for none) and how big (tiles). */
export interface Glint {
  angle: number
  brightness: number
  size: number
}

/**
 * Point `j` (0 the head) of a lid's glint `elapsedMs` after the blow, written into `out`: from when
 * the lid lands it runs once round the rim, brightening and then fading. With reduced motion one
 * point shines in place and fades.
 */
export function glintAt(elapsedMs: number, j: number, still: boolean, out: Glint): Glint {
  const { dropMs, glintMs } = EFFECTS_CONFIG.shut
  const t = (elapsedMs - dropMs) / glintMs
  out.angle = GLINT.from
  out.brightness = 0
  out.size = 0
  if (!(t >= 0 && t < 1) || j >= GLINT.trail || (still && j > 0)) return out
  if (still) {
    out.angle = GLINT.still
    out.brightness = GLINT.brightness * (1 - t)
    out.size = GLINT.size
    return out
  }
  // Quick to start and slowing to a stop, as a shine swept round by eye.
  const turn = 1 - (1 - t) * (1 - t)
  const head = GLINT.from + turn * Math.PI * 2
  // The trail only reaches back as far as the head has gone.
  if (j * GLINT.spacing > turn * Math.PI * 2) return out
  const envelope = Math.min(1, t / 0.12) * Math.min(1, (1 - t) / 0.35)
  const fade = 1 - j / GLINT.trail
  out.angle = head - j * GLINT.spacing
  out.brightness = GLINT.brightness * envelope * fade
  out.size = GLINT.size * (1 - 0.15 * j) * (0.75 + 0.25 * envelope)
  return out
}

// ---- 4.2: a perfect mix ------------------------------------------------------------------------

/** A perfect mix handed over: where (the customer, tiles), when (the tick it was paid) and its paint. */
export interface PerfectBurst {
  key: string
  tick: number
  x: number
  y: number
  /** The paint of each perfect can handed over there, in its own colour. */
  colors: number[]
  /** Which ways the drops fly, clear of the cans about (`burstSides`). */
  sides: BurstSides
}

/** The drops: how many, how long, from what height and how far (tiles along the screen, pixels up). */
export const BURST = {
  ms: 820,
  drops: 12,
  /** Each drop leaves a little after the one before. */
  staggerMs: 14,
  /** About where hands hold a can (world pixels). */
  z: 44,
  /** How far out to a side at most (tiles, along the screen). */
  reach: 0.42,
  /** Out from the middle of the body first (tiles, along the screen). */
  from: 0.06,
  /** How high the drops fly over where they start, at most, and how far below it they end. */
  rise: 30,
  fall: 10,
  /** A drop's radius (tiles). */
  size: 0.036,
  /** Twinkles among the drops, so it reads as a reward. */
  twinkles: 3,
  /** How far apart they fly, towards and away from the camera (tiles). */
  depth: 0.16,
  /**
   * How far towards the camera they're brought, and raised as much as that lowers them on screen, so
   * they show where they would but in front of the body and the desk (tiles).
   */
  toward: 0.32,
  /** Room kept round a can it mustn't cover (screen pixels). */
  margin: 5,
} as const

/** Which ways a burst throws its drops, as seen: both sides, one, or straight up if both are taken. */
export type BurstSides = 'both' | 'left' | 'right' | 'up'

/** A can's half-width on screen at play zoom, about (pixels). */
const CAN_HALF_PX = 14
/** Pixels on screen one tile covers along the screen's left-right, and towards the camera. */
const ACROSS_PX = (TILE_WIDTH / 2) * Math.SQRT2
const TOWARD_PX = (TILE_HEIGHT / 2) * Math.SQRT2

/** A world spot on screen, in world pixels (as `worldToScreen`, without making anything). */
const screenX = (s: WorldSpot) => ((s.x - s.y) * TILE_WIDTH) / 2
const screenY = (s: WorldSpot) => ((s.x + s.y) * TILE_HEIGHT) / 2 - s.z

/**
 * Which sides of `at` (a customer's feet) a burst can throw its drops to without covering any of
 * `cans` (where cans stand, their feet) on screen: both if it can, else the one that's clear, else
 * straight up from the hands, below the badge.
 */
export function burstSides(at: WorldSpot, cans: readonly WorldSpot[]): BurstSides {
  const x0 = screenX(at)
  const top = screenY(at) - BURST.z - BURST.rise - BURST.margin
  const bottom = screenY(at) - BURST.z + BURST.fall + BURST.margin
  const reach = (BURST.reach + BURST.size * 2) * ACROSS_PX + BURST.margin
  const near = (BURST.from - BURST.size * 2) * ACROSS_PX
  const clear = (side: 1 | -1) => {
    const [from, to] = side > 0 ? [x0 + near, x0 + reach] : [x0 - reach, x0 - near]
    return cans.every((can) => {
      const cx = screenX(can)
      const foot = screenY(can)
      return (
        cx + CAN_HALF_PX < from ||
        cx - CAN_HALF_PX > to ||
        foot < top ||
        foot - ART_HEIGHTS.can > bottom
      )
    })
  }
  const left = clear(-1)
  const right = clear(1)
  return left && right ? 'both' : left ? 'left' : right ? 'right' : 'up'
}

/** Where every can stands in `state`, on a station or in a player's hands (tiles, world pixels up). */
export function canSpots(state: GameState, config: Config = CONFIG): WorldSpot[] {
  const spots: WorldSpot[] = []
  for (const can of state.cans) {
    const { location } = can
    if (location.kind === 'slot') {
      const station = state.layout.stations.find((s) => s.id === location.stationId)
      if (station) spots.push(slotSpot(station, location.slot))
      continue
    }
    const player = state.players.find((p) => p.id === location.playerId)
    if (player) {
      const scale = config.positionScale
      spots.push({ x: player.x / scale, y: player.y / scale, z: ART_HEIGHTS.can })
    }
  }
  return spots
}

/** Whether `can` earned the perfect-mix bonus for one of `items` (those just delivered). */
function perfect(can: Readonly<Can>, items: readonly OrderItem[], config: Config): boolean {
  return items.some((item) => mixBonusFor(can, item, config) > 0)
}

/**
 * The perfect mixes handed over from `prev` to `next`, across the desk or walked out: one burst per
 * customer paid a perfect-mix bonus (`MoneyEvent` of kind `perfect`), at the spot it was paid, in
 * the colours of the cans that earned it. They've left the game by then, so their paint comes from
 * `prev`.
 */
export function perfectBursts(
  prev: GameState,
  next: GameState,
  config: Config = CONFIG
): PerfectBurst[] {
  if (prev === next || next.tick <= prev.tick || prev.day.number !== next.day.number) return []
  if (prev.moneyEvents === next.moneyEvents) return []
  const paid = next.moneyEvents.filter((e) => e.kind === 'perfect' && e.id >= prev.nextMoneyEventId)
  if (paid.length === 0) return []
  const bursts: PerfectBurst[] = []
  let around: WorldSpot[] | null = null
  for (const { customerId, cans } of handedCans(prev, next, config)) {
    const customer = prev.customers.find((c) => c.id === customerId)
    const order = prev.orders.find((o) => o.number === customer?.orderNumber)
    if (!customer || !order) continue
    // What was delivered in this change: the whole order if it closed, else the items marked.
    const after = next.orders.find((o) => o.number === order.number)
    const delivered = order.items.filter(
      (item, i) => item.status !== 'delivered' && (!after || after.items[i]?.status === 'delivered')
    )
    // The bonuses paid where they stood, the nearest first.
    const here = paid.filter(
      (e) => Math.hypot(e.x - customer.x, e.y - customer.y) <= config.positionScale
    )
    const colors: number[] = []
    for (const can of cans) {
      if (colors.length >= here.length || !perfect(can, delivered, config)) continue
      const color = canPaintColor(can, config)
      if (color !== null) colors.push(color)
    }
    if (colors.length === 0) continue
    const [first] = here
    const at = { x: first.x / config.positionScale, y: first.y / config.positionScale, z: 0 }
    around ??= canSpots(next, config)
    bursts.push({
      key: `perfect:${first.id}`,
      tick: first.tick,
      x: at.x,
      y: at.y,
      colors,
      sides: burstSides(at, around),
    })
  }
  return bursts
}

/** A drop of a burst this frame: where (tiles, world pixels up) and how big (tiles, 0 for gone). */
export interface BurstDrop {
  x: number
  y: number
  z: number
  size: number
}

/** A number in 0..1 that differs from drop to drop, the same every time. */
const spread = (i: number, k: number) => ((((i + 1) * k) % 1) + 1) % 1

/**
 * Drop `i` of `burst`, `elapsedMs` after it was paid, written into `out`: thrown out to a side and up
 * from the hands, slowing, then falling a little as it shrinks away to nothing well above the floor,
 * so it never lands as a mess. Straight up, close in, if both sides have cans by them. With reduced
 * motion the drops hold still mid-flight, then go.
 */
export function burstDrop(
  burst: Readonly<Pick<PerfectBurst, 'x' | 'y' | 'sides'>>,
  i: number,
  elapsedMs: number,
  still: boolean,
  out: BurstDrop
): BurstDrop {
  out.x = burst.x
  out.y = burst.y
  out.z = BURST.z
  out.size = 0
  const flight = BURST.ms - BURST.staggerMs * BURST.drops
  const t = still ? 0.4 : (elapsedMs - i * BURST.staggerMs) / flight
  if (!(t >= 0 && t < 1) || !(elapsedMs >= 0 && elapsedMs < BURST.ms * (still ? 0.6 : 1))) {
    return out
  }
  const { sides } = burst
  const side = sides === 'left' ? -1 : sides === 'right' ? 1 : i % 2 === 0 ? -1 : 1
  const up = sides === 'up'
  const reach = up ? 0.07 + 0.05 * spread(i, 0.618) : BURST.reach * (0.45 + 0.55 * spread(i, 0.618))
  const out1 = (up ? 0 : BURST.from) + reach * (1 - (1 - t) * (1 - t))
  const depth = BURST.toward + (spread(i, 0.382) - 0.5) * BURST.depth * (up ? 0.5 : 1)
  const high = BURST.rise * (up ? 1.1 : 0.3 + 0.7 * spread(i, 0.771))
  // Along the screen's left-right is (1, -1) in tiles, towards the camera (1, 1).
  out.x = burst.x + (side * out1 + depth) * Math.SQRT1_2
  out.y = burst.y + (-side * out1 + depth) * Math.SQRT1_2
  out.z = BURST.z + depth * TOWARD_PX + 4 * high * t * (1 - t) - BURST.fall * t * t
  const grown = Math.min(1, t / 0.1)
  out.size = BURST.size * (0.8 + 0.4 * spread(i, 0.271)) * (still ? 1 : grown * (1 - t * t * t))
  return out
}

/**
 * Twinkle `k` of a burst: a point of light among the drops, as a glint (`Glint.angle` unused), and
 * where it is (tiles, world pixels up). None with reduced motion.
 */
export function burstTwinkle(
  burst: Readonly<Pick<PerfectBurst, 'x' | 'y' | 'sides'>>,
  k: number,
  elapsedMs: number,
  still: boolean,
  at: BurstDrop,
  out: Glint
): Glint {
  out.angle = 0
  out.brightness = 0
  out.size = 0
  // Each a little after the last, as the drops fly out.
  const t = (elapsedMs - 120 - k * 110) / 360
  if (still || !(t >= 0 && t < 1)) return out
  burstDrop(burst, k * 4 + 1, Math.min(elapsedMs, 300 + k * 60), false, at)
  at.z += 8
  const shine = Math.sin(t * Math.PI)
  out.brightness = 0.55 * shine
  out.size = GLINT.size * 0.8 * shine
  return out
}

export interface BurstTracker {
  /**
   * Feeds the state drawn this frame; returns the bursts still to finish by its tick (the same array
   * each call, updated in place).
   */
  update(state: GameState): readonly PerfectBurst[]
}

/**
 * Keeps the perfect-mix bursts: each change between the states drawn is looked at once (a long gap
 * or an older state is taken in silently, as the other one-shot effects are, `effects.ts`), each
 * burst is kept once however the states come, and is dropped when it's over or the game starts again.
 * A screen that missed the hand-over shows none.
 */
export function createBurstTracker(config: Config = CONFIG): BurstTracker {
  const follow = createStateFollower()
  const once = createOnceKeys()
  const bursts: PerfectBurst[] = []
  const lastTicks = Math.ceil((BURST.ms / 1000) * config.tickRate) + 1
  return {
    update(state) {
      const before = follow(state)
      if (before) {
        for (const burst of perfectBursts(before, state, config)) {
          if (once(burst.key)) bursts.push(burst)
        }
      }
      let write = 0
      for (let read = 0; read < bursts.length; read++) {
        const age = state.tick - bursts[read].tick
        if (age <= lastTicks && age >= -EFFECTS_CONFIG.maxGapTicks) bursts[write++] = bursts[read]
      }
      bursts.length = write
      return bursts
    },
  }
}

/**
 * How long ago something paid at `tick` was, in ms, drawn `alpha` of a tick after `state`: as the
 * floating amounts go (`moneyFloats`), paid during the step from `tick`, so first shown a tick on.
 */
export function sincePaidMs(
  state: Pick<GameState, 'tick'>,
  tick: number,
  alpha: number,
  config: Config = CONFIG
): number {
  const a = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 0
  return ((state.tick - tick - 1 + a) * 1000) / config.tickRate
}

// ---- 4.3: served -------------------------------------------------------------------------------

/**
 * Coins hopping to the register as a customer pays. How many each payment gets: a can's price two,
 * every tip and bonus one, so a sale reads as the most, and a big order stays a short stream.
 */
export const COINS = {
  per: { sale: 2, tip: 1, walkOut: 1, perfect: 1 } as Record<MoneyEvent['kind'], number>,
  /** At most this many for one payment (an order handed over in one go). */
  most: 8,
  /** Each coin leaves this long after the one before. */
  gapMs: 70,
  /** From about where hands are (world pixels), a little towards the register (tiles). */
  fromZ: 40,
  ahead: 0.15,
  /** A hop takes this long, and this much longer for every tile it goes, up to `longestMs`. */
  hopMs: 340,
  perTileMs: 80,
  longestMs: 760,
  /** How high a hop goes over the higher end (world pixels), and more the further it goes. */
  arc: 20,
  arcPerTile: 10,
  highest: 64,
  /** The furthest a register may be to take the coins (tiles); else they hop up and are gone. */
  farthest: 8,
  /** With no register in reach, how far up they hop (world pixels over the hands). */
  upward: 40,
  /** A coin's radius (tiles). */
  size: 0.065,
} as const

/** Where a register's coins go in: the top of its till (tiles, world pixels up). */
export function tillSpot(register: {
  x: number
  y: number
  facing: Parameters<typeof registerLayout>[0]
}): WorldSpot {
  const { body } = registerLayout(register.facing)
  return {
    x: register.x + (body.u0 + body.u1) / 2,
    y: register.y + (body.v0 + body.v1) / 2,
    z: ART_HEIGHTS.counter + 15,
  }
}

/**
 * The register a customer at (`x`, `y`) (tiles) pays into: the nearest till, if one is within
 * `COINS.farthest` tiles (`null` if none is, or there's no register).
 */
export function payRegister(layout: Pick<StoreLayout, 'stations'>, x: number, y: number) {
  let best: WorldSpot | null = null
  let nearest: number = COINS.farthest
  for (const station of layout.stations) {
    if (station.type !== 'register') continue
    const till = tillSpot(station)
    const away = Math.hypot(till.x - x, till.y - y)
    if (away > nearest) continue
    nearest = away
    best = till
  }
  return best
}

/** One coin's hop: when it's paid and leaves, from where to where, and how. */
export interface CoinHop {
  /** The tick it was paid. */
  tick: number
  /** After the payment, when it leaves (ms). */
  delayMs: number
  from: WorldSpot
  to: WorldSpot
  flightMs: number
  arc: number
  /** It's the `index`th of its payment. */
  index: number
  /** Whether it goes into a register (otherwise it hops up and is gone). */
  register: boolean
}

/**
 * The coins for the payments in `events` (`GameState.moneyEvents`): those paid in the same tick at
 * the same spot are one payment, whose coins go one after another, in the order paid, to the
 * register nearest the customer (`payRegister`).
 */
export function planCoins(
  events: readonly MoneyEvent[],
  layout: Pick<StoreLayout, 'stations'>,
  config: Config = CONFIG
): CoinHop[] {
  const hops: CoinHop[] = []
  const counts = new Map<string, number>()
  for (const event of events) {
    const payment = `${event.tick}:${event.x}:${event.y}`
    let index = counts.get(payment) ?? 0
    const x = event.x / config.positionScale
    const y = event.y / config.positionScale
    const register = payRegister(layout, x, y)
    for (let n = 0; n < (COINS.per[event.kind] ?? 0) && index < COINS.most; n++, index++) {
      const to = register ?? { x, y, z: COINS.fromZ + COINS.upward }
      const away = Math.hypot(to.x - x, to.y - y)
      const ahead = away > 0.01 ? Math.min(COINS.ahead, away / 2) / away : 0
      const from = { x: x + (to.x - x) * ahead, y: y + (to.y - y) * ahead, z: COINS.fromZ }
      const far = Math.hypot(to.x - from.x, to.y - from.y)
      hops.push({
        tick: event.tick,
        delayMs: index * COINS.gapMs,
        from,
        to,
        flightMs: Math.min(COINS.longestMs, COINS.hopMs + COINS.perTileMs * far),
        arc: Math.min(COINS.highest, COINS.arc + COINS.arcPerTile * far),
        index,
        register: register !== null,
      })
    }
    counts.set(payment, index)
  }
  return hops
}

/** A coin this frame: where (tiles, world pixels up), how big (tiles, 0 for gone) and its spin. */
export interface CoinPlace {
  x: number
  y: number
  z: number
  size: number
  /** Turns about the upright, so it flashes face and edge as it flies (radians). */
  spin: number
}

/**
 * Where `hop` is `sinceMs` after it was paid, written into `out`: arcing from the customer's hands
 * to the till and shrinking into it (or up from the hands and gone). None with reduced motion: they
 * only move, and the floating amounts already say what was paid (a still stack on the till hid
 * behind its screen).
 */
export function coinAt(
  hop: Readonly<CoinHop>,
  sinceMs: number,
  still: boolean,
  out: CoinPlace
): CoinPlace {
  out.x = hop.to.x
  out.y = hop.to.y
  out.z = hop.to.z
  out.size = 0
  out.spin = 0
  if (still) return out
  const t = (sinceMs - hop.delayMs) / hop.flightMs
  if (!(t >= 0 && t < 1)) return out
  const { from, to } = hop
  out.x = from.x + (to.x - from.x) * t
  out.y = from.y + (to.y - from.y) * t
  out.z = from.z + (to.z - from.z) * t + 4 * hop.arc * t * (1 - t)
  const grown = Math.min(1, t / 0.1)
  const into = t < 0.82 ? 1 : (1 - t) / 0.18
  out.size = COINS.size * grown * into
  out.spin = t * Math.PI * 4
  return out
}
