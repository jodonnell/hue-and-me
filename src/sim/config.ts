import type {
  CartProduct,
  Direction,
  ExpansionId,
  IngredientId,
  MachineKind,
  Ounces,
  SheenId,
  Station,
  StoreDefinition,
  UnlockGroup,
  UpgradeGroup,
  UpgradeId,
} from './types'

/**
 * Ounces in cans and stock are whole numbers of hundredths of an ounce (5.4: pouring by hand makes
 * fractional ounces, and whole numbers keep the sim exact). Config amounts stay in ounces.
 */
export const OUNCE_UNITS = 100

/**
 * The starting store (the Store spec). One character per tile; see `TILE_LEGEND` in `store.ts`:
 * `#` wall, `W` locked warehouse door, `,` employee floor, `o` employee floor kept open for
 * equipment, `O` employee opening in the front counter, `.` customer floor, `q` customer queue,
 * `E` entrance. North (row 0) is the back wall; customers come in from the south. The warehouse
 * door is in the east wall, behind the desk, two tiles wide so both players can pass in it (6.7:
 * rows 5 and 6, beside the desk's employee opening, since a shelf unit stands west of row 4): the
 * warehouse and the later expansions are built east of the store (see `expansions`), so the
 * store's tiles keep their coordinates.
 *
 * Stations stand on floor tiles and are solid. `facing` is the side players work from.
 */
const startingStore: StoreDefinition = {
  rows: [
    '##############',
    '#,,,,,,,,,,,,#',
    '#,,,,,,,,,,,,#',
    '#,,,,,,,ooo,,#',
    '#,,,,,,,ooo,,#',
    '#,,,,,,,,,,,,W',
    '#,,,,,,,,,,,OW',
    '#q...........#',
    '#q...........#',
    '#q...........#',
    '#q...........#',
    '#............#',
    '######EE######',
  ],
  stations: [
    // Back wall: supplies and production equipment, worked from the south.
    station({ id: 'can-supply', type: 'canSupply', x: 1, y: 1, facing: 'south' }),
    // 8.1: the base preparation station, where the sheen supply stood (one can at a time).
    station({ id: 'base-station', type: 'baseStation', x: 2, y: 1, facing: 'south', slots: 1 }),
    station({
      id: 'mixer-1',
      type: 'mixer',
      machine: 'mixer',
      x: 3,
      y: 1,
      width: 2,
      facing: 'south',
      slots: 1,
    }),
    station({
      id: 'lid-station-1',
      type: 'lidStation',
      machine: 'lidStation',
      x: 5,
      y: 1,
      facing: 'south',
      slots: 1,
    }),
    station({
      id: 'shaker-1',
      type: 'shaker',
      machine: 'shaker',
      x: 7,
      y: 1,
      facing: 'south',
      slots: 1,
    }),
    station({ id: 'shelf-1', type: 'shelf', x: 8, y: 1, width: 2, facing: 'south', slots: 2 }),
    station({ id: 'disposal-bin', type: 'disposalBin', x: 12, y: 1, facing: 'south' }),
    // Front desk, worked from the north (employee) side. The register is at the west end, so
    // its queue lines up along the west wall and never cuts off part of the customer floor.
    // Customers collect their paint from the south side of the pickup area and front counter
    // (collection spots, except the tile beside the front of the queue).
    station({
      id: 'pickup-area',
      type: 'pickupArea',
      x: 2,
      y: 6,
      width: 2,
      facing: 'north',
      customerFacing: 'south',
      slots: 3,
    }),
    station({
      id: 'register',
      type: 'register',
      x: 1,
      y: 6,
      facing: 'north',
      customerFacing: 'south',
    }),
    station({
      id: 'front-counter',
      type: 'frontCounter',
      x: 4,
      y: 6,
      width: 4,
      facing: 'north',
      customerFacing: 'south',
      slots: 4,
    }),
    station({
      id: 'front-desk-end',
      type: 'counter',
      x: 8,
      y: 6,
      width: 4,
      facing: 'north',
      interactive: false,
    }),
    // Decorative retail aisles on the customer side.
    station({
      id: 'brush-aisle',
      type: 'brushAisle',
      x: 6,
      y: 8,
      height: 2,
      facing: 'east',
      interactive: false,
    }),
    station({
      id: 'sample-aisle',
      type: 'sampleAisle',
      x: 9,
      y: 8,
      height: 2,
      facing: 'west',
      interactive: false,
    }),
  ],
  spawns: [
    { x: 5, y: 5 },
    { x: 7, y: 5 },
  ],
}

/**
 * The expansions (see `CONFIG.expansions`): the warehouse east of the store, through the door in
 * the east wall behind the desk, with the shelves the stock is kept on (cases of cans, the
 * base shelf of resin cartridges and powder bags (8.4, where the sheen cases stood), the ingredient
 * cartridge rack) along its back wall and open floor for machines (5.10:
 * part of the store from day 1, `startingExpansions`); the extension opens its south wall into more
 * open floor; the bulk supply room (more bulk storage) is through a door in its east wall, and the
 * production annex (the most open floor) south of that, through a door from the extension. Every
 * doorway is two tiles wide (6.7), on tiles no machine could stand beside before, so no placed
 * machine is ever in a new doorway's way.
 */
const expansions: ExpansionDefinition[] = [
  {
    id: 'warehouse',
    name: 'Warehouse',
    cost: 800,
    tiles: {
      x: 13,
      rows: [
        ' #######',
        ' ,,,,,,#',
        ' ,,,,,,#',
        ' ,oooo,#',
        ' ,oooo,#',
        'D,,,,,,#',
        'D,,,,,,#',
        ' #######',
      ],
    },
    // 5.10: the shelves the bought stock is kept on, where players fetch cases and cartridges.
    stations: [
      station({ id: 'can-cases', type: 'canCases', x: 14, y: 1, width: 2, facing: 'south' }),
      // 8.4: resin cartridges and bags of matting powder, where the sheen cases stood until 8.1.
      station({ id: 'base-shelf', type: 'baseShelf', x: 16, y: 1, width: 2, facing: 'south' }),
      station({
        id: 'cartridge-rack',
        type: 'cartridgeRack',
        x: 18,
        y: 1,
        width: 2,
        facing: 'south',
      }),
    ],
    capacity: { emptyCans: 20, resinOunces: 64, powderScoops: 60, ouncesPerIngredient: 128 },
  },
  {
    id: 'warehouseExtension',
    name: 'Warehouse extension',
    cost: 2000,
    tiles: {
      x: 14,
      rows: [
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        ',,,,,,#',
        ',oooo,#',
        ',oooo,#',
        ',oooo,#',
        ',,,,,,#',
        '#######',
      ],
    },
    stations: [],
    capacity: { emptyCans: 0, resinOunces: 0, powderScoops: 0, ouncesPerIngredient: 0 },
  },
  {
    id: 'bulkSupplyRoom',
    name: 'Bulk supply room',
    cost: 3800,
    tiles: {
      x: 20,
      rows: [' #####', ' ,,,,#', 'D,,,,#', 'D,,,,#', ' oo,,#', ' oo,,#', ' #####'],
    },
    stations: [
      decor({ id: 'bulk-storage-3', type: 'bulkStorage', x: 21, y: 1, width: 2, facing: 'south' }),
      decor({ id: 'bulk-storage-4', type: 'bulkStorage', x: 23, y: 1, width: 2, facing: 'south' }),
      decor({
        id: 'ingredient-rack-2',
        type: 'supplyRack',
        x: 24,
        y: 3,
        height: 2,
        facing: 'west',
      }),
    ],
    capacity: { emptyCans: 40, resinOunces: 128, powderScoops: 120, ouncesPerIngredient: 256 },
  },
  {
    id: 'productionAnnex',
    name: 'Production annex',
    cost: 6400,
    tiles: {
      x: 20,
      rows: [
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        ' ,,,,#',
        ' ,ooo#',
        'D,ooo#',
        'D,ooo#',
        ' ,,,,#',
        ' #####',
      ],
    },
    stations: [],
    capacity: { emptyCans: 0, resinOunces: 0, powderScoops: 0, ouncesPerIngredient: 0 },
  },
]

/**
 * Where one unit of the completed-paint shelf stands (see `CONFIG.storage`), and whether it's
 * sold as a front shelf (in the store) or a warehouse shelf (needs the warehouse).
 */
export type ShelfUnit = Pick<Station, 'id' | 'x' | 'y' | 'width' | 'height' | 'facing'> & {
  place: 'front' | 'warehouse'
}

type StationSpec = Pick<Station, 'id' | 'type' | 'x' | 'y' | 'facing'> & Partial<Station>

/** A decorative station (not interactive), as `station` makes them. */
function decor(spec: StationSpec): Station {
  return station({ ...spec, interactive: false })
}

/**
 * A station with the common defaults: 1×1, interactive, no slots, not used by customers, not a
 * machine.
 */
function station(spec: StationSpec): Station {
  return {
    width: 1,
    height: 1,
    customerFacing: 'none',
    interactive: true,
    slots: 0,
    machine: null,
    ...spec,
  }
}

/**
 * A piece of equipment (the Warehouse spec's table, see `equipment.ts`): what kind of station it
 * is, its name, how many tiles long it is along its working side, how many cans it holds, and
 * how it works. Its price is in `CONFIG.equipment`.
 */
export interface MachineSpec {
  type: 'mixer' | 'lidStation' | 'shaker' | 'worktable' | 'supplyRack'
  name: string
  /** Tiles along its working side (it's one tile deep). */
  length: number
  slots: number
  /** Shakers: seconds a can takes. */
  shakeSeconds?: number
  /**
   * Mixers: ounces poured per second while a canister's key is held (default
   * `mixing.pourOuncesPerSecond`).
   */
  pourOuncesPerSecond?: number
  /** Auto-lid hammer: seconds it takes to lid and seal a can on its own. */
  sealSeconds?: number
  /**
   * Lid stations worked by hand: seconds of holding Interact that hammer a lid shut here (default
   * `hammerSeconds`; 6.9: the lid station hammer upgrade shortens it).
   */
  hammerSeconds?: number
  /** Sold only once the store has this expansion (the worktable and supply rack: the warehouse). */
  requires?: ExpansionId
  /** Supply rack: what each one adds to the storage limits for supplies. */
  capacity?: StockCapacityBonus
}

/** Room for supplies added to the store's storage limits (`stockCapacity`). */
export interface StockCapacityBonus {
  emptyCans: number
  /** Ounces of resin (8.1). */
  resinOunces: number
  /** Scoops of matting powder (8.1). */
  powderScoops: number
  ouncesPerIngredient: number
}

/**
 * A store expansion (the Warehouse spec's table; see `expansions.ts`): bought in order, each
 * once, it changes tiles of the store's grid and adds its own stations.
 *
 * `tiles` is drawn over the grid with its first row at row 0 and its first column at column `x`:
 * a space keeps the tile there, any other character sets it (`TILE_LEGEND` in `store.ts`). Tiles
 * past the grid's east edge grow it; tiles no expansion has built yet are outside (`_`, void).
 */
export interface ExpansionDefinition {
  id: ExpansionId
  name: string
  /** Price in whole dollars (charged as equipment). */
  cost: number
  tiles: { x: number; rows: string[] }
  /** Its decorative bulk storage and ingredient racks (not interactive). */
  stations: Station[]
  /** What it adds to the storage limits for supplies (its bulk storage). */
  capacity: StockCapacityBonus
}

/** Where a bought machine can stand (see `CONFIG.equipmentArea`). */
export interface MachineSpot {
  x: number
  y: number
  facing: Direction
}

/** A paint ingredient (the Mixing spec): names, a symbol for colorblind players, cost and price. */
export interface IngredientDefinition {
  id: IngredientId
  name: string
  /** One-letter id, unique, for compact displays (`K` is Black, as in printing). */
  shortId: string
  /**
   * The symbol drawn on its canister, in the mixer panel and in the color book, so no task needs
   * telling colors apart by sight. Each ingredient's is different.
   */
  symbol: 'circle' | 'sun' | 'drop' | 'heart' | 'square'
  /** When the players can use it. */
  unlockGroup: UnlockGroup
  /** Material cost per ounce, in dollars (the Pricing spec). */
  costPerOunce: number
  /** Added to a can's selling price per ounce, in dollars (the Pricing spec: $2 for non-White). */
  pricePerOunce: number
  /** Display color (0xRRGGBB) for computed swatches. Looks only; never used to validate. */
  swatch: number
}

export interface SheenDefinition {
  id: SheenId
  name: string
  /** A short label for tight spaces (ticket cards, order bubbles), unique. */
  shortName: string
  /** Added to the selling price, in dollars (the Pricing spec). */
  pricePremium: number
  /**
   * Scoops of matting powder in a base that make this sheen (8.1, from the user: the same for any
   * can size). Each sheen's is different.
   */
  scoops: number
}

/**
 * A recipe as a ratio (7.1): whole parts per ingredient, e.g. `{ white: 3, yellow: 1 }` is 3 parts
 * White to 1 part Yellow. Ingredients not listed are 0 parts.
 */
export type RecipeParts = Partial<Record<IngredientId, number>>

/**
 * A catalog color: a recipe in parts (7.1), poured at any amount by scaling it
 * (`recipeForAmount`; a full can is `canSizeOunces`).
 */
export interface CatalogColor {
  /** Family + number, e.g. `BLU-02`. Unique. */
  code: string
  /** One- or two-word consumer name, unique. */
  name: string
  /** Parts per ingredient (a ratio, not ounces); ingredients not listed are 0. */
  recipe: RecipeParts
  unlockGroup: UnlockGroup
}

/**
 * A progression rule (see `CONFIG.unlocks`): what it unlocks and when. Conditions not given
 * don't apply.
 */
export interface UnlockRule {
  /** Unique; names the rule in day state (`DayState.newUnlocks`). */
  id: string
  /** The first day it can unlock on (from 1). */
  fromDay: number
  /** Lifetime sales needed, in whole dollars. */
  minSales?: number
  /** Lifetime spending on supplies needed (cans, sheens, ingredients), in whole dollars. */
  minPurchases?: number
  /** Lifetime cans sold needed. */
  minCansSold?: number
  /** Color and ingredient groups it unlocks. */
  groups?: readonly UnlockGroup[]
  sheens?: readonly SheenId[]
  /** Customers may order up to this many cans at once from then on. */
  orderSize?: number
  /** Machines the shop sells from then on. */
  machines?: readonly MachineKind[]
  /** Expansions the shop sells from then on (still bought in order). */
  expansions?: readonly ExpansionId[]
  /**
   * A line for the before-opening panel's "New today" on day `fromDay`, for a change the rule
   * table doesn't unlock (5.6: the harder colors of `customers.colorWeights`). A rule with only a
   * notice unlocks nothing.
   */
  notice?: string
}

/**
 * A tier of a store upgrade (6.9): its price in whole dollars, the first day the shop sells it,
 * and its value (what the line's effect is set to, or adds, see `CONFIG.upgrades`).
 */
export interface UpgradeTier {
  cost: number
  fromDay: number
  value: number
}

/** A store upgrade (6.9): its tiers, bought in order, each once. */
export interface UpgradeLine {
  id: UpgradeId
  group: UpgradeGroup
  name: string
  tiers: UpgradeTier[]
}

/** A line of the emergency supplier credit's kit (see `CONFIG.credit`): a supply package. */
export interface CreditKitLine {
  product: Exclude<CartProduct, 'shelf' | 'credit' | 'machine' | 'expansion' | 'upgrade'>
  /** Always 0: each product comes in one package (see `CONFIG.purchasing.packUnits`). */
  pack: number
  /** Packages of it. */
  count: number
}

/** The Mixing spec's ingredients, in display order. */
const ingredients: IngredientDefinition[] = [
  {
    id: 'white',
    name: 'White',
    shortId: 'W',
    symbol: 'circle',
    unlockGroup: 'start',
    costPerOunce: 0.5,
    pricePerOunce: 0,
    swatch: 0xf8f6f0,
  },
  {
    id: 'yellow',
    name: 'Yellow',
    shortId: 'Y',
    symbol: 'sun',
    unlockGroup: 'start',
    costPerOunce: 1,
    pricePerOunce: 1,
    swatch: 0xf6d32d,
  },
  {
    id: 'blue',
    name: 'Blue',
    shortId: 'B',
    symbol: 'drop',
    unlockGroup: 'start',
    costPerOunce: 1,
    pricePerOunce: 1,
    swatch: 0x2a5cc8,
  },
  {
    id: 'red',
    name: 'Red',
    shortId: 'R',
    symbol: 'heart',
    unlockGroup: 'red',
    costPerOunce: 1,
    pricePerOunce: 1,
    swatch: 0xd8303a,
  },
  {
    id: 'black',
    name: 'Black',
    shortId: 'K',
    symbol: 'square',
    unlockGroup: 'black',
    costPerOunce: 1.5,
    pricePerOunce: 1,
    swatch: 0x26262b,
  },
]

/**
 * The Pricing spec's sheens, in display order. 8.1: a sheen is no longer a supply of its own; it's
 * the scoops of matting powder in the base (from the user: High-Gloss 0, Semi-Gloss 1, Satin 2,
 * Eggshell 3, Matte 4), so sheen units and their material costs went away (the premiums stay).
 */
const sheens: SheenDefinition[] = [
  { id: 'matte', name: 'Matte', shortName: 'M', pricePremium: 0, scoops: 4 },
  { id: 'semiGloss', name: 'Semi-Gloss', shortName: 'SG', pricePremium: 5, scoops: 1 },
  { id: 'eggshell', name: 'Eggshell', shortName: 'E', pricePremium: 4, scoops: 3 },
  { id: 'satin', name: 'Satin', shortName: 'S', pricePremium: 7, scoops: 2 },
  { id: 'highGloss', name: 'High-Gloss', shortName: 'HG', pricePremium: 12, scoops: 0 },
]

/** The Mixing spec's color catalog (fictional colors), in book order. */
const colors: CatalogColor[] = [
  { code: 'WHT-01', name: 'White', recipe: { white: 4 }, unlockGroup: 'start' },
  { code: 'BLU-02', name: 'Sky Blue', recipe: { white: 3, blue: 1 }, unlockGroup: 'start' },
  { code: 'YLW-02', name: 'Butter Up', recipe: { white: 3, yellow: 1 }, unlockGroup: 'start' },
  { code: 'YLW-01', name: 'Sunny Side', recipe: { yellow: 4 }, unlockGroup: 'early' },
  { code: 'BLU-01', name: 'True Blue', recipe: { blue: 4 }, unlockGroup: 'early' },
  { code: 'BLU-03', name: 'Baby Blue', recipe: { white: 2, blue: 2 }, unlockGroup: 'early' },
  { code: 'GRN-01', name: 'Green Light', recipe: { yellow: 2, blue: 2 }, unlockGroup: 'early' },
  {
    code: 'GRN-02',
    name: 'Guac Talk',
    recipe: { white: 1, yellow: 2, blue: 1 },
    unlockGroup: 'early',
  },
  {
    code: 'GRN-03',
    name: 'Mint Condition',
    recipe: { white: 2, yellow: 1, blue: 1 },
    unlockGroup: 'early',
  },
  { code: 'RED-01', name: 'Red Alert', recipe: { red: 4 }, unlockGroup: 'red' },
  { code: 'PNK-01', name: 'Cotton Candy', recipe: { white: 3, red: 1 }, unlockGroup: 'red' },
  { code: 'ORG-01', name: 'Citrus Twist', recipe: { red: 2, yellow: 2 }, unlockGroup: 'red' },
  { code: 'PUR-01', name: 'Grape Escape', recipe: { red: 2, blue: 2 }, unlockGroup: 'red' },
  {
    code: 'ORG-02',
    name: 'Peach Fuzz',
    recipe: { white: 2, red: 1, yellow: 1 },
    unlockGroup: 'red',
  },
  {
    code: 'PUR-02',
    name: 'Lilac Attack',
    recipe: { white: 2, red: 1, blue: 1 },
    unlockGroup: 'red',
  },
  {
    code: 'CRL-01',
    name: 'Coral Chaos',
    recipe: { white: 1, red: 2, yellow: 1 },
    unlockGroup: 'red',
  },
  { code: 'GRY-01', name: 'Rain Check', recipe: { white: 3, black: 1 }, unlockGroup: 'black' },
  { code: 'GRY-02', name: 'Storm Front', recipe: { white: 2, black: 2 }, unlockGroup: 'black' },
  { code: 'BLK-01', name: 'Inkognito', recipe: { black: 4 }, unlockGroup: 'black' },
  { code: 'BLU-04', name: 'Blue Monday', recipe: { blue: 3, black: 1 }, unlockGroup: 'black' },
  {
    code: 'GRN-04',
    name: 'Moss Boss',
    recipe: { yellow: 2, blue: 1, black: 1 },
    unlockGroup: 'black',
  },
  {
    code: 'PUR-04',
    name: 'Plum Luck',
    recipe: { red: 2, blue: 1, black: 1 },
    unlockGroup: 'black',
  },
  {
    code: 'PUR-05',
    name: 'Drama Queen',
    recipe: { white: 1, red: 1, blue: 1, black: 1 },
    unlockGroup: 'late',
  },
]

/**
 * Centralized game configuration.
 *
 * Every tunable number in the game (speeds, rates, prices, timers, recipes, capacities,
 * unlocks) lives here rather than inline, so balancing never means hunting through rules code.
 * Later chunks extend this object.
 */
const values = {
  /** Player walking speed, in tiles per second. */
  movementSpeed: 4,
  /** Fixed simulation steps per second, run by the host. */
  tickRate: 20,
  /** Snapshots per second the host sends to the guest. Must divide `tickRate` evenly. */
  snapshotRate: 20,
  /**
   * Integer position units per tile. Positions are whole numbers of these units so movement is
   * exact on every machine. Should make `movementSpeed * positionScale / tickRate` a whole number.
   */
  positionScale: 1000,
  /** Half the width of a player's square collision box, in position units (0.6 tiles wide). */
  playerHalfSize: 300,
  /**
   * How far a player can reach to use a station, in position units: the distance from the
   * player's centre to a slot (or the station's middle) on the edge of the station's working side.
   */
  interactionReach: 1000,
  /**
   * How far the ping key looks for something to ping when nothing is in reach to interact with,
   * in position units: a customer or station (its nearest edge) this close in front of the player
   * (or beside them); beyond it the ping marks the player's own spot (see `pings.ts`).
   */
  pingReach: 1600,
  /** Time to confirm throwing a can away with a second interact at the disposal bin, in seconds. */
  disposalConfirmSeconds: 1.5,
  /** Longest player name, in characters (Unicode code points), after cleaning. */
  nameMaxLength: 16,
  /**
   * After a pause (a player's connection dropped), seconds counted down once both players are
   * back and ready, before the game carries on. 0 carries on at once.
   */
  resumeCountdownSeconds: 3,
  /** The starting store layout and spawn tiles. */
  store: startingStore,

  // Paint (the Mixing spec) and its prices (the Pricing spec). Money is whole dollars.

  /**
   * Ounces in a full can of paint (the fill line). From the user: 8 oz (was 4), and every other
   * amount in ounces doubled with it (order amounts, the can's capacity, pour rates and the
   * tolerances, stock, canisters and packages), with the prices and costs per ounce halved, so
   * the game plays and earns as it did with 4 oz cans. 8.1: half of it is the base (water and resin,
   * `mixing.baseParts`) and half pigments, the recipe's parts scaled to that half
   * (`pigmentUnits`, `paintTarget`). The can itself holds a little more
   * (`mixing.canCapacityOunces`), so pouring by hand can go over.
   */
  canSizeOunces: 8,
  /**
   * The amounts (ounces, ascending) a can in an order may ask for (7.2: "most will say I'd like 4 oz
   * of Butter Up, but some might ask for 1–3 oz"). The last is a full can (`canSizeOunces`; with 8 oz cans
   * they doubled to 2–8 oz). A can fills an item when it sells as the item's color at the item's
   * amount (`sellsAs`): a full can doesn't fill a 4 oz order, and two 4 oz cans don't make an 8 oz
   * one. It's shown as the amount
   * nearest its total it sells at (`matchMix`). How often customers ask for each is
   * `customers.amountWeights`.
   */
  orderAmountsOunces: [2, 4, 6, 8],
  /**
   * Hold-to-pour mixing (5.4, from the user's sketch). Ounces in cans and stock are kept in whole
   * hundredths of an ounce (`OUNCE_UNITS`), so pouring is exact on every machine.
   */
  mixing: {
    /** Most ounces a can holds: pouring stops here. The mixer panel's measuring lines go up to it. */
    canCapacityOunces: 10,
    /**
     * A can counts towards an order item (and is matched against its color) once it holds at
     * least this share of the item's pigments (8.1: 0.5 oz of a full can).
     */
    countsFromPigmentShare: 0.25,
    /**
     * 8.1 (from the user: "Paint base constitutes 50% of the finished paint. For a 4 oz order, use
     * 1 oz of water, 1 oz of resin, and 2 oz of pigments"; an 8 oz can is 2, 2 and 4): a can of
     * any amount is these parts of it, water and resin first (the base), then the color's recipe scaled to the pigments' share.
     * Matting powder takes no room.
     */
    baseParts: { water: 1, resin: 1, pigments: 2 },
    /**
     * Ounces a mixer pours per second while a canister's key is held (a machine may differ,
     * `MachineSpec.pourOuncesPerSecond`). 2 oz/s is 0.1 oz a tick at 20 ticks a second, once
     * the pour is up to speed: with the ease (5.11) a full can's 4 oz of pigments is held about
     * 2 s, and a tap (one tick) adds a few hundredths of an ounce. 8.5: halved from 2 oz/s; 8 oz
     * cans: doubled back to 2 with the can, so a pour takes as long. Since
     * 8.1 the pigments are half the can, so the pour takes as long as before Task 8, and a
     * moment's slip of the finger pours half as much: the tolerances (halved in 8.1) are as
     * forgiving in time as they were (the sale tolerance about ±0.4 s of holding, perfect ±0.1 s).
     * The base station pours its water and resin at this rate too.
     */
    pourOuncesPerSecond: 2,
    /**
     * Eased pouring (5.11, from the user): holding a canister starts the pour at this share of the
     * full rate (percent) and speeds it up evenly to the full rate over `pourEaseInSeconds`. 30
     * rather than the suggested 25: at 25 a 1 oz pour ends right at the top of the ramp, where
     * letting go 0.1 s early falls just outside the perfect band, so perfect mixes got rarer.
     */
    pourStartPercent: 30,
    /** Seconds a held pour takes to speed up from `pourStartPercent` to the full rate. */
    pourEaseInSeconds: 0.6,
    /**
     * Seconds the pour keeps running after the key is let go, slowing evenly to a stop (from the
     * full rate it reaches zero on the 7th tick, so paint goes in on the 6 before it: 0.15 oz at the
     * standard mixer, 8.5). Taking the can, closing the panel,
     * emptying the can or production stopping cut it at once.
     */
    pourEaseOutSeconds: 0.35,
    /**
     * Every ingredient (water, resin and each pigment, 8.1) within this many ounces of the recipe
     * is a perfect mix: the customer pays the bonus (`pricing.perfectMixBonusPercent`). 8.1: halved
     * from 0.25 with the pigments (half the can now). 8.5: kept, and the pour speed halved
     * (`pourOuncesPerSecond`) instead, so the band is as wide in time as before Task 8. Judging
     * each ingredient against a share of its own amount was tried too: any share that lets
     * water and resin off by much more also lets a color's exact recipe sell as a neighbour's
     * (Sky Blue as Baby Blue at 1 and 2 oz from a half on), and the floor can't rise past about
     * 0.45 oz a full can without paint missing a pigment selling at 1 oz.
     */
    perfectToleranceOunces: 0.25,
    /**
     * Every ingredient within this many ounces of the recipe sells as that color. Further off on
     * any ingredient and no customer will pay for it. 8.1: halved from 0.75, as above.
     */
    saleToleranceOunces: 0.75,
    /**
     * 7.2: both tolerances are for a full can and scale with the amount (`amount / canSizeOunces`
     * of each), but never below these: at 4 oz, ±0.38 oz to sell and ±0.16 oz perfect (the floor).
     * The perfect band stays wider than one tap of a canister (about 0.06 oz). The sale band must
     * stay under one part of the pigments at 2 oz (0.25 oz), or paint missing an ingredient
     * altogether would sell. (All doubled with the 8 oz can.)
     */
    minSaleToleranceOunces: 0.2,
    minPerfectToleranceOunces: 0.16,
  },
  /** Seconds of holding Interact at the lid station to hammer a loose lid sealed. */
  hammerSeconds: 2.5,
  /** Seconds a sealed can spends in the shaker. */
  shakeSeconds: 15,
  /**
   * 8.1 (from the user): seconds an open base spends in the shaker to mix it (a short shake; a
   * faster shaker shortens it in proportion). 8.5: 6 → 3, so a base holds the one shaker of the
   * early days for less of its time.
   */
  baseShakeSeconds: 3,
  ingredients,
  sheens,
  colors,
  /** Unlock groups in the order they open. */
  unlockGroups: ['start', 'early', 'red', 'black', 'late'] as UnlockGroup[],
  pricing: {
    /** Selling price before premiums, in dollars. */
    basePrice: 20,
    /** Added to the selling price by complexity 1, 2, 3, 4 (number of ingredients), in dollars. */
    complexityPremiums: [0, 4, 10, 18],
    /**
     * 7.3: the part of a can's price that doesn't scale with its amount, in dollars (the can, its
     * sheen and the work, which cost the same for any amount). A can smaller than a full one sells
     * for this plus the rest of the full can's price × its amount ÷ `canSizeOunces`, rounded once;
     * a full can sells for its full price. $8 keeps every color and sheen at every amount above
     * its material cost (purely by the ounce, 1 oz of White Matte would sell for $5 and cost $6).
     */
    canBasePrice: 8,
    /** Material cost of one empty can, lid included, in dollars. */
    canCost: 3,
    /** 8.1: material cost of an ounce of resin, in dollars (water is free). */
    resinCostPerOunce: 0.5,
    /** 8.1: material cost of a scoop of matting powder, in dollars. */
    powderCostPerScoop: 1,
    /** Shared cash at the start of a campaign, in dollars. */
    startingCash: 150,
    /**
     * Tips paid when an order completes, as whole percents of the order total, by the share of
     * patience the customer has left then: the first entry whose `minShare` it reaches. None
     * below the last. Rounded once to whole dollars, half up.
     */
    tips: [
      { minShare: 0.75, percent: 10 },
      { minShare: 0.5, percent: 5 },
    ],
    /**
     * Extra tip for walking out to the customer (the Pricing spec): whole percent of the order
     * total, paid once when the order completes, if the delivery that completes it is made from
     * the customer floor rather than across the desk. Rounded once to whole dollars, half up.
     */
    walkOutTipPercent: 5,
    /**
     * Bonus for a perfect mix (5.4: every ingredient within `mixing.perfectToleranceOunces`):
     * whole percent of that can's price, paid with the sale, rounded to whole dollars, half up,
     * and at least `minPerfectMixBonus`.
     */
    perfectMixBonusPercent: 10,
    /** The least a perfect mix's bonus pays, in whole dollars (7.3: moved here from the code). */
    minPerfectMixBonus: 1,
  },
  /** Delivering paint to customers (the Mixing spec steps 6 and 7). */
  delivery: {
    /** Seconds a payment's floating amount stays in state (and on screen). */
    moneyFloatSeconds: 1.5,
    /** Most floating amounts held at once; the oldest go first. At most the network's cap. */
    maxMoneyEvents: 32,
  },
  /**
   * The wall of colours (characters 9.2): the store remembers each catalog colour it has sold, once,
   * in the order first sold, and shows a dab of each on its wall (see `colorWall.ts`).
   */
  colorWall: {
    /**
     * Most colours remembered: once the wall holds this many, later colours aren't added (the
     * first ones sold stay). Above the catalog's size, so in play every colour finds a place; the
     * store's wall has room for this many dabs.
     */
    maxColors: 26,
  },
  /**
   * Shared supplies at the start of a campaign (the Inventory spec). Missing entries are 0.
   * 4.4: raised from 12 cans, 8 Matte, 8 Semi-Gloss and 32 oz White so day 1's busier demand (up
   * to 12 cans) can be made from the starting stock alone, whatever the customers pick (all in one
   * sheen, all White). 5.10: Yellow and Blue raised from 16 oz, since a new game fills the mixer's
   * canisters (8 oz each then, 16 with 8 oz cans) from it: the warehouse keeps 16 oz of each (32), above its low warning.
   * 8.1: the 12 Matte and 12 Semi-Gloss units became resin and powder for 24 bases (1 oz of resin
   * each, and 4 or 1 scoops).
   */
  startingStock: {
    emptyCans: 16,
    ounces: { white: 96, yellow: 48, blue: 48 } satisfies Partial<Ounces> as Partial<Ounces>,
    /** Ounces of resin (8.1). */
    resin: 48,
    /** Scoops of matting powder (8.1). */
    powder: 60,
  },
  /** Starting storage limits (the Inventory spec), checked by purchases (see `purchasing.ts`). */
  stockCapacity: {
    emptyCans: 20,
    /** 8.1: ounces of resin, and scoops of matting powder. */
    resinOunces: 64,
    powderScoops: 60,
    ouncesPerIngredient: 128,
  },
  /**
   * Buying supplies between days (the Inventory spec). Unit prices are the material costs (the
   * Pricing spec: `pricing.canCost`, `pricing.resinCostPerOunce`, `pricing.powderCostPerScoop`,
   * each ingredient's `costPerOunce`). Each product comes in one package (`packUnits`: empty cans
   * one at a time, resin, powder (scoops) and ingredients 8 at a time), and a cart line gets a bulk discount, in whole
   * percent, once it holds at least a tier's `minUnits` (the largest tier reached); a line's price
   * is rounded once to whole dollars, half up. 4.4: players found the three package sizes'
   * buttons cramped, so there's one size and the discounts apply by themselves; the tiers sit at
   * the old medium and large packages, so those amounts cost what they did.
   */
  purchasing: {
    packUnits: { emptyCans: 1, resin: 16, powder: 8, ingredient: 16 },
    bulkDiscounts: {
      emptyCans: [
        { minUnits: 5, percent: 5 },
        { minUnits: 10, percent: 10 },
      ],
      resin: [
        { minUnits: 32, percent: 5 },
        { minUnits: 64, percent: 10 },
      ],
      powder: [
        { minUnits: 16, percent: 5 },
        { minUnits: 32, percent: 10 },
      ],
      ingredient: [
        { minUnits: 32, percent: 5 },
        { minUnits: 64, percent: 10 },
      ],
    },
    /** Most packages of one product in the cart (more than any storage holds). */
    maxPacksPerLine: 200,
  },
  /**
   * The supplies up front (5.10, from the user: "you can only have 6 empty cans up front … the
   * paint machine can't hold much of the base colors"; see `restocking.ts`). Bought stock is kept
   * in the warehouse; the can supply holds at most `emptyCans` empty cans, and a case carried from
   * the warehouse fills it up (taking just what's missing from the warehouse). Each mixer has a
   * canister per ingredient holding `canisterOunces`: a cartridge from the warehouse fills it to
   * that, and whatever was left in it is lost (waste). 8.4: the base station has its own resin
   * canister (`resinOunces`, refilled by a resin cartridge the same way, the remainder lost) and
   * matting powder hopper (`powderScoops`, topped up by a bag, taking just what's missing, like a
   * case). The front counts as low at or below `low`'s amounts (a canister at or below
   * `low.canisterOunces` reads "Low" in the mixer panel), and out at 0.
   */
  front: {
    emptyCans: 6,
    canisterOunces: 16,
    /**
     * 8.4: the base station's resin canister (a full can's base takes 2 oz). 8.5: 8 → 16 (32
     * with 8 oz cans), so a
     * cartridge lasts most of a day and the trips for it cost fewer customers.
     */
    resinOunces: 32,
    /** 8.4: the base station's powder hopper (a Matte base takes 4 scoops). 8.5: 24 → 48. */
    powderScoops: 48,
    low: { emptyCans: 2, canisterOunces: 4, resinOunces: 4, powderScoops: 4 },
  },
  /**
   * How many of the expansions (`expansions`, in order) a new store has (5.10: the warehouse is
   * part of the store from day 1, so the stock has somewhere to be fetched from).
   */
  startingExpansions: 1,
  /**
   * Low-stock warnings in the HUD (the UI spec): a supply in the warehouse at or below its
   * threshold is low (buy more), at 0 it's out. Only unlocked ingredients are checked (resin and
   * powder always are, 8.1).
   */
  lowStock: {
    emptyCans: 4,
    /** 8.1: ounces of resin (a full can's base takes 2). */
    resinOunces: 8,
    /** 8.1: scoops of matting powder (a Matte can takes 4). */
    powderScoops: 8,
    /** Ounces of one ingredient (a can holds 8). */
    ounces: 16,
  },
  /**
   * Equipment prices in dollars (the Warehouse spec), retuned in 3.7 from the economy
   * simulation (`test/unit/economySim.ts`) and again in 4.4 (about 1.9× the 3.7 prices, as the
   * busier early days earn about twice as much): a pair of human-speed bots can afford a second
   * shaker at the end of day 6–7 and a third at the end of day 10–11. Machines (`machines`) are
   * bought through the shop's equipment tab; the worktable and supply rack come with the
   * warehouse. 7.3: the shaker $1,500 → $1,250. Small cans (from day 3) earn a share of the price
   * for nearly a full can's work, and a slow pair is labour-bound from about day 7, so they cost
   * it about a day's savings; at $1,250 its third shaker comes after days 13–16 over seeds 1–12
   * (at $1,500 with full cans only, 14–17), and a good pair's after day 11–12. 8.5: $1,100, with
   * the lower demand (`days.demand`): a good pair's second shaker comes after days 5–7 over seeds
   * 1–8, the third after days 11–12; the slow pair's after days 8–9 and 14–17.
   */
  equipment: {
    worktable: 400,
    supplyRack: 550,
    lidStation: 750,
    shaker: 1100,
    mixer: 2050,
    autoLidHammer: 3000,
    expressShaker: 4150,
    advancedMixer: 5050,
    dualShaker: 6550,
  },
  /**
   * The machines (the Warehouse spec's table): what each is and how it works (see
   * `equipment.ts`). The starting store has one mixer, lid station and shaker; more of those, and
   * the advanced machines, are bought in the shop's equipment tab. The worktable (two cans kept
   * for a while; completed paint still has to fit on the shelf at night) and the supply rack
   * (more room for supplies) are sold once the warehouse is bought (`requires`), and stand
   * anywhere a machine can.
   */
  machines: {
    shaker: { type: 'shaker', name: 'Shaker', length: 1, slots: 1, shakeSeconds: 15 },
    expressShaker: {
      type: 'shaker',
      name: 'Express shaker',
      length: 1,
      slots: 1,
      shakeSeconds: 10,
    },
    dualShaker: { type: 'shaker', name: 'Dual shaker', length: 2, slots: 2, shakeSeconds: 15 },
    // Playtest: mixers are two tiles long, so the canisters on top have room to stand apart (and
    // room for more ingredients later); still one can.
    // 8.5: 1 oz a second (was 2), see `mixing.pourOuncesPerSecond`.
    mixer: { type: 'mixer', name: 'Mixer', length: 2, slots: 1, pourOuncesPerSecond: 2 },
    // 5.4: pours half as fast again (a can's pigments in about 1.3 s), so it saves time at the
    // panel but takes a steadier hand (0.075 oz a tick).
    advancedMixer: {
      type: 'mixer',
      name: 'Advanced mixer',
      length: 2,
      slots: 1,
      // 8.5: halved with the standard mixer (was 3).
      pourOuncesPerSecond: 3,
    },
    lidStation: { type: 'lidStation', name: 'Lid station', length: 1, slots: 1 },
    autoLidHammer: {
      type: 'lidStation',
      name: 'Auto-lid hammer',
      length: 1,
      slots: 1,
      sealSeconds: 3,
    },
    worktable: { type: 'worktable', name: 'Worktable', length: 1, slots: 2, requires: 'warehouse' },
    supplyRack: {
      type: 'supplyRack',
      name: 'Supply rack',
      length: 1,
      slots: 0,
      requires: 'warehouse',
      capacity: { emptyCans: 10, resinOunces: 32, powderScoops: 30, ouncesPerIngredient: 64 },
    },
  } satisfies Record<MachineKind, MachineSpec> as Record<MachineKind, MachineSpec>,
  /**
   * Where a bought machine goes first: the open equipment area behind the front desk (the `o`
   * tiles, 3×2). A new machine goes to the first of these spots where it fits (then to any tile of
   * the area that fits; between days players move them anywhere on the staff floor, see
   * `arrange.ts`):
   * its footprint runs from the spot along its working side (south for one worked from the west
   * or east, east for one worked from the north or south) over free equipment-area tiles, and it
   * must leave every station reachable (see `placementProblem` in `equipment.ts`). Each spot's
   * working tile is one no other station is worked from: the starting shelf is worked from the
   * tiles north of the area, the desk's storage counter from those south of it and the east-wall
   * shelf (`shelf-4`, when bought) from the column east of it, so the east column's machines are
   * worked from the walkway down the middle of the area. So the area holds four one-tile
   * machines, or a dual shaker and two more.
   */
  equipmentArea: {
    spots: [
      { x: 8, y: 3, facing: 'west' },
      { x: 8, y: 4, facing: 'west' },
      { x: 10, y: 3, facing: 'north' },
      { x: 10, y: 4, facing: 'west' },
      { x: 10, y: 3, facing: 'west' },
    ] satisfies MachineSpot[],
  },
  /**
   * Arranging between days (6.8, see `arrange.ts`): everything inside can be picked up, moved and
   * turned except these stations, which stay where they are: the register, pickup area and front
   * counter with the rest of the front desk (its decorative end and the storage counter a shelf
   * upgrade turns it into), and the retail aisles on the customer floor. Doors and walls are tiles,
   * not stations, so they never move either. Things only stand on staff floor (behind the desk,
   * the warehouse and the expansions), never on the customer floor.
   */
  arrange: {
    fixedStations: [
      'register',
      'pickup-area',
      'front-counter',
      'front-desk-end',
      'shelf-2',
      'brush-aisle',
      'sample-aisle',
    ],
  },
  /**
   * The store's expansions (the Warehouse spec's table), in the order they're bought (each needs
   * the one before; prices retuned with the equipment in 3.7). Each is employee-only floor east
   * of the store, behind the warehouse door (customers never go in), with open equipment floor
   * for machines (`o`) and doorways (`D`) that are kept clear. See `expansions.ts`.
   */
  expansions,
  /**
   * The completed-paint shelf (the Leftover paint spec; playtest: "an upgrade for 40 dollars to
   * upgrade the shelf from 2 slots to 4 ... buy another shelf for the warehouse ... cheaper then
   * the one out front. at first you buy a 2 slot shelf then you can upgrade its size"). The shelf
   * is every shelf unit built (see `storage.ts`): each unit is bought on its own with
   * `startingSlots` slots and can be upgraded once to `upgradedSlots` (a second tier on top).
   * The starting shelf (`shelf-1`, already in the store) starts at 2 slots.
   *
   * Every purchase adds 2 slots (a new unit or an upgrade), and each costs its base price
   * (`prices`) times `priceGrowth` for every shelf purchase made before it, rounded to
   * `priceRounding` dollars: the first upgrade is $40, the first warehouse shelf $80, the first
   * front shelf $120, and they rise from there. Bought in the shop's Shelf tab (see
   * `purchasing.ts`) and built when the cart is bought. Front shelves are built in the order
   * listed here, then warehouse ones; upgrades go to the first 2-slot unit in this order.
   *
   * Every unit stands on employee floor where it blocks no walkway, working spot, queue or
   * collection spot, and keeps clear of the equipment area and the doors (6.8: until a unit is
   * built its spot and working tile are kept clear; once built, players can move it):
   *
   * - `shelf-1`, the starting shelf on the back wall;
   * - `shelf-2`, the east end of the front desk, worked from behind the desk (a storage counter);
   * - `shelf-3` on the west wall between the can supply and the register;
   * - `shelf-4` on the east wall between the bin and the employee opening;
   * - `shelf-5` and `shelf-6`, single tiles on the back wall beside the bin and between the lid
   *   station and the shaker (playtest: `shelf-6` moved there from beside the sheen supply when
   *   the mixer grew to two tiles);
   * - `warehouse-shelf-1` and `-2`, single tiles against the warehouse's east wall in its two
   *   bottom rows, worked from the west (clear of the stock shelves, the equipment floor, the
   *   bulk supply room's door and the main way in from the store).
   */
  storage: {
    startingSlots: 2,
    upgradedSlots: 4,
    prices: { upgrade: 40, warehouse: 80, front: 120 },
    priceGrowth: 1.2,
    priceRounding: 5,
    shelves: [
      { id: 'shelf-1', x: 8, y: 1, width: 2, height: 1, facing: 'south', place: 'front' },
      { id: 'shelf-2', x: 8, y: 6, width: 4, height: 1, facing: 'north', place: 'front' },
      { id: 'shelf-3', x: 1, y: 3, width: 1, height: 2, facing: 'east', place: 'front' },
      { id: 'shelf-4', x: 12, y: 3, width: 1, height: 2, facing: 'west', place: 'front' },
      { id: 'shelf-5', x: 11, y: 1, width: 1, height: 1, facing: 'south', place: 'front' },
      { id: 'shelf-6', x: 6, y: 1, width: 1, height: 1, facing: 'south', place: 'front' },
      {
        id: 'warehouse-shelf-1',
        x: 19,
        y: 5,
        width: 1,
        height: 1,
        facing: 'west',
        place: 'warehouse',
      },
      {
        id: 'warehouse-shelf-2',
        x: 19,
        y: 6,
        width: 1,
        height: 1,
        facing: 'west',
        place: 'warehouse',
      },
    ] satisfies ShelfUnit[],
  },
  /**
   * Progression (the Days spec's unlock table): each rule unlocks its color/ingredient groups,
   * sheens and largest order size once the campaign reaches day `fromDay` and, if given, has made
   * `minSales` dollars of lifetime sales (`StoreStats.sales`, tips not included) and spent
   * `minPurchases` dollars on supplies (cans, sheens and ingredients, see `suppliesTotal` in
   * `ledger.ts`; 4.7: storage and equipment used to count too). Rules are checked at
   * the start of each day (before opening, see `unlocks.ts`), and what they unlock stays unlocked.
   * Rules with `fromDay` 1 and no other condition are the starting set. Every group and sheen is
   * unlocked by some rule, and so is every machine (the starting mixer, lid station and shaker can
   * be bought again from the start; the Days spec's automation row, days 13–15, brings the
   * advanced machines). 5.10: the warehouse is part of the store from the start (the starting
   * rule lists it, and `startingExpansions` builds it); the Days spec's Warehouse row (days 5–6)
   * is now the worktable and supply rack's rule (`storageMachines`): after four completed days and
   * 18 cans sold, as the warehouse itself used to be. The later expansions are sold from day 13
   * (the extension, room for the automation row's machines) and the expansion row's days 16–20
   * (the bulk supply room, then the production annex), each still bought in order and needing
   * 18 cans sold.
   *
   * 4.7: the sales and purchase thresholds were set in 3.6 for days of 3–5 cans; with 4.4's
   * busier days even slow bots passed them 4–8 times over. They're now about half of what slow
   * bots (1.5 s reactions) have made by then (Red $600 of $1,207, Satin $350 of $693 spent, Black
   * $1,600 of $3,328, complexity 4 $3,200 of $6,554), so they still never hold back a team that
   * is playing but do hold back one that has barely sold anything.
   */
  unlocks: [
    {
      id: 'start',
      fromDay: 1,
      groups: ['start'],
      sheens: ['matte', 'semiGloss'],
      orderSize: 1,
      machines: ['shaker', 'mixer', 'lidStation'],
      // 5.10: the warehouse is part of the store from the start (`startingExpansions`).
      expansions: ['warehouse'],
    },
    { id: 'early', fromDay: 3, groups: ['early'] },
    { id: 'eggshell', fromDay: 3, sheens: ['eggshell'] },
    { id: 'red', fromDay: 5, minSales: 600, groups: ['red'] },
    { id: 'twoCans', fromDay: 5, orderSize: 2 },
    // 5.10: the warehouse comes with the store; its worktable and supply rack keep its old rule.
    { id: 'storageMachines', fromDay: 5, minCansSold: 18, machines: ['worktable', 'supplyRack'] },
    { id: 'satin', fromDay: 7, minPurchases: 350, sheens: ['satin'] },
    { id: 'black', fromDay: 10, minSales: 1600, groups: ['black'] },
    { id: 'threeCans', fromDay: 10, orderSize: 3 },
    { id: 'highGloss', fromDay: 13, sheens: ['highGloss'] },
    {
      id: 'automation',
      fromDay: 13,
      machines: ['expressShaker', 'dualShaker', 'advancedMixer', 'autoLidHammer'],
    },
    { id: 'warehouseExtension', fromDay: 13, minCansSold: 18, expansions: ['warehouseExtension'] },
    { id: 'late', fromDay: 16, minSales: 3200, groups: ['late'] },
    { id: 'bulkSupplyRoom', fromDay: 16, minCansSold: 18, expansions: ['bulkSupplyRoom'] },
    { id: 'productionAnnex', fromDay: 18, minCansSold: 18, expansions: ['productionAnnex'] },
    // 5.6: the late game's harder colors (`customers.colorWeights`, same day): a notice only.
    { id: 'harderColors', fromDay: 21, notice: 'Customers want harder colors' },
    // 5.6: the late game's logistics: bigger bundles at the same volume (see `days.demand`).
    { id: 'fourCans', fromDay: 26, orderSize: 4 },
  ] satisfies UnlockRule[] as UnlockRule[],
  /**
   * Store upgrades (6.9, from the user: "generally more upgrades and cheap upgrades"; see
   * `upgrades.ts`): tiered improvements bought in the shop's Upgrades tab, each tier once and in
   * order, a little dearer each, sold from its `fromDay` (spread over the campaign so there's
   * something affordable to buy most days). Each tier's `value`:
   *
   * - `canSupply`: empty cans the can supply holds (`front.emptyCans`, 6);
   * - `canisters`: ounces each mixer canister holds (`front.canisterOunces`, 16);
   * - `shoes`: the players' walking speed (`movementSpeed`, 4 tiles a second);
   * - `nozzles`: ounces a second added to every mixer's pour (standard 2, advanced 3; 8.5: the
   *   tiers halved with them, from 0.4 and 0.8, then doubled back with the 8 oz can);
   * - `bench`: seconds added to queue patience (`customers.queuePatienceSeconds`, 50);
   * - `radio`: seconds added to production patience (`customers.productionPatienceSeconds`);
   * - `signage`: whole percent added to each tip band (`pricing.tips`, 10% and 5%);
   * - `shakerTuneUp`: seconds a shaker and a dual shaker take a can (15);
   * - `lidHammer`: seconds of hammering by hand at a lid station (`hammerSeconds`, 2.5);
   * - `autoLidTuneUp`: seconds an auto-lid hammer takes to seal a can (3).
   *
   * Machine upgrades apply to every machine of the kinds they name, those bought later too.
   * Upgrade spending counts as equipment (kept out of operating profit). "Carry two cases" (the
   * user's example) was left out: it would change the one-thing-in-hand rule (5.10) everywhere;
   * the bigger supplies and canisters cut the same trips. A door chime was left out too: a bell
   * already rings for every customer who comes in.
   */
  upgrades: [
    {
      id: 'canSupply',
      group: 'capacity',
      name: 'Bigger can supply',
      tiers: [
        { cost: 150, fromDay: 2, value: 8 },
        { cost: 350, fromDay: 9, value: 10 },
      ],
    },
    {
      id: 'canisters',
      group: 'capacity',
      name: 'Bigger canisters',
      tiers: [
        { cost: 250, fromDay: 6, value: 24 },
        { cost: 500, fromDay: 14, value: 32 },
      ],
    },
    {
      id: 'shoes',
      group: 'speed',
      name: 'Comfy shoes',
      tiers: [
        { cost: 200, fromDay: 3, value: 4.4 },
        { cost: 450, fromDay: 12, value: 4.8 },
      ],
    },
    {
      id: 'nozzles',
      group: 'speed',
      name: 'Quick-pour nozzles',
      tiers: [
        { cost: 250, fromDay: 8, value: 0.4 },
        { cost: 500, fromDay: 16, value: 0.8 },
      ],
    },
    {
      id: 'bench',
      group: 'customers',
      name: 'Waiting bench',
      tiers: [
        { cost: 100, fromDay: 2, value: 10 },
        { cost: 300, fromDay: 10, value: 20 },
      ],
    },
    {
      id: 'radio',
      group: 'customers',
      name: 'Store radio',
      tiers: [
        { cost: 200, fromDay: 5, value: 10 },
        { cost: 400, fromDay: 13, value: 20 },
      ],
    },
    {
      id: 'signage',
      group: 'customers',
      name: 'Better signage',
      tiers: [
        { cost: 300, fromDay: 7, value: 2 },
        { cost: 600, fromDay: 17, value: 4 },
      ],
    },
    {
      id: 'shakerTuneUp',
      group: 'machines',
      name: 'Shaker tune-up',
      tiers: [
        { cost: 400, fromDay: 9, value: 13 },
        { cost: 700, fromDay: 15, value: 11 },
      ],
    },
    {
      id: 'lidHammer',
      group: 'machines',
      name: 'Lid station hammer',
      tiers: [
        { cost: 300, fromDay: 6, value: 2 },
        { cost: 550, fromDay: 13, value: 1.5 },
      ],
    },
    {
      id: 'autoLidTuneUp',
      group: 'machines',
      name: 'Auto-lid tune-up',
      tiers: [{ cost: 500, fromDay: 14, value: 2 }],
    },
  ] satisfies UpgradeLine[],
  /**
   * Emergency supplier credit (the Pricing spec's starting default), so a campaign can't get
   * stuck: offered in the shop between days when the players can't make any unlocked color from
   * their supplies and can't afford what they'd need to. Taking it adds `kit` to the cart, paid
   * by the supplier (its lines at shop prices, at most `maxAmount` in all; a line the store has
   * no room for is left out). It is repaid automatically from the next sales (`repayPercent` of
   * each sale until it's paid off) with `surchargePercent` on top, rounded once to whole dollars,
   * half up. One credit account. See `credit.ts`.
   *
   * Retuned in 3.7 from the economy simulation: the 3.6 kit (5 cans, 5 Matte, 16 oz White, 8 oz
   * Blue) made only White and Sky Blue in Matte, a third of day 1's orders, and with every sale
   * going to the supplier a team starting broke sold about one can a day for a week. The kit now
   * makes every starting color in both starting sheens, and half of each sale repays it, so the
   * same team serves nearly everyone from day 2.
   */
  credit: {
    maxAmount: 75,
    surchargePercent: 20,
    /** Whole percent of each sale (never tips) that repays the credit while it's owed. */
    repayPercent: 50,
    kit: [
      { product: 'emptyCans', pack: 0, count: 5 },
      // 8.1: resin and powder for the bases (was 3 Matte and 2 Semi-Gloss units).
      { product: 'resin', pack: 0, count: 1 },
      { product: 'powder', pack: 0, count: 1 },
      { product: 'white', pack: 0, count: 1 },
      { product: 'yellow', pack: 0, count: 1 },
      { product: 'blue', pack: 0, count: 1 },
    ] satisfies CreditKitLine[],
  },
  /** Customers (the Customers spec). Times in seconds, speeds in tiles per second. */
  customers: {
    /**
     * Whether customers arrive on the day's schedule (see `days`). Debug spawns work anyway while
     * the store is open.
     */
    arrivals: true,
    /** Most customers in the store at once; arrivals wait while it's full. */
    maxInStore: 6,
    /**
     * Most orders kept in state, counting customers who haven't ordered yet; arrivals wait at the
     * cap. Closed orders are dropped at once. Must not exceed the snapshot limit
     * (`NET_CONFIG.maxOrders`).
     */
    maxOrders: 200,
    /** Walking speed. */
    walkSpeed: 2.5,
    /**
     * Seconds from pressing Interact at the register until the order is revealed. 6.4: cut from
     * 1 s; the press gets a sound and a "thinking" bubble at once, so the wait reads as an answer.
     * 0.35 s (7 ticks) rather than 0.4: the economy targets pass with it (the bots' campaign is
     * chaotic, and at 0.4 one seed loses a third customer on its hard day 21).
     */
    orderSeconds: 0.35,
    /**
     * Cans per order, picked evenly from this range. Progression raises the largest size as
     * multi-can orders unlock (`unlocks[].orderSize`); a larger `max` here (a dev override) wins.
     */
    orderSize: { min: 1, max: 1 },
    /**
     * How often customers pick each unlocked color, by its complexity 1, 2, 3, 4, from day
     * `fromDay` on (rows in day order; before the first row every color is as likely). Weights
     * are relative and whole; a complexity left out weighs 1. See `colorWeight` in `demand.ts`.
     *
     * 5.6: the Days spec's "advanced demand" from day 21. A pair is labour-bound at about 22–23
     * cans a day, so the late game gets harder colors instead of more cans: three- and
     * four-ingredient colors go from about 35% of cans to about 49%, complexity 1 from 22% to
     * 10%. More canisters per can, more Red and Black to stock, higher prices. Measured with the
     * economy simulation: it costs a pair no more customers than even picks (days 21–25: human
     * speed about 2% lost, slow about 35%); days 26–30, with 4-can orders too, are a little
     * harder (human speed about 3.4% lost). Announced on day 21 (the `harderColors` notice).
     */
    colorWeights: [{ fromDay: 21, byComplexity: [1, 2, 3, 3] }] as {
      fromDay: number
      byComplexity: number[]
    }[],
    /**
     * How often each can in an order asks for each amount (7.2), by its ounces (each one of
     * `orderAmountsOunces`; an amount left out weighs 0), from day `fromDay` on (rows in day
     * order; before the first row every can is a full one). Weights are relative and whole. The
     * tutorial's customers always ask for a full can. See `amountWeights` in `demand.ts`.
     *
     * 7.3: from day 3 (days 1–2 are for learning the recipes), 1 in 8 cans asks for less than a
     * full can (28 of 32 full; 1, 1 and 2 of 32 for 1, 2 and 3 oz), all campaign. 7.2 had 1 in 4
     * from day 1, rising to 3 in 8 from day 16. A small can sells for $8 plus its share of the
     * rest of the price (`pricing.canBasePrice`) but takes nearly a full can's work (shaking, lid,
     * hammer, hand-over), and a slow pair spoils more of them (tighter tolerances): with 1 in 4,
     * its third shaker came after days 16–20 over seeds 1–12 (at the old $1,500 shaker). More of
     * them late make a good pair's late days nearly all gold (they pour faster).
     */
    amountWeights: [{ fromDay: 3, byOunces: { 2: 1, 4: 1, 6: 2, 8: 28 } }] as {
      fromDay: number
      byOunces: Record<number, number>
    }[],
    /**
     * Queue patience: from arriving until their order is taken. 5.10: 45 → 50 s, since whoever
     * would take the order is now often in the warehouse fetching a case or a cartridge.
     */
    queuePatienceSeconds: 50,
    /**
     * Production patience by the order's hardest color's complexity 1, 2, 3, 4: the Customers
     * spec's 80/95/110/125 plus 30 s, about the fastest one can can be made and handed over
     * (order to payment). A quick team can then find complexity 2–4 customers still happy and
     * earn the top tip. Checked in 3.7 on the Days spec's quieter days: complexity-1 orders earn
     * it 38% of the time at human speed (77% for quick bots), so it's left as it is. 5.10: +5 s
     * each (from 110/125/140/155): an item now often waits on a trip to the warehouse first.
     * 5.11: +5 s each again (from 115/130/145/160): the eased pour takes a moment longer at the
     * panel, and the slow pair fell just short of its targets. 8.5: +60 s each (from
     * 120/135/150/165): the base station and the base's shake add about 10–15 s to a can's best
     * time (about 40 s now), so only a patience of 160 s or more leaves a customer served at once
     * still happy (three quarters left); at 180 s the human-speed pair is gold on 5–6 of days 1–6
     * again.
     */
    productionPatienceSeconds: [180, 195, 210, 225],
    /**
     * Added to production patience for each can after the first. 5.10: 30 → 40 s, since a
     * bigger order more often needs a case or a cartridge fetched part way through. 5.11: 45 s
     * (eased pouring, as above). 8.5: 55 s (each can has its base to make too).
     */
    extraCanPatienceSeconds: 55,
    /** Production patience varies by up to this many whole seconds either way. */
    patienceVariationSeconds: 5,
    /** Share of patience left at or above which a customer is happy, neutral or impatient. */
    moods: { happy: 0.75, neutral: 0.5, impatient: 0.25 },
    /** How many placeholder looks customers are drawn with. */
    looks: 6,
  },
  /**
   * Business days (the Days spec): a short countdown once both players are ready and the host
   * confirms, the open period (customers arrive only now), after hours (doors closed, customers
   * inside keep waiting, players finish orders and prepare paint for tomorrow), then lights out
   * (production stops; anyone still inside walks out, unserved customers lost) and the results.
   */
  days: {
    /** Seconds counted down before the store opens. */
    countdownSeconds: 3,
    /** Seconds the store is open for arrivals. */
    openSeconds: 240,
    /** Seconds after the doors close until lights out. */
    afterHoursSeconds: 60,
    /** Longest wait at lights out for customers to walk out before the results show. */
    lightsOutSeconds: 6,
    /**
     * Arrivals are spread over this share of the open period, starting `firstArrivalSeconds`
     * in (or `firstArrivalMaxShare` of the spread, if shorter): the first customer comes exactly then, the
     * spread is cut into one equal slot per customer and each of the others comes at a random
     * whole tick in the middle `arrivalJitter` share of their slot (seeded per day). 4.4: the
     * first customer used to come anywhere in the first slot (40 s in on a quiet day 1, which
     * players found boring), and a whole-slot spread left gaps of up to two slots.
     */
    arrivalShare: 0.875,
    firstArrivalSeconds: 3,
    /** The first arrival comes at most this share of the spread in. */
    firstArrivalMaxShare: 0.25,
    arrivalJitter: 0.6,
    /** Most cans a day's schedule holds, whatever the demand table says. */
    maxDayCans: 200,
    /**
     * Demand per day (the Days spec's table, counted in cans): from day `fromDay` on, the day's
     * customers order between `cans.min` and `cans.max` cans in all (picked evenly, seeded per
     * day). How many cans one order may hold comes from the unlocks (`unlocks[].orderSize`).
     * Rows in day order; the first has day 1. 4.7: days 21+ were 20–25, but a human-speed pair
     * makes about 22–23 cans flat out whatever machines it owns past two shakers (it's labour-
     * bound), so the row now tops out at 22. 5.6: so days 21+ get harder instead through harder
     * colors (`customers.colorWeights`, from day 21) and orders of up to 4 cans (from day 26,
     * `unlocks`), at the same volume. 5.4: days 7–9 were 13–15, but pouring by hand takes
     * a pair with one shaker (the second comes at day 7's results) to about 14 cans flat out.
     * 5.10: fetching cases and cartridges from the warehouse (6 cans and 8 oz canisters up front)
     * takes a human-speed pair's bots 20–40% of their time, capping them at about 13–15 cans a day
     * whatever they own (the old 18–22 lost a quarter of the customers). The table was cut to about
     * what a pair makes with the trips: 8–10 on days 1–2 rising to 12–14 from day 21.
     * 6.9: the store upgrades (bought mostly over days 13–28) lift what a human-speed pair with
     * three shakers makes flat out on day 26 from about 17 cans to 20 (a slow pair's 11 to 15), and
     * the extra patience (bench, radio) lifted nearly every late day to gold for human-speed bots;
     * days 21–25 now ask for 15–17 cans and days 26+ for 17–19 (a can or two more, 13–15 and
     * 14–16, still left 8–9 of 10 late days gold).
     * 7.3: days 21–25 16–17 and days 26+ 18–20 (a can more at the bottom of the first and the
     * top of the second): with small cans (quicker to pour) and the cheaper shaker a good pair
     * was gold on 9–10 late days on 5 of 12 seeds; now 4–9 (1 of 12 at 9), losing at most 2 a
     * day.
     * 8.5: every can also takes the base station and the base's shake (8.1), so a pair makes
     * fewer: a human-speed pair with one shaker about 8.5 cans flat out (it was about 10), with
     * three about 15. The rows were cut to about that, 1–2 cans below 7.3's early on and 2–5 late
     * (days 1–2 7–8, 3–4 8–9, 5–6 7–8 with two-can orders, 7–9 8–9, 10–12 9–10, 13–15 10–12,
     * 16–20 10–11, 21–25 12–13, 26+ 14–16), keeping the 7.3 targets: over seeds 1–8 a good pair
     * loses 1.6–5.3% of its customers and is gold on 4–9 of days 21–30.
     */
    demand: [
      { fromDay: 1, cans: { min: 7, max: 8 } },
      { fromDay: 3, cans: { min: 8, max: 9 } },
      { fromDay: 5, cans: { min: 7, max: 8 } },
      { fromDay: 7, cans: { min: 8, max: 9 } },
      { fromDay: 10, cans: { min: 9, max: 10 } },
      { fromDay: 13, cans: { min: 10, max: 12 } },
      { fromDay: 16, cans: { min: 10, max: 11 } },
      { fromDay: 21, cans: { min: 12, max: 13 } },
      { fromDay: 26, cans: { min: 14, max: 16 } },
    ],
  },
  /**
   * The end-of-day results (the Pricing spec's starting defaults, retuned in 4.4). Satisfaction is
   * the average, over every customer of the day, of how satisfied each was when their order
   * completed: fully if they were still happy (at least `customers.moods.happy` of their
   * patience left), else in proportion (lost customers count 0). A day earns the first rating
   * whose share of customers served and satisfaction it reaches (thresholds in whole percent,
   * compared with the exact, unrounded figures); none below.
   *
   * 4.4: satisfaction used to be the share of patience left itself, with gold at 75%. Paint takes
   * at least about 30 s a can (15 s shaking) out of 110 s for the simplest colors, so even bots
   * serving everyone at once averaged about 74% (customers served at best with about 77% left),
   * and players who served everyone on an easy day got bronze (below 60%). Now a customer served
   * while still happy counts fully. Tuned with the economy simulation's bots: human-speed play
   * (0.8 s reactions) earns gold on most of days 1–6 (about 85–99%), slow play (1.5 s
   * reactions, about 67–88%) mostly silver.
   */
  results: {
    ratings: [
      { medal: 'gold', minServedPercent: 100, minSatisfactionPercent: 85 },
      { medal: 'silver', minServedPercent: 80, minSatisfactionPercent: 65 },
      { medal: 'bronze', minServedPercent: 60, minSatisfactionPercent: 0 },
    ] as {
      medal: 'gold' | 'silver' | 'bronze'
      minServedPercent: number
      minSatisfactionPercent: number
    }[],
  },
  /**
   * The scripted tutorial (5.5, see `tutorial.ts`): White only, in two sheens, then one order
   * that mixes White and Yellow. Its customers never run out of patience and the clock doesn't
   * run, so nothing hurries the players.
   */
  tutorial: {
    /** Seconds each player walks for the move step to count. */
    moveSeconds: 1,
    /** What the tutorial starts with unlocked (ingredient ids, sheen ids, color codes). */
    ingredients: ['white'] as IngredientId[],
    sheens: ['matte', 'semiGloss'] as SheenId[],
    colors: ['WHT-01'],
    /** The first customer's order (taken, made and delivered in the first steps). */
    firstOrder: { color: 'WHT-01', sheen: 'matte' as SheenId },
    /**
     * Empty cans at the can supply when the tutorial starts (5.10): few, so the case step has a
     * supply to refill (the rest wait in the warehouse).
     */
    frontCans: 2,
    /**
     * 8.5: scoops in the base station's powder hopper when the tutorial starts: three Matte bases'
     * (4 each), so an overpoured first can can be emptied at the mixer (which pours its base away
     * too) and its base made again before the bag step teaches topping it up, but short of a full
     * hopper (`front.powderScoops`), so that step has one to top up. The Semi-Gloss base comes after
     * the bag step.
     */
    frontPowder: 12,
    /** A finished can left on the front counter for the storage step (a customer's leftover). */
    leftover: { color: 'WHT-01', sheen: 'semiGloss' as SheenId },
    /** The color-mixing step: what it unlocks, and the order its customer places. */
    mixIngredient: 'yellow' as IngredientId,
    mixOrder: { color: 'YLW-02', sheen: 'semiGloss' as SheenId },
  },
  /** Developer switches. Never on in a release. */
  debug: {
    /** The day a new game starts on (dev builds set it with `&day=N`). */
    startDay: 1,
    /**
     * New games start with no cash and no supplies (dev builds set it with `&broke`), to try the
     * emergency supplier credit.
     */
    startBroke: false,
    /** New games start with every ingredient, sheen and color unlocked. */
    unlockEverything: false,
    /**
     * Shows a "Restock" button that refills the shared supplies to at least the starting amounts
     * in the solo screen and for the host (free; normal play buys supplies between days). Always
     * shown in `vite dev`.
     */
    restock: false,
    /**
     * Shows a "Spawn customer" button (solo screen and host) that brings a customer in at once,
     * if there's room. Always shown in `vite dev`.
     */
    spawnCustomer: false,
    /**
     * Keeps this many customers in the store while it's open, past `customers.maxInStore`
     * (`stressArrival` in `customers.ts`; dev builds set it with `&stress=N`), to measure the
     * frame rate with a crowded store. 0 (off) in every release.
     */
    stressCustomers: 0,
    /** The most `stressCustomers` may be (within the snapshot limit, `NET_CONFIG.maxCustomers`). */
    maxStressCustomers: 60,
  },
}

type DeepReadonly<T> = { readonly [K in keyof T]: DeepReadonly<T[K]> }

/** Shape of the game config. Read-only so rules code can't change balance at runtime. */
export type Config = DeepReadonly<typeof values>

export const CONFIG: Config = values

/** Length of one fixed simulation step, in milliseconds. */
export function tickDurationMs(config: Config = CONFIG): number {
  return 1000 / config.tickRate
}

/** Number of simulation ticks between two snapshots sent to the guest. */
export function ticksPerSnapshot(config: Config = CONFIG): number {
  return config.tickRate / config.snapshotRate
}

/** Distance a player walks along one axis per tick, in position units (a whole number). */
export function movePerTick(config: Config = CONFIG): number {
  return Math.round((config.movementSpeed * config.positionScale) / config.tickRate)
}

/**
 * Per-axis distance per tick when walking diagonally, so diagonals are no faster than straight
 * lines (rounded to a whole number of position units).
 */
export function diagonalMovePerTick(config: Config = CONFIG): number {
  return Math.round(movePerTick(config) * Math.SQRT1_2)
}

/** Ticks a started disposal stays open for its confirming interact. */
export function disposalConfirmTicks(config: Config = CONFIG): number {
  return Math.max(1, Math.round(config.disposalConfirmSeconds * config.tickRate))
}

/**
 * Hundredths of an ounce a mixer pours each tick while a key is held, at `ouncesPerSecond` (at
 * least 1).
 */
export function pourUnitsPerTick(
  config: Config = CONFIG,
  ouncesPerSecond: number = config.mixing.pourOuncesPerSecond
): number {
  return Math.max(1, Math.round((ouncesPerSecond * OUNCE_UNITS) / config.tickRate))
}

/**
 * A mixer's flow (5.11, `PourFlow.level`) is kept in whole thousandths of its full rate: this is
 * the full rate.
 */
export const POUR_FLOW_FULL = 1000

/** How a mixer's flow eases (5.11), in thousandths of the full rate (`POUR_FLOW_FULL`). */
export interface PourEase {
  /** The flow on the first tick a canister's key is held. */
  start: number
  /** Added each further tick the key is held, up to the full rate. */
  up: number
  /** Taken off each tick after the key is let go, down to a stop. */
  down: number
}

/** The mixer's flow steps from `mixing.pourStartPercent`, `pourEaseInSeconds` and `pourEaseOutSeconds`. */
export function pourEase(config: Config = CONFIG): PourEase {
  const { pourStartPercent, pourEaseInSeconds, pourEaseOutSeconds } = config.mixing
  const inTicks = Math.round(pourEaseInSeconds * config.tickRate)
  const outTicks = Math.round(pourEaseOutSeconds * config.tickRate)
  // No ease-in: full rate from the first tick (and `up` never matters).
  const start =
    inTicks > 0
      ? Math.min(POUR_FLOW_FULL, Math.max(1, Math.round((pourStartPercent * POUR_FLOW_FULL) / 100)))
      : POUR_FLOW_FULL
  return {
    start,
    // Full rate on the `inTicks`-th tick after the first.
    up: Math.max(1, Math.ceil((POUR_FLOW_FULL - start) / Math.max(1, inTicks))),
    // Down to zero by the `outTicks`-th tick after letting go: paint still goes in on the ticks
    // before it.
    down: outTicks > 0 ? Math.ceil(POUR_FLOW_FULL / outTicks) : POUR_FLOW_FULL,
  }
}

/**
 * Hundredths of an ounce a mixer pouring `rate` a tick at full flow pours in a tick at `level`
 * thousandths of it (at least 1 while it flows at all).
 */
export function flowUnits(rate: number, level: number): number {
  return level > 0 ? Math.max(1, Math.round((rate * level) / POUR_FLOW_FULL)) : 0
}

/** Ticks of hammering that seal a loose lid (at least 1). */
export function hammerTicks(config: Config = CONFIG): number {
  return Math.max(1, Math.round(config.hammerSeconds * config.tickRate))
}

/** Ticks a can spends in the shaker (at least 1). */
export function shakeTicks(config: Config = CONFIG): number {
  return Math.max(1, Math.round(config.shakeSeconds * config.tickRate))
}

/** Ticks an open base spends in a standard shaker to mix it (8.1, at least 1). */
export function baseShakeTicks(config: Config = CONFIG): number {
  return Math.max(1, Math.round(config.baseShakeSeconds * config.tickRate))
}

/** Ticks for a duration in seconds (at least 1). */
export function secondsToTicks(seconds: number, config: Config = CONFIG): number {
  return Math.max(1, Math.round(seconds * config.tickRate))
}

/** Distance a customer walks per tick, in position units (a whole number, at least 1). */
export function customerStepPerTick(config: Config = CONFIG): number {
  return Math.max(
    1,
    Math.round((config.customers.walkSpeed * config.positionScale) / config.tickRate)
  )
}
