import { lazy, Suspense, useEffect, useState } from 'react'
import {
  createBroadcastTransport,
  createPeerTransport,
  roomCodeFromUrl,
  withoutRoomParam,
  type Transport,
} from './net'
import { createSaveStore, type CampaignSave, type SaveStore } from './save'
import {
  createGuestLobby,
  createHostLobby,
  createSeatSession,
  type HostLobby,
  type OnlineLobby,
  type SeatSession,
  type SeatSessionOptions,
  type SeatTransport,
} from './session'
import { ContinueScreen } from './ui/ContinueScreen'
import { JoinScreen } from './ui/JoinScreen'
import { LobbyScreen } from './ui/LobbyScreen'
import { MainMenu } from './ui/MainMenu'
import { SeatScreen } from './ui/SeatScreen'
import { SubScreen } from './ui/SubScreen'
import type { ScreenId } from './ui/menuItems'
import {
  hasStartParams,
  startModeFromUrl,
  withoutStartParams,
  type StartMode,
} from './ui/startMode'
import './ui/shell.css'

/**
 * The one-player store: the menu's Local Test entry (dev builds) and `?solo` (every build).
 * Loaded on demand so PixiJS isn't fetched for the menu.
 */
const LocalTestScreen = lazy(() => import('./ui/LocalTestScreen'))

type AppScreen = ScreenId | 'localTest' | 'seat'

interface AppProps {
  /** How to reach the other player. Default: PeerJS. Tests pass an in-memory network. */
  createTransport?: () => Transport
  /** How `?seat=` tabs reach each other without `&net=peer`. Default: `BroadcastChannel`. */
  createTabTransport?: () => SeatTransport
  /** Overrides for `?seat=` tabs (tests pass storage, seat claims and timers). */
  seatOptions?: Partial<Pick<SeatSessionOptions, 'storage' | 'claimSeat' | 'timers'>>
  /** Saved campaigns. Default: this browser's `localStorage`. */
  saves?: SaveStore
}

function App({
  createTransport = createPeerTransport,
  createTabTransport = createBroadcastTransport,
  seatOptions,
  saves: givenSaves,
}: AppProps) {
  const [saves] = useState(() => givenSaves ?? createSaveStore())
  // Test shortcuts (`?solo`, `?seat=`), read once.
  const [startMode, setStartMode] = useState<StartMode>(() =>
    startModeFromUrl(window.location.href)
  )
  // An invite link (`?room=<CODE>`) opens Join Game with the code filled in.
  const [inviteCode, setInviteCode] = useState(() => roomCodeFromUrl(window.location.href))
  const [screen, setScreen] = useState<AppScreen>(() => {
    if (startMode.kind === 'solo') return 'localTest'
    if (startMode.kind === 'seat') return 'seat'
    return inviteCode ? 'join' : 'menu'
  })
  // Created in event handlers (never during render), so StrictMode doesn't open two rooms.
  const [online, setOnline] = useState<OnlineLobby | HostLobby | null>(null)
  const [seatSession, setSeatSession] = useState<SeatSession | null>(null)

  // Leave the room if the app goes away with one open.
  useEffect(() => () => online?.leave(), [online])

  // A `?seat=` tab starts its seat straight away. Made in an effect, which StrictMode runs,
  // cleans up and runs again: the first seat is left before it claims anything.
  const seatMode = screen === 'seat' && startMode.kind === 'seat' ? startMode : null
  useEffect(() => {
    if (!seatMode) return
    const session = createSeatSession({
      seat: seatMode.seat,
      net: seatMode.net,
      transport: seatMode.net === 'peer' ? createTransport() : createTabTransport(),
      ...seatOptions,
    })
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the session is an external system made on mount
    setSeatSession(session)
    return () => session.leave()
    // Runs once per seat screen; the factories and options are fixed for the app's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seatMode !== null])

  const toMenu = () => {
    online?.leave()
    setOnline(null)
    seatSession?.leave()
    setSeatSession(null)
    setScreen('menu')
    setStartMode({ kind: 'menu' })
    // The invite has been used (or turned down): Join Game starts empty from now on.
    setInviteCode(null)
    let url = window.location.href
    if (roomCodeFromUrl(url)) url = withoutRoomParam(url)
    if (hasStartParams(url)) url = withoutStartParams(url)
    if (url !== window.location.href) window.history.replaceState(null, '', url)
  }

  const select = (next: Exclude<ScreenId, 'menu'>) => {
    if (next === 'host') setOnline(createHostLobby({ transport: createTransport(), saves }))
    setScreen(next)
  }

  const join = (code: string) => {
    setOnline(createGuestLobby({ transport: createTransport(), roomCode: code, saves }))
  }

  /** Continue: host a new room from a saved campaign. */
  const load = (save: CampaignSave) => {
    setOnline(createHostLobby({ transport: createTransport(), saves, resume: save }))
    setScreen('host')
  }

  if (screen === 'localTest') {
    return (
      <Suspense fallback={<p className="loading">Loading the store…</p>}>
        <LocalTestScreen
          title={startMode.kind === 'solo' ? 'Solo' : 'Local Test'}
          onBack={toMenu}
        />
      </Suspense>
    )
  }

  let content
  if (screen === 'seat') {
    content = seatSession ? (
      <SeatScreen session={seatSession} onLeave={toMenu} />
    ) : (
      <p className="loading">Taking your seat…</p>
    )
  } else if (screen === 'menu' || (screen === 'host' && !online)) {
    content = (
      <MainMenu
        onSelect={select}
        onLocalTest={import.meta.env.DEV ? () => setScreen('localTest') : undefined}
      />
    )
  } else if (screen === 'continue') {
    content = <ContinueScreen saves={saves} onLoad={load} onBack={toMenu} />
  } else if (screen === 'host' || screen === 'join') {
    content = online ? (
      <LobbyScreen lobby={online} pageUrl={window.location.href} onLeave={toMenu} />
    ) : (
      <JoinScreen initialCode={inviteCode ?? ''} onJoin={join} onBack={toMenu} />
    )
  } else {
    content = <SubScreen screen={screen} onBack={toMenu} />
  }

  return <div className="app-shell">{content}</div>
}

export default App
