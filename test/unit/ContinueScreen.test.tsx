import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from '../../src/App'
import { createFakeNetwork } from '../../src/net'
import { SAVE_CONFIG, SAVE_ERROR_MESSAGES, createSaveStore, encodeSaveCode } from '../../src/save'
import { ContinueScreen } from '../../src/ui/ContinueScreen'
import { memoryStorage } from './netHelpers'
import { sampleSave } from './saveHelpers'

const ROSA = sampleSave()
const MIA = sampleSave({
  id: 'fedcba9876543210',
  label: 'Mia & Jo',
  savedAt: ROSA.savedAt + 60_000,
  fromPartner: true,
  campaign: { ...ROSA.campaign, storedCans: [] },
})

function store(...saves: (typeof ROSA)[]) {
  const s = createSaveStore(memoryStorage())
  for (const save of saves) s.put(save)
  return s
}

function campaigns() {
  return within(screen.getByRole('list', { name: 'Saved campaigns' }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('.campaign-title')?.textContent)
}

describe('the Continue screen', () => {
  it('lists saved campaigns, newest first, and deletes after a second click', () => {
    const saves = store(ROSA, MIA)
    render(<ContinueScreen saves={saves} onLoad={() => {}} onBack={() => {}} />)
    expect(campaigns()).toEqual(['Mia & Jo', 'Rosa & Theo'])
    expect(screen.getByText(/Copy from your partner/)).toBeInTheDocument()
    expect(screen.getByText(/Day 1 · \$150 · 1 can/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Delete Mia & Jo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }))
    expect(campaigns()).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Delete Mia & Jo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Really delete Mia & Jo' }))
    expect(campaigns()).toEqual(['Rosa & Theo'])
    expect(saves.list()).toEqual([ROSA])
  })

  it('says so when there is nothing saved', () => {
    render(<ContinueScreen saves={store()} onLoad={() => {}} onBack={() => {}} />)
    expect(screen.getByText(/No saved campaigns/)).toBeInTheDocument()
  })

  it('imports a pasted code, and explains a bad one', async () => {
    const saves = store()
    render(<ContinueScreen saves={saves} onLoad={() => {}} onBack={() => {}} />)
    const field = screen.getByLabelText('Import a save code')
    const code = await encodeSaveCode(ROSA)

    fireEvent.change(field, { target: { value: code.slice(0, -3) } })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(SAVE_ERROR_MESSAGES.damaged)

    fireEvent.change(field, { target: { value: 'HUE9.00000000.AAAA' } })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(SAVE_ERROR_MESSAGES.futureVersion)

    fireEvent.change(field, { target: { value: code } })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    expect(await screen.findByText('Imported Rosa & Theo.')).toBeInTheDocument()
    expect(campaigns()).toEqual(['Rosa & Theo'])
    expect(saves.list()).toEqual([ROSA])
  })

  it('refuses an older code of a campaign saved here, and says when the list is full', async () => {
    const saves = store(ROSA)
    render(<ContinueScreen saves={saves} onLoad={() => {}} onBack={() => {}} />)
    const field = screen.getByLabelText('Import a save code')
    fireEvent.change(field, {
      target: { value: await encodeSaveCode({ ...ROSA, savedAt: ROSA.savedAt - 1000 }) },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /already has a later save of Rosa & Theo/
    )
    expect(saves.list()).toEqual([ROSA])

    for (let n = 0; n < SAVE_CONFIG.maxCampaigns; n++) {
      saves.put({ ...ROSA, id: n.toString(16).padStart(16, 'b'), savedAt: ROSA.savedAt + n })
    }
    fireEvent.change(field, {
      target: { value: await encodeSaveCode({ ...MIA, savedAt: ROSA.savedAt - 5000 }) },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Continue list is full/)
    expect(saves.get(MIA.id)).toBeNull()
  })

  it('imports a .hue file', async () => {
    const saves = store()
    render(<ContinueScreen saves={saves} onLoad={() => {}} onBack={() => {}} />)
    const file = new File([await encodeSaveCode(MIA)], 'mia.hue', { type: 'text/plain' })
    fireEvent.change(screen.getByLabelText('Choose a .hue file'), { target: { files: [file] } })
    await waitFor(() => expect(saves.list()).toEqual([MIA]))
    expect(campaigns()).toEqual(['Mia & Jo'])
  })

  it('refuses a file too big to be a save without reading it', async () => {
    render(<ContinueScreen saves={store()} onLoad={() => {}} onBack={() => {}} />)
    const file = new File(['x'.repeat(70 * 1024)], 'big.hue')
    fireEvent.change(screen.getByLabelText('Choose a .hue file'), { target: { files: [file] } })
    expect(await screen.findByRole('alert')).toHaveTextContent(SAVE_ERROR_MESSAGES.tooLarge)
  })

  it('copies a save code', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      render(<ContinueScreen saves={store(ROSA)} onLoad={() => {}} onBack={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
      expect(await screen.findByText('Save code copied.')).toBeInTheDocument()
      expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/^HUE1\./))
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard')
    }
  })
})

describe('continuing from the main menu', () => {
  it('hosts a room for the campaign', async () => {
    const network = createFakeNetwork()
    render(<App createTransport={network.transport} saves={store(ROSA)} />)
    fireEvent.click(screen.getByRole('button', { name: /^Continue/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue Rosa & Theo' }))
    await network.flush()
    expect(await screen.findByText('Continuing Rosa & Theo.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Continue' })).toBeInTheDocument()
    expect(screen.getByText('Waiting for Theo…')).toBeInTheDocument()
    expect(network.listeningIds()).toEqual(['hue-and-me-HUE234'])
    fireEvent.click(screen.getByRole('button', { name: 'Leave room' }))
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
  })
})
