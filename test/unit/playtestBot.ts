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
  lidAction,
  recipeOunces,
  registerStatus,
  productionOpen,
  restock,
  setDayReady,
  shakeTicks,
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
  type ProductId,
  type SheenId,
  type Station,
  type TickInputs,
  type TilePoint,
  creditOfferProblem,
  isAutoLid,
} from '@/src/sim'

/*
 * A playtest bot: drives one or both players through the real sim (`tick`) the way a competent
 * human would, so tuning (arrival rate, patience) can be measured instead of guessed. It walks
 * the store's tiles at the real walking speed (one axis at a time, so a little slower than a
 * human cutting corners), presses the same single interact key a keyboard player does, waits a
 * "reaction time" after each press, and spends a few ticks per key in the mixer panel. At the lid
 * station it presses and keeps holding (one hold lids and hammers), as a player would.
 *
 * Each idle bot picks the most urgent free job (each job claims the machines it uses, so two bots
 * never work the same machine slot): take a shaken can out of a shaker and deliver it, load a
 * sealed can into a free shaker slot, take an order, lid and hammer a poured can, or start a new
 * can for an order item no can is on yet. The bots use every machine in the store, bought ones
 * included (4.7): every shaker slot (the nearest free one), every mixer (the free one nearest the
 * sheen supply) and every lid station (the one that costs the least time: an auto-lid hammer
 * seals the can by itself, so the bot puts the can in and goes on to something else, but someone
 * walks back for it later).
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
  /** Ticks per key in the mixer panel (4 pours and Enter). Default 4 (0.2 s). */
  panelTicksPerKey?: number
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
  /** Seconds from an order being placed to its last can delivered, for served orders. */
  orderSeconds: number[]
  /** Seconds a customer queued before their order was taken. */
  queueSeconds: number[]
  /** Share of patience left when served. */
  patienceLeft: number[]
  /**
   * Every served order: its cans, the complexity of its hardest color, and the share of patience
   * left when it completed.
   */
  served: { cans: number; complexity: number; patienceLeft: number }[]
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

export type JobKind = 'unload' | 'load' | 'takeOrder' | 'lid' | 'start' | 'bin' | 'clearMixer'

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
  /** For `unload` and `load`: the shaker slot. */
  target?: SlotRef
  /** For `start` and `clearMixer`: the mixer; for `lid`: the mixer the can comes from, if any. */
  mixer?: string
  /** For `lid`: the lid station it goes on; for `load`: the lid station it comes from. */
  lid?: string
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
  last: { x: number; y: number }
  /**
   * Getting nearer the tile it's walking to: the closest it has been (in tiles, Manhattan) and
   * for how many ticks it hasn't got any closer. Two bots walking towards each other can each
   * step round the other the same way at once, forever; the second bot then gives way.
   */
  progress: { target: string; best: number; ticks: number }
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
      sheen?: SheenId
    }
  | { kind: 'hold'; tile: TilePoint }
  | { kind: 'input'; input: PlayerInput }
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

/** Next tile on a shortest walkable path from `from` to `to` (BFS), avoiding `blocked`. */
function nextTile(
  state: GameState,
  from: TilePoint,
  to: TilePoint,
  blocked: ReadonlySet<string>
): TilePoint | null {
  const key = (t: TilePoint) => `${t.x},${t.y}`
  const prev = new Map<string, TilePoint | null>([[key(to), null]])
  const queue: TilePoint[] = [to]
  while (queue.length > 0) {
    const t = queue.shift() as TilePoint
    if (t.x === from.x && t.y === from.y) {
      return prev.get(key(t)) ?? to
    }
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]) {
      const n = { x: t.x + dx, y: t.y + dy }
      if (prev.has(key(n)) || isSolidTile(state.layout, n.x, n.y)) continue
      if (blocked.has(key(n)) && !(n.x === from.x && n.y === from.y)) continue
      prev.set(key(n), t)
      queue.push(n)
    }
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
  const cx = center(tile.x, config)
  const cy = center(tile.y, config)
  if (Math.abs(me.x - cx) < step && Math.abs(me.y - cy) < step) return null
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
    const found = nextTile(state, here, tile, blocked)
    if (!found) return IDLE
    next = found
  }
  const offX = me.x - center(here.x, config)
  const offY = me.y - center(here.y, config)
  if (next.x !== here.x) {
    if (Math.abs(offY) >= step) return { moveX: 0, moveY: sign(-offY) }
    return { moveX: sign(next.x - here.x), moveY: 0 }
  }
  if (next.y !== here.y) {
    if (Math.abs(offX) >= step) return { moveX: sign(-offX), moveY: 0 }
    return { moveX: 0, moveY: sign(next.y - here.y) }
  }
  // Same tile: straighten up to its centre, the farther axis first.
  if (Math.abs(me.x - cx) >= Math.abs(me.y - cy)) return { moveX: sign(cx - me.x), moveY: 0 }
  return { moveX: 0, moveY: sign(cy - me.y) }
}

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

function pourList(color: string, config: Config): IngredientId[] {
  const catalog = colorByCode(color, config)
  if (!catalog) return []
  const ounces = recipeOunces(catalog)
  const list: IngredientId[] = []
  for (const ingredient of config.ingredients) {
    for (let i = 0; i < ounces[ingredient.id]; i++) list.push(ingredient.id)
  }
  return list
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
 * True if the supplies (less what the mixers still have to pour) make this color and sheen now:
 * customers order unlocked paint whether it's in stock or not (3.6), and the bots skip what they
 * can't make rather than wait for it.
 */
function canMake(state: GameState, color: string, sheen: SheenId, config: Config): boolean {
  const recipe = colorByCode(color, config)?.recipe ?? {}
  if (state.stock.sheens[sheen] <= 0) return false
  const queued = state.pours.flatMap((p) => p.queue)
  return Object.entries(recipe).every(([id, oz]) => {
    const ingredient = id as IngredientId
    if (!oz) return true
    if (!state.unlocks.ingredients.includes(ingredient)) return false
    const left = state.stock.ounces[ingredient] - queued.filter((q) => q === id).length
    return left >= oz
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
    state.unlocks.sheens.some((sheen) => s.sheens[sheen] < 2) ||
    state.unlocks.ingredients.some((i) => s.ounces[i] < 8)
  )
}

/**
 * How much of each unlocked supply the bots' shopping (`shopFor`) aims to hold, from the forecast
 * the shop shows (at the results, tomorrow's, with what tomorrow unlocks): twice the forecast's
 * high estimate (empty cans: the forecast's cans; sheens and ingredients: their share), each sheen
 * at most an even share of the store's sheen storage.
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
    const sheen = forecast.sheens.find((x) => x.id === product)
    // All sheens share their storage: keep no more than an even share of it of each.
    if (sheen) return Math.min(sheen.max * 2, Math.floor(room.sheenUnits / forecast.sheens.length))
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
      : ((
          forecast.sheens.find((x) => x.id === product) ??
          forecast.ingredients.find((x) => x.id === product)
        )?.max ?? 0)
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
  // One package per product per pass, so a shared limit (all sheens share their storage) is
  // split fairly instead of going to whichever comes first.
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
  config: Config = CONFIG
): BotReport {
  const reaction = options.reactionTicks ?? 6
  const perKey = options.panelTicksPerKey ?? 4
  const doRestock = options.restock ?? true
  const bots: Bot[] = options.bots.map((id) => {
    const p = start.players.find((pl) => pl.id === id)
    return {
      id,
      job: null,
      wait: 0,
      stuck: 0,
      sidestep: null,
      last: { x: p?.x ?? 0, y: p?.y ?? 0 },
      progress: { target: '', best: Infinity, ticks: 0 },
    }
  })

  const canSupply = station(start, 'canSupply')
  const sheenSupply = station(start, 'sheenSupply')
  const register = station(start, 'register')
  const bin = station(start, 'disposalBin')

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
  const orderShape = new Map<number, { cans: number; complexity: number }>()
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
        !bots.some((b) => b !== bot && b.job?.kind === 'load' && sameSlot(b.job.target, ref))
    )
    const cost = (ref: SlotRef) => {
      const s = stationOf(state, ref.stationId) as Station
      return distance(from, workTile(s)) * 100 + shakerTicks(s, config) / 100
    }
    return free.sort((a, b) => cost(a) - cost(b))[0]
  }

  /** True if the mixer is pouring or a player has its panel open. */
  function mixerWorking(state: GameState, mixerId: string): boolean {
    return (
      state.pours.some((p) => p.stationId === mixerId) ||
      state.players.some((p) => p.mixerLock?.stationId === mixerId)
    )
  }

  /** Ounces in a can. */
  const pouredOunces = (can: Can) => Object.values(can.ounces).reduce((a, b) => a + b, 0)

  /** A mixer with no can and no other bot heading for it, nearest the sheen supply. */
  function freeMixer(state: GameState, bot: Bot): Station | undefined {
    const from = workTile(sheenSupply)
    return stationsOf(state, 'mixer')
      .filter(
        (m) =>
          !canInSlot(state, m.id, 0) &&
          !mixerWorking(state, m.id) &&
          !claimedBy(bot, 'mixer', m.id, ['start', 'clearMixer'])
      )
      .sort((a, b) => distance(from, workTile(a)) - distance(from, workTile(b)))[0]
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
    const cost = (s: Station) =>
      isAutoLid(s, config) ? walk(s) * 2 + pause * 2 : walk(s) + config.hammerSeconds + pause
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

  /** A press at a station (interact), expecting `expect` as the focus there. */
  function press(at: Station, expect: FocusAction, sheen?: SheenId): Step {
    return {
      kind: 'act',
      tile: workTile(at),
      command: 'interact',
      expect,
      stationId: at.id,
      ...(sheen ? { sheen } : {}),
    }
  }

  /** The next step of a job, from the current state. */
  function plan(state: GameState, bot: Bot, job: Job): Step {
    const held = carriedCan(state, bot.id)
    switch (job.kind) {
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
          // Nobody wants it any more (they gave up): throw it away.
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
          const action = lidAction(onLid, config)
          if (action === 'putLid') return press(dest, 'putLid')
          if (action === 'hammer') return { kind: 'hold', tile: workTile(dest) }
          return { kind: 'done' }
        }
        const source = stationOf(state, job.mixer)
        const inMixer = source && canInSlot(state, source.id, 0)
        if (!source || !inMixer || mixerWorking(state, source.id)) return { kind: 'done' }
        return press(source, 'pickUp')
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
        if (!mixer || !canInSlot(state, mixer.id, 0) || mixerWorking(state, mixer.id)) {
          return { kind: 'done' }
        }
        return press(mixer, 'openMixer')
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
        if (me?.mixerLock) {
          job.panelTicks = (job.panelTicks ?? 0) + 1
          if (!item || job.panelTicks < perKey * 5) return { kind: 'wait' }
          return {
            kind: 'input',
            input: { ...IDLE, action: 'mixerDispense', pours: pourList(item.color, config) },
          }
        }
        if (job.panelTicks !== undefined) return { kind: 'done' }
        if (!item) {
          // The customer gave up: throw the can away.
          if (held) job.kind = 'bin'
          return held ? { kind: 'wait' } : { kind: 'done' }
        }
        let mixer = stationOf(state, job.mixer)
        const inMixer = mixer && canInSlot(state, mixer.id, 0)
        if (!held) {
          if (job.canId && mixer && inMixer?.id === job.canId) return press(mixer, 'openMixer')
          if (job.canId) return { kind: 'done' }
          return press(canSupply, 'takeCan')
        }
        job.canId = held.id
        if (held.sheen === null) return press(sheenSupply, 'chooseSheen', item.sheen)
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
    if (held) {
      // Something left in hands (a job ended early): carry on with it, or throw it away.
      if (held.state === 'finished') return { kind: 'unload', carried: true }
      if (held.state === 'sealed') return { kind: 'load' }
      if (held.sheen !== null && pouredOunces(held) === config.canSizeOunces) {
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
    // A sealed can on a lid station, and a shaker slot free for it.
    const sealed = lids
      .filter(
        (s) =>
          canInSlot(state, s.id, 0)?.state === 'sealed' &&
          !claimedBy(bot, 'lid', s.id, ['load']) &&
          freeShakerSlot(state, bot, workTile(s))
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
    // A full can in a mixer, and a lid station free for it.
    const mixers = stationsOf(state, 'mixer')
    const full = mixers.find((m) => {
      const can = canInSlot(state, m.id, 0)
      return (
        can !== undefined &&
        !mixerWorking(state, m.id) &&
        pouredOunces(can) === config.canSizeOunces &&
        !claimedBy(bot, 'mixer', m.id, ['lid'])
      )
    })
    const lidFor = full && freeLid(state, bot, workTile(full))
    if (full && lidFor) return { kind: 'lid', mixer: full.id, lid: lidFor.id }
    const claimed = new Set(
      bots.flatMap((b) => (b.job?.item ? [`${b.job.item.order}/${b.job.item.index}`] : []))
    )
    // A can left in a mixer, not full, that nobody is working on (its panel was closed by lights
    // out): pour it for a waiting item of its sheen if it's still empty, else clear it out.
    for (const m of mixers) {
      const inMixer = canInSlot(state, m.id, 0)
      if (
        !inMixer ||
        pouredOunces(inMixer) >= config.canSizeOunces ||
        mixerWorking(state, m.id) ||
        bots.some((b) => b.job?.canId === inMixer.id) ||
        claimedBy(bot, 'mixer', m.id, ['start', 'clearMixer'])
      ) {
        continue
      }
      const item = freeItems(state, claimed, config).find((i) => i.sheen === inMixer.sheen)
      if (pouredOunces(inMixer) === 0 && item) {
        return {
          kind: 'start',
          item: { order: item.order, index: item.index },
          canId: inMixer.id,
          mixer: m.id,
        }
      }
      return { kind: 'clearMixer', mixer: m.id }
    }
    const mixer = !me?.mixerLock ? freeMixer(state, bot) : undefined
    if (mixer) {
      const [item] = freeItems(state, claimed, config)
      if (item && state.stock.emptyCans > 0) {
        return { kind: 'start', item: { order: item.order, index: item.index }, mixer: mixer.id }
      }
    }
    return null
  }

  const workedTypes: readonly Station['type'][] = [
    'mixer',
    'lidStation',
    'shaker',
    'canSupply',
    'sheenSupply',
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
    if (progress.ticks < config.tickRate || bot === bots[0]) return false
    bot.progress = { target, best: Infinity, ticks: 0 }
    bot.wait = Math.round(config.tickRate / 2)
    return true
  }

  function inputFor(state: GameState, bot: Bot): PlayerInput {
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
      if (step.kind === 'aside') return stepAside(state, bot)
      if (step.kind === 'input') {
        bot.wait = reaction
        return step.input
      }
      const move = moveToward(state, bot, step.tile, config)
      if (move) return giveWay(state, bot, step.tile) ? IDLE : move
      if (step.kind === 'goto') return IDLE
      if (step.kind === 'hold') return { ...IDLE, hold: true }
      const focus = findFocus(state, bot.id, config)
      if (focus?.action !== step.expect || focus.stationId !== step.stationId) return IDLE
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
        ...(step.sheen ? { sheen: step.sheen } : {}),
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
      if (me && (input.moveX !== 0 || input.moveY !== 0) && !bot.sidestep) {
        if (me.x === bot.last.x && me.y === bot.last.y) bot.stuck += 1
        else bot.stuck = 0
        if (bot.stuck > 6) {
          bot.stuck = 0
          bot.sidestep = sidestep(state, me, input, bot.id === 'p1' ? -1 : 1, config)
        }
      }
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

    const slots = shakerSlots(state)
    const shaking = slots.filter((ref) => {
      const can = canInSlot(state, ref.stationId, ref.slot)
      return can?.state === 'shaking' && !shakingDone(can, config)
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
            )} reg:${registerStatus(state, config).kind} todo:${freeItems(state, new Set()).length}`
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
        orderShape.set(o.number, {
          cans: o.items.length,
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
