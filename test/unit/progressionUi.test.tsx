import { fireEvent, render, screen } from '@testing-library/react'
import { selectDayHud } from '@/src/session'
import {
  CONFIG,
  campaignUnlocks,
  createGame,
  dayForecast,
  type Config,
  type GameState,
} from '@/src/sim'
import { DayPanel } from '@/src/ui/DayPanels'
import { ForecastView } from '@/src/ui/ShopView'
import { unlockCondition, unlockGroupNote, unlockRuleGrants } from '@/src/ui/unlockText'

/*
 * 3.6 on screen: the before-opening panel lists what unlocked today and what's coming, and the
 * shop offers the supplier credit (and shows what's owed); the results list it.
 */

function dayPanel(state: GameState) {
  const onCartChange = vi.fn()
  render(
    <DayPanel
      day={selectDayHud(state, 'p1')}
      unlocks={{ colors: [...state.unlocks.colors], sheens: [...state.unlocks.sheens] }}
      partnerName="Theo"
      confirms
      hostName="Rosa"
      onReady={vi.fn()}
      onConfirm={vi.fn()}
      onCartChange={onCartChange}
    />
  )
  return { onCartChange }
}

const rule = (id: string) => CONFIG.unlocks.find((r) => r.id === id)!

describe('unlocks in words', () => {
  it('say what each rule unlocks and when', () => {
    expect(unlockRuleGrants(rule('red'))).toEqual([
      'Red, with 7 colors: Red Alert, Cotton Candy, Citrus Twist, Grape Escape, Peach Fuzz, Lilac Attack, Coral Chaos',
    ])
    expect(unlockRuleGrants(rule('early'))).toEqual([
      '6 colors: Sunny Side, True Blue, Baby Blue, Green Light, Guac Talk, Mint Condition',
    ])
    expect(unlockRuleGrants(rule('twoCans'))).toEqual(['orders of up to 2 cans'])
    expect(unlockRuleGrants(rule('satin'))).toEqual(['Satin sheen'])
    expect(unlockRuleGrants(rule('harderColors'))).toEqual(['Customers want harder colors'])
    expect(unlockCondition(rule('red'))).toBe('on day 5 once lifetime sales reach $600')
    expect(unlockCondition(rule('satin'))).toBe('on day 7 once $350 has been spent on supplies')
    // Its day has passed: only the totals are still missing.
    expect(unlockCondition(rule('red'), 4)).toBe('on day 5 once lifetime sales reach $600')
    expect(unlockCondition(rule('red'), 5)).toBe('once lifetime sales reach $600')
    expect(unlockCondition(rule('red'), 9)).toBe('once lifetime sales reach $600')
    expect(unlockCondition(rule('early'), 9)).toBe('on day 3')
    expect(unlockGroupNote('late')).toBe('Unlocks on day 16 once lifetime sales reach $3200')
  })
})

describe('before opening', () => {
  it("lists what's new today and what comes next", () => {
    const dev: Config = { ...CONFIG, debug: { ...CONFIG.debug, startDay: 5 } }
    dayPanel(createGame(1, dev))
    const news = screen.getByText('New today:').closest('div') as HTMLElement
    expect(news).toHaveTextContent('Red, with 7 colors: Red Alert')
    expect(news).toHaveTextContent('orders of up to 2 cans')
    expect(news).toHaveTextContent('Eggshell sheen')
    expect(
      screen.getByText('Coming up: Satin sheen (on day 7 once $350 has been spent on supplies).')
    ).toBeInTheDocument()
  })

  it('announces the harder colors on day 21 (5.6)', () => {
    const dev: Config = { ...CONFIG, debug: { ...CONFIG.debug, startDay: 21 } }
    dayPanel(createGame(1, dev))
    const news = screen.getByText('New today:').closest('div') as HTMLElement
    expect(news).toHaveTextContent('Customers want harder colors')
  })

  it('lists nothing new on a day with no unlocks', () => {
    dayPanel(createGame(1))
    expect(screen.queryByText('New today:')).toBeNull()
    expect(
      screen.getByText('Coming up: 6 more colors (on day 3); Eggshell sheen (on day 3).')
    ).toBeInTheDocument()
  })
})

describe('the forecast at the results', () => {
  it('marks what unlocks tomorrow, which the shop sells before opening', () => {
    render(
      <ForecastView
        forecast={dayForecast(5, campaignUnlocks(5, { ...createGame(1).stats, sales: 600 }))}
        today={false}
        notYet={['red']}
      />
    )
    expect(screen.getByText(/Likely ingredients/)).toHaveTextContent(
      /Red \d+(–\d+)? oz \(unlocks tomorrow — buy before opening\)/
    )
    expect(screen.getByText(/Likely ingredients/)).not.toHaveTextContent(
      /White [^,]* \(unlocks tomorrow/
    )
  })
})

describe('the supplier credit in the shop', () => {
  const BROKE: Config = { ...CONFIG, debug: { ...CONFIG.debug, startBroke: true } }

  it('is offered when stuck, and the button puts it in the cart', () => {
    const state = createGame(1, BROKE)
    const { onCartChange } = dayPanel(state)
    const offer = screen.getByRole('region', { name: 'Supplier credit' })
    expect(offer).toHaveTextContent(
      "You can't make any paint and can't afford supplies. The supplier offers credit: 5 empty cans, 3 Matte, 2 Semi-Gloss, 16 oz White, 8 oz Yellow, 8 oz Blue ($73), repaid from half of each of your next sales with a surcharge: $88 in all."
    )
    fireEvent.click(screen.getByRole('button', { name: 'Take supplier credit' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'open' }, 'credit', 0, 1)
  })

  it('can be taken out of the cart again', () => {
    const base = createGame(1, BROKE)
    const state = {
      ...base,
      day: { ...base.day, cart: [{ product: 'credit' as const, pack: 0, count: 1 }] },
    }
    const { onCartChange } = dayPanel(state)
    expect(screen.getByRole('region', { name: 'Supplier credit' })).toHaveTextContent(
      'Supplier credit in the cart: 5 empty cans'
    )
    // The cart holds only the credit: not "empty".
    expect(screen.getByRole('region', { name: 'Cart' })).toHaveTextContent(
      'Cart: supplier credit only (no cash). Delivered before opening.'
    )
    expect(screen.queryByText('Cart: empty.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove supplier credit' }))
    expect(onCartChange).toHaveBeenCalledWith({ day: 1, step: 'open' }, 'credit', 0, -1)
  })

  it("isn't offered when the players can make paint", () => {
    dayPanel(createGame(1))
    expect(screen.queryByRole('region', { name: 'Supplier credit' })).toBeNull()
  })

  it('shows on the results, with what was taken, repaid and is owed', () => {
    const base = createGame(1, BROKE)
    const stats = { ...base.stats, creditTaken: 55, creditRepaid: 26, sales: 26, cansSold: 1 }
    const state: GameState = {
      ...base,
      creditOwed: 40,
      stats,
      day: { ...base.day, phase: 'results', ticksLeft: null, stats },
    }
    dayPanel(state)
    expect(screen.getByRole('row', { name: 'Supplier credit $55 $55' })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: 'Credit repaid $26 $26' })).toBeInTheDocument()
    expect(screen.getByText('Supplier credit owed').nextSibling).toHaveTextContent('$40')
    const credit = screen.getByRole('region', { name: 'Supplier credit' })
    expect(credit).toHaveTextContent(
      'Supplier credit: $40 still owed, repaid from half of each of your next sales.'
    )
    // Still stuck: a new kit is offered on the same account.
    expect(credit).toHaveTextContent(
      'repaid from half of each of your next sales with a surcharge: $88, making $128 owed in all.'
    )
    expect(screen.getByRole('button', { name: 'Take supplier credit' })).toBeInTheDocument()
  })

  it('shows only what is owed while the players can make paint', () => {
    dayPanel({ ...createGame(1), creditOwed: 40 })
    const credit = screen.getByRole('region', { name: 'Supplier credit' })
    expect(credit).toHaveTextContent(
      'Supplier credit: $40 still owed, repaid from half of each of your next sales.'
    )
    expect(screen.queryByRole('button', { name: 'Take supplier credit' })).toBeNull()
  })
})
