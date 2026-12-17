import type {
  ShopExpansionHud,
  ShopHud,
  ShopMachineHud,
  ShopProductHud,
  ShopShelfHud,
  ShopStoreUpgradeHud,
} from '@/src/session'
import {
  CONFIG,
  INGREDIENT_IDS,
  formatOunces,
  machineSealSeconds,
  machineShakeSeconds,
  productKind,
  productName,
  toUnits,
  upgradedConfig,
  type Config,
  type MachineKind,
  type CartProduct,
  type DayStep,
  type ProductKind,
} from '@/src/sim'
import { moneyText } from './dayText'
import { IngredientSymbol } from './IngredientSymbol'
import { expansionUnlockNote } from './unlockText'
import { UPGRADE_GROUPS, upgradeEffectText } from './upgradeText'

/*
 * The shared shop between days (the Inventory spec, made simpler in 5.8): the everyday restock
 * ("Restock for tomorrow", and each supply with what's on hand and a "−" and "+"; bulk discounts
 * apply by themselves past a quantity), and, out of the way under Upgrades, the machines, the
 * shelves (new front or warehouse shelves and upgrades to 4 slots) and the expansions. Under every tab: the supplier credit when
 * it's offered or owed, and the cart's total and the cash it leaves. Either player adds packages
 * or takes them out; the sim checks every change (cash, storage room, unlocks) and a change clears
 * both ready marks, so both agree to the final cart. The host's confirm buys it.
 */

/**
 * A cart change from a shop button: packages of a product's size added (or taken out), or a shelf
 * purchase (`product` `shelf`, `pack` the purchase and its place in line, `shelfPack`).
 */
export type CartChangeHandler = (
  step: DayStep,
  product: CartProduct,
  pack: number,
  delta: number
) => void

/** A product's units after a number: "cans", "scoops" or "oz". */
function unitWord(kind: ProductKind, amount: number): string {
  if (kind === 'ingredient' || kind === 'resin') return 'oz'
  if (kind === 'powder') return amount === 1 ? 'scoop' : 'scoops'
  return amount === 1 ? 'can' : 'cans'
}

/** The day the shop buys for: today before opening, tomorrow at the results. */
function shopDay(shop: ShopHud): number {
  return shop.step.step === 'next' ? shop.step.day + 1 : shop.step.day
}

/** A product's bulk discounts in words, e.g. "5% off from 5, 10% off from 10". */
function discountText(product: ShopProductHud): string {
  return product.discounts
    .map((d) => `${d.percent}% off from ${d.minUnits} ${unitWord(product.kind, d.minUnits)}`)
    .join(', ')
}

/**
 * A small mark beside a supply's name: an empty can, a drop of resin or a heap of powder (8.1), an
 * ingredient's symbol.
 */
function SupplyMark({ product }: { product: ShopProductHud }) {
  if (product.kind === 'ingredient') {
    const ingredient = INGREDIENT_IDS.find((id) => id === product.id)
    return ingredient ? <IngredientSymbol ingredient={ingredient} /> : null
  }
  if (product.kind === 'resin') {
    return (
      <svg className="shop-mark" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <path
          d="M10 3c3 4.5 5 7 5 9.5a5 5 0 0 1-10 0C5 10 7 7.5 10 3z"
          fill="#f0b46a"
          stroke="#2b2620"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (product.kind === 'powder') {
    return (
      <svg className="shop-mark" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <path
          d="M3 16c1.5-5 4-8 7-8s5.5 3 7 8z"
          fill="#ece7dc"
          stroke="#2b2620"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  return (
    <svg className="shop-mark" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path
        d="M5 5.5h10v10.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 5 16z"
        fill="#c9ccd1"
        stroke="#2b2620"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <ellipse cx="10" cy="5.5" rx="5" ry="1.8" fill="#e6e8eb" stroke="#2b2620" strokeWidth="1.5" />
    </svg>
  )
}

/**
 * A supply's row: its mark and name (with the package for ingredients: "White · 8 oz"), what's on
 * hand, "−" count "+", and the price: a package's before anything is in the cart, then the line's
 * total with a small tag once a bulk discount applies.
 */
function SupplyRow({
  product,
  shop,
  onChange,
  disabled,
}: {
  product: ShopProductHud
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  const name = productName(product.id)
  // Ingredients in stock may be fractional (5.4): shown to a tenth of an ounce.
  const amount = (n: number) =>
    product.kind === 'ingredient' || product.kind === 'resin'
      ? `${formatOunces(toUnits(n))} oz`
      : String(n)
  const pack = `${product.packUnits} ${unitWord(product.kind, product.packUnits)}`
  const label = product.packUnits === 1 ? name : `${name}, ${pack}`
  const discounts = discountText(product)
  return (
    <li className="shop-supply">
      <span className="shop-supply-name">
        <SupplyMark product={product} />
        <strong>{name}</strong>
        {(product.kind === 'resin' || product.kind === 'powder') && (
          <span className="shop-supply-kind"> for bases</span>
        )}
        {product.packUnits !== 1 && <span className="shop-supply-kind"> · {pack}</span>}
      </span>
      <span className="shop-have">
        You have {amount(product.stock)} in the warehouse
        {product.front > 0 && `, ${amount(product.front)} up front`}
      </span>
      <span className="shop-pack-count" role="group" aria-label={label}>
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
      <span
        className="shop-line-total"
        aria-label={`${name} price`}
        title={discounts ? `Bulk discount: ${discounts}` : undefined}
      >
        {product.count > 0 ? (
          <>
            {moneyText(product.lineTotal)}
            {product.discountPercent > 0 && (
              <span className="shop-discount-tag">{product.discountPercent}% off</span>
            )}
          </>
        ) : (
          <span className="shop-each">{moneyText(product.packPrice)} each</span>
        )}
      </span>
    </li>
  )
}

/**
 * The everyday restock (5.8): "Restock for tomorrow" (or today, before opening), which tops the
 * cart up for the day the shop buys for, then every supply the shop sells with what's on hand and
 * a "−" and "+". Locked supplies aren't listed. Storage limits and the cash show only as a short
 * note when a supply has no room, or no cash, for more.
 */
export function SuppliesView({
  shop,
  onChange,
  onRestock,
  disabled,
}: {
  shop: ShopHud
  onChange: CartChangeHandler
  onRestock: (step: DayStep) => void
  disabled: boolean
}) {
  const products = shop.products.filter((p) => p.unlocked)
  const blocked = (by: 'room' | 'cash') =>
    products.filter((p) => p.blockedBy === by).map((p) => productName(p.id))
  const full = blocked('room')
  const short = blocked('cash')
  const { restock } = shop
  const when = shop.step.step === 'next' ? 'tomorrow' : 'today'
  return (
    <div className="shop-supplies-view">
      <div className="shop-restock">
        <button
          type="button"
          className="action-button"
          disabled={disabled || restock.packages === 0}
          onClick={() => onRestock(shop.step)}
        >
          Restock for {when}
        </button>
        <span className="shop-restock-note">
          {restock.packages > 0
            ? `Adds ${restock.packages} ${restock.packages === 1 ? 'item' : 'items'}, ${moneyText(restock.total)}`
            : restock.stocked
              ? `Stocked up for ${when}.`
              : (shop.problem ?? 'No cash or room for more.')}
        </span>
      </div>
      <ul className="shop-supplies" aria-label="Supplies">
        {products.map((product) => (
          <SupplyRow
            key={product.id}
            product={product}
            shop={shop}
            onChange={onChange}
            disabled={disabled}
          />
        ))}
      </ul>
      {full.length > 0 && <p className="shop-room-note">No room for more {full.join(', ')}.</p>}
      {short.length > 0 && (
        <p className="shop-room-note">Not enough cash for more {short.join(', ')}.</p>
      )}
    </div>
  )
}

/** What each shelf purchase is called in the shop, and what it says about how many there are. */
const SHELF_ROWS: Record<
  ShopShelfHud['purchase'],
  { name: string; label: string; have: (owned: number, total: number) => string }
> = {
  front: {
    name: 'Front shelf (2 slots)',
    label: 'a front shelf',
    have: (owned, total) => `${owned} of ${total} built`,
  },
  warehouse: {
    name: 'Warehouse shelf (2 slots)',
    label: 'a warehouse shelf',
    have: (owned, total) => `${owned} of ${total} built`,
  },
  upgrade: {
    name: 'Upgrade a shelf to 4 slots',
    label: 'a shelf upgrade',
    have: (owned, total) => `${owned} of ${total} at 4 slots`,
  },
}

/**
 * The storage tab: the shelf now (and once the cart is bought) and what it can buy: a new front
 * shelf, a new warehouse shelf (each 2 slots) or an upgrade of a 2-slot shelf to 4 slots, each
 * with the next one's price (every shelf purchase makes the next one dearer), how many are built,
 * and how many are in the cart.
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
  const after =
    shop.projectedShelfCapacity !== shop.shelfCapacity ? ` → ${shop.projectedShelfCapacity}` : ''
  return (
    <div className="shop-tab">
      <p className="shop-room">
        The shelves hold {shop.shelfCapacity}
        {after} cans of finished paint, kept from day to day for orders that want them. A new shelf
        has 2 slots and can be upgraded once to 4 (front shelves first). Each purchase makes the
        next one a little dearer.
      </p>
      <table className="shop-storage">
        <thead>
          <tr>
            <th scope="col">Shelf</th>
            <th scope="col">You have</th>
            <th scope="col">Price</th>
            <th scope="col" />
          </tr>
        </thead>
        <tbody>
          {shop.shelves.map((item) => {
            const row = SHELF_ROWS[item.purchase]
            const done = item.left === 0
            return (
              <tr key={item.purchase}>
                <th scope="row">{row.name}</th>
                <td>{row.have(item.owned, item.total)}</td>
                <td>{done ? '—' : moneyText(item.price)}</td>
                <td>
                  {item.inCart > 0 && (
                    <>
                      {item.inCart} in cart{' '}
                      <button
                        type="button"
                        className="small-button"
                        aria-label={`Remove ${row.label}`}
                        disabled={disabled || item.removePack === null}
                        onClick={() =>
                          item.removePack !== null &&
                          onChange(shop.step, 'shelf', item.removePack, -1)
                        }
                      >
                        Remove
                      </button>{' '}
                    </>
                  )}
                  {done ? (
                    item.inCart === 0 && 'All bought'
                  ) : (
                    <>
                      <button
                        type="button"
                        className="small-button"
                        aria-label={`Add ${row.label}`}
                        title={item.addProblem ?? undefined}
                        disabled={disabled || item.addProblem !== null}
                        onClick={() => onChange(shop.step, 'shelf', item.pack, 1)}
                      >
                        Add
                      </button>
                      {item.addProblem && <span className="shop-refusal"> {item.addProblem}</span>}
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

/**
 * The store upgrades (6.9, under Upgrades): every upgrade, grouped, each on one row with its
 * tiers (filled dots for those owned, outlined for those in the cart), its one-line effect (now
 * → with the next tier, or where it stands once every tier is bought), the next tier's price and
 * an Add button, or when it's sold from. Tiers are bought in order; taking one out of the cart
 * takes out the line's later ones too.
 */
export function StoreUpgradesTab({
  shop,
  onChange,
  disabled,
}: {
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  return (
    <div className="shop-tab shop-upgrades">
      {UPGRADE_GROUPS.map(([group, heading]) => {
        const lines = shop.storeUpgrades.filter((u) => u.group === group)
        if (lines.length === 0) return null
        return (
          <section key={group} className="shop-upgrade-group" aria-label={heading}>
            <h3>{heading}</h3>
            <ul>
              {lines.map((line) => (
                <StoreUpgradeRow
                  key={line.id}
                  line={line}
                  shop={shop}
                  onChange={onChange}
                  disabled={disabled}
                />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function StoreUpgradeRow({
  line,
  shop,
  onChange,
  disabled,
}: {
  line: ShopStoreUpgradeHud
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  const tiers = line.values.length
  const bought = line.owned + line.inCart
  const effect = upgradeEffectText(line.id, bought, line.next?.tier ?? null)
  const { next } = line
  const label = next && tiers > 1 ? `${line.name} ${next.tier + 1}` : line.name
  return (
    <li className="shop-upgrade">
      <span className="shop-upgrade-name">
        <strong>{line.name}</strong>
        {tiers > 1 && (
          <span
            className="shop-upgrade-tiers"
            role="img"
            aria-label={`${line.owned} of ${tiers} owned${line.inCart > 0 ? `, ${line.inCart} in the cart` : ''}`}
          >
            {line.values.map((_, i) => (
              <span
                key={i}
                className={i < line.owned ? 'tier owned' : i < bought ? 'tier in-cart' : 'tier'}
              />
            ))}
          </span>
        )}
      </span>
      <span className="shop-upgrade-effect">{effect}</span>
      <span className="shop-upgrade-buy">
        {line.lastInCart !== null && (
          <button
            type="button"
            className="small-button"
            aria-label={`Remove ${line.name}${tiers > 1 ? ` ${bought}` : ''}`}
            disabled={disabled}
            onClick={() => onChange(shop.step, 'upgrade', line.lastInCart ?? 0, -1)}
          >
            Remove
          </button>
        )}
        {!next ? (
          line.inCart === 0 && <span className="shop-owned">Maxed</span>
        ) : !next.onSale ? (
          <span className="shop-locked">From day {next.fromDay}</span>
        ) : (
          <>
            <strong className="shop-upgrade-price">{moneyText(next.cost)}</strong>
            <button
              type="button"
              className="small-button"
              aria-label={`Add ${label}`}
              title={next.addProblem ?? undefined}
              disabled={disabled || next.addProblem !== null}
              onClick={() => onChange(shop.step, 'upgrade', next.pack, 1)}
            >
              Add
            </button>
          </>
        )}
      </span>
    </li>
  )
}

/**
 * What each machine does, in a few words (the Warehouse spec's table), with the times the store's
 * upgrades give it (6.9: `config` as they make it).
 */
function machineBlurbs(config: Config): Readonly<Record<MachineKind, string>> {
  const { machines } = config
  return {
    shaker: `Shakes a sealed can in ${machineShakeSeconds('shaker', config)} s.`,
    expressShaker: `Shakes a sealed can in ${machineShakeSeconds('expressShaker', config)} s.`,
    dualShaker: `Two cans at once, each on its own ${machineShakeSeconds('dualShaker', config)} s cycle. Takes two spots.`,
    mixer: 'Another mixer, so two cans can be mixed at once.',
    advancedMixer: 'Pours twice as fast. You still enter the formula yourself.',
    lidStation: 'Another lid station, for hammering two lids at once.',
    autoLidHammer: `Lids and seals a full can on its own in ${machineSealSeconds('autoLidHammer', config)} s. Holds one can.`,
    worktable: `Holds ${machines.worktable.slots} cans for a while. Finished paint still goes on the shelf at night.`,
    supplyRack: `Room for ${machines.supplyRack.capacity?.emptyCans ?? 0} more empty cans, ${
      machines.supplyRack.capacity?.resinOunces ?? 0
    } oz more resin, ${machines.supplyRack.capacity?.powderScoops ?? 0} more scoops of powder and ${machines.supplyRack.capacity?.ouncesPerIngredient ?? 0} oz more of each ingredient.`,
  }
}

/**
 * The machines (under Upgrades): every unlocked machine with what it does, its price, how many
 * the store has and whether one can be added (locked ones aren't listed). Bought machines are built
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
  const blurbs = machineBlurbs(upgradedConfig(CONFIG, shop.projectedUpgrades))
  return (
    <div className="shop-tab">
      <p className="shop-room">
        {warehouse
          ? 'New machines go on the open floor behind the front desk, then in the warehouse: '
          : 'New machines go in the open area behind the front desk: '}
        {room === 0
          ? 'it is full.'
          : `room for ${room} more ${room === 1 ? 'machine' : 'machines'} (a dual shaker or a mixer takes two).`}
      </p>
      <ul className="shop-products">
        {shop.machines
          .filter((machine) => machine.unlocked)
          .map((machine) => (
            <MachineRow
              key={machine.kind}
              machine={machine}
              blurb={blurbs[machine.kind]}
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
  blurb,
  shop,
  onChange,
  disabled,
}: {
  machine: ShopMachineHud
  blurb: string
  shop: ShopHud
  onChange: CartChangeHandler
  disabled: boolean
}) {
  const label = machine.name
  return (
    <li className="shop-product">
      <div className="shop-product-head">
        <strong>{machine.name}</strong>
        <span className="shop-onhand">
          Owned {machine.owned}
          {machine.inCart > 0 && <> → {machine.owned + machine.inCart}</>}
        </span>
        <span className="shop-needed">{blurb}</span>
      </div>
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
    </li>
  )
}

/** "Bulk storage: room for 20 more empty cans, …", or `null` for an expansion without any. */
function capacityText(capacity: ShopExpansionHud['capacity']): string | null {
  const total =
    capacity.emptyCans + capacity.resinOunces + capacity.powderScoops + capacity.ouncesPerIngredient
  if (total === 0) return null
  return (
    `Bulk storage: room for ${capacity.emptyCans} more empty cans, ${capacity.resinOunces} oz ` +
    `more resin, ${capacity.powderScoops} more scoops of powder and ` +
    `${capacity.ouncesPerIngredient} oz more of each ingredient.`
  )
}

/** What each expansion is, in a few words. */
const EXPANSION_BLURBS: Readonly<Record<ShopExpansionHud['id'], string>> = {
  warehouse:
    'Part of the store from day 1, through the door behind the desk: where everything you buy is ' +
    'kept (fetch cases and cartridges from its shelves), with open floor for more machines.',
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

/** "5 empty cans, 16 oz Resin, 8 scoops Matting powder, 16 oz White": the kit in words. */
function kitText(kit: ShopHud['credit']['kit']): string {
  return kit
    .map(({ product, units }) => {
      const kind = productKind(product)
      if (kind === 'ingredient' || kind === 'resin') return `${units} oz ${productName(product)}`
      if (kind === 'powder') return `${units} scoops ${productName(product)}`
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
export function CartSummary({ shop }: { shop: ShopHud }) {
  return (
    <section className="shop-cart" aria-label="Cart">
      {shop.packages === 0 ? (
        <p>{shop.credit.inCart ? 'Cart: supplier credit only (no cash).' : 'Cart: empty.'}</p>
      ) : (
        <p>
          Cart: {shop.packages} {shop.packages === 1 ? 'item' : 'items'},{' '}
          <strong>{moneyText(shop.total)}</strong>
          {shop.credit.inCart ? ' and the supplier credit' : ''}. Cash after:{' '}
          {moneyText(shop.cashAfter)}.
        </p>
      )}
      {shop.problem && (
        <p className="shop-problem" role="alert">
          {shop.problem}
        </p>
      )}
    </section>
  )
}
