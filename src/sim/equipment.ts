import { MACHINE_KINDS } from './machineKinds'
import { canInSlot } from './cans'
import { CONFIG, secondsToTicks, type Config, type MachineSpec, type MachineSpot } from './config'
import { log } from './log'
import { matchMix, totalOunces } from './paint'
import { footprintTiles, interactionTiles, isSolidTile, tileAt, tilesAlongSide } from './store'
import type {
  Direction,
  GameState,
  MachineKind,
  Station,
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
 * - mixers: an advanced mixer pours twice as fast (two ounces at each pour), and the formula is
 *   still entered by hand in the mixer panel;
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
 * Placing. Until placement comes (Task 4.2), a bought machine goes to the first spot of the open
 * equipment area behind the front desk where it fits (`CONFIG.equipmentArea.spots`), and buying
 * one is refused when none is left. A spot is only used if the machine stands on free equipment
 * floor, is worked from open employee floor, and every station, the employee opening and the
 * warehouse door can still be reached (`placementProblem`). Machines are built in the order
 * bought, so a saved list of bought machines (`boughtMachines`) builds the same layout again.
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
}

/** True if `value` names a machine. */
export function isMachineKind(value: unknown): value is MachineKind {
  return typeof value === 'string' && MACHINE_KINDS.includes(value as MachineKind)
}

/** What a machine is and how it works. */
export function machineSpec(kind: MachineKind, config: Config = CONFIG): Readonly<MachineSpec> {
  return config.machines[kind]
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

/** Ticks a can takes in this shaker (the standard shaker's time for anything else). */
export function shakerTicks(station: Readonly<Station>, config: Config = CONFIG): number {
  return secondsToTicks(specOf(station, config)?.shakeSeconds ?? config.shakeSeconds, config)
}

/** True for an auto-lid hammer: a lid station that seals cans on its own. */
export function isAutoLid(station: Readonly<Station>, config: Config = CONFIG): boolean {
  return station.type === 'lidStation' && specOf(station, config)?.sealSeconds !== undefined
}

/** Ticks an auto-lid hammer takes to seal a can (the manual hammering time for others). */
export function sealTicks(station: Readonly<Station>, config: Config = CONFIG): number {
  return secondsToTicks(specOf(station, config)?.sealSeconds ?? config.hammerSeconds, config)
}

/** Ounces a mixer pours at each pour (1 for a standard mixer). */
export function ouncesPerPour(station: Readonly<Station>, config: Config = CONFIG): number {
  return Math.max(1, Math.floor(specOf(station, config)?.ouncesPerPour ?? 1))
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

/** Ids of the starting store's stations (machines bought later aren't among them). */
function startingIds(config: Config): Set<string> {
  return new Set(config.store.stations.map((s) => s.id))
}

/**
 * The machines bought for this store, in the order they're built (the layout's station order):
 * every machine station that isn't one of the starting store's.
 */
export function boughtMachines(layout: Readonly<StoreLayout>, config: Config = CONFIG) {
  const starting = startingIds(config)
  return layout.stations.flatMap((s) => {
    const kind = s.machine
    return kind && !starting.has(s.id) ? [kind] : []
  })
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

/** The next free id for a machine of this kind: `shaker-2`, `express-shaker-1`, ... */
function machineId(layout: Readonly<StoreLayout>, kind: MachineKind): string {
  const prefix = ID_PREFIXES[kind]
  for (let n = 1; ; n++) {
    const id = `${prefix}-${n}`
    if (!layout.stations.some((s) => s.id === id)) return id
  }
}

/** The tiles a machine of `length` covers from a spot (along its working side). */
function footprintAt(spot: Readonly<MachineSpot>, length: number) {
  const across = spot.facing === 'west' || spot.facing === 'east'
  return {
    x: spot.x,
    y: spot.y,
    width: across ? 1 : length,
    height: across ? length : 1,
    facing: spot.facing,
  }
}

const STEPS: readonly TilePoint[] = [
  { x: 0, y: -1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
]

/** Tiles players can walk to from the first spawn tile. */
function reachable(layout: Readonly<StoreLayout>, config: Config): Set<string> {
  const start = config.store.spawns[0]
  const seen = new Set<string>()
  if (!start || isSolidTile(layout, start.x, start.y)) return seen
  seen.add(`${start.x},${start.y}`)
  const queue: TilePoint[] = [start]
  for (let i = 0; i < queue.length; i++) {
    const t = queue[i]
    for (const step of STEPS) {
      const n = { x: t.x + step.x, y: t.y + step.y }
      const key = `${n.x},${n.y}`
      if (seen.has(key) || isSolidTile(layout, n.x, n.y)) continue
      seen.add(key)
      queue.push(n)
    }
  }
  return seen
}

/** The tiles in front of the warehouse door (walkable floor next to it). */
function doorTiles(layout: Readonly<StoreLayout>): TilePoint[] {
  const tiles: TilePoint[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (tileAt(layout, x, y)?.kind !== 'warehouseDoor') continue
      for (const step of STEPS) {
        const n = { x: x + step.x, y: y + step.y }
        if (tileAt(layout, n.x, n.y)?.kind === 'floor') tiles.push(n)
      }
    }
  }
  return tiles
}

/**
 * Why the layout leaves something out of reach, or `null` if it doesn't: from the first spawn
 * tile, players must be able to reach the other spawn tiles, every working spot of every station,
 * the employee opening and the floor in front of the warehouse door.
 */
export function reachProblem(layout: Readonly<StoreLayout>, config: Config = CONFIG) {
  const open = reachable(layout, config)
  const has = (t: TilePoint) => open.has(`${t.x},${t.y}`)
  if (!config.store.spawns.every(has)) return 'It would block a way through.'
  for (const station of layout.stations) {
    if (!interactionTiles(station).every(has)) return `It would block the ${station.id}.`
  }
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (tileAt(layout, x, y)?.area === 'employeeOpening' && !has({ x, y })) {
        return 'It would block the employee opening.'
      }
    }
  }
  if (!doorTiles(layout).every(has)) return 'It would block the warehouse door.'
  return null
}

/**
 * Why `station` can't stand in `layout`, or `null` if it can: its footprint must be on free
 * floor of the equipment area, its working spots open employee floor, and the store must stay
 * walkable to every station, the opening and the door (`reachProblem`).
 */
export function placementProblem(
  layout: Readonly<StoreLayout>,
  station: Readonly<Station>,
  config: Config = CONFIG
): string | null {
  for (const t of footprintTiles(station)) {
    const tile = tileAt(layout, t.x, t.y)
    if (tile?.kind !== 'floor' || tile.area !== 'equipment') return 'Not on the equipment floor.'
    if (isSolidTile(layout, t.x, t.y)) return 'Something is already there.'
  }
  for (const t of tilesAlongSide(station, station.facing)) {
    const tile = tileAt(layout, t.x, t.y)
    if (tile?.kind !== 'floor' || tile.zone !== 'employee' || isSolidTile(layout, t.x, t.y)) {
      return "It couldn't be worked from there."
    }
  }
  if (layout.stations.some((s) => s.id === station.id)) return 'That id is taken.'
  return reachProblem({ ...layout, stations: [...layout.stations, station] }, config)
}

/** A new machine station of this kind at a spot, with the next free id. */
function machineStation(
  layout: Readonly<StoreLayout>,
  kind: MachineKind,
  spot: Readonly<MachineSpot>,
  config: Config
): Station {
  const spec = config.machines[kind]
  return {
    id: machineId(layout, kind),
    type: spec.type,
    ...footprintAt(spot, spec.length),
    facing: spot.facing as Direction,
    customerFacing: 'none',
    interactive: true,
    slots: spec.slots,
    machine: kind,
  }
}

/**
 * Where a machine of this kind would go: a new station at the first spot of the equipment area
 * where it fits (see the top of the file), or `null` when there's no room.
 */
export function machinePlacement(
  layout: Readonly<StoreLayout>,
  kind: MachineKind,
  config: Config = CONFIG
): Station | null {
  for (const spot of config.equipmentArea.spots) {
    const station = machineStation(layout, kind, spot, config)
    if (placementProblem(layout, station, config) === null) return station
  }
  return null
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

// ---------------------------------------------------------------------------------------------
// Machine states

/**
 * What a machine slot is doing (the UI spec's machine indicators):
 * - `available`: empty, ready for a can;
 * - `occupied`: holding a can that waits for a player (a partly filled can in the mixer, a panel
 *   open, a loose lid to hammer);
 * - `processing`: working on its own (pouring, shaking, an auto-lid hammer sealing);
 * - `complete`: done, waiting to be taken out (a full mixer can, a sealed lid, a shaken can);
 * - `missingIngredients`: a mixer the supplies on hand can't fill a can in (or fill the can in it);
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

/** Ounces of unlocked ingredients in stock not yet promised to a running mixer. */
function ouncesOnHand(state: GameState): number {
  const promised = state.pours.reduce((sum, p) => sum + p.queue.length, 0)
  const stock = state.unlocks.ingredients.reduce((sum, id) => sum + state.stock.ounces[id], 0)
  return Math.max(0, stock - promised)
}

function mixerStatus(state: GameState, station: Readonly<Station>, slot: number, config: Config) {
  const can = canInSlot(state, station.id, slot)
  const onHand = ouncesOnHand(state)
  if (!can) return onHand < config.canSizeOunces ? 'missingIngredients' : 'available'
  if (state.pours.some((p) => p.stationId === station.id && p.slot === slot)) return 'processing'
  const poured = totalOunces(can.ounces)
  const match = matchMix(can.ounces, config)
  if (poured >= config.canSizeOunces) return match.kind === 'color' ? 'complete' : 'invalid'
  if (poured > 0 && match.kind === 'partial' && match.candidates.length === 0) return 'invalid'
  const inUse = state.players.some(
    (p) => p.mixerLock?.stationId === station.id && p.mixerLock.slot === slot
  )
  if (!inUse && onHand < config.canSizeOunces - poured) return 'missingIngredients'
  return 'occupied'
}

/** True if a full can holds paint that matches no catalog color. */
function unsellable(ounces: Parameters<typeof matchMix>[0], config: Config): boolean {
  return matchMix(ounces, config).kind === 'custom'
}

/** The state of one machine slot (see `MachineStatus`). */
export function machineSlotStatus(
  state: GameState,
  station: Readonly<Station>,
  slot: number,
  config: Config = CONFIG
): MachineStatus {
  if (station.type === 'mixer') return mixerStatus(state, station, slot, config)
  const can = canInSlot(state, station.id, slot)
  if (!can) return 'available'
  if (totalOunces(can.ounces) >= config.canSizeOunces && unsellable(can.ounces, config)) {
    return 'invalid'
  }
  if (station.type === 'lidStation') {
    if (can.state === 'sealed') return 'complete'
    return isAutoLid(station, config) && (can.state === 'looseLid' || can.state === 'hammering')
      ? 'processing'
      : 'occupied'
  }
  // A shaker.
  if (can.state !== 'shaking') return 'occupied'
  return can.shakeTicks >= secondsToTicks(config.shakeSeconds, config) ? 'complete' : 'processing'
}

/** The state of every machine slot in the store, in layout and slot order. */
export function machineStatuses(state: GameState, config: Config = CONFIG): MachineSlotStatus[] {
  const working = state.day.phase === 'open' || state.day.phase === 'afterHours'
  const result: MachineSlotStatus[] = []
  for (const station of state.layout.stations) {
    const kind = machineOf(station)
    if (!kind) continue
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
