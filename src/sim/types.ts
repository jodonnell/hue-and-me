/**
 * Simulation state types.
 *
 * Everything in `GameState` is plain data (objects, arrays, strings, finite numbers, booleans)
 * so it survives a JSON round trip unchanged: no classes, Maps, Sets, `undefined` fields, NaN or
 * Infinity. Positions are integers in sub-tile units (`CONFIG.positionScale` per tile) so the host
 * and the guest compute identical movement.
 */

/** A side of a tile or station. North is up the grid (decreasing y), east is increasing x. */
export type Direction = 'north' | 'south' | 'east' | 'west'

/** What a grid tile is made of. Out-of-bounds tiles count as walls. */
export type TileKind =
  /** Solid outer or inner wall. */
  | 'wall'
  /** Walkable floor. Stations may stand on floor tiles. */
  | 'floor'
  /** Walkable floor at the customer entrance (customers arrive and leave here). */
  | 'entrance'
  /**
   * The warehouse door. Locked (solid) in the starting store; buying the warehouse opens it (it
   * becomes a doorway, see `expansions.ts`).
   */
  | 'warehouseDoor'
  /**
   * Outside the building: solid and never drawn. Only in the corners of a grid the expansions
   * haven't filled (see `expansions.ts`).
   */
  | 'void'

/** Who may stand on a tile. Customers never enter employee tiles; players may go anywhere walkable. */
export type TileZone = 'employee' | 'customer' | 'none'

/** Special floor areas used by later rules. */
export type TileArea =
  | 'none'
  /** Where customers line up for the register. */
  | 'queue'
  /** Open floor behind the front desk where bought equipment can be placed between rounds. */
  | 'equipment'
  /** The gap in the front counter that lets employees through. */
  | 'employeeOpening'
  /** A gap in a wall into an expansion (the opened warehouse door and the doors between rooms). */
  | 'doorway'

export interface Tile {
  kind: TileKind
  zone: TileZone
  area: TileArea
}

export type StationType =
  | 'pickupArea'
  | 'register'
  | 'frontCounter'
  /** Plain counter top that only fills out the front desk. */
  | 'counter'
  /** Where empty cans (lids included) are taken from. */
  | 'canSupply'
  /**
   * The base preparation station (8.1): water, resin and matting powder go into an empty can here
   * (one slot, worked through a panel like the mixer's); the base is then mixed in a shaker.
   */
  | 'baseStation'
  | 'mixer'
  | 'lidStation'
  | 'shaker'
  | 'shelf'
  | 'disposalBin'
  /** Decorative retail aisles (customer side). */
  | 'brushAisle'
  | 'sampleAisle'
  /** Holds two cans for a while (the Warehouse spec's worktable, bought). */
  | 'worktable'
  /**
   * Racks of ingredients and base supplies: a supply rack (bought; raises the storage limits) or the
   * warehouse's own ingredient racks (decorative, part of its bulk storage).
   */
  | 'supplyRack'
  /** Pallets of supplies in the warehouse's bulk storage (decorative). */
  | 'bulkStorage'
  /**
   * Warehouse shelves (5.10) where the bought stock is kept: a player takes a case of empty cans
   * (`canCases`), a cartridge of one ingredient (`cartridgeRack`, chosen in a picker), or (8.4)
   * a resin cartridge or a bag of matting powder (`baseShelf`, chosen in a picker) from them, to
   * restock the front (see `restocking.ts`).
   */
  | 'canCases'
  | 'cartridgeRack'
  | 'baseShelf'

/** A piece of equipment or furniture. Its footprint is solid. */
export interface Station {
  /** Unique, stable id (commands and cans refer to stations by id). */
  id: string
  type: StationType
  /** Top-left tile of the footprint. */
  x: number
  y: number
  /** Footprint size in tiles. */
  width: number
  height: number
  /**
   * The side players use. The interaction tiles are the tiles along this side of the footprint.
   * Also the side the renderer draws as the station's front.
   */
  facing: Direction
  /**
   * The side customers use (register, pickup area, front counter), or 'none'. Customers stand on
   * the tiles along it: the register's first one is the front of the queue, and those of the
   * pickup area and front counter are collection spots (`collectionSpots` in `customers.ts`).
   */
  customerFacing: Direction | 'none'
  /** Whether players interact with it (decorative aisles and plain counters do not). */
  interactive: boolean
  /** How many cans it holds (for the pickup area: order bundles). Used from chunk 1.4. */
  slots: number
  /**
   * Which machine it is, for production equipment (mixers, lid stations, shakers and their
   * bought variants, see `equipment.ts`), or `null` for anything else. `type` says what the
   * station does; the machine says how (a dual shaker is a shaker with two slots, an express
   * shaker a faster one, an auto-lid hammer a lid station that seals on its own).
   */
  machine: MachineKind | null
}

/**
 * A piece of production equipment the store can own (the Warehouse spec's table): the starting
 * mixer, lid station and shaker, and the machines bought between days (see `equipment.ts`).
 */
export type MachineKind =
  | 'shaker'
  | 'expressShaker'
  | 'dualShaker'
  | 'mixer'
  | 'advancedMixer'
  | 'lidStation'
  | 'autoLidHammer'
  /** Not a machine as such, but bought and placed like one (from the warehouse on). */
  | 'worktable'
  | 'supplyRack'

/** A store expansion (the Warehouse spec's table), bought in this order (see `expansions.ts`). */
export type ExpansionId = 'warehouse' | 'warehouseExtension' | 'bulkSupplyRoom' | 'productionAnnex'

/** A tile position. */
export interface TilePoint {
  x: number
  y: number
}

/**
 * Store layout as written in config: one string per row, one character per tile (see
 * `TILE_LEGEND` in `store.ts`), plus stations placed on floor tiles and the player spawn tiles.
 */
export interface StoreDefinition {
  rows: string[]
  stations: Station[]
  /** Spawn tile for each player, in player order. */
  spawns: TilePoint[]
}

/** The parsed store grid, held in state so later phases can change it (warehouse, equipment). */
export interface StoreLayout {
  readonly width: number
  readonly height: number
  /** Row-major: tile (x, y) is `tiles[y * width + x]`. */
  readonly tiles: readonly Tile[]
  readonly stations: readonly Station[]
}

export type PlayerId = 'p1' | 'p2'

/** Movement axis value: -1, 0 or 1. */
export type Axis = -1 | 0 | 1

/**
 * A disposal the player has started at the disposal bin and must confirm with a second
 * interact before `untilTick` (inclusive). Cleared when it expires, when the player stops
 * carrying that can, or when the bin is no longer the player's focus.
 */
export interface DisposalConfirm {
  canId: string
  stationId: string
  untilTick: number
}

/**
 * What a mixer is pouring and how fast (5.11, eased pouring): `level` is the flow in thousandths
 * of the mixer's full rate (`POUR_FLOW_FULL`), from 1 up to it. It speeds up while the
 * ingredient's key is held and slows to a stop after it's let go (see `pourAtPanel`).
 */
export interface PourFlow {
  ingredient: PourId
  level: number
}

/**
 * A player at the mixer panel (or the base station's, 8.1: the same lock, at a `baseStation`, where
 * `water` and `resin` pour): held in place at `stationId` (slot `slot`, holding `canId`) until
 * they take the can or close the panel. While they hold a canister's key (`PlayerInput.pour`) the
 * mixer pours that ingredient each tick, easing up to its full rate, and for a moment after
 * they let go, easing to a stop (`flow`, `null` when stopped); `pouring` is what it poured on the
 * last tick (`null` when nothing went in), so both screens can show the stream.
 */
export interface MixerLock {
  stationId: string
  slot: number
  canId: string
  pouring: PourId | null
  flow: PourFlow | null
}

export interface Player {
  id: PlayerId
  /** Center position in sub-tile units (integers). */
  x: number
  y: number
  /** Last non-zero movement direction, so the renderer and interactions know where it faces. */
  facingX: Axis
  facingY: Axis
  /** Whether the player moved this tick. */
  moving: boolean
  /** A disposal waiting for confirmation, or `null`. */
  disposalConfirm: DisposalConfirm | null
  /** The mixer panel this player has open (and is held at), or `null`. */
  mixerLock: MixerLock | null
  /**
   * What this player carries from the warehouse (5.10, see `restocking.ts`), or `null`: a case of
   * empty cans (`emptyCans`), or a cartridge of one ingredient. Hands hold one
   * thing at a time, so a player carrying one holds no can. The stock it stands for stays in the
   * warehouse until it's unloaded at the front or installed in a mixer, so nothing is counted
   * twice.
   */
  carrying: ProductId | null
}

/**
 * A one-shot command for one tick (unlike movement, which is held). The key command's target is
 * picked by the sim itself from the player's position (see `findFocus`), so it never names what
 * it acts on.
 * - `interact` (E): the one key command; what it does depends on the focus (`findFocus`): take an
 *   empty can from the can supply, put the carried can down in a slot or pick one up (into the
 *   base station or the mixer, a can that can still take something there opens its panel at once;
 *   into the shaker, an open base starts its short base shake (8.1); onto the lid station, it gets its
 *   loose lid; into the shaker, a sealed can starts shaking; out of it, a shaken can is
 *   finished), open the mixer panel again, take an order, deliver to a customer, throw a can
 *   away at the disposal bin. Holding it hammers a lid (`PlayerInput.hold`); holding never does
 *   anything else.
 *
 * The mixer panel's buttons act on the mixer the player is held at (`Player.mixerLock`):
 * - `mixerCancel`: close the panel, leaving the can in the mixer as it is.
 * - `mixerEmpty`: pour the paint already in the can away (wasted); the panel stays open.
 * - `mixerTake`: close the panel and take the can out of the mixer into the player's hands.
 * - `baseScoop` (8.1, the base station's panel only): add one scoop of matting powder.
 * The same commands work the base station's panel. Pouring itself isn't a command but held input
 * (`PlayerInput.pour`), like movement.
 *
 * `claimOrder` (a ticket's "mine" button) sets or clears this player's claim on an order
 * (`PlayerInput.claim`); it needs no focus and works from anywhere.
 *
 * `dayReady` marks this player ready (or not, `PlayerInput.ready`) to open the store before a day
 * or to go on to the next day from the results (see `days.ts`); it needs no focus. It carries the
 * step it was pressed for (`PlayerInput.readyFor`) and is ignored at any other step, so a late
 * press can't mark the player ready for the next one.
 *
 * `reviewCan` keeps a can or marks it to be thrown away in the round-end review at the results
 * (`PlayerInput.review`, see `review.ts`); it needs no focus and is ignored at any other time.
 *
 * `cartChange` adds packages to the shared shopping cart or takes them out (`PlayerInput.cart`,
 * see `purchasing.ts`), before opening or at the results; it needs no focus and is ignored at any
 * other step.
 *
 * `restock` tops the shared cart up for the day the shop buys for (`PlayerInput.restock`, the step
 * it was pressed at; see `restockCart` in `purchasing.ts`), at the same times as `cartChange`.
 *
 * `moveMachine` moves or turns a station (6.8: anything inside but the desk; `PlayerInput.machine`,
 * see `arrange.ts`), at the same times as the cart; it needs no focus and is ignored at any other
 * step.
 *
 * `endDay` chooses (or unchooses) to end the day early (`PlayerInput.endDay`, see `days.ts`):
 * only after hours of the day it names; once every player has chosen it, lights out comes at once.
 */
export type PlayerAction =
  | 'none'
  | 'interact'
  | 'mixerCancel'
  | 'mixerEmpty'
  | 'mixerTake'
  | 'baseScoop'
  | 'claimOrder'
  | 'dayReady'
  | 'reviewCan'
  | 'cartChange'
  | 'restock'
  | 'moveMachine'
  | 'endDay'
  | 'tutorial'

/**
 * With `claimOrder`: mark an order as this player's ("mine", `mine: true`) or drop that mark.
 * Claims are non-exclusive (both players may claim one order) and only a label: they never
 * change what either player may do.
 */
export interface OrderClaim {
  orderNumber: number
  mine: boolean
}

/**
 * With `reviewCan`: keep a can (`keep: true`) or throw it away (`false`) when the day's review is
 * confirmed. `day` is the day whose results the review was made at; any other day ignores it.
 */
export interface CanReview {
  day: number
  canId: string
  keep: boolean
}

/**
 * Something the store buys between days (the Inventory spec): empty cans (lids included), ounces
 * of resin or scoops of matting powder for bases (8.1), or ounces of an ingredient.
 */
export type ProductId = 'emptyCans' | BaseSupplyId | IngredientId

/** What a base is made with that the store buys (8.1): resin by the ounce, powder by the scoop. */
export type BaseSupplyId = 'resin' | 'powder'

/**
 * Anything the shared cart holds: a supply (`ProductId`), `shelf`, a purchase for the
 * completed-paint shelf (a front or warehouse shelf, or an upgrade to 4 slots; its `pack` is the
 * purchase and its place among the store's shelf purchases, `shelfPack`, one per line; see
 * `storage.ts` and `purchasing.ts`), `credit`, the emergency supplier credit's kit (`pack`
 * 0, once; see `credit.ts`), or `machine`, a piece of equipment (its `pack` is the machine's
 * index in `MACHINE_KINDS`, `count` how many; see `equipment.ts`), or `expansion`, a store
 * expansion (its `pack` is its index in `CONFIG.expansions`, once each, in order; see
 * `expansions.ts`), or `upgrade`, a tier of a store upgrade (6.9: its `pack` is the tier's index in
 * `upgradeTiers`, once each, in order; see `upgrades.ts`).
 */
export type CartProduct = ProductId | 'shelf' | 'credit' | 'machine' | 'expansion' | 'upgrade'

/**
 * The store upgrades (6.9, `CONFIG.upgrades`, see `upgrades.ts`): cheap, tiered improvements to
 * the front's capacity, the players' speed, the customers and the machines.
 */
export type UpgradeId =
  | 'canSupply'
  | 'canisters'
  | 'shoes'
  | 'nozzles'
  | 'bench'
  | 'radio'
  | 'signage'
  | 'shakerTuneUp'
  | 'lidHammer'
  | 'autoLidTuneUp'

/** The groups the shop lists store upgrades under. */
export type UpgradeGroup = 'capacity' | 'speed' | 'customers' | 'machines'

/** How many tiers of each store upgrade the store has bought (0: none). */
export type Upgrades = Record<UpgradeId, number>

/**
 * A line in the shared shopping cart: `count` packages of a supply (`pack` 0, its one package
 * size: see `CONFIG.purchasing.packUnits`), or a shelf upgrade, credit kit, machine or expansion
 * (`pack` says which; see `purchasing.ts`).
 */
export interface CartLine {
  product: CartProduct
  pack: number
  /** Whole packages, from 1. */
  count: number
}

/**
 * With `cartChange`: add `delta` packages of `product` in size `pack` to the cart (negative takes
 * them out). `step` is the step the change was made at (before opening or the results of a day);
 * at any other it's ignored.
 */
export interface CartChange {
  step: DayStep
  product: CartProduct
  pack: number
  delta: number
}

/**
 * With `moveMachine`: put the station `stationId` (6.8: any that moves, not just a bought machine)
 * with its footprint's top-left tile at (`x`, `y`), worked from `facing` (turning it is a move to
 * the same tile with another facing).
 * `step` is the step the move was made at (before opening or the results of a day); at any other
 * it's ignored.
 */
export interface MachineMove {
  step: DayStep
  stationId: string
  x: number
  y: number
  facing: Direction
}

/**
 * With `endDay`: whether this player now wants to end day `day` early (`vote`), or no longer does.
 * Only counted after hours of that day.
 */
export interface EndDayVote {
  day: number
  vote: boolean
}

/**
 * With `tutorial` (5.5, see `tutorial.ts`): something a player did in the tutorial that the sim
 * can't see for itself, or a skip. `step` is the step it was done at; at any other it's ignored,
 * so a late press never counts for (or skips) the next step.
 * - `book`: this player opened their color book (it's local UI, never sim state);
 * - `skip`: skip this step;
 * - `skipAll`: end the tutorial for both players.
 */
export interface TutorialCommand {
  kind: 'book' | 'skip' | 'skipAll'
  step: TutorialStepId
}

/** The command bound to a key, whose target is the player's focus. */
export type KeyCommand = 'interact'

/** What a player's interact would do to their focus. */
export type FocusAction =
  /** Take a new empty can from the can supply (interact). */
  | 'takeCan'
  /** Pick the can (or the pickup area's bundle) up from a slot. */
  | 'pickUp'
  /**
   * Put the carried can (or bundle) into an empty slot. Into the mixer, a can that isn't full
   * opens the mixer panel at once; onto the lid station, the can gets its loose lid (holding on
   * then hammers it); into the shaker, it starts shaking.
   */
  | 'place'
  /**
   * Take a case or cartridge from a warehouse shelf (interact; at the cartridge rack with
   * `PlayerInput.supply`, chosen in a picker). 5.10, see `restocking.ts`.
   */
  | 'takeSupply'
  /** Unload the carried case at the can supply, filling it up from the warehouse. */
  | 'unloadCase'
  /** Install the carried cartridge in a mixer, filling that ingredient's canister. */
  | 'installCartridge'
  /** Put the carried case or cartridge back on its warehouse shelf. */
  | 'returnSupply'
  /**
   * Open the mixer panel for the can in the mixer that isn't full yet (interact); at the base
   * station (8.1), its panel for a base not yet mixed.
   */
  | 'openMixer'
  /** Put a loose lid on the full can at the lid station (interact). */
  | 'putLid'
  /**
   * Take the order of the first customer in the queue at the register (interact). The order is
   * revealed `CONFIG.customers.orderSeconds` later; the player is free to walk meanwhile.
   */
  | 'takeOrder'
  /**
   * Hammer the loose lid of the can at the lid station: progress is made each tick the player
   * holds interact (`PlayerInput.hold`) or presses it, and kept when they let go.
   */
  | 'hammer'
  /**
   * Nothing can be done here right now, and the HUD says why (`unavailableReason`), e.g. out of
   * empty cans. The interact key does nothing.
   */
  | 'unavailable'
  /** Start throwing the carried can away at the disposal bin (interact). */
  | 'dispose'
  /** Confirm a started disposal (interact again within the confirm window). */
  | 'confirmDispose'
  /**
   * Give the carried can (or bundle) to the customer in focus, who pays for it at once (interact):
   * next to them on the customer floor ("walking out"), or across the desk to a customer at a
   * collection spot. The focus's `stationId` is the customer's id and `slot` is `null`.
   */
  | 'deliver'
  /**
   * Hand the bundle in a pickup area slot across the desk to its customer, who stands at one of
   * that pickup area's collection spots and pays at once (interact, empty-handed).
   */
  | 'handOver'

/**
 * The nearest thing a player can act on: a station (or, for `deliver`, a customer), the slot (if
 * it has slots) and the action.
 */
export interface Focus {
  /** The station's id, or the customer's id for `deliver` (and an `unavailable` customer). */
  stationId: string
  /** The slot acted on, or `null` for stations without slots (supply, disposal bin). */
  slot: number | null
  action: FocusAction
}

/** One player's input for one tick. Plain data; guest input is sanitized before use. */
export interface PlayerInput {
  moveX: Axis
  moveY: Axis
  /** At most one command per tick. Missing means `none`. */
  action?: PlayerAction
  /**
   * With `interact` at a warehouse shelf (`takeSupply`): the case or cartridge chosen in its
   * picker (empty cans or an ingredient).
   */
  supply?: ProductId
  /**
   * True while the interact key is held down this tick (hammering a lid is "hold interact").
   * Unlike `action`, which is one press, this is sent every tick the key stays down. Missing
   * means not held.
   */
  hold?: boolean
  /**
   * The canister key held down this tick at the mixer panel (5.4: hold to pour): the mixer pours
   * this ingredient for the tick (8.1: at the base station's panel, `water` or `resin`). Sent every
   * tick the key stays down, like `hold`; a tap counts as one tick. Missing means not pouring.
   * Ignored unless the player is at a panel that pours it.
   */
  pour?: PourId
  /**
   * True when no input came from this player for the tick (the host fills in for a guest whose
   * inputs are late): a pour at their mixer panel neither pours nor eases this tick, it waits for
   * their next input, so the pour comes out the same however the inputs arrive (5.11).
   */
  missing?: boolean
  /** With `claimOrder`: which order, and whether it's now this player's. */
  claim?: OrderClaim
  /** With `dayReady`: whether the player is now ready. */
  ready?: boolean
  /** With `dayReady`: the step the mark is for (it's ignored at any other). */
  readyFor?: DayStep
  /** With `reviewCan`: which can, and whether it's kept. */
  review?: CanReview
  /** With `cartChange`: what to add to the shared cart or take out of it. */
  cart?: CartChange
  /** With `restock`: the step "Restock" was pressed at (it's ignored at any other). */
  restock?: DayStep
  /** With `moveMachine`: which machine, and where it goes. */
  machine?: MachineMove
  /** With `endDay`: the day, and whether this player now wants to end it early. */
  endDay?: EndDayVote
  /** With `tutorial`: what the player did (or skipped) and at which step. */
  tutorial?: TutorialCommand
  /**
   * The focus the player saw when they pressed the command key (a networked guest sends it, since
   * its view lags the host's). If present, the command runs only if it still equals the sim's own
   * focus for that player; otherwise it is rejected, so a delayed press can't act on a different
   * can or slot than the one shown. Missing means no check (local players see the current state).
   */
  seenFocus?: Focus | null
}

/** Inputs for one tick, keyed by player. A missing player stands still. */
export type TickInputs = Partial<Record<PlayerId, PlayerInput>>

/** Seeded random number generator state (an unsigned 32-bit integer). */
export interface RngState {
  seed: number
}

/** A paint ingredient. Colors are mixed from these by volume (the Mixing spec). */
export type IngredientId = 'white' | 'yellow' | 'blue' | 'red' | 'black'

/** The liquids a base is poured from at the base station (8.1): water (free) and resin. */
export type BaseLiquidId = 'water' | 'resin'

/** Anything poured by holding a key: a pigment at the mixer, or a base liquid at the base station. */
export type PourId = IngredientId | BaseLiquidId

/**
 * A sheen (finish), independent of a can's color. 8.1: it comes from the scoops of matting powder
 * in the can's base (`CONFIG.sheens[].scoops`), read once the base is mixed.
 */
export type SheenId = 'matte' | 'semiGloss' | 'eggshell' | 'satin' | 'highGloss'

/**
 * When catalog colors and ingredients unlock, in order (the Mixing spec's "Unlocks with" column). Days
 * (v0.3) decide when each group opens; v0.2 starts with `start`.
 */
export type UnlockGroup = 'start' | 'early' | 'red' | 'black' | 'late'

/**
 * Amounts of every ingredient (zero for the ones not used), in whole hundredths of an ounce
 * (`OUNCE_UNITS`; 5.4): 310 is 3.1 oz. `toOunces` turns ounces into these.
 */
export type Ounces = Record<IngredientId, number>

/**
 * Production state of a can (the Mixing spec). In order: `empty` (nothing in it), `base` (8.1:
 * water, resin or matting powder in it, not yet mixed), `baseShaking` (the open base in a
 * shaker for its short base shake, see `shakeTicks`; stays so when done until taken out),
 * `baseMixed` (a mixed base, its sheen read from its scoops, ready for pigments), `mixing`
 * (pigments partly or fully poured on the base), `looseLid` (full, lid on but not hammered),
 * `hammering` (partly hammered, see `hammerTicks`), `sealed`, `shaking` (in the shaker, see
 * `shakeTicks`; stays `shaking` when done until taken out), `finished`, `ready` (waiting in the
 * pickup area as part of an order's bundle) and `stored` (on the completed-paint shelf). Sold and
 * discarded cans leave `GameState.cans`. Every transition is a validated function in `cans.ts`.
 */
export type CanState =
  | 'empty'
  | 'base'
  | 'baseShaking'
  | 'baseMixed'
  | 'mixing'
  | 'looseLid'
  | 'hammering'
  | 'sealed'
  | 'shaking'
  | 'finished'
  | 'ready'
  | 'stored'

/** What's in a can and how far along it is: everything about a can but its id and location. */
export interface CanContents {
  /**
   * The sheen its base makes (8.1: read from `scoops` when the base is mixed, `sheenForScoops`),
   * or `null` before the base is mixed.
   */
  sheen: SheenId | null
  /**
   * Pigments poured of each ingredient. With `water` and `resin`, never more than
   * `mixing.canCapacityOunces` in total.
   */
  ounces: Ounces
  /** Hundredths of an ounce of water in the base (8.1). */
  water: number
  /** Hundredths of an ounce of resin in the base (8.1). */
  resin: number
  /** Scoops of matting powder in the base (8.1; it takes no room). */
  scoops: number
  state: CanState
  /** Ticks of hammering done (`hammerTicks(config)` seals it). */
  hammerTicks: number
  /**
   * Ticks shaken (`shakeTicks(config)` is done; while `baseShaking`, `baseShakeTicks(config)`).
   */
  shakeTicks: number
  /**
   * Material cost of what's in the can now, in whole dollars (can, resin, powder and pigments).
   */
  cost: number
}

/**
 * Where a can is. Cans are never on the floor: a player holds them or a station slot does.
 * `slot` is 0-based and below the station's `slots`.
 */
export type CanLocation =
  { kind: 'player'; playerId: PlayerId } | { kind: 'slot'; stationId: string; slot: number }

/** The order item a `ready` can is set aside for (its order's bundle in the pickup area). */
export interface CanAssignment {
  /** The order's number. */
  order: number
  /** The item's index in the order's `items`. */
  item: number
}

export interface Can extends CanContents {
  /** Unique and deterministic (`can-<n>` from `GameState.nextCanId`); never reused. */
  id: string
  /**
   * Where the can is. A pickup area slot holds a group of cans (one order's bundle, or the paint
   * left behind by a customer who gave up), and a player may carry such a group; every other slot
   * and pair of hands holds at most one can (see `canGroupProblem` in `delivery.ts`).
   */
  location: CanLocation
  /** The order item a `ready` can is set aside for; `null` in every other state. */
  assignment: CanAssignment | null
}

/**
 * Shared supplies (the Inventory spec): since 5.10, the warehouse's stock, where purchases land.
 * Production uses the front's supplies (`FrontStock`), which players refill from here.
 */
export interface Stock {
  emptyCans: number
  /** Hundredths of an ounce of each ingredient. */
  ounces: Ounces
  /** Hundredths of an ounce of resin (8.1), fetched to the base station by the cartridge (8.4). */
  resin: number
  /** Scoops of matting powder (8.1), fetched to the base station by the bag (8.4). */
  powder: number
}

/** One mixer's canisters (5.10): hundredths of an ounce left in each ingredient's canister. */
export interface MixerCanisters {
  /** The mixer's station id. */
  stationId: string
  ounces: Ounces
}

/**
 * The supplies up front (5.10, see `restocking.ts`), what production uses: empty cans at the can
 * supply (up to a small limit, `CONFIG.front`), each mixer's canisters (up to
 * `CONFIG.front.canisterOunces` of each ingredient), and (8.4) the base station's resin canister
 * and matting powder hopper. Players refill them from the warehouse's stock (`Stock`) by carrying
 * cases, cartridges and bags.
 */
export interface FrontStock {
  emptyCans: number
  /**
   * Canisters of the mixers that have any paint in them, in layout order; a mixer missing here
   * has empty canisters.
   */
  canisters: MixerCanisters[]
  /**
   * Hundredths of an ounce of resin in the base station's canister (8.4, up to
   * `CONFIG.front.resinOunces`; the store has one base station).
   */
  resin: number
  /** Scoops of matting powder in the base station's hopper (8.4, up to `CONFIG.front.powderScoops`). */
  powder: number
}

/**
 * What the players may use and customers may order. Lists keep config order. Progression only
 * ever adds to it (see `unlocks.ts`).
 */
export interface Unlocks {
  ingredients: IngredientId[]
  sheens: SheenId[]
  /** Catalog color codes. */
  colors: string[]
  /** The most cans one customer may order (from 1). */
  orderSize: number
  /** Machines the shop sells (in `MACHINE_KINDS` order). */
  machines: MachineKind[]
  /** Expansions the shop sells (in `CONFIG.expansions` order). */
  expansions: ExpansionId[]
}

/**
 * Where a customer is in their visit (the Customers spec):
 * - `queueing`: walking in and lining up for the register (queue patience runs);
 * - `ordering`: at the head of the queue while a player takes the order (patience paused);
 * - `waiting`: ordered, browsing an aisle or waiting to the side for their paint, or standing at
 *   a collection spot by the desk once it's ready (`collectSpot`); production patience runs, and
 *   players deliver to them here;
 * - `leaving`: walking out, happy (every can delivered) or angry (patience ran out); they're
 *   gone once they've stepped out of the entrance.
 */
export type CustomerPhase = 'queueing' | 'ordering' | 'waiting' | 'leaving'

/** How a leaving customer goes: served (`happy`) or gave up waiting (`angry`). */
export type CustomerExit = 'happy' | 'angry'

/** How a customer feels, from the share of patience left (the Customers spec). */
export type CustomerMood = 'happy' | 'neutral' | 'impatient' | 'angry'

/** A player taking a customer's order: it's revealed at `doneTick`. */
export interface OrderTaking {
  playerId: PlayerId
  doneTick: number
}

/**
 * A customer: a sim entity that walks the customer tiles from tile centre to tile centre (one
 * orthogonal step at a time, see `customers.ts`), never onto employee tiles.
 */
export interface Customer {
  /** Unique and deterministic (`customer-<n>` from `GameState.nextCustomerId`); never reused. */
  id: string
  /** Which placeholder look (0-based, below `CONFIG.customers.looks`), picked by the seeded RNG. */
  look: number
  /** Centre position in position units (integers). Starts just outside the entrance. */
  x: number
  y: number
  /**
   * The tile the customer stands on or is stepping onto; held for them, so no other customer
   * steps there.
   */
  tile: TilePoint
  /** Last step direction, for drawing. */
  facingX: Axis
  facingY: Axis
  /** Whether the customer moved this tick. */
  moving: boolean
  phase: CustomerPhase
  /** Ticks of patience left (never below 0; at 0 the customer leaves angry). */
  patience: number
  /** Ticks of patience this stage (queue, then production) started with; at least 1. */
  patienceTotal: number
  /** While `ordering`: who is taking the order and when it's revealed; otherwise `null`. */
  ordering: OrderTaking | null
  /** The order's number once it has been taken, else `null`. */
  orderNumber: number | null
  /** While `waiting`: the tile they browse or wait at; otherwise `null`. */
  waitSpot: TilePoint | null
  /**
   * While `waiting` and their paint is ready to hand over (see `advanceCollection` in
   * `serving.ts`): the collection spot in front of the desk they walk up to and wait at, so a
   * player behind the desk can serve them. `null` otherwise (they go back to `waitSpot`).
   */
  collectSpot: TilePoint | null
  /** While `leaving`: whether they leave happy or angry; otherwise `null`. */
  exit: CustomerExit | null
  /** How many cans they'll order (decided when they arrive, see `days.ts`). */
  orderSize: number
}

/**
 * Where an order item is in production (the Customers spec's ticket statuses):
 * - `toDo`: no can in the store is on its way to it;
 * - `inProgress`: a can with its sheen whose paint can still become its color (or already is)
 *   counts for it; worked out by the sim every tick (`refreshOrderStatuses` in `orders.ts`);
 * - `ready`: a can is set aside for it in the pickup area (a `ready` can whose `assignment`
 *   names it, in the pickup area or carried as a bundle); also worked out every tick;
 * - `delivered`: the customer has it and paid (set once, by delivery).
 */
export type OrderItemStatus = 'toDo' | 'inProgress' | 'ready' | 'delivered'

/**
 * Whether an order is still being worked on: `open` until every item is delivered (`complete`)
 * or the customer runs out of patience and leaves (`lost`). Closed orders are counted in
 * `GameState.stats` and dropped from `GameState.orders` in the same tick.
 */
export type OrderStatus = 'open' | 'complete' | 'lost'

/** One can a customer wants: a catalog color and a sheen. */
export interface OrderItem {
  /** Catalog color code. */
  color: string
  sheen: SheenId
  /**
   * The amount of paint asked for (7.2), in hundredths of an ounce: one of `orderAmountsOunces`
   * (most a full can). Only a can that sells as the item's color at this amount fills it
   * (`canMatchesItem`).
   */
  amount: number
  status: OrderItemStatus
}

/** A customer's order, taken at the register: what its shared ticket shows (2.8). */
export interface Order {
  /** Shown above the customer and on the ticket; from `GameState.nextOrderNumber`, from 1. */
  number: number
  customerId: string
  items: OrderItem[]
  /** The tick the order was revealed. */
  placedTick: number
  status: OrderStatus
  /** Players who marked the order as theirs ("mine"), in player order; any, both or neither. */
  claims: PlayerId[]
  /**
   * The player who took the order at the register, or `null` if nobody did (the developer
   * stress fill's customers). From the user: a taken order's ticket shows only to the player
   * who took it, though either player may fill it (`orderVisibleTo`).
   */
  takenBy: PlayerId | null
}

/** A payment, shown as a floating amount over the customer for a moment (see `delivery.ts`). */
export interface MoneyEvent {
  /** Unique within a game (from `GameState.nextMoneyEventId`), for drawing. */
  id: number
  /** The tick it was paid. */
  tick: number
  /** Whole dollars, at least 1. */
  amount: number
  /**
   * A can's price, the tip on completion, the extra tip for walking out to the customer, or the
   * bonus for a perfect mix (5.4).
   */
  kind: 'sale' | 'tip' | 'walkOut' | 'perfect'
  /** Where it floats up from (the customer), in position units. */
  x: number
  y: number
}

/** Running totals kept for results (v0.3) and saved with the campaign. Money in whole dollars. */
export interface StoreStats {
  /** Cans delivered and paid for. */
  cansSold: number
  /** Money taken for cans, tips not included. */
  sales: number
  /** Tips, including the extra tips for walking out and the perfect-mix bonuses. */
  tips: number
  /** The extra tips for walking out to the customer (already counted in `tips`). */
  walkOutTips: number
  /** Cans sold that were perfect mixes (5.4: every ingredient within the perfect tolerance). */
  perfectMixes: number
  /** The bonuses paid for perfect mixes (already counted in `tips`). */
  mixBonuses: number
  /** Customers who got their whole order. */
  customersServed: number
  /** Customers who ran out of patience (before or after ordering) and left. */
  customersLost: number
  /**
   * Cost of goods sold: the material cost (2.1) of the cans delivered and paid for, in whole
   * dollars. Bought supplies are paid for when bought (3.4); this only matches sales to costs.
   */
  materialCost: number
  /**
   * Material value thrown away, in whole dollars: cans thrown in the bin or in the round-end
   * review, and paint poured out at the mixer.
   */
  waste: number
  /**
   * Cash spent on supplies and upgrades (3.4's purchasing; see `ledger.ts`), in whole dollars, by
   * what was bought: empty cans, base supplies (8.1: resin and matting powder), ingredients and
   * shelf storage. Charged once, when bought;
   * using the supplies never charges again. Not part of operating profit (the Pricing spec).
   */
  spentOnCans: number
  spentOnBase: number
  spentOnIngredients: number
  spentOnStorage: number
  /** Cash spent on equipment (machines, see `equipment.ts`). */
  spentOnEquipment: number
  /**
   * The emergency supplier credit (see `credit.ts`): the supplies received on credit, in whole
   * dollars (also counted in the purchase totals above, though no cash was paid), and what has
   * been repaid from sales, surcharge included. The cash is always the starting cash plus sales
   * and tips, less purchases, plus credit taken, less credit repaid.
   */
  creditTaken: number
  creditRepaid: number
  /** Ticks from each served customer's order being revealed to its completion, added up. */
  fulfilmentTicks: number
  /**
   * Each served customer's patience left when their order completed, in basis points (hundredths
   * of a percent), added up (lost customers add 0). Divided by everyone served or lost, it's the
   * day's satisfaction.
   */
  satisfaction: number
}

/**
 * The value of the cans kept at a round-end review, at material cost (2.1), recorded once when
 * the review is carried out (see `ledger.ts`).
 */
export interface ClosingValue {
  /** The day whose review it was; 0 before the first. */
  day: number
  /** Completed paint kept (on the shelf), in whole dollars. */
  storedValue: number
  /**
   * Unfinished cans kept (work in progress: empty, mixing, lidded, sealed or still shaking), in
   * whole dollars.
   */
  workInProgress: number
}

export interface GameState {
  /** Number of fixed steps run so far. */
  tick: number
  rng: RngState
  layout: StoreLayout
  /** Processed in array order each tick. */
  players: Player[]
  /** Every can in the store, in creation order. */
  cans: Can[]
  /** Number used for the next can's id. */
  nextCanId: number
  /** The warehouse's stock (5.10): where purchases land, and what the front is refilled from. */
  stock: Stock
  /** The supplies up front, used up by production (5.10). */
  front: FrontStock
  unlocks: Unlocks
  /** Tiers of each store upgrade bought (6.9, see `upgrades.ts`). */
  upgrades: Readonly<Upgrades>
  /** Customers in the store, in arrival order (which is also queue order). */
  customers: Customer[]
  /** Orders taken, in order-number order. */
  orders: Order[]
  /** Number used for the next customer's id. */
  nextCustomerId: number
  /** Number given to the next order taken. */
  nextOrderNumber: number
  /** The business day: its number, phase, timer and the day's arrivals and totals. */
  day: DayState
  /** Shared cash, in whole dollars. */
  cash: number
  /**
   * Still owed on the emergency supplier credit, surcharge included, in whole dollars (0 with
   * none); repaid from sales (see `credit.ts`).
   */
  creditOwed: number
  stats: StoreStats
  /** What the last round-end review kept (see `ledger.ts`). */
  closing: ClosingValue
  /** Recent payments, oldest first, kept for `CONFIG.delivery.moneyFloatSeconds`. */
  moneyEvents: MoneyEvent[]
  /** Id for the next money event. */
  nextMoneyEventId: number
  /**
   * The wall of colours (characters 9.2): each catalog colour sold (its code), once, in the order
   * first sold, at most `CONFIG.colorWall.maxColors` (see `colorWall.ts`). Kept for the campaign.
   */
  colorsSold: string[]
  /**
   * The scripted tutorial (5.5, see `tutorial.ts`) when this game is one, else `null`. A tutorial
   * is a game of its own: never saved, so it never touches a campaign.
   */
  tutorial: TutorialState | null
}

/**
 * The tutorial's steps, in order (the Tutorial spec): walk; take an order; the color book; a can
 * and its base (8.1: water, resin and the scoops for its sheen, mixed in the shaker); pouring at the mixer; lid and hammer; the shaker; delivering; storage (the
 * shelf); the shop; fetching a case and a cartridge from the warehouse (5.10); then one order
 * that mixes two ingredients. `done` once it's over.
 */
export type TutorialStepId =
  | 'move'
  | 'takeOrder'
  | 'colorBook'
  | 'base'
  | 'baseShake'
  | 'pour'
  | 'lid'
  | 'shake'
  | 'deliver'
  | 'storage'
  | 'shop'
  | 'case'
  | 'bag'
  | 'cartridge'
  | 'mixing'
  | 'done'

/**
 * Something the tutorial watches for, noted once the state shows it (and kept, so doing a later
 * step early counts when the tutorial gets there).
 */
export type TutorialMilestone =
  /** The first scripted customer's order was taken. */
  | 'ordered'
  /** A can's base was poured and put in the shaker (8.5). */
  | 'based'
  /** A can has a sheen: its base was mixed (8.1). */
  | 'sheen'
  /** A can holds paint that sells as the first order's color, out of the mixer (or lidded). */
  | 'poured'
  /** A can was sealed. */
  | 'sealed'
  /** A can was shaken and taken out of the shaker. */
  | 'shaken'
  /** The first scripted customer was served. */
  | 'served'
  /** A can was put on the shelf. */
  | 'shelved'
  /** Something was bought in the shop. */
  | 'bought'
  /** The can supply was refilled with a case from the warehouse (5.10). */
  | 'restocked'
  /** The base station's powder hopper was topped up with a bag from the warehouse (8.5). */
  | 'powder'
  /** A cartridge of the mixing step's ingredient was installed in a mixer (5.10). */
  | 'cartridge'
  /** The color-mixing customer was served. */
  | 'mixed'

/** A customer the tutorial brought in, and the one can they'll order. */
export interface TutorialCustomer {
  customerId: string
  color: string
  sheen: SheenId
}

export interface TutorialState {
  step: TutorialStepId
  /** The tick the current step began. */
  stepTick: number
  /**
   * The players taking part, in player order: both online, only the player at the keyboard solo
   * (the idle partner never counts). Steps for "each of you" wait for all of them.
   */
  players: PlayerId[]
  /** Ticks each player (in `players` order) has spent walking, up to what the move step needs. */
  moveTicks: number[]
  /** Players who have opened their color book (at the color book step or later). */
  booked: PlayerId[]
  /** Milestones reached, in the order they were. */
  reached: TutorialMilestone[]
  /** Steps that were skipped rather than done, in step order. */
  skipped: TutorialStepId[]
  /** Whether someone skipped the rest of the tutorial (it's `done` then). */
  skippedAll: boolean
  /** The scripted customers brought in so far, in arrival order. */
  customers: TutorialCustomer[]
  /** Whether the leftover can for the storage step has been put out. */
  leftoverPlaced: boolean
}

/**
 * Where a business day is (the Days spec, see `days.ts`):
 * - `beforeOpening`: the store is closed; players see the forecast and stock, both mark ready,
 *   the host confirms, and a short countdown runs (`DayState.ticksLeft`);
 * - `open`: customers arrive on the day's schedule; the timer runs;
 * - `afterHours`: the doors are closed (no arrivals) but customers inside keep waiting and
 *   players keep working, finishing orders and preparing paint for tomorrow;
 * - `lightsOut`: production has stopped and everyone still inside walks out (unserved customers
 *   count as lost);
 * - `results`: the day's totals; both mark ready and the host confirms to go on to the next day.
 *
 * Production (interacting, mixers pouring, shakers and hammering) only happens while `open` or
 * `afterHours`; in every other phase machines hold their progress and players can only walk.
 */
export type DayPhase = 'beforeOpening' | 'open' | 'afterHours' | 'lightsOut' | 'results'

/**
 * A step players mark themselves ready for: opening day `day` (`open`, before opening) or going
 * on from day `day`'s results to the next day (`next`).
 */
export interface DayStep {
  day: number
  step: 'open' | 'next'
}

/** A customer due to come in during the open period. */
export interface DayArrival {
  /** The game tick at (or after) which they come in. */
  tick: number
  /** How many cans they'll order. */
  cans: number
}

export interface DayState {
  /** Day number, from 1. */
  number: number
  phase: DayPhase
  /**
   * Ticks left in this phase: the countdown before opening once the host has confirmed (`null`
   * before that), the open period, after hours, or the most lights out waits for customers to
   * walk out. `null` in `results`.
   */
  ticksLeft: number | null
  /** Players ready to open (before opening) or to go on (results), in player order. */
  ready: PlayerId[]
  /**
   * After hours: the players who chose to end the day early ("End day"), in player order. Once
   * every player has, lights out comes at once. Empty in every other phase.
   */
  endVotes: PlayerId[]
  /**
   * Customers still to come today, earliest first (only while `open`). One that can't come in
   * when due (store or queue full, entrance blocked) is tried again every tick; any left when
   * the doors close don't come.
   */
  arrivals: DayArrival[]
  /** This day's totals (the lifetime ones are `GameState.stats`). */
  stats: StoreStats
  /** The game's seed: each day's arrivals are drawn from it and the day number alone. */
  seed: number
  /**
   * In the results: the round-end review's cans marked to be thrown away (ids, in can order).
   * Every other can is kept when the host confirms (see `review.ts`). Empty in every other phase.
   */
  discard: string[]
  /**
   * The shared shopping cart (see `purchasing.ts`): edited by either player before opening (until
   * the countdown) and at the results, bought once when the host confirms. One line per product
   * and package size, in product then size order. Empty at every other time.
   */
  cart: CartLine[]
  /**
   * The progression rules (`CONFIG.unlocks` ids, in config order) that unlocked something at the
   * start of this day, shown before opening ("New today"). Empty if none did.
   */
  newUnlocks: string[]
}
