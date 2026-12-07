import { PlaceholderScreen } from './PlaceholderScreen'
import { MENU_ITEMS, type ScreenId } from './menuItems'

/** Screens with no flow of their own yet (Host and Join have their own screens). */
export type SimpleScreenId = Exclude<ScreenId, 'menu' | 'host' | 'join'>

interface SubScreenProps {
  screen: SimpleScreenId
  onBack: () => void
}

const COMING_SOON: Record<Exclude<SimpleScreenId, 'howToPlay'>, string> = {
  continue: 'Saved campaigns and save-code import arrive with the save system.',
  settings: 'Key remapping, volume, UI scale and reduced motion are on the way.',
}

/** Renders the screen for a non-menu destination. */
export function SubScreen({ screen, onBack }: SubScreenProps) {
  const title = MENU_ITEMS.find((item) => item.id === screen)?.label ?? ''
  if (screen === 'howToPlay') {
    return (
      <PlaceholderScreen title={title} onBack={onBack}>
        <p>
          You and a partner run a small paint shop, one working day at a time. Serve everyone who
          comes in while the doors are open, then finish the last orders and close up when you are
          ready.
        </p>
        <ul className="how-to-list">
          <li>Customers queue at the register and ask for a paint color and sheen.</li>
          <li>
            Grab a base can, tint it at the mixer, hammer a lid on, then let the shaker do its work.
          </li>
          <li>Hand the finished can over at the counter before the customer loses patience.</li>
          <li>Split the jobs, pass cans across counters, and keep the line moving.</li>
        </ul>
      </PlaceholderScreen>
    )
  }
  return (
    <PlaceholderScreen title={title} onBack={onBack}>
      <p>{COMING_SOON[screen]}</p>
    </PlaceholderScreen>
  )
}
