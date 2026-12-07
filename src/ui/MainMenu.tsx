import { MENU_ITEMS, type ScreenId } from './menuItems'

interface MainMenuProps {
  onSelect: (screen: Exclude<ScreenId, 'menu'>) => void
  /** Shown only when given (dev builds): opens the local test store. */
  onLocalTest?: () => void
}

export function MainMenu({ onSelect, onLocalTest }: MainMenuProps) {
  return (
    <main className="screen main-menu">
      <header className="title-block">
        <div className="swatches" aria-hidden="true">
          <span className="swatch teal" />
          <span className="swatch cream" />
          <span className="swatch orange" />
        </div>
        <h1>Hue And Me</h1>
        <p className="tagline">A two-player paint shop. Mix it, shake it, sell it, together.</p>
      </header>
      <nav aria-label="Main menu">
        <ul className="menu-list">
          {MENU_ITEMS.map((item) => (
            <li key={item.id}>
              <button type="button" className="menu-button" onClick={() => onSelect(item.id)}>
                <span className="menu-label">{item.label}</span>
                <span className="menu-blurb">{item.blurb}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {onLocalTest && (
        <nav aria-label="Developer tools" className="dev-tools">
          <button type="button" className="dev-button" onClick={onLocalTest}>
            Local Test <span className="dev-note">dev build only</span>
          </button>
        </nav>
      )}
    </main>
  )
}
