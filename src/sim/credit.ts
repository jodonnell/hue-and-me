import { CONFIG, type Config } from './config'
import type { PurchaseCategory } from './ledger'
import { suppliesOnHand } from './restocking'
import { INGREDIENT_IDS, ouncesOf, recipeOunces, roundDollars, toUnits } from './paint'
import { isProductId, packUnits, productKind, stockAmount, supplyLinePrice } from './products'
import type { CartLine, GameState, ProductId, Stock } from './types'

/*
 * Emergency supplier credit (the Pricing spec's starting default), so a campaign can't get stuck.
 *
 * Offered in the shop between days (before opening and at the results) when the players can't
 * make any unlocked color from their supplies (an empty can, a unit of an unlocked sheen and every
 * ounce of an unlocked color's recipe) and can't afford the cheapest packages that would let them
 * (`basicsCost`). Paint already in cans doesn't count. There is one credit account: a kit taken
 * while an earlier one is still being repaid (the players got stuck again, say after losing the
 * customers the first kit was for) adds its price and surcharge to what's owed, so a campaign
 * can never be stuck owing. One kit per cart.
 *
 * Taking it puts the `credit` line in the shared cart (either player; a change clears both ready
 * marks as usual, so both agree), which stands for the kit in `CONFIG.credit.kit`: a few empty
 * cans, the starting sheens and ingredients at shop prices, at most `CONFIG.credit.maxAmount` in all,
 * leaving out any line the store has no room for and any past that cap. When the host confirms, the cart is bought
 * (`buyCart` in `purchasing.ts`): the kit's supplies come in, counted as purchases and as credit
 * taken, but no cash is paid (`recordCredit` in `ledger.ts`); instead the kit's price plus
 * `surchargePercent` is added to what's owed (`GameState.creditOwed`), repaid from the next sales:
 * `repayPercent` of each sale until it's paid off (`recordSale`). The offer is checked again at the confirm.
 */

/**
 * The kit's lines in config order, without those the store has no room for given `stock`, and
 * without any that would take its price past `CONFIG.credit.maxAmount`.
 */
export function creditKit(stock: Readonly<Stock>, config: Config = CONFIG): CartLine[] {
  const capacity = config.stockCapacity
  const kit: CartLine[] = []
  let cans = stock.emptyCans
  let sheens = Object.values(stock.sheens).reduce((sum, n) => sum + n, 0)
  const ounces = { ...stock.ounces }
  let spent = 0
  for (const line of config.credit.kit) {
    const units = packUnits(line.product, line.pack, config) * line.count
    if (units <= 0) continue
    const price = supplyLinePrice(line.product, line.count, config)
    if (spent + price > config.credit.maxAmount) continue
    const kind = productKind(line.product)
    if (kind === 'emptyCans') {
      if (cans + units > capacity.emptyCans) continue
      cans += units
    } else if (kind === 'sheen') {
      if (sheens + units > capacity.sheenUnits) continue
      sheens += units
    } else {
      // Stock is in hundredths of an ounce, packages and capacity in ounces.
      const id = line.product as keyof typeof ounces
      if (ounces[id] + toUnits(units) > toUnits(capacity.ouncesPerIngredient)) continue
      ounces[id] += toUnits(units)
    }
    spent += price
    kit.push({ product: line.product, pack: line.pack, count: line.count })
  }
  return kit
}

/** What the kit's lines cost at shop prices, in whole dollars, by purchase category. */
export function creditKitTotals(
  kit: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): Partial<Record<PurchaseCategory, number>> {
  const categories: Record<'emptyCans' | 'sheen' | 'ingredient', PurchaseCategory> = {
    emptyCans: 'cans',
    sheen: 'sheens',
    ingredient: 'ingredients',
  }
  const totals: Partial<Record<PurchaseCategory, number>> = {}
  for (const line of kit) {
    if (!isProductId(line.product)) continue
    const category = categories[productKind(line.product)]
    totals[category] = (totals[category] ?? 0) + supplyLinePrice(line.product, line.count, config)
  }
  return totals
}

/** The kit's price at shop prices, in whole dollars. */
export function creditKitTotal(
  kit: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): number {
  return Object.values(creditKitTotals(kit, config)).reduce((sum, n) => sum + (n ?? 0), 0)
}

/** What a credit of `amount` dollars costs to repay: plus the surcharge, rounded once, half up. */
export function creditRepayment(amount: number, config: Config = CONFIG): number {
  return roundDollars((amount * (100 + config.credit.surchargePercent)) / 100)
}

type OfferState = Pick<GameState, 'stock' | 'front' | 'unlocks' | 'cash'>

/** The unlocked colors whose ingredients are all unlocked, as recipes (hundredths of an ounce). */
function makeableRecipes(state: Pick<GameState, 'unlocks'>, config: Config) {
  return config.colors
    .filter((c) => state.unlocks.colors.includes(c.code))
    .map((c) => recipeOunces(c, config))
    .filter((recipe) =>
      INGREDIENT_IDS.every((id) => recipe[id] === 0 || state.unlocks.ingredients.includes(id))
    )
}

/**
 * True if the supplies make at least one unlocked color: an empty can, a unit of an unlocked
 * sheen and the ounces of an unlocked color's recipe.
 */
export function canMakePaint(
  state: Pick<GameState, 'stock' | 'front' | 'unlocks'>,
  config: Config = CONFIG
): boolean {
  // 5.10: what's up front counts too (the warehouse refills it).
  const stock = suppliesOnHand(state)
  if (stock.emptyCans < 1 || !state.unlocks.sheens.some((s) => stock.sheens[s] > 0)) return false
  return makeableRecipes(state, config).some((recipe) =>
    INGREDIENT_IDS.every((id) => stock.ounces[id] >= recipe[id])
  )
}

/** What the fewest packages of `product` holding at least `units` cost, in whole dollars. */
function cheapestFor(product: ProductId, units: number, config: Config): number {
  if (units <= 0) return 0
  const size = packUnits(product, 0, config)
  return size > 0 ? supplyLinePrice(product, Math.ceil(units / size), config) : Infinity
}

/**
 * The least the shop would charge for what's missing to make one unlocked color (an empty can, a
 * unit of an unlocked sheen and the recipe's ounces), in whole dollars; `Infinity` if nothing
 * unlocked can be made at all.
 */
export function basicsCost(
  state: Pick<GameState, 'stock' | 'unlocks'>,
  config: Config = CONFIG
): number {
  const { stock, unlocks } = state
  const can = stock.emptyCans >= 1 ? 0 : cheapestFor('emptyCans', 1, config)
  const sheens = unlocks.sheens
  if (sheens.length === 0) return Infinity
  const sheen = sheens.some((s) => stock.sheens[s] > 0)
    ? 0
    : Math.min(...sheens.map((s) => cheapestFor(s, 1, config)))
  let paint = Infinity
  for (const recipe of makeableRecipes(state, config)) {
    let cost = 0
    for (const id of INGREDIENT_IDS) {
      cost += cheapestFor(id, ouncesOf(recipe[id]) - stockAmount(stock, id), config)
    }
    paint = Math.min(paint, cost)
  }
  return can + sheen + paint
}

/**
 * Why the supplier credit isn't offered now, or `null` if it is (see the top of the file): paint
 * that can still be made from the supplies, or enough cash to buy what's missing. Credit still
 * owed doesn't stop it: a new kit adds to the same account.
 */
export function creditOfferProblem(state: OfferState, config: Config = CONFIG): string | null {
  if (canMakePaint(state, config)) return "Supplier credit is only for when you can't make paint."
  if (state.cash >= basicsCost(state, config)) {
    return "Supplier credit is only for when you can't afford supplies."
  }
  return null
}

/** True if the cart holds the supplier credit's kit. */
export function cartHasCredit(cart: readonly Readonly<CartLine>[]): boolean {
  return cart.some((line) => line.product === 'credit')
}
