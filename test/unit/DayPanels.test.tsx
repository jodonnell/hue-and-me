import { fireEvent, render, screen, within } from '@testing-library/react'
import { act } from 'react'
import { createLocalGame, type DayHud, type ReviewCanHud } from '@/src/session'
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
    stats: {
      cansSold: 4,
      sales: 104,
      tips: 9,
      customersServed: 3,
      customersLost: 1,
      materialCost: 0,
      waste: 0,
      walkOutTips: 0,
      spentOnCans: 0,
      spentOnSheens: 0,
      spentOnIngredients: 0,
      spentOnStorage: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
    },
    totals: {
      cansSold: 10,
      sales: 260,
      tips: 21,
      customersServed: 8,
      customersLost: 2,
      materialCost: 0,
      waste: 0,
      walkOutTips: 0,
      spentOnCans: 0,
      spentOnSheens: 0,
      spentOnIngredients: 0,
      spentOnStorage: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
    },
    stock: startingStock(),
    results: null,
    review: null,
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

  it("shows the day's results, rating and the next day's ready flow", () => {
    const stats = { ...day().stats, materialCost: 36, waste: 5 }
    panel(
      day({
        phase: 'results',
        readyFor: { day: 3, step: 'next' },
        stats,
        totals: { ...day().totals, materialCost: 90, waste: 5 },
        results: {
          day: 3,
          customersServed: 3,
          customersLost: 1,
          cansSold: 4,
          sales: 104,
          tips: 9,
          materialCost: 36,
          waste: 14,
          storedValue: 19,
          workInProgress: 0,
          averageFulfilmentSeconds: 65,
          satisfactionPercent: 58,
          operatingProfit: 63,
          cash: 213,
          lifetimeSales: 260,
          rating: 'bronze',
        },
        review: { day: 3, shelfCapacity: 2, shelfUsed: 0, cans: [] },
      }),
      true
    )
    expect(screen.getByRole('heading', { name: 'Day 3 results' })).toBeInTheDocument()
    expect(screen.getByText('Customers served').nextSibling).toHaveTextContent('3')
    expect(screen.getByText('Customers lost').nextSibling).toHaveTextContent('1')
    expect(screen.getByText('Sales').nextSibling).toHaveTextContent('$104')
    expect(screen.getByText('Tips').nextSibling).toHaveTextContent('$9')
    expect(screen.getByText('Material cost').nextSibling).toHaveTextContent('$36')
    // Waste counts the review's pending throw-aways ($9 here) in both columns.
    expect(screen.getByText('Waste').nextSibling).toHaveTextContent('$14')
    expect(screen.getByText('Waste').nextSibling?.nextSibling).toHaveTextContent('$14')
    // Beside each, the total over every day.
    expect(screen.getByText('Sales').nextSibling?.nextSibling).toHaveTextContent('$260')
    expect(screen.getByRole('columnheader', { name: 'All days' })).toBeInTheDocument()
    expect(screen.getByText('Stored paint value').nextSibling).toHaveTextContent('$19')
    expect(screen.getByText('Average time per order').nextSibling).toHaveTextContent('1:05')
    expect(screen.getByText('Satisfaction').nextSibling).toHaveTextContent('58%')
    expect(screen.getByText('Operating profit').nextSibling).toHaveTextContent('$63')
    expect(screen.getByText('Cash').nextSibling).toHaveTextContent('$213')
    expect(screen.getByText('Lifetime sales').nextSibling).toHaveTextContent('$260')
    expect(screen.getByText(/Rating:/)).toHaveTextContent('Rating: Bronze')
    expect(screen.getByText('No cans left in the store.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
  })

  it('lists purchases and unfinished cans only once there are some, outside operating profit', () => {
    const results = {
      day: 3,
      customersServed: 3,
      customersLost: 1,
      cansSold: 4,
      sales: 104,
      tips: 9,
      materialCost: 36,
      waste: 5,
      storedValue: 19,
      workInProgress: 0,
      averageFulfilmentSeconds: 65,
      satisfactionPercent: 58,
      operatingProfit: 72,
      cash: 213,
      lifetimeSales: 260,
      rating: 'bronze' as const,
    }
    const results3 = (patch: Partial<DayHud>) =>
      day({ phase: 'results', readyFor: { day: 3, step: 'next' }, results, ...patch })
    const { unmount } = render(
      <DayPanel
        day={results3({})}
        unlocks={{ colors: [], sheens: [] }}
        partnerName="Theo"
        confirms={false}
        hostName="Rosa"
        onReady={vi.fn()}
        onConfirm={null}
      />
    )
    expect(screen.queryByText('Purchases')).toBeNull()
    expect(screen.queryByText('Unfinished cans value')).toBeNull()
    unmount()
    render(
      <DayPanel
        day={results3({
          stats: { ...day().stats, spentOnCans: 15 },
          totals: { ...day().totals, spentOnCans: 15, spentOnStorage: 100 },
          results: { ...results, workInProgress: 5 },
        })}
        unlocks={{ colors: [], sheens: [] }}
        partnerName="Theo"
        confirms={false}
        hostName="Rosa"
        onReady={vi.fn()}
        onConfirm={null}
      />
    )
    expect(screen.getByText('Purchases').nextSibling).toHaveTextContent('$15')
    expect(screen.getByText('Purchases').nextSibling?.nextSibling).toHaveTextContent('$115')
    expect(screen.getByText('Unfinished cans value').nextSibling).toHaveTextContent('$5')
    expect(screen.getByText('Operating profit').nextSibling).toHaveTextContent('$72')
  })

  it('lists every can for the review; keeping one the shelf has no room for is off', () => {
    const can = (patch: Partial<ReviewCanHud>): ReviewCanHud => ({
      id: 'can-1',
      color: 'BLU-02',
      sheen: 'matte',
      state: 'finished',
      ounces: 4,
      place: 'shelf',
      heldBy: null,
      completed: true,
      keep: true,
      canKeep: true,
      cost: 10,
      ...patch,
    })
    const onReview = vi.fn()
    render(
      <DayPanel
        day={day({
          phase: 'results',
          readyFor: { day: 3, step: 'next' },
          results: {
            ...day().stats,
            day: 3,
            storedValue: 10,
            workInProgress: 0,
            averageFulfilmentSeconds: null,
            satisfactionPercent: null,
            operatingProfit: 0,
            cash: 150,
            lifetimeSales: 0,
            rating: null,
          },
          review: {
            day: 3,
            shelfCapacity: 2,
            shelfUsed: 2,
            cans: [
              can({}),
              can({ id: 'can-2', place: 'hands', heldBy: 'partner' }),
              can({ id: 'can-3', place: 'pickupArea', keep: false, canKeep: false }),
              can({
                id: 'can-4',
                color: null,
                ounces: 2,
                state: 'mixing',
                place: 'mixer',
                completed: false,
              }),
            ],
          },
        })}
        unlocks={{ colors: [], sheens: [] }}
        partnerName="Theo"
        confirms
        hostName="Rosa"
        onReady={() => {}}
        onConfirm={() => {}}
        onReview={onReview}
      />
    )
    expect(screen.getByText(/Rating:/)).toHaveTextContent('No rating')
    expect(screen.getByText(/Shelf: 2 of 2 used/)).toBeInTheDocument()
    expect(screen.getByText(/in Theo's hands/)).toBeInTheDocument()
    const rows = screen.getAllByRole('listitem').filter((li) => li.closest('.day-review-list'))
    expect(rows).toHaveLength(4)
    expect(rows[3]).toHaveTextContent('Custom mix Matte, being mixed (in the mixer, $10)')
    const third = within(rows[2])
    expect(third.getByRole('button', { name: 'Keep' })).toBeDisabled()
    expect(third.getByRole('button', { name: 'Throw away' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Throw away' }))
    expect(onReview).toHaveBeenCalledWith('can-1', false, 3)
  })

  it('says the last day was saved before opening', () => {
    render(
      <DayPanel
        day={day()}
        unlocks={{ colors: [], sheens: [] }}
        partnerName="Theo"
        confirms
        hostName="Rosa"
        onReady={() => {}}
        onConfirm={() => {}}
        saveNote="Saved: Continue starts here, at day 3."
      />
    )
    expect(screen.getByText('Saved: Continue starts here, at day 3.')).toBeInTheDocument()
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
