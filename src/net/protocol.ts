import {
  APRONS,
  CONFIG,
  FOCUS_ACTIONS,
  PLAYER_IDS,
  PRODUCT_IDS,
  QUICK_MESSAGE_IDS,
  isProductId,
  cleanName,
  isFields,
  ownField,
  wholeInRange,
  type Fields,
  toCanReview,
  toCartChange,
  toEndDayVote,
  toTutorialCommand,
  toClaim,
  toDayStep,
  toMachineMove,
  INGREDIENT_IDS,
  BASE_LIQUID_IDS,
  type Apron,
  type Axis,
  type CanReview,
  type CartChange,
  type Config,
  type DayStep,
  type EndDayVote,
  type TutorialCommand,
  type Focus,
  type PourId,
  type LobbyError,
  type LobbyPlayer,
  type LobbyRequest,
  type LobbyState,
  type MachineMove,
  type MenuScreen,
  type PauseState,
  type OrderClaim,
  type PingTarget,
  type PlayerAction,
  type PlayerId,
  type SheenId,
  type ProductId,
  type Signal,
  type StoreLayout,
} from '@/src/sim'
import { NET_CONFIG, PROTOCOL_VERSION } from './config'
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
   * The game's guest place is empty but held for the guest who dropped out; only their rejoin
   * token (kept in the browser they played from) gets it back.
   */
  | 'held'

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
   * The focus the guest saw when it pressed the key (`null` with no key command, and with the
   * mixer panel's commands). The host runs the command only if its own focus for the guest still
   * matches.
   */
  seenFocus: Focus | null
  /** With `interact` on the sheen supply: the sheen chosen in the picker. */
  sheen?: SheenId
  /** With `interact` at a warehouse shelf (5.10): the case or cartridge chosen in its picker. */
  supply?: ProductId
  /** True while the interact key is held (hammering); sent every tick it's down. */
  hold?: boolean
  /**
   * The canister key held at the mixer panel (5.4: hold to pour); sent every tick it's down, like
   * `hold`. The host pours one tick of it if the guest is at the panel.
   */
  pour?: PourId
  /**
   * True if the guest's pour was still flowing when it sent this input (5.11: it eases to a stop
   * over the inputs after the key is let go). Like a held key, such an input is never merged
   * with another or dropped, so the guest's pour lands where it predicted.
   */
  flowing?: boolean
  /** With `claimOrder`: the order and whether it's now the guest's ("mine"). */
  claim?: OrderClaim
  /** With `dayReady`: whether the guest is now ready to open, or to go on to the next day. */
  ready?: boolean
  /** With `dayReady`: the step the mark was made for (ignored by the host at any other). */
  readyFor?: DayStep
  /** With `reviewCan`: the can, whether it's kept, and the day whose review it was made at. */
  review?: CanReview
  /** With `cartChange`: packages added to the shared cart (or taken out) and the step it's for. */
  cart?: CartChange
  /** With `restock`: the step "Restock" was pressed at (ignored by the host at any other). */
  restock?: DayStep
  /** With `moveMachine`: the machine, where it goes and the step the move is for. */
  machine?: MachineMove
  /** With `endDay`: the day, and whether the guest now wants to end it early. */
  endDay?: EndDayVote
  /** With `tutorial`: the color book opened, or a skip, and the step it was for. */
  tutorial?: TutorialCommand
}

/** Guest → host. */
export type GuestMessage =
  /**
   * First message on a new connection. `token`, if the guest has one for this room, asks for its
   * place back (see `welcome`).
   */
  | { t: 'hello'; protocol: number; build: string; name: string; token?: string }
  /** A change the guest asks for in the lobby. */
  | { t: 'lobby'; request: LobbyRequest }
  /** One tick of input during the game. */
  | { t: 'input'; input: GuestInput }
  /** While the game is paused: the guest is (or is no longer) ready to carry on. */
  | { t: 'resumeReady'; ready: boolean }
  /**
   * During the game: the guest opened its game menu (`menu`), moved to Settings (`settings`), or
   * closed it (`null`). The host pauses for both while it's open and says why.
   */
  | { t: 'menu'; screen: MenuScreen | null }
  /**
   * During the game: the guest pinged something or sent a quick message. The host checks it
   * (known kind, the target exists, the guest's rate limit) and shows it; nothing is echoed back.
   */
  | { t: 'signal'; signal: Signal }
  /** A sign of life, sent every second (see `heartbeat.ts`). */
  | { t: 'ping' }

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
  /**
   * The guest is in: who they are and the lobby so far. `token` lets the guest reclaim this place
   * if its link drops (it keeps it for this room). `inGame` is true when the guest is taking its
   * place back in a running game: the game's snapshots follow, and no `start` comes.
   */
  | {
      t: 'welcome'
      protocol: number
      build: string
      playerId: PlayerId
      lobby: LobbyState
      token: string
      inGame: boolean
    }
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
  /** The game paused, or its pause changed; `null` when it carries on. */
  | { t: 'pause'; pause: PauseState | null }
  /**
   * The host saved the campaign: a copy for the guest to keep, as a save code (checked by the
   * guest's save layer when it reads it), so either player can host it next time.
   */
  | { t: 'campaignSaved'; code: string }
  /** The host closed the room on purpose (it is not coming back). The connection closes next. */
  | { t: 'closed' }
  /**
   * A newer connection took this guest's place with its token (the same player, from another
   * tab or after a link that only looked alive). The connection closes next.
   */
  | { t: 'replaced' }
  /** During the game: the host's player pinged something or sent a quick message. */
  | { t: 'signal'; signal: Signal }
  /** A sign of life, sent every second (see `heartbeat.ts`). */
  | { t: 'ping' }

export function encodeMessage(message: GuestMessage | HostMessage): string {
  return JSON.stringify(message)
}

const LOBBY_ERRORS: readonly LobbyError[] = ['unknownPlayer', 'emptyName', 'apronTaken', 'noApron']
const COMMANDS: readonly PlayerAction[] = ['interact']
const PANEL_COMMANDS: readonly PlayerAction[] = [
  'mixerCancel',
  'mixerEmpty',
  'mixerTake',
  'baseScoop',
]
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
  return isFields(value) ? value : null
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

/** A rejoin token: `rejoinTokenBytes` random bytes as lowercase hex. */
const TOKEN = new RegExp(`^[0-9a-f]{${NET_CONFIG.rejoinTokenBytes * 2}}$`)

/** Whether `value` is a well-formed rejoin token (the host's, or one kept by the guest). */
export function isRejoinToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN.test(value)
}

function rejoinToken(value: unknown): string | null {
  return isRejoinToken(value) ? value : null
}

/** Distinct player ids, in id order. */
function playerIds(value: unknown): PlayerId[] | null {
  if (!Array.isArray(value) || value.length > PLAYER_IDS.length) return null
  const ids: PlayerId[] = []
  for (const raw of value) {
    const id = playerId(raw)
    if (id === null || ids.includes(id)) return null
    ids.push(id)
  }
  return PLAYER_IDS.filter((id) => ids.includes(id))
}

/**
 * A pause as the host sends it: nobody both away and ready, nobody away with a menu open, Settings
 * only for players with a menu open, and a countdown only when all are in and every menu is
 * closed.
 */
function decodePause(value: unknown, config: Config): PauseState | null | undefined {
  if (value === null) return null
  if (!isFields(value)) return undefined
  const away = playerIds(ownField(value, 'away'))
  const ready = playerIds(ownField(value, 'ready'))
  const menu = playerIds(ownField(value, 'menu'))
  const settings = playerIds(ownField(value, 'settings'))
  const rawCountdown = ownField(value, 'countdown')
  const countdown =
    rawCountdown === null
      ? null
      : typeof rawCountdown === 'number' &&
          Number.isInteger(rawCountdown) &&
          rawCountdown >= 1 &&
          rawCountdown <= config.resumeCountdownSeconds
        ? rawCountdown
        : undefined
  if (!away || !ready || !menu || !settings || countdown === undefined) return undefined
  if (ready.some((id) => away.includes(id))) return undefined
  if (menu.some((id) => away.includes(id))) return undefined
  if (settings.some((id) => !menu.includes(id))) return undefined
  if (countdown !== null && (away.length > 0 || menu.length > 0)) return undefined
  return { away, ready, countdown, menu, settings }
}

function decodeLobbyRequest(value: unknown): LobbyRequest | null {
  if (!isFields(value)) return null
  switch (ownField(value, 'kind')) {
    case 'setName': {
      const name = shortString(ownField(value, 'name'))
      return name === null ? null : { kind: 'setName', name }
    }
    case 'pickApron': {
      const apron = apronOrNull(ownField(value, 'apron'))
      return apron === undefined ? null : { kind: 'pickApron', apron }
    }
    case 'setReady': {
      const ready = ownField(value, 'ready')
      return typeof ready === 'boolean' ? { kind: 'setReady', ready } : null
    }
    default:
      return null
  }
}

/** A lobby as sent by the host: one or two players with distinct ids, names cleaned again. */
function decodeLobby(value: unknown, config: Config): LobbyState | null {
  if (!isFields(value)) return null
  const raw = ownField(value, 'players')
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 2) return null
  const players: LobbyPlayer[] = []
  for (const entry of raw) {
    if (!isFields(entry)) return null
    const id = playerId(ownField(entry, 'id'))
    const rawName = shortString(ownField(entry, 'name'))
    const apron = apronOrNull(ownField(entry, 'apron'))
    const ready = ownField(entry, 'ready')
    if (id === null || rawName === null || apron === undefined || typeof ready !== 'boolean') {
      return null
    }
    const name = cleanName(rawName, config)
    if (!name || players.some((p) => p.id === id)) return null
    if (apron !== null && players.some((p) => p.apron === apron)) return null
    players.push({ id, name, apron, ready })
  }
  // A tutorial room says so (5.5); a campaign room has no such field.
  const tutorial = ownField(value, 'tutorial')
  if (tutorial === undefined) return { players }
  return tutorial === true ? { players, tutorial: true } : null
}

function decodeFocus(value: unknown): Focus | null {
  if (!isFields(value)) return null
  const stationId = shortString(ownField(value, 'stationId'))
  const rawSlot = ownField(value, 'slot')
  const slot =
    rawSlot === null
      ? null
      : typeof rawSlot === 'number' &&
          Number.isInteger(rawSlot) &&
          rawSlot >= 0 &&
          rawSlot < NET_CONFIG.maxStationSlots
        ? rawSlot
        : undefined
  const action = FOCUS_ACTIONS.find((a) => a === ownField(value, 'action'))
  if (!stationId || slot === undefined || !action) return null
  return { stationId, slot, action }
}

/**
 * One tick of guest input: a positive sequence number, axes of exactly -1, 0 or 1, and either no
 * command, a key command with the focus it was meant for (a command without one is meaningless,
 * since the host checks it, so the whole input is refused; choosing a sheen also names the sheen,
 * and taking from a warehouse shelf may name the case or cartridge, a product),
 * or a mixer panel command with no focus, an order claim with no focus (an order number from 1 and whether it's now the
 * guest's), or a day ready mark with no focus (`ready`, a boolean), or a round-end review mark with
 * no focus (`review`: a day, a can id and whether it's kept), or a shopping cart change with no
 * focus (`cart`: a day step, a product, a package size and a number of packages), or a restock with
 * no focus (`restock`: a day step), or a machine move
 * with no focus (`machine`: a day step, a station id, a tile inside the largest layout and a side).
 * `hold` (interact held down, for hammering) and `flowing` (the pour easing to a stop) are
 * missing, `false` or `true`, and `pour` (a canister key held at the mixer panel) is missing or a
 * known ingredient, with any of these; anything else refuses the input.
 */
function decodeGuestInput(value: unknown): GuestInput | null {
  if (!isFields(value)) return null
  const hold = ownField(value, 'hold')
  if (hold !== undefined && typeof hold !== 'boolean') return null
  const flowing = ownField(value, 'flowing')
  if (flowing !== undefined && typeof flowing !== 'boolean') return null
  const rawPour = ownField(value, 'pour')
  const pour = [...INGREDIENT_IDS, ...BASE_LIQUID_IDS].find((i) => i === rawPour)
  if (rawPour !== undefined && !pour) return null
  const input = decodeInputCommand(value)
  if (!input) return null
  return {
    ...input,
    ...(hold === true ? { hold: true } : {}),
    ...(pour ? { pour } : {}),
    ...(flowing === true ? { flowing: true } : {}),
  }
}

/** `decodeGuestInput` without `hold`, `pour` and `flowing`. */
function decodeInputCommand(value: Fields): GuestInput | null {
  const seq = ownField(value, 'seq')
  const moveX = AXES.find((a) => a === ownField(value, 'moveX'))
  const moveY = AXES.find((a) => a === ownField(value, 'moveY'))
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) return null
  if (moveX === undefined || moveY === undefined) return null
  const rawAction = ownField(value, 'action')
  if (rawAction === 'none' || rawAction === undefined) {
    return { seq, moveX, moveY, action: 'none', seenFocus: null }
  }
  if (rawAction === 'dayReady') {
    const ready = ownField(value, 'ready')
    const readyFor = toDayStep(ownField(value, 'readyFor'))
    if (ownField(value, 'seenFocus') !== null || typeof ready !== 'boolean' || !readyFor)
      return null
    if (readyFor.day > NET_CONFIG.maxDay) return null
    return { seq, moveX, moveY, action: 'dayReady', seenFocus: null, ready, readyFor }
  }
  if (rawAction === 'reviewCan') {
    const review = toCanReview(ownField(value, 'review'))
    if (ownField(value, 'seenFocus') !== null || !review || review.day > NET_CONFIG.maxDay)
      return null
    return { seq, moveX, moveY, action: 'reviewCan', seenFocus: null, review }
  }
  if (rawAction === 'cartChange') {
    const cart = toCartChange(ownField(value, 'cart'), CONFIG.purchasing.maxPacksPerLine)
    if (ownField(value, 'seenFocus') !== null || !cart || cart.step.day > NET_CONFIG.maxDay)
      return null
    return { seq, moveX, moveY, action: 'cartChange', seenFocus: null, cart }
  }
  if (rawAction === 'restock') {
    const restock = toDayStep(ownField(value, 'restock'))
    if (ownField(value, 'seenFocus') !== null || !restock || restock.day > NET_CONFIG.maxDay) {
      return null
    }
    return { seq, moveX, moveY, action: 'restock', seenFocus: null, restock }
  }
  if (rawAction === 'moveMachine') {
    const machine = toMachineMove(ownField(value, 'machine'), NET_CONFIG.maxLayoutSide - 1)
    if (ownField(value, 'seenFocus') !== null || !machine || machine.step.day > NET_CONFIG.maxDay) {
      return null
    }
    return { seq, moveX, moveY, action: 'moveMachine', seenFocus: null, machine }
  }
  if (rawAction === 'endDay') {
    const endDay = toEndDayVote(ownField(value, 'endDay'))
    if (ownField(value, 'seenFocus') !== null || !endDay || endDay.day > NET_CONFIG.maxDay)
      return null
    return { seq, moveX, moveY, action: 'endDay', seenFocus: null, endDay }
  }
  if (rawAction === 'tutorial') {
    const tutorial = toTutorialCommand(ownField(value, 'tutorial'))
    if (ownField(value, 'seenFocus') !== null || !tutorial) return null
    return { seq, moveX, moveY, action: 'tutorial', seenFocus: null, tutorial }
  }
  if (rawAction === 'claimOrder') {
    if (ownField(value, 'seenFocus') !== null) return null
    const claim = toClaim(ownField(value, 'claim'))
    return claim ? { seq, moveX, moveY, action: 'claimOrder', seenFocus: null, claim } : null
  }
  const panelAction = PANEL_COMMANDS.find((c) => c === rawAction)
  if (panelAction) {
    if (ownField(value, 'seenFocus') !== null) return null
    return { seq, moveX, moveY, action: panelAction, seenFocus: null }
  }
  const action = COMMANDS.find((c) => c === rawAction)
  const seenFocus = decodeFocus(ownField(value, 'seenFocus'))
  if (!action || !seenFocus) return null
  if (seenFocus.action === 'unavailable') return null
  if (seenFocus.action === 'takeSupply') {
    // 5.10: the case or cartridge chosen in the warehouse shelf's picker (none for can cases).
    const supply = ownField(value, 'supply')
    if (supply === undefined) return { seq, moveX, moveY, action, seenFocus }
    return isProductId(supply) ? { seq, moveX, moveY, action, seenFocus, supply } : null
  }
  return { seq, moveX, moveY, action, seenFocus }
}

function signalId(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= NET_CONFIG.maxSignalIdChars
    ? value
    : null
}

/**
 * A ping target's shape: a known kind with its fields (ids of bounded length, a slot below
 * `maxStationSlots` or `null`, an order number from 1, a known supply, a tile inside the largest
 * layout). Whether it exists is the receiver's check (`pingTargetProblem`).
 */
function decodePingTarget(value: unknown): PingTarget | null {
  if (!isFields(value)) return null
  switch (ownField(value, 'kind')) {
    case 'customer': {
      const customerId = signalId(ownField(value, 'customerId'))
      return customerId === null ? null : { kind: 'customer', customerId }
    }
    case 'station': {
      const stationId = signalId(ownField(value, 'stationId'))
      const rawSlot = ownField(value, 'slot')
      const slot =
        rawSlot === null ? null : wholeInRange(rawSlot, 0, NET_CONFIG.maxStationSlots - 1)
      if (stationId === null || (rawSlot !== null && slot === null)) return null
      return { kind: 'station', stationId, slot }
    }
    case 'order': {
      const orderNumber = wholeInRange(ownField(value, 'orderNumber'), 1, Number.MAX_SAFE_INTEGER)
      return orderNumber === null ? null : { kind: 'order', orderNumber }
    }
    case 'shortage': {
      const product = PRODUCT_IDS.find((p) => p === ownField(value, 'product'))
      return product ? { kind: 'shortage', product } : null
    }
    case 'location': {
      const x = wholeInRange(ownField(value, 'x'), 0, NET_CONFIG.maxLayoutSide - 1)
      const y = wholeInRange(ownField(value, 'y'), 0, NET_CONFIG.maxLayoutSide - 1)
      return x === null || y === null ? null : { kind: 'location', x, y }
    }
    default:
      return null
  }
}

/** A ping (with a target) or a quick message (a known one, with a target or `null`). */
export function decodeSignal(value: unknown): Signal | null {
  if (!isFields(value)) return null
  const rawTarget = ownField(value, 'target')
  switch (ownField(value, 'kind')) {
    case 'ping': {
      const target = decodePingTarget(rawTarget)
      return target && { kind: 'ping', target }
    }
    case 'message': {
      const message = QUICK_MESSAGE_IDS.find((m) => m === ownField(value, 'message'))
      const target = rawTarget === null ? null : decodePingTarget(rawTarget)
      if (!message || (rawTarget !== null && target === null)) return null
      return { kind: 'message', message, target }
    }
    default:
      return null
  }
}

/** Decodes a message from the guest, or returns `null` if it isn't a valid one. */
export function decodeGuestMessage(data: unknown): GuestMessage | null {
  const fields = parseObject(data)
  if (!fields) return null
  switch (ownField(fields, 't')) {
    case 'hello': {
      const protocol = protocolNumber(ownField(fields, 'protocol'))
      const build = shortString(ownField(fields, 'build'))
      // A missing name is fine (the host picks a default); a malformed one is not.
      const rawName = ownField(fields, 'name')
      const name = rawName === undefined ? '' : shortString(rawName)
      if (protocol === null || build === null || name === null) return null
      // A missing or malformed token is no token: the guest just can't reclaim a place.
      const token = rejoinToken(ownField(fields, 'token'))
      return token === null
        ? { t: 'hello', protocol, build, name }
        : { t: 'hello', protocol, build, name, token }
    }
    case 'lobby': {
      const request = decodeLobbyRequest(ownField(fields, 'request'))
      return request && { t: 'lobby', request }
    }
    case 'input': {
      const input = decodeGuestInput(ownField(fields, 'input'))
      return input && { t: 'input', input }
    }
    case 'resumeReady': {
      const ready = ownField(fields, 'ready')
      return typeof ready === 'boolean' ? { t: 'resumeReady', ready } : null
    }
    case 'menu': {
      const screen = ownField(fields, 'screen')
      return screen === null || screen === 'menu' || screen === 'settings'
        ? { t: 'menu', screen }
        : null
    }
    case 'signal': {
      const signal = decodeSignal(ownField(fields, 'signal'))
      return signal && { t: 'signal', signal }
    }
    case 'ping':
      return { t: 'ping' }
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
  switch (ownField(fields, 't')) {
    case 'welcome': {
      const protocol = protocolNumber(ownField(fields, 'protocol'))
      const build = shortString(ownField(fields, 'build'))
      // A welcome from another protocol version may be shaped differently; all that matters is
      // that the two can't play together, which reads the same as a refusal.
      if (protocol !== null && build !== null && protocol !== PROTOCOL_VERSION) {
        return { t: 'refused', reason: 'version', protocol, build }
      }
      const id = playerId(ownField(fields, 'playerId'))
      const lobby = decodeLobby(ownField(fields, 'lobby'), config)
      const token = rejoinToken(ownField(fields, 'token'))
      const inGame = ownField(fields, 'inGame')
      if (protocol === null || build === null || id === null || lobby === null) return null
      if (token === null || typeof inGame !== 'boolean') return null
      if (!lobby.players.some((p) => p.id === id)) return null
      return { t: 'welcome', protocol, build, playerId: id, lobby, token, inGame }
    }
    case 'refused': {
      const reason = ownField(fields, 'reason')
      const protocol = protocolNumber(ownField(fields, 'protocol'))
      const build = shortString(ownField(fields, 'build'))
      if (protocol === null || build === null) return null
      // An unknown reason from a newer host still means "refused"; treat it as a version gap.
      return {
        t: 'refused',
        reason: reason === 'full' || reason === 'held' ? reason : 'version',
        protocol,
        build,
      }
    }
    case 'lobbyRejected': {
      const error = LOBBY_ERRORS.find((e) => e === ownField(fields, 'error'))
      return error ? { t: 'lobbyRejected', error } : null
    }
    case 'lobbyState':
    case 'start': {
      const lobby = decodeLobby(ownField(fields, 'lobby'), config)
      if (!lobby) return null
      return ownField(fields, 't') === 'start' ? { t: 'start', lobby } : { t: 'lobbyState', lobby }
    }
    case 'snapshot': {
      const ack = ownField(fields, 'ack')
      if (typeof ack !== 'number' || !Number.isSafeInteger(ack) || ack < 0) return null
      const rawLayout = ownField(fields, 'layout')
      const sent =
        rawLayout === null || rawLayout === undefined ? null : decodeLayout(rawLayout, config)
      if (rawLayout !== null && rawLayout !== undefined && !sent) return null
      const against = sent ?? layout
      if (!against) return null
      const state = decodeSnapshotState(ownField(fields, 'state'), against, config)
      return state && { t: 'snapshot', ack, layout: sent, state }
    }
    case 'pause': {
      const pause = decodePause(ownField(fields, 'pause'), config)
      return pause === undefined ? null : { t: 'pause', pause }
    }
    case 'campaignSaved': {
      const code = ownField(fields, 'code')
      return typeof code === 'string' &&
        code.length > 0 &&
        code.length <= NET_CONFIG.maxSaveCodeChars
        ? { t: 'campaignSaved', code }
        : null
    }
    case 'closed':
      return { t: 'closed' }
    case 'replaced':
      return { t: 'replaced' }
    case 'signal': {
      const signal = decodeSignal(ownField(fields, 'signal'))
      return signal && { t: 'signal', signal }
    }
    case 'ping':
      return { t: 'ping' }
    default:
      return null
  }
}
