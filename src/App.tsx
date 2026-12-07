import { lazy, Suspense, useState } from 'react'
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

function App() {
  const [screen, setScreen] = useState<AppScreen>('menu')
  const toMenu = () => setScreen('menu')

  if (screen === 'localTest' && LocalTestScreen) {
    return (
      <Suspense fallback={<p className="loading">Loading the store…</p>}>
        <LocalTestScreen onBack={toMenu} />
      </Suspense>
    )
  }

  return (
    <div className="app-shell">
      {screen === 'menu' || screen === 'localTest' ? (
        <MainMenu
          onSelect={setScreen}
          onLocalTest={LocalTestScreen ? () => setScreen('localTest') : undefined}
        />
      ) : (
        <SubScreen screen={screen} onBack={toMenu} />
      )}
    </div>
  )
}

export default App
