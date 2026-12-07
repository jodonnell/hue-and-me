import {
  BUILD_VERSION,
  NET_CONFIG,
  PROTOCOL_VERSION,
  decodeGuestMessage,
  decodeHostMessage,
  encodeMessage,
  generateRoomCode,
  peerIdForRoom,
  toTransportError,
  type Connection,
  type HostMessage,
  type Listener,
  type RandomBytes,
  type RefusalReason,
  type Transport,
  type TransportError,
} from '@/src/net'
import {
  CONFIG,
  addLobbyPlayer,
  applyLobbyRequest,
  createLobby,
  lobbyCanStart,
  removeLobbyPlayer,
  type Apron,
  type Config,
  type LobbyError,
  type LobbyRequest,
  type LobbyState,
  type PlayerId,
} from '@/src/sim'
import { realTimers, type Timers } from './timers'

/*
 * Online rooms and the lobby, for both sides of a connection.
 *
 * The host is authoritative: it keeps the lobby, applies its own changes and the guest's requests
 * with the sim's lobby rules, and sends every new lobby to the guest. The guest only asks; what
 * it shows is always the host's latest lobby. React reads either side through the same
 * `getView`/`subscribe` store (`useSyncExternalStore`).
 */

export type LobbyPhase =
  /** Opening the room (host) or reaching it and saying hello (guest). */
  | 'connecting'
  /** In the lobby, picking names and aprons. */
  | 'lobby'
  /** The host started the game. (Networked play arrives in chunk 1.6.) */
  | 'started'
  /** The room closed, couldn't open, or turned the guest away; `error` says why. */
  | 'ended'

export interface LobbyView {
  role: 'host' | 'guest'
  phase: LobbyPhase
  /** Known from the start for a guest; for the host once the room is open. */
  roomCode: string | null
  /** This player's id once in the room. */
  selfId: PlayerId | null
  lobby: LobbyState | null
  /** Both players are in, wear different aprons and are ready. */
  canStart: boolean
  /** Why the room ended, for the player; `null` if they left themselves. */
  error: string | null
  /** A passing message (partner left, an apron is taken, ...). */
  notice: string | null
}

export interface OnlineLobby {
  /** The current view. The same object until something changes. */
  getView(): LobbyView
  /** Calls `listener` whenever the view changes; returns a function that unsubscribes. */
  subscribe(listener: () => void): () => void
  setName(name: string): void
  /** Puts on an apron, or takes it off (`null`) so the partner can have it. */
  pickApron(apron: Apron | null): void
  setReady(ready: boolean): void
  /** Leaves the room and closes every connection. Safe to call more than once. */
  leave(): void
}

export interface HostLobby extends OnlineLobby {
  /** Starts the game if both players are ready. Returns whether it started. */
  start(): boolean
}

/** What a client tells the other side about itself in the handshake. */
export interface ClientVersion {
  /** Must match for two clients to play together. */
  protocol: number
  /** Shown to players when the protocols don't match. */
  build: string
}

export const CLIENT_VERSION: ClientVersion = { protocol: PROTOCOL_VERSION, build: BUILD_VERSION }

/** Two clients can play together only with the same protocol and the same build. */
function sameVersion(a: ClientVersion, b: ClientVersion): boolean {
  return a.protocol === b.protocol && a.build === b.build
}

const LOBBY_ERROR_NOTICES: Record<LobbyError, string | null> = {
  unknownPlayer: null,
  emptyName: 'Type a name first.',
  apronTaken: 'Your partner is wearing that apron.',
  noApron: 'Put on an apron before you get ready.',
}

function createViewStore(initial: LobbyView) {
  let view = initial
  const listeners = new Set<() => void>()
  return {
    get: () => view,
    set(change: Partial<LobbyView>) {
      const next = { ...view, ...change }
      const keys = Object.keys(change) as (keyof LobbyView)[]
      if (keys.every((key) => next[key] === view[key])) return
      view = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Host

export interface HostLobbyOptions {
  transport: Transport
  /** The host's name to start with (cleaned; a default if empty). */
  name?: string
  randomBytes?: RandomBytes
  timers?: Timers
  config?: Config
  /** This client's versions (tests override them to check a mismatch). */
  version?: ClientVersion
}

function hostOpenError(error: TransportError): string {
  switch (error.code) {
    case 'network':
      return "Couldn't reach the matchmaking server. Check your internet connection and try again."
    case 'unsupported':
      return "This browser can't make direct connections to other players (WebRTC is unavailable)."
    case 'idTaken':
      return "Couldn't find a free room code. Try again in a moment."
    default:
      return `Couldn't open a room (${error.message}).`
  }
}

/** Opens a room with a fresh code and runs its lobby as the host (`p1`). */
export function createHostLobby({
  transport,
  name = '',
  randomBytes,
  timers = realTimers,
  config = CONFIG,
  version = CLIENT_VERSION,
}: HostLobbyOptions): HostLobby {
  let lobby = createLobby(name, config)
  let listener: Listener | null = null
  let guest: Connection | null = null
  /** Connections that haven't said hello yet, with their handshake timeout. */
  const pending = new Map<Connection, () => void>()
  /** Turned-away connections waiting to be closed. */
  const refusing = new Map<Connection, () => void>()
  let closed = false

  const store = createViewStore({
    role: 'host',
    phase: 'connecting',
    roomCode: null,
    selfId: 'p1',
    lobby,
    canStart: false,
    error: null,
    notice: null,
  })

  const send = (connection: Connection, message: HostMessage) =>
    connection.send(encodeMessage(message))

  const commit = (next: LobbyState, notice: string | null = null) => {
    if (next !== lobby) {
      lobby = next
      if (guest) send(guest, { t: 'lobbyState', lobby })
    }
    store.set({ lobby, canStart: lobbyCanStart(lobby), notice })
  }

  const shutDown = () => {
    closed = true
    for (const [connection, cancel] of [...pending, ...refusing]) {
      cancel()
      connection.close()
    }
    pending.clear()
    refusing.clear()
    guest?.close()
    guest = null
    listener?.close()
    listener = null
  }

  const end = (error: string | null) => {
    if (closed) return
    shutDown()
    store.set({ phase: 'ended', error, canStart: false, notice: null })
  }

  const refuse = (connection: Connection, reason: RefusalReason) => {
    send(connection, { t: 'refused', reason, ...version })
    // The guest closes when it reads the refusal; close anyway after a moment in case it doesn't.
    const cancel = timers.setTimeout(() => {
      refusing.delete(connection)
      connection.close()
    }, NET_CONFIG.refusalCloseDelayMs)
    refusing.set(connection, cancel)
  }

  const onHello = (connection: Connection, data: unknown) => {
    pending.get(connection)?.()
    pending.delete(connection)
    const message = decodeGuestMessage(data)
    if (!message || message.t !== 'hello') {
      connection.close()
      return
    }
    if (!sameVersion(message, version)) return refuse(connection, 'version')
    if (guest || store.get().phase !== 'lobby') return refuse(connection, 'full')
    guest = connection
    lobby = addLobbyPlayer(lobby, 'p2', message.name, config)
    send(connection, { t: 'welcome', ...version, playerId: 'p2', lobby })
    commit(lobby)
  }

  const onGuestMessage = (data: unknown) => {
    const message = decodeGuestMessage(data)
    // Junk, a repeated hello, or a request after the start: ignore it.
    if (message?.t !== 'lobby' || store.get().phase !== 'lobby') return
    const result = applyLobbyRequest(lobby, 'p2', message.request, config)
    if (result.error && guest) {
      // The guest's view was out of date (e.g. both grabbed the same apron at once): explain,
      // and send the lobby again so its screen shows what the host has.
      send(guest, { t: 'lobbyRejected', error: result.error })
      send(guest, { t: 'lobbyState', lobby })
    }
    commit(result.state)
  }

  const accept = (connection: Connection) => {
    if (closed) {
      connection.close()
      return
    }
    const cancel = timers.setTimeout(() => {
      pending.delete(connection)
      connection.close()
    }, NET_CONFIG.handshakeTimeoutMs)
    pending.set(connection, cancel)
    connection.onMessage((data) => {
      if (pending.has(connection)) onHello(connection, data)
      else if (connection === guest) onGuestMessage(data)
    })
    connection.onClose(() => {
      pending.get(connection)?.()
      pending.delete(connection)
      refusing.get(connection)?.()
      refusing.delete(connection)
      if (connection !== guest || closed) return
      guest = null
      if (store.get().phase === 'lobby') {
        commit(removeLobbyPlayer(lobby, 'p2'), 'Your partner left the room.')
      } else {
        store.set({ notice: 'Your partner disconnected.' })
      }
    })
  }

  const open = async () => {
    let lastError: TransportError | null = null
    for (let attempt = 0; attempt < NET_CONFIG.hostCodeAttempts; attempt++) {
      const code = generateRoomCode(randomBytes)
      try {
        const opened = await transport.listen(peerIdForRoom(code))
        if (closed) {
          opened.close()
          return
        }
        listener = opened
        opened.onConnection(accept)
        opened.onError(() => {
          if (!closed) {
            store.set({
              notice:
                'Lost touch with the matchmaking server. New players may not be able to join.',
            })
          }
        })
        store.set({ phase: 'lobby', roomCode: code })
        return
      } catch (error) {
        if (closed) return
        lastError = toTransportError(error)
        if (lastError.code !== 'idTaken') break
      }
    }
    end(hostOpenError(lastError ?? toTransportError('No room code worked.')))
  }

  const request = (change: LobbyRequest) => {
    if (closed || store.get().phase !== 'lobby') return
    const result = applyLobbyRequest(lobby, 'p1', change, config)
    commit(result.state, result.error && LOBBY_ERROR_NOTICES[result.error])
  }

  void open()

  return {
    getView: store.get,
    subscribe: store.subscribe,
    setName: (value) => request({ kind: 'setName', name: value }),
    pickApron: (apron) => request({ kind: 'pickApron', apron }),
    setReady: (ready) => request({ kind: 'setReady', ready }),
    start() {
      if (closed || store.get().phase !== 'lobby' || !guest || !lobbyCanStart(lobby)) return false
      send(guest, { t: 'start', lobby })
      store.set({ phase: 'started', notice: null })
      return true
    },
    leave: () => end(null),
  }
}

// ---------------------------------------------------------------------------------------------
// Guest

export interface GuestLobbyOptions {
  transport: Transport
  /** A valid room code (see `parseRoomCode`). */
  roomCode: string
  /** The guest's name to start with (cleaned by the host; a default if empty). */
  name?: string
  timers?: Timers
  config?: Config
  /** This client's versions (tests override them to check a mismatch). */
  version?: ClientVersion
}

function guestConnectError(error: TransportError, code: string): string {
  switch (error.code) {
    case 'peerUnavailable':
      return `No room with code ${code} is open. Check the code with your partner.`
    case 'network':
      return "Couldn't reach the matchmaking server. Check your internet connection and try again."
    case 'unsupported':
      return "This browser can't make direct connections to other players (WebRTC is unavailable)."
    default:
      return `Couldn't join the room (${error.message}).`
  }
}

/** The message shown when the host turned this guest away. */
export function refusalMessage(
  reason: RefusalReason,
  host: ClientVersion,
  own: ClientVersion = CLIENT_VERSION
): string {
  if (reason === 'full') return 'That room already has two players.'
  return (
    `Your game is a different version from the host's (host: ${host.build}, protocol ` +
    `${host.protocol}; you: ${own.build}, protocol ${own.protocol}). Both players should ` +
    'refresh the page to get the latest version, and make sure you both opened the same address.'
  )
}

/** Joins the room with the given code and follows its lobby as the guest. */
export function createGuestLobby({
  transport,
  roomCode,
  name = '',
  timers = realTimers,
  config = CONFIG,
  version = CLIENT_VERSION,
}: GuestLobbyOptions): OnlineLobby {
  let connection: Connection | null = null
  let lobby: LobbyState | null = null
  let selfId: PlayerId | null = null
  let cancelTimer: (() => void) | null = null
  const abort = new AbortController()
  let closed = false

  const store = createViewStore({
    role: 'guest',
    phase: 'connecting',
    roomCode,
    selfId: null,
    lobby: null,
    canStart: false,
    error: null,
    notice: null,
  })

  const setTimer = (callback: () => void, ms: number) => {
    cancelTimer?.()
    cancelTimer = timers.setTimeout(callback, ms)
  }

  const end = (error: string | null) => {
    if (closed) return
    closed = true
    cancelTimer?.()
    abort.abort()
    connection?.close()
    connection = null
    store.set({ phase: 'ended', error, canStart: false, notice: null })
  }

  const showLobby = (next: LobbyState, phase: LobbyPhase) => {
    lobby = next
    store.set({ phase, lobby, selfId, canStart: lobbyCanStart(lobby) })
  }

  const onMessage = (data: unknown) => {
    const message = decodeHostMessage(data, config)
    if (!message) return
    const phase = store.get().phase
    switch (message.t) {
      case 'refused':
        end(refusalMessage(message.reason, message, version))
        return
      case 'welcome':
        if (phase !== 'connecting') return
        if (!sameVersion(message, version)) {
          end(refusalMessage('version', message, version))
          return
        }
        cancelTimer?.()
        selfId = message.playerId
        showLobby(message.lobby, 'lobby')
        return
      case 'lobbyState':
        if (phase === 'lobby') showLobby(message.lobby, 'lobby')
        return
      case 'start':
        if (phase === 'lobby') showLobby(message.lobby, 'started')
        return
      case 'lobbyRejected':
        if (phase === 'lobby') store.set({ notice: LOBBY_ERROR_NOTICES[message.error] })
        return
    }
  }

  const connect = async () => {
    setTimer(
      () =>
        end("Couldn't reach the room in time. Check the code and your connection, then try again."),
      NET_CONFIG.connectTimeoutMs
    )
    let opened: Connection
    try {
      opened = await transport.connect(peerIdForRoom(roomCode), { signal: abort.signal })
    } catch (error) {
      end(guestConnectError(toTransportError(error), roomCode))
      return
    }
    if (closed) {
      opened.close()
      return
    }
    connection = opened
    opened.onMessage(onMessage)
    opened.onClose(() => {
      connection = null
      end(
        store.get().phase === 'connecting'
          ? 'The connection closed before you got into the room.'
          : 'The host closed the room.'
      )
    })
    opened.send(encodeMessage({ t: 'hello', ...version, name }))
    setTimer(() => end("The host didn't answer. Try joining again."), NET_CONFIG.handshakeTimeoutMs)
  }

  const request = (change: LobbyRequest) => {
    if (closed || !connection || !lobby || !selfId || store.get().phase !== 'lobby') return
    // Check locally first, so an obviously refused request explains itself straight away.
    const result = applyLobbyRequest(lobby, selfId, change, config)
    if (result.error) {
      store.set({ notice: LOBBY_ERROR_NOTICES[result.error] })
      return
    }
    store.set({ notice: null })
    connection.send(encodeMessage({ t: 'lobby', request: change }))
  }

  void connect()

  return {
    getView: store.get,
    subscribe: store.subscribe,
    setName: (value) => request({ kind: 'setName', name: value }),
    pickApron: (apron) => request({ kind: 'pickApron', apron }),
    setReady: (ready) => request({ kind: 'setReady', ready }),
    leave: () => end(null),
  }
}
