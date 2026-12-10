import { GRID_STEPS, tileKey } from './grid'
import { MACHINE_KINDS } from './machineKinds'
import { canInSlot, shakingDone } from './cans'
import {
  CONFIG,
  pourUnitsPerTick,
  secondsToTicks,
  type CatalogColor,
  type Config,
  type MachineSpec,
  type MachineSpot,
  type ShelfUnit,
} from './config'
import { expansionRows, expansionsOwned } from './expansions'
import { log } from './log'
import { canistersOf } from './restocking'
import {
  amountParts,
  canStillBecome,
  colorByCode,
  matchCan,
  matchMix,
  recipeUnits,
  sellsAs,
  totalOunces,
} from './paint'
import { assignedItemKeys, matchItemsToCans } from './orders'
import {
  TILE_LEGEND,
  footprintTiles,
  interactionTiles,
  isSolidTile,
  reachableTiles,
  tileAt,
  tilesAlongSide,
} from './store'
import type {
  Can,
  Direction,
  GameState,
  MachineKind,
  OrderItem,
  Station,
  StationType,
  StoreLayout,
  TilePoint,
  Unlocks,
} from './types'

/*
 * Equipment (the Warehouse spec): the machines the store owns and buys.
 *
 * Machines. A machine is a station with a `machine` kind. Its `type` says what it does, so every
 * rule written for mixers, lid stations and shakers works for each of them, however many there
 * are; its kind says how (`CONFIG.machines`):
 *
 * - shakers: a standard shaker takes 15 s a can, an express shaker 10 s, and a dual shaker holds
 *   two cans, each on its own 15 s cycle;
 * - mixers: an advanced mixer pours half as fast again (3 oz a second instead of 2) while a
 *   canister's key is held; the pouring is still done by hand at the mixer panel;
 * - lid stations: an auto-lid hammer lids and seals a can on its own in 3 s; it holds one can,
 *   which nobody can take out until it's sealed, and then either player takes it.
 *
 * Progress on a can is always counted in the standard machine's ticks (`hammerTicks`,
 * `shakeTicks` in config), so a can's contents mean the same whatever machine it went through. A
 * machine with a different time moves that progress on at its own rate, worked out from the
 * game's tick (`progressStep`): an express shaker adds 1 or 2 ticks of shaking a tick, 300 in
 * exactly 200 ticks; an auto-lid hammer adds 50 ticks of hammering in 60 (give or take a tick).
 *
 * Buying. Machines are sold in the shop's equipment tab through the shared cart (product
 * `machine`, its `pack` the kind's index in `MACHINE_KINDS`; see `purchasing.ts`), charged once
 * as equipment, and built when the host confirms the cart. The standard machines are sold from
 * the start and the advanced ones once unlocked (`CONFIG.unlocks`, the automation rule).
 *
 * Placing. A bought machine goes to the first spot of the open equipment area behind the front
 * desk (the layout's `equipment` tiles) where it fits: the area's preferred spots first
 * (`CONFIG.equipmentArea.spots`), then any tile and working side; buying one is refused when none
 * is left. Between days the players move and turn any machine, the starting ones too, and
 * everything else inside but the desk (6.8, `arrange.ts`). Wherever a station goes, it must stand
 * on free staff floor, be worked from open employee floor no other station is worked from, and
 * leave every station, the employee opening and every door reachable, with every shelf upgrade
 * built (`placementProblem`). A save keeps each bought machine's place
 * (`placedMachines`) and builds them there again (`withPlacedMachines`).
 *
 * States. Every machine slot has a state players can read (`machineStatuses`, the UI spec's
 * indicators): available, occupied, processing, complete, missing ingredients or invalid.
 */

export { MACHINE_KINDS }

/** Id prefixes for machines (`shaker-2`, `express-shaker-1`, ...). */
const ID_PREFIXES: Readonly<Record<MachineKind, string>> = {
  shaker: 'shaker',
  expressShaker: 'express-shaker',
  dualShaker: 'dual-shaker',
  mixer: 'mixer',
  advancedMixer: 'advanced-mixer',
  lidStation: 'lid-station',
  autoLidHammer: 'auto-lid',
  worktable: 'worktable',
  supplyRack: 'supply-rack',
}

/** A machine's name, e.g. "Express shaker". */
export function machineName(kind: MachineKind, config: Config = CONFIG): string {
  return config.machines[kind].name
}

/** A machine's price in whole dollars (`CONFIG.equipment`). */
export function machinePrice(kind: MachineKind, config: Config = CONFIG): number {
  return config.equipment[kind]
}

/** The standard machine of each station type that has one. */
const STANDARD_MACHINES: Partial<Record<Station['type'], MachineKind>> = {
  mixer: 'mixer',
  lidStation: 'lidStation',
  shaker: 'shaker',
}

/**
 * Which machine a station is: its `machine`, or for a mixer, lid station or shaker without one,
 * the standard machine; `null` for stations that aren't machines.
 */
export function machineOf(
  station: Readonly<Pick<Station, 'type' | 'machine'>>
): MachineKind | null {
  return station.machine ?? STANDARD_MACHINES[station.type] ?? null
}

/** True if the machine kind is a station of this type (as a snapshot or save must have it). */
export function machineFitsType(kind: MachineKind, type: Station['type'], config: Config = CONFIG) {
  return config.machines[kind].type === type
}

/** The machine's spec for a station, or `null` if it isn't a machine. */
function specOf(station: Readonly<Station>, config: Config): Readonly<MachineSpec> | null {
  const kind = machineOf(station)
  return kind ? config.machines[kind] : null
}

/** Seconds a machine shakes a can for: its own shake time, or the standard `shakeSeconds`. */
export function machineShakeSeconds(kind: MachineKind, config: Config = CONFIG): number {
  return config.machines[kind].shakeSeconds ?? config.shakeSeconds
}

/** Seconds a machine (an auto-lid hammer) seals a can in: its own, or the standard `hammerSeconds`. */
export function machineSealSeconds(kind: MachineKind, config: Config = CONFIG): number {
  return config.machines[kind].sealSeconds ?? config.hammerSeconds
}

/** Seconds of hammering by hand at a machine (a lid station): its own, or the standard `hammerSeconds`. */
export function machineHammerSeconds(kind: MachineKind, config: Config = CONFIG): number {
  return config.machines[kind].hammerSeconds ?? config.hammerSeconds
}

/** Ticks a can takes in this shaker (the standard shaker's time for anything else). */
export function shakerTicks(station: Readonly<Station>, config: Config = CONFIG): number {
  const kind = machineOf(station)
  return secondsToTicks(kind ? machineShakeSeconds(kind, config) : config.shakeSeconds, config)
}

/** True for an auto-lid hammer: a lid station that seals cans on its own. */
export function isAutoLid(station: Readonly<Station>, config: Config = CONFIG): boolean {
  return station.type === 'lidStation' && specOf(station, config)?.sealSeconds !== undefined
}

/** Ticks an auto-lid hammer takes to seal a can (the manual hammering time for others). */
export function sealTicks(station: Readonly<Station>, config: Config = CONFIG): number {
  const kind = machineOf(station)
  return secondsToTicks(kind ? machineSealSeconds(kind, config) : config.hammerSeconds, config)
}

/**
 * Ticks of holding Interact that hammer a lid shut by hand at this lid station (6.9: the lid
 * station hammer upgrade shortens it; the standard time, `hammerTicks`, for others).
 */
export function handHammerTicks(station: Readonly<Station>, config: Config = CONFIG): number {
  const kind = machineOf(station)
  return secondsToTicks(kind ? machineHammerSeconds(kind, config) : config.hammerSeconds, config)
}

/**
 * Hundredths of an ounce a mixer pours each tick a canister's key is held (5.4; an advanced mixer
 * pours faster).
 */
export function pourRate(station: Readonly<Station>, config: Config = CONFIG): number {
  return pourUnitsPerTick(
    config,
    specOf(station, config)?.pourOuncesPerSecond ?? config.mixing.pourOuncesPerSecond
  )
}

/**
 * Progress a machine makes in the game tick `tick`, in standard ticks: a machine that does
 * `standardTicks` of work in `machineTicks` ticks adds `standardTicks / machineTicks` a tick,
 * rounded so that any `machineTicks` ticks in a row add exactly `standardTicks` (give or take one
 * when that isn't a whole number a tick). The same as the standard machine (1 a tick) when the
 * times match.
 */
export function progressStep(tick: number, standardTicks: number, machineTicks: number): number {
  if (machineTicks === standardTicks || machineTicks <= 0) return 1
  const at = (t: number) => Math.floor((t * standardTicks) / machineTicks)
  return at(tick + 1) - at(tick)
}

/** True if the store may buy this machine (it's unlocked). */
export function machineUnlocked(unlocks: Readonly<Pick<Unlocks, 'machines'>>, kind: MachineKind) {
  return unlocks.machines.includes(kind)
}

// ---------------------------------------------------------------------------------------------
// Placing machines

/** The four sides, clockwise from north (the order a machine is turned in). */
export const DIRECTIONS: readonly Direction[] = ['north', 'east', 'south', 'west']

/** True if `value` is a side. */
export function isDirection(value: unknown): value is Direction {
  return typeof value === 'string' && DIRECTIONS.includes(value as Direction)
}

/** Ids of the starting store's stations (machines bought later aren't among them). */
function startingIds(config: Config): Set<string> {
  return new Set(config.store.stations.map((s) => s.id))
}

/** True for a machine the players bought (not one the starting store came with). */
function isBoughtMachine(
  station: Readonly<Pick<Station, 'id' | 'machine'>>,
  config: Config = CONFIG
): boolean {
  return station.machine !== null && !startingIds(config).has(station.id)
}

/**
 * True for a station the players may pick up, move and turn between days (6.8, `arrange.ts`):
 * everything inside except the front desk and the retail aisles (`CONFIG.arrange.fixedStations`)
 * and anything customers use. Walls and doors are tiles, so they never move.
 */
export function isMovableStation(
  station: Readonly<Pick<Station, 'id' | 'customerFacing'>>,
  config: Config = CONFIG
): boolean {
  return station.customerFacing === 'none' && !config.arrange.fixedStations.includes(station.id)
}

/**
 * A bought machine and where it stands: its id (so cans saved in it come back to it), its
 * footprint's top-left tile and its working side.
 */
export interface PlacedMachine extends MachineSpot {
  kind: MachineKind
  id: string
}

/** True if `id` is one the sim gives a machine of this kind (`shaker-2`, `auto-lid-1`, ...). */
export function isMachineId(id: unknown, kind: MachineKind): id is string {
  if (typeof id !== 'string' || !id.startsWith(`${ID_PREFIXES[kind]}-`)) return false
  return /^[1-9][0-9]{0,5}$/.test(id.slice(ID_PREFIXES[kind].length + 1))
}

/** The machines bought for this store and where they stand, in the order they're built. */
export function placedMachines(
  layout: Readonly<StoreLayout>,
  config: Config = CONFIG
): PlacedMachine[] {
  return layout.stations.flatMap((s) =>
    s.machine && isBoughtMachine(s, config)
      ? [{ kind: s.machine, id: s.id, x: s.x, y: s.y, facing: s.facing }]
      : []
  )
}

/** Every machine in the store, of each kind (the starting ones included). */
export function machineCounts(layout: Readonly<StoreLayout>): Record<MachineKind, number> {
  const counts = Object.fromEntries(MACHINE_KINDS.map((k) => [k, 0])) as Record<MachineKind, number>
  for (const station of layout.stations) {
    const kind = machineOf(station)
    if (kind) counts[kind] += 1
  }
  return counts
}

/** The first id for a machine of this kind not in `taken`: `shaker-2`, `express-shaker-1`, ... */
function nextMachineId(taken: ReadonlySet<string>, kind: MachineKind): string {
  const prefix = ID_PREFIXES[kind]
  for (let n = 1; ; n++) {
    const id = `${prefix}-${n}`
    if (!taken.has(id)) return id
  }
}

/**
 * The tiles a machine of this kind covers at a spot: from the spot's tile along its working side
 * (south for one worked from the west or east, east for one worked from the north or south).
 */
export function machineFootprint(
  kind: MachineKind,
  spot: Readonly<MachineSpot>,
  config: Config = CONFIG
): Pick<Station, 'x' | 'y' | 'width' | 'height' | 'facing'> {
  const length = config.machines[kind].length
  const across = spot.facing === 'west' || spot.facing === 'east'
  return {
    x: spot.x,
    y: spot.y,
    width: across ? 1 : length,
    height: across ? length : 1,
    facing: spot.facing,
  }
}

/**
 * The tiles a station covers moved to a spot and turned to be worked from its side: it keeps its
 * length along its working side and its depth, so a 2-wide shelf worked from the south is 2 tall
 * once worked from the east or west.
 */
export function turnedFootprint(
  station: Readonly<Pick<Station, 'width' | 'height' | 'facing'>>,
  spot: Readonly<MachineSpot>
): Pick<Station, 'x' | 'y' | 'width' | 'height' | 'facing'> {
  const along = station.facing === 'north' || station.facing === 'south'
  const length = along ? station.width : station.height
  const depth = along ? station.height : station.width
  const across = spot.facing === 'west' || spot.facing === 'east'
  return {
    x: spot.x,
    y: spot.y,
    width: across ? depth : length,
    height: across ? length : depth,
    facing: spot.facing,
  }
}

/**
 * The doors players must always be able to get through: the floor in front of the locked
 * warehouse door, and each doorway into an expansion with the floor on both sides of it.
 */
function doorTiles(layout: Readonly<StoreLayout>): TilePoint[] {
  const tiles: TilePoint[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      const doorway = tile?.kind === 'floor' && tile.area === 'doorway'
      if (tile?.kind !== 'warehouseDoor' && !doorway) continue
      if (doorway) tiles.push({ x, y })
      for (const step of GRID_STEPS) {
        const n = { x: x + step.x, y: y + step.y }
        if (tileAt(layout, n.x, n.y)?.kind === 'floor') tiles.push(n)
      }
    }
  }
  return tiles
}

/** True if `t` is a doorway into an expansion or one of the floor tiles next to one. */
function nextToDoorway(layout: Readonly<StoreLayout>, t: TilePoint): boolean {
  return [{ x: 0, y: 0 }, ...GRID_STEPS].some(
    (step) => tileAt(layout, t.x + step.x, t.y + step.y)?.area === 'doorway'
  )
}

/**
 * The doorways of the expansions not built yet, as tiles of the store with every expansion built
 * (cached per config): the floor beside them is kept clear now, so buying one never finds its
 * doorway blocked (6.8: things can stand anywhere on the staff floor).
 */
const laterDoorwayCache = new WeakMap<Config, TilePoint[]>()

function allDoorways(config: Config): TilePoint[] {
  const cached = laterDoorwayCache.get(config)
  if (cached) return cached
  const tiles: TilePoint[] = []
  expansionRows(config.expansions.length, config).forEach((row, y) => {
    for (const [x, char] of [...row].entries()) {
      if (TILE_LEGEND[char]?.area === 'doorway') tiles.push({ x, y })
    }
  })
  laterDoorwayCache.set(config, tiles)
  return tiles
}

/** Floor tiles of the layout beside a doorway a later expansion opens (see `allDoorways`). */
function laterDoorSides(layout: Readonly<StoreLayout>, config: Config): TilePoint[] {
  const tiles: TilePoint[] = []
  for (const door of allDoorways(config)) {
    if (tileAt(layout, door.x, door.y)?.area === 'doorway') continue
    for (const step of GRID_STEPS) {
      const n = { x: door.x + step.x, y: door.y + step.y }
      if (tileAt(layout, n.x, n.y)?.kind === 'floor') tiles.push(n)
    }
  }
  return tiles
}

/** What players call each kind of station, for messages. */
const STATION_NAMES: Readonly<Record<StationType, string>> = {
  pickupArea: 'pickup area',
  register: 'register',
  frontCounter: 'front counter',
  counter: 'counter',
  canSupply: 'can supply',
  baseStation: 'base station',
  mixer: 'mixer',
  lidStation: 'lid station',
  shaker: 'shaker',
  shelf: 'shelf',
  disposalBin: 'bin',
  brushAisle: 'brush aisle',
  sampleAisle: 'sample aisle',
  worktable: 'worktable',
  supplyRack: 'supply rack',
  bulkStorage: 'bulk storage',
  canCases: 'can case shelf',
  cartridgeRack: 'cartridge rack',
  baseShelf: 'base supply shelf',
}

/** What players call a kind of station, in lower case: "pickup area", "bin". */
export function stationTypeName(type: StationType): string {
  return STATION_NAMES[type]
}

/** A station's name in a sentence: "the shelf", "the express shaker". */
export function stationLabel(
  station: Readonly<Pick<Station, 'type' | 'machine'>>,
  config: Config = CONFIG
): string {
  const kind = station.machine
  return `the ${kind ? machineName(kind, config).toLowerCase() : STATION_NAMES[station.type]}`
}

/**
 * Why the layout leaves something out of reach, or `null` if it doesn't: from the first spawn
 * tile, players must be able to reach the other spawn tiles, every working spot of every station,
 * the employee opening, the floor in front of the warehouse door and every doorway into an
 * expansion with the floor on both sides of it.
 */
export function reachProblem(layout: Readonly<StoreLayout>, config: Config = CONFIG) {
  const open = reachableTiles(layout, config)
  const has = (t: TilePoint) => open.has(tileKey(t))
  if (!config.store.spawns.every(has)) return 'It would block a way through.'
  for (const station of layout.stations) {
    // Only stations that are worked need their working spot (not the bulk storage).
    if (station.interactive && !interactionTiles(station).every(has)) {
      return `It would block the way to ${stationLabel(station, config)}.`
    }
  }
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (tileAt(layout, x, y)?.area === 'employeeOpening' && !has({ x, y })) {
        return 'It would block the employee opening.'
      }
    }
  }
  if (!doorTiles(layout).every(has)) {
    return expansionsOwned(layout, config) > 0
      ? 'It would block a doorway.'
      : 'It would block the warehouse door.'
  }
  if (!laterDoorSides(layout, config).every(has)) {
    return 'It would block the way to a room you can add later.'
  }
  return null
}

function overlapsBox(
  a: Readonly<Pick<Station, 'x' | 'y' | 'width' | 'height'>>,
  b: Readonly<Pick<Station, 'x' | 'y' | 'width' | 'height'>>
): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/**
 * The shelf units (`CONFIG.storage.shelves`) the layout doesn't have yet, where a shelf upgrade
 * builds them, leaving out `except` (a unit being moved).
 */
function unbuiltShelfUnits(
  layout: Readonly<StoreLayout>,
  config: Config,
  except?: string
): readonly ShelfUnit[] {
  // Only where the store has floor for them (a made-up or migrated store may lack the warehouse).
  return config.storage.shelves.filter(
    (u) =>
      u.id !== except &&
      !layout.stations.some((s) => s.id === u.id) &&
      footprintTiles(u).every((t) => tileAt(layout, t.x, t.y)?.kind === 'floor')
  )
}

/**
 * The layout with every unit of the completed-paint shelf built: the units it has where they
 * stand (6.8: players move them), the others where a shelf upgrade builds them, as the largest
 * upgrade builds them (a unit replaces any decorative station it stands on). What a station is
 * checked against, so no shelf bought later is ever blocked by one. `except` is left out (the unit
 * being placed).
 */
function withEveryShelfUnit(
  layout: Readonly<StoreLayout>,
  config: Config,
  except?: string
): StoreLayout {
  const units = unbuiltShelfUnits(layout, config, except)
  const stations = layout.stations.filter(
    (s) => s.interactive || !units.some((u) => overlapsBox(s, u))
  )
  for (const unit of units) {
    stations.push({
      id: unit.id,
      x: unit.x,
      y: unit.y,
      width: unit.width,
      height: unit.height,
      facing: unit.facing,
      type: 'shelf',
      customerFacing: 'none',
      interactive: true,
      slots: 1,
      machine: null,
    })
  }
  return { ...layout, stations }
}

/** Where things may stand, for messages. */
const STAFF_FLOOR = 'Only on the staff floor: behind the desk or in the back rooms.'

/**
 * Why `station` can't stand in `layout` (which doesn't hold it yet), or `null` if it can (the
 * Warehouse spec's checks for collisions, doors, pathways and machine access; 6.8: for anything
 * players arrange, not just machines):
 *
 * - its footprint is on free staff floor (behind the desk, the warehouse and the expansions; not
 *   the customer floor, the employee opening, a spawn tile, a doorway or next to one, a later
 *   expansion's doorway included) and off the place of any shelf unit an upgrade will build;
 * - if it's worked, it's worked from open staff floor that no other station is worked from (shelf
 *   units the shelf upgrades will build included), so every station has its own working spot;
 * - every station (and every shelf unit a later upgrade builds), the employee opening, every door
 *   and both spawn tiles can still be walked to (`reachProblem`).
 *
 * Customers never come behind the desk, so their paths, the queue and the collection spots are
 * never in the way.
 */
export function placementProblem(
  layout: Readonly<StoreLayout>,
  station: Readonly<Station>,
  config: Config = CONFIG
): string | null {
  const laterDoors = allDoorways(config)
  const unbuilt = unbuiltShelfUnits(layout, config, station.id)
  const kept = (t: TilePoint) =>
    unbuilt.some(
      (u) =>
        footprintTiles(u).some((f) => f.x === t.x && f.y === t.y) ||
        tilesAlongSide(u, u.facing).some((w) => w.x === t.x && w.y === t.y)
    )
  for (const t of footprintTiles(station)) {
    const tile = tileAt(layout, t.x, t.y)
    if (tile?.kind !== 'floor' || tile.zone !== 'employee') return STAFF_FLOOR
    if (tile.area === 'employeeOpening') return 'It would block the employee opening.'
    if (config.store.spawns.some((p) => p.x === t.x && p.y === t.y)) {
      return "That's where you start the day."
    }
    if (isSolidTile(layout, t.x, t.y)) return 'Something is already there.'
    const nearLaterDoor = laterDoors.some((d) => Math.abs(d.x - t.x) + Math.abs(d.y - t.y) <= 1)
    if (nextToDoorway(layout, t) || nearLaterDoor) return 'It would block a doorway.'
    if (kept(t)) return "That's kept clear for a shelf upgrade."
  }
  const full = withEveryShelfUnit(layout, config, station.id)
  if (station.interactive) {
    for (const t of tilesAlongSide(station, station.facing)) {
      const tile = tileAt(layout, t.x, t.y)
      if (tile?.kind !== 'floor' || tile.zone !== 'employee' || isSolidTile(full, t.x, t.y)) {
        return "It couldn't be worked from there."
      }
      // Decorative stations (the warehouse's bulk storage) aren't worked, so their side is free.
      const other = full.stations.find(
        (s) => s.interactive && interactionTiles(s).some((w) => w.x === t.x && w.y === t.y)
      )
      if (other) {
        return unbuilt.some((u) => u.id === other.id)
          ? "That's kept clear for a shelf upgrade."
          : `That's where ${stationLabel(other, config)} is worked from.`
      }
    }
  }
  if (layout.stations.some((s) => s.id === station.id)) return 'That id is taken.'
  return reachProblem({ ...full, stations: [...full.stations, station] }, config)
}

/** A machine station of this kind at a spot. */
function machineStation(
  id: string,
  kind: MachineKind,
  spot: Readonly<MachineSpot>,
  config: Config
): Station {
  const spec = config.machines[kind]
  return {
    id,
    type: spec.type,
    ...machineFootprint(kind, spot, config),
    customerFacing: 'none',
    interactive: true,
    slots: spec.slots,
    machine: kind,
  }
}

/**
 * Where a new machine may go, in the order tried: the equipment area's spots
 * (`CONFIG.equipmentArea.spots`, which pack the starting area best), then every tile of the
 * equipment area, row by row, with each working side, then (6.8: players may have filled it by
 * moving things in) every other tile of the staff floor the same way.
 */
function candidateSpots(layout: Readonly<StoreLayout>, config: Config): MachineSpot[] {
  const spots: MachineSpot[] = [...config.equipmentArea.spots]
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (tileAt(layout, x, y)?.area !== 'equipment') continue
      for (const facing of ['west', 'north', 'east', 'south'] as const) spots.push({ x, y, facing })
    }
  }
  // Players may have filled the equipment area with other things (6.8): any staff floor will do.
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      if (tile?.kind !== 'floor' || tile.zone !== 'employee' || tile.area === 'equipment') continue
      for (const facing of ['west', 'north', 'east', 'south'] as const) spots.push({ x, y, facing })
    }
  }
  return spots
}

/** A machine station with this id at the first free spot where it fits, or `null`. */
function firstFit(
  layout: Readonly<StoreLayout>,
  kind: MachineKind,
  id: string,
  config: Config
): Station | null {
  for (const spot of candidateSpots(layout, config)) {
    const station = machineStation(id, kind, spot, config)
    if (placementProblem(layout, station, config) === null) return station
  }
  return null
}

/**
 * Where a machine of this kind would go: a new station (with the next free id) at the first spot
 * where it fits (`candidateSpots`: the equipment area first), or `null` when there's no room.
 */
export function machinePlacement(
  layout: Readonly<StoreLayout>,
  kind: MachineKind,
  config: Config = CONFIG
): Station | null {
  const id = nextMachineId(new Set(layout.stations.map((s) => s.id)), kind)
  return firstFit(layout, kind, id, config)
}

/**
 * How many machines of this kind could be built one after another (each in the first spot it
 * fits, like `withMachine`), up to `limit`. One pass over the spots: a spot one doesn't fit in
 * stays unfit once more are built.
 */
export function machineRoomFor(
  layout: Readonly<StoreLayout>,
  kind: MachineKind,
  limit: number,
  config: Config = CONFIG
): number {
  const spots = candidateSpots(layout, config)
  const taken = new Set(layout.stations.map((s) => s.id))
  let current = layout
  let room = 0
  for (let i = 0; i < spots.length && room < limit; i++) {
    const station = machineStation(nextMachineId(taken, kind), kind, spots[i], config)
    if (placementProblem(current, station, config) !== null) continue
    taken.add(station.id)
    current = { ...current, stations: [...current.stations, station] }
    room += 1
  }
  return room
}

/** The layout with a machine of this kind built in the first spot it fits, or `null` if none. */
export function withMachine(
  layout: StoreLayout,
  kind: MachineKind,
  config: Config = CONFIG
): StoreLayout | null {
  const station = machinePlacement(layout, kind, config)
  return station ? { ...layout, stations: [...layout.stations, station] } : null
}

/**
 * The layout with these machines built, in order, each in the first spot it fits; a machine
 * with no room left is left out (and logged), and listed in `dropped`.
 */
export function withMachines(
  layout: StoreLayout,
  kinds: readonly MachineKind[],
  config: Config = CONFIG
): { layout: StoreLayout; dropped: MachineKind[] } {
  let next = layout
  const dropped: MachineKind[] = []
  for (const kind of kinds) {
    const built = withMachine(next, kind, config)
    if (built) next = built
    else {
      log.warn('No room for a machine', { kind })
      dropped.push(kind)
    }
  }
  return { layout: next, dropped }
}

/** True if these machines can all be built in the layout, in order. */
export function machinesFit(
  layout: StoreLayout,
  kinds: readonly MachineKind[],
  config: Config = CONFIG
): boolean {
  return withMachines(layout, kinds, config).dropped.length === 0
}

/**
 * The layout with these machines built where they stood (a saved campaign's): each goes to its
 * own place if it still fits there (checked in order), otherwise to the first free spot (after
 * the others have taken theirs; logged), otherwise it's left out (logged, and listed in
 * `dropped`). Each keeps its saved id (a new one if that isn't a free id for its kind), so a can
 * saved in a machine comes back to it even when another machine is left out.
 */
export function withPlacedMachines(
  layout: StoreLayout,
  machines: readonly Readonly<PlacedMachine>[],
  config: Config = CONFIG
): { layout: StoreLayout; dropped: MachineKind[] } {
  const taken = new Set(layout.stations.map((s) => s.id))
  const ids = machines.map((m) => {
    const id = isMachineId(m.id, m.kind) && !taken.has(m.id) ? m.id : nextMachineId(taken, m.kind)
    taken.add(id)
    return id
  })
  let current = layout
  const add = (station: Station) => {
    current = { ...current, stations: [...current.stations, station] }
  }
  const built = machines.map((m, i) => {
    const station = isDirection(m.facing) ? machineStation(ids[i], m.kind, m, config) : null
    if (!station || placementProblem(current, station, config) !== null) return null
    add(station)
    return station
  })
  const dropped: MachineKind[] = []
  machines.forEach((m, i) => {
    if (built[i]) return
    const station = firstFit(current, m.kind, ids[i], config)
    if (station) {
      log.warn('Machine moved: its place is taken', { kind: m.kind })
      built[i] = station
      add(station)
    } else {
      log.warn('No room for a machine', { kind: m.kind })
      dropped.push(m.kind)
    }
  })
  // In the order bought, as they were.
  const stations = built.filter((s): s is Station => s !== null)
  return { layout: { ...layout, stations: [...layout.stations, ...stations] }, dropped }
}

// ---------------------------------------------------------------------------------------------
// Arranged stations (6.8)

/**
 * A station the store came with (the starting store's, an expansion's or a shelf unit) and where
 * players moved it: its footprint's top-left tile and its working side. Bought machines are kept
 * apart (`PlacedMachine`), with their kinds.
 */
export interface ArrangedStation extends MachineSpot {
  id: string
}

function stationOf(layout: Readonly<StoreLayout>, id: string): Station {
  const found = layout.stations.find((s) => s.id === id)
  if (!found) throw new Error(`No station "${id}"`)
  return found
}

const defaultSpotCache = new WeakMap<Config, Map<string, MachineSpot>>()

/**
 * Where each station the store comes with stands until it's moved: the starting store's, the
 * expansions' and the shelf units' places in config (cached per config).
 */
function defaultSpots(config: Config): Map<string, MachineSpot> {
  const cached = defaultSpotCache.get(config)
  if (cached) return cached
  const spots = new Map<string, MachineSpot>()
  const stations = [
    ...config.store.stations,
    ...config.expansions.flatMap((e) => e.stations),
    ...config.storage.shelves,
  ]
  for (const { id, x, y, facing } of stations) spots.set(id, { x, y, facing })
  defaultSpotCache.set(config, spots)
  return spots
}

/** True if `id` names a station the store comes with (see `defaultSpots`). */
export function isConfigStationId(id: string, config: Config = CONFIG): boolean {
  return defaultSpots(config).has(id)
}

/**
 * The stations the store came with that players have moved or turned (6.8), in layout order:
 * what a save keeps besides the bought machines. Stations still where config puts them aren't
 * listed, so a retuned config moves them with it.
 */
export function arrangedStations(
  layout: Readonly<StoreLayout>,
  config: Config = CONFIG
): ArrangedStation[] {
  const spots = defaultSpots(config)
  return layout.stations.flatMap((s) => {
    const spot = spots.get(s.id)
    if (!spot || isBoughtMachine(s, config) || !isMovableStation(s, config)) return []
    if (spot.x === s.x && spot.y === s.y && spot.facing === s.facing) return []
    return [{ id: s.id, x: s.x, y: s.y, facing: s.facing }]
  })
}

/**
 * The layout with the stations it came with moved where a save says players put them: each goes
 * there if it fits (`placementProblem`, against everything else as it stands; tried again after
 * the others have moved, and the ones left all at once, so stations can trade places), and stays
 * where it is otherwise (logged). Unknown ids, fixed stations and bought machines are skipped.
 */
export function withArrangedStations(
  layout: StoreLayout,
  arranged: readonly Readonly<ArrangedStation>[],
  config: Config = CONFIG
): StoreLayout {
  let current = layout
  let pending = arranged.filter((a) => {
    const station = layout.stations.find((s) => s.id === a.id)
    return (
      station !== undefined &&
      isDirection(a.facing) &&
      isMovableStation(station, config) &&
      !isBoughtMachine(station, config)
    )
  })
  for (let progress = true; progress && pending.length > 0;) {
    progress = false
    pending = pending.filter((a) => {
      const station = current.stations.find((s) => s.id === a.id)
      if (!station) return false
      const moved = { ...station, ...turnedFootprint(station, a) }
      const others = { ...current, stations: current.stations.filter((s) => s !== station) }
      if (placementProblem(others, moved, config) !== null) return true
      current = {
        ...current,
        stations: current.stations.map((s) => (s === station ? moved : s)),
      }
      progress = true
      return false
    })
  }
  if (pending.length > 1) {
    // Stations that traded places: each waits for the other, so try them all at once.
    const targets = new Map(pending.map((a) => [a.id, a]))
    const together = {
      ...current,
      stations: current.stations.map((s) => {
        const a = targets.get(s.id)
        return a ? { ...s, ...turnedFootprint(s, a) } : s
      }),
    }
    const fits = pending.every((a) => {
      const station = stationOf(together, a.id)
      const others = { ...together, stations: together.stations.filter((s) => s !== station) }
      return placementProblem(others, station, config) === null
    })
    if (fits) return together
  }
  for (const a of pending)
    log.warn('Station kept in its place: the saved one is taken', { id: a.id })
  return current
}

// ---------------------------------------------------------------------------------------------
// Machine states

/**
 * What a machine slot is doing (the UI spec's machine indicators):
 * - `available`: empty, ready for a can;
 * - `occupied`: holding a can that waits for a player (a partly filled can in the mixer, a panel
 *   open, a loose lid to hammer);
 * - `processing`: working (pouring while a key is held, shaking, an auto-lid hammer sealing);
 * - `complete`: done, waiting to be taken out (a mixer can that sells as a color with nobody at
 *   its panel, a sealed lid, a shaken can);
 * - `missingIngredients`: a mixer whose canisters can't fill a can (or the can in it) any more;
 * - `invalid`: holding paint that can never be sold (a custom mix, or a part-filled can that can
 *   no longer become any catalog color).
 */
export type MachineStatus =
  'available' | 'occupied' | 'processing' | 'complete' | 'missingIngredients' | 'invalid'

export interface MachineSlotStatus {
  stationId: string
  slot: number
  kind: MachineKind
  status: MachineStatus
  /** True while its work is held because production has stopped (outside working hours). */
  paused: boolean
}

/** Hundredths of an ounce of unlocked ingredients in a mixer's canisters (5.10). */
function ouncesOnHand(state: GameState, stationId: string): number {
  const canisters = canistersOf(state.front, stationId)
  return state.unlocks.ingredients.reduce((sum, id) => sum + canisters[id], 0)
}

function mixerStatus(state: GameState, station: Readonly<Station>, slot: number, config: Config) {
  const can = canInSlot(state, station.id, slot)
  const onHand = ouncesOnHand(state, station.id)
  const recipe = recipeUnits(config)
  // 8.1: the canisters only give a can's pigments, half of it.
  const pigmentsFor = (amount: number) => amountParts(amount, config).pigments
  if (!can) return onHand < pigmentsFor(recipe) ? 'missingIngredients' : 'available'
  const lock = state.players.find(
    (p) => p.mixerLock?.stationId === station.id && p.mixerLock.slot === slot
  )?.mixerLock
  if (lock?.pouring) return 'processing'
  const poured = totalOunces(can.ounces)
  const match = matchCan(can, config)
  if (match.kind === 'custom') return 'invalid'
  if (lock) return 'occupied'
  const wanted = itemsForMixerCan(state, can, config)
  const fills = wanted.some(({ item, color }) => sellsAs(can, color, config, item.amount))
  if (match.kind === 'color' || fills) return 'complete'
  // Short of the canisters only if they can't top it up to a full can, nor to the smallest open
  // item it could still become (7.2: a 2 oz order needs only 2 oz).
  const goals = wanted
    .filter(({ item, color }) => canStillBecome(can, config, item.amount).includes(color))
    .map(({ item }) => item.amount)
  const goal = Math.min(recipe, ...goals)
  if (onHand < pigmentsFor(goal) - poured) return 'missingIngredients'
  return 'occupied'
}

/**
 * The open order items a can in a mixer may be for (7.2), with their catalog colors: of its sheen,
 * not delivered, not set aside in the pickup area, and not matched to another can
 * (`matchItemsToCans`).
 */
function itemsForMixerCan(
  state: GameState,
  can: Readonly<Can>,
  config: Config
): { item: OrderItem; color: CatalogColor }[] {
  const taken = assignedItemKeys(state)
  for (const m of matchItemsToCans(state, config)) {
    if (m.canId !== can.id) taken.add(`${m.orderNumber}/${m.item}`)
  }
  const result: { item: OrderItem; color: CatalogColor }[] = []
  for (const order of state.orders) {
    if (order.status !== 'open') continue
    order.items.forEach((item, i) => {
      if (item.status === 'delivered' || item.status === 'ready') return
      if (item.sheen !== can.sheen || taken.has(`${order.number}/${i}`)) return
      const color = colorByCode(item.color, config)
      if (color) result.push({ item, color })
    })
  }
  return result
}

/** True if a can's paint can never be sold: a custom mix, or a lidded can that sells as nothing. */
function unsellable(can: Readonly<Can>, config: Config): boolean {
  // 8.1: a base (mixed or not) is never paint yet.
  if (['empty', 'base', 'baseShaking', 'baseMixed'].includes(can.state)) return false
  const match = matchMix(can, config)
  return match.kind === 'custom' || (can.state !== 'mixing' && match.kind !== 'color')
}

/** The state of one machine slot (see `MachineStatus`). */
function machineSlotStatus(
  state: GameState,
  station: Readonly<Station>,
  slot: number,
  config: Config = CONFIG
): MachineStatus {
  if (station.type === 'mixer') return mixerStatus(state, station, slot, config)
  const can = canInSlot(state, station.id, slot)
  if (!can) return 'available'
  if (unsellable(can, config)) return 'invalid'
  if (station.type === 'lidStation') {
    if (can.state === 'sealed') return 'complete'
    return isAutoLid(station, config) && (can.state === 'looseLid' || can.state === 'hammering')
      ? 'processing'
      : 'occupied'
  }
  // A shaker: paint, or an open base's short shake (8.1).
  if (can.state !== 'shaking' && can.state !== 'baseShaking') return 'occupied'
  return shakingDone(can, config) ? 'complete' : 'processing'
}

/**
 * True for the machines with state indicators (mixers, lid stations and shakers): not the
 * worktable or the supply rack, which only hold cans or supplies.
 */
function hasIndicator(kind: MachineKind, config: Config = CONFIG): boolean {
  const { type } = config.machines[kind]
  return type === 'mixer' || type === 'lidStation' || type === 'shaker'
}

/** The state of every machine slot in the store, in layout and slot order. */
export function machineStatuses(state: GameState, config: Config = CONFIG): MachineSlotStatus[] {
  const working = state.day.phase === 'open' || state.day.phase === 'afterHours'
  const result: MachineSlotStatus[] = []
  for (const station of state.layout.stations) {
    const kind = machineOf(station)
    if (!kind || !hasIndicator(kind, config)) continue
    for (let slot = 0; slot < station.slots; slot++) {
      const status = machineSlotStatus(state, station, slot, config)
      result.push({
        stationId: station.id,
        slot,
        kind,
        status,
        paused: status === 'processing' && !working,
      })
    }
  }
  return result
}
