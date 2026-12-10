import {
  CONFIG,
  confirmDayProblem,
  dayAwaitsReady,
  dayStep,
  sameDayStep,
  dayResults,
  creditKit,
  creditKitTotal,
  creditRepayment,
  PRODUCT_IDS,
  cartChangeProblem,
  cartMachines,
  cartPackages,
  cartProblem,
  cartTotal,
  restockedCart,
  restockTargets,
  roomFor,
  lineTotal,
  MACHINE_KINDS,
  machineCounts,
  machineName,
  machinePrice,
  machineUnlocked,
  projectedLayout,
  machineRoomFor,
  bulkDiscountPercent,
  bulkDiscounts,
  packPrice,
  packUnits,
  productKind,
  supplyLinePrice,
  productUnlocked,
  isProductId,
  projectedShelves,
  cartShelfPurchases,
  builtShelves,
  shelfPack,
  shelfPackParts,
  shelfPurchasePrice,
  shelfPurchasesOwned,
  SHELF_PURCHASES,
  projectedStock,
  customersStillWaiting,
  cartUpgradeTiers,
  projectedUpgrades,
  upgradePack,
  upgradeTierOnSale,
  stockAmount,
  frontAmount,
  suppliesOnHand,
  cartStockCapacity,
  expansionUnlocked,
  expansionsOwned,
  type ProductId,
  daySecondsLeft,
  reviewEntries,
  reviewProblem,
  satisfactionPercent,
  shelfCapacity,
  totalOunces,
  isMovableStation,
  stationTypeName,
  machineMoveOptions,
  tileAt,
  type MachineMoveOption,
  type Config,
  type StoreStats,
  type GameState,
  type PlayerId,
  type Station,
  type StationType,
  type DayStep,
  matchColor,
  type Mix,
} from '@/src/sim'
import type {
  DayHud,
  TodayHud,
  ArrangeTile,
  ArrangeStationHud,
  ArrangeHud,
  ShopProductHud,
  ShopHud,
  ShopExpansionHud,
  ShopMachineHud,
  ShopCreditHud,
  ShopShelfHud,
  ShopStoreUpgradeHud,
  ReviewCanHud,
  ReviewHud,
} from './hudTypes'
import { sameData } from './hudShare'

/*
 * The day's part of the HUD: the day panel, the arrange grid, the shop and the round-end review.
 */

/** The catalog color code a can's mix matches, or `null`. */
export function colorCode(can: Readonly<Mix> | undefined, config: Config): string | null {
  return can ? (matchColor(can, config)?.code ?? null) : null
}

/** Today's top-of-screen figures from the day's totals. */
export function todayHud(stats: Readonly<StoreStats>): TodayHud {
  return {
    revenue: stats.sales + stats.tips,
    served: stats.customersServed,
    lost: stats.customersLost,
    satisfactionPercent: satisfactionPercent(stats),
  }
}

/** The day as `playerId` sees it (see `DayHud`). */
/** How far through the open part of the day `day` is (see `DayHud.dayProgress`). */
function dayProgress(day: GameState['day'], config: Config): number {
  if (day.phase === 'beforeOpening') return 0
  if (day.phase !== 'open') return 1
  const left = daySecondsLeft(day, config)
  const length = config.days.openSeconds
  if (left === null || !(length > 0)) return 0
  return Math.min(1, Math.max(0, 1 - left / length))
}

export function selectDayHud(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): DayHud {
  const { day } = state
  return {
    number: day.number,
    phase: day.phase,
    secondsLeft: daySecondsLeft(day, config),
    dayProgress: dayProgress(day, config),
    awaitingReady: dayAwaitsReady(day),
    readyFor: dayStep(day),
    selfReady: day.ready.includes(playerId),
    partnerReady: day.ready.some((id) => id !== playerId),
    canConfirm: confirmDayProblem(state, config) === null,
    stats: { ...day.stats },
    today: todayHud(day.stats),
    totals: { ...state.stats },
    results: day.phase === 'results' ? dayResults(state, config) : null,
    review: day.phase === 'results' ? selectReview(state, playerId, config) : null,
    shop: selectShop(state, config),
    newUnlocks: [...day.newUnlocks],
    arrange: selectArrange(state, config),
    endDay:
      day.phase === 'afterHours'
        ? {
            day: day.number,
            selfVoted: day.endVotes.includes(playerId),
            partnerVoted: day.endVotes.some((id) => id !== playerId),
            waiting: customersStillWaiting(state),
          }
        : null,
  }
}

/**
 * The last arrange grid worked out for each layout, kept while the step stays the same (keyed by
 * layout, like `shopCache`, so two games in one page don't evict each other).
 */
const arrangeCache = new WeakMap<
  GameState['layout'],
  { step: DayStep; config: Config; hud: ArrangeHud }
>()

function arrangeTile(state: GameState, x: number, y: number): ArrangeTile {
  const tile = tileAt(state.layout, x, y)
  if (!tile || tile.kind === 'wall') return 'wall'
  if (tile.kind === 'void') return 'outside'
  if (tile.kind === 'warehouseDoor') return 'door'
  if (tile.area === 'doorway') return 'opening'
  if (tile.zone === 'customer') return 'customer'
  if (tile.area === 'equipment') return 'equipment'
  return tile.area === 'employeeOpening' ? 'opening' : 'floor'
}

/** A station's name for the arrange grid: "Shelf", "Bin", "Front counter". */
function stationName(type: StationType): string {
  const name = stationTypeName(type)
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * A station's name in the arrange grid: a machine's as elsewhere ("Shaker 2"), any other's by its
 * kind, numbered from its id when the store has more than one of that kind ("Shelf 3").
 */
function arrangeName(state: GameState, station: Readonly<Station>, config: Config): string {
  const machine = machineLabel(state, station, config)
  if (machine) return machine
  const name = stationName(station.type)
  const same = state.layout.stations.filter((s) => s.type === station.type).length
  const number = same > 1 ? /-(\d+)$/.exec(station.id)?.[1] : undefined
  return number ? `${name} ${number}` : name
}

/**
 * The arrange grid (see `ArrangeHud`), or `null` when the shop is closed (moves are only made
 * before opening and at the results) or the store has no staff floor.
 */
function selectArrange(state: GameState, config: Config = CONFIG): ArrangeHud | null {
  const step = dayStep(state.day)
  if (!step) return null
  const cached = arrangeCache.get(state.layout)
  if (cached && cached.config === config && sameDayStep(cached.step, step)) {
    return cached.hud
  }
  const { layout } = state
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      if (tile?.kind !== 'floor' || tile.zone !== 'employee') continue
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }
  if (minX === Infinity) return null
  const window = {
    x: Math.max(0, minX - 1),
    y: Math.max(0, minY - 1),
    width: Math.min(layout.width - 1, maxX + 1) - Math.max(0, minX - 1) + 1,
    height: Math.min(layout.height - 1, maxY + 1) - Math.max(0, minY - 1) + 1,
  }
  const tiles: ArrangeTile[] = []
  for (let y = window.y; y < window.y + window.height; y++) {
    for (let x = window.x; x < window.x + window.width; x++) tiles.push(arrangeTile(state, x, y))
  }
  const inWindow = (s: Station) =>
    s.x < window.x + window.width &&
    window.x < s.x + s.width &&
    s.y < window.y + window.height &&
    window.y < s.y + s.height
  const stations = layout.stations.filter(inWindow).map((s): ArrangeStationHud => ({
    id: s.id,
    name: arrangeName(state, s, config),
    x: s.x,
    y: s.y,
    width: s.width,
    height: s.height,
    facing: s.facing,
    worked: s.interactive,
    movable: isMovableStation(s, config),
  }))
  const hud: ArrangeHud = { step, ...window, tiles, stations, waiting: false, refused: null }
  arrangeCache.set(layout, { step, config, hud })
  return hud
}

/** The last places worked out for a picked-up station (see `selectArrangeOptions`). */
let optionsCache: {
  layout: GameState['layout']
  cart: GameState['day']['cart']
  standing: string
  step: DayStep
  stationId: string
  config: Config
  options: MachineMoveOption[]
} | null = null

/**
 * Every place in the store (each tile and working side) the station `stationId` could be put
 * down now, with why each would be refused (`null` where it fits): what the arrange grid's ghost
 * shows. Empty for a station that can't be moved, or when it's no time to move one. Kept while
 * the layout, cart, step, station and the tiles players stand on stay the same.
 */
export function selectArrangeOptions(
  state: GameState,
  stationId: string,
  config: Config = CONFIG
): MachineMoveOption[] {
  const step = dayStep(state.day)
  if (!step) return []
  // Where players stand matters too (a move may not shut anyone in): their tiles, as a key.
  const scale = config.positionScale
  const standing = state.players
    .map((p) => `${Math.floor(p.x / scale)},${Math.floor(p.y / scale)}`)
    .join(' ')
  const cached = optionsCache
  if (
    cached &&
    cached.config === config &&
    cached.stationId === stationId &&
    cached.layout === state.layout &&
    sameData(cached.cart, state.day.cart) &&
    cached.standing === standing &&
    sameDayStep(cached.step, step)
  ) {
    return cached.options
  }
  const { layout } = state
  const options = machineMoveOptions(
    state,
    stationId,
    { x: 0, y: 0, width: layout.width, height: layout.height },
    config
  )
  optionsCache = { layout, cart: state.day.cart, standing, step, stationId, config, options }
  return options
}

/**
 * The last shop worked out for each store layout, kept while everything it reads stays the same
 * (it checks every machine and expansion against the layout, which takes a while in a big store).
 * Keyed by the layout object so two games in one page (a host and a guest side by side, as in the
 * network tests) each keep their own entry instead of evicting each other every frame. The parts
 * of the state are compared by value: a guest decodes fresh objects from every snapshot.
 */
const shopCache = new WeakMap<
  GameState['layout'],
  {
    state: Pick<
      GameState,
      'layout' | 'stock' | 'front' | 'unlocks' | 'cash' | 'creditOwed' | 'stats' | 'upgrades'
    >
    cart: GameState['day']['cart']
    step: DayStep
    config: Config
    hud: ShopHud
  }
>()

/** The shared shop as the HUD shows it, or `null` when it's closed (see `ShopHud`). */
export function selectShop(state: GameState, config: Config = CONFIG): ShopHud | null {
  const step = dayStep(state.day)
  if (!step) return null
  const cached = shopCache.get(state.layout)
  if (
    cached &&
    cached.config === config &&
    sameData(cached.state.stock, state.stock) &&
    sameData(cached.state.front, state.front) &&
    sameData(cached.state.unlocks, state.unlocks) &&
    cached.state.cash === state.cash &&
    cached.state.creditOwed === state.creditOwed &&
    sameData(cached.state.stats, state.stats) &&
    sameData(cached.state.upgrades, state.upgrades) &&
    sameData(cached.cart, state.day.cart) &&
    sameDayStep(cached.step, step)
  ) {
    return cached.hud
  }
  const hud = buildShop(state, step, config)
  shopCache.set(state.layout, {
    state: {
      layout: state.layout,
      stock: state.stock,
      front: state.front,
      unlocks: state.unlocks,
      cash: state.cash,
      creditOwed: state.creditOwed,
      stats: state.stats,
      upgrades: state.upgrades,
    },
    cart: state.day.cart,
    step,
    config,
    hud,
  })
  return hud
}

function buildShop(state: GameState, step: DayStep, config: Config): ShopHud {
  const { cart } = state.day
  const projected = projectedStock(state.stock, cart, config)
  const total = cartTotal(cart, config)
  const capacity = shelfCapacity(state.layout)
  const products = PRODUCT_IDS.map((id): ShopProductHud => {
    const unlocked = productUnlocked(state.unlocks, id)
    const count = cart.find((l) => l.product === id && l.pack === 0)?.count ?? 0
    const units = packUnits(id, 0, config)
    return {
      id,
      kind: productKind(id),
      unlocked,
      stock: stockAmount(state.stock, id),
      front: frontAmount(state.front, id),
      projected: stockAmount(projected, id),
      packUnits: units,
      packPrice: packPrice(id, config),
      count,
      discounts: bulkDiscounts(id, config).map((d) => ({ ...d })),
      discountPercent: bulkDiscountPercent(id, units * count, config),
      lineTotal: supplyLinePrice(id, count, config),
      blockedBy: blockedBy(state, id, config),
      addProblem: unlocked
        ? cartChangeProblem(state, { step, product: id, pack: 0, delta: 1 }, config)
        : 'Locked',
    }
  })
  return {
    step,
    products,
    total,
    cashAfter: state.cash - total,
    problem: cartProblem(state, cart, config),
    capacity: cartStockCapacity(state, cart, config),
    packages: cartPackages(cart),
    shelfCapacity: capacity,
    projectedShelfCapacity: shelfCapacity(projectedLayout(state, cart, config).layout),
    shelves: selectShelves(state, step, config),
    credit: selectCredit(state, step, config),
    machines: selectMachines(state, step, config),
    machineRoom: machineRoom(state, config),
    expansions: selectExpansions(state, step, config),
    storeUpgrades: selectStoreUpgrades(state, step, config),
    projectedUpgrades: projectedUpgrades(state.upgrades, cart, config),
    restock: selectRestock(state, config),
  }
}

function selectShelves(state: GameState, step: DayStep, config: Config): ShopShelfHud[] {
  const { cart } = state.day
  const built = builtShelves(state.layout, config)
  const lines = cart.filter((l) => l.product === 'shelf').sort((a, b) => a.pack - b.pack)
  const next = shelfPurchasesOwned(state.layout, config) + lines.length
  const purchases = cartShelfPurchases(cart)
  const after = projectedShelves(state.layout, purchases, config).shelves
  const { upgradedSlots } = config.storage
  return SHELF_PURCHASES.map((purchase): ShopShelfHud => {
    const mine = lines.filter((l) => shelfPackParts(l.pack).purchase === purchase)
    const units = config.storage.shelves.filter((u) => u.place === purchase)
    const isBuilt = (list: readonly { id: string }[], id: string) => list.some((s) => s.id === id)
    const pack = shelfPack(purchase, next)
    return {
      purchase,
      pack,
      price: shelfPurchasePrice(purchase, next, config),
      inCart: mine.length,
      removePack: mine.at(-1)?.pack ?? null,
      owned:
        purchase === 'upgrade'
          ? built.filter((s) => s.slots >= upgradedSlots).length
          : units.filter((u) => isBuilt(built, u.id)).length,
      total: purchase === 'upgrade' ? built.length : units.length,
      // Upgrades still possible ever: 2-slot shelves once the cart is bought, and the units not
      // bought yet (each upgraded once after it's bought).
      left:
        purchase === 'upgrade'
          ? after.filter((s) => s.slots < upgradedSlots).length +
            config.storage.shelves.filter((u) => !isBuilt(after, u.id)).length
          : units.filter((u) => !isBuilt(after, u.id)).length,
      addProblem: cartChangeProblem(state, { step, product: 'shelf', pack, delta: 1 }, config),
    }
  })
}

function selectStoreUpgrades(
  state: GameState,
  step: DayStep,
  config: Config
): ShopStoreUpgradeHud[] {
  const inCart = cartUpgradeTiers(state.day.cart, config)
  return config.upgrades.map((line): ShopStoreUpgradeHud => {
    const owned = Math.min(state.upgrades[line.id], line.tiers.length)
    const carted = inCart.filter((t) => t.id === line.id)
    const nextTier = owned + carted.length
    const tier = line.tiers[nextTier]
    const pack = tier ? upgradePack(line.id, nextTier, config) : -1
    return {
      id: line.id,
      group: line.group,
      name: line.name,
      values: line.tiers.map((t) => t.value),
      owned,
      inCart: carted.length,
      next: tier
        ? {
            pack,
            tier: nextTier,
            cost: tier.cost,
            fromDay: tier.fromDay,
            onSale: upgradeTierOnSale(tier, state.day.number),
            addProblem: cartChangeProblem(
              state,
              { step, product: 'upgrade', pack, delta: 1 },
              config
            ),
          }
        : null,
      lastInCart: carted.length > 0 ? carted[carted.length - 1].pack : null,
    }
  })
}

/** What stops one more package of a supply being added to the cart (see `ShopProductHud`). */
function blockedBy(
  state: GameState,
  product: ProductId,
  config: Config
): ShopProductHud['blockedBy'] {
  const step = dayStep(state.day)
  if (!step) return 'other'
  const problem = cartChangeProblem(state, { step, product, pack: 0, delta: 1 }, config)
  if (problem === null) return null
  if (!productUnlocked(state.unlocks, product)) return 'other'
  const { cart } = state.day
  if (roomFor(state, cart, product, config) < packUnits(product, 0, config)) return 'room'
  const line = cart.find((l) => l.product === product && l.pack === 0)
  const more =
    supplyLinePrice(product, (line?.count ?? 0) + 1, config) - (line ? lineTotal(line, config) : 0)
  return cartTotal(cart, config) + more > state.cash ? 'cash' : 'other'
}

/** What "Restock" would add to the cart now (see `ShopHud.restock`). */
function selectRestock(state: GameState, config: Config): ShopHud['restock'] {
  const { cart } = state.day
  // 5.10: what's up front counts as on hand, as `restockedCart` counts it.
  const projected = projectedStock(suppliesOnHand(state), cart, config)
  const stocked = restockTargets(state, config).every(
    ({ product, units }) => stockAmount(projected, product) >= units
  )
  const restocked = restockedCart(state, config)
  const packages = cartPackages(restocked) - cartPackages(cart)
  if (packages <= 0 || cartProblem(state, restocked, config) !== null) {
    return { packages: 0, total: 0, stocked }
  }
  return { packages, total: cartTotal(restocked, config) - cartTotal(cart, config), stocked }
}

function selectExpansions(state: GameState, step: DayStep, config: Config): ShopExpansionHud[] {
  const owned = expansionsOwned(state.layout, config)
  return config.expansions.map((expansion, pack): ShopExpansionHud => {
    const unlocked = expansionUnlocked(state.unlocks, expansion.id)
    return {
      pack,
      id: expansion.id,
      name: expansion.name,
      cost: expansion.cost,
      owned: pack < owned,
      inCart: state.day.cart.some((l) => l.product === 'expansion' && l.pack === pack),
      unlocked,
      capacity: { ...expansion.capacity },
      addProblem: unlocked
        ? cartChangeProblem(state, { step, product: 'expansion', pack, delta: 1 }, config)
        : 'Locked',
    }
  })
}

function selectMachines(state: GameState, step: DayStep, config: Config): ShopMachineHud[] {
  const counts = machineCounts(state.layout)
  const inCart = cartMachines(state.day.cart)
  return MACHINE_KINDS.map((kind, pack) => {
    const unlocked = machineUnlocked(state.unlocks, kind)
    return {
      kind,
      pack,
      name: machineName(kind, config),
      price: machinePrice(kind, config),
      owned: counts[kind],
      inCart: inCart.filter((k) => k === kind).length,
      unlocked,
      addProblem: unlocked
        ? cartChangeProblem(state, { step, product: 'machine', pack, delta: 1 }, config)
        : 'Locked',
    }
  })
}

/**
 * How many more one-tile machines fit once the cart is bought: in the equipment area, then (6.8:
 * if players filled it) anywhere else on the staff floor.
 */
function machineRoom(state: GameState, config: Config): number {
  const { layout } = projectedLayout(state, state.day.cart, config)
  // Counted in machines of one tile (the smallest).
  const oneTile = MACHINE_KINDS.find((kind) => config.machines[kind].length === 1)
  if (!oneTile) return 0
  const tiles = layout.tiles.filter((t) => t.kind === 'floor' && t.zone === 'employee').length
  return machineRoomFor(layout, oneTile, tiles, config)
}

function selectCredit(state: GameState, step: DayStep, config: Config): ShopCreditHud {
  const kit = creditKit(state.stock, config)
  const amount = creditKitTotal(kit, config)
  return {
    addProblem: cartChangeProblem(state, { step, product: 'credit', pack: 0, delta: 1 }, config),
    inCart: state.day.cart.some((l) => l.product === 'credit'),
    kit: kit.flatMap((line) =>
      !isProductId(line.product)
        ? []
        : [
            {
              product: line.product,
              units: packUnits(line.product, line.pack, config) * line.count,
            },
          ]
    ),
    amount,
    repay: creditRepayment(amount, config),
    owed: state.creditOwed,
    repayPercent: config.credit.repayPercent,
  }
}

/** A machine's name, numbered (from its id) when the store has more than one of its kind. */
function machineLabel(state: GameState, station: Readonly<Station>, config: Config) {
  const kind = station.machine
  if (!kind) return null
  const name = machineName(kind, config)
  if (machineCounts(state.layout)[kind] < 2) return name
  const number = /-(\d+)$/.exec(station.id)?.[1]
  return number ? `${name} ${number}` : name
}

/** The round-end review as the HUD shows it (at the results). */
export function selectReview(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): ReviewHud {
  const entries = reviewEntries(state, config)
  const discard = state.day.discard
  const cans = entries.map(({ can, completed, keep }): ReviewCanHud => {
    const { location } = can
    const station =
      location.kind === 'slot'
        ? state.layout.stations.find((s) => s.id === location.stationId)
        : undefined
    const canKeep =
      keep ||
      reviewProblem(
        state,
        discard.filter((id) => id !== can.id),
        config
      ) === null
    return {
      id: can.id,
      color: colorCode(can, config),
      sheen: can.sheen,
      state: can.state,
      ounces: totalOunces(can.ounces),
      place: location.kind === 'player' ? 'hands' : (station?.type ?? 'counter'),
      machine: station ? machineLabel(state, station, config) : null,
      machineKind: station?.machine ?? null,
      heldBy:
        location.kind !== 'player' ? null : location.playerId === playerId ? 'self' : 'partner',
      completed,
      keep,
      canKeep,
      cost: can.cost,
    }
  })
  return {
    day: state.day.number,
    shelfCapacity: shelfCapacity(state.layout),
    shelfUsed: entries.filter((e) => e.keep && (e.completed || e.onShelf)).length,
    cans,
  }
}
