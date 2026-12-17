import {
  CONFIG,
  PRODUCT_IDS,
  canInSlot,
  changeCart,
  dayForecast,
  earnUnlocks,
  forecastDayNumber,
  productUnlocked,
  projectedStock,
  stockAmount,
  canMatchesItem,
  carriedCan,
  cartStockCapacity,
  roomFor,
  collectionSpots,
  colorByCode,
  complexity,
  confirmDay,
  dayAwaitsReady,
  dayStep,
  deliverableOrder,
  findFocus,
  isSolidTile,
  canTakeMorePaint,
  lidAction,
  matchMix,
  sellsAs,
  toUnits,
  INGREDIENT_IDS,
  pourRate,
  holdTicksFor,
  recipeForAmount,
  recipeOunces,
  recipeUnits,
  amountParts,
  paintTarget,
  scoopsForSheen,
  tolerancesAt,
  registerStatus,
  productionOpen,
  restock,
  setDayReady,
  shakeTicks,
  baseShakeTicks,
  interactionPoint,
  shakerTicks,
  shakingDone,
  tick,
  type Can,
  type Config,
  type Customer,
  type FocusAction,
  type GameState,
  type IngredientId,
  type KeyCommand,
  type PlayerAction,
  type PlayerId,
  type PlayerInput,
  type PourId,
  type ProductId,
  type SheenId,
  type Station,
  type StoreLayout,
  type TickInputs,
  type TilePoint,
  creditOfferProblem,
  isAutoLid,
  canistersOf,
  isCartridge,
  supplyForm,
  shelfTypeFor,
  supplyDestination,
  upgradedConfig,
  handHammerTicks,
} from '@/src/sim'

/*
 * A playtest bot: drives one or both players through the real sim (`tick`) the way a competent
 * human would, so tuning (arrival rate, patience) can be measured instead of guessed. It walks
 * the store's tiles at the real walking speed (one axis at a time, so a little slower than a
 * human cutting corners), presses the same single interact key a keyboard player does, waits a
 * "reaction time" after each press, and spends a few ticks per key in the mixer panel. At the lid
 * station it presses and keeps holding (one hold lids and hammers), as a player would. At the
 * base station (8.1) it pours the base's water and resin the same way and adds the sheen's scoops,
 * then mixes the base in a free shaker slot. 8.5: it waits there only for a short shake; for a
 * longer one it does something else and whichever bot is free collects the base once mixed. With
 * no shaker slot free for a base (or a sealed can waiting for one, which goes first) it leaves the
 * base in the base station for later, and only one bot at a time has a base not yet in a shaker,
 * so the shaker, the mixer and the lid stations can't all be held up by bases. At the
 * mixer (5.4) it holds each canister's key for as long as the recipe's ounces take to pour, and
 * lets go a little early or late as a person would (`PourAim`, from a seeded random source), so
 * some cans come out perfect and most sell. Then it looks at the READY light, as a player would:
 * short of the recipe it tops up, over it pours the can away and starts again (twice at most,
 * then it takes the can as it is; a can too far off is refused at the desk and thrown away).
 *
 * Each idle bot picks the most urgent free job (each job claims the machines it uses, so two bots
 * never work the same machine slot): take a shaken can out of a shaker and deliver it, load a
 * sealed can into a free shaker slot, take an order, lid and hammer a poured can, or start a new
 * can for an order item no can is on yet. The bots use every machine in the store, bought ones
 * included (4.7): every shaker slot (the nearest free one), every mixer (the free one used least
 * so far, then the nearest to the base station, 8.5) and every lid station (the one that costs the
 * least time, plus half a second for each can it has had, 8.5: an auto-lid hammer seals the can by
 * itself, so the bot puts the can in and goes on to something else, but someone walks back for it
 * later). 8.5: a sealed can goes to a shaker whose can is done or nearly, not only a free one.
 * Cans are always delivered straight to the customer (multi-can orders one can at a time):
 * across the desk when the customer is coming up to a collection spot for it (they do as soon as
 * a player behind the desk holds their paint, if a spot is free), which is quicker than walking
 * out, else by walking out to them.
 *
 * Days: before opening and at the results, each bot marks itself ready (a `dayReady` press),
 * players without a bot count as ready (like solo play's idle partner), and the runner confirms
 * as the host would once everyone is. `untilResults` stops the run when a day's results show
 * (started at the results, it plays on through the next day to its results). With `buy`, before
 * marking ready the runner fills the shared cart for the forecast day (see `shopFor`), so the bots
 * can keep playing day after day without the debug restock (the economy simulation,
 * `economySim.ts`).
 *
 * Leftovers from a day that ended mid-job are handled as a player would: a can left in the mixer
 * (its panel closed at lights out) is poured for a waiting item of its sheen if still empty, else
 * taken out and thrown away; a can still in hands carries on or goes in the bin.
 */

export interface BotOptions {
  /** Players the bots drive; any other player stands still where they spawned. */
  bots: readonly PlayerId[]
  /** Ticks a bot waits after each press (human reaction and aiming). Default 6 (0.3 s). */
  reactionTicks?: number
  /** Ticks before each key in the mixer panel (each canister, and taking the can). Default 4 (0.2 s). */
  panelTicksPerKey?: number
  /** How well the bots stop pouring (default `POUR_AIMS.human`). */
  pourAim?: PourAim
  /** Seeds the bots' pouring errors (default: the game's seed). */
  seed?: number
  /** Called with each tick's new state (diagnostics). */
  onTick?: (state: GameState) => void
  /** Refill supplies for free whenever one runs low (the debug restock). Default true. */
  restock?: boolean
  /** Buy supplies between days (before opening and at the results, see `shopFor`). Default false. */
  buy?: boolean
  /**
   * Between days (before opening and at the results), once per step before shopping: anything
   * else the players do in the shop, such as arranging machines (4.7, see `economySim.ts`).
   */
  between?: (state: GameState) => GameState
  /** Called with a line about what each bot is doing while the first shaker stands idle. */
  trace?: (line: string) => void
  /**
   * Stop as soon as a day's results show (before `ticks` run out); a run that starts at the
   * results stops at the next day's. Default false.
   */
  untilResults?: boolean
  /**
   * 8.5: with a bot free and nothing better to do, make full-can bases ahead (for the sheens
   * customers have asked for) and stand them on the front shelf for later orders. Measured worse
   * on busy days (the shelf and the shaker time they take cost more than they save), so off by
   * default; kept for trying it again.
   */
  stockBases?: boolean
}

/**
 * How far off a bot lets go of a canister key, in ticks of pouring (0.1 oz each at the standard
 * mixer): within ±`close` ticks with chance `pClose`, else `near` (a range of ticks, either way)
 * with chance `pNear`, else a slip of `slip` ticks either way. Perfect needs every ingredient
 * within ±2 ticks at the standard mixer; a slip of 8 or more is past the sale tolerance.
 */
export interface PourAim {
  close: number
  pClose: number
  near: readonly [number, number]
  pNear: number
  slip: readonly [number, number]
}

/** How long a bot with a mix done waits at the panel for a lid station before leaving it (2 s). */
const LID_WAIT_TICKS = 40

/** 8.5: how long a bot waits out of the way with a base in hands before giving up on it (20 s). */
const BASE_WAIT_TICKS = 400

/**
 * 8.5: a bot that put a base in a shaker waits there for it if it's mixed within this long (5 s),
 * so the shaker is free again at once; a longer shake it leaves to do something else meanwhile.
 */
const BASE_STAY_TICKS = 100

/**
 * Pouring skill for the bot speeds (5.4), per canister: `human` lets go within 0.2 oz of the
 * mark 85% of the time, 0.3–0.6 oz off 14%, and slips (0.8–1.2 oz, past the sale tolerance) 1%
 * of the time; `careful` (the fast bots) never slips; `sloppy` (the slow bots) is off more often
 * and slips 6% of the time.
 */
export const POUR_AIMS = {
  careful: { close: 1, pClose: 0.9, near: [2, 4], pNear: 0.1, slip: [8, 10] },
  human: { close: 2, pClose: 0.85, near: [3, 6], pNear: 0.14, slip: [8, 12] },
  sloppy: { close: 2, pClose: 0.7, near: [3, 7], pNear: 0.24, slip: [8, 14] },
} as const satisfies Record<string, PourAim>

/** A small seeded random source (mulberry32) for the bots' pouring errors. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A stop error in ticks drawn from `aim`. */
function pourError(aim: PourAim, random: () => number): number {
  const roll = random()
  const between = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1))
  const sign = random() < 0.5 ? -1 : 1
  if (roll < aim.pClose) return between(-aim.close, aim.close)
  if (roll < aim.pClose + aim.pNear) return sign * between(aim.near[0], aim.near[1])
  return sign * between(aim.slip[0], aim.slip[1])
}

export interface BotReport {
  ticks: number
  customersArrived: number
  ordersTaken: number
  customersServed: number
  /** Gave up in the queue before ordering. */
  lostInQueue: number
  /** Gave up after ordering. */
  lostWaiting: number
  cansSold: number
  /** Cans thrown away (finished paint nobody wanted any more, or a can for a lost order). */
  cansThrownAway: number
  /** Cans sold as perfect mixes (5.4). */
  perfectMixes: number
  /** Cans thrown away as too far off any color to sell (5.4). */
  refusedCans: number
  /** Mixes the bots poured away at the panel and poured again, too far over (5.4). */
  mixesRedone: number
  /**
   * Cartridges installed in a mixer (5.10): each wastes what was left in the canister, its cost
   * rounded to the dollar once.
   */
  cartridgesInstalled: number
  /** Seconds from an order being placed to its last can delivered, for served orders. */
  orderSeconds: number[]
  /** Seconds a customer queued before their order was taken. */
  queueSeconds: number[]
  /** Share of patience left when served. */
  patienceLeft: number[]
  /**
   * Every served order: its cans, the complexity of its hardest color, the amount each can asked
   * for (7.3, hundredths of an ounce), and the share of patience left when it completed.
   */
  served: { cans: number; complexity: number; amounts: number[]; patienceLeft: number }[]
  /**
   * Share of shaker capacity in use over working ticks (open or after hours): each tick, the
   * share of shaker slots holding a can that was still shaking.
   */
  shakerBusy: number
  /**
   * Ticks the bots spent on each kind of job while the store was working (open or after hours),
   * summed over the bots; `idle` when a bot had none (4.7: where a pair's time goes).
   */
  jobTicks: Partial<Record<JobKind | 'idle', number>>
  /** Cans put into each station's slots (by station id), e.g. to see a bought machine used. */
  stationUses: Record<string, number>
  /** The final state, for further checks. */
  state: GameState
}

export type JobKind =
  | 'unload'
  | 'load'
  | 'takeOrder'
  | 'lid'
  | 'start'
  | 'bin'
  | 'clearMixer'
  /** 5.10: carry a case or cartridge from the warehouse to the front (or a mixer). */
  | 'fetch'

interface Job {
  kind: JobKind
  /** For `start`: the order item the can is for. */
  item?: { order: number; index: number }
  /** For `start`: the can being started, once taken. */
  canId?: string
  /** For `unload`: whether the can has been picked up (the job ends when hands are empty). */
  carried?: boolean
  /** Ticks spent in the mixer panel so far. */
  panelTicks?: number
  /** For `start`: the pours to make at the panel (ticks to hold each canister), worked out once. */
  pours?: { ingredient: PourId; ticks: number }[]
  /** For `start` (8.1): the base's pours at the base station, worked out once. */
  basePours?: { ingredient: PourId; ticks: number }[]
  /** For `start` (8.1): times the bot checked the base and fixed it. */
  baseFixes?: number
  /** For `start`: ticks held of the current pour, and ticks waited before its key. */
  held?: number
  paused?: number
  /** For `start`: times the bot looked at the READY light and fixed the mix. */
  fixes?: number
  /** For `start`: ticks waited at the panel, the mix done, for a lid station to come free. */
  waitedForLid?: number
  /** For `unload` and `load`: the shaker slot; for `start` (8.1), where its base is mixed. */
  target?: SlotRef
  /** For `start` and `clearMixer`: the mixer; for `lid`: the mixer the can comes from, if any. */
  mixer?: string
  /** For `lid`: the lid station it goes on; for `load`: the lid station it comes from. */
  lid?: string
  /** For `fetch`: the case or cartridge (a cartridge goes to `mixer`). */
  product?: ProductId
  /** For `fetch`: it couldn't go in, so it's going back on its shelf. */
  returning?: boolean
  /** For `start` (8.5): collecting its base from the shaker (wait there for it, don't leave). */
  collecting?: boolean
  /** For `start` (8.5): taking its poured base from the base station to a shaker. */
  fromStation?: boolean
  /** For `start` (8.5): its base was left in the base station for later (the job ends). */
  parked?: boolean
  /**
   * For `start` (8.5) with no `item`: a full can's base of this sheen made ahead and kept on the
   * front shelf (see `stockJob`), for an order item of that sheen later.
   */
  stock?: SheenId
}

/** A slot of a station. */
interface SlotRef {
  stationId: string
  slot: number
}

interface Bot {
  id: PlayerId
  job: Job | null
  /** Ticks to wait before the next press. */
  wait: number
  stuck: number
  sidestep: { moveX: -1 | 0 | 1; moveY: -1 | 0 | 1; ticks: number } | null
  /** Making way for the partner (5.10: in the warehouse doorway): walk to this tile and wait. */
  yieldTo: { tile: TilePoint; ticks: number } | null
  last: { x: number; y: number }
  /**
   * 7.3: the tile the bot has been trying to walk out of, for how many ticks, and how often it
   * has wriggled. Two bots can wedge each other in a corner (one boxed in by walls and its
   * partner, the partner straightening up into it), where neither the stuck nor the give-way rule
   * frees them: after `WEDGED_SECONDS` in one tile with a walking input, it wriggles a few steps
   * in a direction that turns with each try (see `wriggle`).
   */
  wedged: { tile: string; ticks: number; tries: number }
  /**
   * Getting nearer the tile it's walking to: the closest it has been (in tiles, Manhattan) and
   * for how many ticks it hasn't got any closer. Two bots walking towards each other can each
   * step round the other the same way at once, forever; the second bot then gives way.
   */
  progress: { target: string; best: number; ticks: number }
  /**
   * 8.5: ticks spent waiting out of the way with a base in hands. A base waits for a shaker slot or
   * a mixer, and those can wait on each other (a poured can for a lid station, a sealed can for the
   * shaker); a player stuck like that sets the base aside, so after `BASE_WAIT_TICKS` the bot
   * throws it away.
   */
  asideWithBase: number
}

/** What a bot does this tick. */
type Step =
  | { kind: 'goto'; tile: TilePoint }
  | {
      kind: 'act'
      tile: TilePoint
      command: KeyCommand
      expect: FocusAction
      stationId: string
      supply?: ProductId
      /** A particular slot (8.5: on a shelf). */
      slot?: number
    }
  | { kind: 'hold'; tile: TilePoint }
  | { kind: 'input'; input: PlayerInput }
  /** 8.5: a key in a panel (a scoop), paced like the pouring keys (no reaction pause after it). */
  | { kind: 'key'; input: PlayerInput }
  /** Hold a canister's key at the mixer panel this tick (no reaction pause after it). */
  | { kind: 'pour'; ingredient: PourId }
  | { kind: 'wait' }
  /** Wait, stepping off any machine's working tile first (see `stepAside`). */
  | { kind: 'aside' }
  | { kind: 'done' }

const IDLE: PlayerInput = { moveX: 0, moveY: 0 }

function station(state: GameState, type: Station['type']): Station {
  const found = state.layout.stations.find((s) => s.type === type)
  if (!found) throw new Error(`No ${type} in the store`)
  return found
}

/** The tile a player stands on to use a station (in front of its middle). */
function workTile(s: Station): TilePoint {
  const midX = s.x + Math.floor((s.width - 1) / 2)
  const midY = s.y + Math.floor((s.height - 1) / 2)
  switch (s.facing) {
    case 'north':
      return { x: midX, y: s.y - 1 }
    case 'south':
      return { x: midX, y: s.y + s.height }
    case 'west':
      return { x: s.x - 1, y: midY }
    case 'east':
      return { x: s.x + s.width, y: midY }
  }
}

function tileOf(pos: { x: number; y: number }, config: Config): TilePoint {
  return {
    x: Math.floor(pos.x / config.positionScale),
    y: Math.floor(pos.y / config.positionScale),
  }
}

function center(t: number, config: Config) {
  return t * config.positionScale + Math.floor(config.positionScale / 2)
}

function sign(n: number): -1 | 0 | 1 {
  return n > 0 ? 1 : n < 0 ? -1 : 0
}

/** Which tiles are solid (`isSolidTile`), per layout: layouts never change once made. */
const solidCache = new WeakMap<StoreLayout, Uint8Array>()

function solidTiles(layout: StoreLayout): Uint8Array {
  let solid = solidCache.get(layout)
  if (!solid) {
    solid = new Uint8Array(layout.width * layout.height)
    for (let y = 0; y < layout.height; y++) {
      for (let x = 0; x < layout.width; x++) {
        solid[y * layout.width + x] = isSolidTile(layout, x, y) ? 1 : 0
      }
    }
    solidCache.set(layout, solid)
  }
  return solid
}

const STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const

/**
 * Next tile on a shortest walkable path from `from` to `to` (BFS from `to`), avoiding `blocked`.
 * The bots ask every tick, so it works on tile indexes and a cached solid map.
 */
function nextTile(
  state: GameState,
  from: TilePoint,
  to: TilePoint,
  blocked: ReadonlySet<string>
): TilePoint | null {
  const { layout } = state
  const { width, height } = layout
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height
  if (from.x === to.x && from.y === to.y) return to
  // Off the grid counts as solid, so a walk never reaches a `from` out there.
  if (!inside(from.x, from.y)) return null
  const solid = solidTiles(layout)
  /** Each reached tile's step towards `to` (its index), -1 for `to` itself, -2 if not reached. */
  const prev = new Int32Array(width * height).fill(-2)
  const target = from.y * width + from.x
  const queue: number[] = []
  const reach = (x: number, y: number, step: number) => {
    if (!inside(x, y)) return
    const n = y * width + x
    if (prev[n] !== -2 || solid[n]) return
    if (n !== target && blocked.has(`${x},${y}`)) return
    prev[n] = step
    queue.push(n)
  }
  if (inside(to.x, to.y)) {
    // `to` itself is where the walk starts, solid (a station) or not.
    prev[to.y * width + to.x] = -1
    queue.push(to.y * width + to.x)
  } else {
    // A `to` off the grid: the walk starts from its neighbours on it.
    for (const [dx, dy] of STEPS) reach(to.x + dx, to.y + dy, -1)
  }
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]
    if (index === target) {
      const step = prev[index]
      return step < 0 ? to : { x: step % width, y: Math.floor(step / width) }
    }
    const x = index % width
    const y = Math.floor(index / width)
    for (const [dx, dy] of STEPS) reach(x + dx, y + dy, index)
  }
  return null
}

/** Movement towards a tile's centre, or `null` once there. One axis at a time. */
function moveToward(
  state: GameState,
  bot: Bot,
  tile: TilePoint,
  config: Config
): PlayerInput | null {
  const me = state.players.find((p) => p.id === bot.id)
  if (!me) return IDLE
  const step = Math.round((config.movementSpeed * config.positionScale) / config.tickRate)
  // Close enough to a centre: within half a step. 6.9: at a speed whose step doesn't divide a
  // tile (comfy shoes, 220 a tick) a bot can't land on centres, so it settles within half a step
  // of them rather than stepping back and forth (at 200 a tick it's on them, as before).
  const near = Math.floor(step / 2)
  const cx = center(tile.x, config)
  const cy = center(tile.y, config)
  if (Math.abs(me.x - cx) <= near && Math.abs(me.y - cy) <= near) return null
  const here = tileOf(me, config)
  const blocked = new Set(
    state.players
      .filter((p) => p.id !== bot.id)
      .map((p) => {
        const t = tileOf(p, config)
        return `${t.x},${t.y}`
      })
  )
  let next: TilePoint = tile
  if (here.x !== tile.x || here.y !== tile.y) {
    // A partner in the only way through (the warehouse door, 5.10): head for it anyway, and the
    // stuck and give-way rules sort out who steps aside.
    const found = nextTile(state, here, tile, blocked) ?? nextTile(state, here, tile, new Set())
    if (!found) return IDLE
    next = found
  }
  const offX = me.x - center(here.x, config)
  const offY = me.y - center(here.y, config)
  // Straightening up walks towards the tile's centre; not when the partner shares the tile on
  // that side, where it only pushes into them and neither can step aside (8 oz cans: a slow
  // pair stuck in the warehouse doorway for days). Then it steps off along its way instead.
  const partnerToward = (dx: number, dy: number) =>
    state.players.some((p) => {
      if (p.id === bot.id) return false
      const t = tileOf(p, config)
      return (
        t.x === here.x &&
        t.y === here.y &&
        (dx === 0 || sign(p.x - me.x) === dx) &&
        (dy === 0 || sign(p.y - me.y) === dy)
      )
    })
  if (next.x !== here.x) {
    if (Math.abs(offY) > near && !partnerToward(0, sign(-offY))) {
      return { moveX: 0, moveY: sign(-offY) }
    }
    return { moveX: sign(next.x - here.x), moveY: 0 }
  }
  if (next.y !== here.y) {
    if (Math.abs(offX) > near && !partnerToward(sign(-offX), 0)) {
      return { moveX: sign(-offX), moveY: 0 }
    }
    return { moveX: 0, moveY: sign(next.y - here.y) }
  }
  // Same tile: straighten up to its centre, the farther axis first.
  if (Math.abs(me.x - cx) >= Math.abs(me.y - cy)) return { moveX: sign(cx - me.x), moveY: 0 }
  return { moveX: 0, moveY: sign(cy - me.y) }
}

/** 7.3: seconds a bot tries to walk out of one tile before it counts as wedged (see `wriggle`). */
const WEDGED_SECONDS = 4

/** The directions a wedged bot tries in turn (see `wriggle`). */
const WRIGGLES: readonly { moveX: -1 | 0 | 1; moveY: -1 | 0 | 1 }[] = [
  { moveX: -1, moveY: 0 },
  { moveX: 0, moveY: 1 },
  { moveX: 1, moveY: 0 },
  { moveX: 0, moveY: -1 },
]

/**
 * A way round a partner blocking the path: a few steps to a free side tile (preferring `side`),
 * else back the way it came.
 */
function sidestep(
  state: GameState,
  me: { x: number; y: number },
  input: PlayerInput,
  side: -1 | 1,
  config: Config
): Bot['sidestep'] {
  const here = tileOf(me, config)
  const options: { moveX: -1 | 0 | 1; moveY: -1 | 0 | 1 }[] =
    input.moveX !== 0
      ? [
          { moveX: 0, moveY: side },
          { moveX: 0, moveY: -side as -1 | 1 },
          { moveX: -input.moveX as -1 | 1, moveY: 0 },
        ]
      : [
          { moveX: side, moveY: 0 },
          { moveX: -side as -1 | 1, moveY: 0 },
          { moveX: 0, moveY: -input.moveY as -1 | 1 },
        ]
  const free = options.find((o) => !isSolidTile(state.layout, here.x + o.moveX, here.y + o.moveY))
  return free ? { ...free, ticks: 5 } : null
}

/**
 * The tile behind the desk straight across from a customer's collection spot, if they have one
 * (where a player hands paint over across the desk) and no other player stands there.
 */
function acrossDeskTile(
  state: GameState,
  customer: Customer,
  self: PlayerId,
  config: Config
): TilePoint | null {
  const spot = customer.collectSpot
  if (!spot) return null
  const found = collectionSpots(state.layout).find(
    (s) => s.tile.x === spot.x && s.tile.y === spot.y
  )
  const desk = found && state.layout.stations.find((s) => s.id === found.stationId)
  if (!desk) return null
  const tile =
    desk.facing === 'north'
      ? { x: spot.x, y: desk.y - 1 }
      : desk.facing === 'south'
        ? { x: spot.x, y: desk.y + desk.height }
        : desk.facing === 'west'
          ? { x: desk.x - 1, y: spot.y }
          : { x: desk.x + desk.width, y: spot.y }
  const taken = state.players.some((p) => {
    if (p.id === self) return false
    const at = tileOf(p, config)
    return at.x === tile.x && at.y === tile.y
  })
  return taken ? null : tile
}

/** The waiting customer whose order still needs a can like this one. */
function customerFor(state: GameState, can: Can, config: Config) {
  return state.customers.find((c) => {
    const order = deliverableOrder(state, c)
    return order?.items.some(
      (item) => item.status !== 'delivered' && canMatchesItem(can, item, config)
    )
  })
}

/**
 * True if the supplies make this color and sheen now (with an ounce to spare for pouring a
 * little over): customers order unlocked paint whether it's in stock or not (3.6), and the bots
 * skip what they can't make rather than wait for it. 5.10: counting what's up front and in the
 * warehouse (the bots fetch it); an ingredient from one mixer's canister or a fresh cartridge.
 */
function canMake(state: GameState, color: string, sheen: SheenId, config: Config): boolean {
  const catalog = colorByCode(color, config)
  if (!catalog) return false
  // 8.1: the base's resin and the sheen's scoops; 8.4: from the base station's canister and
  // hopper, or a resin cartridge (the canister's worth at most) and a bag from the warehouse.
  const full = recipeUnits(config)
  const resin = Math.max(
    state.front.resin,
    Math.min(state.stock.resin, toUnits(config.front.resinOunces))
  )
  if (resin < amountParts(full, config).resin + 100) return false
  if (state.front.powder + state.stock.powder < scoopsForSheen(sheen, config)) return false
  if (state.front.emptyCans + state.stock.emptyCans <= 0) return false
  const recipe = paintTarget(catalog, full, config).ounces
  return (Object.keys(recipe) as IngredientId[]).every((id) => {
    if (recipe[id] === 0) return true
    if (!state.unlocks.ingredients.includes(id)) return false
    const best = Math.max(
      Math.min(state.stock.ounces[id], toUnits(config.front.canisterOunces)),
      ...state.front.canisters.map((c) => c.ounces[id])
    )
    return best >= recipe[id] + 100
  })
}

/** Order items no can is on yet, no bot has claimed and the supplies make, oldest first. */
function freeItems(state: GameState, claimed: ReadonlySet<string>, config: Config = CONFIG) {
  const result: { order: number; index: number; color: string; sheen: SheenId }[] = []
  for (const order of state.orders) {
    if (order.status !== 'open') continue
    order.items.forEach((item, index) => {
      if (
        item.status === 'toDo' &&
        !claimed.has(`${order.number}/${index}`) &&
        canMake(state, item.color, item.sheen, config)
      ) {
        result.push({ order: order.number, index, color: item.color, sheen: item.sheen })
      }
    })
  }
  return result
}

function stockLow(state: GameState): boolean {
  const s = state.stock
  return (
    s.emptyCans < 2 ||
    s.resin < 800 ||
    s.powder < 8 ||
    state.unlocks.ingredients.some((i) => s.ounces[i] < 1600)
  )
}

/**
 * How much of each unlocked supply the bots' shopping (`shopFor`) aims to hold, from the forecast
 * the shop shows (at the results, tomorrow's, with what tomorrow unlocks): twice the forecast's
 * high estimate (empty cans: the forecast's cans; resin, powder and ingredients: their share).
 */
export function supplyTargets(state: GameState, config: Config = CONFIG): Map<ProductId, number> {
  const forecastDay = forecastDayNumber(state.day)
  const unlocks =
    state.day.phase === 'results'
      ? earnUnlocks(state.unlocks, forecastDay, state.stats, config).unlocks
      : state.unlocks
  const forecast = dayForecast(forecastDay, unlocks, config)
  const room = cartStockCapacity(state, state.day.cart, config)
  const target = (product: ProductId): number => {
    if (product === 'emptyCans') return forecast.cans.max * 2
    if (product === 'resin') return Math.min(forecast.resin.max * 2, room.resinOunces)
    if (product === 'powder') return Math.min(forecast.powder.max * 2, room.powderScoops)
    return (forecast.ingredients.find((x) => x.id === product)?.max ?? 0) * 2
  }
  return new Map(
    PRODUCT_IDS.filter((product) => productUnlocked(state.unlocks, product)).map((product) => [
      product,
      target(product),
    ])
  )
}

/**
 * The supplies the cart leaves below the forecast's high estimate for one day because the store
 * has no room for more (4.7: when storage, not cash, limits what a day can use).
 */
export function shortOfRoom(state: GameState, config: Config = CONFIG): ProductId[] {
  const forecastDay = forecastDayNumber(state.day)
  const unlocks =
    state.day.phase === 'results'
      ? earnUnlocks(state.unlocks, forecastDay, state.stats, config).unlocks
      : state.unlocks
  const forecast = dayForecast(forecastDay, unlocks, config)
  const projected = projectedStock(state.stock, state.day.cart, config)
  const wanted = (product: ProductId) =>
    product === 'emptyCans'
      ? forecast.cans.max
      : product === 'resin'
        ? forecast.resin.max
        : product === 'powder'
          ? forecast.powder.max
          : (forecast.ingredients.find((x) => x.id === product)?.max ?? 0)
  return [...supplyTargets(state, config).keys()].filter(
    (product) =>
      stockAmount(projected, product) < wanted(product) &&
      roomFor(state, state.day.cart, product, config) === 0
  )
}

/**
 * A simple buy-what-runs-low policy, as player p1 through the shared cart (taking the supplier
 * credit first when it's offered): each unlocked supply is topped up towards its target
 * (`supplyTargets`), one package per product per pass (each product comes in one package), until
 * the target, the storage room or the cash stops it. Reasonable, not perfect: it ignores which
 * colors are popular and spends nothing on equipment or the shelf (the economy simulation buys
 * equipment, see `economySim.ts`).
 */
export function shopFor(state: GameState, config: Config = CONFIG): GameState {
  const step = dayStep(state.day)
  if (!step) return state
  let next = state
  // Stuck (no paint can be made, nothing affordable): take the supplier credit's kit.
  if (creditOfferProblem(next, config) === null) {
    const taken = changeCart(next, 'p1', { step, product: 'credit', pack: 0, delta: 1 }, config)
    if (taken.ok) next = taken.value
  }
  // One package per product per pass, so the cash is split fairly instead of going to whichever
  // comes first.
  const targets = supplyTargets(next, config)
  const products = [...targets.keys()]
  const full = new Set<ProductId>()
  for (let pass = 0; pass < 400 && full.size < products.length; pass++) {
    for (const product of products) {
      if (full.has(product)) continue
      const have = stockAmount(projectedStock(next.stock, next.day.cart, config), product)
      const missing = (targets.get(product) ?? 0) - have
      if (missing <= 0) {
        full.add(product)
        continue
      }
      const changed = changeCart(next, 'p1', { step, product, pack: 0, delta: 1 }, config)
      const bought = changed.ok
      if (changed.ok) next = changed.value
      if (!bought) full.add(product)
    }
  }
  return next
}

/** Runs the bots for `ticks` ticks from `start`. */
export function runBots(
  start: GameState,
  ticks: number,
  options: BotOptions,
  baseConfig: Config = CONFIG
): BotReport {
  // 6.9: the bots read the numbers the store's upgrades give (front limits, speeds), each tick.
  let config = upgradedConfig(baseConfig, start.upgrades)
  const reaction = options.reactionTicks ?? 6
  const perKey = options.panelTicksPerKey ?? 4
  const doRestock = options.restock ?? true
  const aim = options.pourAim ?? POUR_AIMS.human
  const random = seededRandom((options.seed ?? start.day.seed) + start.day.number * 7919)
  /** Cans thrown away because the paint sold as nothing (too far off its recipe). */
  let offCans = 0
  /** Mixes poured away at the panel (too much of something) and poured again. */
  let mixesRedone = 0
  let cartridgesInstalled = 0
  const bots: Bot[] = options.bots.map((id) => {
    const p = start.players.find((pl) => pl.id === id)
    return {
      id,
      job: null,
      wait: 0,
      stuck: 0,
      sidestep: null,
      yieldTo: null,
      last: { x: p?.x ?? 0, y: p?.y ?? 0 },
      wedged: { tile: '', ticks: 0, tries: 0 },
      progress: { target: '', best: Infinity, ticks: 0 },
      asideWithBase: 0,
    }
  })
  /**
   * 8.5: bases mixing in a shaker for an order item while the bot that made them does something
   * else (by can id); taken out again once mixed, by whichever bot is free (`chooseJob`).
   */
  const pendingBases = new Map<string, { order: number; index: number } | { stock: SheenId }>()
  /** 8.5: the sheen of every order item seen so far (for the bases made ahead, `stockJob`). */
  const sheensOrdered = new Map<SheenId, number>()

  // Where they stand now (6.8: players move them between days; refreshed each tick).
  let canSupply = station(start, 'canSupply')
  let baseStation = station(start, 'baseStation')
  let register = station(start, 'register')
  let bin = station(start, 'disposalBin')

  const report = {
    customersArrived: 0,
    ordersTaken: 0,
    customersServed: 0,
    lostInQueue: 0,
    lostWaiting: 0,
    orderSeconds: [] as number[],
    queueSeconds: [] as number[],
    patienceLeft: [] as number[],
    served: [] as BotReport['served'],
    shakerBusyTicks: 0,
  }
  /** Each order's cans and hardest complexity, noted when it's placed. */
  const orderShape = new Map<number, { cans: number; complexity: number; amounts: number[] }>()
  const arrivedAt = new Map<string, number>()
  const leaving = new Set<string>()
  const orderPlaced = new Map<number, number>()

  /** Every station of a type in the store (machines bought during the run included). */
  function stationsOf(state: GameState, type: Station['type']): Station[] {
    return state.layout.stations.filter((s) => s.type === type)
  }

  /** Every shaker slot in the store (machines bought during the run included). */
  function shakerSlots(state: GameState): SlotRef[] {
    return stationsOf(state, 'shaker').flatMap((s) =>
      Array.from({ length: s.slots }, (_, slot) => ({ stationId: s.id, slot }))
    )
  }

  function stationOf(state: GameState, id: string | undefined): Station | undefined {
    return id === undefined ? undefined : state.layout.stations.find((s) => s.id === id)
  }

  /** Tiles between two tiles, as the crow walks the grid (Manhattan). */
  const distance = (a: TilePoint, b: TilePoint) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

  /** The bot's tile. */
  function hereOf(state: GameState, bot: Bot): TilePoint {
    const me = state.players.find((p) => p.id === bot.id)
    return me ? tileOf(me, config) : workTile(register)
  }

  const sameSlot = (a: SlotRef | undefined, b: SlotRef) =>
    a !== undefined && a.stationId === b.stationId && a.slot === b.slot

  /** Another bot's job that claims this machine (as `field`). */
  const claimedBy = (bot: Bot, field: 'mixer' | 'lid', id: string, kinds: readonly JobKind[]) =>
    bots.some((b) => b !== bot && b.job && kinds.includes(b.job.kind) && b.job[field] === id)

  /**
   * A shaker slot with no can that no other bot is loading, nearest `from` (the fastest shaker
   * first among equally near ones), or `undefined`.
   */
  function freeShakerSlot(state: GameState, bot: Bot, from: TilePoint): SlotRef | undefined {
    const free = shakerSlots(state).filter(
      (ref) =>
        !canInSlot(state, ref.stationId, ref.slot) &&
        !bots.some(
          (b) =>
            b !== bot &&
            (b.job?.kind === 'load' || b.job?.kind === 'start') &&
            sameSlot(b.job.target, ref)
        )
    )
    const cost = (ref: SlotRef) => {
      const s = stationOf(state, ref.stationId) as Station
      return distance(from, workTile(s)) * 100 + shakerTicks(s, config) / 100
    }
    return free.sort((a, b) => cost(a) - cost(b))[0]
  }

  /** True if a player has the mixer's panel open. */
  function mixerWorking(state: GameState, mixerId: string): boolean {
    return state.players.some((p) => p.mixerLock?.stationId === mixerId)
  }

  /** True if a can's paint sells as some catalog color (whether right for its order or not). */
  const sellable = (can: Can) => matchMix(can, config).kind === 'color'
  /**
   * True if a can was poured to the end (it sells as a color, or it's too far off to become one):
   * a bot lids it either way. Not for paint stopped part way (by lights out).
   */
  const pouredOut = (can: Can) => {
    const kind = matchMix(can, config).kind
    return kind === 'color' || kind === 'custom'
  }

  /**
   * What a bot does once it has poured, if the can wouldn't sell as `color` (the panel's READY
   * light is off): pour away an ingredient poured over the sale tolerance and start again, else
   * top up what's short. `undefined` to take the can as it is (it sells, or the bot has tried
   * twice already).
   */
  function fixMix(
    state: GameState,
    lock: NonNullable<GameState['players'][number]['mixerLock']>,
    code: string,
    amount: number,
    job: Job
  ): Step | undefined {
    const can = canInSlot(state, lock.stationId, lock.slot)
    const color = colorByCode(code, config)
    const mixer = stationOf(state, lock.stationId)
    if (!can || !color || !mixer || sellsAs(can, color, config, amount)) return undefined
    if ((job.fixes ?? 0) >= 2) return undefined
    job.fixes = (job.fixes ?? 0) + 1
    job.paused = 0
    // 7.2: the order's amount, with the tolerances at that amount; 8.1: the pigments' share.
    const recipe = paintTarget(color, amount, config).ounces
    const { sale, perfect } = tolerancesAt(amount, config)
    if (INGREDIENT_IDS.some((id) => can.ounces[id] > recipe[id] + sale)) {
      // 8.1: Empty pours the base away too, so the can starts again at the base station.
      mixesRedone += 1
      job.pours = undefined
      job.basePours = undefined
      job.baseFixes = undefined
      job.target = undefined
      job.fromStation = undefined
      job.collecting = undefined
      job.parked = undefined
      return { kind: 'input', input: { ...IDLE, action: 'mixerEmpty' } }
    }
    const rate = pourRate(mixer, config)
    job.pours = INGREDIENT_IDS.filter((id) => can.ounces[id] < recipe[id] - perfect).map(
      (ingredient) => ({
        ingredient,
        ticks: Math.max(
          1,
          holdTicksFor(recipe[ingredient] - can.ounces[ingredient], rate, config) +
            pourError(aim, random)
        ),
      })
    )
    return job.pours.length > 0 ? { kind: 'wait' } : undefined
  }

  /**
   * The pours a bot makes for `amount` of `color` at `mixer`: each recipe ingredient (scaled to the
   * amount), held for the ticks its
   * ounces take at the mixer's rate, give or take the bot's error. 5.11: the pour eases in and
   * keeps running a moment after the key is let go, so the bot lets go early by the tail
   * (`holdTicksFor`).
   */
  function plannedPours(color: string, amount: number, mixer: Station | undefined) {
    const catalog = colorByCode(color, config)
    if (!catalog || !mixer) return []
    const rate = pourRate(mixer, config)
    // 7.2: each order's own amount; 8.1: the pigments' share of it.
    const recipe = recipeForAmount(catalog, amountParts(amount, config).pigments)
    return (Object.keys(recipe) as IngredientId[])
      .filter((id) => recipe[id] > 0)
      .map((ingredient) => ({
        ingredient,
        ticks: Math.max(1, holdTicksFor(recipe[ingredient], rate, config) + pourError(aim, random)),
      }))
  }

  /** Ounces in a can. */
  const pouredOunces = (can: Can) => Object.values(can.ounces).reduce((a, b) => a + b, 0)

  /**
   * The base's pours at `at` (8.1): water and resin for `amount`, each held for the ticks its
   * ounces take, give or take the bot's error.
   */
  function plannedBasePours(amount: number, at: Station) {
    const rate = pourRate(at, config)
    const parts = amountParts(amount, config)
    return (['water', 'resin'] as const).map((ingredient) => ({
      ingredient,
      ticks: Math.max(1, holdTicksFor(parts[ingredient], rate, config) + pourError(aim, random)),
    }))
  }

  /**
   * The next of `pours` at a panel: a moment to find the key, then holding it as long as planned
   * (5.11: after letting go, watching the pour run out first). `null` once they're all poured.
   */
  function nextPour(
    pours: { ingredient: PourId; ticks: number }[],
    flowing: boolean,
    job: Job
  ): Step | null {
    const next = pours[0]
    const tail = flowing && (job.held ?? 0) === 0
    if (!next) {
      if ((job.paused ?? 0) < perKey || tail) {
        job.paused = (job.paused ?? 0) + 1
        return { kind: 'wait' }
      }
      return null
    }
    if ((job.paused ?? 0) < perKey || tail) {
      job.paused = (job.paused ?? 0) + 1
      return { kind: 'wait' }
    }
    job.held = (job.held ?? 0) + 1
    if (job.held >= next.ticks) {
      pours.shift()
      job.held = 0
      job.paused = 0
    }
    return { kind: 'pour', ingredient: next.ingredient }
  }

  /**
   * At the base station's panel (8.1): pour the base's water and resin, add the sheen's scoops,
   * check the base (topping up what's short, pouring it away and starting again if over, twice at
   * most) and take the can, for the shaker.
   */
  function baseStep(
    state: GameState,
    lock: NonNullable<GameState['players'][number]['mixerLock']>,
    item: { amount: number; sheen: SheenId } | undefined,
    job: Job,
    bot: Bot
  ): Step {
    const can = canInSlot(state, lock.stationId, lock.slot)
    const at = stationOf(state, lock.stationId)
    if (!item || !can || !at || (can.state !== 'empty' && can.state !== 'base')) {
      return { kind: 'input', input: { ...IDLE, action: 'mixerTake' } }
    }
    // 8.5: back for a base left here (see below): straight to the shaker with it.
    if (job.fromStation && can.state === 'base') {
      return { kind: 'input', input: { ...IDLE, action: 'mixerTake' } }
    }
    job.fromStation = undefined
    job.basePours ??= plannedBasePours(item.amount, at)
    const pour = nextPour(job.basePours, lock.flow !== null, job)
    if (pour) return pour
    const want = scoopsForSheen(item.sheen, config)
    const parts = amountParts(item.amount, config)
    const { sale, perfect } = tolerancesAt(item.amount, config)
    const over =
      can.scoops > want || can.water > parts.water + sale || can.resin > parts.resin + sale
    if (over && (job.baseFixes ?? 0) < 2) {
      job.baseFixes = (job.baseFixes ?? 0) + 1
      job.basePours = undefined
      job.paused = 0
      mixesRedone += 1
      return { kind: 'input', input: { ...IDLE, action: 'mixerEmpty' } }
    }
    const short = (['water', 'resin'] as const).filter(
      (id) => can[id] < parts[id] - perfect && (id === 'water' || state.front.resin > 0)
    )
    if (short.length > 0 && (job.baseFixes ?? 0) < 2) {
      job.baseFixes = (job.baseFixes ?? 0) + 1
      const rate = pourRate(at, config)
      job.basePours = short.map((ingredient) => ({
        ingredient,
        ticks: Math.max(
          1,
          holdTicksFor(parts[ingredient] - can[ingredient], rate, config) + pourError(aim, random)
        ),
      }))
      return { kind: 'wait' }
    }
    if (can.scoops < want && state.front.powder > 0) {
      // 8.5: one click per scoop, a key's time apart (like finding the next canister's key).
      if ((job.paused ?? 0) < perKey) {
        job.paused = (job.paused ?? 0) + 1
        return { kind: 'wait' }
      }
      job.paused = 0
      return { kind: 'key', input: { ...IDLE, action: 'baseScoop' } }
    }
    // 8.5: no shaker slot for it now (or a sealed can waiting for one, which goes first): leave it
    // in the base station (Esc) and do something else; it's taken to a shaker once one is free.
    if ((job.item || job.stock) && !shakerFreeForBase(state, bot)) {
      pendingBases.set(can.id, job.item ?? { stock: job.stock as SheenId })
      job.parked = true
      return { kind: 'input', input: { ...IDLE, action: 'mixerCancel' } }
    }
    return { kind: 'input', input: { ...IDLE, action: 'mixerTake' } }
  }

  /**
   * 8.5: true if a base can go into a shaker now: a slot is free for it, and once mixed it can
   * leave again, so it won't hold the shaker up: a mixer is free for it, or a lid station is free
   * (so the paint in the mixers can move on). Otherwise the paint goes first: a base waiting for
   * a mixer whose paint waits for a lid station whose sealed can waits for the shaker would wait
   * for ever. Bases go first otherwise (they're short, and the paint after them is ready sooner).
   */
  function shakerFreeForBase(state: GameState, bot: Bot): boolean {
    if (freeShakerSlot(state, bot, hereOf(state, bot)) === undefined) return false
    const lidFree = stationsOf(state, 'lidStation').some((s) => !canInSlot(state, s.id, 0))
    return lidFree || freeMixer(state, bot) !== undefined
  }

  /** 8.5: the shelf bases made ahead are kept on: the front one nearest the base station. */
  function stockShelf(state: GameState): Station | undefined {
    const from = workTile(baseStation)
    return stationsOf(state, 'shelf').sort(
      (a, b) => distance(from, workTile(a)) - distance(from, workTile(b))
    )[0]
  }

  /** The tile in front of one slot of a station (8.5: a shelf has two, a tile each). */
  function slotTile(at: Station, slot: number): TilePoint {
    const point = interactionPoint(at, slot, config)
    const tile = tileOf(point, config)
    switch (at.facing) {
      case 'north':
        return { x: tile.x, y: at.y - 1 }
      case 'south':
        return { x: tile.x, y: at.y + at.height }
      case 'west':
        return { x: at.x - 1, y: tile.y }
      case 'east':
        return { x: at.x + at.width, y: tile.y }
    }
  }

  /** A press at one slot of a station. */
  function pressSlot(at: Station, slot: number, expect: FocusAction): Step {
    return {
      kind: 'act',
      tile: slotTile(at, slot),
      command: 'interact',
      expect,
      stationId: at.id,
      slot,
    }
  }

  /**
   * 8.5: mixed bases made ahead waiting on the stock shelf, with the sheen and the base of
   * `amount` (water within a fifth of an ounce), that no bot is taking.
   */
  function stockedBases(state: GameState, sheen?: SheenId, amount?: number): Can[] {
    const shelf = stockShelf(state)
    if (!shelf) return []
    const water = amount === undefined ? undefined : amountParts(amount, config).water
    return state.cans.filter(
      (c) =>
        c.location.kind === 'slot' &&
        c.location.stationId === shelf.id &&
        c.state === 'baseMixed' &&
        (sheen === undefined || c.sheen === sheen) &&
        (water === undefined || Math.abs(c.water - water) <= 20) &&
        !bots.some((b) => b.job?.canId === c.id)
    )
  }

  /**
   * 8.5: the rest of a base made ahead once it's in hands: an empty can to the base station, the
   * base to a shaker, the mixed base to a free slot of the stock shelf.
   */
  function stockStep(state: GameState, bot: Bot, job: Job, held: Can | undefined): Step {
    if (!held) {
      const mine = job.canId ? state.cans.find((c) => c.id === job.canId) : undefined
      if (job.canId && mine?.location.kind !== 'slot') return { kind: 'done' }
      if (mine && mine.location.kind === 'slot') {
        const at = stationOf(state, mine.location.stationId)
        if (at?.type === 'shaker') {
          if (!shakingDone(mine, config)) {
            if (!job.collecting && !nearlyMixed(state, mine, BASE_STAY_TICKS)) {
              pendingBases.set(mine.id, { stock: job.stock as SheenId })
              return { kind: 'done' }
            }
            return { kind: 'goto', tile: workTile(at) }
          }
          return press(at, 'pickUp')
        }
        if (job.parked || !at || at.type !== 'baseStation' || mixerWorking(state, at.id)) {
          return { kind: 'done' }
        }
        return press(at, 'openMixer')
      }
      if (state.front.emptyCans < 1) return { kind: 'done' }
      return press(canSupply, 'takeCan')
    }
    job.canId = held.id
    if (held.state === 'empty') {
      if (canInSlot(state, baseStation.id, 0) || mixerWorking(state, baseStation.id)) {
        return { kind: 'aside' }
      }
      return press(baseStation, 'place')
    }
    if (held.state === 'base') {
      const kept =
        job.target && !canInSlot(state, job.target.stationId, job.target.slot)
          ? job.target
          : undefined
      job.target = kept ?? freeShakerSlot(state, bot, hereOf(state, bot))
      const shaker = job.target && stationOf(state, job.target.stationId)
      if (!shaker) return { kind: 'aside' }
      return press(shaker, 'place')
    }
    if (held.state !== 'baseMixed') {
      job.kind = 'bin'
      return { kind: 'wait' }
    }
    const shelf = stockShelf(state)
    const slot = shelf
      ? Array.from({ length: shelf.slots }, (_, i) => i).find((i) => !canInSlot(state, shelf.id, i))
      : undefined
    if (!shelf || slot === undefined) return { kind: 'aside' }
    return pressSlot(shelf, slot, 'place')
  }

  /**
   * 8.5: a full can's base to make ahead while there's nothing more urgent (as a player would
   * prepare and stock bases in advance): the shaker free for it, the base station free, and a
   * free slot on the stock shelf for each base made ahead or on its way. Its sheen is the one
   * ordered most so far, less the bases already made ahead of it.
   */
  function stockJob(state: GameState, bot: Bot): Job | null {
    if (!options.stockBases || !productionOpen(state) || state.day.phase !== 'open') return null
    const shelf = stockShelf(state)
    if (!shelf || canInSlot(state, baseStation.id, 0) || mixerWorking(state, baseStation.id)) {
      return null
    }
    if (!shakerFreeForBase(state, bot) || state.front.emptyCans < 1) return null
    const freeSlots = Array.from({ length: shelf.slots }, (_, i) => i).filter(
      (i) => !canInSlot(state, shelf.id, i)
    ).length
    const coming =
      [...pendingBases.values()].filter((p) => 'stock' in p).length +
      bots.filter((b) => b !== bot && b.job?.kind === 'start' && b.job.stock).length
    if (coming >= freeSlots) return null
    const kept = new Map<SheenId, number>()
    for (const c of stockedBases(state))
      if (c.sheen) kept.set(c.sheen, (kept.get(c.sheen) ?? 0) + 1)
    for (const p of pendingBases.values())
      if ('stock' in p) kept.set(p.stock, (kept.get(p.stock) ?? 0) + 1)
    for (const b of bots) {
      if (b !== bot && b.job?.stock) kept.set(b.job.stock, (kept.get(b.job.stock) ?? 0) + 1)
    }
    const score = (sheen: SheenId) => (sheensOrdered.get(sheen) ?? 0) - 4 * (kept.get(sheen) ?? 0)
    const sheen = [...state.unlocks.sheens].sort((a, b) => score(b) - score(a))[0]
    if (!sheen) return null
    if (state.front.resin < amountParts(recipeUnits(config), config).resin + 50) return null
    if (state.front.powder < scoopsForSheen(sheen, config)) return null
    return { kind: 'start', stock: sheen }
  }

  /** A mixer with no can and no other bot heading for it, nearest the base station. */
  function freeMixer(state: GameState, bot: Bot): Station | undefined {
    const from = workTile(baseStation)
    return (
      stationsOf(state, 'mixer')
        .filter(
          (m) =>
            !canInSlot(state, m.id, 0) &&
            !mixerWorking(state, m.id) &&
            !claimedBy(bot, 'mixer', m.id, ['start', 'clearMixer'])
        )
        // 8.5: the least used first, then the nearest, so a second mixer takes its share of the
        // cans as players would (one free mixer is enough for most cans now).
        .sort(
          (a, b) =>
            (stationUses[a.id] ?? 0) - (stationUses[b.id] ?? 0) ||
            distance(from, workTile(a)) - distance(from, workTile(b))
        )[0]
    )
  }

  /**
   * A lid station with no can and no other bot heading for it, the one that costs the least of a
   * bot's time for a can from `from`: walking there (4 tiles a second), hammering by hand and one
   * reaction pause (the bot holds the hammer straight after placing), or for an auto-lid hammer
   * (which seals it unattended) walking there and back again later, with a reaction pause after
   * placing and another for the trip back to take the sealed can.
   */
  function freeLid(state: GameState, bot: Bot, from: TilePoint): Station | undefined {
    const pause = reaction / config.tickRate
    const walk = (s: Station) => distance(from, workTile(s)) / config.movementSpeed
    // 8.5: plus half a second for each can it has had, so the lid stations take turns.
    const cost = (s: Station) =>
      (isAutoLid(s, config)
        ? walk(s) * 2 + pause * 2
        : walk(s) + handHammerTicks(s, config) / config.tickRate + pause) +
      (stationUses[s.id] ?? 0) * 0.5
    return stationsOf(state, 'lidStation')
      .filter((s) => !canInSlot(state, s.id, 0) && !claimedBy(bot, 'lid', s.id, ['lid']))
      .sort((a, b) => cost(a) - cost(b))[0]
  }

  /** True if the shaken can in `ref` is done, or done within about the walk there. */
  function nearlyShaken(state: GameState, ref: SlotRef): boolean {
    const can = canInSlot(state, ref.stationId, ref.slot)
    const at = stationOf(state, ref.stationId)
    if (!can || can.state !== 'shaking' || !at) return false
    if (shakingDone(can, config)) return true
    // Progress counts in standard shaker ticks: this machine's ticks left.
    const standard = shakeTicks(config)
    return ((standard - can.shakeTicks) * shakerTicks(at, config)) / standard <= 40
  }

  /**
   * 8.5: true if a base in a shaker is mixed, or will be within about the walk to it (the shaker's
   * own ticks, like `nearlyShaken`).
   */
  function nearlyMixed(state: GameState, can: Can, within = 40): boolean {
    if (can.state !== 'baseShaking' && can.state !== 'baseMixed') return false
    if (shakingDone(can, config)) return true
    const at = can.location.kind === 'slot' ? stationOf(state, can.location.stationId) : undefined
    if (!at) return false
    const standard = baseShakeTicks(config)
    return ((standard - can.shakeTicks) * shakerTicks(at, config)) / shakeTicks(config) <= within
  }

  /** A press at a station (interact), expecting `expect` as the focus there. */
  function press(at: Station, expect: FocusAction, supply?: ProductId): Step {
    return {
      kind: 'act',
      tile: workTile(at),
      command: 'interact',
      expect,
      stationId: at.id,
      ...(supply ? { supply } : {}),
    }
  }

  /** Another bot is fetching this product (for this mixer, for a cartridge). */
  const fetching = (bot: Bot, product: ProductId, mixer?: string) =>
    bots.some(
      (b) =>
        b !== bot &&
        b.job?.kind === 'fetch' &&
        b.job.product === product &&
        (!isCartridge(product) || b.job.mixer === mixer)
    )

  /** A fetch job for `product` (to `mixer` for a cartridge), if the warehouse has some. */
  function fetchJob(state: GameState, bot: Bot, product: ProductId, mixer?: string): Job | null {
    if (stockAmount(state.stock, product) <= 0 || fetching(bot, product, mixer)) return null
    return { kind: 'fetch', product, ...(mixer ? { mixer } : {}) }
  }

  /**
   * What has to be fetched before a can of `color` can be made at `mixer` (5.10): a case of
   * cans, a cartridge of an ingredient its canister is short of (the recipe and an ounce to
   * spare), or (8.4) a resin cartridge or bag of powder for the base station (a full can's resin
   * and an ounce, the sheen's scoops; `sheen` `null` for a can whose base is made already).
   * `null` if nothing is missing; `'wait'` if something is but it can't be fetched now (another
   * bot is on it).
   */
  function missingFor(
    state: GameState,
    bot: Bot,
    color: string,
    sheen: SheenId | null,
    mixer: Station
  ): Job | 'wait' | null {
    const need: ProductId[] = []
    if (state.front.emptyCans < 1) need.push('emptyCans')
    if (sheen !== null) {
      if (state.front.resin < amountParts(recipeUnits(config), config).resin + 100) {
        need.push('resin')
      }
      if (state.front.powder < scoopsForSheen(sheen, config)) need.push('powder')
    }
    const catalog = colorByCode(color, config)
    const recipe = catalog ? paintTarget(catalog, recipeUnits(config), config).ounces : undefined
    const canisters = canistersOf(state.front, mixer.id)
    for (const id of INGREDIENT_IDS) {
      if (recipe && recipe[id] > 0 && canisters[id] < recipe[id] + 100) need.push(id)
    }
    if (need.length === 0) return null
    for (const product of need) {
      const job = fetchJob(state, bot, product, isCartridge(product) ? mixer.id : undefined)
      if (job) return job
    }
    return 'wait'
  }

  /**
   * A case or cartridge worth fetching while there's nothing more urgent: a front supply at or
   * below its low mark (cans at half), or an unlocked canister of a mixer at its low mark (so a
   * cartridge wastes little).
   */
  function topUpJob(state: GameState, bot: Bot): Job | null {
    if (state.front.emptyCans <= config.front.emptyCans / 2) {
      const job = fetchJob(state, bot, 'emptyCans')
      if (job) return job
    }
    // 8.4: the base station's resin canister at its low mark (a cartridge wastes little), and
    // its powder hopper at half (a bag wastes nothing), so a rush doesn't wait on them.
    if (state.front.resin <= toUnits(config.front.low.resinOunces)) {
      const job = fetchJob(state, bot, 'resin')
      if (job) return job
    }
    if (state.front.powder <= config.front.powderScoops / 2) {
      const job = fetchJob(state, bot, 'powder')
      if (job) return job
    }
    for (const m of stationsOf(state, 'mixer')) {
      const canisters = canistersOf(state.front, m.id)
      for (const id of state.unlocks.ingredients) {
        // At the canister's low mark: little is thrown away, and the next can won't wait for it.
        if (canisters[id] > toUnits(config.front.low.canisterOunces)) continue
        const job = fetchJob(state, bot, id, m.id)
        if (job) return job
      }
    }
    return null
  }

  /** The next step of a job, from the current state. */
  function plan(state: GameState, bot: Bot, job: Job): Step {
    const held = carriedCan(state, bot.id)
    switch (job.kind) {
      case 'fetch': {
        const me = state.players.find((p) => p.id === bot.id)
        const product = job.product
        if (!me || !product || held) return { kind: 'done' }
        if (me.carrying === null) {
          // Delivered (or not taken yet): take it from its shelf once.
          if (job.carried) return { kind: 'done' }
          const type = shelfTypeFor(product)
          const shelf = type ? stationsOf(state, type)[0] : undefined
          if (!shelf || stockAmount(state.stock, product) <= 0) return { kind: 'done' }
          return press(shelf, 'takeSupply', product)
        }
        job.carried = true
        const type = supplyDestination(product)
        const to = isCartridge(product)
          ? (stationOf(state, job.mixer) ?? stationsOf(state, 'mixer')[0])
          : stationsOf(state, type)[0]
        if (!to) return { kind: 'done' }
        const focus = findFocus(state, bot.id, config)
        // Can't go in now (full meanwhile, or the warehouse ran out): put it back.
        if (focus?.stationId === to.id && focus.action === 'unavailable') job.returning = true
        if (job.returning) {
          const type = shelfTypeFor(product)
          const shelf = type ? stationsOf(state, type)[0] : undefined
          return shelf ? press(shelf, 'returnSupply') : { kind: 'done' }
        }
        return press(to, supplyForm(product) === 'cartridge' ? 'installCartridge' : 'unloadCase')
      }
      case 'takeOrder':
        if (held || registerStatus(state, config).kind !== 'ready') return { kind: 'done' }
        return press(register, 'takeOrder')
      case 'unload': {
        if (held && held.state === 'finished') {
          job.carried = true
          const customer = customerFor(state, held, config)
          if (customer) {
            // Across the desk if they're coming up to collect (waiting there until they arrive),
            // else walk out to them.
            return {
              kind: 'act',
              tile: acrossDeskTile(state, customer, bot.id, config) ?? customer.tile,
              command: 'interact',
              expect: 'deliver',
              stationId: customer.id,
            }
          }
          // Nobody wants it any more (they gave up, or it's too far off to sell): throw it away.
          const armed = state.players.find((p) => p.id === bot.id)?.disposalConfirm
          return press(bin, armed ? 'confirmDispose' : 'dispose')
        }
        if (held || job.carried || !job.target) return { kind: 'done' }
        const shaker = stationOf(state, job.target.stationId)
        const inShaker = canInSlot(state, job.target.stationId, job.target.slot)
        if (!shaker || inShaker?.state !== 'shaking') return { kind: 'done' }
        // Not done yet: wait in front of it.
        if (!shakingDone(inShaker, config)) return { kind: 'goto', tile: workTile(shaker) }
        return press(shaker, 'pickUp')
      }
      case 'load': {
        if (held?.state === 'sealed') {
          // The slot it was heading for, while still free, else the nearest free one.
          const kept =
            job.target && !canInSlot(state, job.target.stationId, job.target.slot)
              ? job.target
              : undefined
          job.target = kept ?? freeShakerSlot(state, bot, hereOf(state, bot))
          const shaker = job.target
            ? stationOf(state, job.target.stationId)
            : stationsOf(state, 'shaker')[0]
          // Every shaker full: wait out of the way (the partner may need to unload one).
          if (!shaker || !job.target) return { kind: 'aside' }
          return press(shaker, 'place')
        }
        const from = stationOf(state, job.lid)
        if (held || !from || canInSlot(state, from.id, 0)?.state !== 'sealed') {
          return { kind: 'done' }
        }
        return press(from, 'pickUp')
      }
      case 'lid': {
        let dest = stationOf(state, job.lid)
        if (held && (held.state !== 'mixing' || pouredOunces(held) === 0)) {
          // 8.1: not paint to lid (a base taken from the mixer by mistake): throw it away.
          job.kind = 'bin'
          return { kind: 'wait' }
        }
        if (held) {
          if (!dest || canInSlot(state, dest.id, 0)) {
            // Its lid station was taken: another free one, else wait for one.
            job.lid = freeLid(state, bot, hereOf(state, bot))?.id
            dest = stationOf(state, job.lid)
            if (!dest) return { kind: 'aside' }
          }
          return press(dest, 'place')
        }
        const onLid = dest && canInSlot(state, dest.id, 0)
        if (onLid && dest) {
          // An auto-lid hammer seals it by itself: on to something else.
          if (onLid.state === 'sealed' || isAutoLid(dest, config)) return { kind: 'done' }
          const action = lidAction(onLid)
          if (action === 'putLid') return press(dest, 'putLid')
          if (action === 'hammer') return { kind: 'hold', tile: workTile(dest) }
          return { kind: 'done' }
        }
        // From the mixer: through its panel (Take the can) while there's room for more paint.
        if (state.players.find((p) => p.id === bot.id)?.mixerLock) {
          return { kind: 'input', input: { ...IDLE, action: 'mixerTake' } }
        }
        const source = stationOf(state, job.mixer)
        const inMixer = source && canInSlot(state, source.id, 0)
        if (!source || !inMixer || mixerWorking(state, source.id)) return { kind: 'done' }
        // 8.1: only poured paint is lidded (another bot's base may have gone in meanwhile).
        if (!pouredOut(inMixer) || bots.some((b) => b.job?.canId === inMixer.id)) {
          return { kind: 'done' }
        }
        return press(source, canTakeMorePaint(inMixer, config) ? 'openMixer' : 'pickUp')
      }
      case 'clearMixer': {
        // A can left in the mixer with no paint job (a panel closed by lights out): open the panel
        // and take it out, then throw it away.
        if (held) {
          job.kind = 'bin'
          return { kind: 'wait' }
        }
        const me = state.players.find((p) => p.id === bot.id)
        if (me?.mixerLock) return { kind: 'input', input: { ...IDLE, action: 'mixerTake' } }
        const mixer = stationOf(state, job.mixer)
        // 8.1: a base left in a shaker: taken out once mixed.
        if (mixer?.type === 'shaker' && job.target) {
          const left = canInSlot(state, mixer.id, job.target.slot)
          if (!left || (left.state !== 'baseShaking' && left.state !== 'baseMixed')) {
            return { kind: 'done' }
          }
          if (!shakingDone(left, config)) return { kind: 'goto', tile: workTile(mixer) }
          return press(mixer, 'pickUp')
        }
        const left = mixer && canInSlot(state, mixer.id, 0)
        if (!mixer || !left || mixerWorking(state, mixer.id)) return { kind: 'done' }
        // 8.1: a can poured away at the mixer (an empty can) doesn't open its panel: picked up.
        return press(mixer, canTakeMorePaint(left, config, mixer) ? 'openMixer' : 'pickUp')
      }
      case 'bin': {
        if (!held) return { kind: 'done' }
        const armed = state.players.find((p) => p.id === bot.id)?.disposalConfirm
        return press(bin, armed ? 'confirmDispose' : 'dispose')
      }
      case 'start': {
        const order = state.orders.find((o) => o.number === job.item?.order)
        const item = job.item && order?.items[job.item.index]
        const me = state.players.find((p) => p.id === bot.id)
        const lockAt = me?.mixerLock ? stationOf(state, me.mixerLock.stationId) : undefined
        // 8.5: a base made ahead is for a full can of its sheen.
        const stocking = job.stock ? { amount: recipeUnits(config), sheen: job.stock } : undefined
        if (me?.mixerLock && lockAt?.type === 'baseStation') {
          return baseStep(state, me.mixerLock, item ?? stocking, job, bot)
        }
        if (me?.mixerLock) {
          job.panelTicks = (job.panelTicks ?? 0) + 1
          const inPanel = canInSlot(state, me.mixerLock.stationId, me.mixerLock.slot)
          // 8.1: poured away (Empty takes the base too): take it back to the base station.
          if (!item || (inPanel && inPanel.state !== 'baseMixed' && inPanel.state !== 'mixing')) {
            job.panelTicks = undefined
            return { kind: 'input', input: { ...IDLE, action: 'mixerTake' } }
          }
          job.pours ??= plannedPours(
            item.color,
            item.amount,
            stationOf(state, me.mixerLock.stationId)
          )
          const pour = nextPour(job.pours, me.mixerLock.flow !== null, job)
          if (pour) return pour
          // A look at the READY light (twice at most): short of the recipe, top it up; over it,
          // pour it away and start again.
          const fix = fixMix(state, me.mixerLock, item.color, item.amount, job)
          if (fix) return fix
          // Off to the lid station with it if one is free. Else wait a moment (2 s) at the panel for
          // one, then leave it in the mixer for now (holding it would keep the bot from loading
          // or unloading the machines meanwhile).
          const lidFree = freeLid(state, bot, hereOf(state, bot)) !== undefined
          if (!lidFree && (job.waitedForLid ?? 0) < LID_WAIT_TICKS) {
            job.waitedForLid = (job.waitedForLid ?? 0) + 1
            return { kind: 'wait' }
          }
          return {
            kind: 'input',
            input: { ...IDLE, action: lidFree ? 'mixerTake' : 'mixerCancel' },
          }
        }
        if (job.panelTicks !== undefined) return { kind: 'done' }
        if (stocking) return stockStep(state, bot, job, held)
        if (!item) {
          // The customer gave up: throw the can away.
          if (held) job.kind = 'bin'
          return held ? { kind: 'wait' } : { kind: 'done' }
        }
        let mixer = stationOf(state, job.mixer)
        if (!held) {
          const mine = job.canId ? state.cans.find((c) => c.id === job.canId) : undefined
          if (job.canId && mine?.location.kind !== 'slot') return { kind: 'done' }
          if (mine && mine.location.kind === 'slot') {
            const at = stationOf(state, mine.location.stationId)
            if (at?.type === 'shaker') {
              // 8.5: its base mixing: on to something else meanwhile (it's taken out once mixed,
              // by whichever bot is free then, see `chooseJob`), unless it's nearly done.
              if (!shakingDone(mine, config)) {
                if (job.item && !job.collecting && !nearlyMixed(state, mine, BASE_STAY_TICKS)) {
                  pendingBases.set(mine.id, job.item)
                  return { kind: 'done' }
                }
                return { kind: 'goto', tile: workTile(at) }
              }
              return press(at, 'pickUp')
            }
            if (job.parked) return { kind: 'done' }
            // 8.5: a base made ahead, on the shelf.
            if (at?.type === 'shelf') return pressSlot(at, mine.location.slot, 'pickUp')
            if (at && (at.type === 'mixer' || at.type === 'baseStation')) {
              if (mixerWorking(state, at.id)) return { kind: 'done' }
              return press(at, canTakeMorePaint(mine, config, at) ? 'openMixer' : 'pickUp')
            }
            return { kind: 'done' }
          }
          // 5.10: gone from the front meanwhile (the partner took the last): pick again.
          if (state.front.emptyCans < 1) return { kind: 'done' }
          return press(canSupply, 'takeCan')
        }
        job.canId = held.id
        if (held.state === 'empty') {
          // 8.1: the base first, at the base station (its panel opens as the can goes in).
          const there = canInSlot(state, baseStation.id, 0)
          if (there || mixerWorking(state, baseStation.id)) return { kind: 'aside' }
          return press(baseStation, 'place')
        }
        if (held.state === 'base') {
          // Then mixed in a shaker: the slot it was heading for while still free, else the
          // nearest free one.
          const kept =
            job.target && !canInSlot(state, job.target.stationId, job.target.slot)
              ? job.target
              : undefined
          job.target = kept ?? freeShakerSlot(state, bot, hereOf(state, bot))
          const shaker = job.target && stationOf(state, job.target.stationId)
          if (!shaker) return { kind: 'aside' }
          return press(shaker, 'place')
        }
        if (held.state !== 'baseMixed' && held.state !== 'mixing') {
          job.kind = 'bin'
          return { kind: 'wait' }
        }
        job.target = undefined
        const inMixer = mixer && canInSlot(state, mixer.id, 0)
        if (!mixer || (inMixer && inMixer.id !== held.id) || mixerWorking(state, mixer.id)) {
          // Its mixer was taken meanwhile: another free one, else wait out of the way.
          const other = freeMixer(state, bot)
          if (!other) return { kind: 'aside' }
          job.mixer = other.id
          mixer = other
        }
        return press(mixer, 'place')
      }
    }
  }

  /** The most urgent job nobody has, for an idle bot. */
  function chooseJob(state: GameState, bot: Bot): Job | null {
    const held = carriedCan(state, bot.id)
    const here = hereOf(state, bot)
    const carrying = state.players.find((p) => p.id === bot.id)?.carrying
    if (carrying) {
      // A case or cartridge still in hands (a job ended early): take it where it goes.
      const mixer = stationsOf(state, 'mixer').find((m) => !mixerWorking(state, m.id))
      return { kind: 'fetch', product: carrying, carried: true, mixer: mixer?.id }
    }
    if (held) {
      // Something left in hands (a job ended early): carry on with it, or throw it away.
      if (held.state === 'finished') return { kind: 'unload', carried: true }
      if (held.state === 'sealed') return { kind: 'load' }
      // Freshly mixed: lid it (a bot doesn't check the cup closely; a can too far off is found
      // out at the desk).
      if (held.sheen !== null && held.state === 'mixing' && pouredOunces(held) > 0) {
        return { kind: 'lid', lid: freeLid(state, bot, here)?.id }
      }
      return { kind: 'bin' }
    }
    const takenKinds = new Set(bots.flatMap((b) => (b !== bot && b.job ? [b.job.kind] : [])))
    const me = state.players.find((p) => p.id === bot.id)
    // Head for a shaker a little before it's done (about the walk there): the furthest along
    // that no other bot is unloading.
    const unloading = (ref: SlotRef) =>
      bots.some((b) => b.job?.kind === 'unload' && sameSlot(b.job.target, ref))
    const ready = shakerSlots(state)
      .filter((ref) => !unloading(ref) && nearlyShaken(state, ref))
      .sort(
        (a, b) =>
          (canInSlot(state, b.stationId, b.slot)?.shakeTicks ?? 0) -
          (canInSlot(state, a.stationId, a.slot)?.shakeTicks ?? 0)
      )
    if (ready[0]) return { kind: 'unload', target: ready[0] }
    const lids = stationsOf(state, 'lidStation')
    // 8.5: a base mixed (or nearly) in a shaker for an order item, nobody collecting it: take it
    // to a free mixer, or out of the way of a sealed can waiting for the shaker.
    const sealedWaiting = lids.some((s) => canInSlot(state, s.id, 0)?.state === 'sealed')
    for (const [canId, pending] of pendingBases) {
      const can = state.cans.find((c) => c.id === canId)
      if (!can || can.location.kind !== 'slot') {
        pendingBases.delete(canId)
        continue
      }
      const stock = 'stock' in pending ? pending.stock : undefined
      const item = 'stock' in pending ? undefined : pending
      if (can.state === 'base' && can.location.stationId === baseStation.id) {
        // Left in the base station: to a shaker once one is free for it.
        if (mixerWorking(state, baseStation.id) || !shakerFreeForBase(state, bot)) continue
        pendingBases.delete(canId)
        return { kind: 'start', canId, fromStation: true, ...(item ? { item } : { stock }) }
      }
      if (!['baseShaking', 'baseMixed'].includes(can.state)) {
        pendingBases.delete(canId)
        continue
      }
      if (!nearlyMixed(state, can)) continue
      const mixer = freeMixer(state, bot)
      if (stock) {
        // Made ahead: for a waiting item of its sheen (a full can) if a mixer is free, else to
        // the shelf.
        const claimedNow = new Set(
          bots.flatMap((b) => (b.job?.item ? [`${b.job.item.order}/${b.job.item.index}`] : []))
        )
        for (const p of pendingBases.values())
          if (!('stock' in p)) claimedNow.add(`${p.order}/${p.index}`)
        const wanted = mixer
          ? freeItems(state, claimedNow, config).find(
              (i) => i.sheen === stock && orderItem(state, i)?.amount === recipeUnits(config)
            )
          : undefined
        pendingBases.delete(canId)
        return wanted && mixer
          ? {
              kind: 'start',
              item: { order: wanted.order, index: wanted.index },
              canId,
              collecting: true,
              mixer: mixer.id,
            }
          : { kind: 'start', stock, canId, collecting: true }
      }
      const blocking = sealedWaiting && !freeShakerSlot(state, bot, here)
      if (!mixer && !blocking) continue
      pendingBases.delete(canId)
      return { kind: 'start', item, canId, collecting: true, ...(mixer ? { mixer: mixer.id } : {}) }
    }
    // A sealed can on a lid station, and a shaker slot free for it (8.5: or about to be, a can in
    // it done or nearly, so the shaker doesn't stand idle while the paint is fetched).
    const soonFree = shakerSlots(state).some((ref) => {
      const can = canInSlot(state, ref.stationId, ref.slot)
      return can !== undefined && (nearlyShaken(state, ref) || nearlyMixed(state, can))
    })
    const sealed = lids
      .filter(
        (s) =>
          canInSlot(state, s.id, 0)?.state === 'sealed' &&
          !claimedBy(bot, 'lid', s.id, ['load']) &&
          (freeShakerSlot(state, bot, workTile(s)) || soonFree)
      )
      .sort((a, b) => distance(here, workTile(a)) - distance(here, workTile(b)))[0]
    if (sealed) return { kind: 'load', lid: sealed.id }
    if (!takenKinds.has('takeOrder') && registerStatus(state, config).kind === 'ready') {
      return { kind: 'takeOrder' }
    }
    // A can left on a lid station with its lid loose (nobody hammering it).
    const loose = lids.find((s) => {
      const can = canInSlot(state, s.id, 0)
      return (
        can !== undefined &&
        can.state !== 'sealed' &&
        !isAutoLid(s, config) &&
        !claimedBy(bot, 'lid', s.id, ['lid'])
      )
    })
    if (loose) return { kind: 'lid', lid: loose.id }
    // A can poured and left in a mixer, and a lid station free for it.
    const mixers = stationsOf(state, 'mixer')
    const full = mixers.find((m) => {
      const can = canInSlot(state, m.id, 0)
      return (
        can !== undefined &&
        !mixerWorking(state, m.id) &&
        pouredOut(can) &&
        !claimedBy(bot, 'mixer', m.id, ['lid'])
      )
    })
    const lidFor = full && freeLid(state, bot, workTile(full))
    if (full && lidFor) return { kind: 'lid', mixer: full.id, lid: lidFor.id }
    const claimed = new Set([
      ...bots.flatMap((b) => (b.job?.item ? [`${b.job.item.order}/${b.job.item.index}`] : [])),
      ...[...pendingBases.values()].flatMap((p) => ('stock' in p ? [] : [`${p.order}/${p.index}`])),
    ])
    // A can left in a mixer, not a color, that nobody is working on (its panel was closed by
    // lights out): pour it for a waiting item of its sheen if it's still empty, else clear it out.
    for (const m of mixers) {
      const inMixer = canInSlot(state, m.id, 0)
      if (
        !inMixer ||
        pouredOut(inMixer) ||
        mixerWorking(state, m.id) ||
        bots.some((b) => b.job?.canId === inMixer.id) ||
        claimedBy(bot, 'mixer', m.id, ['start', 'clearMixer'])
      ) {
        continue
      }
      const item = freeItems(state, claimed, config).find((i) => i.sheen === inMixer.sheen)
      const missing = item && missingFor(state, bot, item.color, null, m)
      if (pouredOunces(inMixer) === 0 && missing === 'wait') continue
      if (pouredOunces(inMixer) === 0 && item && missing && missing !== 'wait') return missing
      if (pouredOunces(inMixer) === 0 && item && !missing) {
        return {
          kind: 'start',
          item: { order: item.order, index: item.index },
          canId: inMixer.id,
          mixer: m.id,
        }
      }
      return { kind: 'clearMixer', mixer: m.id }
    }
    // 8.1: a base left at the base station or in a shaker (lights out mid-job) that no bot's job
    // is on: take it out (and throw it away).
    const onIt = (can: Can) => bots.some((b) => b.job?.canId === can.id) || pendingBases.has(can.id)
    for (const at of [...stationsOf(state, 'baseStation'), ...stationsOf(state, 'shaker')]) {
      for (let slot = 0; slot < at.slots; slot++) {
        const left = canInSlot(state, at.id, slot)
        if (!left || onIt(left) || mixerWorking(state, at.id)) continue
        const base = ['empty', 'base', 'baseShaking', 'baseMixed'].includes(left.state)
        if (!base || claimedBy(bot, 'mixer', at.id, ['clearMixer'])) continue
        return { kind: 'clearMixer', mixer: at.id, target: { stationId: at.id, slot } }
      }
    }
    // 8.1: a new can starts at the base station while few enough other bases are on the way; its
    // mixer is chosen once the base is mixed (a free one then), so the mixers aren't held through
    // the base's shake. 8.5: one more than the shaker slots (bases mixing for an item while their
    // bot does something else included), so the next base is ready to go in as one comes out, but
    // only one bot at a time with a base not yet in a shaker: two bots each holding a base could
    // wait on each other for ever (the shaker holding paint nobody has a free hand to take out).
    const before = (b: Bot) => {
      if (b === bot || b.job?.kind !== 'start') return false
      const can = b.job.canId ? state.cans.find((c) => c.id === b.job?.canId) : undefined
      return !can || can.state === 'empty' || can.state === 'base'
    }
    const preparing =
      bots.filter((b) => {
        if (b === bot || b.job?.kind !== 'start') return false
        const can = b.job.canId ? state.cans.find((c) => c.id === b.job?.canId) : undefined
        // A mixed base counts until it's in a mixer (held, it waits for one).
        return (
          !can ||
          ['empty', 'base', 'baseShaking'].includes(can.state) ||
          (can.state === 'baseMixed' && can.location.kind === 'player')
        )
      }).length + pendingBases.size
    const inFlight = shakerSlots(state).length + 1
    // 8.5: a base made ahead on the shelf, of an item's sheen and amount: straight to a free mixer.
    const readyMixer = freeMixer(state, bot)
    if (readyMixer) {
      for (const item of freeItems(state, claimed, config).slice(0, 3)) {
        const amount = orderItem(state, item)?.amount ?? recipeUnits(config)
        const [stocked] = stockedBases(state, item.sheen, amount)
        if (!stocked || missingFor(state, bot, item.color, null, readyMixer) !== null) continue
        return {
          kind: 'start',
          item: { order: item.order, index: item.index },
          canId: stocked.id,
          mixer: readyMixer.id,
        }
      }
    }
    const baseFree =
      preparing < inFlight &&
      !bots.some(before) &&
      !canInSlot(state, baseStation.id, 0) &&
      !mixerWorking(state, baseStation.id) &&
      !me?.mixerLock
    const mixer = baseFree
      ? (freeMixer(state, bot) ??
        stationsOf(state, 'mixer').sort(
          (a, b) => distance(here, workTile(a)) - distance(here, workTile(b))
        )[0])
      : undefined
    if (mixer) {
      // 5.10: of the oldest few items, start one the front already has everything for (as a
      // player would rather than throw away a canister's last ounces); else fetch what the
      // oldest one is missing.
      let fetch: Job | null = null
      for (const item of freeItems(state, claimed, config).slice(0, 3)) {
        const missing = missingFor(state, bot, item.color, item.sheen, mixer)
        if (missing === null) {
          return { kind: 'start', item: { order: item.order, index: item.index } }
        }
        if (missing !== 'wait') fetch ??= missing
      }
      if (fetch) return fetch
    }
    return stockJob(state, bot) ?? topUpJob(state, bot)
  }

  /** The order item a free item (`freeItems`) stands for. */
  function orderItem(state: GameState, item: { order: number; index: number }) {
    return state.orders.find((o) => o.number === item.order)?.items[item.index]
  }

  const workedTypes: readonly Station['type'][] = [
    'mixer',
    'lidStation',
    'shaker',
    'canSupply',
    'baseStation',
    'register',
  ]

  /** Where the machines (every one, bought ones included) and the register are worked from. */
  function machineTiles(state: GameState): TilePoint[] {
    return state.layout.stations.filter((s) => workedTypes.includes(s.type)).map(workTile)
  }

  /**
   * An idle bot standing where a machine (or the register) is worked steps back a tile (as a
   * person would), so it doesn't block the partner who needs it: down the store, else up it.
   */
  function stepAside(state: GameState, bot: Bot): PlayerInput {
    const me = state.players.find((p) => p.id === bot.id)
    if (!me) return IDLE
    const here = tileOf(me, config)
    if (!machineTiles(state).some((t) => t.x === here.x && t.y === here.y)) return IDLE
    for (const dy of [1, -1]) {
      const next = { x: here.x, y: here.y + dy }
      if (isSolidTile(state.layout, next.x, next.y)) continue
      return moveToward(state, bot, next, config) ?? IDLE
    }
    return IDLE
  }

  /**
   * True if `bot` should stand still for a moment to let its partner by: it's not the first bot
   * and hasn't got any closer to `tile` for a second (see `Bot.progress`).
   */
  function giveWay(state: GameState, bot: Bot, tile: TilePoint): boolean {
    const me = state.players.find((p) => p.id === bot.id)
    if (!me) return false
    const here = tileOf(me, config)
    const distance = Math.abs(here.x - tile.x) + Math.abs(here.y - tile.y)
    const target = `${tile.x},${tile.y}`
    const progress = bot.progress
    if (progress.target !== target || distance < progress.best) {
      bot.progress = { target, best: distance, ticks: 0 }
      return false
    }
    progress.ticks += 1
    // The second bot gives way after a second; the first too after three (its partner may be
    // standing idle in a narrow way, 5.10: the warehouse door).
    if (progress.ticks < config.tickRate * (bot === bots[0] ? 3 : 1)) return false
    bot.progress = { target, best: Infinity, ticks: 0 }
    const side = yieldTile(state, bot, tile)
    if (side) bot.yieldTo = { tile: side, ticks: Math.round(config.tickRate * 1.5) }
    else bot.wait = Math.round(config.tickRate / 2)
    return true
  }

  /**
   * A free tile next to the bot's, off its way to `tile` and not the partner's, to step onto and
   * let the partner by; `undefined` if there's none.
   */
  function yieldTile(state: GameState, bot: Bot, tile: TilePoint): TilePoint | undefined {
    const me = state.players.find((p) => p.id === bot.id)
    if (!me) return undefined
    const here = tileOf(me, config)
    const others = new Set(
      state.players
        .filter((p) => p.id !== bot.id)
        .map((p) => {
          const t = tileOf(p, config)
          return `${t.x},${t.y}`
        })
    )
    const ahead = nextTile(state, here, tile, new Set())
    return [
      { x: here.x, y: here.y + 1 },
      { x: here.x, y: here.y - 1 },
      { x: here.x + 1, y: here.y },
      { x: here.x - 1, y: here.y },
    ].find(
      (t) =>
        !isSolidTile(state.layout, t.x, t.y) &&
        !others.has(`${t.x},${t.y}`) &&
        !(ahead && ahead.x === t.x && ahead.y === t.y)
    )
  }

  /**
   * 7.3: a bot that has been trying to walk out of the same tile for `WEDGED_SECONDS` (sidesteps
   * and giving way included) is wedged: it walks a few steps straight in one direction, turning
   * a quarter with each try (the second bot starting opposite the first), so one of the two
   * soon frees the other. Never triggers while the bot gets anywhere.
   */
  function wriggle(bot: Bot, me: { x: number; y: number }, input: PlayerInput): void {
    const t = tileOf(me, config)
    const tile = `${t.x},${t.y}`
    const walking = input.moveX !== 0 || input.moveY !== 0
    if (!walking || tile !== bot.wedged.tile) {
      bot.wedged = { tile, ticks: 0, tries: 0 }
      return
    }
    bot.wedged.ticks += 1
    if (bot.wedged.ticks < config.tickRate * WEDGED_SECONDS) return
    const turn = (bot.wedged.tries + (bot === bots[0] ? 0 : 2)) % WRIGGLES.length
    bot.wedged = { tile, ticks: 0, tries: bot.wedged.tries + 1 }
    bot.yieldTo = null
    bot.sidestep = { ...WRIGGLES[turn], ticks: Math.round(config.tickRate * 0.75) }
  }

  function inputFor(state: GameState, bot: Bot): PlayerInput {
    if (bot.yieldTo) {
      bot.yieldTo.ticks -= 1
      const tile = bot.yieldTo.tile
      if (bot.yieldTo.ticks <= 0) bot.yieldTo = null
      return moveToward(state, bot, tile, config) ?? IDLE
    }
    if (bot.sidestep) {
      const { moveX, moveY } = bot.sidestep
      bot.sidestep.ticks -= 1
      if (bot.sidestep.ticks <= 0) bot.sidestep = null
      return { moveX, moveY }
    }
    if (bot.wait > 0) {
      bot.wait -= 1
      return IDLE
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!bot.job) bot.job = chooseJob(state, bot)
      if (!bot.job) return stepAside(state, bot)
      const step = plan(state, bot, bot.job)
      if (step.kind === 'done') {
        bot.job = null
        continue
      }
      if (step.kind === 'wait') return IDLE
      if (step.kind === 'pour') return { ...IDLE, pour: step.ingredient }
      if (step.kind === 'key') return step.input
      const holding = carriedCan(state, bot.id)
      if (
        step.kind === 'aside' &&
        holding &&
        (holding.state === 'base' || holding.state === 'baseMixed')
      ) {
        // 8.5: stuck holding a base (see `asideWithBase`): give up on it.
        bot.asideWithBase += 1
        if (bot.asideWithBase > BASE_WAIT_TICKS) {
          bot.asideWithBase = 0
          bot.job = { kind: 'bin' }
          return IDLE
        }
      } else bot.asideWithBase = 0
      if (step.kind === 'aside') return stepAside(state, bot)
      if (step.kind === 'input') {
        bot.wait = reaction
        return step.input
      }
      // Close enough already (the focus is on it, e.g. the partner stands on its tile): press.
      const early =
        step.kind === 'act' && step.expect !== 'place'
          ? findFocus(state, bot.id, config)
          : undefined
      const slotOk = (focus: { slot: number | null } | null | undefined) =>
        step.kind !== 'act' || step.slot === undefined || focus?.slot === step.slot
      const reached =
        step.kind === 'act' &&
        early?.action === step.expect &&
        early.stationId === step.stationId &&
        slotOk(early)
      const move = reached ? null : moveToward(state, bot, step.tile, config)
      if (move) return giveWay(state, bot, step.tile) ? IDLE : move
      if (step.kind === 'goto') return IDLE
      if (step.kind === 'hold') return { ...IDLE, hold: true }
      const focus = findFocus(state, bot.id, config)
      if (focus?.action !== step.expect || focus.stationId !== step.stationId || !slotOk(focus)) {
        return IDLE
      }
      // One hold at the lid station: the press puts the can down and lids it, and the key stays
      // down to hammer from the next tick.
      const lidAt = step.expect === 'place' ? stationOf(state, step.stationId) : undefined
      const lidHold = lidAt?.type === 'lidStation' && !isAutoLid(lidAt, config)
      // The second press of a throw-away must land inside the confirm window, so the first
      // gets no reaction pause (a long one would let the confirm lapse forever).
      bot.wait = step.expect === 'dispose' || lidHold ? 0 : reaction
      const action: PlayerAction = step.command
      return {
        ...IDLE,
        action,
        ...(lidHold ? { hold: true } : {}),
        ...(step.supply ? { supply: step.supply } : {}),
      }
    }
    return IDLE
  }

  let state = start
  const startedAtResults = start.day.phase === 'results' ? start.day.number : null
  let shopped: string | null = null
  let thrownAway = 0
  let ran = 0
  let workingTicks = 0
  const jobTicks: BotReport['jobTicks'] = {}
  const stationUses: Record<string, number> = {}
  for (let t = 0; t < ticks; t++) {
    // (A run that starts at the results goes on through the next day to its results.)
    if (
      options.untilResults &&
      state.day.phase === 'results' &&
      state.day.number !== startedAtResults
    ) {
      break
    }
    ran += 1
    config = upgradedConfig(baseConfig, state.upgrades)
    canSupply = station(state, 'canSupply')
    baseStation = station(state, 'baseStation')
    register = station(state, 'register')
    bin = station(state, 'disposalBin')
    if (doRestock && stockLow(state)) state = restock(state, config)
    const inputs: TickInputs = {}
    if (dayAwaitsReady(state.day)) {
      // Shop once per step, before anyone is ready (a cart change clears the ready marks).
      const step = dayStep(state.day)
      const stepKey = step ? `${step.day}/${step.step}` : null
      if (stepKey && stepKey !== shopped) {
        shopped = stepKey
        if (options.between) state = options.between(state)
        if (options.buy) state = shopFor(state, config)
      }
      // Before opening or at the results: everyone ready, then the host confirms.
      for (const p of state.players) {
        if (!options.bots.includes(p.id)) state = setDayReady(state, p.id, true)
      }
      const confirmed = confirmDay(state, config)
      if (confirmed.ok) state = confirmed.value
      for (const bot of bots) {
        if (!state.day.ready.includes(bot.id) && dayAwaitsReady(state.day)) {
          inputs[bot.id] = {
            ...IDLE,
            action: 'dayReady',
            ready: true,
            readyFor: dayStep(state.day) ?? undefined,
          }
        }
      }
    }
    for (const bot of bots) {
      if (inputs[bot.id]) continue
      const input = inputFor(state, bot)
      inputs[bot.id] = input
      const me = state.players.find((p) => p.id === bot.id)
      if (me && (input.moveX !== 0 || input.moveY !== 0) && !bot.sidestep && !bot.yieldTo) {
        if (me.x === bot.last.x && me.y === bot.last.y) bot.stuck += 1
        else bot.stuck = 0
        if (bot.stuck > 6) {
          bot.stuck = 0
          bot.sidestep = sidestep(state, me, input, bot.id === 'p1' ? -1 : 1, config)
        }
      }
      if (me) wriggle(bot, me, input)
      if (me) bot.last = { x: me.x, y: me.y }
    }
    const before = state
    if (productionOpen(state)) {
      workingTicks += 1
      for (const bot of bots) {
        const kind = bot.job?.kind ?? 'idle'
        jobTicks[kind] = (jobTicks[kind] ?? 0) + 1
      }
    }
    state = tick(state, inputs, config)
    options.onTick?.(state)
    // A cartridge put in a mixer: out of the bot's hands, and the warehouse's ounces went down.
    for (const p of before.players) {
      const product = p.carrying
      if (!product || !isCartridge(product)) continue
      const now = state.players.find((q) => q.id === p.id)
      if (now?.carrying === null && state.stock.ounces[product] < before.stock.ounces[product]) {
        cartridgesInstalled += 1
      }
    }
    const was = new Map(before.cans.map((c) => [c.id, c.location]))
    for (const can of state.cans) {
      const at = can.location
      const old = was.get(can.id)
      if (at.kind !== 'slot') continue
      if (old?.kind === 'slot' && old.stationId === at.stationId && old.slot === at.slot) continue
      stationUses[at.stationId] = (stationUses[at.stationId] ?? 0) + 1
    }
    const gone = before.cans.length - state.cans.length
    const sold = state.stats.cansSold - before.stats.cansSold
    if (gone > sold) thrownAway += gone - sold
    const kept = new Set(state.cans.map((c) => c.id))
    offCans += before.cans.filter(
      (c) => !kept.has(c.id) && c.state === 'finished' && !sellable(c)
    ).length

    const slots = shakerSlots(state)
    const shaking = slots.filter((ref) => {
      const can = canInSlot(state, ref.stationId, ref.slot)
      // 8.1: the base's open shake counts too.
      return (can?.state === 'shaking' || can?.state === 'baseShaking') && !shakingDone(can, config)
    }).length
    report.shakerBusyTicks += shaking / Math.max(1, slots.length)
    const inShaker = slots[0] && canInSlot(state, slots[0].stationId, slots[0].slot)
    if (options.trace && state.tick % 10 === 0 && shaking === 0) {
      options.trace(
        `${state.tick} shaker:${inShaker?.state ?? '-'} ` +
          bots
            .map((b) => {
              const p = state.players.find((pl) => pl.id === b.id)
              return `${b.id}:${b.job?.kind ?? 'idle'}@${p ? tileOf(p, config).x + ',' + tileOf(p, config).y : ''} held:${carriedCan(state, b.id)?.state ?? '-'}`
            })
            .join(' ') +
          ` mixers:${stationsOf(state, 'mixer')
            .map((m) => canInSlot(state, m.id, 0)?.state ?? '-')
            .join('/')} lids:${stationsOf(state, 'lidStation')
            .map((l) => canInSlot(state, l.id, 0)?.state ?? '-')
            .join(
              '/'
            )} reg:${registerStatus(state, config).kind} todo:${freeItems(state, new Set()).length} shelf:${[0, 1].map((i) => canInSlot(state, 'shelf-1', i)?.sheen ?? '-').join('/')} pending:${pendingBases.size}`
      )
    }
    for (const c of state.customers) {
      if (!arrivedAt.has(c.id)) {
        arrivedAt.set(c.id, state.tick)
        report.customersArrived += 1
      }
      const was = before.customers.find((b) => b.id === c.id)
      if (c.phase === 'ordering' && was?.phase === 'queueing') {
        report.queueSeconds.push(
          (state.tick - (arrivedAt.get(c.id) ?? state.tick)) / config.tickRate
        )
      }
      if (c.phase === 'leaving' && !leaving.has(c.id)) {
        leaving.add(c.id)
        if (c.exit === 'happy') {
          report.customersServed += 1
          report.patienceLeft.push(c.patience / Math.max(1, c.patienceTotal))
          const shape = c.orderNumber !== null ? orderShape.get(c.orderNumber) : undefined
          if (shape) {
            report.served.push({
              ...shape,
              patienceLeft: c.patience / Math.max(1, c.patienceTotal),
            })
          }
          const placed = c.orderNumber !== null ? orderPlaced.get(c.orderNumber) : undefined
          if (placed !== undefined)
            report.orderSeconds.push((state.tick - placed) / config.tickRate)
        } else if (c.orderNumber === null) report.lostInQueue += 1
        else report.lostWaiting += 1
      }
    }
    for (const o of state.orders) {
      if (!orderPlaced.has(o.number)) {
        orderPlaced.set(o.number, o.placedTick)
        for (const item of o.items)
          sheensOrdered.set(item.sheen, (sheensOrdered.get(item.sheen) ?? 0) + 1)
        orderShape.set(o.number, {
          cans: o.items.length,
          amounts: o.items.map((item) => item.amount),
          complexity: Math.max(
            ...o.items.map((item) => {
              const color = colorByCode(item.color, config)
              return color ? complexity(recipeOunces(color)) : 1
            })
          ),
        })
        report.ordersTaken += 1
      }
    }
  }

  return {
    ticks: ran,
    customersArrived: report.customersArrived,
    ordersTaken: report.ordersTaken,
    customersServed: report.customersServed,
    lostInQueue: report.lostInQueue,
    lostWaiting: report.lostWaiting,
    cansSold: state.stats.cansSold,
    cansThrownAway: thrownAway,
    perfectMixes: state.stats.perfectMixes - start.stats.perfectMixes,
    refusedCans: offCans,
    mixesRedone,
    cartridgesInstalled,
    orderSeconds: report.orderSeconds,
    queueSeconds: report.queueSeconds,
    patienceLeft: report.patienceLeft,
    served: report.served,
    shakerBusy: report.shakerBusyTicks / Math.max(1, workingTicks),
    jobTicks,
    stationUses,
    state,
  }
}
