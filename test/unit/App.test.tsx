import { fireEvent, render, screen, within } from '@testing-library/react'
import App from '../../src/App'
import { createFakeNetwork } from '../../src/net'

/** The app on an in-memory network, so Host Game never reaches a real broker. */
function renderApp() {
  const network = createFakeNetwork()
  return render(<App createTransport={network.transport} />)
}

const MENU_LABELS = ['Host Game', 'Join Game', 'Continue', 'Tutorial', 'Settings', 'How to Play']

function menuButtons() {
  const nav = screen.getByRole('navigation', { name: 'Main menu' })
  return within(nav).getAllByRole('button')
}

describe('App shell', () => {
  it('shows the game title and the six main menu options in order', () => {
    renderApp()
    expect(screen.getByRole('heading', { level: 1, name: 'Hue And Me' })).toBeInTheDocument()
    const labels = menuButtons().map(
      (button) => button.querySelector('.menu-label')?.textContent ?? ''
    )
    expect(labels).toEqual(MENU_LABELS)
  })

  it('has none of the template copy left', () => {
    const { container } = renderApp()
    expect(container).not.toHaveTextContent(/\bvite\b|replace this section|get started/i)
  })

  // The Tutorial opens the game screen (see AppTutorial.test.tsx).
  it.each(MENU_LABELS.filter((l) => l !== 'Tutorial'))(
    'opens the %s screen and returns to the menu',
    (label) => {
      renderApp()
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }))

      expect(screen.getByRole('heading', { level: 1, name: label })).toBeInTheDocument()
      expect(screen.queryByRole('navigation', { name: 'Main menu' })).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /^(Back to menu|Leave room)$/ }))
      expect(menuButtons()).toHaveLength(MENU_LABELS.length)
    }
  )

  it('explains the basics on the How to Play screen', () => {
    renderApp()
    fireEvent.click(screen.getByRole('button', { name: /^How to Play/ }))
    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0)
  })
})
