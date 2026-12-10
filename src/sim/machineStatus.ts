import { canInSlot, shakingDone } from './cans'
import { CONFIG, type CatalogColor, type Config } from './config'
import { isAutoLid, machineOf } from './equipment'
import { assignedItemKeys, matchItemsToCans } from './orders'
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
import { canistersOf } from './restocking'
import type { Can, GameState, MachineKind, OrderItem, Station } from './types'

/*
 * Machine states (the UI spec's machine indicators): what every machine slot is doing, for
 * players to read (`machineStatuses`).
 */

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
