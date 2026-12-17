import { CONFIG } from '@/src/sim'
import { PlaceholderScreen } from './PlaceholderScreen'
import { MENU_ITEMS, type ScreenId } from './menuItems'

/** Screens with no flow of their own (Host, Join, Continue and Settings have their own screens). */
export type SimpleScreenId = Exclude<
  ScreenId,
  'menu' | 'host' | 'join' | 'continue' | 'tutorial' | 'settings'
>

interface SubScreenProps {
  screen: SimpleScreenId
  onBack: () => void
}

/** Renders the screen for a non-menu destination. */
export function SubScreen({ screen, onBack }: SubScreenProps) {
  const title = MENU_ITEMS.find((item) => item.id === screen)?.label ?? ''
  return (
    <PlaceholderScreen title={title} onBack={onBack}>
      <p>
        You and a partner run a small paint shop, one working day at a time. Serve everyone who
        comes in while the doors are open, then finish the last orders and close up when you are
        ready.
      </p>
      <ul className="how-to-list">
        <li>
          Customers queue at the register and ask for a paint color and sheen, most for a full{' '}
          {CONFIG.canSizeOunces} oz can, some for less: pour just the amount on their ticket.
        </li>
        <li>
          Grab an empty can, pick a sheen, mix the color from its recipe in parts, hammer a lid on,
          then let the shaker do its work.
        </li>
        <li>Hand the finished can over at the counter before the customer loses patience.</li>
        <li>Split the jobs, pass cans across counters, and keep the line moving.</li>
      </ul>
    </PlaceholderScreen>
  )
}
