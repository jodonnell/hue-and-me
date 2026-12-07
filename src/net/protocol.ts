import {
  APRONS,
  CONFIG,
  FOCUS_ACTION_COMMAND,
  FOCUS_ACTIONS,
  cleanName,
  type Apron,
  type Axis,
  type Config,
  type Focus,
  type LobbyError,
  type LobbyPlayer,
  type LobbyRequest,
  type LobbyState,
  type PlayerAction,
  type PlayerId,
  type StoreLayout,
} from '@/src/sim'
import { NET_CONFIG } from './config'
import { decodeLayout, decodeSnapshotState, type SnapshotState } from './gameCodec'

/*
 * The message protocol between host and guest.
 *
 * Every message is a JSON object with a `t` (type) field, sent as a string. Incoming data is
 * untrusted: `decodeGuestMessage` and `decodeHostMessage` accept only well-formed messages of
 * known types and build fresh objects from the fields they expect, so unknown fields (including
 * `__proto__`) never get through. They return `null` for anything else and never throw.
 *
 * `hello` and `refused` must keep their shape across protocol versions: they are how two
 * mismatched versions find out they don't match.
 */

/** Why the host turned a guest away. */
export type RefusalReason =
  /** Different protocol versions. */
  | 'version'
  /** The room already has a guest (or the game has started). */
  | 'full'

/**
 * The guest's input for one of its ticks. Inputs are numbered from 1 so the host can drop late or
 * repeated ones, run each command at most once, and acknowledge how far it got.
 */
export interface GuestInput {
  seq: number
  moveX: Axis
  moveY: Axis
  /** At most one command per tick. */
  action: PlayerAction
  /**
   * The focus the guest saw when it pressed the key (`null` with no command). The host runs the
   * command only if its own focus for the guest still matches.
   */
  seenFocus: Focus | null
}

/** Guest → host. */
export type GuestMessage =
  /** First message on a new connection. */
  | { t: 'hello'; protocol: number; build: string; name: string }
  /** A change the guest asks for in the lobby. */
  | { t: 'lobby'; request: LobbyRequest }
  /** One tick of input during the game. */
  | { t: 'input'; input: GuestInput }

/** The host's game state after one of its ticks. */
export interface Snapshot {
  /** The last guest input (`seq`) the host has used, or 0 for none yet. */
  ack: number
  /** The store layout: sent with the first snapshot and whenever it changes, otherwise `null`. */
  layout: StoreLayout | null
  state: SnapshotState
}

/** Host → guest. */
export type HostMessage =
  /** The guest is in: who they are and the lobby so far. */
  | { t: 'welcome'; protocol: number; build: string; playerId: PlayerId; lobby: LobbyState }
  /** The guest can't join; the host closes the connection shortly after. */
  | { t: 'refused'; reason: RefusalReason; protocol: number; build: string }
  /** The lobby changed. */
  | { t: 'lobbyState'; lobby: LobbyState }
  /** The host started the game with these players. */
  | { t: 'start'; lobby: LobbyState }
  /** The host refused the guest's last lobby request (a `lobbyState` follows). */
  | { t: 'lobbyRejected'; error: LobbyError }
  /** The game as the host has it, sent after its ticks. */
  | ({ t: 'snapshot' } & Snapshot)

export function encodeMessage(message: GuestMessage | HostMessage): string {
  return JSON.stringify(message)
}

type Fields = Record<string, unknown>

const LOBBY_ERRORS: readonly LobbyError[] = ['unknownPlayer', 'emptyName', 'apronTaken', 'noApron']
const COMMANDS: readonly PlayerAction[] = ['interact', 'pickUpPlace']
const AXES: readonly Axis[] = [-1, 0, 1]

/** Parses a JSON object from untrusted data, or returns `null`. */
function parseObject(data: unknown): Fields | null {
  if (typeof data !== 'string' || data.length > NET_CONFIG.maxMessageChars) return null
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  return isObject(value) ? value : null
}

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** An own field (never one inherited through the prototype). */
function field(fields: Fields, key: string): unknown {
  return Object.hasOwn(fields, key) ? fields[key] : undefined
}

function shortString(value: unknown): string | null {
  return typeof value === 'string' && value.length <= NET_CONFIG.maxFieldChars ? value : null
}

function protocolNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function apronOrNull(value: unknown): Apron | null | undefined {
  if (value === null) return null
  return APRONS.find((apron) => apron === value)
}

function playerId(value: unknown): PlayerId | null {
  return value === 'p1' || value === 'p2' ? value : null
}

function decodeLobbyRequest(value: unknown): LobbyRequest | null {
  if (!isObject(value)) return null
  switch (field(value, 'kind')) {
    case 'setName': {
      const name = shortString(field(value, 'name'))
      return name === null ? null : { kind: 'setName', name }
    }
    case 'pickApron': {
      const apron = apronOrNull(field(value, 'apron'))
      return apron === undefined ? null : { kind: 'pickApron', apron }
    }
    case 'setReady': {
      const ready = field(value, 'ready')
      return typeof ready === 'boolean' ? { kind: 'setReady', ready } : null
    }
    default:
      return null
  }
}

/** A lobby as sent by the host: one or two players with distinct ids, names cleaned again. */
function decodeLobby(value: unknown, config: Config): LobbyState | null {
  if (!isObject(value)) return null
  const raw = field(value, 'players')
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 2) return null
  const players: LobbyPlayer[] = []
  for (const entry of raw) {
    if (!isObject(entry)) return null
    const id = playerId(field(entry, 'id'))
    const rawName = shortString(field(entry, 'name'))
    const apron = apronOrNull(field(entry, 'apron'))
    const ready = field(entry, 'ready')
    if (id === null || rawName === null || apron === undefined || typeof ready !== 'boolean') {
      return null
    }
    const name = cleanName(rawName, config)
    if (!name || players.some((p) => p.id === id)) return null
    if (apron !== null && players.some((p) => p.apron === apron)) return null
    players.push({ id, name, apron, ready })
  }
  return { players }
}

function decodeFocus(value: unknown): Focus | null {
  if (!isObject(value)) return null
  const stationId = shortString(field(value, 'stationId'))
  const rawSlot = field(value, 'slot')
  const slot =
    rawSlot === null
      ? null
      : typeof rawSlot === 'number' &&
          Number.isInteger(rawSlot) &&
          rawSlot >= 0 &&
          rawSlot < NET_CONFIG.maxStationSlots
        ? rawSlot
        : undefined
  const action = FOCUS_ACTIONS.find((a) => a === field(value, 'action'))
  if (!stationId || slot === undefined || !action) return null
  return { stationId, slot, action }
}

/**
 * One tick of guest input: a positive sequence number, axes of exactly -1, 0 or 1, and either no
 * command or a command with the focus it was meant for (a command without one is meaningless,
 * since the host checks it, so the whole input is refused).
 */
function decodeGuestInput(value: unknown): GuestInput | null {
  if (!isObject(value)) return null
  const seq = field(value, 'seq')
  const moveX = AXES.find((a) => a === field(value, 'moveX'))
  const moveY = AXES.find((a) => a === field(value, 'moveY'))
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) return null
  if (moveX === undefined || moveY === undefined) return null
  const rawAction = field(value, 'action')
  if (rawAction === 'none' || rawAction === undefined) {
    return { seq, moveX, moveY, action: 'none', seenFocus: null }
  }
  const action = COMMANDS.find((c) => c === rawAction)
  const seenFocus = decodeFocus(field(value, 'seenFocus'))
  if (!action || !seenFocus || FOCUS_ACTION_COMMAND[seenFocus.action] !== action) return null
  return { seq, moveX, moveY, action, seenFocus }
}

/** Decodes a message from the guest, or returns `null` if it isn't a valid one. */
export function decodeGuestMessage(data: unknown): GuestMessage | null {
  const fields = parseObject(data)
  if (!fields) return null
  switch (field(fields, 't')) {
    case 'hello': {
      const protocol = protocolNumber(field(fields, 'protocol'))
      const build = shortString(field(fields, 'build'))
      // A missing name is fine (the host picks a default); a malformed one is not.
      const rawName = field(fields, 'name')
      const name = rawName === undefined ? '' : shortString(rawName)
      if (protocol === null || build === null || name === null) return null
      return { t: 'hello', protocol, build, name }
    }
    case 'lobby': {
      const request = decodeLobbyRequest(field(fields, 'request'))
      return request && { t: 'lobby', request }
    }
    case 'input': {
      const input = decodeGuestInput(field(fields, 'input'))
      return input && { t: 'input', input }
    }
    default:
      return null
  }
}

/**
 * Decodes a message from the host, or returns `null` if it isn't a valid one. A snapshot is
 * checked against the layout it carries or, if it carries none, against `layout` (the guest's
 * current one); without either it is refused.
 */
export function decodeHostMessage(
  data: unknown,
  config: Config = CONFIG,
  layout: StoreLayout | null = null
): HostMessage | null {
  const fields = parseObject(data)
  if (!fields) return null
  switch (field(fields, 't')) {
    case 'welcome': {
      const protocol = protocolNumber(field(fields, 'protocol'))
      const build = shortString(field(fields, 'build'))
      const id = playerId(field(fields, 'playerId'))
      const lobby = decodeLobby(field(fields, 'lobby'), config)
      if (protocol === null || build === null || id === null || lobby === null) return null
      if (!lobby.players.some((p) => p.id === id)) return null
      return { t: 'welcome', protocol, build, playerId: id, lobby }
    }
    case 'refused': {
      const reason = field(fields, 'reason')
      const protocol = protocolNumber(field(fields, 'protocol'))
      const build = shortString(field(fields, 'build'))
      if (protocol === null || build === null) return null
      // An unknown reason from a newer host still means "refused"; treat it as a version gap.
      return { t: 'refused', reason: reason === 'full' ? 'full' : 'version', protocol, build }
    }
    case 'lobbyRejected': {
      const error = LOBBY_ERRORS.find((e) => e === field(fields, 'error'))
      return error ? { t: 'lobbyRejected', error } : null
    }
    case 'lobbyState':
    case 'start': {
      const lobby = decodeLobby(field(fields, 'lobby'), config)
      if (!lobby) return null
      return field(fields, 't') === 'start' ? { t: 'start', lobby } : { t: 'lobbyState', lobby }
    }
    case 'snapshot': {
      const ack = field(fields, 'ack')
      if (typeof ack !== 'number' || !Number.isSafeInteger(ack) || ack < 0) return null
      const rawLayout = field(fields, 'layout')
      const sent = rawLayout === null || rawLayout === undefined ? null : decodeLayout(rawLayout)
      if (rawLayout !== null && rawLayout !== undefined && !sent) return null
      const against = sent ?? layout
      if (!against) return null
      const state = decodeSnapshotState(field(fields, 'state'), against, config)
      return state && { t: 'snapshot', ack, layout: sent, state }
    }
    default:
      return null
  }
}
