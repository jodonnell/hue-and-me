import {
  NET_CONFIG,
  connectTimeoutMessage,
  decodeHostMessage,
  describeConnectionError,
  encodeMessage,
  peerIdForRoom,
  startHeartbeat,
  toTransportError,
  type Connection,
  type GuestMessage,
  type Heartbeat,
  type HostMessage,
  type RefusalReason,
  type Transport,
  type TransportErrorCode,
} from '@/src/net'
import { createSaveStore, decodeSaveCode, type SaveStore } from '@/src/save'
import {
  CONFIG,
  applyLobbyRequest,
  lobbyCanStart,
  pauseForAway,
  type Apron,
  type LobbyRequest,
  type LobbyState,
  type PauseState,
  type PlayerId,
} from '@/src/sim'
import { createGuestGame, type GuestGame } from './guestGame'
import {
  CLIENT_VERSION,
  LOBBY_ERROR_NOTICES,
  createViewStore,
  lobbyConnectionReport,
  partnerOf,
  playerName,
  refusalMessage,
  sameVersion,
  type ClientVersion,
  type LobbyOptions,
  type LobbyPhase,
  type OnlineLobby,
} from './onlineLobby'
import { createRejoinTokens, type RejoinTokens } from './rejoinTokens'
import { backgroundTimers, realClock, realTimers, type Timers } from './timers'

/*
 * The guest's side of a room: reaches the host, follows its lobby, then plays its game.
 *
 * The host's welcome carries a rejoin token, kept in `tokens` under the room code. If the link
 * drops during the game (it closed, or nothing came for `linkTimeoutMs`), the guest shows the game
 * paused and keeps trying to get back, waiting a little longer after each try, for up to
 * `rejoinGiveUpMs`; then it offers `retry()`. A guest opened afresh in the same browser (a closed
 * and reopened tab) sends the same token in its hello and takes its place back. When the host
 * says the room closed, or the host refuses the token, the token is forgotten.
 *
 * In the lobby a dropped link ends the room, as before.
 *
 * When the host saves the campaign it sends a copy (a save code); the guest checks it and keeps
 * it in its own Continue list, marked as the partner's, so either player can host it next time.
 * A host can't use this to fill the list: the guest takes copies of one campaign per room (the
 * first it gets), refuses copies dated well ahead of its own clock, and a copy never pushes one of
 * the guest's own saves out of a full list.
 */

export interface GuestLobbyOptions extends LobbyOptions {
  transport: Transport
  /** A valid room code (see `parseRoomCode`). */
  roomCode: string
  /** The guest's name to start with (cleaned by the host; a default if empty). */
  name?: string
  /** The apron to ask for on joining a lobby, if it's free (otherwise the host's pick stays). */
  apron?: Apron
  /** This client's versions (tests override them to check a mismatch). */
  version?: ClientVersion
  /** Where rejoin tokens are kept. Default: `localStorage`. */
  tokens?: RejoinTokens
  /** Where the host's copies of the campaign go. Default: this browser's Continue list. */
  saves?: SaveStore
  /** This browser's clock, in ms since 1970, to refuse copies dated in the future. Default `Date.now`. */
  wallClock?: () => number
}

const HOST_CLOSED = 'The host closed the room.'
const REPLACED =
  'You joined this game again from another tab or window, so it carries on there instead.'

/** Joins the room with the given code and follows its lobby as the guest. */
export function createGuestLobby({
  transport,
  roomCode,
  name = '',
  apron,
  timers,
  loopTimers,
  now = realClock,
  config = CONFIG,
  version = CLIENT_VERSION,
  tokens = createRejoinTokens(),
  saves = createSaveStore(),
  wallClock = Date.now,
}: GuestLobbyOptions): OnlineLobby {
  const timeouts = timers ?? realTimers
  let loop: Timers | null = loopTimers ?? timers ?? null
  const loopTimer = (): Timers => (loop ??= backgroundTimers())
  /** The connection to the host, from the moment it opens (before the welcome, too). */
  let connection: Connection | null = null
  /** Whether the host has welcomed us on `connection`. */
  let welcomed = false
  let heartbeat: Heartbeat | null = null
  /** The game on the current connection (a new one is made after getting back in). */
  let game: GuestGame | null = null
  let lobby: LobbyState | null = null
  let selfId: PlayerId | null = null
  let pause: PauseState | null = null
  /** The token sent in the current hello, if any. */
  let sentToken: string | null = null
  let cancelTimer: (() => void) | null = null
  let cancelRetry: (() => void) | null = null
  /** Gives up the try at connecting in progress. */
  let attemptAbort: AbortController | null = null
  /** Getting back into the game after the link dropped: since when, and the next wait. */
  let rejoin: { since: number; waitMs: number } | null = null
  let closed = false
  /** Whether the preferred apron was asked for (only once per guest lobby). */
  let askedApron = false

  const store = createViewStore({
    role: 'guest',
    phase: 'connecting',
    roomCode,
    selfId: null,
    lobby: null,
    canStart: false,
    error: null,
    refused: null,
    connectError: null,
    notice: null,
    game: null,
    pause: null,
    link: 'connected',
    campaign: null,
    saved: null,
  })

  const hostName = () => playerName(lobby, selfId ? partnerOf(selfId) : 'p1', 'the host')

  const setTimer = (callback: () => void, ms: number) => {
    cancelTimer?.()
    cancelTimer = timeouts.setTimeout(callback, ms)
  }

  const send = (message: GuestMessage) => connection?.send(encodeMessage(message))

  /** Lets go of the current connection (and the try that made it) without reacting to it. */
  const letGo = () => {
    attemptAbort?.abort('stopped trying')
    attemptAbort = null
    cancelTimer?.()
    cancelTimer = null
    heartbeat?.stop()
    heartbeat = null
    const old = connection
    connection = null
    welcomed = false
    old?.close()
  }

  const end = (
    error: string | null,
    refused: RefusalReason | null = null,
    connectError: TransportErrorCode | null = null
  ) => {
    if (closed) return
    closed = true
    cancelRetry?.()
    cancelRetry = null
    game?.stop()
    store.get().game?.stop()
    letGo()
    store.set({
      phase: 'ended',
      error,
      refused,
      connectError,
      canStart: false,
      notice: null,
      pause: null,
      link: 'connected',
    })
  }

  /** Unreadable messages in a row since the start (after it, the host only sends snapshots). */
  let badSnapshots = 0
  const unreadableGame = () =>
    end(
      "The game from the host didn't arrive or couldn't be read. Both players should refresh " +
        'the page and start again.'
    )

  /** The try at getting in failed: give up, or (getting back into a game) try again later. */
  const failAttempt = (message: string, code: TransportErrorCode | null = null) => {
    letGo()
    if (closed) return
    if (!rejoin) {
      end(message, null, code)
      return
    }
    if (now() - rejoin.since >= NET_CONFIG.rejoinGiveUpMs) {
      rejoin = null
      store.set({
        link: 'lost',
        notice:
          `Couldn't get back to ${hostName()}. They may have closed the room or lost their ` +
          `connection. ${message}`,
      })
      return
    }
    const wait = rejoin.waitMs
    rejoin.waitMs = Math.min(rejoin.waitMs * 2, NET_CONFIG.rejoinRetryMaxMs)
    cancelRetry = loopTimer().setTimeout(() => {
      cancelRetry = null
      if (!closed) void attempt()
    }, wait)
  }

  /** One try at reaching the host and saying hello. */
  const attempt = async () => {
    const abort = new AbortController()
    attemptAbort = abort
    setTimer(() => {
      // Say why in the connection report: an attempt cut short here was still going.
      abort.abort(`timed out after ${NET_CONFIG.connectTimeoutMs / 1000} s`)
      failAttempt(connectTimeoutMessage(roomCode))
    }, NET_CONFIG.connectTimeoutMs)
    let opened: Connection
    try {
      opened = await transport.connect(peerIdForRoom(roomCode), { signal: abort.signal })
    } catch (error) {
      if (closed || attemptAbort !== abort) return
      const failure = toTransportError(error)
      failAttempt(describeConnectionError(failure, { role: 'guest', roomCode }), failure.code)
      return
    }
    if (closed || attemptAbort !== abort) {
      opened.close()
      return
    }
    attemptAbort = null
    connection = opened
    welcomed = false
    opened.onMessage((data) => {
      if (connection === opened) onMessage(data)
    })
    opened.onClose(() => {
      if (connection === opened) onLinkClosed()
    })
    sentToken = tokens.get(roomCode)
    send({ t: 'hello', ...version, name, ...(sentToken ? { token: sentToken } : {}) })
    setTimer(
      () => failAttempt("The host didn't answer. Try joining again."),
      NET_CONFIG.handshakeTimeoutMs
    )
  }

  /** The link to the host dropped (or went quiet and was closed). */
  const onLinkClosed = () => {
    const wasWelcomed = welcomed
    if (!wasWelcomed) {
      failAttempt('The connection closed before you got into the room.')
      return
    }
    letGo()
    if (closed) return
    if (store.get().phase !== 'started') {
      end('Lost the connection to the host. Join again with the same code.')
      return
    }
    if (!store.get().game) {
      // Started, but no game reached us yet: nothing to keep on screen while trying to get back.
      // End plainly; the token is kept, so joining again with the code takes the place back.
      end(
        'Lost the connection to the host before the game reached you. Join again with the ' +
          'same code to take your place back.'
      )
      return
    }
    // Keep the last frame on screen, paused, and try to get back in.
    game?.stop()
    game = null
    rejoin = { since: now(), waitMs: NET_CONFIG.rejoinRetryMs }
    pause = pauseForAway(pause, selfId ? partnerOf(selfId) : 'p1')
    // This player's own menu went with the link (the host closes it too), so it doesn't flash
    // back up on rejoin before the host's pause arrives.
    const self = selfId
    pause = {
      ...pause,
      menu: pause.menu.filter((id) => id !== self),
      settings: pause.settings.filter((id) => id !== self),
    }
    store.set({
      link: 'reconnecting',
      pause,
      notice: `Lost the connection to ${hostName()}. Trying to get back into the game…`,
    })
    void attempt()
  }

  const showLobby = (next: LobbyState, phase: LobbyPhase) => {
    lobby = next
    store.set({ phase, lobby, selfId, canStart: lobbyCanStart(lobby) })
  }

  const onWelcome = (welcome: Extract<HostMessage, { t: 'welcome' }>) => {
    if (!connection) return
    cancelTimer?.()
    cancelTimer = null
    cancelRetry?.()
    cancelRetry = null
    welcomed = true
    rejoin = null
    badSnapshots = 0
    selfId = welcome.playerId
    tokens.set(roomCode, welcome.token)
    heartbeat = startHeartbeat({ connection, timers: loopTimer(), now })
    store.set({ link: 'connected', notice: null })
    if (welcome.inGame) {
      // Back in a running game: its snapshots follow (the pause first). Until the first one,
      // the old game's last frame stays on screen.
      game?.stop()
      game = null
      showLobby(welcome.lobby, 'started')
      setTimer(unreadableGame, NET_CONFIG.firstSnapshotTimeoutMs)
      return
    }
    // A lobby: a new room, or (after a dropped link) a host that started over.
    store.get().game?.stop()
    game = null
    pause = null
    store.set({ game: null, pause: null })
    showLobby(welcome.lobby, 'lobby')
    // Ask for the preferred apron once, if the host gave us the other one and it's free.
    const me = welcome.lobby.players.find((p) => p.id === selfId)
    const free = !welcome.lobby.players.some((p) => p.id !== selfId && p.apron === apron)
    if (apron && !askedApron && me && me.apron !== apron && free) {
      askedApron = true
      request({ kind: 'pickApron', apron })
    }
  }

  const onMessage = (data: unknown) => {
    const message = decodeHostMessage(data, config, game?.layout ?? null)
    const phase = store.get().phase
    if (!message) {
      if (phase === 'started' && ++badSnapshots >= NET_CONFIG.maxBadSnapshots) unreadableGame()
      return
    }
    if (message.t === 'refused') {
      if (message.reason !== 'version' && sentToken) {
        // The place this token was for is gone (the host started over, or someone else is in).
        tokens.remove(roomCode)
      }
      end(refusalMessage(message.reason, message, version), message.reason)
      return
    }
    if (message.t === 'closed') {
      tokens.remove(roomCode)
      end(HOST_CLOSED)
      return
    }
    if (message.t === 'replaced') {
      // The token now belongs to the newer connection: keep it, and don't fight over the place.
      end(REPLACED)
      return
    }
    if (message.t === 'welcome') {
      if (welcomed) return
      if (!sameVersion(message, version)) {
        end(refusalMessage('version', message, version), 'version')
        return
      }
      onWelcome(message)
      return
    }
    // Everything else only counts once we're in.
    if (!welcomed || !connection) return
    switch (message.t) {
      case 'snapshot':
        if (phase !== 'started') return
        badSnapshots = 0
        if (game) {
          game.receive(message)
        } else if (message.layout && selfId) {
          store.get().game?.stop()
          game = createGuestGame({
            connection,
            selfId,
            first: { ...message, layout: message.layout },
            timers: loopTimer(),
            now,
            config,
          })
          game.setPaused(pause !== null)
          cancelTimer?.()
          cancelTimer = null
          game.start()
          store.set({ game })
        }
        return
      case 'pause':
        if (phase !== 'started') return
        pause = message.pause
        game?.setPaused(pause !== null)
        store.set({ pause })
        return
      case 'lobbyState':
        if (phase === 'lobby') showLobby(message.lobby, 'lobby')
        return
      case 'start':
        if (phase !== 'lobby') return
        showLobby(message.lobby, 'started')
        setTimer(unreadableGame, NET_CONFIG.firstSnapshotTimeoutMs)
        return
      case 'lobbyRejected':
        if (phase === 'lobby') store.set({ notice: LOBBY_ERROR_NOTICES[message.error] })
        return
      case 'campaignSaved':
        if (phase === 'started') void keepCopy(message.code)
        return
      case 'signal':
        if (phase === 'started') game?.receiveSignal(message.signal)
        return
      case 'ping':
        return
    }
  }

  /** The campaign this room's copies are of (the first copy received decides). */
  let copyId: string | null = null

  /** Checks the host's copy of the campaign and keeps it in this browser's Continue list. */
  const keepCopy = async (code: string) => {
    const result = await decodeSaveCode(code)
    if (closed || !result.ok || !selfId) return
    if (result.save.savedAt > wallClock() + NET_CONFIG.saveCopyClockSlackMs) return
    copyId ??= result.save.id
    if (result.save.id !== copyId) return
    // This browser played `selfId`.
    const save = { ...result.save, selfId, fromPartner: true }
    const outcome = saves.putPartnerCopy(save)
    store.set({ saved: { save, code: null, outcome, delivered: true } })
  }

  const request = (change: LobbyRequest) => {
    if (closed || !welcomed || !lobby || !selfId || store.get().phase !== 'lobby') return
    // Check locally first, so an obviously refused request explains itself straight away.
    const result = applyLobbyRequest(lobby, selfId, change, config)
    if (result.error) {
      store.set({ notice: LOBBY_ERROR_NOTICES[result.error] })
      return
    }
    store.set({ notice: null })
    send({ t: 'lobby', request: change })
  }

  void attempt()

  return {
    getView: store.get,
    subscribe: store.subscribe,
    setName: (value) => request({ kind: 'setName', name: value }),
    pickApron: (apron) => request({ kind: 'pickApron', apron }),
    setReady: (ready) => request({ kind: 'setReady', ready }),
    setResumeReady(ready) {
      if (closed || !welcomed || !pause || store.get().phase !== 'started') return
      send({ t: 'resumeReady', ready })
    },
    openMenu(screen = 'menu') {
      if (closed || !welcomed || store.get().phase !== 'started') return
      send({ t: 'menu', screen })
    },
    closeMenu() {
      if (closed || !welcomed || store.get().phase !== 'started') return
      send({ t: 'menu', screen: null })
    },
    retry() {
      if (closed || store.get().link !== 'lost') return
      rejoin = { since: now(), waitMs: NET_CONFIG.rejoinRetryMs }
      store.set({
        link: 'reconnecting',
        notice: `Trying to get back into ${hostName()}'s game…`,
      })
      void attempt()
    },
    leave: () => end(null),
    connectionReport: () => lobbyConnectionReport(transport, store.get(), { version }),
  }
}
