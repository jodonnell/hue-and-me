import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { highlightedCustomer, type CustomerView } from '@/src/render'
import {
  DEFAULT_KEY_BINDINGS,
  QWERTY_LAYOUT,
  createKeyboardInput,
  createSettingsStore,
  selectPlayerHud,
  type LobbyView,
  type NetGame,
  type PlayerHud,
  createSignalChannel,
} from '@/src/session'
import {
  CONFIG,
  createGame,
  finishedCanContents,
  type Customer,
  type GameState,
  type Order,
} from '@/src/sim'
import OnlineGameScreen from '@/src/ui/OnlineGameScreen'
import { TicketStrip } from '@/src/ui/OrderTickets'
import { KeyLayoutDetectorContext, SettingsContext } from '@/src/ui/settingsContext'

// The canvas needs PixiJS; record the highlighted order it's given instead.
const highlights: (number | null)[] = []
vi.mock('@/src/ui/useGameCanvas', () => ({
  useGameCanvas: (_options: unknown, _input: unknown, highlightedOrder: number | null) => {
    highlights.push(highlightedOrder)
    return { hostRef: { current: null }, error: null }
  },
}))

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

function waiting(n: number, x: number, patience: number): Customer {
  return {
    id: `customer-${n}`,
    look: 0,
    x: center(x),
    y: center(8),
    tile: { x, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience,
    patienceTotal: 2000,
    ordering: null,
    orderNumber: n,
    waitSpot: { x, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function stateWith(orders: Order[]): GameState {
  const game = createGame(1)
  return {
    ...game,
    orders,
    customers: [waiting(1, 4, 1600), waiting(2, 5, 300)],
    nextOrderNumber: 3,
    nextCustomerId: 3,
  }
}

const ORDERS: Order[] = [
  {
    number: 1,
    customerId: 'customer-1',
    items: [{ color: 'BLU-02', sheen: 'semiGloss', amount: 800, status: 'inProgress' }],
    placedTick: 0,
    status: 'open',
    claims: ['p2'],
    takenBy: null,
  },
  {
    number: 2,
    customerId: 'customer-2',
    items: [
      { color: 'WHT-01', sheen: 'matte', amount: 800, status: 'toDo' },
      { color: 'YLW-02', sheen: 'matte', amount: 800, status: 'ready' },
    ],
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
  },
]

function makeGame(hud: PlayerHud) {
  const state = createGame(1)
  const sendPanel = vi.fn<NetGame['sendPanel']>()
  const game: NetGame = {
    role: 'host',
    selfId: 'p1',
    input: createKeyboardInput(),
    running: true,
    stop: vi.fn(),
    getFrame: () => ({ previous: state, current: state, alpha: 1 }),
    latestState: () => state,
    getHud: () => hud,
    subscribe: () => () => {},
    sendPanel,
    closeSupplyPicker: () => {},
    setPour: () => {},
    signals: createSignalChannel({ selfId: 'p1', now: () => 0 }).board,
    sendSignal: () => {},
  }
  return Object.assign(game, { sendPanel })
}

const VIEW: LobbyView = {
  role: 'host',
  phase: 'started',
  roomCode: 'ABC234',
  selfId: 'p1',
  lobby: {
    players: [
      { id: 'p1', name: 'Rosa', apron: 'teal', ready: true },
      { id: 'p2', name: 'Theo', apron: 'orange', ready: true },
    ],
  },
  canStart: false,
  error: null,
  refused: null,
  connectError: null,
  notice: null,
  game: null,
  pause: null,
  link: 'connected',
  campaign: null,
  saved: null,
}

const QWERTY_DETECTOR = {
  get: () => QWERTY_LAYOUT,
  subscribe: () => () => {},
  refresh: () => Promise.resolve(),
  dispose: () => {},
}

function renderGame(orders: Order[] = ORDERS, view: LobbyView = VIEW) {
  const game = makeGame(selectPlayerHud(stateWith(orders), 'p1'))
  const handlers = {
    onOpenMenu: vi.fn(),
    onCloseMenu: vi.fn(),
    onSave: () => {},
    onLeave: () => {},
  }
  const settings = createSettingsStore(null)
  const ui = (v: LobbyView) => (
    <SettingsContext value={settings}>
      <KeyLayoutDetectorContext value={QWERTY_DETECTOR}>
        <OnlineGameScreen game={game} view={v} {...handlers} />
      </KeyLayoutDetectorContext>
    </SettingsContext>
  )
  const result = render(ui(view))
  return { game, handlers, settings, rerender: (v: LobbyView) => result.rerender(ui(v)) }
}

function press(code: string, init: KeyboardEventInit = {}, target: EventTarget = window) {
  const event = new KeyboardEvent('keydown', { code, cancelable: true, bubbles: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

const strip = () => screen.getByRole('region', { name: 'Order tickets' })
const panel = () => screen.getByRole('complementary', { name: 'Orders' })
const queryPanel = () => screen.queryByRole('complementary', { name: 'Orders' })
const ticket = (n: number) =>
  within(panel()).getByText(`Order #${n}`).closest('li.order-ticket') as HTMLElement

describe('the ticket strip', () => {
  it('shows a card per order with its number, item color names, patience and claims', () => {
    renderGame()
    const cards = within(strip()).getAllByRole('button')
    expect(cards).toHaveLength(2)
    expect(cards[0]).toHaveTextContent('#1')
    expect(cards[0]).toHaveTextContent('Sky Blue')
    expect(cards[0]).not.toHaveTextContent('BLU-02')
    // The sheen, short, with the full name on hover.
    expect(within(cards[0]).getByTitle('Semi-Gloss')).toHaveTextContent('SG')
    expect(
      within(cards[1])
        .getAllByTitle('Matte')
        .map((e) => e.textContent)
    ).toEqual(['M', 'M'])
    // A one-word status, and the whole ticket as a tooltip.
    expect(cards[0]).toHaveTextContent('In progress')
    // One item ready, one still to do: the order as a whole is in progress.
    expect(within(cards[1]).getByText('In progress')).toHaveClass('ticket-card-status')
    expect(cards[0]).toHaveAttribute('title', cards[0].getAttribute('aria-label'))
    expect(cards[0]).toHaveTextContent("Theo's")
    expect(cards[0]).toHaveAccessibleName(
      "Order 1: 8 oz Sky Blue, Semi-Gloss. In progress. 80 s left · Happy. Theo's"
    )
    expect(cards[1]).toHaveTextContent('White')
    expect(cards[1]).toHaveTextContent('Butter Up')
    expect(within(cards[1]).getByRole('meter', { name: 'Patience' })).toHaveAttribute(
      'aria-valuetext',
      '15 s left · Angry'
    )
  })

  it('says each can’s amount, a small one marked out, on the card and to screen readers (7.2)', () => {
    const small: Order[] = [
      {
        ...ORDERS[0],
        items: [
          { color: 'YLW-02', sheen: 'matte', amount: 400, status: 'toDo' },
          { color: 'YLW-02', sheen: 'matte', amount: 800, status: 'toDo' },
        ],
      },
      ORDERS[1],
    ]
    renderGame(small)
    const [card] = within(strip()).getAllByRole('button')
    const amounts = [...card.querySelectorAll('.ticket-card-amount')]
    expect(amounts.map((a) => [a.textContent, a.classList.contains('is-small')])).toEqual([
      ['4 oz', true],
      ['8 oz', false],
    ])
    expect(card).toHaveAccessibleName(
      "Order 1: 4 oz Butter Up, Matte; 8 oz Butter Up, Matte. To do. 80 s left · Happy. Theo's"
    )
    press('KeyQ')
    expect(ticket(1)).toHaveTextContent('4 oz Butter Up, Matte')
    expect(ticket(1)).toHaveTextContent('8 oz Butter Up, Matte')
    // 7.3: each item's price is the price at its amount: $8 plus half the other $18 of $26.
    const prices = [...ticket(1).querySelectorAll('.color-price')].map((p) => p.textContent)
    expect(prices).toEqual(['$17', '$26'])
    expect(ticket(1)).toHaveTextContent('Total $43')
  })

  it('is hidden with no orders', () => {
    renderGame([])
    expect(screen.queryByRole('region', { name: 'Order tickets' })).toBeNull()
  })

  it('selects a ticket on click, highlighting its customer, and lets go on a second click', () => {
    renderGame()
    highlights.length = 0
    const card = within(strip()).getAllByRole('button')[1]
    fireEvent.click(card)
    expect(card).toHaveAttribute('aria-pressed', 'true')
    expect(highlights.at(-1)).toBe(2)
    fireEvent.click(card)
    expect(card).toHaveAttribute('aria-pressed', 'false')
    expect(highlights.at(-1)).toBeNull()
  })
})

describe('the order list', () => {
  it('opens with the orders key (Q) and its hint, not "coming soon", and closes with Q', () => {
    renderGame()
    expect(queryPanel()).toBeNull()
    const hint = screen.getByRole('button', { name: 'Q Active orders' })
    expect(hint).toHaveAttribute('aria-pressed', 'false')
    expect(press('KeyQ').defaultPrevented).toBe(true)
    expect(panel()).toBeInTheDocument()
    expect(screen.queryByText(/coming soon/)).toBeNull()
    expect(hint).toHaveAttribute('aria-pressed', 'true')
    press('KeyQ')
    expect(queryPanel()).toBeNull()
    fireEvent.click(hint)
    expect(panel()).toBeInTheDocument()
    fireEvent.click(within(panel()).getByRole('button', { name: 'Close (Q)' }))
    expect(queryPanel()).toBeNull()
  })

  it('closes with Esc before the host menu opens', () => {
    const { handlers } = renderGame()
    press('KeyQ')
    press('Escape')
    expect(queryPanel()).toBeNull()
    expect(handlers.onOpenMenu).not.toHaveBeenCalled()
    press('Escape')
    expect(handlers.onOpenMenu).toHaveBeenCalledTimes(1)
  })

  it('takes the color book’s place, and the book takes its place', () => {
    renderGame()
    press('Tab')
    expect(screen.getByRole('complementary', { name: 'Color book' })).toBeInTheDocument()
    // Q in the book's search box types a letter.
    const search = screen.getByRole('searchbox', { name: 'Search by code or name' })
    expect(press('KeyQ', { key: 'q' }, search).defaultPrevented).toBe(false)
    expect(queryPanel()).toBeNull()
    act(() => search.blur())
    press('KeyQ')
    expect(panel()).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Color book' })).toBeNull()
    press('Tab')
    expect(queryPanel()).toBeNull()
  })

  it('lists each item with swatch, color name, sheen, price and status, plus totals', () => {
    renderGame()
    press('KeyQ')
    const first = ticket(1)
    expect(first).toHaveTextContent('Order #1 · Customer 1')
    expect(first).toHaveTextContent('8 oz Sky Blue, Semi-Gloss')
    expect(first).toHaveTextContent('$31')
    expect(first).toHaveTextContent('In progress')
    expect(first).toHaveTextContent('Total $31')
    expect(first).toHaveTextContent('80 s left · Happy')
    expect(first.querySelector('.ticket-swatch')).not.toBeNull()
    const second = ticket(2)
    expect(second).toHaveTextContent('White, Matte')
    expect(second).toHaveTextContent('To do')
    expect(second).toHaveTextContent('Butter Up, Matte')
    expect(second).toHaveTextContent('Ready in pickup')
    expect(second).toHaveTextContent('$20')
    expect(second).toHaveTextContent('Total $46')
    expect(second).toHaveTextContent('Nobody has claimed it')
    // 6.6: no sentence any more (the bubbles in the store show the cans).
    expect(first).not.toHaveTextContent('The customer said')
  })

  it('sends "mine" claims for this player, and shows the partner’s', () => {
    const { game } = renderGame()
    press('KeyQ')
    expect(within(ticket(1)).getByText("Theo's")).toBeInTheDocument()
    const mine = within(ticket(1)).getByRole('button', { name: 'Mark order 1 as mine' })
    expect(mine).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(mine)
    expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'claimOrder', orderNumber: 1, mine: true })
  })

  it('offers dropping a claim already made', () => {
    const claimed = ORDERS.map((o) => (o.number === 2 ? { ...o, claims: ['p1' as const] } : o))
    const { game } = renderGame(claimed)
    press('KeyQ')
    const mine = within(ticket(2)).getByRole('button', { name: 'Mark order 2 as mine' })
    expect(mine).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(mine)
    expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'claimOrder', orderNumber: 2, mine: false })
    expect(within(strip()).getAllByRole('button')[1]).toHaveTextContent('Mine')
  })

  it('selects a ticket from the list too (shared with the strip)', () => {
    renderGame()
    press('KeyQ')
    fireEvent.click(within(ticket(1)).getByRole('button', { name: /Order #1/ }))
    expect(ticket(1)).toHaveClass('is-selected')
    expect(within(strip()).getAllByRole('button')[0]).toHaveAttribute('aria-pressed', 'true')
    expect(highlights.at(-1)).toBe(1)
  })

  it("can't claim while paused", () => {
    const { rerender } = renderGame()
    press('KeyQ')
    rerender({ ...VIEW, link: 'lost' })
    expect(within(ticket(1)).getByRole('button', { name: 'Mark order 1 as mine' })).toBeDisabled()
  })

  it('uses the remapped orders key and layout labels', () => {
    const game = makeGame(selectPlayerHud(stateWith(ORDERS), 'p1'))
    const settings = createSettingsStore(null)
    settings.update({ bindings: { ...DEFAULT_KEY_BINDINGS, orders: ['KeyO'] } })
    render(
      <SettingsContext value={settings}>
        <KeyLayoutDetectorContext value={QWERTY_DETECTOR}>
          <OnlineGameScreen game={game} view={VIEW} onLeave={() => {}} />
        </KeyLayoutDetectorContext>
      </SettingsContext>
    )
    expect(press('KeyQ').defaultPrevented).toBe(false)
    press('KeyO')
    expect(within(panel()).getByRole('button', { name: 'Close (O)' })).toBeInTheDocument()
  })
})

describe('highlighting the selected ticket’s customer', () => {
  const view = (id: string, orderNumber: number | null): CustomerView => ({
    id,
    look: 0,
    x: 1,
    y: 1,
    facingX: 0,
    facingY: 1,
    moving: false,
    mood: 'happy',
    patience: 1,
    orderNumber,
    opacity: 1,
  })

  it('picks the customer with the selected order number, if any', () => {
    const list = [view('customer-1', null), view('customer-2', 4), view('customer-3', 5)]
    expect(highlightedCustomer(list, 5)?.id).toBe('customer-3')
    expect(highlightedCustomer(list, null)).toBeNull()
    expect(highlightedCustomer(list, 9)).toBeNull()
  })
})

describe('paint kept on the shelf on the tickets', () => {
  it('marks an item whose paint is on the shelf, in words', () => {
    const state: GameState = {
      ...stateWith(ORDERS),
      cans: [
        {
          id: 'can-1',
          ...finishedCanContents('BLU-02', 'semiGloss'),
          location: { kind: 'slot', stationId: 'shelf-1', slot: 0 },
          assignment: null,
        },
      ],
      nextCanId: 2,
    }
    const tickets = selectPlayerHud(state, 'p1').tickets
    expect(tickets.map((t) => t.items[0].onShelf)).toEqual([true, false])
    render(<TicketStrip tickets={tickets} selected={null} onSelect={() => {}} partnerName="Theo" />)
    const card = screen.getByRole('button', {
      name: /Order 1: 8 oz Sky Blue, Semi-Gloss \(on the shelf\)/,
    })
    expect(within(card).getByText('Shelf')).toBeInTheDocument()
  })
})
