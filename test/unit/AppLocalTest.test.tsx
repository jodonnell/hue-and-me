import { fireEvent, render, screen } from '@testing-library/react'
import App from '../../src/App'

// The real screen loads PixiJS, which needs WebGL; jsdom has none.
vi.mock('../../src/ui/LocalTestScreen', () => ({
  default: ({ onBack }: { onBack: () => void }) => (
    <div>
      <h1>Local Test (stub)</h1>
      <button type="button" onClick={onBack}>
        Back to menu
      </button>
    </div>
  ),
}))

describe('Local Test entry', () => {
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
})
