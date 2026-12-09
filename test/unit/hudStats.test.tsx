import { render, screen, within } from '@testing-library/react'
import {
  DEFAULT_KEY_BINDINGS,
  createKeyboardInput,
  createSettingsStore,
  createSignalChannel,
  selectDayHud,
  selectPlayerHud,
  todayHud,
  type DayHud,
  type LobbyView,
  type NetGame,
  type PlayerHud,
} from '@/src/session'
import {
  createGame,
  dayResults,
  finishedCanContents,
  type GameState,
  type StoreStats,
} from '@/src/sim'
import { DayStats, ServiceStats } from '@/src/ui/HudStats'
import OnlineGameScreen from '@/src/ui/OnlineGameScreen'
import { PlayerHudPanel } from '@/src/ui/PlayerHudPanel'
import { SettingsContext } from '@/src/ui/settingsContext'
import { testCan } from './simHelpers'

// The real canvas needs PixiJS and WebGL; jsdom has neither.
vi.mock('@/src/ui/useGameCanvas', () => ({
  useGameCanvas: () => ({ hostRef: { current: null }, error: null }),
}))

function withStats(state: GameState, patch: Partial<StoreStats>): GameState {
  return { ...state, day: { ...state.day, stats: { ...state.day.stats, ...patch } } }
}

const busy = withStats(
  { ...createGame(1), cash: 412, day: { ...createGame(1).day, number: 4, phase: 'open' } },
  {
    sales: 130,
    tips: 12,
    customersServed: 3,
    customersLost: 1,
    // Basis points: three served at 100%, 80% and 60%, one lost.
    satisfaction: 10_000 + 8_000 + 6_000,
  }
)

function figure(list: HTMLElement, term: string): string {
  const dt = within(list).getByText(term, { selector: 'dt' })
  return dt.nextElementSibling?.textContent ?? ''
}

describe("today's figures", () => {
  it('come from the day: revenue is sales and tips, satisfaction as at the results', () => {
    expect(todayHud(busy.day.stats)).toEqual({
      revenue: 142,
      served: 3,
      lost: 1,
      satisfactionPercent: 60,
    })
    expect(todayHud(busy.day.stats).satisfactionPercent).toBe(dayResults(busy).satisfactionPercent)
    expect(todayHud(createGame(1).day.stats).satisfactionPercent).toBeNull()
    expect(selectDayHud(busy, 'p1').today.revenue).toBe(142)
  })

  it('show the day, cash and revenue at the top left', () => {
    render(<DayStats day={selectDayHud(busy, 'p1')} cash={busy.cash} />)
    const list = screen.getByRole('group', { name: 'Day and money' })
    expect(list).toHaveTextContent('Day 4')
    expect(figure(list, 'Cash')).toBe('$412')
    expect(within(list).getByText(/^Today/)).toHaveTextContent("Today's revenue")
    expect(within(list).getByText(/^Today/).nextElementSibling).toHaveTextContent('$142')
  })

  it('show served, lost and satisfaction at the top right, live', () => {
    const { rerender } = render(<ServiceStats day={selectDayHud(busy, 'p1')} />)
    const list = screen.getByRole('group', { name: "Today's customers" })
    expect(figure(list, 'Served')).toBe('3')
    expect(figure(list, 'Lost')).toBe('1')
    expect(figure(list, 'Satisfaction')).toBe('60%')
    rerender(<ServiceStats day={selectDayHud(createGame(1), 'p1')} />)
    expect(figure(list, 'Satisfaction')).toBe('–')
    expect(figure(list, 'Served')).toBe('0')
  })
})

describe('the player panel', () => {
  const held = { kind: 'player' as const, playerId: 'p1' as const }

  it("shows the name in the apron's colour, what's carried with its tag, and the prompt", () => {
    const state = createGame(1)
    const hud = selectPlayerHud(
      {
        ...state,
        cans: [testCan('can-1', held, { ...finishedCanContents('BLU-02', 'matte') })],
      },
      'p1'
    )
    render(<PlayerHudPanel name="Theo" apron="orange" hud={hud} bindings={DEFAULT_KEY_BINDINGS} />)
    const panel = screen.getByRole('region', { name: 'Player status' })
    expect(panel).toHaveClass('apron-orange')
    expect(panel).toHaveTextContent('Theo')
    expect(panel).toHaveTextContent('Carrying: BLU-02 Sky Blue, Matte')
    // With a swatch of its paint.
    expect(panel.querySelector('.carry-swatch')).not.toBeNull()
    expect(panel).toHaveTextContent('Nothing to do here')
  })

  it("shows a refusal in the prompt's place while it lasts", () => {
    const hud = { ...selectPlayerHud(createGame(1), 'p1'), notice: 'Nothing poured: no room' }
    render(<PlayerHudPanel name="Rosa" hud={hud} bindings={DEFAULT_KEY_BINDINGS} />)
    expect(screen.getByRole('status')).toHaveTextContent('Nothing poured: no room')
    expect(screen.queryByText('Nothing to do here')).toBeNull()
  })

  it('shows the apron colour by default as teal, with no swatch while hands are free', () => {
    const hud = selectPlayerHud(createGame(1), 'p1')
    const { container } = render(
      <PlayerHudPanel name="Rosa" hud={hud} bindings={DEFAULT_KEY_BINDINGS} />
    )
    expect(screen.getByRole('region', { name: 'Player status' })).toHaveClass('apron-teal')
    expect(screen.getByRole('region', { name: 'Player status' })).toHaveTextContent('Hands free')
    expect(container.querySelector('.carry-swatch')).toBeNull()
  })
})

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

function gameShowing(hud: PlayerHud): NetGame {
  const state = createGame(1)
  return {
    role: 'host',
    selfId: 'p1',
    input: createKeyboardInput(),
    running: true,
    stop: () => {},
    getFrame: () => ({ previous: state, current: state, alpha: 1 }),
    latestState: () => state,
    getHud: () => hud,
    subscribe: () => () => {},
    sendPanel: () => {},
    closeSheenPicker: () => {},
    closeSupplyPicker: () => {},
    setPour: () => {},
    signals: createSignalChannel({ selfId: 'p1', now: () => 0 }).board,
    sendSignal: () => {},
  }
}

describe('the HUD layout on screen', () => {
  it('puts each piece in its place: the UI spec layout', () => {
    const base = selectPlayerHud({ ...busy, stock: { ...busy.stock, emptyCans: 0 } }, 'p1')
    const day: DayHud = {
      ...base.day,
      phase: 'afterHours',
      endDay: { day: 4, selfVoted: false, partnerVoted: false, waiting: 1 },
    }
    const hud: PlayerHud = {
      ...base,
      day,
      tickets: [
        {
          orderNumber: 1,
          customerId: 'customer-1',
          daySeed: 1,
          day: 1,
          items: [],
          total: 30,
          status: 'toDo',
          patienceSeconds: 60,
          patienceTotalSeconds: 100,
          mood: 'happy',
          mine: false,
          partners: false,
        },
      ],
    }
    const { container } = render(
      <SettingsContext.Provider value={createSettingsStore(null)}>
        <OnlineGameScreen game={gameShowing(hud)} view={VIEW} onLeave={() => {}} />
      </SettingsContext.Provider>
    )
    const box = (name: string) => container.querySelector<HTMLElement>(`.hud-${name}`)!
    // Top left: the day, cash and revenue, with the room's info panel.
    expect(within(box('top-left')).getByRole('group', { name: 'Day and money' })).toBeVisible()
    expect(within(box('top-left')).getByRole('heading', { name: 'Room ABC234' })).toBeVisible()
    // Top centre: the clock and the tickets.
    expect(within(box('top-centre')).getByRole('timer')).toHaveTextContent('After hours')
    expect(within(box('top-centre')).getByRole('region', { name: 'Order tickets' })).toBeVisible()
    // Top right: served, lost, satisfaction, and End day after hours.
    expect(within(box('top-right')).getByRole('group', { name: "Today's customers" })).toBeVisible()
    expect(within(box('top-right')).getByRole('button', { name: 'Ready' })).toBeVisible()
    expect(within(box('top-right')).getByRole('region', { name: 'End the day?' })).toBeVisible()
    // Bottom left: the player. Bottom right: stock warnings and the shortcuts.
    expect(within(box('bottom-left')).getByRole('region', { name: 'Player status' })).toBeVisible()
    expect(
      within(box('bottom-right')).getByRole('region', { name: 'Stock warnings' })
    ).toBeVisible()
    expect(within(box('bottom-right')).getByRole('region', { name: 'Shortcuts' })).toBeVisible()
    expect(
      within(box('bottom-right')).getByRole('region', { name: 'Pings and messages' })
    ).toBeVisible()
    // The boxes take their sizes from the layout model.
    const hudRoot = container.querySelector<HTMLElement>('.game-hud')!
    expect(hudRoot.style.getPropertyValue('--hud-top-band')).toBe('4.75rem')
  })

  it('puts the day panel before the HUD in the page, so Tab reaches it first', () => {
    const hud = selectPlayerHud(createGame(1), 'p1')
    const { container } = render(
      <SettingsContext.Provider value={createSettingsStore(null)}>
        <OnlineGameScreen game={gameShowing(hud)} view={VIEW} onLeave={() => {}} />
      </SettingsContext.Provider>
    )
    const panel = container.querySelector('.day-panel')!
    const hudRoot = container.querySelector('.game-hud')!
    expect(panel).not.toBeNull()
    expect(panel.compareDocumentPosition(hudRoot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
