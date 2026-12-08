import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { selectDayHud } from '@/src/session'
import { MACHINE_KINDS, createGame, startingUnlocks, withMachines, type GameState } from '@/src/sim'
import { DayPanel } from '@/src/ui/DayPanels'
import { shortStationName } from '@/src/ui/stationNames'
import { ShortcutHints } from '@/src/ui/ShortcutHints'
import { DEFAULT_KEY_BINDINGS } from '@/src/session'

/* 4.2: the arrange tab in the day panel (under Upgrades since 5.8). */

function atResults(kinds: Parameters<typeof withMachines>[1]): GameState {
  const base = createGame(5)
  return {
    ...base,
    unlocks: { ...startingUnlocks(), machines: [...MACHINE_KINDS] },
    layout: withMachines(base.layout, kinds).layout,
    day: { ...base.day, number: 13, phase: 'results', ticksLeft: null },
  }
}

function renderPanel(state: GameState, onMoveMachine = vi.fn()) {
  const day = selectDayHud(state, 'p1')
  render(
    <DayPanel
      day={day}
      partnerName="Theo"
      confirms
      hostName="Rosa"
      onReady={() => {}}
      onConfirm={() => {}}
      onMoveMachine={onMoveMachine}
    />
  )
  fireEvent.click(screen.getByRole('tab', { name: 'Upgrades' }))
  fireEvent.click(screen.getByRole('tab', { name: 'Arrange' }))
  return onMoveMachine
}

describe('the arrange tab', () => {
  it('moves the chosen machine to a free tile', () => {
    const onMove = renderPanel(atResults(['shaker', 'shaker']))
    const grid = screen.getByRole('group', { name: 'Equipment area' })
    // The first bought machine is chosen; the starting machines aren't buttons.
    expect(within(grid).getByRole('button', { name: /Choose Shaker 2/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(within(grid).getByRole('button', { name: /Choose Shaker 3/ }))
    fireEvent.click(
      within(grid).getByRole('button', { name: 'Move Shaker 3 to column 10, row 4: fits' })
    )
    expect(onMove).toHaveBeenCalledWith({
      step: { day: 13, step: 'next' },
      stationId: 'shaker-3',
      x: 10,
      y: 4,
      facing: 'west',
    })
    // Turned to be worked from the south, it would take the desk shelf's working spot.
    fireEvent.click(screen.getByRole('button', { name: 'South' }))
    expect(onMove).toHaveBeenCalledTimes(1)
    expect(
      screen.getByText(
        "Can't turn Shaker 3 where it stands: That's where the shelf is worked from. Pick a tile " +
          'where it fits worked from the south.'
      )
    ).toBeDefined()
    // The next tile clicked places it worked from the south: (9, 3) is worked from (9, 4).
    fireEvent.click(
      within(grid).getByRole('button', { name: 'Move Shaker 3 to column 9, row 3: fits' })
    )
    expect(onMove).toHaveBeenLastCalledWith(
      expect.objectContaining({ stationId: 'shaker-3', x: 9, y: 3, facing: 'south' })
    )
  })

  it('refuses an invalid place with the reason, without sending it', () => {
    const onMove = renderPanel(atResults(['shaker', 'shaker']))
    const grid = screen.getByRole('group', { name: 'Equipment area' })
    fireEvent.click(
      within(grid).getByRole('button', {
        // The store has its warehouse from day 1 (5.10), so the open floor is in both.
        name: 'Move Shaker 2 to column 7, row 3: Machines go on the open equipment floor.',
      })
    )
    expect(onMove).not.toHaveBeenCalled()
    expect(
      screen.getByText("Can't move Shaker 2 there: Machines go on the open equipment floor.")
    ).toBeDefined()
    // Worked from the north, it would take the shelf's working spot.
    fireEvent.click(screen.getByRole('button', { name: 'North' }))
    expect(onMove).not.toHaveBeenCalled()
    expect(
      screen.getByText(/^Can't turn Shaker 2 where it stands: That's where the shelf/)
    ).toBeDefined()
    // Back to the west, then a nudge east onto the walkway is fine.
    fireEvent.click(screen.getByRole('button', { name: 'West' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Shaker 2 east' }))
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ x: 9, y: 3, facing: 'west' }))
  })

  it('says when there is nothing to arrange', () => {
    renderPanel(atResults([]))
    expect(screen.getByText(/No machines to arrange yet/)).toBeDefined()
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

describe('station names in the grid (4.3)', () => {
  it('are short in the tile, full in the label', () => {
    expect(shortStationName('Shaker 2')).toBe('Sha 2')
    expect(shortStationName('Supply rack')).toBe('SR')
    expect(shortStationName('Express shaker 3')).toBe('ES 3')
    expect(shortStationName('Shelf')).toBe('She')
    expect(shortStationName('Bin')).toBe('Bin')
  })
})
