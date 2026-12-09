import {
  CONFIG,
  POUR_FLOW_FULL,
  TUTORIAL_STEPS,
  tutorialPlayersDone,
  tutorialStepForEach,
  tutorialStepIndex,
  carriedCans,
  cansInSlot,
  matchColor,
  sheenForScoops,
  stockUnits,
  pickupPlacement,
  planDelivery,
  customerMood,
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
  type ShelfPurchase,
  projectedStock,
  storedPaintMatches,
  deskClaims,
  customersStillWaiting,
  upgradedConfig,
  cartUpgradeTiers,
  projectedUpgrades,
  upgradePack,
  upgradeTierOnSale,
  type UpgradeGroup,
  type UpgradeId,
  type Upgrades,
  stockAmount,
  stockWarnings,
  frontWarnings,
  frontAmount,
  suppliesOnHand,
  canisterUnits,
  shelfProducts,
  frontLimit,
  type FrontWarning,
  cartStockCapacity,
  expansionUnlocked,
  expansionsOwned,
  type ExpansionId,
  type StockCapacityBonus,
  type ProductId,
  type ProductKind,
  type StockCapacity,
  type StockWarning,
  daySecondsLeft,
  reviewEntries,
  reviewProblem,
  satisfactionPercent,
  shelfCapacity,
  totalOunces,
  orderItemPrice,
  orderTotal,
  ticketStatus,
  findFocus,
  pourLimits,
  matchItemsToCans,
  toUnits,
  isMovableStation,
  stationTypeName,
  machineMoveOptions,
  tileAt,
  type MachineMoveOption,
  sameOunces,
  unavailableReason,
  type Can,
  type CanState,
  type Config,
  type CustomerMood,
  type DayPhase,
  type DayResults,
  type StoreStats,
  type Focus,
  type FocusAction,
  type GameState,
  type IngredientId,
  type Mix,
  type PourId,
  type MachineKind,
  type Ounces,
  type OrderItemStatus,
  type PlayerId,
  type SheenId,
  type TutorialStepId,
  type Station,
  type StationType,
  type TicketStatus,
  type DayStep,
  type Direction,
} from '@/src/sim'

/*
 * What the HUD shows for one player, picked out of sim state. React reads it through a store
 * (`useSyncExternalStore`), so it's rebuilt every tick but only replaced, and only re-renders the
 * HUD, when something it shows changes (`playerHudEqual`). The replacement keeps the previous
 * value's parts that didn't change (`shareHud`), so memoized components (a ticket card, the day
 * panel) skip rendering when theirs is the same object.
 */

/** What the HUD shows of a carried can (the first, for a bundle). */
export interface CarriedCanHud {
  id: string
  sheen: SheenId | null
  ounces: Ounces
  /** 8.1: the base's water and resin (hundredths of an ounce). */
  water: number
  resin: number
  state: CanState
  /** How many cans the player carries (more than one only as a bundle). */
  count: number
  /** The order a carried bundle is set aside for, or `null`. */
  orderNumber: number | null
}

/** What a focus acts on: a kind of station, or a customer (delivery). */
export type FocusTargetType = StationType | 'customer'

/** Details for prompts that name what's handed over: "Give Sky Blue to customer #3". */
export interface FocusDetail {
  /** The order (and customer) concerned, or `null` (e.g. left-over paint). */
  orderNumber: number | null
  /** Catalog color code of the (first) can concerned, or `null`. */
  color: string | null
  /** How many cans are concerned. */
  cans: number
}

/** What the interact key would do right now (from the sim's focus). */
export interface FocusHud {
  /** The station's id, or the customer's for a delivery. */
  stationId: string
  stationType: FocusTargetType
  /** Which machine the station is (an express shaker, an auto-lid hammer, ...), or `null`. */
  machine?: MachineKind | null
  slot: number | null
  action: FocusAction
  /** For `unavailable`: why nothing can be done here (e.g. "Out of empty cans."). */
  reason: string | null
  /** For delivering and the pickup area: what's handed over, set aside or picked up. */
  detail?: FocusDetail | null
}

/**
 * The mixer panel this player has open (the sim holds them at the mixer), or the base station's
 * (8.1: the same lock; `kind` says which).
 */
export interface MixerPanelHud {
  /** `mixer` pours pigments, `base` water and resin and takes scoops of matting powder. */
  kind: 'mixer' | 'base'
  stationId: string
  canId: string
  sheen: SheenId | null
  /** The can's state (a base not mixed yet, mixed, paint). */
  state: CanState
  /** Pigments already in the can (hundredths of an ounce). */
  ounces: Ounces
  /** 8.1: the base's water and resin (hundredths of an ounce) and scoops of powder. */
  water: number
  resin: number
  scoops: number
  /** 8.1: the sheen the scoops make once the base is mixed (`sheenForScoops`), or `null`. */
  scoopSheen: SheenId | null
  /**
   * 8.4: resin (hundredths of an ounce) in the base station's canister and powder (scoops) in its
   * hopper, what they hold full (`CONFIG.front`), and whether each is low (`CONFIG.front.low`,
   * not empty).
   */
  resinLeft: number
  powderLeft: number
  resinCapacity: number
  powderCapacity: number
  resinLow: boolean
  powderLow: boolean
  /**
   * The unlocked ingredients, in display order: the hundredths of an ounce left in this mixer's
   * canister (5.10), how much a full one holds (for the canister's level) and whether it's low
   * (`CONFIG.front.low`).
   */
  ingredients: MixerCanisterHud[]
  /**
   * The ingredient the mixer poured on the last tick (a canister held, or its pour easing to a
   * stop after it was let go), or `null`.
   */
  pouring: PourId | null
  /**
   * How fast it pours (5.11, eased pouring): the share of the mixer's full rate flowing, 0 (still)
   * to 1 (full), so the panel can draw the stream thickening and thinning.
   */
  flow: number
  /**
   * Order items this can could be poured for (5.4: the recipe to aim at): open items in the can's
   * sheen not yet ready or delivered, the one the sim already counts this can for first, then the
   * player's own ("mine") orders, then oldest first; at most `MAX_MIXER_TARGETS`. 8.2: at the base
   * station (the can has no sheen yet), the open items no can is on yet, in any sheen: their
   * amount sets the base's marks and their sheen the scoops.
   */
  targets: MixerTargetHud[]
}

/** A canister on the mixer panel: one ingredient, in this mixer's own canister (5.10). */
export interface MixerCanisterHud {
  id: IngredientId
  /** Hundredths of an ounce left in the canister. */
  available: number
  /** Hundredths of an ounce a full canister holds (a whole cartridge), at least `available`. */
  capacity: number
  /** At or below the canister's low mark (and not empty). */
  low: boolean
  /** Hundredths of an ounce in the warehouse, to fill it again with a cartridge. */
  inWarehouse: number
}

/** An order item the mixer panel offers as the recipe to aim at. */
export interface MixerTargetHud {
  orderNumber: number
  /** The item's index in its order. */
  item: number
  /** Catalog color code. */
  color: string
  /** The amount asked for (7.2), in hundredths of an ounce: the cup's marks are scaled to it. */
  amount: number
  /** The sheen asked for (8.2: the base station aims its scoops at it). */
  sheen: SheenId
  /** True if the sim already counts this can for the item (see `matchItemsToCans`). */
  matched: boolean
  /** True if this player marked the order as theirs. */
  mine: boolean
}

/** Most order items the mixer panel offers as targets. */
export const MAX_MIXER_TARGETS = 4

/**
 * The picker this player has open at a warehouse shelf (5.10): which cartridge to take (8.4: or,
 * at the base shelf, a resin cartridge or a bag of matting powder).
 */
export interface SupplyPickerHud {
  stationId: string
  kind: 'cartridgeRack' | 'baseShelf'
  /**
   * What the shelf offers, in shop order: each with how much the warehouse has, in stock units
   * (hundredths of an ounce, or scoops of powder), and what one fills up front (6.9: as the
   * store's upgrades make it; a canister's hundredths of an ounce, or the hopper's scoops).
   */
  options: { id: ProductId; stock: number; fillsTo: number }[]
}

export interface PlayerHud {
  playerId: PlayerId
  /** The can in the player's hands, or `null`. */
  carrying: CarriedCanHud | null
  /** The case or cartridge in the player's hands (5.10), or `null`. */
  carryingSupply: ProductId | null
  /** What the player's interact key would do right now (the sim's focus), or `null`. */
  focus: FocusHud | null
  /** The open mixer (or base station) panel, or `null`. */
  mixer: MixerPanelHud | null
  /** The open warehouse shelf picker (5.10), or `null`. */
  supplyPicker: SupplyPickerHud | null
  /** A short-lived message for this player (e.g. why Dispense was refused), or `null`. */
  notice: string | null
  /** What's unlocked, for the color book: color codes and sheens, in config order. */
  unlocks: UnlocksHud
  /** The shared order tickets, oldest first (the same for both players but for `mine`). */
  tickets: TicketHud[]
  /** Shared cash, in whole dollars. */
  cash: number
  /** The business day: its number, phase, timer, ready marks, forecast and totals. */
  day: DayHud
  /**
   * Supplies running low or out in the warehouse (empty cans, resin, powder and ingredients),
   * in shop order: buy more between days.
   */
  stockWarnings: StockWarning[]
  /**
   * Front supplies running low or out (5.10): the can supply and the mixer canisters. Fetch a case or cartridge from the warehouse.
   */
  frontWarnings: FrontWarning[]
  /**
   * True once the store has an expansion (it's bigger than the starting store): the camera
   * follows the player, and the zoom key shows the whole store.
   */
  storeExpanded: boolean
  /** The tutorial's step and who has done it (5.5), or `null` outside a tutorial. */
  tutorial: TutorialHud | null
}

/** The tutorial as one player sees it (see `tutorial.ts` in the sim). */
export interface TutorialHud {
  step: TutorialStepId
  /** The step's number from 1, and how many steps there are (`done` is past the last). */
  number: number
  count: number
  /** Whether every player must do this step themselves ("each of you"), not either one. */
  forEach: boolean
  /** This player takes part (always, but for a stray solo partner). */
  selfTakesPart: boolean
  /** Whether a partner takes part too (online), so "each of you" steps wait for them. */
  partnerTakesPart: boolean
  /** For "each of you" steps: whether this player, and the partner, have done it. */
  selfDone: boolean
  partnerDone: boolean
  /** How many steps were skipped, and whether someone skipped the rest. */
  skipped: number
  skippedAll: boolean
}

/** The tutorial for `playerId`, or `null` outside one. */
export function selectTutorialHud(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): TutorialHud | null {
  const tutorial = state.tutorial
  if (!tutorial) return null
  const done = tutorialPlayersDone(tutorial, config)
  const partner = tutorial.players.find((id) => id !== playerId)
  return {
    step: tutorial.step,
    number: tutorialStepIndex(tutorial.step) + 1,
    count: TUTORIAL_STEPS.length,
    forEach: tutorialStepForEach(tutorial.step),
    selfTakesPart: tutorial.players.includes(playerId),
    partnerTakesPart: partner !== undefined,
    selfDone: done.includes(playerId),
    partnerDone: partner !== undefined && done.includes(partner),
    skipped: tutorial.skipped.length,
    skippedAll: tutorial.skippedAll,
  }
}

/** What the HUD shows of the business day (the same for both players but for the ready marks). */
export interface DayHud {
  number: number
  phase: DayPhase
  /** Whole seconds left on the day's timer (rounded up, so it changes once a second), or `null`. */
  secondsLeft: number | null
  /** Whether players are being asked to mark ready (before opening, or the results). */
  awaitingReady: boolean
  /** The step a ready mark is for now (sent with it), or `null` when it's no time for one. */
  readyFor: DayStep | null
  selfReady: boolean
  partnerReady: boolean
  /** Whether the host could confirm now (everyone is ready). */
  canConfirm: boolean
  /** The day's totals so far. */
  stats: StoreStats
  /** The top-of-screen figures for today (see `TodayHud`). */
  today: TodayHud
  /** The totals over every day played (the lifetime ones, saved with the campaign). */
  totals: StoreStats
  /** At the results: the day's results (see `dayResults`); `null` at other times. */
  results: DayResults | null
  /** At the results: the round-end review; `null` at other times. */
  review: ReviewHud | null
  /** Before opening (until the countdown) and at the results: the shared shop; else `null`. */
  shop: ShopHud | null
  /**
   * The progression rules (`CONFIG.unlocks` ids) that unlocked something at the start of this day
   * ("New today"), in config order.
   */
  newUnlocks: string[]
  /** When the shop is open: the equipment area for arranging machines; else `null`. */
  arrange: ArrangeHud | null
  /** After hours: the "End day" choice (see `EndDayHud`); `null` at other times. */
  endDay: EndDayHud | null
}

/** What the HUD's top corners show for today, live (the UI spec). */
export interface TodayHud {
  /** Money taken today: sales and tips, in whole dollars. */
  revenue: number
  /** Customers who got their whole order today. */
  served: number
  /** Customers who left without it today. */
  lost: number
  /** Satisfaction so far in whole percent, or `null` before anyone was served or lost. */
  satisfactionPercent: number | null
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

/**
 * After hours, ending the day early (4.4): lights out comes once every player has chosen to (in
 * solo the idle partner always has).
 */
export interface EndDayHud {
  /** The day it's for (sent with a choice, so a late one is ignored). */
  day: number
  /** This player has chosen to end the day. */
  selfVoted: boolean
  /** The partner has. */
  partnerVoted: boolean
  /** Customers still waiting (not leaving), who'd be lost at lights out. */
  waiting: number
}

/** What a tile of the arrange grid is. */
export type ArrangeTile =
  | 'wall'
  | 'door'
  | 'floor'
  | 'equipment'
  | 'opening'
  | 'customer'
  /** Outside the building (a corner the expansions haven't filled). */
  | 'outside'

/** A station in the arrange grid. */
export interface ArrangeStationHud {
  id: string
  /** "Shaker 2", "Can supply", "Shelf 3", ... */
  name: string
  /** Its footprint's top-left tile and size, in store tiles. */
  x: number
  y: number
  width: number
  height: number
  /** The side it's worked from. */
  facing: Direction
  /** True if it's worked (players stand on its working side); false for bulk storage. */
  worked: boolean
  /** Players may pick it up and move it (6.8: all but the front desk and the retail aisles). */
  movable: boolean
}

/**
 * The store as the arrange grid shows it (see `arrange.ts` in the sim): every tile and station,
 * the warehouse and expansions included. Where a station may go is worked out only for the one
 * picked up (`selectArrangeOptions`), since checking every station everywhere takes a while.
 */
export interface ArrangeHud {
  /** The step moves are made at (sent with each). */
  step: DayStep
  /**
   * The part of the store the plan shows, in store tiles: the staff floor and one tile round it
   * (the walls, and the customers' side of the desk), since nothing goes anywhere else.
   */
  x: number
  y: number
  width: number
  height: number
  /** The tiles in it, row by row. */
  tiles: ArrangeTile[]
  stations: ArrangeStationHud[]
  /**
   * A move this player made isn't in the layout yet (sent, or on its way to the host): nothing
   * else is picked up or undone until it is, so the next is checked against the layout it makes.
   */
  waiting: boolean
  /** This player's latest move the sim refused (`id` counts them), or `null`. */
  refused: MoveRefusal | null
}

/** A station move of this player's that the sim refused (see `ProductionPanels.settleMove`). */
export interface MoveRefusal {
  /** Counts this player's refusals, so the same words twice are still two. */
  id: number
  /** The move: the station, and the tile and side it was sent to. */
  stationId: string
  x: number
  y: number
  facing: Direction
  /** "Couldn't move the bin: it would block a doorway." */
  text: string
}

/** A product in the shop: one package size, bought one package at a time. */
export interface ShopProductHud {
  id: ProductId
  kind: ProductKind
  /** Locked sheens and ingredients are listed but can't be bought. */
  unlocked: boolean
  /** In the warehouse now (where purchases land, 5.10). */
  stock: number
  /** Up front now (5.10): at the can supply, or in the mixers' canisters. */
  front: number
  /** In the warehouse once the cart is delivered. */
  projected: number
  /** Units in its one package (cans, scoops or ounces). */
  packUnits: number
  /** Price of one package before any discount, in whole dollars. */
  packPrice: number
  /** Packages in the cart. */
  count: number
  /** Its bulk discounts: `percent` off the line from `minUnits` units, smallest first. */
  discounts: { minUnits: number; percent: number }[]
  /** The discount the line gets now, in whole percent (0 for none). */
  discountPercent: number
  /** What the line costs now, discount included, in whole dollars. */
  lineTotal: number
  /** Why adding one more package would be refused now, or `null`. */
  addProblem: string | null
  /**
   * What stops one more package now: no storage `room` for it, not enough `cash`, or something
   * else (`other`: locked, the shop closed, ...); `null` when it can be added.
   */
  blockedBy: 'room' | 'cash' | 'other' | null
}

/** The shared shop between days (see `purchasing.ts` in the sim). */
export interface ShopHud {
  /** The step cart changes are made at (sent with each). */
  step: DayStep
  products: ShopProductHud[]
  /** What the cart costs, in whole dollars. */
  total: number
  /** Cash left once it's bought (negative if it can't be). */
  cashAfter: number
  /** Why the cart can't be bought (so the host can't confirm), or `null`. */
  problem: string | null
  /** Storage limits for supplies once the cart is bought (expansions and supply racks in it). */
  capacity: StockCapacity
  /** Packages in the cart. */
  packages: number
  /** How many completed cans the shelf holds now. */
  shelfCapacity: number
  /** How many it holds once the cart is bought. */
  projectedShelfCapacity: number
  /** The shelf purchases (a front shelf, a warehouse shelf, an upgrade to 4 slots). */
  shelves: ShopShelfHud[]
  /** The emergency supplier credit (see `credit.ts` in the sim). */
  credit: ShopCreditHud
  /** The machines the shop sells (the equipment tab), in shop order. */
  machines: ShopMachineHud[]
  /**
   * One-tile machines there's still room for on the staff floor once the cart is bought (a dual
   * shaker takes two).
   */
  machineRoom: number
  /** The store's expansions (the expansion tab), in the order they're bought. */
  expansions: ShopExpansionHud[]
  /** The store upgrades (6.9), in shop order. */
  storeUpgrades: ShopStoreUpgradeHud[]
  /** Store upgrade tiers owned once the cart is bought (for what the machines do then). */
  projectedUpgrades: Upgrades
  /**
   * What "Restock" would add to the cart now (`restockedCart`): packages and their cost in whole
   * dollars (both 0 when the store is stocked for the day, or there's no cash or room), and
   * whether the stock and cart already cover the day (`restockTargets`).
   */
  restock: { packages: number; total: number; stocked: boolean }
}

/** An expansion in the shop's expansion tab. */
export interface ShopExpansionHud {
  /** Its index in `CONFIG.expansions` (sent with a cart change as the `pack`). */
  pack: number
  id: ExpansionId
  name: string
  /** Price in whole dollars. */
  cost: number
  owned: boolean
  inCart: boolean
  unlocked: boolean
  /** What its bulk storage adds to the storage limits for supplies. */
  capacity: StockCapacityBonus
  /** Why adding it to the cart would be refused now, or `null`. */
  addProblem: string | null
}

/** A machine in the shop's equipment tab. */
export interface ShopMachineHud {
  kind: MachineKind
  /** Its index in `MACHINE_KINDS` (sent with a cart change as the `pack`). */
  pack: number
  name: string
  /** Price in whole dollars. */
  price: number
  /** How many the store has (the starting ones included). */
  owned: number
  /** How many are in the cart. */
  inCart: number
  unlocked: boolean
  /** Why adding one to the cart would be refused now, or `null`. */
  addProblem: string | null
}

/** The emergency supplier credit in the shop. */
export interface ShopCreditHud {
  /** Why it can't be added to the cart now (not offered, already in it), or `null`. */
  addProblem: string | null
  /** Whether its kit is in the cart. */
  inCart: boolean
  /** The kit it would bring now: products and units (cans, scoops or ounces). */
  kit: { product: ProductId; units: number }[]
  /** The kit's price at shop prices, in whole dollars (paid by the supplier). */
  amount: number
  /** What repaying it costs, surcharge included, in whole dollars. */
  repay: number
  /** Still owed on an earlier credit, in whole dollars (0 with none). */
  owed: number
  /** The share of each sale that repays it, in percent (`CONFIG.credit.repayPercent`). */
  repayPercent: number
}

/**
 * One of the shelf purchases in the shop's Shelf tab (playtest: shelves of 2 slots bought one by
 * one, each upgraded once to 4; see `storage.ts` in the sim).
 */
export interface ShopShelfHud {
  purchase: ShelfPurchase
  /** The next one's package (sent with a cart change to add it). */
  pack: number
  /** The next one's price, in whole dollars (prices rise with every shelf purchase). */
  price: number
  /** How many are in the cart. */
  inCart: number
  /** The package of the last one in the cart (sent to take it out), or `null` with none. */
  removePack: number | null
  /**
   * Front and warehouse shelves: units built now and units there are. Upgrades: shelves with 4
   * slots now and shelves built now.
   */
  owned: number
  total: number
  /** How many more could be added after the cart. */
  left: number
  /** Why adding one to the cart would be refused now, or `null`. */
  addProblem: string | null
}

/**
 * A store upgrade in the shop's Upgrades tab (6.9, see `upgrades.ts` in the sim): its tiers, how
 * many are owned and in the cart, and the next one to add.
 */
export interface ShopStoreUpgradeHud {
  id: UpgradeId
  group: UpgradeGroup
  name: string
  /** Each tier's value (`UpgradeTier.value`), in order. */
  values: number[]
  /** Tiers owned. */
  owned: number
  /** Tiers in the cart (the ones after those owned). */
  inCart: number
  /**
   * The next tier to add (after those owned and in the cart), or `null` when every tier is owned
   * or in the cart.
   */
  next: {
    /** Sent with a cart change as the `pack`. */
    pack: number
    /** Which tier, from 0. */
    tier: number
    cost: number
    /** The first day it's sold. */
    fromDay: number
    onSale: boolean
    /** Why adding it to the cart would be refused now, or `null`. */
    addProblem: string | null
  } | null
  /** The last tier in the cart (its `pack`, to take it out), or `null`. */
  lastInCart: number | null
}

/** Where a can in the review is. */
export type ReviewPlace = StationType | 'hands'

/** A can in the round-end review. */
export interface ReviewCanHud {
  id: string
  /** Catalog color code, or `null` for a custom mix or an empty can. */
  color: string | null
  sheen: SheenId | null
  state: CanState
  /** Ounces of paint in it. */
  ounces: number
  /** Where it is now: a station type, or someone's hands. */
  place: ReviewPlace
  /**
   * The machine it's in, by name, numbered when the store has more than one of that machine
   * ("Shaker 2", "Express shaker", "Auto-lid hammer"); `null` when not in a machine.
   */
  machine: string | null
  /** The kind of that machine, or `null`. */
  machineKind: MachineKind | null
  /** Whose hands, for `hands` (this player's or the partner's); otherwise `null`. */
  heldBy: 'self' | 'partner' | null
  /** Completed paint: kept only on the shelf. */
  completed: boolean
  keep: boolean
  /** Whether marking it to keep would be accepted now (always true if already kept). */
  canKeep: boolean
  /** Material cost, in whole dollars. */
  cost: number
}

/** The round-end review: every can, and how full the shelf will be. */
export interface ReviewHud {
  /** The day the review is for (sent with each mark). */
  day: number
  /** How many cans the shelf holds. */
  shelfCapacity: number
  /** Shelf slots the review uses: kept completed paint and kept unfinished cans on the shelf. */
  shelfUsed: number
  cans: ReviewCanHud[]
}

/** One item on a ticket. */
export interface TicketItemHud {
  /** Catalog color code. */
  color: string
  sheen: SheenId
  /** The amount asked for (7.2), in hundredths of an ounce. */
  amount: number
  /** Selling price in whole dollars. */
  price: number
  status: OrderItemStatus
  /**
   * Whether finished paint for it is kept on the shelf (to pick up and hand over; see
   * `storedPaintMatches`).
   */
  onShelf: boolean
}

/** An order's shared ticket (the Customers spec), as this player sees it. */
export interface TicketHud {
  orderNumber: number
  customerId: string
  items: TicketItemHud[]
  /** What the order sells for, in whole dollars. */
  total: number
  status: TicketStatus
  /** Whole seconds of the customer's patience left (rounded up), or `null` if they're gone. */
  patienceSeconds: number | null
  /** Whole seconds of patience this stage started with (at least 1). */
  patienceTotalSeconds: number
  /** The customer's mood, or `null` if they're gone. */
  mood: CustomerMood | null
  /** Whether this player marked the order as theirs. */
  mine: boolean
  /** Whether the partner marked it as theirs. */
  partners: boolean
}

/** The unlocked colors and sheens (the color book marks the rest as locked). */
export interface UnlocksHud {
  colors: readonly string[]
  sheens: readonly SheenId[]
}

export interface HudOptions {
  /** The warehouse shelf whose picker this player opened (5.10; local too), or `null`. */
  supplyPickerFor?: string | null
  /** A short-lived message from this player's session (see `ProductionPanels.notice`). */
  notice?: string | null
  /** A station move of this player's is on its way (see `ArrangeHud.waiting`). */
  moveWaiting?: boolean
  /** This player's latest refused station move (see `ArrangeHud.refused`). */
  moveRefusal?: MoveRefusal | null
}

function colorCode(can: Readonly<Mix> | undefined, config: Config): string | null {
  return can ? (matchColor(can, config)?.code ?? null) : null
}

/** What a delivery, a pickup area action or taking paint off the shelf concerns, for the prompt. */
function focusDetail(
  state: GameState,
  playerId: PlayerId,
  focus: Focus,
  config: Config
): FocusDetail | null {
  const held = carriedCans(state, playerId)
  if (focus.action === 'deliver') {
    const customer = state.customers.find((c) => c.id === focus.stationId)
    const plan = customer && planDelivery(state, playerId, customer, config)
    if (!customer || !plan?.ok) return null
    const first = held.find((c) => c.id === plan.value[0]?.canId)
    return {
      orderNumber: customer.orderNumber,
      color: colorCode(first, config),
      cans: plan.value.length,
    }
  }
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  if (station?.type === 'shelf' && focus.action === 'pickUp' && focus.slot !== null) {
    // Paint kept on the shelf: its color, and the order it's kept for.
    const can = cansInSlot(state, station.id, focus.slot)[0]
    const match = can && storedPaintMatches(state, config).find((m) => m.canId === can.id)
    return { orderNumber: match?.orderNumber ?? null, color: colorCode(can, config), cans: 1 }
  }
  if (
    station?.type === 'frontCounter' &&
    focus.action === 'place' &&
    focus.slot !== null &&
    held.length === 1
  ) {
    // Paint set out on the counter: the waiting customer who would come and take it (4.4).
    const can = held[0]
    const slot = focus.slot
    const placed: GameState = {
      ...state,
      cans: state.cans.map((c) =>
        c.id === can.id ? { ...c, location: { kind: 'slot', stationId: station.id, slot } } : c
      ),
    }
    const claim = deskClaims(placed, config).find((c) => c.canId === can.id)
    if (!claim) return null
    return { orderNumber: claim.order, color: colorCode(can, config), cans: 1 }
  }
  if (station?.type !== 'pickupArea' || focus.slot === null) return null
  if (focus.action === 'pickUp' || focus.action === 'handOver') {
    const here = cansInSlot(state, station.id, focus.slot)
    const bundle = here.some((c) => c.assignment !== null)
    return {
      orderNumber: here[0]?.assignment?.order ?? null,
      color: colorCode(bundle ? here[0] : here[here.length - 1], config),
      cans: bundle ? here.length : Math.min(1, here.length),
    }
  }
  if (focus.action !== 'place' || held.length === 0) return null
  const placement = pickupPlacement(state, held, station, focus.slot, config)
  const order =
    placement.kind === 'assign'
      ? placement.assignment.order
      : (held.find((c) => c.assignment)?.assignment?.order ?? null)
  return { orderNumber: order, color: colorCode(held[0], config), cans: held.length }
}

function focusHud(
  state: GameState,
  playerId: PlayerId,
  focus: Focus | null,
  config: Config
): FocusHud | null {
  if (!focus) return null
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  const customer = !station && state.customers.some((c) => c.id === focus.stationId)
  if (!station && !customer) return null
  return {
    stationId: focus.stationId,
    stationType: station ? station.type : 'customer',
    machine: station?.machine ?? null,
    slot: focus.slot,
    action: focus.action,
    reason: unavailableReason(state, playerId, focus, config),
    detail: focusDetail(state, playerId, focus, config),
  }
}

function mixerHud(state: GameState, playerId: PlayerId, config: Config): MixerPanelHud | null {
  const lock = state.players.find((p) => p.id === playerId)?.mixerLock
  if (!lock) return null
  const can = state.cans.find((c) => c.id === lock.canId)
  if (!can) return null
  const limits = pourLimits(state, can)
  const full = canisterUnits(config)
  const low = toUnits(config.front.low.canisterOunces)
  const base = state.layout.stations.some(
    (s) => s.id === lock.stationId && s.type === 'baseStation'
  )
  const resinLeft = state.front.resin
  const powderLeft = state.front.powder
  return {
    kind: base ? 'base' : 'mixer',
    stationId: lock.stationId,
    canId: can.id,
    sheen: can.sheen,
    state: can.state,
    ounces: { ...can.ounces },
    water: can.water,
    resin: can.resin,
    scoops: can.scoops,
    scoopSheen: sheenForScoops(can.scoops, config),
    resinLeft,
    powderLeft,
    resinCapacity: Math.max(resinLeft, frontLimit('resin', config)),
    powderCapacity: Math.max(powderLeft, frontLimit('powder', config)),
    resinLow: resinLeft > 0 && resinLeft <= toUnits(config.front.low.resinOunces),
    powderLow: powderLeft > 0 && powderLeft <= config.front.low.powderScoops,
    ingredients: (base ? [] : limits.ingredients).map((i) => ({
      id: i.id,
      available: i.available,
      capacity: Math.max(full, i.available),
      low: i.available > 0 && i.available <= low,
      inWarehouse: state.stock.ounces[i.id],
    })),
    pouring: lock.pouring,
    flow: lock.flow ? lock.flow.level / POUR_FLOW_FULL : 0,
    targets: base ? baseTargets(state, playerId) : mixerTargets(state, playerId, can, config),
  }
}

/** The order items a can at the mixer panel could be for (see `MixerPanelHud.targets`). */
function mixerTargets(
  state: GameState,
  playerId: PlayerId,
  can: Readonly<Can>,
  config: Config
): MixerTargetHud[] {
  if (can.sheen === null || state.orders.length === 0) return []
  const matched = new Set(
    matchItemsToCans(state, config)
      .filter((m) => m.canId === can.id)
      .map((m) => `${m.orderNumber}/${m.item}`)
  )
  const targets: MixerTargetHud[] = []
  for (const order of state.orders) {
    if (order.status !== 'open') continue
    order.items.forEach((item, index) => {
      if (item.sheen !== can.sheen) return
      if (item.status === 'ready' || item.status === 'delivered') return
      const isMatched = matched.has(`${order.number}/${index}`)
      // An item another can is already on is left to that can.
      if (item.status === 'inProgress' && !isMatched) return
      targets.push({
        orderNumber: order.number,
        item: index,
        color: item.color,
        amount: item.amount,
        sheen: item.sheen,
        matched: isMatched,
        mine: order.claims.includes(playerId),
      })
    })
  }
  return rankTargets(targets)
}

/**
 * The order items a base at the base station could be for (8.2): every open item no can is on
 * yet, the player's own orders first, then oldest first.
 */
function baseTargets(state: GameState, playerId: PlayerId): MixerTargetHud[] {
  const targets: MixerTargetHud[] = []
  for (const order of state.orders) {
    if (order.status !== 'open') continue
    order.items.forEach((item, index) => {
      if (item.status !== 'toDo') return
      targets.push({
        orderNumber: order.number,
        item: index,
        color: item.color,
        amount: item.amount,
        sheen: item.sheen,
        matched: false,
        mine: order.claims.includes(playerId),
      })
    })
  }
  return rankTargets(targets)
}

/** The can's own item first, then the player's own, then oldest; at most `MAX_MIXER_TARGETS`. */
function rankTargets(targets: readonly MixerTargetHud[]): MixerTargetHud[] {
  const rank = (t: MixerTargetHud) => (t.matched ? 0 : t.mine ? 1 : 2)
  return targets
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .slice(0, MAX_MIXER_TARGETS)
    .map(({ t }) => t)
}

/**
 * The shared tickets: every order in state, oldest first, with its items' prices and statuses,
 * the customer's patience in whole seconds (so the HUD changes once a second, not every tick)
 * and who claimed it.
 */
export function selectTickets(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): TicketHud[] {
  const stored = new Set(storedPaintMatches(state, config).map((m) => `${m.orderNumber}/${m.item}`))
  return state.orders.map((order): TicketHud => {
    const customer = state.customers.find((c) => c.id === order.customerId)
    const seconds = (ticks: number) => Math.ceil(ticks / config.tickRate)
    return {
      orderNumber: order.number,
      customerId: order.customerId,
      items: order.items.map((item, index) => ({
        color: item.color,
        sheen: item.sheen,
        amount: item.amount,
        price: orderItemPrice(item, config),
        status: item.status,
        onShelf: stored.has(`${order.number}/${index}`),
      })),
      total: orderTotal(order, config),
      status: ticketStatus(order),
      patienceSeconds: customer ? seconds(customer.patience) : null,
      patienceTotalSeconds: customer ? Math.max(1, seconds(customer.patienceTotal)) : 1,
      mood: customer ? customerMood(customer, config) : null,
      mine: order.claims.includes(playerId),
      partners: order.claims.some((id) => id !== playerId),
    }
  })
}

function sameTicket(a: TicketHud, b: TicketHud): boolean {
  return (
    a.orderNumber === b.orderNumber &&
    a.customerId === b.customerId &&
    a.total === b.total &&
    a.status === b.status &&
    a.patienceSeconds === b.patienceSeconds &&
    a.patienceTotalSeconds === b.patienceTotalSeconds &&
    a.mood === b.mood &&
    a.mine === b.mine &&
    a.partners === b.partners &&
    sameList(
      a.items,
      b.items,
      (x, y) =>
        x.color === y.color &&
        x.sheen === y.sheen &&
        x.amount === y.amount &&
        x.price === y.price &&
        x.status === y.status &&
        x.onShelf === y.onShelf
    )
  )
}

/** The day's arrange grid with this player's own moves on their way or refused (6.8). */
function withMoves(day: DayHud, waiting: boolean, refused: MoveRefusal | null): DayHud {
  if (!day.arrange || (!waiting && refused === null)) return day
  return { ...day, arrange: { ...day.arrange, waiting, refused } }
}

export function selectPlayerHud(
  state: GameState,
  playerId: PlayerId,
  base: Config = CONFIG,
  {
    supplyPickerFor = null,
    notice = null,
    moveWaiting = false,
    moveRefusal = null,
  }: HudOptions = {}
): PlayerHud {
  // 6.9: the numbers the store's upgrades give (front limits, machine times, ...).
  const config = upgradedConfig(base, state.upgrades)
  const held = carriedCans(state, playerId)
  const can = held[0]
  const focus = findFocus(state, playerId, config)
  const pickShelf =
    supplyPickerFor !== null &&
    focus?.action === 'takeSupply' &&
    focus.stationId === supplyPickerFor
      ? state.layout.stations.find((s) => s.id === supplyPickerFor)
      : undefined
  return {
    playerId,
    carryingSupply: state.players.find((p) => p.id === playerId)?.carrying ?? null,
    carrying: can
      ? {
          id: can.id,
          sheen: can.sheen,
          ounces: { ...can.ounces },
          water: can.water,
          resin: can.resin,
          state: can.state,
          count: held.length,
          orderNumber: can.assignment?.order ?? null,
        }
      : null,
    focus: focusHud(state, playerId, focus, config),
    mixer: mixerHud(state, playerId, config),
    supplyPicker:
      pickShelf && (pickShelf.type === 'cartridgeRack' || pickShelf.type === 'baseShelf')
        ? {
            stationId: pickShelf.id,
            kind: pickShelf.type,
            options: shelfProducts(pickShelf.type, state.unlocks).map((id) => ({
              id,
              stock: stockUnits(state.stock, id),
              fillsTo: frontLimit(id, config),
            })),
          }
        : null,
    notice,
    unlocks: { colors: [...state.unlocks.colors], sheens: [...state.unlocks.sheens] },
    tickets: selectTickets(state, playerId, config),
    cash: state.cash,
    day: withMoves(selectDayHud(state, playerId, config), moveWaiting, moveRefusal),
    stockWarnings: stockWarnings(state, config),
    frontWarnings: frontWarnings(state, config),
    storeExpanded: expansionsOwned(state.layout, config) > 0,
    tutorial: selectTutorialHud(state, playerId, config),
  }
}

/** The day as `playerId` sees it (see `DayHud`). */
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

/** The last arrange grid worked out, kept while the layout and step stay the same. */
let arrangeCache: {
  layout: GameState['layout']
  step: DayStep
  config: Config
  hud: ArrangeHud
} | null = null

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
export function selectArrange(state: GameState, config: Config = CONFIG): ArrangeHud | null {
  const step = dayStep(state.day)
  if (!step) return null
  const cached = arrangeCache
  if (
    cached &&
    cached.config === config &&
    cached.layout === state.layout &&
    sameDayStep(cached.step, step)
  ) {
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
  arrangeCache = { layout, step, config, hud }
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
 * The last shop worked out, kept while everything it reads stays the same (it checks every
 * machine and expansion against the layout, which takes a while in a big store).
 */
let shopCache: {
  state: Pick<
    GameState,
    'layout' | 'stock' | 'front' | 'unlocks' | 'cash' | 'creditOwed' | 'stats' | 'upgrades'
  >
  cart: GameState['day']['cart']
  step: DayStep
  config: Config
  hud: ShopHud
} | null = null

/** The shared shop as the HUD shows it, or `null` when it's closed (see `ShopHud`). */
export function selectShop(state: GameState, config: Config = CONFIG): ShopHud | null {
  const step = dayStep(state.day)
  if (!step) return null
  const cached = shopCache
  if (
    cached &&
    cached.config === config &&
    cached.state.layout === state.layout &&
    cached.state.stock === state.stock &&
    cached.state.front === state.front &&
    cached.state.unlocks === state.unlocks &&
    cached.state.cash === state.cash &&
    cached.state.creditOwed === state.creditOwed &&
    cached.state.stats === state.stats &&
    cached.state.upgrades === state.upgrades &&
    sameData(cached.cart, state.day.cart) &&
    sameDayStep(cached.step, step)
  ) {
    return cached.hud
  }
  const hud = buildShop(state, step, config)
  shopCache = {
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
  }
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

function sameResults(a: DayResults | null, b: DayResults | null): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  return (Object.keys(a) as (keyof DayResults)[]).every((key) => a[key] === b[key])
}

function sameReview(a: ReviewHud | null, b: ReviewHud | null): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  return (
    a.day === b.day &&
    a.shelfCapacity === b.shelfCapacity &&
    a.shelfUsed === b.shelfUsed &&
    sameList(a.cans, b.cans, (x, y) =>
      (Object.keys(x) as (keyof ReviewCanHud)[]).every((key) => x[key] === y[key])
    )
  )
}

function sameStats(a: StoreStats, b: StoreStats): boolean {
  return (Object.keys(a) as (keyof StoreStats)[]).every((key) => a[key] === b[key])
}

function sameDay(a: DayHud, b: DayHud): boolean {
  return (
    sameList(a.newUnlocks, b.newUnlocks, (x, y) => x === y) &&
    a.number === b.number &&
    a.phase === b.phase &&
    a.secondsLeft === b.secondsLeft &&
    a.awaitingReady === b.awaitingReady &&
    (a.readyFor === b.readyFor || sameDayStep(a.readyFor, b.readyFor)) &&
    a.selfReady === b.selfReady &&
    a.partnerReady === b.partnerReady &&
    a.canConfirm === b.canConfirm &&
    sameData(a.shop, b.shop) &&
    sameData(a.arrange, b.arrange) &&
    sameData(a.endDay, b.endDay) &&
    sameStats(a.stats, b.stats) &&
    sameData(a.today, b.today) &&
    sameStats(a.totals, b.totals) &&
    sameResults(a.results, b.results) &&
    sameReview(a.review, b.review)
  )
}

function sameFocusHud(a: FocusHud | null, b: FocusHud | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.stationId === b.stationId &&
      a.slot === b.slot &&
      a.action === b.action &&
      a.reason === b.reason &&
      sameDetail(a.detail ?? null, b.detail ?? null))
  )
}

function sameDetail(a: FocusDetail | null, b: FocusDetail | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.orderNumber === b.orderNumber &&
      a.color === b.color &&
      a.cans === b.cans)
  )
}

/** Deep equality for plain HUD data (objects, arrays and primitives). */
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  const recordA = a as Record<string, unknown>
  const recordB = b as Record<string, unknown>
  return keysA.every((key) => Object.hasOwn(recordB, key) && sameData(recordA[key], recordB[key]))
}

function sameList<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean {
  return a.length === b.length && a.every((x, i) => same(x, b[i]))
}

function sameMixer(a: MixerPanelHud | null, b: MixerPanelHud | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.kind === b.kind &&
      a.stationId === b.stationId &&
      a.canId === b.canId &&
      a.sheen === b.sheen &&
      a.state === b.state &&
      sameOunces(a.ounces, b.ounces) &&
      a.water === b.water &&
      a.resin === b.resin &&
      a.scoops === b.scoops &&
      a.scoopSheen === b.scoopSheen &&
      a.resinLeft === b.resinLeft &&
      a.powderLeft === b.powderLeft &&
      a.resinCapacity === b.resinCapacity &&
      a.powderCapacity === b.powderCapacity &&
      a.resinLow === b.resinLow &&
      a.powderLow === b.powderLow &&
      a.pouring === b.pouring &&
      a.flow === b.flow &&
      sameList(
        a.ingredients,
        b.ingredients,
        (x, y) =>
          x.id === y.id &&
          x.available === y.available &&
          x.capacity === y.capacity &&
          x.low === y.low &&
          x.inWarehouse === y.inWarehouse
      ) &&
      sameList(
        a.targets,
        b.targets,
        (x, y) =>
          x.orderNumber === y.orderNumber &&
          x.item === y.item &&
          x.color === y.color &&
          x.amount === y.amount &&
          x.matched === y.matched &&
          x.mine === y.mine
      ))
  )
}

function sameCarried(a: CarriedCanHud | null, b: CarriedCanHud | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.id === b.id &&
      a.sheen === b.sheen &&
      sameOunces(a.ounces, b.ounces) &&
      a.water === b.water &&
      a.resin === b.resin &&
      a.state === b.state &&
      a.count === b.count &&
      a.orderNumber === b.orderNumber)
  )
}

function sameUnlocks(a: UnlocksHud, b: UnlocksHud): boolean {
  return (
    sameList(a.colors, b.colors, (x, y) => x === y) &&
    sameList(a.sheens, b.sheens, (x, y) => x === y)
  )
}

/** True if two HUD values show the same thing. */
export function playerHudEqual(a: PlayerHud, b: PlayerHud): boolean {
  return (
    a.playerId === b.playerId &&
    sameCarried(a.carrying, b.carrying) &&
    sameFocusHud(a.focus, b.focus) &&
    sameMixer(a.mixer, b.mixer) &&
    a.carryingSupply === b.carryingSupply &&
    sameData(a.supplyPicker, b.supplyPicker) &&
    sameData(a.frontWarnings, b.frontWarnings) &&
    a.notice === b.notice &&
    a.cash === b.cash &&
    sameData(a.stockWarnings, b.stockWarnings) &&
    a.storeExpanded === b.storeExpanded &&
    sameData(a.tutorial, b.tutorial) &&
    sameDay(a.day, b.day) &&
    sameUnlocks(a.unlocks, b.unlocks) &&
    sameList(a.tickets, b.tickets, sameTicket)
  )
}

/** `previous` if it shows the same as `next`, else `next`. */
function keep<T>(previous: T, next: T, same: (a: T, b: T) => boolean): T {
  return same(previous, next) ? previous : next
}

/**
 * The HUD to publish after `previous`: `previous` itself if nothing it shows changed (see
 * `playerHudEqual`), else `next` with every part that didn't change (the day, each ticket, the
 * ticket list, the carried can, the panels...) taken from `previous`, so components memoized on
 * those parts don't re-render. With 30 customers a ticket's patience changes about every tick
 * somewhere (5.7); this keeps a change to one ticket from redrawing them all.
 */
export function shareHud(previous: PlayerHud, next: PlayerHud): PlayerHud {
  if (playerHudEqual(previous, next)) return previous
  const byNumber = new Map(previous.tickets.map((t) => [t.orderNumber, t]))
  const tickets = next.tickets.map((ticket) => {
    const old = byNumber.get(ticket.orderNumber)
    return old && sameTicket(old, ticket) ? old : ticket
  })
  const sameTickets =
    tickets.length === previous.tickets.length && tickets.every((t, i) => t === previous.tickets[i])
  return {
    ...next,
    carrying: keep(previous.carrying, next.carrying, sameCarried),
    focus: keep(previous.focus, next.focus, sameFocusHud),
    mixer: keep(previous.mixer, next.mixer, sameMixer),
    unlocks: keep(previous.unlocks, next.unlocks, sameUnlocks),
    tickets: sameTickets ? previous.tickets : tickets,
    day: keep(previous.day, next.day, sameDay),
    stockWarnings: keep(previous.stockWarnings, next.stockWarnings, sameData),
    frontWarnings: keep(previous.frontWarnings, next.frontWarnings, sameData),
    supplyPicker: keep(previous.supplyPicker, next.supplyPicker, sameData),
    tutorial: keep(previous.tutorial, next.tutorial, sameData),
  }
}
