import {
  NET_CONFIG,
  decodeGuestMessage,
  describeConnectionError,
  encodeMessage,
  generateRoomCode,
  peerIdForRoom,
  startHeartbeat,
  toTransportError,
  type Connection,
  type Heartbeat,
  type HostMessage,
  type Listener,
  type RandomBytes,
  type RefusalReason,
  type Transport,
  type TransportError,
  type TransportErrorCode,
} from '@/src/net'
import {
  CONFIG,
  addLobbyPlayer,
  applyLobbyRequest,
  countDownPause,
  createLobby,
  lobbyCanStart,
  pauseForAway,
  pauseForReturn,
  removeLobbyPlayer,
  setPauseReady,
  type LobbyRequest,
  type LobbyState,
  type PauseState,
} from '@/src/sim'
import { createHostGame, type HostGame } from './hostGame'
import {
  CLIENT_VERSION,
  LOBBY_ERROR_NOTICES,
  createViewStore,
  playerName,
  sameVersion,
  windowPageHide,
  type ClientVersion,
  type HostLobby,
  type LobbyOptions,
  type OnPageHide,
} from './onlineLobby'
import { backgroundTimers, realClock, realTimers, type Timers } from './timers'

/*
 * The host's side of a room: opens it, lets one guest in, runs the lobby and then the game.
 *
 * The guest gets a random rejoin token in its welcome. If its link drops during the game (it
 * closed, or went quiet for `linkTimeoutMs`), the game pauses with the guest marked away, and the
 * place stays the guest's: a later hello with the same token takes it back (closing any older
 * connection that still looks open), and any other hello is refused (`held` while the place is
 * empty, `full` while the guest is connected). In the lobby a
 * guest that leaves simply leaves, and its place goes to whoever comes next.
 *
 * If the host loses the matchmaking server, the transport gets back to it under the same room
 * code by itself; the game and the lobby carry on meanwhile.
 */

export interface HostLobbyOptions extends LobbyOptions {
  transport: Transport
  /** The host's name to start with (cleaned; a default if empty). */
  name?: string
  /**
   * Open the room under this code instead of a fresh random one (a valid code, see
   * `parseRoomCode`): to reopen a room the guest knows. If it is taken, the room doesn't open.
   */
  roomCode?: string
  randomBytes?: RandomBytes
  /** This client's versions (tests override them to check a mismatch). */
  version?: ClientVersion
  /**
   * Calls `listener` when the page goes away, so the room can tell the guest it closed (instead of
   * the guest waiting for a host who isn't coming back). Default: the window's `pagehide`.
   */
  onPageHide?: OnPageHide
}

const cryptoBytes: RandomBytes = (bytes) => {
  crypto.getRandomValues(bytes)
}

const BROKER_LOST =
  'Lost touch with the matchmaking server; reconnecting… Your partner can only get back in ' +
  'once it is back.'

/** Opens a room (with a fresh code unless given one) and runs its lobby as the host (`p1`). */
export function createHostLobby({
  transport,
  name = '',
  roomCode: fixedCode,
  randomBytes = cryptoBytes,
  timers,
  loopTimers,
  now = realClock,
  config = CONFIG,
  version = CLIENT_VERSION,
  onPageHide = windowPageHide,
}: HostLobbyOptions): HostLobby {
  const timeouts = timers ?? realTimers
  let loop: Timers | null = loopTimers ?? timers ?? null
  const loopTimer = (): Timers => (loop ??= backgroundTimers())
  let lobby = createLobby(name, config)
  let listener: Listener | null = null
  /** The guest's open connection, and the heartbeat watching it. */
  let guest: { connection: Connection; heartbeat: Heartbeat } | null = null
  /** The token that gives the guest's place back; `null` while the place is free. */
  let guestToken: string | null = null
  let game: HostGame | null = null
  let pause: PauseState | null = null
  let cancelCountdown: (() => void) | null = null
  /** Connections that haven't said hello yet, with their handshake timeout. */
  const pending = new Map<Connection, () => void>()
  /** Turned-away connections waiting to be closed. */
  const refusing = new Map<Connection, () => void>()
  let brokerDown = false
  /** What to show about the guest, apart from the broker. */
  let guestNotice: string | null = null
  let closed = false

  const store = createViewStore({
    role: 'host',
    phase: 'connecting',
    roomCode: null,
    selfId: 'p1',
    lobby,
    canStart: false,
    error: null,
    refused: null,
    connectError: null,
    notice: null,
    game: null,
    pause: null,
    link: 'connected',
  })

  const send = (connection: Connection, message: HostMessage) =>
    connection.send(encodeMessage(message))

  const showNotice = (notice: string | null) => {
    guestNotice = notice
    store.set({ notice: brokerDown ? BROKER_LOST : notice })
  }

  const commit = (next: LobbyState, notice: string | null = null) => {
    if (next !== lobby) {
      lobby = next
      if (guest) send(guest.connection, { t: 'lobbyState', lobby })
    }
    store.set({ lobby, canStart: lobbyCanStart(lobby) })
    showNotice(notice)
  }

  /** Changes the pause, tells the guest, and runs the countdown while there is one. */
  const setPause = (next: PauseState | null) => {
    if (next === pause) return
    pause = next
    game?.setPaused(next !== null)
    if (guest) send(guest.connection, { t: 'pause', pause })
    if (next?.countdown != null) {
      // One second of the countdown at a time.
      cancelCountdown ??= loopTimer().setTimeout(() => {
        cancelCountdown = null
        if (!closed) setPause(countDownPause(pause))
      }, 1000)
    } else {
      cancelCountdown?.()
      cancelCountdown = null
    }
    store.set({ pause })
  }

  /**
   * Lets go of the guest's connection without treating it as a disconnect: the room closed, or
   * (`replaced`) a newer connection holding the guest's token took its place.
   */
  const dropGuest = (message: 'closed' | 'replaced' | null = null) => {
    if (!guest) return
    const old = guest
    guest = null
    old.heartbeat.stop()
    if (message) send(old.connection, { t: message })
    old.connection.close()
  }

  const shutDown = () => {
    closed = true
    stopPageHide()
    cancelCountdown?.()
    cancelCountdown = null
    game?.stop()
    for (const [connection, cancel] of [...pending, ...refusing]) {
      cancel()
      connection.close()
    }
    pending.clear()
    refusing.clear()
    // Say so, so the guest doesn't wait for a host who isn't coming back.
    dropGuest('closed')
    listener?.close()
    listener = null
  }

  const end = (error: string | null, connectError: TransportErrorCode | null = null) => {
    if (closed) return
    shutDown()
    store.set({
      phase: 'ended',
      error,
      connectError,
      canStart: false,
      notice: null,
      pause: null,
    })
  }

  const stopPageHide = onPageHide(() => end(null))

  const refuse = (connection: Connection, reason: RefusalReason) => {
    send(connection, { t: 'refused', reason, ...version })
    // The guest closes when it reads the refusal; close anyway after a moment in case it doesn't.
    const cancel = timeouts.setTimeout(() => {
      refusing.delete(connection)
      connection.close()
    }, NET_CONFIG.refusalCloseDelayMs)
    refusing.set(connection, cancel)
  }

  const newToken = (): string => {
    const bytes = new Uint8Array(NET_CONFIG.rejoinTokenBytes)
    randomBytes(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }

  /** Makes `connection` the guest's: welcomes it, then watches it for silence. */
  const admit = (connection: Connection, inGame: boolean) => {
    if (!guestToken) return
    send(connection, {
      t: 'welcome',
      ...version,
      playerId: 'p2',
      lobby,
      token: guestToken,
      inGame,
    })
    guest = { connection, heartbeat: startHeartbeat({ connection, timers: loopTimer(), now }) }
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
    const phase = store.get().phase
    // Only the guest that was given this place may take it back: the newest such hello wins.
    const reclaim = guestToken !== null && message.token === guestToken
    if (phase === 'lobby') {
      if (guest && !reclaim) return refuse(connection, 'full')
      dropGuest('replaced')
      if (!reclaim) {
        guestToken = newToken()
        lobby = addLobbyPlayer(lobby, 'p2', message.name, config)
      }
      admit(connection, false)
      commit(lobby)
      return
    }
    if (phase !== 'started' || !game) return refuse(connection, 'full')
    // The place is the dropped guest's: say so, rather than "full", to anyone else.
    if (!reclaim) return refuse(connection, guest ? 'full' : 'held')
    // The old connection may only look alive (a half-open link): the newest one wins.
    dropGuest('replaced')
    admit(connection, true)
    // Paused, with nobody ready: both players say when to carry on. The pause goes before the
    // first snapshot, so the guest's game starts paused.
    setPause(pauseForReturn(pauseForAway(pause, 'p2'), 'p2'))
    game.attach(connection)
    showNotice(null)
  }

  const onGuestMessage = (data: unknown) => {
    const message = decodeGuestMessage(data)
    const phase = store.get().phase
    switch (message?.t) {
      case 'input':
        game?.receive(message.input)
        return
      case 'resumeReady':
        if (phase === 'started' && pause) {
          setPause(setPauseReady(pause, 'p2', message.ready, config))
        }
        return
      case 'lobby': {
        if (phase !== 'lobby') return
        const result = applyLobbyRequest(lobby, 'p2', message.request, config)
        if (result.error && guest) {
          // The guest's view was out of date (e.g. both grabbed the same apron at once): explain,
          // and send the lobby again so its screen shows what the host has.
          send(guest.connection, { t: 'lobbyRejected', error: result.error })
          send(guest.connection, { t: 'lobbyState', lobby })
        }
        commit(result.state)
        return
      }
      default:
        // Junk, a ping, or a repeated hello: nothing to do.
        return
    }
  }

  const onGuestGone = () => {
    if (!guest) return
    guest.heartbeat.stop()
    guest = null
    if (store.get().phase === 'lobby') {
      guestToken = null
      commit(removeLobbyPlayer(lobby, 'p2'), 'Your partner left the room.')
      return
    }
    // The place stays the guest's (its token still works); the game waits for it.
    game?.detach()
    setPause(pauseForAway(pause, 'p2'))
    const code = store.get().roomCode
    showNotice(
      `${playerName(lobby, 'p2', 'Your partner')} lost the connection. The game is paused ` +
        `until they are back${code ? ` (they can rejoin room ${code})` : ''}.`
    )
  }

  const accept = (connection: Connection) => {
    if (closed) {
      connection.close()
      return
    }
    const cancel = timeouts.setTimeout(() => {
      pending.delete(connection)
      connection.close()
    }, NET_CONFIG.handshakeTimeoutMs)
    pending.set(connection, cancel)
    connection.onMessage((data) => {
      if (pending.has(connection)) onHello(connection, data)
      else if (connection === guest?.connection) onGuestMessage(data)
    })
    connection.onClose(() => {
      pending.get(connection)?.()
      pending.delete(connection)
      refusing.get(connection)?.()
      refusing.delete(connection)
      if (connection === guest?.connection && !closed) onGuestGone()
    })
  }

  const open = async () => {
    let lastError: TransportError | null = null
    const attempts = fixedCode ? 1 : NET_CONFIG.hostCodeAttempts
    for (let attempt = 0; attempt < attempts; attempt++) {
      const code = fixedCode ?? generateRoomCode(randomBytes)
      try {
        const opened = await transport.listen(peerIdForRoom(code))
        if (closed) {
          opened.close()
          return
        }
        listener = opened
        opened.onConnection(accept)
        opened.onBrokerChange((connected) => {
          if (closed) return
          brokerDown = !connected
          showNotice(guestNotice)
        })
        store.set({ phase: 'lobby', roomCode: code })
        return
      } catch (error) {
        if (closed) return
        lastError = toTransportError(error)
        if (lastError.code !== 'idTaken') break
      }
    }
    const failure = lastError ?? toTransportError('No room code worked.')
    end(
      describeConnectionError(failure, {
        role: 'host',
        roomCode: fixedCode ?? null,
        fixedCode: fixedCode !== undefined,
      }),
      failure.code
    )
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
    setResumeReady(ready) {
      if (closed || store.get().phase !== 'started' || !pause) return
      setPause(setPauseReady(pause, 'p1', ready, config))
    },
    retry() {},
    start() {
      if (closed || store.get().phase !== 'lobby' || !guest || !lobbyCanStart(lobby)) return false
      send(guest.connection, { t: 'start', lobby })
      const seedBytes = new Uint8Array(4)
      randomBytes(seedBytes)
      game = createHostGame({
        connection: guest.connection,
        seed: new DataView(seedBytes.buffer).getUint32(0),
        selfId: 'p1',
        timers: loopTimer(),
        now,
        config,
      })
      game.start()
      store.set({ phase: 'started', game })
      showNotice(null)
      return true
    },
    leave: () => end(null),
  }
}
