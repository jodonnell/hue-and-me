import { fireEvent, render, screen, within } from '@testing-library/react'
import App from '../../src/App'

const MENU_LABELS = ['Host Game', 'Join Game', 'Continue', 'Settings', 'How to Play']

function menuButtons() {
  const nav = screen.getByRole('navigation', { name: 'Main menu' })
  return within(nav).getAllByRole('button')
}

describe('App shell', () => {
  it('shows the game title and the five main menu options in order', () => {
    render(<App />)
    expect(screen.getByRole('heading', { level: 1, name: 'Hue And Me' })).toBeInTheDocument()
    const labels = menuButtons().map(
      (button) => button.querySelector('.menu-label')?.textContent ?? ''
    )
    expect(labels).toEqual(MENU_LABELS)
  })

  it('has none of the template copy left', () => {
    const { container } = render(<App />)
    expect(container).not.toHaveTextContent(/\bvite\b|replace this section|get started/i)
  })

  it.each(MENU_LABELS)('opens the %s screen and returns to the menu', (label) => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }))

    expect(screen.getByRole('heading', { level: 1, name: label })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main menu' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(menuButtons()).toHaveLength(MENU_LABELS.length)
  })

  it('explains the basics on the How to Play screen', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^How to Play/ }))
    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0)
  })
})
