import {
  type ShelfPurchase,
  type UpgradeGroup,
  type UpgradeId,
  type Upgrades,
  type FrontWarning,
  type ExpansionId,
  type StockCapacityBonus,
  type ProductId,
  type ProductKind,
  type StockCapacity,
  type StockWarning,
  type CanState,
  type CustomerMood,
  type DayPhase,
  type DayResults,
  type StoreStats,
  type FocusAction,
  type IngredientId,
  type PourId,
  type MachineKind,
  type Ounces,
  type OrderItemStatus,
  type PlayerId,
  type SheenId,
  type TutorialStepId,
  type StationType,
  type TicketStatus,
  type DayStep,
  type Direction,
} from '@/src/sim'

/*
 * The shapes of the HUD (see `hud.ts`).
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

/** What the HUD shows of the business day (the same for both players but for the ready marks). */
export interface DayHud {
  number: number
  phase: DayPhase
  /** Whole seconds left on the day's timer (rounded up, so it changes once a second), or `null`. */
  secondsLeft: number | null
  /**
   * How far through the open part of the day the store is, 0 before opening to 1 once it closes,
   * in whole seconds (from `secondsLeft`, so it changes once a second).
   */
  dayProgress: number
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
