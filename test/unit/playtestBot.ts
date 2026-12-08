import {
  CONFIG,
  PRODUCT_IDS,
  canInSlot,
  changeCart,
  dayForecast,
  earnUnlocks,
  forecastDayNumber,
  packSizes,
  productUnlocked,
  projectedStock,
  stockAmount,
  canMatchesItem,
  carriedCan,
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
} from '@/src/sim'

/*
 * A playtest bot: drives one or both players through the real sim (`tick`) the way a competent
 * human would, so tuning (arrival rate, patience) can be measured instead of guessed. It walks
 * the store's tiles at the real walking speed (one axis at a time, so a little slower than a
 * human cutting corners), presses the same single interact key a keyboard player does, waits a
 * "reaction time" after each press, and spends a few ticks per key in the mixer panel. At the lid
 * station it presses and keeps holding (one hold lids and hammers), as a player would.
 *
 * Each idle bot picks the most urgent free job (only one bot per job, since each job uses one
 * machine, except that each shaker slot has its own unload job): take a shaken can out of a
 * shaker and deliver it, load a sealed can into a free shaker slot, take an order, lid and hammer
 * a poured can, or start a new can for an order item no can is on yet. The bots use every shaker
 * in the store (bought ones included), but only the first mixer and lid station.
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
  /** The final state, for further checks. */
  state: GameState
}

type JobKind = 'unload' | 'load' | 'takeOrder' | 'lid' | 'start' | 'bin' | 'clearMixer'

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
 * A simple buy-what-runs-low policy, as player p1 through the shared cart (taking the supplier
 * credit first when it's offered), from the forecast the shop shows (at the results, tomorrow's,
 * with what tomorrow unlocks): each unlocked supply is topped up towards twice the forecast's high
 * estimate (empty cans: the forecast's cans; sheens and ingredients: their share), each sheen to
 * at most an even share of the sheen storage. One package per product per pass, the largest that
 * doesn't overshoot (smaller ones if it doesn't fit), until the target, the storage room or the
 * cash stops it. Reasonable, not perfect: it ignores which colors are popular and spends nothing
 * on equipment or the shelf.
 */
export function shopFor(state: GameState, config: Config = CONFIG): GameState {
  const step = dayStep(state.day)
  if (!step) return state
  // The forecast the shop shows: at the results, for tomorrow with what it will unlock.
  const forecastDay = forecastDayNumber(state.day)
  const unlocks =
    state.day.phase === 'results'
      ? earnUnlocks(state.unlocks, forecastDay, state.stats, config).unlocks
      : state.unlocks
  const forecast = dayForecast(forecastDay, unlocks, config)
  const target = (product: ProductId): number => {
    if (product === 'emptyCans') return forecast.cans.max * 2
    const sheen = forecast.sheens.find((x) => x.id === product)
    // All sheens share their storage: keep no more than an even share of it of each.
    if (sheen) {
      return Math.min(
        sheen.max * 2,
        Math.floor(config.stockCapacity.sheenUnits / forecast.sheens.length)
      )
    }
    return (forecast.ingredients.find((x) => x.id === product)?.max ?? 0) * 2
  }
  let next = state
  // Stuck (no paint can be made, nothing affordable): take the supplier credit's kit.
  if (creditOfferProblem(next, config) === null) {
    const taken = changeCart(next, 'p1', { step, product: 'credit', pack: 0, delta: 1 }, config)
    if (taken.ok) next = taken.value
  }
  // One package per product per pass, so a shared limit (all sheens share their storage) is
  // split fairly instead of going to whichever comes first.
  const products = PRODUCT_IDS.filter((product) => productUnlocked(next.unlocks, product))
  const full = new Set<ProductId>()
  for (let pass = 0; pass < 40 && full.size < products.length; pass++) {
    for (const product of products) {
      if (full.has(product)) continue
      const have = stockAmount(projectedStock(next.stock, next.day.cart, config), product)
      const missing = target(product) - have
      if (missing <= 0) {
        full.add(product)
        continue
      }
      // The largest package that doesn't overshoot, else smaller ones while it doesn't fit.
      let pack = 0
      packSizes(product, config).forEach((units, i) => {
        if (units <= missing) pack = i
      })
      let bought = false
      for (; pack >= 0 && !bought; pack--) {
        const changed = changeCart(next, 'p1', { step, product, pack, delta: 1 }, config)
        if (changed.ok) {
          next = changed.value
          bought = true
        }
      }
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

  const mixer = station(start, 'mixer')
  const lid = station(start, 'lidStation')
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

  /** Every shaker slot in the store (machines bought during the run included). */
  function shakerSlots(state: GameState): SlotRef[] {
    return state.layout.stations
      .filter((s) => s.type === 'shaker')
      .flatMap((s) => Array.from({ length: s.slots }, (_, slot) => ({ stationId: s.id, slot })))
  }

  function stationOf(state: GameState, id: string): Station | undefined {
    return state.layout.stations.find((s) => s.id === id)
  }

  const sameSlot = (a: SlotRef | undefined, b: SlotRef) =>
    a !== undefined && a.stationId === b.stationId && a.slot === b.slot

  /** A shaker slot with no can that no other bot is loading, or `undefined`. */
  function freeShakerSlot(state: GameState, bot: Bot): SlotRef | undefined {
    return shakerSlots(state).find(
      (ref) =>
        !canInSlot(state, ref.stationId, ref.slot) &&
        !bots.some((b) => b !== bot && b.job?.kind === 'load' && sameSlot(b.job.target, ref))
    )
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

  /** The next step of a job, from the current state. */
  function plan(state: GameState, bot: Bot, job: Job): Step {
    const held = carriedCan(state, bot.id)
    const inMixer = canInSlot(state, mixer.id, 0)
    const onLid = canInSlot(state, lid.id, 0)
    const pouring = state.pours.some((p) => p.stationId === mixer.id)
    switch (job.kind) {
      case 'takeOrder':
        if (held || registerStatus(state, config).kind !== 'ready') return { kind: 'done' }
        return {
          kind: 'act',
          tile: workTile(register),
          command: 'interact',
          expect: 'takeOrder',
          stationId: register.id,
        }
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
          return {
            kind: 'act',
            tile: workTile(bin),
            command: 'interact',
            expect: armed ? 'confirmDispose' : 'dispose',
            stationId: bin.id,
          }
        }
        if (held || job.carried || !job.target) return { kind: 'done' }
        const shaker = stationOf(state, job.target.stationId)
        const inShaker = canInSlot(state, job.target.stationId, job.target.slot)
        if (!shaker || inShaker?.state !== 'shaking') return { kind: 'done' }
        // Not done yet: wait in front of it.
        if (!shakingDone(inShaker, config)) return { kind: 'goto', tile: workTile(shaker) }
        return {
          kind: 'act',
          tile: workTile(shaker),
          command: 'interact',
          expect: 'pickUp',
          stationId: shaker.id,
        }
      }
      case 'load':
        if (held?.state === 'sealed') {
          // The slot it was heading for, while still free, else any free one.
          const kept =
            job.target && !canInSlot(state, job.target.stationId, job.target.slot)
              ? job.target
              : undefined
          job.target = kept ?? freeShakerSlot(state, bot)
          const shaker = job.target
            ? stationOf(state, job.target.stationId)
            : state.layout.stations.find((s) => s.type === 'shaker')
          if (!shaker) return { kind: 'wait' }
          // Every shaker full: wait in front of one.
          if (!job.target) return { kind: 'goto', tile: workTile(shaker) }
          return {
            kind: 'act',
            tile: workTile(shaker),
            command: 'interact',
            expect: 'place',
            stationId: shaker.id,
          }
        }
        if (held || onLid?.state !== 'sealed') return { kind: 'done' }
        return {
          kind: 'act',
          tile: workTile(lid),
          command: 'interact',
          expect: 'pickUp',
          stationId: lid.id,
        }
      case 'lid': {
        if (onLid && onLid.state === 'sealed') return { kind: 'done' }
        if (onLid) {
          const action = lidAction(onLid, config)
          if (action === 'putLid') {
            return {
              kind: 'act',
              tile: workTile(lid),
              command: 'interact',
              expect: 'putLid',
              stationId: lid.id,
            }
          }
          if (action === 'hammer') return { kind: 'hold', tile: workTile(lid) }
          return { kind: 'done' }
        }
        if (held) {
          return {
            kind: 'act',
            tile: workTile(lid),
            command: 'interact',
            expect: 'place',
            stationId: lid.id,
          }
        }
        if (!inMixer || pouring) return { kind: 'done' }
        return {
          kind: 'act',
          tile: workTile(mixer),
          command: 'interact',
          expect: 'pickUp',
          stationId: mixer.id,
        }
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
        if (!inMixer || pouring) return { kind: 'done' }
        return {
          kind: 'act',
          tile: workTile(mixer),
          command: 'interact',
          expect: 'openMixer',
          stationId: mixer.id,
        }
      }
      case 'bin': {
        if (!held) return { kind: 'done' }
        const armed = state.players.find((p) => p.id === bot.id)?.disposalConfirm
        return {
          kind: 'act',
          tile: workTile(bin),
          command: 'interact',
          expect: armed ? 'confirmDispose' : 'dispose',
          stationId: bin.id,
        }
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
        if (!held) {
          if (job.canId && inMixer?.id === job.canId) {
            return {
              kind: 'act',
              tile: workTile(mixer),
              command: 'interact',
              expect: 'openMixer',
              stationId: mixer.id,
            }
          }
          if (job.canId) return { kind: 'done' }
          return {
            kind: 'act',
            tile: workTile(canSupply),
            command: 'interact',
            expect: 'takeCan',
            stationId: canSupply.id,
          }
        }
        job.canId = held.id
        if (held.sheen === null) {
          return {
            kind: 'act',
            tile: workTile(sheenSupply),
            command: 'interact',
            expect: 'chooseSheen',
            stationId: sheenSupply.id,
            sheen: item.sheen,
          }
        }
        if (inMixer) return { kind: 'goto', tile: workTile(mixer) }
        return {
          kind: 'act',
          tile: workTile(mixer),
          command: 'interact',
          expect: 'place',
          stationId: mixer.id,
        }
      }
    }
  }

  /** The most urgent job nobody has, for an idle bot. */
  function chooseJob(state: GameState, bot: Bot): Job | null {
    const held = carriedCan(state, bot.id)
    if (held) {
      // Something left in hands (a job ended early): carry on with it, or throw it away.
      if (held.state === 'finished') return { kind: 'unload', carried: true }
      if (held.state === 'sealed') return { kind: 'load' }
      return { kind: 'bin' }
    }
    const taken = new Set(bots.flatMap((b) => (b.job ? [b.job.kind] : [])))
    const free = (kind: JobKind) => !taken.has(kind)
    const inMixer = canInSlot(state, mixer.id, 0)
    const onLid = canInSlot(state, lid.id, 0)
    const me = state.players.find((p) => p.id === bot.id)
    const pouring = state.pours.some((p) => p.stationId === mixer.id)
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
    if (free('load') && onLid?.state === 'sealed' && freeShakerSlot(state, bot)) {
      return { kind: 'load' }
    }
    if (free('takeOrder') && registerStatus(state, config).kind === 'ready') {
      return { kind: 'takeOrder' }
    }
    const lidReady =
      onLid !== undefined
        ? onLid.state !== 'sealed'
        : inMixer !== undefined &&
          !pouring &&
          Object.values(inMixer.ounces).reduce((a, b) => a + b, 0) === config.canSizeOunces
    if (free('lid') && lidReady) return { kind: 'lid' }
    // A can left in the mixer, not full, that nobody is working on (its panel was closed by
    // lights out): pour it for a waiting item of its sheen if it's still empty, else clear it out.
    const mixerBusy =
      pouring ||
      state.players.some((p) => p.mixerLock !== null) ||
      bots.some((b) => b.job?.canId !== undefined && b.job.canId === inMixer?.id)
    const poured = inMixer ? Object.values(inMixer.ounces).reduce((a, b) => a + b, 0) : 0
    if (
      free('start') &&
      free('clearMixer') &&
      inMixer &&
      poured < config.canSizeOunces &&
      !mixerBusy
    ) {
      const claimed = new Set(
        bots.flatMap((b) => (b.job?.item ? [`${b.job.item.order}/${b.job.item.index}`] : []))
      )
      const item = freeItems(state, claimed, config).find((i) => i.sheen === inMixer.sheen)
      if (poured === 0 && item) {
        return { kind: 'start', item: { order: item.order, index: item.index }, canId: inMixer.id }
      }
      return { kind: 'clearMixer' }
    }
    if (free('start') && !inMixer && !me?.mixerLock) {
      const claimed = new Set(
        bots.flatMap((b) => (b.job?.item ? [`${b.job.item.order}/${b.job.item.index}`] : []))
      )
      const [item] = freeItems(state, claimed, config)
      if (item && state.stock.emptyCans > 0) {
        return { kind: 'start', item: { order: item.order, index: item.index } }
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
      const lidHold = step.expect === 'place' && step.stationId === lid.id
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
      if (options.buy && stepKey && stepKey !== shopped) {
        shopped = stepKey
        state = shopFor(state, config)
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
    if (productionOpen(state)) workingTicks += 1
    state = tick(state, inputs, config)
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
          ` mixer:${canInSlot(state, mixer.id, 0)?.state ?? '-'} lid:${canInSlot(state, lid.id, 0)?.state ?? '-'} reg:${registerStatus(state, config).kind} todo:${freeItems(state, new Set()).length}`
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
    state,
  }
}
