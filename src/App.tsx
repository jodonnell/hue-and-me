import { useState } from 'react'
import { MainMenu } from './ui/MainMenu'
import { SubScreen } from './ui/SubScreen'
import type { ScreenId } from './ui/menuItems'
import './ui/shell.css'

function App() {
  const [screen, setScreen] = useState<ScreenId>('menu')

  return (
    <div className="app-shell">
      {screen === 'menu' ? (
        <MainMenu onSelect={setScreen} />
      ) : (
        <SubScreen screen={screen} onBack={() => setScreen('menu')} />
      )}
    </div>
  )
}

export default App
