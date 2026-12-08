import type {
  DayHud,
  ShopExpansionHud,
  ShopHud,
  ShopMachineHud,
  ShopProductHud,
} from '@/src/session'
import {
  CONFIG,
  formatOunces,
  productKind,
  productName,
  toUnits,
  type MachineKind,
  type CartProduct,
  type DayForecast,
  type DayStep,
  type ProductId,
  type ProductKind,
} from '@/src/sim'
import { moneyText } from './dayText'
import { expansionUnlockNote, machineUnlockNote, productUnlockNote } from './unlockText'

/*
 * The shared shop between days (the Inventory spec): a tab per kind of supply (empty cans,
 * sheens, ingredients), one for storage, one for equipment (machines) and one for expansions (the
 * warehouse and the rooms after it), with what's on hand now and once the cart is delivered,
 * each supply's one package (1 can, 1 sheen unit, 8 oz) with a "−" and "+", its price, the bulk
 * discounts that apply by themselves past a quantity and the line's total, the shelf upgrades
 * (bought in order, one at a time), and the cart's total and the cash it leaves. Either player
 * adds packages or takes them out; the sim checks every change (cash, storage room, unlocks) and a
 * change clears both ready marks, so both agree to the final cart. The host's confirm buys it.
 */

/**
 * A cart change from a shop button: packages of a product's size added (or taken out), or a shelf
 * upgrade (`product` `shelf`, `pack` the upgrade).
 */
export type CartChangeHandler = (
  step: DayStep,
  product: CartProduct,
  pack: number,
  delta: number
) => void

/** A product's units: "cans", "units" or "oz". */
function unitWord(kind: ProductKind, amount: number): string {
  if (kind === 'ingredient') return 'oz'
  if (kind === 'sheen') return amount === 1 ? 'unit' : 'units'
  return amount === 1 ? 'can' : 'cans'
}

/** A range, e.g. "3–5" or "4". */
function rangeText(min: number, max: number): string {
  return min === max ? String(min) : `${min}–${max}`
}

/** About how much of a product the forecast day takes, or `null` if it isn't asked for. */
function forecastFor(forecast: DayForecast, product: ProductId): string | null {
  if (product === 'emptyCans') {
    return `about ${rangeText(forecast.cans.min, forecast.cans.max)} cans`
  }
  const sheen = forecast.sheens.find((s) => s.id === product)
  if (sheen) return `about ${rangeText(sheen.min, sheen.max)} cans`
  const ingredient = forecast.ingredients.find((i) => i.id === product)
  if (ingredient) return `about ${rangeText(ingredient.min, ingredient.max)} oz`
  return null
}

/** The forecast in words: cans, sheens and ingredients, not exact orders. */
export function ForecastView({
  forecast,
  today,
  notYet = [],
}: {
  forecast: DayForecast
  today: boolean
  /** Products that unlock on the forecast day: the shop doesn't sell them tonight. */
  notYet?: readonly ProductId[]
}) {
  const when = today ? 'today' : `on day ${forecast.day}`
  const later = (id: ProductId) =>
    notYet.includes(id) ? ' (unlocks tomorrow — buy before opening)' : ''
  const sheens = forecast.sheens
    .map((s) => `${productName(s.id)} ${rangeText(s.min, s.max)}${later(s.id)}`)
    .join(', ')
  const ingredients = forecast.ingredients
    .map((i) => `${productName(i.id)} ${rangeText(i.min, i.max)} oz${later(i.id)}`)
    .join(', ')
  return (
    <div className="day-forecast-detail">
      <p>
        Forecast: about {rangeText(forecast.cans.min, forecast.cans.max)} cans of paint {when}
        {forecast.maxOrderSize > 1 ? `, in orders of up to ${forecast.maxOrderSize} cans` : ''}.
      </p>
      {sheens && <p>Likely sheens (cans): {sheens}.</p>}
      {ingredients && <p>Likely ingredients: {ingredients}.</p>}
      <p className="day-forecast-note">A rough guide: customers choose on the day.</p>
    </div>
  )
}

/** The day the shop buys for: today before opening, tomorrow at the results. */
function shopDay(shop: ShopHud): number {
  return shop.step.step === 'next' ? shop.step.day + 1 : shop.step.day
}

/** A product's bulk discounts in words, e.g. "5% off from 5, 10% off from 10". */
function discountText(product: ShopProductHud): string {
  return product.discounts
    .map((d) => `${d.percent}% off from ${d.minUnits}${product.kind === 'ingredient' ? ' oz' : ''}`)
    .join(', ')
}

/**
 * A product's row: name, on hand now and after delivery, forecast, its one package's price and
 * bulk discounts, "−" count "+" and the line's total.
 */
function ProductRow({
  product,
  shop,
  forecast,
  onChange,
  disabled,
}: {
  product: ShopProductHud
  shop: ShopHud
  /** `null` hides "Needed" (the tutorial's shop has no real day to forecast). */
  forecast: DayForecast | null
  onChange: CartChangeHandler
  disabled: boolean
}) {
  const name = productName(product.id)
  // Ingredients in stock may be fractional (5.4): shown to a tenth of an ounce.
  const words = (n: number) =>
    `${product.kind === 'ingredient' ? formatOunces(toUnits(n)) : n} ${unitWord(product.kind, n)}`
  const needed = forecast ? forecastFor(forecast, product.id) : null
  const pack = words(product.packUnits)
  const label = product.packUnits === 1 ? name : `${name}, ${pack}`
  const discounts = discountText(product)
  // Why no more can be added (also the "+" button's tooltip).
  const refusal = product.unlocked ? product.addProblem : null
  return (
    <li className={product.unlocked ? 'shop-product' : 'shop-product locked'}>
      <div className="shop-product-head">
        <strong>{name}</strong>
        <span className="shop-onhand">
          On hand {words(product.stock)}
          {product.projected !== product.stock && <> → {words(product.projected)}</>}
        </span>
        {product.unlocked && needed && <span className="shop-needed">Needed: {needed}</span>}
      </div>
      {product.unlocked ? (
        <>
          <div className="shop-line" role="group" aria-label={label}>
            <span className="shop-price">
              {pack} {moneyText(product.packPrice)}
              {discounts && <span className="shop-discounts"> · {discounts}</span>}
            </span>
            <span className="shop-pack-count">
              <button
                type="button"
                className="small-button"
                aria-label={`Remove ${label}`}
                disabled={disabled || product.count === 0}
                onClick={() => onChange(shop.step, product.id, 0, -1)}
              >
                −
              </button>
              <output aria-label={`${label} in cart`}>{product.count}</output>
              <button
                type="button"
                className="small-button"
                aria-label={`Add ${label}`}
                title={product.addProblem ?? undefined}
                disabled={disabled || product.addProblem !== null}
                onClick={() => onChange(shop.step, product.id, 0, 1)}
              >
                +
              </button>
            </span>
            <span className="shop-line-total" aria-label={`${name} line total`}>
              {product.count > 0 ? moneyText(product.lineTotal) : ''}
              {product.count > 0 && product.discountPercent > 0 && (
                <span className="shop-discount"> ({product.discountPercent}% off)</span>
              )}
            </span>
          </div>
          {refusal && <p className="shop-refusal">{refusal}</p>}
        </>
      ) : (
        <p className="shop-locked">Locked: {productUnlockNote(product.id, shopDay(shop))}</p>
      )}
    </li>
  )
}

/** The storage limits for a tab's kind of supply. */
function roomText(kind: ProductKind, shop: ShopHud): string {
  const { capacity, sheenUnits } = shop
  if (kind === 'emptyCans') return `The store keeps up to ${capacity.emptyCans} empty cans.`
  if (kind === 'sheen') {
    const after = sheenUnits.projected !== sheenUnits.now ? ` → ${sheenUnits.projected}` : ''
    return `The store keeps up to ${capacity.sheenUnits} sheen units in all (on hand ${sheenUnits.now}${after}).`
  }
  return `The store keeps up to ${capacity.ouncesPerIngredient} oz of each ingredient.`
}

/** One supply tab: every product of that kind (locked ones marked). */
export function ShopTab({
  kind,
  shop,
  forecast,
  onChange,
  disabled,
}: {
  kind: ProductKind
  shop: ShopHud
  /** `null` hides "Needed" (the tutorial's shop has no real day to forecast). */
  forecast: DayForecast | null
  onChange: CartChangeHandler
  disabled: boolean
}) {
  const products = shop.products.filter((p) => p.kind === kind)
  return (
    <div className="shop-tab">
      <p className="shop-room">{roomText(kind, shop)}</p>
      <ul className="shop-products">
        {products.map((product) => (
          <ProductRow
            key={product.id}
            product={product}
            shop={shop}
            forecast={forecast}
            onChange={onChange}
            disabled={disabled}
          />
        ))}
      </ul>
    </div>
  )
}

/**
 * The storage tab: the shelf now (and once the cart is bought) and its upgrades, each with its
 * price and whether it's owned, in the cart, or can be added. Upgrades are bought in order; taking
 * one out of the cart takes out the ones after it too.
 */
export function StorageTab({
  shop,
  onChange,
  disabled,
}: {
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  // Only the next upgrade to buy says why it can't be added (the later ones wait for it).
  const next = shop.upgrades.find((u) => !u.owned && !u.inCart)?.pack
  const after =
    shop.projectedShelfCapacity !== shop.shelfCapacity ? ` → ${shop.projectedShelfCapacity}` : ''
  return (
    <div className="shop-tab">
      <p className="shop-room">
        The shelf holds {shop.shelfCapacity}
        {after} cans of finished paint, kept from day to day for orders that want them. Each upgrade
        adds shelves in the store; buy them in order.
      </p>
      <table className="shop-storage">
        <thead>
          <tr>
            <th scope="col">Shelf</th>
            <th scope="col">Price</th>
            <th scope="col" />
          </tr>
        </thead>
        <tbody>
          {shop.upgrades.map((upgrade) => {
            const label = `Shelf for ${upgrade.capacity} cans`
            return (
              <tr key={upgrade.pack}>
                <th scope="row">{upgrade.capacity} cans</th>
                <td>{moneyText(upgrade.cost)}</td>
                <td>
                  {upgrade.owned ? (
                    'Owned'
                  ) : upgrade.inCart ? (
                    <>
                      In cart{' '}
                      <button
                        type="button"
                        className="small-button"
                        aria-label={`Remove ${label}`}
                        disabled={disabled}
                        onClick={() => onChange(shop.step, 'shelf', upgrade.pack, -1)}
                      >
                        Remove
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="small-button"
                        aria-label={`Add ${label}`}
                        title={upgrade.addProblem ?? undefined}
                        disabled={disabled || upgrade.addProblem !== null}
                        onClick={() => onChange(shop.step, 'shelf', upgrade.pack, 1)}
                      >
                        Add
                      </button>
                      {upgrade.pack === next && upgrade.addProblem && (
                        <span className="shop-refusal"> {upgrade.addProblem}</span>
                      )}
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** What each machine does, in a few words (the Warehouse spec's table). */
const MACHINE_BLURBS: Readonly<Record<MachineKind, string>> = {
  shaker: `Shakes a sealed can in ${CONFIG.machines.shaker.shakeSeconds} s.`,
  expressShaker: `Shakes a sealed can in ${CONFIG.machines.expressShaker.shakeSeconds} s.`,
  dualShaker: `Two cans at once, each on its own ${CONFIG.machines.dualShaker.shakeSeconds} s cycle. Takes two spots.`,
  mixer: 'Another mixer, so two cans can be mixed at once.',
  advancedMixer: 'Pours twice as fast. You still enter the formula yourself.',
  lidStation: 'Another lid station, for hammering two lids at once.',
  autoLidHammer: `Lids and seals a full can on its own in ${CONFIG.machines.autoLidHammer.sealSeconds} s. Holds one can.`,
  worktable: `Holds ${CONFIG.machines.worktable.slots} cans for a while. Finished paint still goes on the shelf at night.`,
  supplyRack: `Room for ${CONFIG.machines.supplyRack.capacity?.emptyCans ?? 0} more empty cans, ${
    CONFIG.machines.supplyRack.capacity?.sheenUnits ?? 0
  } more sheen units and ${CONFIG.machines.supplyRack.capacity?.ouncesPerIngredient ?? 0} oz more of each ingredient.`,
}

/**
 * The equipment tab: every machine with what it does, its price, how many the store has and
 * whether one can be added (locked machines say when they unlock). Bought machines are built
 * behind the front desk, in the first free spot, when the cart is bought.
 */
export function EquipmentTab({
  shop,
  onChange,
  disabled,
}: {
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  const room = shop.machineRoom
  const warehouse = shop.expansions.some((e) => e.owned || e.inCart)
  return (
    <div className="shop-tab">
      <p className="shop-room">
        {warehouse
          ? 'New machines go on the open floor behind the front desk, then in the warehouse: '
          : 'New machines go in the open area behind the front desk: '}
        {room === 0
          ? 'it is full.'
          : `room for ${room} more ${room === 1 ? 'machine' : 'machines'} (a dual shaker takes two).`}
      </p>
      <ul className="shop-products">
        {shop.machines.map((machine) => (
          <MachineRow
            key={machine.kind}
            machine={machine}
            shop={shop}
            onChange={onChange}
            disabled={disabled}
          />
        ))}
      </ul>
    </div>
  )
}

function MachineRow({
  machine,
  shop,
  onChange,
  disabled,
}: {
  machine: ShopMachineHud
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  const label = machine.name
  return (
    <li className={machine.unlocked ? 'shop-product' : 'shop-product locked'}>
      <div className="shop-product-head">
        <strong>{machine.name}</strong>
        <span className="shop-onhand">
          Owned {machine.owned}
          {machine.inCart > 0 && <> → {machine.owned + machine.inCart}</>}
        </span>
        <span className="shop-needed">{MACHINE_BLURBS[machine.kind]}</span>
      </div>
      {machine.unlocked ? (
        <>
          <div className="shop-packs">
            <div className="shop-pack" role="group" aria-label={label}>
              <span className="shop-pack-size">
                <strong>{moneyText(machine.price)}</strong>
              </span>
              <span className="shop-pack-count">
                <button
                  type="button"
                  className="small-button"
                  aria-label={`Remove ${label}`}
                  disabled={disabled || machine.inCart === 0}
                  onClick={() => onChange(shop.step, 'machine', machine.pack, -1)}
                >
                  −
                </button>
                <output aria-label={`${label} in cart`}>{machine.inCart}</output>
                <button
                  type="button"
                  className="small-button"
                  aria-label={`Add ${label}`}
                  title={machine.addProblem ?? undefined}
                  disabled={disabled || machine.addProblem !== null}
                  onClick={() => onChange(shop.step, 'machine', machine.pack, 1)}
                >
                  +
                </button>
              </span>
            </div>
          </div>
          {machine.addProblem && machine.inCart === 0 && (
            <p className="shop-refusal">{machine.addProblem}</p>
          )}
        </>
      ) : (
        <p className="shop-locked">Locked: {machineUnlockNote(machine.kind, shopDay(shop))}</p>
      )}
    </li>
  )
}

/** "Bulk storage: room for 20 more empty cans, …", or `null` for an expansion without any. */
function capacityText(capacity: ShopExpansionHud['capacity']): string | null {
  if (capacity.emptyCans + capacity.sheenUnits + capacity.ouncesPerIngredient === 0) return null
  return (
    `Bulk storage: room for ${capacity.emptyCans} more empty cans, ${capacity.sheenUnits} more ` +
    `sheen units and ${capacity.ouncesPerIngredient} oz more of each ingredient.`
  )
}

/** What each expansion is, in a few words. */
const EXPANSION_BLURBS: Readonly<Record<ShopExpansionHud['id'], string>> = {
  warehouse:
    'Opens the locked door behind the desk: open floor for more machines, and the worktable and ' +
    'supply rack in the equipment tab.',
  warehouseExtension: 'Opens the warehouse’s south wall into more open floor for machines.',
  bulkSupplyRoom: 'A storage room through the warehouse’s east wall, with a little open floor.',
  productionAnnex: 'The largest open floor for machines, through the extension’s east wall.',
}

/**
 * The expansion tab: the warehouse and the rooms after it, bought in order, each once, with its
 * price, what it adds and whether it can be added (locked ones say when they unlock). It's built
 * when the cart is bought: the new floor is staff-only, and machines can be moved onto it.
 */
export function ExpansionTab({
  shop,
  onChange,
  disabled,
}: {
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  // Only the next one to buy says why it can't be added (the later ones wait for it).
  const next = shop.expansions.find((e) => !e.owned && !e.inCart)?.pack
  return (
    <div className="shop-tab">
      <p className="shop-room">
        More room behind the scenes, for staff only: buy them in order. Each is built when the cart
        is bought.
      </p>
      <ul className="shop-products">
        {shop.expansions.map((expansion) => {
          const label = expansion.name
          const room = capacityText(expansion.capacity)
          return (
            <li
              key={expansion.id}
              className={expansion.unlocked ? 'shop-product' : 'shop-product locked'}
            >
              <div className="shop-product-head">
                <strong>{expansion.name}</strong>
                <span className="shop-onhand">{moneyText(expansion.cost)}</span>
                <span className="shop-needed">
                  {EXPANSION_BLURBS[expansion.id]}
                  {room && ` ${room}`}
                </span>
              </div>
              {expansion.owned ? (
                <p className="shop-owned">Owned</p>
              ) : !expansion.unlocked ? (
                <p className="shop-locked">
                  Locked: {expansionUnlockNote(expansion.id, shopDay(shop))}
                </p>
              ) : expansion.inCart ? (
                <p>
                  In cart{' '}
                  <button
                    type="button"
                    className="small-button"
                    aria-label={`Remove ${label}`}
                    disabled={disabled}
                    onClick={() => onChange(shop.step, 'expansion', expansion.pack, -1)}
                  >
                    Remove
                  </button>
                </p>
              ) : (
                <p>
                  <button
                    type="button"
                    className="small-button"
                    aria-label={`Add ${label}`}
                    title={expansion.addProblem ?? undefined}
                    disabled={disabled || expansion.addProblem !== null}
                    onClick={() => onChange(shop.step, 'expansion', expansion.pack, 1)}
                  >
                    Add
                  </button>
                  {expansion.pack === next && expansion.addProblem && (
                    <span className="shop-refusal"> {expansion.addProblem}</span>
                  )}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** "5 empty cans, 5 Matte, 16 oz White": the supplier credit's kit in words. */
function kitText(kit: ShopHud['credit']['kit']): string {
  return kit
    .map(({ product, units }) => {
      const kind = productKind(product)
      if (kind === 'ingredient') return `${units} oz ${productName(product)}`
      if (kind === 'sheen') return `${units} ${productName(product)}`
      return `${units} empty ${units === 1 ? 'can' : 'cans'}`
    })
    .join(', ')
}

/** Which part of the next sales repays the credit, from its share in percent. */
function repaidFrom(percent: number): string {
  if (percent >= 100) return 'your next sales'
  if (percent === 50) return 'half of each of your next sales'
  return `${percent}% of each of your next sales`
}

/**
 * The emergency supplier credit, under every tab: what's still owed on it, and, when the players
 * can't make paint and can't afford to, the offer (a basic kit paid by the supplier, added to
 * anything still owed and repaid from a share of the next sales with a surcharge) and a button to
 * put it in the cart or take it out.
 */
export function CreditOffer({
  shop,
  onChange,
  disabled,
}: {
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  const { credit } = shop
  const offered = credit.inCart || credit.addProblem === null
  if (!offered && credit.owed === 0) return null
  const owed = credit.owed > 0 && (
    <p>
      Supplier credit: <strong>{moneyText(credit.owed)}</strong> still owed, repaid from{' '}
      {repaidFrom(credit.repayPercent)}.
    </p>
  )
  if (!offered) {
    return (
      <section className="shop-credit" aria-label="Supplier credit">
        {owed}
      </section>
    )
  }
  const terms = (
    <>
      {kitText(credit.kit)} ({moneyText(credit.amount)}), repaid from{' '}
      {repaidFrom(credit.repayPercent)} with a surcharge: {moneyText(credit.repay)}
      {credit.owed > 0
        ? `, making ${moneyText(credit.owed + credit.repay)} owed in all`
        : ' in all'}
      .
    </>
  )
  return (
    <section className="shop-credit" aria-label="Supplier credit">
      {owed}
      {credit.inCart ? (
        <p>Supplier credit in the cart: {terms}</p>
      ) : (
        <p>
          You can&apos;t make any paint and can&apos;t afford supplies. The supplier offers credit:{' '}
          {terms}
        </p>
      )}
      <button
        type="button"
        className="small-button"
        disabled={disabled}
        onClick={() => onChange(shop.step, 'credit', 0, credit.inCart ? -1 : 1)}
      >
        {credit.inCart ? 'Remove supplier credit' : 'Take supplier credit'}
      </button>
    </section>
  )
}

/** The cart's total, the cash it leaves and why it can't be bought, under every tab. */
export function CartSummary({ day, shop }: { day: DayHud; shop: ShopHud }) {
  const when = day.phase === 'results' ? 'before the next day' : 'before opening'
  return (
    <section className="shop-cart" aria-label="Cart">
      {shop.packages === 0 ? (
        <p>
          {shop.credit.inCart
            ? `Cart: supplier credit only (no cash). Delivered ${when}.`
            : 'Cart: empty.'}
        </p>
      ) : (
        <p>
          Cart: {shop.packages} {shop.packages === 1 ? 'item' : 'items'},{' '}
          <strong>{moneyText(shop.total)}</strong>
          {shop.credit.inCart ? ' and the supplier credit' : ''}. Cash after:{' '}
          {moneyText(shop.cashAfter)}. Delivered {when}.
        </p>
      )}
      <p className="shop-cart-note">
        Either of you can change the cart; a change clears both ready marks.
      </p>
      {shop.problem && (
        <p className="shop-problem" role="alert">
          {shop.problem}
        </p>
      )}
    </section>
  )
}
