// @vitest-environment node
import { selectPlayerHud, selectTickets } from '@/src/session'
import {
  CONFIG,
  canCountsForItem,
  claimOrder,
  createGame,
  finishedCanContents,
  mixedBaseContents,
  orderItemPrice,
  orderTotal,
  refreshOrderStatuses,
  sanitizeInput,
  tick,
  ticketStatus,
  toOunces,
  type Can,
  type Config,
  type Customer,
  type GameState,
  type IngredientId,
  type Order,
  type OrderItem,
} from '@/src/sim'
import { testCan, openDay } from './simHelpers'

const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

function item(color: string, sheen: OrderItem['sheen'] = 'matte'): OrderItem {
  return { color, sheen, amount: 400, status: 'toDo' }
}

function order(number: number, items: OrderItem[], customerId = `customer-${number}`): Order {
  return { number, customerId, items, placedTick: 0, status: 'open', claims: [] }
}

function waitingCustomer(number: number, tileX: number): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(tileX),
    y: center(8),
    tile: { x: tileX, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 1000,
    patienceTotal: 2000,
    ordering: null,
    orderNumber: number,
    waitSpot: { x: tileX, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

/** A quiet store with the given orders (their customers waiting) and cans. */
function store(orders: Order[], cans: Can[] = []): GameState {
  const game = createGame(5, NO_ARRIVALS)
  return {
    ...game,
    day: openDay(),
    orders,
    customers: orders.map((o, i) => waitingCustomer(o.number, 4 + i)),
    nextOrderNumber: orders.length + 1,
    nextCustomerId: orders.length + 1,
    cans,
    nextCanId: cans.length + 1,
  }
}

/** 8.1: an open Matte can of a full can's mixed base and these pigments. */
const onBase = (
  pigments: Partial<Record<IngredientId, number>>,
  state: Can['state'] = 'mixing'
): Partial<Can> => ({ ...mixedBaseContents('matte'), state, ounces: toOunces(pigments) })

/** A full Matte base with half an ounce of White: on its way to any White-based color. */
const ONE_WHITE: Partial<Can> = onBase({ white: 0.5 })

/** A full can of Sky Blue, Matte, at a step after mixing. */
const skyBlue = (state: Can['state']): Partial<Can> => ({
  ...finishedCanContents('BLU-02', 'matte'),
  state,
})
const onShelf = (slot: number) => ({ kind: 'slot' as const, stationId: 'shelf-1', slot })
const statuses = (state: GameState) => state.orders.map((o) => o.items.map((i) => i.status))

describe('ticket contents', () => {
  it('prices each item with the sim selling price and totals the order', () => {
    expect(orderItemPrice(item('BLU-02', 'matte'))).toBe(26)
    expect(orderItemPrice(item('BLU-02', 'semiGloss'))).toBe(31)
    expect(orderTotal(order(1, [item('BLU-02'), item('BLU-02', 'semiGloss')]))).toBe(57)
    expect(orderItemPrice(item('XXX-99'))).toBe(0)
  })

  it('selects every ticket with items, prices, total, patience, status and claims', () => {
    const state = store([order(1, [item('BLU-02', 'semiGloss')]), order(2, [item('WHT-01')])])
    const claimed = claimOrder(state, 'p2', 2, true)
    if (!claimed.ok) throw new Error(claimed.reason)
    const tickets = selectTickets(claimed.value, 'p1')
    expect(tickets).toEqual([
      {
        orderNumber: 1,
        customerId: 'customer-1',
        items: [
          {
            color: 'BLU-02',
            sheen: 'semiGloss',
            amount: 400,
            price: 31,
            status: 'toDo',
            onShelf: false,
          },
        ],
        total: 31,
        status: 'toDo',
        patienceSeconds: Math.ceil(1000 / CONFIG.tickRate),
        patienceTotalSeconds: Math.ceil(2000 / CONFIG.tickRate),
        mood: 'neutral',
        mine: false,
        partners: false,
      },
      expect.objectContaining({ orderNumber: 2, mine: false, partners: true }),
    ])
    expect(selectTickets(claimed.value, 'p2')[1]).toMatchObject({ mine: true, partners: false })
    // On the HUD too, only changing once a whole second of patience has gone.
    expect(selectPlayerHud(claimed.value, 'p1').tickets).toEqual(tickets)
  })

  it('shows a ticket whose customer is gone without patience', () => {
    const state = { ...store([order(1, [item('WHT-01')])]), customers: [] }
    expect(selectTickets(state, 'p1')[0]).toMatchObject({ patienceSeconds: null, mood: null })
  })

  it('gives the ticket an overall status from its items, or its closed status', () => {
    const o = order(1, [item('WHT-01'), item('BLU-02')])
    expect(ticketStatus(o)).toBe('toDo')
    const withStatus = (...s: OrderItem['status'][]) => ({
      ...o,
      items: o.items.map((it, i) => ({ ...it, status: s[i] })),
    })
    expect(ticketStatus(withStatus('inProgress', 'toDo'))).toBe('inProgress')
    expect(ticketStatus(withStatus('ready', 'toDo'))).toBe('inProgress')
    expect(ticketStatus(withStatus('ready', 'delivered'))).toBe('ready')
    expect(ticketStatus({ ...o, status: 'lost' })).toBe('lost')
    expect(ticketStatus({ ...o, status: 'complete' })).toBe('complete')
  })
})

describe('item statuses from the cans', () => {
  it('stays to do with no can, or cans that can never become the item', () => {
    const wanted = item('BLU-02', 'matte')
    const state = store(
      [order(1, [wanted])],
      [
        testCan('can-1', onShelf(0), { sheen: 'satin' }),
        testCan('can-2', onShelf(1), onBase({ blue: 1 })),
        testCan('can-3', { kind: 'player', playerId: 'p1' }),
      ]
    )
    expect(statuses(refreshOrderStatuses(state))).toEqual([['toDo']])
    expect(canCountsForItem(state.cans[0], wanted)).toBe(false) // wrong sheen
    expect(canCountsForItem(state.cans[1], wanted)).toBe(false) // too much blue
    expect(canCountsForItem(state.cans[2], wanted)).toBe(false) // no sheen yet
  })

  it('goes in progress with a can of its sheen on its way to its color, at every step', () => {
    const wanted = item('BLU-02', 'matte')
    const steps: Partial<Can>[] = [
      ONE_WHITE,
      onBase({ white: 1, blue: 0.5 }),
      skyBlue('looseLid'),
      skyBlue('shaking'),
      skyBlue('finished'),
      skyBlue('stored'),
    ]
    for (const contents of steps) {
      const state = store([order(1, [wanted])], [testCan('can-1', onShelf(0), contents)])
      expect(statuses(refreshOrderStatuses(state))).toEqual([['inProgress']])
    }
    // Back to do when the can goes (thrown away).
    const going = refreshOrderStatuses(
      store([order(1, [wanted])], [testCan('can-1', onShelf(0), ONE_WHITE)])
    )
    expect(statuses(refreshOrderStatuses({ ...going, cans: [] }))).toEqual([['toDo']])
  })

  it('waits for the first half ounce of pigments: a mixed base (or a splash on it) is still to do', () => {
    const wanted = item('WHT-01')
    const inMixer = (ounces: Partial<Record<IngredientId, number>>) =>
      testCan('can-1', { kind: 'slot', stationId: 'mixer-1', slot: 0 }, onBase(ounces))
    // 8.1: a quarter of a full can's 2 oz of pigments.
    const base = testCan(
      'can-1',
      { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      mixedBaseContents('matte')
    )
    expect(canCountsForItem(base, wanted)).toBe(false)
    expect(statuses(refreshOrderStatuses(store([order(1, [wanted])], [base])))).toEqual([['toDo']])
    expect(canCountsForItem(inMixer({}), wanted)).toBe(false)
    expect(canCountsForItem(inMixer({ white: 0.49 }), wanted)).toBe(false)
    expect(canCountsForItem(inMixer({ white: 0.5 }), wanted)).toBe(true)
    const state = store([order(1, [wanted])], [inMixer({ white: 0.5 })])
    expect(statuses(refreshOrderStatuses(state))).toEqual([['inProgress']])
  })

  it("counts an open can only while it can still become the color, so an overpour isn't in progress", () => {
    const wanted = item('BLU-02')
    const can = (
      ounces: Partial<Record<IngredientId, number>>,
      state: 'mixing' | 'looseLid' = 'mixing'
    ) => testCan('can-1', { kind: 'slot', stationId: 'mixer-1', slot: 0 }, onBase(ounces, state))
    // Still on the way: under the recipe, or within the sale tolerance of it.
    expect(canCountsForItem(can({ white: 1 }), wanted)).toBe(true)
    expect(canCountsForItem(can({ white: 1.85, blue: 0.5 }), wanted)).toBe(true)
    // Too much of an ingredient already (over 1.5 + 0.375 oz White): it can never be Sky Blue.
    expect(canCountsForItem(can({ white: 1.9 }), wanted)).toBe(false)
    // Lidded short of the color: a custom mix.
    expect(canCountsForItem(can({ white: 1 }, 'looseLid'), wanted)).toBe(false)
    expect(canCountsForItem(can({ white: 1.6, blue: 0.4 }, 'looseLid'), wanted)).toBe(true)
    const state = store([order(1, [wanted])], [can({ white: 1.9 })])
    expect(statuses(refreshOrderStatuses(state))).toEqual([['toDo']])
  })

  it('never counts one can for two items, oldest order first', () => {
    const can = testCan('can-1', onShelf(0), ONE_WHITE)
    const state = store([order(1, [item('WHT-01')]), order(2, [item('WHT-01')])], [can])
    expect(statuses(refreshOrderStatuses(state))).toEqual([['inProgress'], ['toDo']])
    const two = refreshOrderStatuses({
      ...state,
      cans: [can, testCan('can-2', onShelf(1), ONE_WHITE)],
    })
    expect(statuses(two)).toEqual([['inProgress'], ['inProgress']])
    // Within one order too.
    const pair = store([order(1, [item('WHT-01'), item('WHT-01')])], [can])
    expect(statuses(refreshOrderStatuses(pair))).toEqual([['inProgress', 'toDo']])
  })

  it('shares cans out so as many items as possible are in progress', () => {
    // can-1 (0.5 oz White on its base) suits both; can-2 (pure white so far) only suits the White
    // order.
    const state = store(
      [order(1, [item('WHT-01')]), order(2, [item('BLU-03')])],
      [
        testCan('can-1', onShelf(0), ONE_WHITE),
        testCan('can-2', onShelf(1), onBase({ white: 1.5 })),
      ]
    )
    // BLU-03 is 1 oz White + 1 oz Blue on a full base, so 1.5 oz White can't become it: order 1
    // takes can-2, order 2 can-1.
    expect(statuses(refreshOrderStatuses(state))).toEqual([['inProgress'], ['inProgress']])
  })

  it("marks items with a can set aside ready, leaves delivered and closed orders' items alone", () => {
    const delivered = { ...item('WHT-01'), status: 'delivered' as const }
    const inPickup = { kind: 'slot', stationId: 'pickup-area', slot: 0 } as const
    const state = store(
      [
        order(1, [item('WHT-01'), delivered]),
        { ...order(2, [item('WHT-01')]), status: 'lost' },
        order(3, [item('WHT-01')]),
      ],
      [
        {
          ...testCan('can-1', inPickup, {
            ...finishedCanContents('WHT-01', 'matte'),
            state: 'ready',
          }),
          assignment: { order: 1, item: 0 },
        },
      ]
    )
    // The ready can is order 1's, so it doesn't count for order 3.
    const refreshed = refreshOrderStatuses(state)
    expect(statuses(refreshed)).toEqual([['ready', 'delivered'], ['toDo'], ['toDo']])
    // Without its can (thrown away), the item goes back to to do.
    expect(statuses(refreshOrderStatuses({ ...refreshed, cans: [] }))).toEqual([
      ['toDo', 'delivered'],
      ['toDo'],
      ['toDo'],
    ])
  })

  it('returns the same state when nothing changed, and is deterministic', () => {
    const state = store([order(1, [item('WHT-01')])], [testCan('can-1', onShelf(0), ONE_WHITE)])
    const once = refreshOrderStatuses(state)
    expect(refreshOrderStatuses(once)).toBe(once)
    expect(refreshOrderStatuses(state)).toEqual(once)
  })

  it('updates as the game ticks', () => {
    const state = store([order(1, [item('WHT-01')])])
    expect(statuses(tick(state, {}, NO_ARRIVALS))).toEqual([['toDo']])
    const withCan = { ...state, cans: [testCan('can-1', onShelf(0), ONE_WHITE)] }
    expect(statuses(tick(withCan, {}, NO_ARRIVALS))).toEqual([['inProgress']])
  })
})

describe('claiming orders ("mine")', () => {
  const claimInput = (orderNumber: number, mine: boolean) => ({
    moveX: 0 as const,
    moveY: 0 as const,
    action: 'claimOrder' as const,
    claim: { orderNumber, mine },
  })

  it('lets both players claim one order, in player order, and drop their claim', () => {
    let state = store([order(1, [item('WHT-01')])])
    state = tick(state, { p2: claimInput(1, true) }, NO_ARRIVALS)
    expect(state.orders[0].claims).toEqual(['p2'])
    state = tick(state, { p1: claimInput(1, true) }, NO_ARRIVALS)
    expect(state.orders[0].claims).toEqual(['p1', 'p2'])
    // Claiming again changes nothing.
    expect(tick(state, { p1: claimInput(1, true) }, NO_ARRIVALS).orders[0].claims).toEqual([
      'p1',
      'p2',
    ])
    state = tick(state, { p2: claimInput(1, false) }, NO_ARRIVALS)
    expect(state.orders[0].claims).toEqual(['p1'])
    // Both in one tick.
    const both = tick(
      store([order(1, [item('WHT-01')])]),
      { p1: claimInput(1, true), p2: claimInput(1, true) },
      NO_ARRIVALS
    )
    expect(both.orders[0].claims).toEqual(['p1', 'p2'])
  })

  it('refuses unknown and closed orders', () => {
    const state = store([{ ...order(1, [item('WHT-01')]), status: 'complete' }])
    expect(claimOrder(state, 'p1', 1, true)).toEqual({
      ok: false,
      reason: 'That order is closed.',
    })
    expect(claimOrder(state, 'p1', 9, true)).toEqual({ ok: false, reason: 'No such order.' })
    expect(tick(state, { p1: claimInput(9, true) }, NO_ARRIVALS).orders).toEqual(state.orders)
  })

  it('drops malformed claims from untrusted input', () => {
    expect(sanitizeInput(claimInput(3, true))).toMatchObject({
      action: 'claimOrder',
      claim: { orderNumber: 3, mine: true },
    })
    for (const claim of [
      undefined,
      null,
      { orderNumber: 0, mine: true },
      { orderNumber: 1.5, mine: true },
      { orderNumber: '1', mine: true },
      { orderNumber: 1, mine: 'yes' },
      [1, true],
    ]) {
      expect(sanitizeInput({ ...claimInput(1, true), claim }).action).toBe('none')
    }
    // A claim only goes with claimOrder.
    expect(
      sanitizeInput({
        moveX: 0,
        moveY: 0,
        action: 'interact',
        claim: { orderNumber: 1, mine: true },
      })
    ).not.toHaveProperty('claim')
  })
})
