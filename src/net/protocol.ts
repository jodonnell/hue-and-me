import {
  APRONS,
  CONFIG,
  cleanName,
  type Apron,
  type Config,
  type LobbyError,
  type LobbyPlayer,
  type LobbyRequest,
  type LobbyState,
  type PlayerId,
} from '@/src/sim'
import { NET_CONFIG } from './config'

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

/** Guest → host. */
export type GuestMessage =
  /** First message on a new connection. */
  | { t: 'hello'; protocol: number; build: string; name: string }
  /** A change the guest asks for in the lobby. */
  | { t: 'lobby'; request: LobbyRequest }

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

export function encodeMessage(message: GuestMessage | HostMessage): string {
  return JSON.stringify(message)
}

type Fields = Record<string, unknown>

const LOBBY_ERRORS: readonly LobbyError[] = ['unknownPlayer', 'emptyName', 'apronTaken', 'noApron']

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
    default:
      return null
  }
}

/** Decodes a message from the host, or returns `null` if it isn't a valid one. */
export function decodeHostMessage(data: unknown, config: Config = CONFIG): HostMessage | null {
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
    default:
      return null
  }
}
