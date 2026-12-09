import {
  CONFIG,
  MACHINE_KINDS,
  cartTotal,
  changeCart,
  dayStep,
  machineCounts,
  withMachines,
  withExpansions,
  createGame,
  expansionsOwned,
  expansionUnlocked,
  machineUnlocked,
  machineMoveOptions,
  machineOf,
  moveMachine,
  noUpgrades,
  upgradePack,
  upgradeTierAt,
  upgradeTierOnSale,
  type ExpansionId,
  type MachineKind,
  type UpgradeId,
  type Upgrades,
  type ProductId,
  dayDemand,
  daySchedule,
  secondsToTicks,
  type Config,
  type GameState,
  type PlayerId,
} from '@/src/sim'
import { dayRating, shelfCapacity, type Medal } from '@/src/sim/review'
import { POUR_AIMS, runBots, shopFor, shortOfRoom, type BotReport } from './playtestBot'

/*
 * The economy simulation (3.7): the playtest bots (`playtestBot.ts`) play a campaign day after
 * day through the real sim, buying their supplies between days with the bot's shopping policy
 * (`shopFor`) and no debug restock, and each day's demand, customers, money and cash are
 * recorded, so the Days spec's targets can be checked:
 *
 * - a second shaker affordable by days 7–9;
 * - about three shakers' worth of capacity by day 16;
 * - demand never outrunning the equipment the players could have by then;
 * - (4.7) losses staying low in the middle game for a pair that buys sensibly, and the cash
 *   finding a use.
 *
 * Equipment is real (4.1): the bots buy machines and expansions through the cart and use every
 * machine they own (see `playtestBot.ts`).
 *
 * - Purchases (4.7, a simple human-like policy): at each day's results, once the bots have filled
 *   the cart for tomorrow, player p1 goes down a wishlist (`WISHLIST`: the second shaker, the
 *   warehouse, a third shaker, then the labour-saving machines as they unlock) and adds the first
 *   thing it doesn't own yet if the cash left after the cart still covers it plus `reserve`;
 *   something not unlocked yet is passed over for the next, something unaffordable is saved up
 *   for (nothing after it is bought). When the shopping ran out of storage room, more room comes
 *   first: the warehouse if it isn't owned, else a supply rack (up to `MAX_SUPPLY_RACKS`). The
 *   host's confirm buys it all with the supplies (charged through the ledger as equipment) and
 *   builds each machine in the first free spot (behind the desk, then on the warehouse floor).
 *   The supplies are then topped up again with any room the purchases brought.
 * - Capacity: `saturatedCapacity` measures what a pair makes in a day with more customers than
 *   they can serve, for a given set of machines (built as bought ones would be).
 */

/** Shakers the targets talk about: the starting one and two bought. */
export const MODEL_SHAKERS = 3

/** Long enough for any whole day (countdown, open, after hours, lights out). */
export const DAY_TICKS = secondsToTicks(400)

/**
 * Bot speeds (2.10): `fast` is the bots' default (0.3 s reaction, 0.2 s per mixer key), `human`
 * the human-speed settings (0.8 s reaction, 0.5 s per mixer key), and `slow` (4.4) a sloppier
 * pair still learning the recipes (1.5 s reaction, 1 s per mixer key). Each lets go of the
 * mixer's canisters as well as it plays (5.4, `POUR_AIMS`).
 */
export const BOT_SPEEDS = {
  fast: { reactionTicks: 6, panelTicksPerKey: 4, pourAim: POUR_AIMS.careful },
  human: { reactionTicks: 16, panelTicksPerKey: 10, pourAim: POUR_AIMS.human },
  slow: { reactionTicks: 30, panelTicksPerKey: 20, pourAim: POUR_AIMS.sloppy },
} as const

export type BotSpeed = keyof typeof BOT_SPEEDS

/** Cash kept back after tomorrow's supplies before buying equipment, in dollars (default). */
export const DEFAULT_RESERVE = 100

/** Something the bots may buy between days besides supplies (6.9: store upgrades too). */
export type Purchase =
  { machine: MachineKind } | { expansion: ExpansionId } | { upgrade: UpgradeId }

/**
 * What the bots buy, in order (4.7): each machine entry is one more of that machine than the
 * entries before it (so two `shaker` entries mean three shakers with the starting one). A pair
 * learns from the first days that a second shaker doubles what they make; the warehouse comes
 * cheap with its room for supplies; then a third shaker, and from day 13 the auto-lid hammer
 * (hammering is a pair's biggest chore after mixing) and the other machines, from the cheapest.
 */
export const WISHLIST: readonly Purchase[] = [
  { machine: 'shaker' },
  { expansion: 'warehouse' },
  { machine: 'shaker' },
  { upgrade: 'canSupply' },
  { upgrade: 'bench' },
  { upgrade: 'sheenSupply' },
  { upgrade: 'shoes' },
  { upgrade: 'canisters' },
  { upgrade: 'lidHammer' },
  { upgrade: 'radio' },
  { upgrade: 'canSupply' },
  { upgrade: 'shakerTuneUp' },
  { upgrade: 'signage' },
  { upgrade: 'bench' },
  { upgrade: 'sheenSupply' },
  { upgrade: 'shoes' },
  { upgrade: 'radio' },
  { upgrade: 'lidHammer' },
  { upgrade: 'canisters' },
  { upgrade: 'shakerTuneUp' },
  { machine: 'autoLidHammer' },
  { upgrade: 'autoLidTuneUp' },
  { upgrade: 'signage' },
  { machine: 'mixer' },
  { machine: 'expressShaker' },
  { machine: 'advancedMixer' },
]

/** 3.7/4.1's policy: shakers only, up to three. */
export const SHAKERS_ONLY: readonly Purchase[] = [{ machine: 'shaker' }, { machine: 'shaker' }]

/** Most supply racks the bots buy when storage runs short. */
export const MAX_SUPPLY_RACKS = 2

export interface EconomyOptions {
  seed: number
  days: number
  speed: BotSpeed
  /** Cash kept back after tomorrow's supplies when buying equipment. Default `DEFAULT_RESERVE`. */
  reserve?: number
  /** Buy equipment between days. Default true. */
  equipment?: boolean
  /** What to buy, in order (see `WISHLIST`, the default). */
  wishlist?: readonly Purchase[]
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
  /** Cans sold today as perfect mixes (5.4: every ingredient within the bonus tolerance). */
  perfectMixes: number
  /** Finished cans too far off any color to sell, thrown away (see `BotReport.refusedCans`). */
  refusedCans: number
  /** Mixes poured too far off and emptied at the mixer to pour again. */
  mixesRedone: number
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
  /** Shakers in the store today. */
  shakers: number
  /** Machines in the store today (the starting ones included), by kind. */
  machines: Partial<Record<MachineKind, number>>
  /** Expansions owned today. */
  expansions: number
  /** Supplies tonight's shopping wanted more of but had no room for (before tonight's buys). */
  shortOfRoom: ProductId[]
  /** Machines and expansions bought tonight. */
  bought: string[]
  /** Spent on equipment so far (the ledger's lifetime total; tonight's cart is paid next morning). */
  equipmentSpent: number
  shakerBusy: number
  /** Cans put into each kind of machine today (the starting ones included). */
  uses: Partial<Record<MachineKind, number>>
  /** Where the pair's working time went (see `BotReport.jobTicks`). */
  jobTicks: BotReport['jobTicks']
  /** The day's served orders (see `BotReport.served`). */
  orders: BotReport['served']
  /** The day's satisfaction, in basis points summed over its customers (see `StoreStats`). */
  satisfaction: number
  /** The day's rating at the results. */
  rating: Medal | null
  /** What the campaign had unlocked on this day (5.6). */
  unlocks: GameState['unlocks']
  /** The day's "New today" rules (`DayState.newUnlocks`). */
  newUnlocks: string[]
  /** Store upgrades owned at the day's results (6.9; tonight's buys come tomorrow). */
  upgrades: Upgrades
}

export interface EconomyRun {
  days: EconomyDay[]
  /** The day at whose results each extra shaker was bought (index 0: the second shaker). */
  shakerBoughtAfterDay: number[]
  state: GameState
}

/** Shakers in the store (the starting one and any bought). */
function shakersIn(state: GameState): number {
  return machineCounts(state.layout).shaker
}

/** `state` with `shakers` shakers in all, the extra ones built as bought shakers would be. */
export function withShakers(state: GameState, shakers: number): GameState {
  const extra = Math.max(0, shakers - shakersIn(state))
  return withEquipment(state, { machines: Array<'shaker'>(extra).fill('shaker') })
}

/**
 * `state` with these expansions (the first `expansions`) and machines built, as buying them would
 * (each machine in the first spot it fits; one with no room is left out).
 */
export function withEquipment(
  state: GameState,
  equipment: { machines?: readonly MachineKind[]; expansions?: number },
  config: Config = CONFIG
): GameState {
  const expanded = withExpansions(state.layout, equipment.expansions ?? 0, config)
  const built = withMachines(expanded, equipment.machines ?? [], config)
  return { ...state, layout: built.layout }
}

/** Machines a pair keeps out of the way, in the warehouse, rather than behind the desk. */
const STORED_AWAY: readonly MachineKind[] = ['supplyRack', 'worktable']

/**
 * Between days (4.7): a supply rack or worktable built behind the desk (the first free spot) is
 * moved onto the warehouse floor, where a pair would put it, keeping the spots by the production
 * line for machines.
 */
export function storeAway(state: GameState, config: Config = CONFIG): GameState {
  const step = dayStep(state.day)
  if (!step) return state
  const storeWidth = config.store.rows[0].length
  let next = state
  for (const station of state.layout.stations) {
    if (!station.machine || !STORED_AWAY.includes(station.machine)) continue
    if (station.x >= storeWidth) continue
    const area = {
      x: storeWidth,
      y: 0,
      width: next.layout.width - storeWidth,
      height: next.layout.height,
    }
    const place = machineMoveOptions(next, station.id, area, config).find((o) => o.problem === null)
    if (!place) continue
    const { x, y, facing } = place
    const moved = moveMachine(next, 'p1', { step, stationId: station.id, x, y, facing }, config)
    if (moved.ok) next = moved.value
  }
  return next
}

/** A purchase's name, for the report. */
function purchaseName(purchase: Purchase): string {
  if ('upgrade' in purchase) return purchase.upgrade
  return 'machine' in purchase ? purchase.machine : purchase.expansion
}

/**
 * Tonight's equipment (see the top of the file): the cart with what the bots buy from `wishlist`,
 * room first if `short` (supplies the shopping had no room for), and what it bought.
 */
function buyEquipment(
  state: GameState,
  wishlist: readonly Purchase[],
  short: boolean,
  reserve: number,
  config: Config
): { state: GameState; bought: Purchase[] } {
  const step = dayStep(state.day)
  if (!step) return { state, bought: [] }
  const owned = machineCounts(state.layout)
  const start = machineCounts(createGame(0, config).layout)
  const expansions = expansionsOwned(state.layout, config)
  const room: Purchase[] = []
  if (short) {
    if (expansions === 0) room.push({ expansion: 'warehouse' })
    else if (owned.supplyRack < MAX_SUPPLY_RACKS) room.push({ machine: 'supplyRack' })
  }
  // Each wishlist entry wants one more of its machine (or tier of its upgrade) than the entries
  // before it (and the store started with).
  const wanted: Record<MachineKind, number> = { ...start }
  const tiers: Record<UpgradeId, number> = noUpgrades()
  const list = [
    ...room.map((purchase) => ({ purchase, have: false, tier: 0 })),
    ...wishlist.map((purchase) => {
      if ('upgrade' in purchase) {
        const tier = tiers[purchase.upgrade]++
        return { purchase, have: state.upgrades[purchase.upgrade] > tier, tier }
      }
      if (!('machine' in purchase)) return { purchase, have: false, tier: 0 }
      wanted[purchase.machine] += 1
      return { purchase, have: owned[purchase.machine] >= wanted[purchase.machine], tier: 0 }
    }),
  ]
  let next = state
  const bought: Purchase[] = []
  for (const { purchase, have, tier } of list) {
    if (have) continue
    if ('upgrade' in purchase) {
      // 6.9: the next tier of a store upgrade, once it's on sale (passed over till then).
      const pack = upgradePack(purchase.upgrade, tier, config)
      const sold = upgradeTierAt(pack, config)
      if (!sold || !upgradeTierOnSale(sold, next.day.number)) continue
      if (sold.cost > next.cash - cartTotal(next.day.cart, config) - reserve) break
      const added = changeCart(next, 'p1', { step, product: 'upgrade', pack, delta: 1 }, config)
      if (!added.ok) continue
      next = added.value
      bought.push(purchase)
      continue
    }
    if (!('machine' in purchase)) {
      const index = config.expansions.findIndex((e) => e.id === purchase.expansion)
      if (index < expansions || bought.some((b) => purchaseName(b) === purchase.expansion)) continue
      if (!expansionUnlocked(next.unlocks, purchase.expansion)) continue
    } else if (!machineUnlocked(next.unlocks, purchase.machine)) continue
    const price =
      'machine' in purchase
        ? config.equipment[purchase.machine]
        : (config.expansions.find((e) => e.id === purchase.expansion)?.cost ?? Infinity)
    const left = next.cash - cartTotal(next.day.cart, config) - reserve
    // Save up for it: nothing further down the list.
    if (price > left) break
    const change =
      'machine' in purchase
        ? { step, product: 'machine' as const, pack: MACHINE_KINDS.indexOf(purchase.machine) }
        : {
            step,
            product: 'expansion' as const,
            pack: config.expansions.findIndex((e) => e.id === purchase.expansion),
          }
    const added = changeCart(next, 'p1', { ...change, delta: 1 }, config)
    // No room for it (or locked behind something): pass it over.
    if (!added.ok) continue
    next = added.value
    bought.push(purchase)
  }
  return { state: next, bought }
}

/** A campaign of `days` days played by a pair of bots (see the top of the file). */
export function runEconomy(options: EconomyOptions, config: Config = CONFIG): EconomyRun {
  const reserve = options.reserve ?? DEFAULT_RESERVE
  const buyMachines = options.equipment ?? true
  const wishlist = options.wishlist ?? WISHLIST
  const bots: PlayerId[] = ['p1', 'p2']
  let state = createGame(options.seed, config)
  // What the layout should hold once tonight's purchases are built (next morning).
  let expected: { machines: Record<MachineKind, number>; expansions: number } | undefined
  const days: EconomyDay[] = []
  const boughtAfter: number[] = []
  for (let d = 0; d < options.days; d++) {
    // From the results (or the first morning) through the next day to its results. Tonight's
    // equipment is built when the host confirms the cart, at the start of this run.
    const report = runBots(
      state,
      DAY_TICKS * 2,
      {
        bots,
        buy: true,
        restock: false,
        untilResults: true,
        between: (s) => storeAway(s, config),
        ...BOT_SPEEDS[options.speed],
      },
      config
    )
    state = report.state
    if (expected) {
      const built = machineCounts(state.layout)
      const missing = MACHINE_KINDS.filter((k) => built[k] !== expected?.machines[k])
      if (missing.length || expansionsOwned(state.layout, config) !== expected.expansions)
        throw new Error(`day ${state.day.number}: bought equipment not built (${missing.join()})`)
    }
    const { day } = state
    const { unlocks } = state
    const stats = day.stats
    const scheduled = daySchedule(day.seed, day.number, state.unlocks, config)
    const cash = state.cash
    const leftover = state.cans.filter((c) =>
      ['finished', 'ready', 'stored'].includes(c.state)
    ).length
    const onShelf = state.cans.filter((c) => c.state === 'stored').length
    const counts = machineCounts(state.layout)
    const expansions = expansionsOwned(state.layout, config)
    const uses: Partial<Record<MachineKind, number>> = {}
    for (const [id, n] of Object.entries(report.stationUses)) {
      const at = state.layout.stations.find((st) => st.id === id)
      const kind = at && machineOf(at)
      if (kind) uses[kind] = (uses[kind] ?? 0) + n
    }
    // Tonight's shopping for tomorrow (the bots would do the same next), then equipment, then
    // supplies again with any room it brings.
    state = shopFor(state, config)
    const short = shortOfRoom(state, config)
    const cashAfterSupplies = state.cash - cartTotal(state.day.cart, config)
    let bought: Purchase[] = []
    if (buyMachines) {
      const result = buyEquipment(state, wishlist, short.length > 0, reserve, config)
      state = shopFor(result.state, config)
      bought = result.bought
      for (const purchase of bought) {
        if ('machine' in purchase && purchase.machine === 'shaker') boughtAfter.push(day.number)
      }
    }
    expected = { machines: { ...counts }, expansions: expansions }
    for (const purchase of bought) {
      if ('upgrade' in purchase) continue
      if ('machine' in purchase) expected.machines[purchase.machine]++
      else expected.expansions++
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
      perfectMixes: report.perfectMixes,
      refusedCans: report.refusedCans,
      mixesRedone: report.mixesRedone,
      leftover,
      onShelf,
      shelf: shelfCapacity(state.layout),
      cash,
      cashAfterSupplies,
      creditOwed: state.creditOwed,
      shakers: counts.shaker,
      machines: Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0)),
      expansions,
      shortOfRoom: short,
      bought: bought.map(purchaseName),
      equipmentSpent: state.stats.spentOnEquipment,
      shakerBusy: report.shakerBusy,
      uses,
      jobTicks: report.jobTicks,
      orders: report.served,
      satisfaction: stats.satisfaction,
      rating: dayRating(stats, config),
      unlocks,
      newUnlocks: [...day.newUnlocks],
      upgrades: { ...state.upgrades },
    })
  }
  return { days, shakerBoughtAfterDay: boughtAfter, state }
}

/** Cans a pair makes in a day when customers never stop coming (see `saturatedCapacity`). */
export interface Capacity {
  shakers: number
  /** Bought machines besides the extra shakers. */
  machines: readonly MachineKind[]
  /** The day whose unlocks (colors, sheens, order sizes) the customers order from. */
  day: number
  speed: BotSpeed
  /** Cans sold per day, averaged over the seeds. */
  cans: number
}

/**
 * What a pair of bots makes in one day with `shakers` shakers and any other `machines` (built as
 * bought ones would be, the first `expansions` expansions too) when more customers come than they
 * can serve, ordering from day `day`'s unlocks, with every supply in stock and restocked: the
 * most demand that equipment can take. Averaged over `seeds`.
 */
export function saturatedCapacity(
  options: {
    shakers: number
    machines?: readonly MachineKind[]
    expansions?: number
    /** Store upgrades owned (6.9; default none). */
    upgrades?: Readonly<Upgrades>
    day: number
    speed: BotSpeed
    seeds: readonly number[]
  },
  config: Config = CONFIG
): Capacity {
  const room = config.stockCapacity
  const busy: Config = {
    ...config,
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
  const machines = options.machines ?? []
  let cans = 0
  for (const seed of options.seeds) {
    const equipped = withEquipment(
      withShakers(createGame(seed, busy), options.shakers),
      { machines, expansions: options.expansions },
      busy
    )
    const store = options.upgrades ? { ...equipped, upgrades: { ...options.upgrades } } : equipped
    const report = runBots(
      store,
      DAY_TICKS,
      { bots: ['p1', 'p2'], untilResults: true, restock: true, ...BOT_SPEEDS[options.speed] },
      busy
    )
    cans += report.cansSold
  }
  return {
    shakers: options.shakers,
    machines,
    day: options.day,
    speed: options.speed,
    cans: cans / Math.max(1, options.seeds.length),
  }
}

/**
 * The first days, up to day `days`, on which the customers' demand changes: each demand table
 * row, and (5.6) each day the color weights or the largest order size change.
 */
export function demandSteps(days: number, config: Config = CONFIG): number[] {
  const steps = new Set([
    ...config.days.demand.map((row) => row.fromDay),
    ...config.customers.colorWeights.map((row) => row.fromDay),
    ...config.unlocks.filter((rule) => (rule.orderSize ?? 1) > 1).map((rule) => rule.fromDay),
  ])
  return [...steps].filter((day) => day <= days).sort((a, b) => a - b)
}

/**
 * Each day demand changes on, up to day `days` (`demandSteps`): that day and the largest demand
 * of its demand table row.
 */
export function demandRows(days: number, config: Config = CONFIG) {
  return demandSteps(days, config).map((fromDay) => ({
    fromDay,
    max: dayDemand(fromDay, config).cans.max,
  }))
}
