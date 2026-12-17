import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react'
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
  createSettingsStore,
  musicGain,
  type HostLobby,
  type OnlineLobby,
  type SeatSession,
  type SeatSessionOptions,
  type SeatTransport,
  type SettingsStore,
} from './session'
import { ContinueScreen } from './ui/ContinueScreen'
import { JoinScreen } from './ui/JoinScreen'
import { LobbyScreen } from './ui/LobbyScreen'
import { MainMenu } from './ui/MainMenu'
import { SeatScreen } from './ui/SeatScreen'
import { SettingsScreen } from './ui/SettingsScreen'
import { SettingsContext, useApplyDisplaySettings } from './ui/settingsContext'
import { pageMusic } from './ui/musicEngine'
import { pageSoundEngine } from './ui/soundEngine'
import { SubScreen } from './ui/SubScreen'
import type { ScreenId } from './ui/menuItems'
import {
  devConfigFromUrl,
  hasStartParams,
  startModeFromUrl,
  withoutStartParams,
  type StartMode,
} from './ui/startMode'
import { StoreLoading } from './ui/StoreLoading'
import './ui/styles/index.css'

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
  /** Overrides for `?seat=` tabs (tests pass storage, seat claims, timers and a clock). */
  seatOptions?: Partial<Pick<SeatSessionOptions, 'storage' | 'claimSeat' | 'timers' | 'now'>>
  /** Saved campaigns. Default: this browser's `localStorage`. */
  saves?: SaveStore
  /** This browser's settings. Default: kept in `localStorage`. */
  settings?: SettingsStore
}

function App({
  createTransport = createPeerTransport,
  createTabTransport = createBroadcastTransport,
  seatOptions,
  saves: givenSaves,
  settings: givenSettings,
}: AppProps) {
  const [saves] = useState(() => givenSaves ?? createSaveStore())
  const [settings] = useState(() => givenSettings ?? createSettingsStore())
  useApplyDisplaySettings(settings)
  const { tutorialSeen } = useSyncExternalStore(settings.subscribe, settings.get)
  // Listen for the first click or key press from the start, so sound can begin with the game.
  useEffect(() => {
    pageSoundEngine()
  }, [])
  // The music (calm in the menus) at this browser's music volume, changed live from Settings.
  useEffect(() => {
    const music = pageMusic()
    const apply = () => music.setVolume(musicGain(settings.get()))
    apply()
    return settings.subscribe(apply)
  }, [settings])
  // Test shortcuts (`?solo`, `?seat=`), read once.
  const [startMode, setStartMode] = useState<StartMode>(() =>
    startModeFromUrl(window.location.href)
  )
  // `vite dev` only: `&orders=` tries other order sizes in shortcut games.
  const [gameConfig] = useState(() => devConfigFromUrl(window.location.href, import.meta.env.DEV))
  // An invite link (`?room=<CODE>`) opens Join Game with the code filled in.
  const [inviteCode, setInviteCode] = useState(() => roomCodeFromUrl(window.location.href))
  const [screen, setScreen] = useState<AppScreen>(() => {
    if (startMode.kind === 'solo') return startMode.tutorial ? 'tutorial' : 'localTest'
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
      config: gameConfig,
      tutorial: seatMode.tutorial === true,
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

  /** The name and apron last used in a lobby, to start the next one with. */
  const remembered = () => {
    const { playerName, apron } = settings.get()
    return { name: playerName, ...(apron ? { apron } : {}) }
  }

  const select = (next: Exclude<ScreenId, 'menu'>) => {
    // Once started, the main menu stops suggesting the tutorial.
    if (next === 'tutorial') settings.update({ tutorialSeen: true })
    if (next === 'host') {
      setOnline(createHostLobby({ transport: createTransport(), saves, ...remembered() }))
    }
    setScreen(next)
  }

  const join = (code: string) => {
    setOnline(
      createGuestLobby({ transport: createTransport(), roomCode: code, saves, ...remembered() })
    )
  }

  /** Continue: host a new room from a saved campaign. */
  const load = (save: CampaignSave) => {
    setOnline(createHostLobby({ transport: createTransport(), saves, resume: save }))
    setScreen('host')
  }

  if (screen === 'localTest' || screen === 'tutorial') {
    const tutorial = screen === 'tutorial'
    return (
      <SettingsContext value={settings}>
        <Suspense fallback={<StoreLoading />}>
          <LocalTestScreen
            title={tutorial ? 'Tutorial' : startMode.kind === 'solo' ? 'Solo' : 'Local Test'}
            // A tutorial is its own game: `vite dev`'s shortcut settings don't apply to it.
            config={tutorial ? undefined : gameConfig}
            tutorial={tutorial}
            onBack={toMenu}
          />
        </Suspense>
      </SettingsContext>
    )
  }

  let content
  if (screen === 'seat') {
    content = seatSession ? (
      <SeatScreen session={seatSession} config={gameConfig} onLeave={toMenu} />
    ) : (
      <p className="loading">Taking your seat…</p>
    )
  } else if (screen === 'menu' || (screen === 'host' && !online)) {
    content = (
      <MainMenu
        onSelect={select}
        suggestTutorial={!tutorialSeen}
        onDismissNudge={() => settings.update({ tutorialSeen: true })}
        onLocalTest={import.meta.env.DEV ? () => setScreen('localTest') : undefined}
      />
    )
  } else if (screen === 'settings') {
    content = <SettingsScreen onBack={toMenu} />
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

  return (
    <SettingsContext value={settings}>
      <div className="app-shell">{content}</div>
    </SettingsContext>
  )
}

export default App
