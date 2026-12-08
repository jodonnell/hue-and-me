import { fireEvent, render, screen, within } from '@testing-library/react'
import { act } from 'react'
import { createLocalGame, selectDayHud, type DayHud, type ReviewCanHud } from '@/src/session'
import {
  CONFIG,
  createGame,
  dayForecast,
  setDayReady,
  startingStock,
  startingUnlocks,
  withShelfCapacity,
  type GameState,
} from '@/src/sim'
import { DayClock, DayPanel } from '@/src/ui/DayPanels'
import { clockText, dayClockText } from '@/src/ui/dayText'
import { StockWarnings } from '@/src/ui/StockWarnings'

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
    forecast: dayForecast(3, startingUnlocks()),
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
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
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
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
    },
    stock: startingStock(),
    results: null,
    review: null,
    shop: null,
    newUnlocks: [],
    comingUnlocks: [],
    arrange: null,
    forecastNotYet: [],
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
          creditOwed: 0,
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
      creditOwed: 0,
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

describe('the shop between days', () => {
  /** The first two shelf upgrades (to 4 and 8 cans). */
  const [FOUR, EIGHT] = CONFIG.storageUpgrades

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
        unlocks={{ colors: [...state.unlocks.colors], sheens: [...state.unlocks.sheens] }}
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

  it('opens on the results, with tabs for cans, sheens, ingredients, storage, equipment and expansions', () => {
    shopPanel(atResults())
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual([
      'Results',
      'Cans',
      'Sheens',
      'Ingredients',
      'Storage',
      'Equipment',
      'Expansion',
      'Arrange',
    ])
    expect(screen.getByRole('tab', { name: 'Results' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/Rating:/)).toBeInTheDocument()
    expect(screen.getByText('Cart: empty.')).toBeInTheDocument()
  })

  it('shows stock now and after delivery, package prices, and sends cart changes', () => {
    const { onCartChange } = shopPanel(atResults([{ product: 'emptyCans', pack: 1, count: 1 }]))
    fireEvent.click(screen.getByRole('tab', { name: 'Cans' }))
    expect(screen.getByText(/The store keeps up to 20 empty cans/)).toBeInTheDocument()
    expect(screen.getByText('On hand 12 cans → 17 cans')).toBeInTheDocument()
    // Tomorrow is day 2: still 3–5 cans.
    expect(screen.getByText('Needed: about 3–5 cans')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Empty cans, 5 cans' })).toHaveTextContent(
      '5 cans $14 −5%'
    )
    expect(screen.getByRole('status', { name: 'Empty cans, 5 cans in cart' })).toHaveTextContent(
      '1'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add Empty cans, 1 can' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'emptyCans', 0, 1)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Empty cans, 5 cans' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'emptyCans', 1, -1)
    expect(screen.getByRole('button', { name: 'Remove Empty cans, 10 cans' })).toBeDisabled()
    // 17 of 20: no room for 10 more, and it says why.
    const large = screen.getByRole('button', { name: 'Add Empty cans, 10 cans' })
    expect(large).toBeDisabled()
    expect(large).toHaveAttribute('title', 'No room: the store keeps 20 empty cans.')
    expect(screen.getByRole('region', { name: 'Cart' })).toHaveTextContent(
      'Cart: 1 package, $14. Cash after: $136. Delivered before the next day.'
    )
  })

  it('marks locked products and lists the shelf upgrades', () => {
    shopPanel(atResults())
    fireEvent.click(screen.getByRole('tab', { name: 'Sheens' }))
    expect(screen.getByText('Locked: Eggshell unlocks on day 3.')).toBeInTheDocument()
    expect(
      screen.getByText('Locked: Satin unlocks on day 7 once $100 has been spent on supplies.')
    ).toBeInTheDocument()
    expect(screen.getByText('Locked: High-Gloss unlocks on day 13.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add Eggshell/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Add Matte, 5 units' })).toBeEnabled()
    fireEvent.click(screen.getByRole('tab', { name: 'Ingredients' }))
    expect(screen.getByText(/64 oz of each ingredient/)).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'White, 32 oz' })).toHaveTextContent('$29')
    fireEvent.click(screen.getByRole('tab', { name: 'Storage' }))
    expect(screen.getByText(/The shelf holds 2 cans/)).toBeInTheDocument()
    expect(
      screen.getByRole('row', { name: new RegExp(`4 cans \\$${FOUR.cost}`) })
    ).toBeInTheDocument()
  })

  it('lists the machines in the equipment tab, adds one, and says when locked ones unlock', () => {
    const { onCartChange } = shopPanel({ ...atResults(), cash: 1000 })
    fireEvent.click(screen.getByRole('tab', { name: 'Equipment' }))
    expect(screen.getByText(/room for 4 more machines/)).toBeInTheDocument()
    expect(screen.getByText(/Express shaker unlocks on day 13/)).toBeInTheDocument()
    // $1000 covers a shaker but not a mixer.
    expect(screen.getByRole('button', { name: 'Add Mixer' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add Shaker' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'machine', 0, 1)
  })

  it('shows a machine in the cart and lets it be taken out', () => {
    const { onCartChange } = shopPanel({
      ...atResults([{ product: 'machine', pack: 0, count: 1 }]),
      cash: 1000,
    })
    fireEvent.click(screen.getByRole('tab', { name: 'Equipment' }))
    expect(screen.getByText(/room for 3 more machines/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Shaker in cart' })).toHaveTextContent('1')
    expect(screen.getByRole('region', { name: 'Cart' })).toHaveTextContent(
      `$${CONFIG.equipment.shaker}`
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove Shaker' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'machine', 0, -1)
  })

  it('adds the next shelf upgrade to the cart; later ones wait for it', () => {
    const { onCartChange } = shopPanel({ ...atResults(), cash: FOUR.cost })
    fireEvent.click(screen.getByRole('tab', { name: 'Storage' }))
    expect(screen.getByRole('button', { name: 'Add Shelf for 8 cans' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add Shelf for 4 cans' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'shelf', 0, 1)
  })

  it('shows upgrades owned and in the cart, the shelf to be, and lets one be taken out', () => {
    const base = atResults([{ product: 'shelf', pack: 1, count: 1 }])
    const state = { ...base, layout: withShelfCapacity(base.layout, 4) }
    const { onCartChange } = shopPanel(state)
    fireEvent.click(screen.getByRole('tab', { name: 'Storage' }))
    expect(screen.getByText(/The shelf holds 4 → 8 cans/)).toBeInTheDocument()
    expect(
      screen.getByRole('row', { name: new RegExp(`4 cans \\$${FOUR.cost} Owned`) })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('row', { name: new RegExp(`8 cans \\$${EIGHT.cost} In cart`) })
    ).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Cart' })).toHaveTextContent(`$${EIGHT.cost}`)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Shelf for 8 cans' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'next' }, 'shelf', 1, -1)
  })

  it("says when the cart can't be bought, and the host can't confirm", () => {
    const state = atResults([{ product: 'white', pack: 2, count: 1 }])
    const poor = setDayReady(setDayReady({ ...state, cash: 10 }, 'p1', true), 'p2', true)
    shopPanel(poor)
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough cash.')
    expect(screen.getByText(/Cash after: −\$19/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
  })

  it('is part of the panel before opening too, with the forecast first', () => {
    shopPanel(createGame(2))
    expect(screen.getAllByRole('tab').map((t) => t.textContent)[0]).toBe('Today')
    expect(
      screen.getByText(/Likely sheens \(cans\): Matte 1–3, Semi-Gloss 1–3/)
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Likely ingredients: White 10–17 oz, Yellow 1–2 oz, Blue 1–2 oz/)
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Cans' }))
    expect(screen.getByRole('button', { name: 'Add Empty cans, 5 cans' })).toBeEnabled()
  })
})

describe('stock warnings', () => {
  it('say low or out in words, for each supply', () => {
    render(
      <StockWarnings
        warnings={[
          { product: 'emptyCans', amount: 3, level: 'low' },
          { product: 'blue', amount: 0, level: 'out' },
          { product: 'white', amount: 6, level: 'low' },
        ]}
      />
    )
    const items = within(screen.getByRole('region', { name: 'Stock warnings' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    expect(items).toEqual(['Low Empty cans (3 left)', 'Out Blue', 'Low White (6 oz)'])
  })

  it('show nothing when every supply is fine', () => {
    const { container } = render(<StockWarnings warnings={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
