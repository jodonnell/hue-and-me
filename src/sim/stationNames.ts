import { CONFIG, type Config } from './config'
import type { MachineKind, Station, StationType } from './types'

/** What players call machines and stations, for messages. */

/** A machine's name, e.g. "Express shaker". */
export function machineName(kind: MachineKind, config: Config = CONFIG): string {
  return config.machines[kind].name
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
