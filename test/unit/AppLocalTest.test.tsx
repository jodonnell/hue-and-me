import { fireEvent, render, screen } from '@testing-library/react'
import App from '../../src/App'
// Loaded up front (the stub below): the screen is lazy (`React.lazy`), and loading it on first use
// takes real time, while `findBy…` gives up after a second. Cached, only React's own update is
// waited for.
import '../../src/ui/LocalTestScreen'

// The real screen loads PixiJS, which needs WebGL; jsdom has none.
vi.mock('../../src/ui/LocalTestScreen', () => ({
  default: ({ title, onBack }: { title?: string; onBack: () => void }) => (
    <div>
      <h1>{title ?? 'Local Test'} (stub)</h1>
      <button type="button" onClick={onBack}>
        Back to menu
      </button>
    </div>
  ),
}))

describe('Local Test entry', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('is offered outside the main menu list in dev builds', () => {
    expect(import.meta.env.DEV).toBe(true)
    render(<App />)
    const devNav = screen.getByRole('navigation', { name: 'Developer tools' })
    expect(devNav).toHaveTextContent('Local Test')
  })

  it('opens the local test screen lazily and returns to the menu', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Local Test/ }))
    expect(await screen.findByRole('heading', { name: 'Local Test (stub)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
  })

  it('opens straight into a solo game with ?solo, and back to a plain menu', async () => {
    window.history.replaceState(null, '', '/?solo&room=ABC234')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Solo (stub)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
    expect(window.location.search).toBe('')
  })

  it('opens the tutorial from the main menu, and stops suggesting it', async () => {
    window.localStorage.clear()
    render(<App />)
    expect(screen.getByRole('note')).toHaveTextContent(/tutorial/i)
    fireEvent.click(screen.getByRole('button', { name: /^Tutorial/ }))
    expect(await screen.findByRole('heading', { name: 'Tutorial (stub)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    window.localStorage.clear()
  })

  it('opens straight into the tutorial with ?tutorial', async () => {
    window.history.replaceState(null, '', '/?tutorial')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Tutorial (stub)' })).toBeInTheDocument()
  })

  it('ignores an invalid ?solo value', () => {
    window.history.replaceState(null, '', '/?solo=maybe')
    render(<App />)
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
  })
})
