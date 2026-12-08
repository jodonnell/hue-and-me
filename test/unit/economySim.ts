import {
  CONFIG,
  cartTotal,
  createGame,
  dayDemand,
  daySchedule,
  secondsToTicks,
  type Config,
  type GameState,
  type PlayerId,
} from '@/src/sim'
import { shelfCapacity } from '@/src/sim/review'
import { runBots, shopFor, type BotReport } from './playtestBot'

/*
 * The economy simulation (3.7): the playtest bots (`playtestBot.ts`) play a campaign day after
 * day through the real sim, buying their supplies between days with the bot's shopping policy
 * (`shopFor`) and no debug restock, and each day's demand, customers, money and cash are
 * recorded, so the Days spec's targets can be checked:
 *
 * - a second shaker affordable by days 7–9;
 * - about three shakers' worth of capacity by day 16;
 * - demand never outrunning the equipment the players could have by then.
 *
 * Equipment (Task 4) doesn't exist in the sim yet, so it is modelled here, in the test harness
 * only. Task 4 replaces this with real purchases and machines:
 *
 * - Purchases: at each day's results, once the bots have filled the cart for tomorrow, the
 *   players buy another shaker (`CONFIG.equipment.shaker`, up to `MODEL_SHAKERS` in all) if the
 *   cash left after the cart still covers it plus `reserve`. The price comes straight off the
 *   cash (no ledger entry: there's no equipment category yet), so the bots' later shopping sees
 *   it gone. Shakers fit in the open equipment area behind the desk (3×2 tiles), so the
 *   warehouse isn't needed for them and isn't bought.
 * - Capacity: the bots only use the store's one shaker station, so `n` shakers are modelled as
 *   one shaker shaking `n` times as fast (`shakeSeconds / n`). Everything else (one mixer, one
 *   lid station, the walking) stays as it is, which is the point: past the shaker, labour limits
 *   a pair. `saturatedCapacity` measures what a pair makes in a day with more customers than they
 *   can serve, for each number of shakers. This is an upper bound: one faster shaker has no
 *   contention for slots and no walking to a second or third machine, so Task 4's real shakers
 *   should come out somewhat lower than these numbers.
 */

/** Shakers in the modelled store at most: the starting one and the two the targets talk about. */
export const MODEL_SHAKERS = 3

/** Long enough for any whole day (countdown, open, after hours, lights out). */
export const DAY_TICKS = secondsToTicks(400)

/**
 * Bot speeds (2.10): `fast` is the bots' default (0.3 s reaction, 0.2 s per mixer key), `human`
 * the human-speed settings (0.8 s reaction, 0.5 s per mixer key).
 */
export const BOT_SPEEDS = {
  fast: { reactionTicks: 6, panelTicksPerKey: 4 },
  human: { reactionTicks: 16, panelTicksPerKey: 10 },
} as const

export type BotSpeed = keyof typeof BOT_SPEEDS

/** Cash kept back after tomorrow's supplies before buying equipment, in dollars (default). */
export const DEFAULT_RESERVE = 100

export interface EconomyOptions {
  seed: number
  days: number
  speed: BotSpeed
  /** Cash kept back after tomorrow's supplies when buying equipment. Default `DEFAULT_RESERVE`. */
  reserve?: number
  /** Model shaker purchases (and their capacity). Default true. */
  equipment?: boolean
}

export interface EconomyDay {
  day: number
  /** Cans the day's schedule ordered (its demand). */
  demand: number
  customers: number
  served: number
  lost: number
  cansSold: number
  sales: number
  tips: number
  /** Supplies bought for this day (at the previous results and before opening). */
  purchases: number
  /** Paint thrown away today, at material cost. */
  waste: number
  /** Finished cans left over at the results (not sold today: finished, set aside or stored). */
  leftover: number
  /** Of those, the ones on the completed-paint shelf. */
  onShelf: number
  /** The shelf's room, in cans. */
  shelf: number
  /** Cash at the results, before tonight's shopping and equipment. */
  cash: number
  /** Cash left once tomorrow's supplies in the cart are paid for (before equipment). */
  cashAfterSupplies: number
  /** Supplier credit owed after the day. */
  creditOwed: number
  /** Shakers in use today (modelled). */
  shakers: number
  /** Shakers bought tonight (modelled). */
  bought: number
  /** Spent on equipment so far, tonight's included (modelled). */
  equipmentSpent: number
  shakerBusy: number
  /** The day's served orders (see `BotReport.served`). */
  orders: BotReport['served']
}

export interface EconomyRun {
  days: EconomyDay[]
  /** The day at whose results each extra shaker was bought (index 0: the second shaker). */
  shakerBoughtAfterDay: number[]
  state: GameState
}

/** `config` with `shakers` shakers modelled as one faster one (see the top of the file). */
export function withShakers(shakers: number, config: Config = CONFIG): Config {
  return shakers > 1 ? { ...config, shakeSeconds: config.shakeSeconds / shakers } : config
}

/** A campaign of `days` days played by a pair of bots (see the top of the file). */
export function runEconomy(options: EconomyOptions, config: Config = CONFIG): EconomyRun {
  const reserve = options.reserve ?? DEFAULT_RESERVE
  const modelEquipment = options.equipment ?? true
  const bots: PlayerId[] = ['p1', 'p2']
  let state = createGame(options.seed, config)
  let shakers = 1
  let equipmentSpent = 0
  const days: EconomyDay[] = []
  const boughtAfter: number[] = []
  for (let d = 0; d < options.days; d++) {
    // From the results (or the first morning) through the next day to its results.
    const report = runBots(
      state,
      DAY_TICKS * 2,
      { bots, buy: true, restock: false, untilResults: true, ...BOT_SPEEDS[options.speed] },
      withShakers(shakers, config)
    )
    state = report.state
    const { day } = state
    const stats = day.stats
    const scheduled = daySchedule(day.seed, day.number, state.unlocks, config)
    const cash = state.cash
    const leftover = state.cans.filter((c) =>
      ['finished', 'ready', 'stored'].includes(c.state)
    ).length
    const onShelf = state.cans.filter((c) => c.state === 'stored').length
    // Tonight's shopping for tomorrow (the bots would do the same next), then equipment.
    state = shopFor(state, config)
    const cashAfterSupplies = state.cash - cartTotal(state.day.cart, config)
    let bought = 0
    const price = config.equipment.shaker
    if (modelEquipment && shakers < MODEL_SHAKERS && cashAfterSupplies - reserve >= price) {
      state = { ...state, cash: state.cash - price }
      equipmentSpent += price
      bought = 1
      boughtAfter.push(day.number)
    }
    days.push({
      day: day.number,
      demand: scheduled.reduce((sum, a) => sum + a.cans, 0),
      customers: stats.customersServed + stats.customersLost,
      served: stats.customersServed,
      lost: stats.customersLost,
      cansSold: stats.cansSold,
      sales: stats.sales,
      tips: stats.tips,
      purchases: stats.spentOnCans + stats.spentOnSheens + stats.spentOnIngredients,
      waste: stats.waste,
      leftover,
      onShelf,
      shelf: shelfCapacity(state.layout),
      cash,
      cashAfterSupplies,
      creditOwed: state.creditOwed,
      shakers,
      bought,
      equipmentSpent,
      shakerBusy: report.shakerBusy,
      orders: report.served,
    })
    shakers += bought
  }
  return { days, shakerBoughtAfterDay: boughtAfter, state }
}

/** Cans a pair makes in a day when customers never stop coming (see `saturatedCapacity`). */
export interface Capacity {
  shakers: number
  /** The day whose unlocks (colors, sheens, order sizes) the customers order from. */
  day: number
  speed: BotSpeed
  /** Cans sold per day, averaged over the seeds. */
  cans: number
}

/**
 * What a pair of bots makes in one day with `shakers` shakers (modelled, see the top of the file)
 * when more customers come than they can serve, ordering from day `day`'s unlocks, with every
 * supply in stock and restocked: the most demand that equipment can take. Averaged over `seeds`.
 */
export function saturatedCapacity(
  options: { shakers: number; day: number; speed: BotSpeed; seeds: readonly number[] },
  config: Config = CONFIG
): Capacity {
  const room = config.stockCapacity
  const busy: Config = {
    ...withShakers(options.shakers, config),
    days: { ...config.days, demand: [{ fromDay: 1, cans: { min: 40, max: 40 } }] },
    debug: { ...config.debug, startDay: options.day },
    // The debug restock tops supplies up to the starting stock: every unlockable supply.
    startingStock: {
      emptyCans: room.emptyCans,
      sheens: Object.fromEntries(
        config.sheens.map((s) => [s.id, Math.floor(room.sheenUnits / config.sheens.length)])
      ),
      ounces: Object.fromEntries(config.ingredients.map((i) => [i.id, room.ouncesPerIngredient])),
    },
  }
  let cans = 0
  for (const seed of options.seeds) {
    const report = runBots(
      createGame(seed, busy),
      DAY_TICKS,
      { bots: ['p1', 'p2'], untilResults: true, restock: true, ...BOT_SPEEDS[options.speed] },
      busy
    )
    cans += report.cansSold
  }
  return {
    shakers: options.shakers,
    day: options.day,
    speed: options.speed,
    cans: cans / Math.max(1, options.seeds.length),
  }
}

/** Each demand table row that starts by day `days`: its first day and its largest demand. */
export function demandRows(days: number, config: Config = CONFIG) {
  return config.days.demand
    .filter((row) => row.fromDay <= days)
    .map((row) => ({ fromDay: row.fromDay, max: dayDemand(row.fromDay, config).cans.max }))
}
