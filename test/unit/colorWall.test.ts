// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  addLobbyPlayer,
  captureCampaign,
  createGame,
  createGameFromCampaign,
  createLobbyAs,
  finishedCanContents,
  handOver,
  readColorsSold,
  recordSale,
  secondsToTicks,
  withColorsSold,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type Order,
} from '@/src/sim'
import { runBots } from './playtestBot'
import { openGame, SIMULATION } from './simHelpers'

/*
 * The wall of colours (characters 9.2): the store remembers each catalog colour sold, once, in the
 * order first sold, up to `CONFIG.colorWall.maxColors`, as the sale is credited.
 */

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const hands: CanLocation = { kind: 'player', playerId: 'p1' }
const can = (id: string, code: string): Can => ({
  id,
  ...finishedCanContents(code, 'matte'),
  location: hands,
  assignment: null,
})

function waiting(orderNumber: number): Customer {
  return {
    id: `customer-${orderNumber}`,
    look: 0,
    x: center(5),
    y: center(9),
    tile: { x: 5, y: 9 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 100_000,
    patienceTotal: 100_000,
    ordering: null,
    orderNumber,
    waitSpot: { x: 5, y: 9 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number, colors: string[]): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items: colors.map((color) => ({ color, sheen: 'matte', amount: 800, status: 'inProgress' })),
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

/** A store open with one customer waiting for `colors`, and p1 holding `cans`. */
function waitingFor(colors: string[], cans: Can[]): GameState {
  const game = openGame(3)
  return {
    ...game,
    cans,
    nextCanId: 100,
    customers: [waiting(1)],
    orders: [order(1, colors)],
    nextCustomerId: 2,
    nextOrderNumber: 2,
  }
}

function handed(state: GameState, cans: Can[] = state.cans): GameState {
  const result = handOver(state, cans, state.customers[0], false)
  if (!result.ok) throw new Error(result.reason)
  return result.value
}

const SMALL: Config = { ...CONFIG, colorWall: { maxColors: 3 } }

describe('remembering colours sold', () => {
  it('starts every game with an empty wall', () => {
    expect(createGame(1).colorsSold).toEqual([])
  })

  it('adds each colour once, in the order first sold', () => {
    expect(withColorsSold([], ['BLU-02', 'WHT-01', 'BLU-02'])).toEqual(['BLU-02', 'WHT-01'])
    expect(withColorsSold(['WHT-01'], ['YLW-02', 'WHT-01'])).toEqual(['WHT-01', 'YLW-02'])
    const sold = ['WHT-01']
    expect(withColorsSold(sold, ['WHT-01'])).toBe(sold)
    expect(withColorsSold(sold, [])).toBe(sold)
  })

  it('stops at the wall size, keeping the first colours sold', () => {
    const full = withColorsSold([], ['WHT-01', 'BLU-02', 'YLW-02', 'YLW-01'], SMALL)
    expect(full).toEqual(['WHT-01', 'BLU-02', 'YLW-02'])
    expect(withColorsSold(full, ['BLU-01'], SMALL)).toBe(full)
  })

  it('has room for the whole catalog', () => {
    expect(CONFIG.colorWall.maxColors).toBeGreaterThanOrEqual(CONFIG.colors.length)
    const all = CONFIG.colors.map((c) => c.code)
    expect(withColorsSold([], all)).toEqual(all)
  })

  it('records the colour a sale credits, once per can, as the order asked for it', () => {
    const state = waitingFor(['BLU-02', 'WHT-01'], [can('can-1', 'BLU-02'), can('can-2', 'WHT-01')])
    const sold = handed(state)
    expect(sold.colorsSold).toEqual(['BLU-02', 'WHT-01'])
    expect(sold.stats.cansSold).toBe(2)
    // The same sale listed twice, or a can already gone, adds nothing more.
    const again = recordSale(sold, [{ canId: 'can-1', price: 26, color: 'YLW-02' }])
    expect(again).toBe(sold)
    const twice = recordSale({ ...state, cans: [can('can-3', 'YLW-02')] }, [
      { canId: 'can-3', price: 26, color: 'YLW-02' },
      { canId: 'can-3', price: 26, color: 'BLU-01' },
    ])
    expect(twice.colorsSold).toEqual(['YLW-02'])
  })

  it('adds nothing for a hand-over the sim refuses', () => {
    // White wanted, Sky Blue handed over: refused, no sale, no colour.
    const state = waitingFor(['WHT-01'], [can('can-1', 'BLU-02')])
    const result = handOver(state, state.cans, state.customers[0], false)
    expect(result.ok).toBe(false)
    expect(state.colorsSold).toEqual([])
  })

  it('keeps the wall through a save and a load', () => {
    const state = waitingFor(['GRN-01'], [can('can-1', 'GRN-01')])
    const sold = { ...handed({ ...state, colorsSold: ['WHT-01'] }) }
    expect(sold.colorsSold).toEqual(['WHT-01', 'GRN-01'])
    const lobby = addLobbyPlayer(createLobbyAs('Rosa', 'orange'), 'p2', 'Theo')
    const campaign = captureCampaign(sold, lobby)
    expect(campaign?.colorsSold).toEqual(['WHT-01', 'GRN-01'])
    const loaded = createGameFromCampaign(9, campaign!)
    expect(loaded.colorsSold).toEqual(['WHT-01', 'GRN-01'])
    // A copy: changing the game's list never changes the campaign's.
    expect(loaded.colorsSold).not.toBe(campaign!.colorsSold)
  })

  it("fills from the bots' sales on a played day, each sold colour once", SIMULATION, () => {
    const start = createGame(5)
    const seen: string[] = []
    let sold = 0
    const end = runBots(start, secondsToTicks(400), {
      bots: ['p1', 'p2'],
      untilResults: true,
      onTick: (s: GameState) => {
        // Every colour a sale adds is one the store sells, added as a can is sold.
        if (s.colorsSold.length > seen.length) {
          expect(s.stats.cansSold).toBeGreaterThan(sold)
          seen.push(...s.colorsSold.slice(seen.length))
        }
        expect(s.colorsSold.slice(0, seen.length)).toEqual(seen)
        sold = s.stats.cansSold
      },
    }).state
    expect(end.stats.cansSold).toBeGreaterThan(0)
    expect(end.colorsSold.length).toBeGreaterThan(0)
    expect(new Set(end.colorsSold).size).toBe(end.colorsSold.length)
    for (const code of end.colorsSold) expect(end.unlocks.colors).toContain(code)
  })
})

describe('reading colours sold', () => {
  const strict = { strict: true }
  const lenient = { strict: false, maxEntries: 256 }

  it('reads a list the sim could have kept', () => {
    expect(readColorsSold(['WHT-01', 'BLU-02'], CONFIG, strict)).toEqual(['WHT-01', 'BLU-02'])
    expect(readColorsSold([], CONFIG, strict)).toEqual([])
  })

  it('refuses anything else from a snapshot', () => {
    const tooMany = CONFIG.colors.map((c) => c.code).concat('WHT-01')
    for (const bad of [
      null,
      'WHT-01',
      { 0: 'WHT-01' },
      ['NOPE-01'],
      ['WHT-01', 'WHT-01'],
      [1],
      ['WHT-01', null],
      tooMany,
    ]) {
      expect(readColorsSold(bad, CONFIG, strict)).toBeNull()
    }
    expect(readColorsSold(['WHT-01', 'BLU-02', 'YLW-02', 'YLW-01'], SMALL, strict)).toBeNull()
  })

  it('leaves out of a save what it can no longer show, keeping the first that fit', () => {
    expect(readColorsSold(['NOPE-01', 'WHT-01', 'WHT-01', 'BLU-02'], CONFIG, lenient)).toEqual([
      'WHT-01',
      'BLU-02',
    ])
    expect(readColorsSold(['WHT-01', 'BLU-02', 'YLW-02', 'YLW-01'], SMALL, { ...lenient })).toEqual(
      ['WHT-01', 'BLU-02', 'YLW-02']
    )
    expect(readColorsSold(['WHT-01', 7], CONFIG, lenient)).toBeNull()
    expect(readColorsSold(Array(257).fill('WHT-01'), CONFIG, lenient)).toBeNull()
  })
})
