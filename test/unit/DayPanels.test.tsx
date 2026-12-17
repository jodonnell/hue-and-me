import { fireEvent, render, screen, within } from '@testing-library/react'
import { useSyncExternalStore } from 'react'
import { createLocalGame, selectDayHud, type DayHud, type ReviewCanHud } from '@/src/session'
import {
  CONFIG,
  createGame,
  setDayReady,
  upgradePack,
  type GameState,
  shelfPack,
  withShelves,
} from '@/src/sim'
import { DayClock, DayPanel, EndDayControl } from '@/src/ui/DayPanels'
import { clockText, dayClockText } from '@/src/ui/dayText'
import { HUD_LAYOUT } from '@/src/ui/hudLayout'
import { StockWarnings } from '@/src/ui/StockWarnings'
import { stockWarningOrder } from '@/src/ui/stockWarningOrder'

function day(patch: Partial<DayHud> = {}): DayHud {
  return {
    number: 3,
    phase: 'beforeOpening',
    secondsLeft: null,
    dayProgress: 0,
    awaitingReady: true,
    readyFor: { day: 3, step: 'open' },
    selfReady: false,
    partnerReady: false,
    canConfirm: false,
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
      spentOnBase: 0,
      spentOnIngredients: 0,
      spentOnStorage: 0,
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
      perfectMixes: 0,
      mixBonuses: 0,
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
      spentOnBase: 0,
      spentOnIngredients: 0,
      spentOnStorage: 0,
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
      perfectMixes: 0,
      mixBonuses: 0,
    },
    results: null,
    review: null,
    shop: null,
    newUnlocks: [],
    arrange: null,
    endDay: null,
    today: { revenue: 113, served: 3, lost: 1, satisfactionPercent: 60 },
    ...patch,
  }
}

/** The ready marks as read out: name, then ready or not ready. */
function marks() {
  return within(screen.getByRole('list', { name: 'Who is ready' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.replace(/^✓/, ''))
}

function panel(hud: DayHud, confirms: boolean) {
  const onReady = vi.fn()
  const onConfirm = vi.fn()
  render(
    <DayPanel
      day={hud}
      selfName={confirms ? 'Rosa' : 'Theo'}
      partnerName={confirms ? 'Theo' : 'Rosa'}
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
    expect(dayClockText(day())).toBe('Before opening')
    expect(dayClockText(day({ secondsLeft: 2 }))).toBe('Opening in 2')
    expect(dayClockText(day({ phase: 'open', secondsLeft: 222 }))).toBe('Open · 3:42')
    expect(dayClockText(day({ phase: 'afterHours', secondsLeft: 45 }))).toBe('After hours · 0:45')
    expect(dayClockText(day({ phase: 'lightsOut', secondsLeft: 3 }))).toBe('Lights out')
    expect(dayClockText(day({ phase: 'results' }))).toBe('Closed')
    render(<DayClock day={day({ phase: 'afterHours', secondsLeft: 45 })} />)
    expect(screen.getByRole('timer')).toHaveTextContent('After hours · 0:45')
    expect(screen.getByText(/Doors closed/)).toBeInTheDocument()
  })
})

describe('ending the day early', () => {
  const endDay = { day: 3, selfVoted: false, partnerVoted: false, waiting: 0 }

  it('votes with the shared Ready control after hours, shows the partner, and takes it back', () => {
    const onVote = vi.fn()
    const { rerender } = render(
      <EndDayControl endDay={endDay} selfName="Rosa" partnerName="Theo" onVote={onVote} />
    )
    expect(screen.getByRole('region', { name: 'End the day?' })).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Ready' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(marks()).toEqual(['Rosa (you): not ready', 'Theo: not ready'])
    fireEvent.click(button)
    expect(onVote).toHaveBeenLastCalledWith(3, true)
    rerender(
      <EndDayControl
        endDay={{ ...endDay, selfVoted: true }}
        selfName="Rosa"
        partnerName="Theo"
        onVote={onVote}
      />
    )
    expect(screen.getByRole('button', { name: 'Ready ✓' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Waiting for Theo…')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ready ✓' }))
    expect(onVote).toHaveBeenLastCalledWith(3, false)
    rerender(
      <EndDayControl
        endDay={{ ...endDay, partnerVoted: true }}
        selfName="Rosa"
        partnerName="Theo"
        onVote={onVote}
      />
    )
    expect(marks()).toEqual(['Rosa (you): not ready', 'Theo: ready'])
    expect(screen.queryByText(/Waiting for/)).toBeNull()
    rerender(
      <EndDayControl
        endDay={{ ...endDay, selfVoted: true, partnerVoted: true }}
        selfName="Rosa"
        partnerName="Theo"
        onVote={onVote}
      />
    )
    expect(screen.getByText('Both ready: lights out.')).toBeInTheDocument()
  })

  it('warns when customers are still waiting', () => {
    const { rerender } = render(
      <EndDayControl endDay={{ ...endDay, waiting: 2 }} partnerName="Theo" onVote={vi.fn()} />
    )
    expect(screen.getByText('2 waiting will be lost.')).toBeInTheDocument()
    rerender(
      <EndDayControl endDay={{ ...endDay, waiting: 1 }} partnerName="Theo" onVote={vi.fn()} />
    )
    expect(screen.getByText('1 waiting will be lost.')).toBeInTheDocument()
  })

  it('needs one press solo, with no partner to wait for', () => {
    const onVote = vi.fn()
    render(<EndDayControl endDay={endDay} partnerName="Theo" solo onVote={onVote} />)
    expect(screen.queryByRole('list', { name: 'Who is ready' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'End day' }))
    expect(onVote).toHaveBeenCalledWith(3, true)
  })
})

describe('the day panel', () => {
  it('shows no forecast, stock or color lists before opening (5.8), only the ready flow', () => {
    const { onReady, onConfirm } = panel(day(), true)
    expect(screen.getByRole('heading', { name: 'Day 3' })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/Forecast|about 11–13|On hand|Colors:|Coming up/)
    expect(screen.getByRole('region', { name: 'Ready to open the store?' })).toBeInTheDocument()
    expect(marks()).toEqual(['Rosa (you): not ready', 'Theo: not ready'])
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
    expect(screen.getByRole('button', { name: 'Ready ✓' })).toHaveAttribute('aria-pressed', 'true')
    expect(marks()).toEqual(['Rosa (you): ready', 'Theo: ready'])
    expect(screen.getByText('Both ready: press Open the store.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open the store' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('says whom it waits for when only this player is ready, and takes the mark back', () => {
    const { onReady } = panel(day({ selfReady: true }), true)
    expect(screen.getByText('Waiting for Theo…')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ready ✓' }))
    expect(onReady).toHaveBeenCalledWith(false, { day: 3, step: 'open' })
  })

  it('gives the guest no confirm button, only who it waits for', () => {
    panel(day({ selfReady: true, partnerReady: true, canConfirm: true }), false)
    expect(screen.queryByRole('button', { name: 'Open the store' })).toBeNull()
    expect(screen.getByText('Waiting for Rosa to open the store.')).toBeInTheDocument()
  })

  it('counts down once confirmed', () => {
    // Day 1: nothing new in the shop (6.9), so the countdown is the only status.
    panel(day({ number: 1, secondsLeft: 2 }), true)
    expect(screen.getByRole('status')).toHaveTextContent('Opening in 2…')
    expect(screen.queryByRole('button', { name: 'Ready' })).toBeNull()
  })

  it("shows a short summary of the day's results, the rest behind Details (5.8)", () => {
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
          creditOwed: 0,
          rating: 'bronze',
        },
        review: { day: 3, shelfCapacity: 2, shelfUsed: 0, cans: [] },
      }),
      true
    )
    expect(screen.getByRole('heading', { name: 'Day 3 results' })).toBeInTheDocument()
    // Up front: the rating, served, lost, money made (sales and tips) and cash.
    const summary = within(document.querySelector('.day-summary') as HTMLElement)
    expect(summary.getByText('Served').nextSibling).toHaveTextContent('3')
    expect(summary.getByText('Lost').nextSibling).toHaveTextContent('1')
    expect(summary.getByText('Money made').nextSibling).toHaveTextContent('$113')
    expect(summary.getByText('Cash').nextSibling).toHaveTextContent('$213')
    // Everything else is in a collapsed "Details".
    const details = screen.getByText('Details').closest('details')!
    expect(details).not.toHaveAttribute('open')
    for (const label of ['Material cost', 'Waste', 'Stored paint value', 'Operating profit']) {
      expect(details).toContainElement(screen.getByText(label))
    }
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
    expect(screen.getByText('Lifetime sales').nextSibling).toHaveTextContent('$260')
    expect(screen.getByText(/Rating:/)).toHaveTextContent('Rating: Bronze')
    // No cans left: no review line.
    expect(screen.queryByText(/Leftover paint/)).toBeNull()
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
      creditOwed: 0,
      rating: 'bronze' as const,
    }
    const results3 = (patch: Partial<DayHud>) =>
      day({ phase: 'results', readyFor: { day: 3, step: 'next' }, results, ...patch })
    const { unmount } = render(
      <DayPanel
        day={results3({})}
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

  it('sums the review up in one line, opening to every can; keeping one the shelf has no room for is off', () => {
    const can = (patch: Partial<ReviewCanHud>): ReviewCanHud => ({
      id: 'can-1',
      color: 'BLU-02',
      sheen: 'matte',
      state: 'finished',
      ounces: 4,
      place: 'shelf',
      machine: null,
      machineKind: null,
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
            creditOwed: 0,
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
        partnerName="Theo"
        confirms
        hostName="Rosa"
        onReady={() => {}}
        onConfirm={() => {}}
        onReview={onReview}
      />
    )
    expect(screen.getByText(/Rating:/)).toHaveTextContent('No rating')
    const review = screen.getByText(/Leftover paint/)
    expect(review).toHaveTextContent(
      'Leftover paint: 3 cans kept, 1 can thrown away (shelf 2 of 2). Change'
    )
    expect(review.closest('details')).not.toHaveAttribute('open')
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
  function soloGame(initialState: GameState = createGame(1)) {
    return createLocalGame({
      readInput: () => ({ moveX: 0, moveY: 0 }),
      now: () => 0,
      scheduleFrame: () => () => {},
      initialState,
    })
  }

  it('skips the vote: one press marks the player ready and goes on (6.3)', () => {
    const game = soloGame()
    game.start()
    expect(game.getHud().day.partnerReady).toBe(true)
    expect(game.getHud().day.selfReady).toBe(false)
    expect(game.confirmDay()).toBeNull()
    expect(game.getHud().day.secondsLeft).toBe(CONFIG.days.countdownSeconds)
    expect(game.confirmDay()).toBe('The store is about to open.')
  })

  it('refuses while paused, marking nothing', () => {
    const game = soloGame()
    game.start()
    game.setPaused(true)
    expect(game.confirmDay()).toBe('The game is paused.')
    expect(game.getHud().day.selfReady).toBe(false)
  })

  it('shows one button with no marks or waiting, and says why a press was refused', () => {
    const onConfirm = vi.fn(() => 'Not enough cash for the cart.')
    const onReady = vi.fn()
    render(
      <DayPanel
        day={day({ partnerReady: true })}
        selfName="Rosa"
        partnerName="Theo (stands still)"
        solo
        confirms
        hostName="Rosa"
        onReady={onReady}
        onConfirm={onConfirm}
      />
    )
    expect(screen.queryByRole('list', { name: 'Who is ready' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ready' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open the store' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onReady).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough cash for the cart.')
  })

  it('goes from the results to the next day with one "Next day" press', () => {
    const game = soloGame()
    game.start()
    expect(game.confirmDay()).toBeNull()
    const base = game.latestState()
    const atResults = soloGame({ ...base, day: { ...base.day, phase: 'results', ticksLeft: null } })
    atResults.start()
    render(
      <DayPanel
        day={atResults.getHud().day}
        partnerName="Theo"
        solo
        confirms
        hostName="Rosa"
        onReady={() => {}}
        onConfirm={(step) => atResults.confirmDay(step)}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(atResults.getHud().day.phase).toBe('beforeOpening')
    expect(atResults.getHud().day.number).toBe(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  function resultsGame() {
    const base = createGame(1)
    const game = soloGame({ ...base, day: { ...base.day, phase: 'results', ticksLeft: null } })
    game.start()
    return game
  }

  it('counts a press only for the step it was made on: a second "Next day" never opens the store', () => {
    const game = resultsGame()
    const step = game.getHud().day.readyFor
    expect(step).toEqual({ day: 1, step: 'next' })
    expect(game.confirmDay(step)).toBeNull()
    expect(game.confirmDay(step)).toBe('That was for an earlier step.')
    const day = game.getHud().day
    expect(day.phase).toBe('beforeOpening')
    expect(day.number).toBe(2)
    expect(day.secondsLeft).toBeNull()
    expect(day.selfReady).toBe(false)
  })

  it("ignores the second click of a double-click, which lands on the next step's button", () => {
    const game = resultsGame()
    function Live() {
      const hud = useSyncExternalStore(game.subscribe, game.getHud)
      return (
        <DayPanel
          day={hud.day}
          partnerName="Theo"
          solo
          confirms
          hostName="Rosa"
          onReady={() => {}}
          onConfirm={(step) => game.confirmDay(step)}
        />
      )
    }
    render(<Live />)
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }), { detail: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Open the store' }), { detail: 2 })
    expect(game.getHud().day.phase).toBe('beforeOpening')
    expect(game.getHud().day.secondsLeft).toBeNull()
    // A fresh press does open it.
    fireEvent.click(screen.getByRole('button', { name: 'Open the store' }), { detail: 1 })
    expect(game.getHud().day.secondsLeft).toBe(CONFIG.days.countdownSeconds)
  })

  it('clears a refusal once the shop changes (the cart fixed)', () => {
    const shop = selectDayHud(createGame(1), 'p1').shop
    expect(shop).not.toBeNull()
    const onConfirm = vi.fn(() => 'Not enough cash for the cart.')
    const props = {
      partnerName: 'Theo',
      solo: true,
      confirms: true,
      hostName: 'Rosa',
      onReady: () => {},
      onConfirm,
    }
    const { rerender } = render(<DayPanel day={day({ shop })} {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open the store' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough cash')
    // The same shop (a new object, same contents): still shown.
    rerender(<DayPanel day={day({ shop: { ...shop! } })} {...props} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough cash')
    rerender(<DayPanel day={day({ shop: { ...shop!, total: shop!.total + 1 } })} {...props} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('the shop between days', () => {
  function atResults(cart: GameState['day']['cart'] = []): GameState {
    const base = createGame(2)
    return { ...base, day: { ...base.day, phase: 'results', ticksLeft: null, cart } }
  }

  function shopPanel(state: GameState, confirms = true) {
    const onCartChange = vi.fn()
    const onConfirm = vi.fn()
    const hud = selectDayHud(state, 'p1')
    render(
      <DayPanel
        day={hud}
        partnerName="Theo"
        confirms={confirms}
        hostName="Rosa"
        onReady={vi.fn()}
        onConfirm={confirms ? onConfirm : null}
        onCartChange={onCartChange}
      />
    )
    return { onCartChange, onConfirm }
  }

  /** Opens Upgrades, then one of its tabs. */
  function upgrades(tab: 'Store' | 'Machines' | 'Shelf' | 'Warehouse') {
    fireEvent.click(screen.getByRole('tab', { name: 'Upgrades' }))
    fireEvent.click(screen.getByRole('tab', { name: tab }))
  }

  it('opens on the results, with tabs for supplies, upgrades and arranging', () => {
    shopPanel(atResults())
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual(['Results', 'Supplies', 'Upgrades', 'Arrange'])
    expect(screen.getByRole('tab', { name: 'Results' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/Rating:/)).toBeInTheDocument()
    expect(screen.getByText('Cart: empty.')).toBeInTheDocument()
  })

  it('lists each supply with what you have and a − and +, and no forecast or projections', () => {
    // 5.10: the warehouse (and its room) from day 1; 36 cans there and 4 in the cart fill it.
    const cansCart = atResults([{ product: 'emptyCans', pack: 0, count: 4 }])
    const nearlyFull = { ...cansCart, stock: { ...cansCart.stock, emptyCans: 36 } }
    const { onCartChange } = shopPanel(nearlyFull)
    fireEvent.click(screen.getByRole('tab', { name: 'Supplies' }))
    const rows = within(screen.getByRole('list', { name: 'Supplies' })).getAllByRole('listitem')
    // Day 2: cans, resin and matting powder (8.1) and the three starting ingredients; nothing
    // locked.
    expect(rows.map((r) => r.querySelector('strong')?.textContent)).toEqual([
      'Empty cans',
      'Resin',
      'Matting powder',
      'White',
      'Yellow',
      'Blue',
    ])
    expect(rows[0]).toHaveTextContent('You have 36 in the warehouse, 6 up front')
    expect(rows[3]).toHaveTextContent('White · 16 oz')
    expect(rows[3]).toHaveTextContent('You have 80 oz in the warehouse, 16 oz up front')
    expect(rows[3]).toHaveTextContent('$8 each')
    // 8.4: resin and powder in the warehouse and up front (the base station's canister and hopper).
    // 8.5: the canister holds 32 oz and the hopper 48 scoops (from 16 and 24), so more of the same
    // starting stock is up front (from 32 oz and 36 scoops in the warehouse).
    expect(rows[1]).toHaveTextContent('Resin for bases · 16 oz')
    expect(rows[1]).toHaveTextContent('You have 16 oz in the warehouse, 32 oz up front')
    expect(rows[1]).toHaveTextContent('$8 each')
    expect(rows[2]).toHaveTextContent('You have 12 in the warehouse, 48 up front')
    expect(rows[2]).toHaveTextContent('$8 each')
    const panelText = screen.getByRole('tabpanel').textContent
    expect(panelText).not.toMatch(/Needed|Forecast|Likely|about|→|On hand|Locked|keeps up to/)
    const line = screen.getByRole('group', { name: 'Empty cans' })
    expect(
      within(line)
        .getAllByRole('button')
        .map((b) => b.textContent)
    ).toEqual(['−', '+'])
    expect(screen.getByRole('status', { name: 'Empty cans in cart' })).toHaveTextContent('4')
    // 4 cans: no discount yet, so no tag.
    expect(screen.getByLabelText('Empty cans price')).toHaveTextContent(/^\$12$/)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Empty cans' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'emptyCans', 0, -1)
    // 40 of 40: no room for more, says why on the button and in one short line.
    const add = screen.getByRole('button', { name: 'Add Empty cans' })
    expect(add).toBeDisabled()
    expect(add).toHaveAttribute('title', 'No room: the store keeps 40 empty cans.')
    expect(screen.getByText('No room for more Empty cans.')).toBeInTheDocument()
    expect(selectDayHud(nearlyFull, 'p1').shop!.products[0].blockedBy).toBe('room')
    expect(screen.getByRole('region', { name: 'Cart' })).toHaveTextContent(
      'Cart: 4 items, $12. Cash after: $138.'
    )
  })

  it('tags the bulk discount only once a line passes its threshold', () => {
    const state = atResults([{ product: 'white', pack: 0, count: 2 }])
    const { onCartChange } = shopPanel({
      ...state,
      stock: { ...state.stock, ounces: { ...state.stock.ounces, white: 0 } },
    })
    fireEvent.click(screen.getByRole('tab', { name: 'Supplies' }))
    // 32 oz: $16 less 5% is $15.20, so $15.
    expect(screen.getByLabelText('White price')).toHaveTextContent('$155% off')
    expect(screen.getByLabelText('Yellow price')).toHaveTextContent('$16 each')
    expect(screen.getByLabelText('Yellow price')).not.toHaveTextContent('off')
    fireEvent.click(screen.getByRole('button', { name: 'Add White, 16 oz' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'white', 0, 1)
  })

  it('restocks for tomorrow with one button, saying what it adds', () => {
    const base = atResults()
    // 8.5: the hopper emptied too, since a full one (48 scoops, from 24) covers tomorrow's powder.
    const state = {
      ...base,
      front: { ...base.front, powder: 0 },
      stock: { ...base.stock, emptyCans: 2, powder: 0 },
    }
    const onRestock = vi.fn()
    render(
      <DayPanel
        day={selectDayHud(state, 'p1')}
        partnerName="Theo"
        confirms
        hostName="Rosa"
        onReady={vi.fn()}
        onConfirm={vi.fn()}
        onCartChange={vi.fn()}
        onRestock={onRestock}
      />
    )
    fireEvent.click(screen.getByRole('tab', { name: 'Supplies' }))
    const { restock } = selectDayHud(state, 'p1').shop!
    expect(restock.packages).toBeGreaterThan(0)
    expect(
      screen.getByText(`Adds ${restock.packages} items, $${restock.total}`)
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Restock for tomorrow' }))
    expect(onRestock).toHaveBeenCalledWith({ day: 1, step: 'next' })
  })

  it('says when the store is stocked up, and restock is off', () => {
    shopPanel(createGame(2))
    // Before opening day 1 the starting supplies cover the day.
    expect(screen.getByRole('button', { name: 'Restock for today' })).toBeDisabled()
    expect(screen.getByText('Stocked up for today.')).toBeInTheDocument()
  })

  it("doesn't list locked supplies", () => {
    shopPanel(atResults())
    fireEvent.click(screen.getByRole('tab', { name: 'Supplies' }))
    expect(screen.queryByText('Red')).toBeNull()
    expect(screen.queryByText('Black')).toBeNull()
    expect(screen.queryByText(/Locked/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Add White, 16 oz' })).toBeEnabled()
    // 8.1: resin and matting powder are always sold.
    expect(screen.getByRole('button', { name: 'Add Resin, 16 oz' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Add Matting powder, 8 scoops' })).toBeEnabled()
  })

  it('keeps store upgrades, machines, the shelf and the warehouse under Upgrades (6.8: Arrange has its own tab)', () => {
    shopPanel(atResults())
    fireEvent.click(screen.getByRole('tab', { name: 'Upgrades' }))
    const sub = within(screen.getByRole('tablist', { name: 'Upgrades' }))
    expect(sub.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Store',
      'Machines',
      'Shelf',
      'Warehouse',
    ])
    upgrades('Shelf')
    expect(screen.getByText(/The shelves hold 2 cans/)).toBeInTheDocument()
    expect(
      screen.getByRole('row', { name: /Upgrade a shelf to 4 slots 0 of 1 at 4 slots \$40/ })
    ).toBeInTheDocument()
  })

  it('lists the unlocked machines, adds one, and leaves out locked ones', () => {
    const cash = CONFIG.equipment.shaker + 100
    const { onCartChange } = shopPanel({ ...atResults(), cash })
    upgrades('Machines')
    // 5.10: the warehouse's floor is there from day 1.
    expect(screen.getByText(/room for 18 more machines/)).toBeInTheDocument()
    expect(screen.queryByText(/Express shaker/)).toBeNull()
    // The cash covers a shaker but not a mixer.
    expect(CONFIG.equipment.mixer).toBeGreaterThan(cash)
    expect(screen.getByRole('button', { name: 'Add Mixer' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add Shaker' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'machine', 0, 1)
  })

  it('shows a machine in the cart and lets it be taken out', () => {
    const { onCartChange } = shopPanel({
      ...atResults([{ product: 'machine', pack: 0, count: 1 }]),
      cash: 1000,
    })
    upgrades('Machines')
    expect(screen.getByText(/room for 17 more machines/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Shaker in cart' })).toHaveTextContent('1')
    expect(screen.getByRole('region', { name: 'Cart' })).toHaveTextContent(
      `$${CONFIG.equipment.shaker}`
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove Shaker' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'machine', 0, -1)
  })

  it('sells a front shelf, a warehouse shelf and an upgrade, each at its price', () => {
    const { onCartChange } = shopPanel({ ...atResults(), cash: 100 })
    upgrades('Shelf')
    expect(
      screen.getByRole('row', { name: /Front shelf \(2 slots\) 1 of 6 built \$120/ })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('row', { name: /Warehouse shelf \(2 slots\) 0 of 2 built \$80/ })
    ).toBeInTheDocument()
    // $100 doesn't cover a front shelf.
    expect(screen.getByRole('button', { name: 'Add a front shelf' })).toBeDisabled()
    expect(screen.getByText('Not enough cash.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add a warehouse shelf' }))
    expect(onCartChange).toHaveBeenCalledWith(
      { day: 1, step: 'next' },
      'shelf',
      shelfPack('warehouse', 0),
      1
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add a shelf upgrade' }))
    expect(onCartChange).toHaveBeenCalledWith(
      { day: 1, step: 'next' },
      'shelf',
      shelfPack('upgrade', 0),
      1
    )
  })

  it('shows purchases in the cart, the shelf to be, the next prices, and takes one out', () => {
    const base = atResults([
      { product: 'shelf', pack: shelfPack('front', 1), count: 1 },
      { product: 'shelf', pack: shelfPack('upgrade', 2), count: 1 },
    ])
    const state = { ...base, layout: withShelves(base.layout, [{ id: 'shelf-1', slots: 4 }]) }
    const { onCartChange } = shopPanel(state)
    upgrades('Shelf')
    expect(screen.getByText(/The shelves hold 4 → 8 cans/)).toBeInTheDocument()
    // The upgrade in the cart is for the new front shelf; nothing is left to upgrade until another
    // shelf is bought, so the next upgrade shows its price with Add off and why.
    const upgradeRow = screen.getByRole('row', {
      name: /Upgrade a shelf to 4 slots 1 of 1 at 4 slots \$70 1 in cart.*Buy a shelf first\./,
    })
    expect(within(upgradeRow).getByRole('button', { name: /^Add/ })).toBeDisabled()
    expect(
      screen.getByRole('row', { name: /Front shelf \(2 slots\) 1 of 6 built \$205 1 in cart/ })
    ).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Cart' })).toHaveTextContent(`$${145 + 60}`)
    fireEvent.click(screen.getByRole('button', { name: 'Remove a front shelf' }))
    expect(onCartChange).toHaveBeenCalledWith(
      { day: 1, step: 'next' },
      'shelf',
      shelfPack('front', 1),
      -1
    )
  })

  it('says in one line what the cash or the room stops, and why restock is off', () => {
    const state = { ...atResults(), cash: 5 }
    const shop = selectDayHud(state, 'p1').shop!
    const by = (id: string) => shop.products.find((p) => p.id === id)!.blockedBy
    expect([by('emptyCans'), by('resin'), by('powder'), by('white'), by('red')]).toEqual([
      null,
      'cash',
      'cash',
      'cash',
      'other',
    ])
    shopPanel(state)
    fireEvent.click(screen.getByRole('tab', { name: 'Supplies' }))
    expect(
      screen.getByText('Not enough cash for more Resin, Matting powder, White, Yellow, Blue.')
    ).toBeInTheDocument()
    expect(screen.queryByText(/No room for more/)).toBeNull()
  })

  it('shows the cart problem as the reason restock adds nothing', () => {
    const base = atResults([{ product: 'white', pack: 0, count: 2 }])
    const state = {
      ...base,
      cash: 10,
      stock: { ...base.stock, emptyCans: 0, ounces: { ...base.stock.ounces, white: 0 } },
    }
    shopPanel(state)
    fireEvent.click(screen.getByRole('tab', { name: 'Supplies' }))
    expect(screen.getByRole('button', { name: 'Restock for tomorrow' })).toBeDisabled()
    expect(
      screen.getByText('Not enough cash.', { selector: '.shop-restock-note' })
    ).toBeInTheDocument()
  })

  it("says when the cart can't be bought, and the host can't confirm", () => {
    const base = atResults([{ product: 'white', pack: 0, count: 2 }])
    const state = { ...base, stock: { ...base.stock, ounces: { ...base.stock.ounces, white: 0 } } }
    const poor = setDayReady(setDayReady({ ...state, cash: 10 }, 'p1', true), 'p2', true)
    shopPanel(poor)
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough cash.')
    expect(screen.getByText(/Cash after: −\$5/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
  })

  it('opens on the supplies before opening, with what is new today in one line', () => {
    const dev = { ...CONFIG, debug: { ...CONFIG.debug, startDay: 5 } }
    shopPanel(createGame(2, dev))
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Supplies',
      'Upgrades',
      'Arrange',
    ])
    expect(screen.getByRole('tab', { name: 'Supplies' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('New today:').closest('p')).toHaveTextContent(
      /^New today: .*Red.*orders of up to 2 cans.*, in the shop, Store radio 1\.$/
    )
    expect(document.body).not.toHaveTextContent(/Forecast|Likely|Coming up|Colors:/)
    expect(screen.getByRole('button', { name: 'Add Empty cans' })).toBeEnabled()
  })

  describe('store upgrades (6.9)', () => {
    /** Day `day`'s results with `cash`, owning `upgrades`. */
    function onDay(day: number, cash: number, upgrades: Partial<GameState['upgrades']> = {}) {
      const base = atResults()
      return {
        ...base,
        cash,
        upgrades: { ...base.upgrades, ...upgrades },
        day: { ...base.day, number: day },
      }
    }

    const row = (name: string) =>
      screen.getByText(name, { selector: 'strong' }).closest('li') as HTMLElement

    it('opens on them, in four groups, each with its effect and a price or the day it comes', () => {
      const { onCartChange } = shopPanel(onDay(2, 1000))
      fireEvent.click(screen.getByRole('tab', { name: 'Upgrades' }))
      expect(screen.getByRole('tab', { name: 'Store' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
        'Capacity',
        'Speed',
        'Customers',
        'Machines',
      ])
      const cans = row('Bigger can supply')
      expect(cans).toHaveTextContent('Can supply holds 6 cans → 8 cans.')
      expect(cans).toHaveTextContent('$150')
      expect(within(cans).getByRole('img')).toHaveAccessibleName('0 of 2 owned')
      expect(row('Comfy shoes')).toHaveTextContent('From day 3')
      expect(screen.queryByRole('button', { name: /Add Comfy shoes/ })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Add Bigger can supply 1' }))
      expect(onCartChange).toHaveBeenCalledWith(
        { day: 2, step: 'next' },
        'upgrade',
        upgradePack('canSupply', 0),
        1
      )
    })

    it('shows a tier in the cart with a Remove, and a maxed upgrade as maxed', () => {
      const pack = upgradePack('canSupply', 1)
      const { onCartChange } = shopPanel({
        ...onDay(12, 1000, { canSupply: 1, autoLidTuneUp: 1 }),
        day: { ...onDay(12, 1000).day, cart: [{ product: 'upgrade', pack, count: 1 }] },
      })
      fireEvent.click(screen.getByRole('tab', { name: 'Upgrades' }))
      const cans = row('Bigger can supply')
      expect(within(cans).getByRole('img')).toHaveAccessibleName('1 of 2 owned, 1 in the cart')
      expect(cans).toHaveTextContent('Can supply holds 10 cans.')
      expect(within(cans).queryByRole('button', { name: /Add/ })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Remove Bigger can supply 2' }))
      expect(onCartChange).toHaveBeenCalledWith({ day: 12, step: 'next' }, 'upgrade', pack, -1)
      expect(row('Auto-lid tune-up')).toHaveTextContent('Maxed')
      expect(row('Auto-lid tune-up')).toHaveTextContent('Auto-lid seals in 2 s.')
    })

    it("can't add one the cash doesn't cover", () => {
      shopPanel(onDay(2, 120))
      fireEvent.click(screen.getByRole('tab', { name: 'Upgrades' }))
      expect(screen.getByRole('button', { name: 'Add Waiting bench 1' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Add Bigger can supply 1' })).toBeDisabled()
    })
  })
})

describe('stock warnings', () => {
  it('say low or out in words, for each supply', () => {
    render(
      <StockWarnings
        warnings={[
          { product: 'emptyCans', amount: 3, level: 'low' },
          { product: 'white', amount: 6, level: 'low' },
        ]}
      />
    )
    const items = within(screen.getByRole('region', { name: 'Stock warnings' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    expect(items).toEqual([
      'Low Empty cans (3 left) in the warehouse',
      'Low White (6 oz) in the warehouse',
    ])
  })

  it('put the front first, pointing at the warehouse or saying to buy more (5.10)', () => {
    const items = () =>
      within(screen.getByRole('region', { name: 'Stock warnings' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    const { rerender } = render(
      <StockWarnings
        warnings={[{ product: 'blue', amount: 0, level: 'out' }]}
        front={[
          { product: 'emptyCans', stationId: null, amount: 1, level: 'low', inWarehouse: 10 },
        ]}
      />
    )
    // Out before low (6.2): the empty warehouse's Blue before the cans running low up front.
    expect(items()).toEqual(['Out Blue in the warehouse', 'Cans low up front: fetch a case'])
    rerender(
      <StockWarnings
        warnings={[]}
        front={[
          { product: 'emptyCans', stationId: null, amount: 0, level: 'out', inWarehouse: 0 },
          { product: 'white', stationId: 'mixer-1', amount: 0, level: 'out', inWarehouse: 40 },
          { product: 'white', stationId: 'mixer-2', amount: 100, level: 'low', inWarehouse: 40 },
        ]}
      />
    )
    expect(items()).toEqual([
      'Cans out up front: buy more',
      'White canister empty (2 mixers): fetch a cartridge',
    ])
  })

  it('name resin by the ounce and matting powder by the scoop (8.1)', () => {
    render(
      <StockWarnings
        warnings={[
          { product: 'resin', amount: 3.5, level: 'low' },
          { product: 'powder', amount: 0, level: 'out' },
        ]}
      />
    )
    const items = within(screen.getByRole('region', { name: 'Stock warnings' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    expect(items).toEqual([
      'Out Matting powder in the warehouse',
      'Low Resin (3.5 oz) in the warehouse',
    ])
  })

  it('point at a resin cartridge or a bag of powder for the base station (8.4)', () => {
    const base = 'base-station'
    const { unmount } = render(
      <StockWarnings
        warnings={[]}
        front={[{ product: 'powder', stationId: base, amount: 3, level: 'low', inWarehouse: 30 }]}
      />
    )
    expect(screen.getByRole('listitem')).toHaveTextContent('Powder hopper low: fetch a bag')
    unmount()
    render(
      <StockWarnings
        warnings={[{ product: 'powder', amount: 0, level: 'out' }]}
        front={[
          { product: 'resin', stationId: base, amount: 150, level: 'low', inWarehouse: 16 },
          { product: 'powder', stationId: base, amount: 0, level: 'out', inWarehouse: 0 },
        ]}
      />
    )
    const items = within(screen.getByRole('region', { name: 'Stock warnings' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    // The empty hopper with none in the warehouse says to buy more (and carries the Ping-less
    // warehouse line's place), before the resin running low.
    expect(items).toEqual([
      'Powder hopper empty: buy more',
      'Resin canister low: fetch a cartridge',
    ])
  })

  it('fit their corner (6.2): no repeat of "buy more", and a count past the first few', () => {
    const { rerender } = render(
      <StockWarnings
        warnings={[
          { product: 'emptyCans', amount: 0, level: 'out' },
          { product: 'blue', amount: 0, level: 'out' },
        ]}
        front={[{ product: 'emptyCans', stationId: null, amount: 0, level: 'out', inWarehouse: 0 }]}
      />
    )
    const items = () =>
      within(screen.getByRole('region', { name: 'Stock warnings' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    // The warehouse's empty cans go without saying: the front one says to buy more.
    expect(items()).toEqual(['Cans out up front: buy more', 'Out Blue in the warehouse'])
    rerender(
      <StockWarnings
        warnings={[
          { product: 'blue', amount: 0, level: 'out' },
          { product: 'white', amount: 6, level: 'low' },
          { product: 'yellow', amount: 0, level: 'out' },
        ]}
        front={[{ product: 'emptyCans', stationId: null, amount: 1, level: 'low', inWarehouse: 4 }]}
      />
    )
    // Out before low (the front first at the same level); two at most: past that, the first and
    // the rest by name, so none is hidden.
    expect(HUD_LAYOUT.bottomRight.alertsShown).toBe(2)
    expect(items()).toEqual(['Out Blue in the warehouse', '+3 more: Yellow, Empty cans, White'])
  })

  it('keep a Ping for a front shortage the warehouse has none of (6.2)', () => {
    const onPing = vi.fn()
    render(
      <StockWarnings
        warnings={[{ product: 'emptyCans', amount: 0, level: 'out' }]}
        front={[{ product: 'emptyCans', stationId: null, amount: 0, level: 'out', inWarehouse: 0 }]}
        onPing={onPing}
      />
    )
    const item = within(screen.getByRole('region', { name: 'Stock warnings' })).getByRole(
      'listitem'
    )
    expect(item).toHaveTextContent('Cans out up front: buy more')
    fireEvent.click(
      screen.getByRole('button', { name: 'Ping the Empty cans shortage to your partner' })
    )
    expect(onPing).toHaveBeenCalledWith('emptyCans')
  })

  it('show what is out before what is low, front first at the same level', () => {
    const order = stockWarningOrder(
      [
        { product: 'white', amount: 6, level: 'low' },
        { product: 'blue', amount: 0, level: 'out' },
      ],
      [
        { product: 'emptyCans', stationId: null, amount: 1, level: 'low', inWarehouse: 4 },
        { product: 'yellow', stationId: 'mixer-1', amount: 0, level: 'out', inWarehouse: 16 },
      ]
    )
    expect(order.map((e) => `${e.kind}:${e.warning.product}`)).toEqual([
      'front:yellow',
      'stored:blue',
      'front:emptyCans',
      'stored:white',
    ])
  })

  it('show nothing when every supply is fine', () => {
    const { container } = render(<StockWarnings warnings={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
