import {
  NET_CONFIG,
  cryptoBytes,
  decodeGuestMessage,
  describeConnectionError,
  encodeMessage,
  generateRoomCode,
  parseRoomCode,
  peerIdForRoom,
  randomHex,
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
  SAVE_FORMAT_VERSION,
  campaignLabel,
  createSaveStore,
  encodeSaveCode,
  newCampaignId,
  type CampaignSave,
  type SaveStore,
} from '@/src/save'
import {
  CONFIG,
  addLobbyPlayer,
  applyLobbyRequest,
  campaignSides,
  captureCampaign,
  closePauseMenu,
  countDownPause,
  createGameFromCampaign,
  createLobby,
  createLobbyAs,
  createTutorialGame,
  lobbyCanStart,
  pauseForAway,
  pauseForMenu,
  pauseForReturn,
  removeLobbyPlayer,
  setLobbyTutorial,
  setPauseReady,
  type Apron,
  type LobbyRequest,
  type LobbyState,
  type PauseState,
} from '@/src/sim'
import { createHostGame, type HostGame } from './hostGame'
import {
  CLIENT_VERSION,
  LOBBY_ERROR_NOTICES,
  createViewStore,
  lobbyConnectionReport,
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
 *
 * A room can continue a saved campaign (`resume`): it opens under the campaign's room code (trying
 * again for a while if the broker still holds it, then taking a new code), the host plays their
 * saved character, and the partner's saved place waits in the lobby: whoever joins takes it, is
 * offered the partner's saved apron, and gets the partner's saved name unless they typed one.
 * (Saves hold no rejoin tokens.) The game starts from the campaign (fresh positions, the shelf's
 * cans back on the shelf). During the game either player's menu (the guest asks with `menu`)
 * pauses it for both, and the host's Save stores the campaign in this browser and sends the guest
 * a copy (or sends it when the guest is back, if their link is down). The same save is made
 * automatically when a day's results appear and again once the host confirms them (after the
 * round-end review), so Continue starts the next day either way.
 */

export interface HostLobbyOptions extends LobbyOptions {
  transport: Transport
  /** The host's name to start with (cleaned; a default if empty). Ignored with `resume`. */
  name?: string
  /** The apron to start in (default the first). Ignored with `resume`. */
  apron?: Apron
  /**
   * Open the room under this code instead of a fresh random one (a valid code, see
   * `parseRoomCode`): to reopen a room the guest knows. If it is taken, the room doesn't open.
   */
  roomCode?: string
  /**
   * Tries at opening the room under its given (or saved) code while it is taken, waiting longer
   * between each. Default `NET_CONFIG.fixedCodeAttempts`.
   */
  fixedCodeAttempts?: number
  randomBytes?: RandomBytes
  /** This client's versions (tests override them to check a mismatch). */
  version?: ClientVersion
  /**
   * Calls `listener` when the page goes away, so the room can tell the guest it closed (instead of
   * the guest waiting for a host who isn't coming back). Default: the window's `pagehide`.
   */
  onPageHide?: OnPageHide
  /**
   * Continue this saved campaign (see above). Its room code is used unless `roomCode` is given;
   * if that is still taken after `fixedCodeAttempts` tries, the room takes a new code.
   */
  resume?: CampaignSave
  /** Where the host's saves go. Default: this browser's Continue list (`localStorage`). */
  saves?: SaveStore
  /** The time saves are stamped with, in ms since 1970. Default `Date.now`. */
  wallClock?: () => number
  /**
   * Start with the tutorial chosen (5.5; the host can change it in the lobby). Ignored with
   * `resume`: a continued campaign is never a tutorial.
   */
  tutorial?: boolean
}

const BROKER_LOST =
  'Lost touch with the matchmaking server; reconnecting… Your partner can only get back in ' +
  'once it is back.'

/** Opens a room (with a fresh code unless given one) and runs its lobby as the host (`p1`). */
export function createHostLobby({
  transport,
  name = '',
  apron,
  roomCode: fixedCode,
  fixedCodeAttempts = NET_CONFIG.fixedCodeAttempts,
  randomBytes = cryptoBytes,
  timers,
  loopTimers,
  now = realClock,
  config = CONFIG,
  version = CLIENT_VERSION,
  onPageHide = windowPageHide,
  resume,
  saves = createSaveStore(),
  wallClock = Date.now,
  tutorial = false,
}: HostLobbyOptions): HostLobby {
  const timeouts = timers ?? realTimers
  let loop: Timers | null = loopTimers ?? timers ?? null
  const loopTimer = (): Timers => (loop ??= backgroundTimers())
  const sides = resume ? campaignSides(resume.campaign, resume.selfId) : null
  /** The partner's saved place: their name and apron. */
  const heldGuest: { name: string; apron: Apron } | null = sides && {
    name: sides.partner.name,
    apron: sides.partner.apron,
  }
  const savedCode = resume?.roomCode ? parseRoomCode(resume.roomCode) : null
  const openCode = fixedCode ?? savedCode ?? undefined
  /** The campaign being played, once saved (or continued). */
  let campaign: { id: string; createdAt: number } | null = resume
    ? { id: resume.id, createdAt: resume.createdAt }
    : null
  let lastSave: CampaignSave | null = null
  /** The last save's code, once made (the guest's copy is the same code). */
  let lastCode: string | null = null
  let lobby = sides
    ? createLobbyAs(sides.self.name, sides.self.apron, config)
    : setLobbyTutorial(
        apron ? createLobbyAs(name, apron, config) : createLobby(name, config),
        tutorial
      )
  let listener: Listener | null = null
  /** The guest's open connection, and the heartbeat watching it. */
  let guest: { connection: Connection; heartbeat: Heartbeat } | null = null
  /** The token that gives the guest's place back; `null` while the place is free. */
  let guestToken: string | null = null
  let cancelWait: (() => void) | null = null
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
    campaign: resume
      ? { label: resume.label, partnerName: heldGuest?.name ?? '', previousCode: null }
      : null,
    saved: null,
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
    cancelWait?.()
    cancelWait = null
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

  const newToken = (): string => randomHex(NET_CONFIG.rejoinTokenBytes, randomBytes)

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
        // A continued campaign offers the partner's saved apron, and their saved name to a guest
        // who gives none.
        const guestName = message.name || heldGuest?.name || ''
        lobby = addLobbyPlayer(lobby, 'p2', guestName, config, heldGuest?.apron)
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
    // A save made while the guest was away: their copy.
    sendCopy()
  }

  const onGuestMessage = (data: unknown) => {
    const message = decodeGuestMessage(data)
    const phase = store.get().phase
    switch (message?.t) {
      case 'input':
        game?.receive(message.input)
        return
      case 'signal':
        if (phase === 'started') game?.receiveSignal(message.signal)
        return
      case 'resumeReady':
        if (phase === 'started' && pause) {
          setPause(setPauseReady(pause, 'p2', message.ready, config))
        }
        return
      case 'menu':
        if (phase !== 'started' || !game) return
        setPause(
          message.screen === null
            ? closePauseMenu(pause, 'p2', config)
            : pauseForMenu(pause, 'p2', message.screen)
        )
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

  /** Waits `ms` (cut short if the room closes meanwhile). */
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      const cancel = timeouts.setTimeout(() => {
        cancelWait = null
        resolve()
      }, ms)
      cancelWait = () => {
        cancel()
        resolve()
      }
    })

  /** Opens the room under `code`: true if it opened, the error if it didn't, null if closed. */
  const listenOn = async (code: string): Promise<true | TransportError | null> => {
    try {
      const opened = await transport.listen(peerIdForRoom(code))
      if (closed) {
        opened.close()
        return null
      }
      listener = opened
      opened.onConnection(accept)
      opened.onBrokerChange((connected) => {
        if (closed) return
        brokerDown = !connected
        showNotice(guestNotice)
      })
      store.set({ phase: 'lobby', roomCode: code })
      return true
    } catch (error) {
      return closed ? null : toTransportError(error)
    }
  }

  const open = async () => {
    let lastError: TransportError | null = null
    if (openCode) {
      // The broker may hold the code a while after the previous tab closed: try again for a bit.
      let delay = NET_CONFIG.fixedCodeRetryMs
      for (let attempt = 0; attempt < Math.max(1, fixedCodeAttempts); attempt++) {
        if (attempt > 0) {
          await wait(delay)
          if (closed) return
          delay *= 2
        }
        const result = await listenOn(openCode)
        if (result === true || result === null) return
        lastError = result
        if (result.code !== 'idTaken') break
      }
      // Only a campaign's own code gives way to a new one; a code asked for outright doesn't.
      if (fixedCode !== undefined || lastError?.code !== 'idTaken') {
        const failure = lastError ?? toTransportError('The room could not be opened.')
        end(
          describeConnectionError(failure, { role: 'host', roomCode: openCode, fixedCode: true }),
          failure.code
        )
        return
      }
      const current = store.get().campaign
      if (current) store.set({ campaign: { ...current, previousCode: openCode } })
    }
    for (let attempt = 0; attempt < NET_CONFIG.hostCodeAttempts; attempt++) {
      const result = await listenOn(generateRoomCode(randomBytes))
      if (result === true || result === null) return
      lastError = result
      if (result.code !== 'idTaken') break
    }
    const failure = lastError ?? toTransportError('No room code worked.')
    end(
      describeConnectionError(failure, { role: 'host', roomCode: null, fixedCode: false }),
      failure.code
    )
  }

  /**
   * Saves the campaign in this browser and sends the guest a copy. A tutorial is never saved
   * (`captureCampaign` refuses it), so it can't touch a campaign.
   */
  const saveCampaign = (): boolean => {
    if (closed || store.get().phase !== 'started' || !game || game.state.tutorial) return false
    const captured = captureCampaign(game.state, lobby, config)
    if (!captured) return false
    // Strictly later than the last save (or the save this room continues), so it always replaces
    // the one before, here and in the guest's list.
    const savedAt = Math.max(wallClock(), (lastSave?.savedAt ?? resume?.savedAt ?? -1) + 1)
    campaign ??= { id: newCampaignId(randomBytes), createdAt: savedAt }
    const save: CampaignSave = {
      version: SAVE_FORMAT_VERSION,
      id: campaign.id,
      label: campaignLabel(captured),
      createdAt: Math.min(campaign.createdAt, savedAt),
      savedAt,
      roomCode: store.get().roomCode,
      selfId: 'p1',
      fromPartner: false,
      campaign: captured,
    }
    lastSave = save
    lastCode = null
    const outcome = saves.put(save)
    store.set({ saved: { save, code: null, outcome, delivered: false } })
    void (async () => {
      try {
        const code = await encodeSaveCode(save)
        if (closed || lastSave !== save) return
        lastCode = code
        store.set({ saved: { save, code, outcome, delivered: false } })
        sendCopy()
      } catch {
        // No code (compression unavailable): the save itself is kept all the same.
      }
    })()
    return true
  }

  /** Sends the guest its copy of the last save, if there is one it hasn't had. */
  const sendCopy = () => {
    const saved = store.get().saved
    if (closed || !guest || !lastCode || !saved || saved.delivered || saved.save !== lastSave) {
      return
    }
    // Longer than a guest accepts (it would drop it unread): no copy, as when there is no code.
    // The save itself is kept all the same, and the view still says the copy wasn't delivered.
    if (lastCode.length > NET_CONFIG.maxSaveCodeChars) return
    send(guest.connection, { t: 'campaignSaved', code: lastCode })
    store.set({ saved: { ...saved, delivered: true } })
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
    setTutorial(on) {
      if (closed || resume || store.get().phase !== 'lobby') return
      commit(setLobbyTutorial(lobby, on))
    },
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
      const seed = new DataView(seedBytes.buffer).getUint32(0)
      game = createHostGame({
        connection: guest.connection,
        seed,
        initialState: resume
          ? createGameFromCampaign(seed, resume.campaign, config)
          : lobby.tutorial
            ? createTutorialGame(seed, ['p1', 'p2'], config)
            : undefined,
        selfId: 'p1',
        timers: loopTimer(),
        now,
        config,
        // Autosave: when the results appear (the review as it starts, so leaving at the results
        // keeps the day) and again once the host confirms them (the final review), each time
        // replacing the last save and sending the guest its copy.
        onResults: () => {
          saveCampaign()
        },
        onDayEnded: () => {
          saveCampaign()
        },
      })
      game.start()
      store.set({ phase: 'started', game })
      showNotice(null)
      return true
    },
    openMenu(screen = 'menu') {
      if (closed || store.get().phase !== 'started' || !game) return
      setPause(pauseForMenu(pause, 'p1', screen))
    },
    closeMenu() {
      if (closed || store.get().phase !== 'started') return
      setPause(closePauseMenu(pause, 'p1', config))
    },
    save: saveCampaign,
    leave: () => end(null),
    connectionReport: () => lobbyConnectionReport(transport, store.get(), { version }),
  }
}
