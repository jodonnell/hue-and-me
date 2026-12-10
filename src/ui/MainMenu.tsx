import { MENU_ITEMS, type ScreenId } from './menuItems'

interface MainMenuProps {
  onSelect: (screen: Exclude<ScreenId, 'menu'>) => void
  /**
   * A first visit (5.5): suggest the tutorial, with a way to say no thanks (`onDismissNudge`).
   */
  suggestTutorial?: boolean
  onDismissNudge?: () => void
  /** Shown only when given (dev builds): opens the local test store. */
  onLocalTest?: () => void
}

export function MainMenu({
  onSelect,
  onLocalTest,
  suggestTutorial = false,
  onDismissNudge,
}: MainMenuProps) {
  return (
    <main className="screen main-menu">
      <header className="title-block">
        <div className="swatches" aria-hidden="true">
          <span className="swatch teal" />
          <span className="swatch cream" />
          <span className="swatch orange" />
        </div>
        <h1>Hue And Me</h1>
        {/* Like the shop's sign: the company line over a stroke of paint in each colour. */}
        <p className="sign-line" aria-hidden="true">
          <span className="sign-co">Paint Co.</span>
          <span className="sign-strokes">
            <span />
            <span />
            <span />
            <span />
          </span>
        </p>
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
      {suggestTutorial && (
        <p className="tutorial-nudge" role="note">
          New here? The tutorial shows the whole job in a few minutes.
          <button type="button" className="small-button" onClick={() => onSelect('tutorial')}>
            Start the tutorial
          </button>
          {onDismissNudge && (
            <button type="button" className="small-button" onClick={onDismissNudge}>
              No thanks
            </button>
          )}
        </p>
      )}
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
