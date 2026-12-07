import { lazy, Suspense, useEffect, useState } from 'react'
import { createPeerTransport, roomCodeFromUrl, withoutRoomParam, type Transport } from './net'
import { createGuestLobby, createHostLobby, type HostLobby, type OnlineLobby } from './session'
import { JoinScreen } from './ui/JoinScreen'
import { LobbyScreen } from './ui/LobbyScreen'
import { MainMenu } from './ui/MainMenu'
import { SubScreen } from './ui/SubScreen'
import type { ScreenId } from './ui/menuItems'
import './ui/shell.css'

/**
 * Dev builds only. Loaded on demand so PixiJS isn't fetched for the menu; in production builds
 * `import.meta.env.DEV` is false and the screen is left out of the bundle.
 */
const LocalTestScreen = import.meta.env.DEV ? lazy(() => import('./ui/LocalTestScreen')) : null

type AppScreen = ScreenId | 'localTest'

interface AppProps {
  /** How to reach the other player. Default: PeerJS. Tests pass an in-memory network. */
  createTransport?: () => Transport
}

function App({ createTransport = createPeerTransport }: AppProps) {
  // An invite link (`?room=<CODE>`) opens Join Game with the code filled in.
  const [inviteCode, setInviteCode] = useState(() => roomCodeFromUrl(window.location.href))
  const [screen, setScreen] = useState<AppScreen>(inviteCode ? 'join' : 'menu')
  // Created in event handlers (never during render), so StrictMode doesn't open two rooms.
  const [online, setOnline] = useState<OnlineLobby | HostLobby | null>(null)

  // Leave the room if the app goes away with one open.
  useEffect(() => () => online?.leave(), [online])

  const toMenu = () => {
    online?.leave()
    setOnline(null)
    setScreen('menu')
    // The invite has been used (or turned down): Join Game starts empty from now on.
    setInviteCode(null)
    if (roomCodeFromUrl(window.location.href)) {
      window.history.replaceState(null, '', withoutRoomParam(window.location.href))
    }
  }

  const select = (next: Exclude<ScreenId, 'menu'>) => {
    if (next === 'host') setOnline(createHostLobby({ transport: createTransport() }))
    setScreen(next)
  }

  const join = (code: string) => {
    setOnline(createGuestLobby({ transport: createTransport(), roomCode: code }))
  }

  if (screen === 'localTest' && LocalTestScreen) {
    return (
      <Suspense fallback={<p className="loading">Loading the store…</p>}>
        <LocalTestScreen onBack={toMenu} />
      </Suspense>
    )
  }

  let content
  if (screen === 'menu' || screen === 'localTest' || (screen === 'host' && !online)) {
    content = (
      <MainMenu
        onSelect={select}
        onLocalTest={LocalTestScreen ? () => setScreen('localTest') : undefined}
      />
    )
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
