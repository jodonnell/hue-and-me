import {
  CONFIG,
  PLAYER_IDS,
  type Axis,
  type Can,
  type CanBase,
  type CanLocation,
  type CanState,
  type Config,
  type Direction,
  type DisposalConfirm,
  type GameState,
  type Player,
  type PlayerId,
  type Station,
  type StationType,
  type StoreLayout,
  type Tile,
  type TileArea,
  type TileKind,
  type TileZone,
} from '@/src/sim'
import { NET_CONFIG } from './config'

/*
 * Decoders for the game state the host sends in snapshots. Like the rest of the protocol they
 * treat their input as hostile: they never throw, copy only the fields they expect into fresh
 * objects, cap every size, and return `null` for anything malformed or inconsistent (two cans in
 * one slot, a can in a station that doesn't exist, a player outside the store, ...), so the
 * guest only ever draws and predicts from a state the sim itself could have produced.
 */

/** Everything in a snapshot except the store layout, which is only sent when it changes. */
export type SnapshotState = Omit<GameState, 'layout'>

type Fields = Record<string, unknown>

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** An own field (never one inherited through the prototype). */
function field(fields: Fields, key: string): unknown {
  return Object.hasOwn(fields, key) ? fields[key] : undefined
}

/** A whole number in [min, max], or `null`. */
function int(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : null
}

/** Picks a value out of a fixed set, or `undefined`. */
function oneOf<T>(options: readonly T[], value: unknown): T | undefined {
  return options.find((option) => option === value)
}

/** The keys of a record that lists every member of a union (so none can be forgotten). */
function members<T extends string>(all: Record<T, true>): readonly T[] {
  return Object.keys(all) as T[]
}

const TILE_KINDS = members<TileKind>({
  wall: true,
  floor: true,
  entrance: true,
  warehouseDoor: true,
})
const TILE_ZONES = members<TileZone>({ employee: true, customer: true, none: true })
const TILE_AREAS = members<TileArea>({
  none: true,
  queue: true,
  equipment: true,
  employeeOpening: true,
})
const DIRECTIONS = members<Direction>({ north: true, south: true, east: true, west: true })
const STATION_TYPES = members<StationType>({
  pickupArea: true,
  register: true,
  frontCounter: true,
  counter: true,
  baseSupply: true,
  sheenSupply: true,
  mixer: true,
  lidStation: true,
  shaker: true,
  shelf: true,
  disposalBin: true,
  brushAisle: true,
  sampleAisle: true,
})
const CAN_BASES = members<CanBase>({ white: true })
const CAN_STATES = members<CanState>({ open: true })
const AXES: readonly Axis[] = [-1, 0, 1]

/** An id (station or can): a short, non-empty string. */
function id(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= NET_CONFIG.maxFieldChars
    ? value
    : null
}

function decodeTile(value: unknown): Tile | null {
  if (!isObject(value)) return null
  const kind = oneOf(TILE_KINDS, field(value, 'kind'))
  const zone = oneOf(TILE_ZONES, field(value, 'zone'))
  const area = oneOf(TILE_AREAS, field(value, 'area'))
  return kind && zone && area ? { kind, zone, area } : null
}

function decodeStation(value: unknown, width: number, height: number): Station | null {
  if (!isObject(value)) return null
  const stationId = id(field(value, 'id'))
  const type = oneOf(STATION_TYPES, field(value, 'type'))
  const x = int(field(value, 'x'), 0, width - 1)
  const y = int(field(value, 'y'), 0, height - 1)
  const w = x === null ? null : int(field(value, 'width'), 1, width - x)
  const h = y === null ? null : int(field(value, 'height'), 1, height - y)
  const facing = oneOf(DIRECTIONS, field(value, 'facing'))
  const rawCustomerFacing = field(value, 'customerFacing')
  const customerFacing =
    rawCustomerFacing === 'none' ? 'none' : oneOf(DIRECTIONS, rawCustomerFacing)
  const interactive = field(value, 'interactive')
  const slots = int(field(value, 'slots'), 0, NET_CONFIG.maxStationSlots)
  if (
    stationId === null ||
    !type ||
    x === null ||
    y === null ||
    w === null ||
    h === null ||
    !facing ||
    !customerFacing ||
    typeof interactive !== 'boolean' ||
    slots === null
  ) {
    return null
  }
  return {
    id: stationId,
    type,
    x,
    y,
    width: w,
    height: h,
    facing,
    customerFacing,
    interactive,
    slots,
  }
}

/** A store layout: a grid of at most `maxLayoutSide` tiles a side and stations inside it. */
export function decodeLayout(value: unknown): StoreLayout | null {
  if (!isObject(value)) return null
  const width = int(field(value, 'width'), 1, NET_CONFIG.maxLayoutSide)
  const height = int(field(value, 'height'), 1, NET_CONFIG.maxLayoutSide)
  const rawTiles = field(value, 'tiles')
  const rawStations = field(value, 'stations')
  if (width === null || height === null || !Array.isArray(rawTiles)) return null
  if (rawTiles.length !== width * height) return null
  if (!Array.isArray(rawStations) || rawStations.length > NET_CONFIG.maxStations) return null
  const tiles: Tile[] = []
  for (const raw of rawTiles) {
    const tile = decodeTile(raw)
    if (!tile) return null
    tiles.push(tile)
  }
  const stations: Station[] = []
  const ids = new Set<string>()
  for (const raw of rawStations) {
    const station = decodeStation(raw, width, height)
    if (!station || ids.has(station.id)) return null
    ids.add(station.id)
    stations.push(station)
  }
  return { width, height, tiles, stations }
}

function decodeDisposalConfirm(value: unknown, layout: StoreLayout): DisposalConfirm | null {
  if (!isObject(value)) return null
  const canId = id(field(value, 'canId'))
  const stationId = id(field(value, 'stationId'))
  const untilTick = int(field(value, 'untilTick'), 0, Number.MAX_SAFE_INTEGER)
  if (canId === null || stationId === null || untilTick === null) return null
  if (!layout.stations.some((s) => s.id === stationId)) return null
  return { canId, stationId, untilTick }
}

function decodePlayer(
  value: unknown,
  expectedId: PlayerId,
  layout: StoreLayout,
  config: Config
): Player | null {
  if (!isObject(value) || field(value, 'id') !== expectedId) return null
  const x = int(field(value, 'x'), 0, layout.width * config.positionScale)
  const y = int(field(value, 'y'), 0, layout.height * config.positionScale)
  const facingX = oneOf(AXES, field(value, 'facingX'))
  const facingY = oneOf(AXES, field(value, 'facingY'))
  const moving = field(value, 'moving')
  const rawConfirm = field(value, 'disposalConfirm')
  const disposalConfirm = rawConfirm === null ? null : decodeDisposalConfirm(rawConfirm, layout)
  if (x === null || y === null || facingX === undefined || facingY === undefined) return null
  if (typeof moving !== 'boolean' || (rawConfirm !== null && disposalConfirm === null)) return null
  return { id: expectedId, x, y, facingX, facingY, moving, disposalConfirm }
}

function decodeLocation(value: unknown, layout: StoreLayout): CanLocation | null {
  if (!isObject(value)) return null
  switch (field(value, 'kind')) {
    case 'player': {
      const playerId = oneOf(PLAYER_IDS, field(value, 'playerId'))
      return playerId ? { kind: 'player', playerId } : null
    }
    case 'slot': {
      const stationId = id(field(value, 'stationId'))
      const station = layout.stations.find((s) => s.id === stationId)
      if (!station) return null
      const slot = int(field(value, 'slot'), 0, station.slots - 1)
      return slot === null ? null : { kind: 'slot', stationId: station.id, slot }
    }
    default:
      return null
  }
}

const CAN_ID = /^can-([1-9][0-9]{0,15})$/

function decodeCan(value: unknown, layout: StoreLayout): { can: Can; number: number } | null {
  if (!isObject(value)) return null
  const canId = id(field(value, 'id'))
  const match = canId === null ? null : CAN_ID.exec(canId)
  const base = oneOf(CAN_BASES, field(value, 'base'))
  const state = oneOf(CAN_STATES, field(value, 'state'))
  const location = decodeLocation(field(value, 'location'), layout)
  if (canId === null || !match || !base || !state || !location) return null
  return { can: { id: canId, base, state, location }, number: Number(match[1]) }
}

/**
 * The snapshot state (everything but the layout), checked against the layout it belongs to:
 * both players in order and inside the store, cans with unique ids below `nextCanId`, every can
 * in a real slot or a player's hands, no slot or pair of hands holding two cans.
 */
export function decodeSnapshotState(
  value: unknown,
  layout: StoreLayout,
  config: Config = CONFIG
): SnapshotState | null {
  if (!isObject(value)) return null
  const tick = int(field(value, 'tick'), 0, Number.MAX_SAFE_INTEGER)
  const rawRng = field(value, 'rng')
  const seed = isObject(rawRng) ? int(field(rawRng, 'seed'), 0, 0xffffffff) : null
  const nextCanId = int(field(value, 'nextCanId'), 1, Number.MAX_SAFE_INTEGER)
  const rawPlayers = field(value, 'players')
  const rawCans = field(value, 'cans')
  if (tick === null || seed === null || nextCanId === null) return null
  if (!Array.isArray(rawPlayers) || rawPlayers.length !== PLAYER_IDS.length) return null
  if (!Array.isArray(rawCans) || rawCans.length > NET_CONFIG.maxCans) return null

  const players: Player[] = []
  for (const [index, raw] of rawPlayers.entries()) {
    const player = decodePlayer(raw, PLAYER_IDS[index], layout, config)
    if (!player) return null
    players.push(player)
  }

  const cans: Can[] = []
  const ids = new Set<string>()
  const places = new Set<string>()
  for (const raw of rawCans) {
    const decoded = decodeCan(raw, layout)
    if (!decoded || decoded.number >= nextCanId || ids.has(decoded.can.id)) return null
    const { location } = decoded.can
    const place =
      location.kind === 'player'
        ? `player:${location.playerId}`
        : `slot:${location.stationId}:${location.slot}`
    if (places.has(place)) return null
    ids.add(decoded.can.id)
    places.add(place)
    cans.push(decoded.can)
  }
  return { tick, rng: { seed }, players, cans, nextCanId }
}
