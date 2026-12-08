import { fireEvent, render, screen } from '@testing-library/react'
import { act } from 'react'
import { createLocalGame, type DayHud } from '@/src/session'
import { CONFIG, createGame, startingStock } from '@/src/sim'
import { DayClock, DayPanel } from '@/src/ui/DayPanels'
import { clockText, dayClockText } from '@/src/ui/dayText'

function day(patch: Partial<DayHud> = {}): DayHud {
  return {
    number: 3,
    phase: 'beforeOpening',
    secondsLeft: null,
    awaitingReady: true,
    readyFor: { day: 3, step: 'open' },
    selfReady: false,
    partnerReady: false,
    canConfirm: false,
    forecast: { min: 5, max: 7 },
    stats: { cansSold: 4, sales: 104, tips: 9, customersServed: 3, customersLost: 1 },
    totals: { cansSold: 10, sales: 260, tips: 21, customersServed: 8, customersLost: 2 },
    stock: startingStock(),
    ...patch,
  }
}

const unlocks = { colors: ['WHT-01', 'BLU-02'], sheens: ['matte', 'semiGloss'] as const }

function panel(hud: DayHud, confirms: boolean) {
  const onReady = vi.fn()
  const onConfirm = vi.fn()
  render(
    <DayPanel
      day={hud}
      unlocks={{ colors: unlocks.colors, sheens: [...unlocks.sheens] }}
      partnerName="Theo"
      confirms={confirms}
      hostName="Rosa"
      onReady={onReady}
      onConfirm={confirms ? onConfirm : null}
    />
  )
  return { onReady, onConfirm }
}

describe('the day clock', () => {
  it('shows the day, the phase and the time left', () => {
    expect(clockText(239)).toBe('3:59')
    expect(clockText(5)).toBe('0:05')
    expect(dayClockText(day())).toBe('Day 3 · Before opening')
    expect(dayClockText(day({ secondsLeft: 2 }))).toBe('Day 3 · Opening in 2')
    expect(dayClockText(day({ phase: 'open', secondsLeft: 222 }))).toBe('Day 3 · Open · 3:42')
    expect(dayClockText(day({ phase: 'afterHours', secondsLeft: 45 }))).toBe(
      'Day 3 · After hours · 0:45'
    )
    expect(dayClockText(day({ phase: 'lightsOut', secondsLeft: 3 }))).toBe('Day 3 · Lights out')
    expect(dayClockText(day({ phase: 'results' }))).toBe('Day 3 · Closed')
    render(<DayClock day={day({ phase: 'afterHours', secondsLeft: 45 })} />)
    expect(screen.getByRole('timer')).toHaveTextContent('Day 3 · After hours · 0:45')
    expect(screen.getByText(/Doors closed/)).toBeInTheDocument()
  })
})

describe('the day panel', () => {
  it('shows the forecast, stock and colors before opening, with the ready flow', () => {
    const { onReady, onConfirm } = panel(day(), true)
    expect(screen.getByRole('heading', { name: 'Day 3' })).toBeInTheDocument()
    expect(screen.getByText(/about 5–7 cans/)).toBeInTheDocument()
    expect(
      screen.getByText(/12 empty cans; Matte 8, Semi-Gloss 8; White 32 oz/)
    ).toBeInTheDocument()
    expect(screen.getByText('Colors: White, Sky Blue.')).toBeInTheDocument()
    expect(screen.getByText('Theo: not ready')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the store' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Ready' }))
    expect(onReady).toHaveBeenCalledWith(true, { day: 3, step: 'open' })
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('lets the host confirm once both are ready; the guest waits for the host', () => {
    const { onConfirm } = panel(
      day({ selfReady: true, partnerReady: true, canConfirm: true }),
      true
    )
    expect(screen.getByRole('button', { name: 'Not ready' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Open the store' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('gives the guest no confirm button, only who it waits for', () => {
    panel(day({ selfReady: true, partnerReady: true, canConfirm: true }), false)
    expect(screen.queryByRole('button', { name: 'Open the store' })).toBeNull()
    expect(screen.getByText('Waiting for Rosa to open the store.')).toBeInTheDocument()
  })

  it('counts down once confirmed', () => {
    panel(day({ secondsLeft: 2 }), true)
    expect(screen.getByRole('status')).toHaveTextContent('Opening in 2…')
    expect(screen.queryByRole('button', { name: 'Ready' })).toBeNull()
  })

  it("shows the day's results and the next day's ready flow", () => {
    panel(day({ phase: 'results', readyFor: { day: 3, step: 'next' } }), true)
    expect(screen.getByRole('heading', { name: 'Day 3 results' })).toBeInTheDocument()
    expect(screen.getByText('Customers served').nextSibling).toHaveTextContent('3')
    expect(screen.getByText('Customers lost').nextSibling).toHaveTextContent('1')
    expect(screen.getByText('Sales').nextSibling).toHaveTextContent('$104')
    expect(screen.getByText('Tips').nextSibling).toHaveTextContent('$9')
    // Beside each, the total over every day.
    expect(screen.getByText('Sales').nextSibling?.nextSibling).toHaveTextContent('$260')
    expect(screen.getByRole('columnheader', { name: 'All days' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
  })

  it('is hidden while the store is open', () => {
    const { container } = render(
      <DayPanel
        day={day({ phase: 'open', secondsLeft: 100, awaitingReady: false, readyFor: null })}
        unlocks={{ colors: [], sheens: [] }}
        partnerName="Theo"
        confirms
        hostName="Rosa"
        onReady={() => {}}
        onConfirm={() => {}}
      />
    )
    expect(container).toBeEmptyDOMElement()
  })
})

describe('solo play', () => {
  it('needs only the player: the idle partner is always ready', () => {
    let scheduled: (() => void) | null = null
    let time = 0
    const game = createLocalGame({
      readInput: () => ({ moveX: 0, moveY: 0 }),
      now: () => time,
      scheduleFrame: (callback) => {
        scheduled = callback
        return () => {}
      },
      initialState: createGame(1),
    })
    game.start()
    expect(game.getHud().day.partnerReady).toBe(true)
    expect(game.confirmDay()).toBe('Both players must be ready.')
    game.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day: 1, step: 'open' } })
    act(() => {
      time += 1000 / CONFIG.tickRate
      const run = scheduled
      scheduled = null
      run?.()
    })
    expect(game.getHud().day.selfReady).toBe(true)
    expect(game.confirmDay()).toBeNull()
    game.setPaused(true)
    expect(game.confirmDay()).toBe('The game is paused.')
    expect(game.getHud().day.secondsLeft).toBe(CONFIG.days.countdownSeconds)
  })
})
