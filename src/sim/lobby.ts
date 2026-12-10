import { CONFIG, type Config } from './config'
import type { PlayerId } from './types'

/*
 * Lobby rules: the pre-game room where both players pick a name and an apron and get ready.
 *
 * Pure functions over plain data. The host owns the lobby: it applies its own changes and the
 * guest's requests through `applyLobbyRequest`, then sends the result to the guest. Nothing here
 * knows about connections; the session layer wires it to the network.
 */

/** The two employee aprons. Each player wears one; no two players wear the same. */
export type Apron = 'teal' | 'orange'

export const APRONS: readonly Apron[] = ['teal', 'orange']

export interface LobbyPlayer {
  id: PlayerId
  /** Cleaned with `cleanName`; never empty. */
  name: string
  /** `null` while the player has taken their apron off to let the partner have it. */
  apron: Apron | null
  ready: boolean
}

export interface LobbyState {
  /** The host (`p1`) first, then the guest (`p2`) once one has joined. */
  players: LobbyPlayer[]
  /**
   * Present (and true) when the host chose to play the tutorial (5.5) rather than a campaign;
   * absent otherwise.
   */
  tutorial?: true
}

/**
 * The host chooses the tutorial (or a campaign) for the room. A change clears both players'
 * ready marks, so each agrees to what they'll play.
 */
export function setLobbyTutorial(state: LobbyState, tutorial: boolean): LobbyState {
  if ((state.tutorial === true) === tutorial) return state
  const players = state.players.map((p) => (p.ready ? { ...p, ready: false } : p))
  return tutorial ? { players, tutorial: true } : { players }
}

/** A change one player asks for. The host checks it with `applyLobbyRequest`. */
export type LobbyRequest =
  | { kind: 'setName'; name: string }
  | { kind: 'pickApron'; apron: Apron | null }
  | { kind: 'setReady'; ready: boolean }

/** Why a lobby request was refused. */
export type LobbyError =
  /** No such player in the lobby. */
  | 'unknownPlayer'
  /** The name is empty once cleaned. */
  | 'emptyName'
  /** The partner is wearing that apron. */
  | 'apronTaken'
  /** Getting ready needs an apron. */
  | 'noApron'

export interface LobbyResult {
  /** The new lobby, or the same object if the request changed nothing or was refused. */
  state: LobbyState
  error: LobbyError | null
}

/** Shown until a player types their own name. */
export const DEFAULT_PLAYER_NAMES: Readonly<Record<PlayerId, string>> = {
  p1: 'Player 1',
  p2: 'Player 2',
}

/**
 * Control characters, format characters (zero-width spaces and joiners, text-direction marks
 * and overrides, soft hyphens, ...) and line/paragraph separators.
 */
const UNSAFE_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

/** A name needs at least one letter or number (not only spaces, punctuation or symbols). */
const NAME_CONTENT = /[\p{L}\p{N}]/u

/**
 * Cleans a typed player name: drops control and format characters, folds runs of whitespace
 * into one space, trims, and cuts it to `nameMaxLength` characters. Returns '' if no letter or
 * number is left.
 */
export function cleanName(raw: string, config: Config = CONFIG): string {
  const name = cleanText(raw, config.nameMaxLength)
  return NAME_CONTENT.test(name) ? name : ''
}

/**
 * Cleans typed text as names are cleaned: drops control and format characters, folds runs of
 * whitespace into one space, trims, and cuts it to `maxChars` characters ('' if blank).
 */
export function cleanText(raw: string, maxChars: number): string {
  const folded = raw.replace(UNSAFE_CHARACTERS, '').replace(/\s+/gu, ' ').trim()
  // Cut by code point so a surrogate pair is never split in half.
  return Array.from(folded).slice(0, maxChars).join('').trim()
}

/** A cleaned name, or the player's default name if nothing is left. */
function nameOrDefault(raw: string, id: PlayerId, config: Config): string {
  return cleanName(raw, config) || DEFAULT_PLAYER_NAMES[id]
}

/** A new lobby with only the host, in the first apron. */
export function createLobby(hostName: string, config: Config = CONFIG): LobbyState {
  return {
    players: [
      { id: 'p1', name: nameOrDefault(hostName, 'p1', config), apron: APRONS[0], ready: false },
    ],
  }
}

/**
 * A new lobby with only the host, wearing `apron` (a continued campaign: the host plays the
 * character they had last time).
 */
export function createLobbyAs(hostName: string, apron: Apron, config: Config = CONFIG): LobbyState {
  return {
    players: [{ id: 'p1', name: nameOrDefault(hostName, 'p1', config), apron, ready: false }],
  }
}

/** `preferred` if nobody else wears it, otherwise the first apron nobody else wears, or `null`. */
function freeApron(state: LobbyState, forId: PlayerId, preferred?: Apron): Apron | null {
  const taken = new Set(state.players.filter((p) => p.id !== forId).map((p) => p.apron))
  if (preferred && !taken.has(preferred)) return preferred
  return APRONS.find((apron) => !taken.has(apron)) ?? null
}

/**
 * Adds a player (or replaces one with the same id), not ready, wearing `preferred` if it is free
 * (a continued campaign), otherwise the first free apron. Players stay in id order.
 */
export function addLobbyPlayer(
  state: LobbyState,
  id: PlayerId,
  name: string,
  config: Config = CONFIG,
  preferred?: Apron
): LobbyState {
  const player: LobbyPlayer = {
    id,
    name: nameOrDefault(name, id, config),
    apron: freeApron(state, id, preferred),
    ready: false,
  }
  const players = [...state.players.filter((p) => p.id !== id), player]
  players.sort((a, b) => a.id.localeCompare(b.id))
  return { ...state, players }
}

/** Removes a player (e.g. the guest left). Returns the same object if they weren't there. */
export function removeLobbyPlayer(state: LobbyState, id: PlayerId): LobbyState {
  if (!state.players.some((p) => p.id === id)) return state
  return { ...state, players: state.players.filter((p) => p.id !== id) }
}

function refuse(state: LobbyState, error: LobbyError): LobbyResult {
  return { state, error }
}

function update(state: LobbyState, id: PlayerId, change: Partial<LobbyPlayer>): LobbyResult {
  const before = state.players.find((p) => p.id === id)
  if (before && Object.entries(change).every(([k, v]) => before[k as keyof LobbyPlayer] === v)) {
    return { state, error: null }
  }
  return {
    state: { ...state, players: state.players.map((p) => (p.id === id ? { ...p, ...change } : p)) },
    error: null,
  }
}

/**
 * Applies one player's request. Changing your name or apron takes your ready mark off, so the
 * partner always sees what they're agreeing to. Picking the apron your partner wears is refused;
 * `apron: null` takes yours off so the two of you can swap.
 */
export function applyLobbyRequest(
  state: LobbyState,
  id: PlayerId,
  request: LobbyRequest,
  config: Config = CONFIG
): LobbyResult {
  const player = state.players.find((p) => p.id === id)
  if (!player) return refuse(state, 'unknownPlayer')
  switch (request.kind) {
    case 'setName': {
      const name = cleanName(request.name, config)
      if (!name) return refuse(state, 'emptyName')
      if (name === player.name) return { state, error: null }
      return update(state, id, { name, ready: false })
    }
    case 'pickApron': {
      if (request.apron === player.apron) return { state, error: null }
      if (
        request.apron !== null &&
        state.players.some((p) => p.id !== id && p.apron === request.apron)
      ) {
        return refuse(state, 'apronTaken')
      }
      return update(state, id, { apron: request.apron, ready: false })
    }
    case 'setReady': {
      if (request.ready && player.apron === null) return refuse(state, 'noApron')
      return update(state, id, { ready: request.ready })
    }
  }
}

/** True when both players are in the lobby, wear different aprons and are ready. */
export function lobbyCanStart(state: LobbyState): boolean {
  if (state.players.length !== 2) return false
  const [a, b] = state.players
  return (
    a.id !== b.id &&
    a.apron !== null &&
    b.apron !== null &&
    a.apron !== b.apron &&
    a.ready &&
    b.ready &&
    a.name.length > 0 &&
    b.name.length > 0
  )
}
