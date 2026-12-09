import {
  CONFIG,
  canistersOf,
  canisterUnits,
  frontLimit,
  isCartridge,
  stockAmount,
  shelfProducts,
  toUnits,
  type Config,
  type FrontStock,
  type GameState,
  type IngredientDefinition,
  type IngredientId,
  type ProductId,
  type SheenId,
  type Station,
  type Stock,
  type StoreLayout,
  type Unlocks,
  upgradedConfig,
} from '@/src/sim'
import { ART_HEIGHTS, CARTRIDGE_RACK, MIXER_CANISTERS, WAREHOUSE_SHELF } from './artHeights'
import { PALETTE } from './palette'
import type { SupplyLevel } from './supplyLabels'

/*
 * Supplies you can see (6.5, from the user: "visualize how low you are on supplies, ideally it
 * shows you 6 cans if you have 6 cans etc."): what stands on each supply station, worked out from
 * sim state alone (so both screens draw the same, and it's tested without PixiJS); drawn by
 * `supplyArt.ts` / `supplyStockViews.ts`.
 *
 * - The can supply: one spot per can it can hold on its crate, an empty can on as many as it
 *   holds (the front ones first, so a low supply still shows them); the rest are bare spots.
 * - The sheen supply: a row per unlocked sheen, one tub per unit it holds, banded in the sheen's
 *   colour.
 * - Each mixer: a clear tube per unlocked ingredient's canister on top, filled to its level in the
 *   ingredient's colour; low and empty ones are marked.
 * - The warehouse shelves: a case (or cartridge) per case's worth of stock (rounded up, so any
 *   stock shows at least one, and none shows none), up to the shelf's room, less the cases players
 *   are carrying. Cases fill the lower level first. A shelf with several products (sheens,
 *   ingredients) gives each the same number of spots of its own.
 *
 * Positions are in tiles from the station's north corner (`u` east, `v` south) with `z` the
 * height they stand at in world pixels, like the placeholder art's.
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

/** A mixer canister on top of its mixer. */
export interface CanisterTube {
  ingredient: IngredientId
  u: number
  v: number
  /** Height of the tube in world pixels, above the mixer's top. */
  h: number
  /** 0 (empty) to 1 (full). */
  fraction: number
  level: SupplyLevel
  swatch: number
  symbol: IngredientDefinition['symbol']
}

export type StockKind =
  'canSupply' | 'sheenSupply' | 'mixer' | 'canCases' | 'sheenCases' | 'cartridgeRack'

export interface StationStock {
  stationId: string
  kind: StockKind
  width: number
  height: number
  /** Spots in drawing order (lower level first, then back to front). */
  spots: StockSpot[]
  /** A mixer's canisters, back to front (empty for the rest). */
  tubes: CanisterTube[]
  /** Radius (tiles) of a can, tub or cartridge here; a case's half size along the shelf. */
  size: number
  /** Changes whenever anything drawn changes (what's drawn is redrawn only then). */
  key: string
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
/** Radius of a mixer canister tube, in tiles. */
const TUBE_RADIUS = 0.11
/** Sheen cases that fit along one tile of a shelf level. */
const SHEEN_CASES_PER_TILE = 2
/** Cartridges per ingredient in the rack: two along the shelf, two deep. */
const RACK_CLUSTER = [
  { along: -0.12, across: 0.13 },
  { along: 0.12, across: 0.13 },
  { along: -0.12, across: -0.13 },
  { along: 0.12, across: -0.13 },
] as const

function levelOf(amount: number, low: number): SupplyLevel {
  return amount <= 0 ? 'out' : amount <= low ? 'low' : 'ok'
}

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
    spots.map((s) => ({
      ...s,
      product: 'emptyCans' as ProductId,
      z: ART_HEIGHTS.supplyCrate,
      level: 0,
      color: PALETTE.teal,
    }))
  )
}

function sheenSupplyStock(
  station: Station,
  front: FrontStock,
  unlocks: Unlocks,
  config: Config
): StationStock {
  const sheens = shelfProducts('sheenCases', unlocks) as SheenId[]
  const room = config.front.sheenUnits
  const span = 1 - 2 * CRATE_INSET
  const rows = Math.max(1, sheens.length)
  const radius = (Math.min(span / Math.max(1, room), span / rows) / 2) * CELL_FILL
  const spots: StockSpot[] = sheens.flatMap((sheen, r) => {
    const cells = Array.from({ length: room }, (_, c) => ({
      u: CRATE_INSET + ((c + 0.5) * span) / room,
      v: CRATE_INSET + ((r + 0.5) * span) / rows,
    }))
    return filledFrontFirst(cells, front.sheens[sheen]).map((s) => ({
      ...s,
      product: sheen,
      z: ART_HEIGHTS.supplyCrate,
      level: 0,
      color: SHEEN_BANDS[sheen],
    }))
  })
  return finish(station, 'sheenSupply', radius, [], spots)
}

function mixerStock(
  station: Station,
  front: FrontStock,
  unlocks: Unlocks,
  config: Config
): StationStock {
  const ounces = canistersOf(front, station.id)
  const full = canisterUnits(config)
  const low = toUnits(config.front.low.canisterOunces)
  const tubes: CanisterTube[] = []
  config.ingredients.forEach((ingredient, i) => {
    if (!unlocks.ingredients.includes(ingredient.id)) return
    const spot = MIXER_CANISTERS[i % MIXER_CANISTERS.length]
    const amount = ounces[ingredient.id]
    tubes.push({
      ingredient: ingredient.id,
      u: spot.u,
      v: spot.v,
      h: spot.h,
      fraction: full > 0 ? Math.max(0, Math.min(1, amount / full)) : 0,
      level: levelOf(amount, low),
      swatch: ingredient.swatch,
      symbol: ingredient.symbol,
    })
  })
  tubes.sort((a, b) => a.u + a.v - (b.u + b.v))
  return finish(station, 'mixer', TUBE_RADIUS, tubes, [])
}

/**
 * How many cases (or cartridges) of `product` the warehouse's stock makes, rounded up: a case is
 * what fills its front supply (`frontLimit`), a cartridge a whole canister.
 */
export function casesInStock(
  stock: Readonly<Stock>,
  product: ProductId,
  config: Config = CONFIG
): number {
  // Ingredients in hundredths of an ounce, like `frontLimit`'s canister.
  const amount = isCartridge(product) ? stock.ounces[product] : stockAmount(stock, product)
  return Math.ceil(amount / Math.max(1, frontLimit(product, config)))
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
    color: product === 'emptyCans' ? PALETTE.teal : SHEEN_BANDS[product as SheenId],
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

/**
 * The sheen case shelf: a column per unlocked sheen, all the same width, with the same number of
 * spots on each level (two while two columns share a tile, else one), lower level first, so every
 * sheen gets the same share and shows running low the same way.
 */
function sheenShelfStock(
  station: Station,
  cases: ReadonlyMap<ProductId, number>,
  sheens: readonly ProductId[]
): StationStock {
  const { along, across, at } = shelfAxes(station)
  const n = Math.max(1, sheens.length)
  const column = along / n
  const perLevel = Math.max(1, Math.floor((along * SHEEN_CASES_PER_TILE) / n))
  const spots: StockSpot[] = []
  sheens.forEach((sheen, i) => {
    const count = cases.get(sheen) ?? 0
    let k = 0
    WAREHOUSE_SHELF.boards.forEach((_, level) => {
      for (let j = 0; j < perLevel; j++) {
        const a = i * column + ((j + 0.5) * column) / perLevel
        spots.push(caseSpot({ ...at(a, across / 2), level }, sheen, k++ < count))
      }
    })
  })
  const half = Math.min(0.2, (column / perLevel / 2) * 0.88)
  return finish(station, 'sheenCases', half, [], spots.sort(byDepth))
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

function finish(
  station: Station,
  kind: StockKind,
  size: number,
  tubes: CanisterTube[],
  spots: StockSpot[]
): StationStock {
  const key = [
    kind,
    station.width,
    station.height,
    spots.map((s) => `${s.product}${s.filled ? 1 : 0}`).join(),
    tubes.map((t) => `${t.ingredient}${t.fraction.toFixed(3)}${t.level}`).join(),
  ].join('/')
  return {
    stationId: station.id,
    kind,
    width: station.width,
    height: station.height,
    spots,
    tubes,
    size,
    key,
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
  const take = (type: 'canCases' | 'sheenCases' | 'cartridgeRack', station: Station) => {
    const products = shelfProducts(type, unlocks)
    for (const p of products) {
      if (!left.has(p))
        left.set(p, Math.max(0, casesInStock(stock, p, config) - (carried.get(p) ?? 0)))
    }
    const cases = new Map(products.map((p) => [p, left.get(p) ?? 0]))
    const result =
      type === 'cartridgeRack'
        ? rackStock(station, cases, unlocks, config)
        : type === 'canCases'
          ? canShelfStock(station, cases.get('emptyCans') ?? 0)
          : sheenShelfStock(station, cases, products)
    for (const p of products) {
      const shown = result.spots.filter((s) => s.product === p && s.filled).length
      left.set(p, Math.max(0, (left.get(p) ?? 0) - shown))
    }
    return result
  }
  const result: StationStock[] = []
  for (const station of (layout as StoreLayout).stations) {
    switch (station.type) {
      case 'canSupply':
        result.push(canSupplyStock(station, front, config))
        break
      case 'sheenSupply':
        result.push(sheenSupplyStock(station, front, unlocks, config))
        break
      case 'mixer':
        result.push(mixerStock(station, front, unlocks, config))
        break
      case 'canCases':
      case 'sheenCases':
      case 'cartridgeRack':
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
