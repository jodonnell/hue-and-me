import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_KEY_BINDINGS,
  selectArrangeOptions,
  selectDayHud,
  type ArrangeHud,
} from '@/src/session'
import {
  MACHINE_KINDS,
  createGame,
  moveMachine,
  startingUnlocks,
  withMachines,
  type GameState,
  type MachineMove,
} from '@/src/sim'
import { undoStep } from '@/src/ui/arrangeUndo'
import { DayPanel } from '@/src/ui/DayPanels'
import { ShortcutHints } from '@/src/ui/ShortcutHints'

/*
 * The Arrange tab (4.2; 6.8: its own tab, everything inside): pick something up with a click or
 * a key, a ghost shows green or red with the reason, put it down, turn it, undo.
 */

function atResults(kinds: Parameters<typeof withMachines>[1] = []): GameState {
  const base = createGame(5)
  return {
    ...base,
    unlocks: { ...startingUnlocks(), machines: [...MACHINE_KINDS] },
    layout: withMachines(base.layout, kinds).layout,
    day: { ...base.day, number: 13, phase: 'results', ticksLeft: null },
  }
}

function panel(
  state: GameState,
  onMoveMachine: (move: MachineMove) => void,
  moves: Pick<ArrangeHud, 'waiting' | 'refused'> = { waiting: false, refused: null }
) {
  const day = selectDayHud(state, 'p1')
  return (
    <DayPanel
      day={{ ...day, arrange: day.arrange && { ...day.arrange, ...moves } }}
      partnerName="Theo"
      confirms
      hostName="Rosa"
      onReady={() => {}}
      onConfirm={() => {}}
      onMoveMachine={onMoveMachine}
      arrangeOptions={(id) => selectArrangeOptions(state, id)}
    />
  )
}

function renderPanel(state: GameState, onMoveMachine: (move: MachineMove) => void = vi.fn()) {
  const view = render(panel(state, onMoveMachine))
  fireEvent.click(screen.getByRole('tab', { name: 'Arrange' }))
  return { onMove: onMoveMachine, ...view }
}

const tile = (x: number, y: number) => document.querySelector(`[data-tile="${x},${y}"]`)!
const plan = () => screen.getByRole('application', { name: 'Store plan' })
const ghost = () => screen.queryByTestId('arrange-ghost')
const status = () => document.getElementById('arrange-status')!.textContent
const hover = (x: number, y: number) => fireEvent.pointerOver(tile(x, y))

describe('the arrange tab', () => {
  it('picks up a starting machine, shows a green ghost where it fits, and puts it down', () => {
    const { onMove } = renderPanel(atResults())
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Mixer' }))
    expect(ghost()).toHaveClass('fits')
    expect(status()).toMatch(/^Holding Mixer/)
    hover(3, 3)
    expect(ghost()).toHaveClass('fits')
    // Two tiles long (playtest).
    expect(ghost()).toHaveStyle({ gridColumn: '4 / 6', gridRow: '4 / 5' })
    expect(screen.getByText('Fits here')).toBeInTheDocument()
    expect(status()).toBe(
      'Mixer fits here, worked from the bottom (desk) side. Click or press Enter to put it down.'
    )
    fireEvent.click(tile(3, 3))
    expect(onMove).toHaveBeenCalledWith({
      step: { day: 13, step: 'next' },
      stationId: 'mixer-1',
      x: 3,
      y: 3,
      facing: 'south',
    })
    expect(ghost()).toBeNull()
    expect(screen.getByRole('button', { name: 'Undo (1)' })).toBeEnabled()
  })

  it('shows a red ghost with the reason where it can’t go, and never sends it', () => {
    const { onMove } = renderPanel(atResults())
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Can supply' }))
    // The customer floor, a working spot kept for a shelf upgrade, the way to the lid station.
    for (const [x, y, reason] of [
      [4, 7, 'Only on the staff floor: behind the desk or in the back rooms.'],
      [2, 3, "That's kept clear for a shelf upgrade."],
      [5, 2, 'It would block the way to the lid station.'],
      [5, 5, "That's where you start the day."],
    ] as const) {
      hover(x, y)
      expect(ghost(), `${x},${y}`).toHaveClass('blocked')
      expect(document.querySelector('.arrange-ghost-note')).toHaveTextContent(reason)
      expect(status()).toBe(`Can't put Can supply here: ${reason}`)
      fireEvent.click(tile(x, y))
      expect(onMove).not.toHaveBeenCalled()
      // Still held, to try somewhere else.
      expect(ghost()).not.toBeNull()
    }
  })

  it('turns what it holds with R (Shift+R the other way) and the buttons', () => {
    const { onMove } = renderPanel(atResults())
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Shelf' }))
    // The 2-wide shelf worked from the south turns to 1×2 worked from the west.
    fireEvent.keyDown(plan(), { key: 'r' })
    expect(ghost()).toHaveClass('facing-west')
    hover(9, 3)
    expect(ghost()).toHaveStyle({ gridColumn: '10 / 11', gridRow: '4 / 6' })
    fireEvent.keyDown(plan(), { key: 'R', shiftKey: true })
    expect(ghost()).toHaveClass('facing-south')
    fireEvent.click(screen.getByRole('button', { name: 'Turn left (Shift+R)' }))
    expect(ghost()).toHaveClass('facing-east')
    fireEvent.click(screen.getByRole('button', { name: 'Turn right (R)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Turn right (R)' }))
    expect(ghost()).toHaveClass('facing-west')
    fireEvent.click(tile(9, 3))
    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ stationId: 'shelf-1', x: 9, y: 3, facing: 'west' })
    )
  })

  it('works from the keyboard: arrows, Enter, Esc, and keeps the keys from the game', () => {
    const { onMove } = renderPanel(atResults())
    const windowKeys = vi.fn()
    window.addEventListener('keydown', windowKeys)
    try {
      const key = (k: string) => fireEvent.keyDown(plan(), { key: k })
      // The cursor starts on the first thing that moves (the can supply at 1, 1).
      key('ArrowRight')
      expect(status()).toBe('Can supply: click or press Enter to pick it up.')
      key('Enter')
      expect(status()).toMatch(/^Holding Can supply/)
      key('ArrowDown')
      key('ArrowDown')
      key('ArrowRight')
      key('ArrowRight')
      // Esc puts it back (and doesn't open the game menu).
      key('Escape')
      expect(ghost()).toBeNull()
      key('Enter')
      key('ArrowDown')
      key('ArrowDown')
      key('ArrowRight')
      key('ArrowRight')
      key('Enter')
      expect(onMove).toHaveBeenCalledWith(
        expect.objectContaining({ stationId: 'can-supply', x: 3, y: 3, facing: 'south' })
      )
      expect(windowKeys).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', windowKeys)
    }
  })

  it('says the desk stays put', () => {
    const { onMove } = renderPanel(atResults())
    fireEvent.click(within(plan()).getByRole('button', { name: 'Register (stays put)' }))
    expect(ghost()).toBeNull()
    expect(status()).toBe("Register stays where it is: the front desk and the aisles don't move.")
    expect(onMove).not.toHaveBeenCalled()
  })

  it('undoes this player’s last move, as a move back the host checks', () => {
    let state = atResults(['shaker'])
    const sent: MachineMove[] = []
    const onMove = (move: MachineMove) => {
      sent.push(move)
      const next = moveMachine(state, 'p1', move)
      if (next.ok) state = next.value
    }
    const view = renderPanel(state, onMove)
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Shaker 1' }))
    hover(3, 3)
    fireEvent.click(tile(3, 3))
    view.rerender(panel(state, onMove))
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Shaker 2' }))
    hover(16, 4)
    fireEvent.click(tile(16, 4))
    view.rerender(panel(state, onMove))
    expect(sent.map((m) => m.stationId)).toEqual(['shaker-1', 'shaker-2'])
    // Ctrl+Z (or the button) sends the newest back where it was.
    fireEvent.keyDown(plan(), { key: 'z', ctrlKey: true })
    expect(sent[2]).toEqual({
      step: sent[0].step,
      stationId: 'shaker-2',
      x: 8,
      y: 3,
      facing: 'west',
    })
    view.rerender(panel(state, onMove))
    expect(status()).toBe('Undone: Shaker 2 is back where it was.')
    fireEvent.click(screen.getByRole('button', { name: 'Undo (1)' }))
    expect(sent[3]).toMatchObject({ stationId: 'shaker-1', x: 7, y: 1, facing: 'south' })
    view.rerender(panel(state, onMove))
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
  })

  it('drops a move the partner has changed since instead of undoing it', () => {
    let state = atResults()
    const onMove = (move: MachineMove) => {
      const next = moveMachine(state, 'p1', move)
      if (next.ok) state = next.value
    }
    const view = renderPanel(state, onMove)
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Bin' }))
    hover(3, 3)
    fireEvent.click(tile(3, 3))
    // The partner moves the bin again.
    const step = { day: 13, step: 'next' } as const
    const partner = moveMachine(state, 'p2', {
      step,
      stationId: 'disposal-bin',
      x: 10,
      y: 3,
      facing: 'north',
    })
    if (!partner.ok) throw new Error(partner.reason)
    state = partner.value
    view.rerender(panel(state, onMove))
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo (1)' }))
    })
    expect(status()).toBe("Bin has been moved since, so that move can't be undone.")
    expect(state.layout.stations.find((s) => s.id === 'disposal-bin')).toMatchObject({
      x: 10,
      y: 3,
    })
    expect(undoStep([], selectDayHud(state, 'p1').arrange!)).toEqual({ kind: 'empty' })
  })
})

describe('the arrange tab and the host (6.8)', () => {
  it('puts a station down on the tile clicked, even with no hover before', () => {
    const { onMove } = renderPanel(atResults())
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Mixer' }))
    // The pointer jumped straight there (a touch screen, or a fast click): no pointer-over first.
    fireEvent.click(tile(3, 3))
    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ stationId: 'mixer-1', x: 3, y: 3, facing: 'south' })
    )
  })

  it('leaves Enter and Space on its own buttons to those buttons', () => {
    const { onMove } = renderPanel(atResults())
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Mixer' }))
    hover(3, 3)
    const turn = screen.getByRole('button', { name: 'Turn right (R)' })
    turn.focus()
    // Not taken by the plan (so the browser presses the button), and nothing put down.
    expect(fireEvent.keyDown(turn, { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(turn, { key: ' ' })).toBe(true)
    expect(onMove).not.toHaveBeenCalled()
    expect(ghost()).toHaveClass('facing-south')
    // The plan's own keys still work from there.
    expect(fireEvent.keyDown(turn, { key: 'r' })).toBe(false)
    expect(ghost()).toHaveClass('facing-west')
    // On the plan, Enter puts it down.
    fireEvent.keyDown(plan(), { key: 'R', shiftKey: true })
    fireEvent.keyDown(plan(), { key: 'Enter' })
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ x: 3, y: 3, facing: 'south' }))
  })

  it('keeps Enter for the plan when a station clicked has the focus', () => {
    // A: pick the shaker up with a click (its button takes the focus), move it with the arrows,
    // Enter: it's put down there, not put back.
    const { onMove } = renderPanel(atResults())
    const shaker = within(plan()).getByRole('button', { name: 'Pick up Shaker' })
    shaker.focus()
    fireEvent.click(shaker)
    fireEvent.keyDown(shaker, { key: 'ArrowDown' })
    fireEvent.keyDown(shaker, { key: 'ArrowDown' })
    expect(fireEvent.keyDown(shaker, { key: 'Enter' })).toBe(false)
    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ stationId: 'shaker-1', x: 7, y: 3, facing: 'south' })
    )
    // B: click the mixer, Esc, arrow to the lid station (past the mixer's second tile), Enter
    // (Space too): the lid station is picked up, not the mixer.
    const mixer = within(plan()).getByRole('button', { name: 'Pick up Mixer' })
    mixer.focus()
    fireEvent.click(mixer)
    fireEvent.keyDown(mixer, { key: 'Escape' })
    expect(ghost()).toBeNull()
    fireEvent.keyDown(mixer, { key: 'ArrowRight' })
    fireEvent.keyDown(mixer, { key: 'ArrowRight' })
    expect(fireEvent.keyDown(mixer, { key: ' ' })).toBe(false)
    expect(status()).toMatch(/^Holding Lid station/)
    fireEvent.keyDown(mixer, { key: 'Escape' })
    expect(fireEvent.keyDown(mixer, { key: 'Enter' })).toBe(false)
    expect(status()).toMatch(/^Holding Lid station/)
  })

  it('holds back while its last move is on its way, then says why the host refused it', () => {
    const state = atResults()
    const onMove = vi.fn()
    const view = renderPanel(state, onMove)
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Mixer' }))
    fireEvent.click(tile(3, 3))
    expect(onMove).toHaveBeenCalledTimes(1)
    // The layout hasn't caught up: nothing else is picked up or undone meanwhile.
    view.rerender(panel(state, onMove, { waiting: true, refused: null }))
    const waitNote = 'Just a moment: your last move is still on its way.'
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Bin' }))
    expect(ghost()).toBeNull()
    expect(status()).toBe(waitNote)
    fireEvent.keyDown(plan(), { key: 'z', ctrlKey: true })
    expect(onMove).toHaveBeenCalledTimes(1)
    // The host refused it (the partner put something there first): it says why, and the move
    // leaves Undo (it never happened).
    const refused = {
      id: 1,
      stationId: 'mixer-1',
      x: 3,
      y: 3,
      facing: 'south' as const,
      text: "Couldn't move the mixer: something is already there.",
    }
    view.rerender(panel(state, onMove, { waiting: false, refused }))
    expect(status()).toBe(refused.text)
    expect(document.getElementById('arrange-status')).toHaveClass('refused')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    // And it can be picked up again.
    fireEvent.click(within(plan()).getByRole('button', { name: 'Pick up Bin' }))
    expect(ghost()).not.toBeNull()
  })
})

describe('Tab while the day panel is open', () => {
  const tab = (shift = false) => {
    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      code: 'Tab',
      shiftKey: shift,
      bubbles: true,
      cancelable: true,
    })
    window.dispatchEvent(event)
    return event
  }

  it('moves focus instead of opening the color book', () => {
    const onRecipeBook = vi.fn()
    render(
      <ShortcutHints
        bindings={DEFAULT_KEY_BINDINGS}
        active
        onRecipeBook={onRecipeBook}
        tabMovesFocus
      />
    )
    for (const shift of [false, true]) {
      expect(tab(shift).defaultPrevented).toBe(false)
    }
    expect(onRecipeBook).not.toHaveBeenCalled()
    // The book's hint still opens it.
    fireEvent.click(screen.getByRole('button', { name: /Recipe book/ }))
    expect(onRecipeBook).toHaveBeenCalledTimes(1)
  })

  it('opens the color book during the day', () => {
    const onRecipeBook = vi.fn()
    render(<ShortcutHints bindings={DEFAULT_KEY_BINDINGS} active onRecipeBook={onRecipeBook} />)
    expect(tab().defaultPrevented).toBe(true)
    expect(onRecipeBook).toHaveBeenCalledTimes(1)
  })
})
