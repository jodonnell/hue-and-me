import { CONFIG, type Config } from './config'
import type { PurchaseCategory } from './ledger'
import { frontLimit } from './restocking'
import {
  INGREDIENT_IDS,
  amountParts,
  ouncesOf,
  paintTarget,
  recipeUnits,
  roundDollars,
  scoopsForSheen,
  toUnits,
} from './paint'
import { isProductId, packUnits, productKind, supplyLinePrice } from './products'
import type { CartLine, GameState, IngredientId, ProductId, Stock } from './types'

/*
 * Emergency supplier credit (the Pricing spec's starting default), so a campaign can't get stuck.
 *
 * Offered in the shop between days (before opening and at the results) when the players can't
 * make any unlocked color from their supplies (an empty can, a base's resin and the powder for an
 * unlocked sheen, 8.1, and every ounce of an unlocked color's pigments) and can't afford the cheapest packages that would let them
 * (`basicsCost`). Paint already in cans doesn't count. There is one credit account: a kit taken
 * while an earlier one is still being repaid (the players got stuck again, say after losing the
 * customers the first kit was for) adds its price and surcharge to what's owed, so a campaign
 * can never be stuck owing. One kit per cart.
 *
 * Taking it puts the `credit` line in the shared cart (either player; a change clears both ready
 * marks as usual, so both agree), which stands for the kit in `CONFIG.credit.kit`: a few empty
 * cans, resin and powder for their bases, and ingredients at shop prices, at most `CONFIG.credit.maxAmount` in all,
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
  let resin = stock.resin
  let powder = stock.powder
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
    } else if (kind === 'resin') {
      if (resin + toUnits(units) > toUnits(capacity.resinOunces)) continue
      resin += toUnits(units)
    } else if (kind === 'powder') {
      if (powder + units > capacity.powderScoops) continue
      powder += units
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
  const categories: Record<'emptyCans' | 'resin' | 'powder' | 'ingredient', PurchaseCategory> = {
    emptyCans: 'cans',
    resin: 'base',
    powder: 'base',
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

/**
 * The unlocked colors whose ingredients are all unlocked, as a full can's pigments (hundredths of
 * an ounce).
 */
function makeableRecipes(state: Pick<GameState, 'unlocks'>, config: Config) {
  return config.colors
    .filter((c) => state.unlocks.colors.includes(c.code))
    .map((c) => paintTarget(c, recipeUnits(config), config).ounces)
    .filter((recipe) =>
      INGREDIENT_IDS.every((id) => recipe[id] === 0 || state.unlocks.ingredients.includes(id))
    )
}

/** A full can's resin (8.1), in hundredths of an ounce. */
function baseResin(config: Config): number {
  return amountParts(recipeUnits(config), config).resin
}

/** The fewest scoops of powder an unlocked sheen takes (8.1), or `null` with none unlocked. */
function fewestScoops(state: Pick<GameState, 'unlocks'>, config: Config): number | null {
  const scoops = state.unlocks.sheens.map((s) => scoopsForSheen(s, config))
  return scoops.length > 0 ? Math.min(...scoops) : null
}

type SupplyState = Pick<GameState, 'stock' | 'front' | 'unlocks'>

/**
 * 8.5: the most of a canister product (resin, or an ingredient, in hundredths of an ounce) one can
 * could get: what's in its canister up front (the base station's, or the fullest mixer's), or a
 * cartridge from the warehouse (a canister's worth at most). The two don't add up: a cartridge
 * replaces what's left in the canister, and can't go in while the canister holds more than it.
 */
function usableUnits(state: SupplyState, product: 'resin' | IngredientId, config: Config): number {
  const front =
    product === 'resin'
      ? state.front.resin
      : Math.max(0, ...state.front.canisters.map((c) => c.ounces[product]))
  const warehouse = product === 'resin' ? state.stock.resin : state.stock.ounces[product]
  return Math.max(front, Math.min(frontLimit(product, config), warehouse))
}

/**
 * True if the supplies make at least one unlocked color: an empty can, a full can's resin and the
 * powder for an unlocked sheen (8.1), and the pigments of an unlocked color. 5.10: what's up front
 * counts too. 8.5: empty cans and powder add up (a case or a bag tops its supply up), but resin
 * and each pigment count only as much as one canister can hold at once (`usableUnits`).
 */
export function canMakePaint(state: SupplyState, config: Config = CONFIG): boolean {
  const { stock, front } = state
  const scoops = fewestScoops(state, config)
  if (stock.emptyCans + front.emptyCans < 1) return false
  if (scoops === null || stock.powder + front.powder < scoops) return false
  if (usableUnits(state, 'resin', config) < baseResin(config)) return false
  return makeableRecipes(state, config).some((recipe) =>
    INGREDIENT_IDS.every((id) => recipe[id] === 0 || usableUnits(state, id, config) >= recipe[id])
  )
}

/**
 * Hundredths of an ounce of a canister product to buy so one can gets `need` (`usableUnits`): none
 * if it already can, else enough that the warehouse fills a cartridge with it.
 */
function unitsToBuy(
  state: SupplyState,
  product: 'resin' | IngredientId,
  need: number,
  config: Config
): number {
  if (need <= 0 || usableUnits(state, product, config) >= need) return 0
  const warehouse = product === 'resin' ? state.stock.resin : state.stock.ounces[product]
  return need - warehouse
}

/** What the fewest packages of `product` holding at least `units` cost, in whole dollars. */
function cheapestFor(product: ProductId, units: number, config: Config): number {
  if (units <= 0) return 0
  const size = packUnits(product, 0, config)
  return size > 0 ? supplyLinePrice(product, Math.ceil(units / size), config) : Infinity
}

/**
 * The least the shop would charge for what's missing to make one unlocked color (an empty can, a
 * base's resin and powder, 8.1, and the pigments), in whole dollars; `Infinity` if nothing
 * unlocked can be made at all. 8.5: counts what's up front as `canMakePaint` does.
 */
export function basicsCost(state: SupplyState, config: Config = CONFIG): number {
  const { stock, front, unlocks } = state
  const can = stock.emptyCans + front.emptyCans >= 1 ? 0 : cheapestFor('emptyCans', 1, config)
  const scoops = fewestScoops({ unlocks }, config)
  if (scoops === null) return Infinity
  const resin = unitsToBuy(state, 'resin', baseResin(config), config)
  const base =
    cheapestFor('resin', ouncesOf(resin), config) +
    cheapestFor('powder', scoops - stock.powder - front.powder, config)
  let paint = Infinity
  for (const recipe of makeableRecipes(state, config)) {
    let cost = 0
    for (const id of INGREDIENT_IDS) {
      cost += cheapestFor(id, ouncesOf(unitsToBuy(state, id, recipe[id], config)), config)
    }
    paint = Math.min(paint, cost)
  }
  return can + base + paint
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
