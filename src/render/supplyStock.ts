import {
  CONFIG,
  canistersOf,
  canisterUnits,
  frontLimit,
  shelfProducts,
  stockUnits,
  type Config,
  type FrontStock,
  type GameState,
  type IngredientDefinition,
  type IngredientId,
  type ProductId,
  type SheenId,
  type Station,
  type Stock,
  type Unlocks,
  upgradedConfig,
} from '@/src/sim'
import {
  ART_HEIGHTS,
  CARTRIDGE_RACK,
  MIXER_RACK,
  WAREHOUSE_SHELF,
  baseTankSpots,
  mixerCanisterSpots,
} from './artHeights'
import { BASE_CAPS, type BaseIngredientId } from './baseLook'
import { PALETTE } from './palette'

/*
 * Supplies you can see (6.5, from the user: "visualize how low you are on supplies, ideally it
 * shows you 6 cans if you have 6 cans etc."): what stands on each supply station, worked out from
 * sim state alone (so both screens draw the same, and it's tested without PixiJS); drawn by
 * `supplyArt.ts` / `supplyStockViews.ts`.
 *
 * - The can supply: one spot per can it can hold on its crate, an empty can on as many as it
 *   holds (the front ones first, so a low supply still shows them); the rest are bare spots.
 * - The base station (8.2): its water tank (always full: water is free), resin canister and
 *   matting powder hopper in a row along its back (`BASE_RACK`), the same size and evenly spread,
 *   each filled to its level: the station's own resin and powder (8.4) against what they hold.
 * - Each mixer: a canister per unlocked ingredient in a row along the back of its top, all the
 *   same size and evenly spread (`MIXER_RACK`), each filled to its level in the ingredient's
 *   colour under a cap in that colour. The fill says it all (playtest: no warning colours).
 * - The warehouse shelves: a case (or cartridge) per case's worth of stock (rounded up, so any
 *   stock shows at least one, and none shows none), up to the shelf's room, less the cases players
 *   are carrying. Cases fill the lower level first. A shelf with several products (ingredients;
 *   8.4: the base shelf's resin cartridges and powder bags) gives each the same number of spots
 *   of its own.
 *
 * Positions are in tiles from the station's north corner (`u` east, `v` south) with `z` the
 * height they stand at in world pixels, like the station art's.
 */

/** One spot a can, tub, case or cartridge stands on, filled or bare. */
export interface StockSpot {
  product: ProductId
  u: number
  v: number
  z: number
  /** Shelf level (0 the lower; supplies and mixers 0). */
  level: number
  filled: boolean
  /** Band or cap colour. */
  color: number
}

/** A mixer canister on its mixer's rack. */
export interface CanisterTube {
  ingredient: IngredientId
  /** Its centre, in tiles from the station's north corner. */
  u: number
  v: number
  /** Radius in tiles (the same for every canister). */
  r: number
  /** 0 (empty) to 1 (full). */
  fraction: number
  swatch: number
  symbol: IngredientDefinition['symbol']
}

/** A container on the base station (8.2): water, resin or the powder hopper. */
export interface BaseTank {
  id: BaseIngredientId
  /** Its centre, in tiles from the station's north corner. */
  u: number
  v: number
  /** 0 (empty) to 1 (full). */
  fraction: number
}

export type StockKind =
  'canSupply' | 'baseStation' | 'mixer' | 'canCases' | 'cartridgeRack' | 'baseShelf'

export interface StationStock {
  stationId: string
  kind: StockKind
  width: number
  height: number
  /** Spots in drawing order (lower level first, then back to front). */
  spots: StockSpot[]
  /** A mixer's canisters, back to front (empty for the rest). */
  tubes: CanisterTube[]
  /** The base station's containers, in panel order (empty for the rest). */
  tanks: BaseTank[]
  /** Radius (tiles) of a can, tub or cartridge here; a case's half size along the shelf. */
  size: number
  /** Changes whenever anything drawn changes (what's drawn is redrawn only then). */
  key: string
  /** The same, but for how full its canisters and containers are: they drain with every pour. */
  solidKey: string
}

/** Colour of each sheen's band on its tubs and cases (render only). */
export const SHEEN_BANDS: Record<SheenId, number> = {
  matte: PALETTE.metalDark,
  semiGloss: PALETTE.orange,
  eggshell: PALETTE.teal,
  satin: PALETTE.pigments[5],
  highGloss: PALETTE.pigments[2],
}

/** Inset of a supply crate's top from its tile's edges. */
const CRATE_INSET = 0.08
/** How much of a grid cell a can or tub fills across. */
const CELL_FILL = 0.84
/** Resin cartridges (or powder bags) side by side on each level of the base shelf (8.4). */
const BASE_SHELF_PER_LEVEL = 2
/** Cartridges per ingredient in the rack: two along the shelf, two deep. */
const RACK_CLUSTER = [
  { along: -0.12, across: 0.13 },
  { along: 0.12, across: 0.13 },
  { along: -0.12, across: -0.13 },
  { along: 0.12, across: -0.13 },
] as const

const byDepth = (a: StockSpot, b: StockSpot) => a.level - b.level || a.u + a.v - (b.u + b.v)

/**
 * `count` of `room` spots on a crate top, in a grid (two rows from four, three from seven, at most
 * three), filled front first; returned back to front.
 */
export function crateGrid(
  room: number,
  count: number
): { spots: { u: number; v: number; filled: boolean }[]; radius: number } {
  if (room <= 0) return { spots: [], radius: 0 }
  const rows = Math.min(3, Math.ceil(room / 3))
  const cols = Math.ceil(room / rows)
  const span = 1 - 2 * CRATE_INSET
  const cells: { u: number; v: number }[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols && cells.length < room; c++) {
      cells.push({
        u: CRATE_INSET + ((c + 0.5) * span) / cols,
        v: CRATE_INSET + ((r + 0.5) * span) / rows,
      })
    }
  }
  return {
    spots: filledFrontFirst(cells, count),
    radius: (Math.min(span / cols, span / rows) / 2) * CELL_FILL,
  }
}

/** `cells` with the `count` frontmost filled, sorted back to front. */
function filledFrontFirst<T extends { u: number; v: number }>(
  cells: readonly T[],
  count: number
): (T & { filled: boolean })[] {
  const front = [...cells].sort((a, b) => b.u + b.v - (a.u + a.v))
  const filled = new Set(front.slice(0, Math.max(0, count)))
  return [...cells]
    .map((c) => ({ ...c, filled: filled.has(c) }))
    .sort((a, b) => a.u + a.v - (b.u + b.v))
}

function canSupplyStock(station: Station, front: FrontStock, config: Config): StationStock {
  const { spots, radius } = crateGrid(config.front.emptyCans, front.emptyCans)
  return finish(
    station,
    'canSupply',
    radius,
    [],
    spots.map((s): StockSpot => ({
      ...s,
      product: 'emptyCans',
      z: ART_HEIGHTS.supplyCrate,
      level: 0,
      color: PALETTE.teal,
    }))
  )
}

/**
 * The base station (8.2): water always full, resin and powder at their share of what the
 * station's canister and hopper hold (8.4, see the module comment).
 */
function baseStationStock(station: Station, front: FrontStock, config: Config): StationStock {
  const share = (amount: number, of: number) => (of > 0 ? Math.max(0, Math.min(1, amount / of)) : 0)
  const fractions: Record<BaseIngredientId, number> = {
    water: 1,
    resin: share(front.resin, frontLimit('resin', config)),
    powder: share(front.powder, frontLimit('powder', config)),
  }
  const spots = baseTankSpots(station.width, station.height, station.facing)
  const tanks = (['water', 'resin', 'powder'] as const).map((id, i) => ({
    id,
    ...spots[i],
    fraction: fractions[id],
  }))
  return finish(station, 'baseStation', 0, [], [], tanks)
}

function mixerStock(
  station: Station,
  front: FrontStock,
  unlocks: Unlocks,
  config: Config
): StationStock {
  const ounces = canistersOf(front, station.id)
  const full = canisterUnits(config)
  const shown = config.ingredients.filter((i) => unlocks.ingredients.includes(i.id))
  const spots = mixerCanisterSpots(shown.length, station.width, station.height)
  const tubes: CanisterTube[] = shown.map((ingredient, i) => ({
    ingredient: ingredient.id,
    u: spots[i].u,
    v: spots[i].v,
    r: MIXER_RACK.radius,
    fraction: full > 0 ? Math.max(0, Math.min(1, ounces[ingredient.id] / full)) : 0,
    swatch: ingredient.swatch,
    symbol: ingredient.symbol,
  }))
  tubes.sort((a, b) => a.u + a.v - (b.u + b.v))
  return finish(station, 'mixer', MIXER_RACK.radius, tubes, [])
}

/**
 * How many cases (or cartridges, or bags) of `product` the warehouse's stock makes, rounded up: a
 * case or bag is what fills its front supply (`frontLimit`), a cartridge a whole canister.
 */
export function casesInStock(
  stock: Readonly<Stock>,
  product: ProductId,
  config: Config = CONFIG
): number {
  // In stock units (hundredths of an ounce for liquids), like `frontLimit`.
  return Math.ceil(stockUnits(stock, product) / Math.max(1, frontLimit(product, config)))
}

/** Tiles along a shelf's long side, and where along/across put a point in it. */
function shelfAxes(station: Station) {
  const wide = station.width >= station.height
  const along = wide ? station.width : station.height
  const across = wide ? station.height : station.width
  const at = (a: number, c: number) => (wide ? { u: a, v: c } : { u: c, v: a })
  return { along, across, at }
}

/** The spot for a case on a shelf level, with its product's colour. */
function caseSpot(
  cell: { u: number; v: number; level: number },
  product: ProductId,
  filled: boolean
): StockSpot {
  return {
    ...cell,
    product,
    z: WAREHOUSE_SHELF.boards[cell.level] + WAREHOUSE_SHELF.board,
    filled,
    color: PALETTE.teal,
  }
}

/** The can case shelf: a case per tile on each level, lower level first. */
function canShelfStock(station: Station, cases: number): StationStock {
  const { along, across, at } = shelfAxes(station)
  const spots: StockSpot[] = []
  WAREHOUSE_SHELF.boards.forEach((_, level) => {
    for (let c = 0; c < across; c++) {
      for (let a = 0; a < along; a++) {
        spots.push(caseSpot({ ...at(a + 0.5, c + 0.5), level }, 'emptyCans', spots.length < cases))
      }
    }
  })
  return finish(station, 'canCases', 0.38, [], spots.sort(byDepth))
}

/** The cartridge rack: each ingredient's place (as the art had them), up to four cartridges. */
function rackStock(
  station: Station,
  cases: ReadonlyMap<ProductId, number>,
  unlocks: Unlocks,
  config: Config
): StationStock {
  const { along, across, at } = shelfAxes(station)
  const perRow = Math.ceil(config.ingredients.length / CARTRIDGE_RACK.boards.length)
  const spots: StockSpot[] = []
  config.ingredients.forEach((ingredient, i) => {
    if (!unlocks.ingredients.includes(ingredient.id)) return
    const level = Math.floor(i / perRow)
    const t = (((i % perRow) + 0.5) / perRow) * along
    const cells = RACK_CLUSTER.map((o) => at(t + o.along, across / 2 + o.across))
    filledFrontFirst(cells, cases.get(ingredient.id) ?? 0).forEach((cell) =>
      spots.push({
        ...cell,
        product: ingredient.id,
        level,
        z: CARTRIDGE_RACK.boards[level] + CARTRIDGE_RACK.board,
        color: ingredient.swatch,
      })
    )
  })
  return finish(station, 'cartridgeRack', 0.075, [], spots.sort(byDepth))
}

/**
 * The base shelf (8.4): resin cartridges along its first tile and bags of matting powder along
 * its second, two of each per level, lower level first (four of each at most).
 */
function baseShelfStock(station: Station, cases: ReadonlyMap<ProductId, number>): StationStock {
  const { along, across, at } = shelfAxes(station)
  const products = ['resin', 'powder'] as const
  const column = along / products.length
  const spots: StockSpot[] = []
  products.forEach((product, i) => {
    const count = cases.get(product) ?? 0
    let k = 0
    WAREHOUSE_SHELF.boards.forEach((_, level) => {
      for (let j = 0; j < BASE_SHELF_PER_LEVEL; j++) {
        const a = i * column + ((j + 0.5) * column) / BASE_SHELF_PER_LEVEL
        spots.push({
          ...at(a, across / 2),
          product,
          level,
          z: WAREHOUSE_SHELF.boards[level] + WAREHOUSE_SHELF.board,
          filled: k++ < count,
          color: BASE_CAPS[product],
        })
      }
    })
  })
  const half = Math.min(0.2, (column / BASE_SHELF_PER_LEVEL / 2) * 0.8)
  return finish(station, 'baseShelf', half, [], spots.sort(byDepth))
}

function finish(
  station: Station,
  kind: StockKind,
  size: number,
  tubes: CanisterTube[],
  spots: StockSpot[],
  tanks: BaseTank[] = []
): StationStock {
  const solidKey = [
    kind,
    station.width,
    station.height,
    spots.map((s) => `${s.product}${s.filled ? 1 : 0}`).join(),
    tubes.map((t) => t.ingredient).join(),
    tanks.map((t) => t.id).join(),
    station.facing,
  ].join('/')
  const key = [solidKey, ...[...tubes, ...tanks].map((t) => t.fraction.toFixed(3))].join('/')
  return {
    stationId: station.id,
    kind,
    width: station.width,
    height: station.height,
    spots,
    tubes,
    tanks,
    size,
    key,
    solidKey,
  }
}

/**
 * What stands on every supply station of `state` (see the module comment), in layout order. A case
 * or cartridge in a player's hands still counts in the warehouse's stock until it's unloaded
 * (`restocking.ts`), so here it's taken off its shelf: one case per player carrying one.
 */
export function supplyStock(
  state: Pick<GameState, 'layout' | 'front' | 'stock' | 'unlocks' | 'players' | 'upgrades'>,
  base: Config = CONFIG
): StationStock[] {
  // 6.9: the front's limits as the store's upgrades make them (8 or 10 cans on the can supply).
  const config = upgradedConfig(base, state.upgrades)
  const { layout, front, stock, unlocks } = state
  const carried = new Map<ProductId, number>()
  for (const player of state.players) {
    if (player.carrying) carried.set(player.carrying, (carried.get(player.carrying) ?? 0) + 1)
  }
  // Each warehouse product's cases, used up by its shelves in layout order (one of each today).
  const left = new Map<ProductId, number>()
  const take = (type: 'canCases' | 'cartridgeRack' | 'baseShelf', station: Station) => {
    const products = shelfProducts(type, unlocks)
    for (const p of products) {
      if (!left.has(p))
        left.set(p, Math.max(0, casesInStock(stock, p, config) - (carried.get(p) ?? 0)))
    }
    const cases = new Map(products.map((p) => [p, left.get(p) ?? 0]))
    const result =
      type === 'cartridgeRack'
        ? rackStock(station, cases, unlocks, config)
        : type === 'baseShelf'
          ? baseShelfStock(station, cases)
          : canShelfStock(station, cases.get('emptyCans') ?? 0)
    for (const p of products) {
      const shown = result.spots.filter((s) => s.product === p && s.filled).length
      left.set(p, Math.max(0, (left.get(p) ?? 0) - shown))
    }
    return result
  }
  const result: StationStock[] = []
  for (const station of layout.stations) {
    switch (station.type) {
      case 'canSupply':
        result.push(canSupplyStock(station, front, config))
        break
      case 'baseStation':
        result.push(baseStationStock(station, front, config))
        break
      case 'mixer':
        result.push(mixerStock(station, front, unlocks, config))
        break
      case 'canCases':
      case 'cartridgeRack':
      case 'baseShelf':
        result.push(take(station.type, station))
        break
    }
  }
  return result
}

/** How many of `stock`'s spots are filled (of `product`, if given): what's drawn. */
export function drawnCount(stock: Readonly<StationStock>, product?: ProductId): number {
  return stock.spots.filter((s) => s.filled && (product === undefined || s.product === product))
    .length
}
