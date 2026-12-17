import { shakingDone } from './cans'
import { withColorsSold } from './colorWall'
import { ok, refuse, type Outcome } from './outcome'
import { CONFIG, OUNCE_UNITS, type Config } from './config'
import { roundDollars } from './paint'
import { PRODUCT_IDS, byTheOunce, stockUnits, unitCost } from './products'
import type { CanContents, ClosingValue, Customer, GameState, Stock, StoreStats } from './types'

/*
 * The books (the Pricing spec): every change to the shared cash and every money total goes
 * through the few entry points here, so each is made exactly once and in one place.
 *
 * - A sale (`recordSale`) takes the cans handed over out of the game, pays their price into the
 *   cash and records their material cost as cost of goods sold, in one step: a can can't be sold
 *   twice, and its cost is counted when it leaves.
 * - A tip (`recordTip`), paid once when an order completes, goes into the cash, with the extra
 *   tip for walking out counted inside it.
 * - Waste (`recordWaste`, `throwAwayCans`) records material value thrown away: cans in the bin or
 *   thrown away in the round-end review, paint poured out at the mixer. No cash moves (no refund).
 * - A purchase (`recordPurchase`) charges the cash once, refused when there isn't enough, and is
 *   totalled by what was bought. Supplies are paid for when bought; taking cans, base supplies and
 *   ingredients from stock (`cans.ts`) never touches the cash. The dev-only restock (`restock`)
 *   is not a purchase: it charges nothing and records nothing.
 * - The emergency supplier credit (`recordCredit`, see `credit.ts`) delivers supplies the
 *   supplier pays for: they count as purchases, but no cash moves; what's owed (surcharge
 *   included) is then repaid from sales (`recordSale` takes `CONFIG.credit.repayPercent` of
 *   each sale until it's paid off), once per sale like the sale itself.
 * - The round-end review records what it kept (`recordClosing`): completed paint on the shelf
 *   (stored value) and unfinished cans (work in progress), both at material cost, as the day's
 *   closing figures.
 *
 * Every can holds the material cost of its contents (2.1), and that cost leaves the store exactly
 * once: sold (cost of goods sold), thrown or poured away (waste), or it stays in a can (stored
 * value or work in progress). So the stock's value at cost, plus every can's cost, plus cost of
 * goods sold and waste, only changes when supplies come in (purchases, the debug restock), up to
 * rounding: since 5.4 a can may hold fractions of an ounce, valued at the stock's price to the
 * cent, but a can's cost is whole dollars (rounded once, from all it holds), so each can's
 * contents drift from the stock's value by at most 50¢ whether they're sold, thrown away or
 * emptied at the mixer (which wastes the can's cost less an empty can's, both rounded). 5.10: a
 * cartridge installed in a mixer wastes what was left in that canister, its cost rounded to the
 * dollar once per install, so each install drifts by at most 50¢ too. And the
 * cash is always the starting cash plus sales and tips less purchases, plus credit taken less
 * credit repaid: that is exact.
 *
 * Operating profit is sales and tips less cost of goods sold and waste; purchases and stored paint
 * are left out (supplies and equipment are assets until used, sold or thrown away).
 *
 * Every total runs twice, for today (`DayState.stats`) and for the campaign (`GameState.stats`).
 */

/** What a purchase is for (expansions come with the warehouse, Task 4.3). */
/** 8.1: `base` is resin and matting powder (sheen units before). */
export type PurchaseCategory = 'cans' | 'base' | 'ingredients' | 'storage' | 'equipment'

const PURCHASE_CATEGORIES: readonly PurchaseCategory[] = [
  'cans',
  'base',
  'ingredients',
  'storage',
  'equipment',
]

/** The total each purchase category adds to. */
const PURCHASE_TOTALS: Readonly<Record<PurchaseCategory, keyof StoreStats>> = {
  cans: 'spentOnCans',
  base: 'spentOnBase',
  ingredients: 'spentOnIngredients',
  storage: 'spentOnStorage',
  equipment: 'spentOnEquipment',
}

/** Plain zero totals. */
export function zeroStats(): StoreStats {
  return {
    cansSold: 0,
    sales: 0,
    tips: 0,
    walkOutTips: 0,
    perfectMixes: 0,
    mixBonuses: 0,
    customersServed: 0,
    customersLost: 0,
    materialCost: 0,
    waste: 0,
    spentOnCans: 0,
    spentOnBase: 0,
    spentOnIngredients: 0,
    spentOnStorage: 0,
    spentOnEquipment: 0,
    creditTaken: 0,
    creditRepaid: 0,
    fulfilmentTicks: 0,
    satisfaction: 0,
  }
}

/** Adds `delta` to both the lifetime totals and the day's. */
export function addStats(state: GameState, delta: Partial<StoreStats>): GameState {
  const add = (stats: StoreStats): StoreStats => {
    const next = { ...stats }
    for (const key of Object.keys(delta) as (keyof StoreStats)[]) next[key] += delta[key] ?? 0
    return next
  }
  return { ...state, stats: add(state.stats), day: { ...state.day, stats: add(state.day.stats) } }
}

/** The closing figures before any review: nothing kept yet. */
export function noClosingValue(): ClosingValue {
  return { day: 0, storedValue: 0, workInProgress: 0 }
}

/**
 * True if a can is completed paint: finished (or put away), or paint shaken and still in the
 * shaker (not a base after its base shake, 8.1).
 */
export function isCompletedPaint(can: Readonly<CanContents>, config: Config = CONFIG): boolean {
  return (
    can.state === 'finished' ||
    can.state === 'ready' ||
    can.state === 'stored' ||
    // 8.1: paint only; a base whose short shake is done is still a base.
    (can.state === 'shaking' && shakingDone(can, config))
  )
}

/** Material value of `cans`, in whole dollars. */
export function cansValue(cans: readonly Readonly<CanContents>[]): number {
  return cans.reduce((sum, c) => sum + c.cost, 0)
}

/**
 * `cans` split into completed paint (stored value) and everything else (work in progress), at
 * material cost.
 */
export function keptValue(
  cans: readonly Readonly<CanContents>[],
  config: Config = CONFIG
): { storedValue: number; workInProgress: number } {
  let storedValue = 0
  let workInProgress = 0
  for (const can of cans) {
    if (isCompletedPaint(can, config)) storedValue += can.cost
    else workInProgress += can.cost
  }
  return { storedValue, workInProgress }
}

/**
 * Raw materials on hand at material cost, in whole dollars: empty cans (lids included), resin and
 * matting powder (8.1) and ingredient ounces. Not shown in the game: the ledger tests use it to
 * check that material value is accounted for.
 */
export function stockValue(stock: Readonly<Stock>, config: Config = CONFIG): number {
  // Whole units (cans, scoops) and hundredths of an ounce summed apart, the ounces divided once.
  let whole = 0
  let hundredths = 0
  for (const product of PRODUCT_IDS) {
    const cost = stockUnits(stock, product) * unitCost(product, config)
    if (byTheOunce(product)) hundredths += cost
    else whole += cost
  }
  return roundDollars(whole + hundredths / OUNCE_UNITS)
}

/**
 * Everything spent on supplies in `stats` (empty cans, base supplies and ingredients; not storage or
 * equipment), in whole dollars.
 */
export function suppliesTotal(stats: Readonly<StoreStats>): number {
  return stats.spentOnCans + stats.spentOnBase + stats.spentOnIngredients
}

/** Everything spent on purchases in `stats`, in whole dollars. */
export function purchasesTotal(stats: Readonly<StoreStats>): number {
  return PURCHASE_CATEGORIES.reduce((sum, c) => sum + stats[PURCHASE_TOTALS[c]], 0)
}

/** Sales and tips less cost of goods sold and `waste` (default the recorded waste). */
export function operatingProfit(stats: Readonly<StoreStats>, waste = stats.waste): number {
  return stats.sales + stats.tips - stats.materialCost - waste
}

/** A can sold, its price (whole dollars) and the catalog colour it sold as (its order item's). */
export interface Sale {
  canId: string
  price: number
  color: string
}

/**
 * A sale: each can sold leaves the game, its price goes into the cash, and its material cost is
 * recorded as cost of goods sold, together. A can that isn't there (already sold or thrown away)
 * or is listed twice is paid for only once, so nothing is ever credited twice. While supplier
 * credit is owed, `CONFIG.credit.repayPercent` of the sale (rounded once to whole dollars, half
 * up) repays it first, up to what's owed: that part goes to the supplier instead of the cash. The
 * colours of the cans sold go on the wall of colours (9.2, `withColorsSold`), with the sale, so
 * only paint that was paid for adds one.
 */
export function recordSale(
  state: GameState,
  sales: readonly Readonly<Sale>[],
  config: Config = CONFIG
): GameState {
  const prices = new Map<string, number>()
  for (const { canId, price } of sales) if (!prices.has(canId)) prices.set(canId, price)
  const gone = state.cans.filter((c) => prices.has(c.id))
  const paid = gone.reduce((sum, c) => sum + (prices.get(c.id) ?? 0), 0)
  if (gone.length === 0) return state
  const share = Math.min(100, Math.max(0, config.credit.repayPercent))
  const repaid = Math.min(Math.max(0, state.creditOwed), roundDollars((paid * share) / 100))
  // In the order handed over, each can once (as its price), and only cans that were there.
  const there = new Set(gone.map((c) => c.id))
  const colors = sales.filter(({ canId }) => there.delete(canId)).map((s) => s.color)
  return addStats(
    {
      ...state,
      cans: state.cans.filter((c) => !prices.has(c.id)),
      cash: state.cash + paid - repaid,
      creditOwed: state.creditOwed - repaid,
      colorsSold: withColorsSold(state.colorsSold, colors, config),
    },
    { cansSold: gone.length, sales: paid, materialCost: cansValue(gone), creditRepaid: repaid }
  )
}

/**
 * An order's tip, paid once when it completes: `tip` for patience and `walkOut` for walking out
 * to the customer (whole dollars), both into the cash and the tips (`walkOut` also on its own).
 */
export function recordTip(state: GameState, tip: number, walkOut: number): GameState {
  return addStats(
    { ...state, cash: state.cash + tip + walkOut },
    { tips: tip + walkOut, walkOutTips: walkOut }
  )
}

/**
 * The bonuses for perfect mixes (5.4), paid with the sale of those cans: `bonus` whole dollars
 * into the cash and the tips, also counted on their own (`mixBonuses`), and `cans` perfect mixes
 * counted (`perfectMixes`).
 */
export function recordMixBonus(state: GameState, bonus: number, cans: number): GameState {
  const paid = Math.max(0, bonus)
  const count = Math.max(0, cans)
  if (paid === 0 && count === 0) return state
  return addStats(
    { ...state, cash: state.cash + paid },
    { tips: paid, mixBonuses: paid, perfectMixes: count }
  )
}

/** Material value thrown or poured away (whole dollars): waste, with no refund. */
export function recordWaste(state: GameState, amount: number): GameState {
  return amount > 0 ? addStats(state, { waste: amount }) : state
}

/**
 * Throws the cans with these ids away (the bin): they leave the game and their material cost is
 * waste. `wasted` is that cost.
 */
export function throwAwayCans(
  state: GameState,
  canIds: Iterable<string>
): { state: GameState; wasted: number } {
  const thrown = new Set(canIds)
  const wasted = cansValue(state.cans.filter((c) => thrown.has(c.id)))
  const without = { ...state, cans: state.cans.filter((c) => !thrown.has(c.id)) }
  return { state: recordWaste(without, wasted), wasted }
}

/** A purchase: what it's for and its price (whole dollars, discounts already applied). */
export interface Purchase {
  category: PurchaseCategory
  amount: number
}

/**
 * Charges a purchase to the shared cash, once, and adds it to its category's totals. Refused,
 * changing nothing, for an amount that isn't a whole number of dollars from 0, an unknown
 * category, or more than the cash there is. The caller (3.4's purchasing) adds what was bought
 * in the same step.
 */
export function recordPurchase(state: GameState, purchase: Readonly<Purchase>): Outcome<GameState> {
  const { category, amount } = purchase
  if (!PURCHASE_CATEGORIES.includes(category)) return refuse('Unknown purchase.')
  if (!Number.isSafeInteger(amount) || amount < 0) return refuse('Invalid price.')
  if (amount > state.cash) return refuse('Not enough cash.')
  if (amount === 0) return ok(state)
  const charged = { ...state, cash: state.cash - amount }
  return ok(addStats(charged, { [PURCHASE_TOTALS[category]]: amount }))
}

/**
 * Supplies received on the emergency supplier credit (see `credit.ts`): `amounts` (whole dollars
 * by purchase category, at shop prices) count as purchases and as credit taken, but no cash moves;
 * `owed` (the total plus the surcharge) is added to what's owed (one credit account). Refused,
 * changing nothing, for amounts or an `owed` that aren't whole dollars from 0. The caller adds the
 * supplies to the stock in the same step.
 */
export function recordCredit(
  state: GameState,
  amounts: Readonly<Partial<Record<PurchaseCategory, number>>>,
  owed: number
): Outcome<GameState> {
  const delta: Partial<StoreStats> = {}
  let total = 0
  for (const category of PURCHASE_CATEGORIES) {
    const amount = amounts[category] ?? 0
    if (!Number.isSafeInteger(amount) || amount < 0) return refuse('Invalid price.')
    if (amount > 0) delta[PURCHASE_TOTALS[category]] = amount
    total += amount
  }
  if (!Number.isSafeInteger(owed) || owed < 0) return refuse('Invalid price.')
  if (total === 0) return ok(state)
  return ok(
    addStats({ ...state, creditOwed: state.creditOwed + owed }, { ...delta, creditTaken: total })
  )
}

/**
 * Records what a round-end review just kept (every can left in the store, see `review.ts`) as
 * day `day`'s closing figures: completed paint (stored value) and unfinished cans (work in
 * progress), at material cost.
 */
export function recordClosing(state: GameState, day: number, config: Config = CONFIG): GameState {
  return { ...state, closing: { day, ...keptValue(state.cans, config) } }
}

// ---------------------------------------------------------------------------------------------
// Tips and satisfaction

/**
 * The tip for an order (the Pricing spec): a percent of its total by the share of patience the
 * customer has left, rounded once to whole dollars, half up.
 */
export function tipFor(
  total: number,
  customer: Readonly<Pick<Customer, 'patience' | 'patienceTotal'>>,
  config: Config = CONFIG
): number {
  const share = customer.patience / Math.max(1, customer.patienceTotal)
  const tier = config.pricing.tips.find((t) => share >= t.minShare)
  return tier ? roundDollars((total * tier.percent) / 100) : 0
}

/**
 * A served customer's satisfaction (the Pricing spec, revised in 4.4), in basis points
 * (hundredths of a percent, 0 to 10000), so the day's average is rounded only once, when it's
 * shown: full marks if they were still happy when their order completed (at least
 * `CONFIG.customers.moods.happy` of their patience left, the share that also earns the full tip),
 * else in proportion to what they had left.
 * Making paint takes time (at least about 30 s a can with 15 s of shaking, out of 110 s for the
 * simplest color), so the share left alone could never come near full marks.
 */
export function satisfactionPoints(
  customer: Readonly<Pick<Customer, 'patience' | 'patienceTotal'>>,
  config: Config = CONFIG
): number {
  const share = customer.patience / Math.max(1, customer.patienceTotal)
  const full = config.customers.moods.happy
  const scaled = Number.isFinite(full) && full > 0 ? share / full : share > 0 ? 1 : 0
  return Math.min(10_000, Math.max(0, Math.round(scaled * 10_000)))
}

/**
 * The extra tip for walking out to the customer (the Pricing spec): `walkOutTipPercent` of the
 * order total, rounded once to whole dollars, half up.
 */
export function walkOutTipFor(total: number, config: Config = CONFIG): number {
  const percent = Number.isFinite(config.pricing.walkOutTipPercent)
    ? Math.max(0, config.pricing.walkOutTipPercent)
    : 0
  return roundDollars((total * percent) / 100)
}
