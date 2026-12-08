import { describe, expect, it } from 'vitest'
import { encodeSaveCode, decodeSaveCode } from '@/src/save'
import { selectPlayerHud } from '@/src/session'
import { canTags, shelfCard } from '@/src/render/canTags'
import { promptText } from '@/src/ui/prompts'
import {
  CONFIG,
  captureCampaign,
  changeCart,
  collectionSpots,
  confirmDay,
  createGame,
  createGameFromCampaign,
  createLobby,
  dayStep,
  finishedCanContents,
  findFocus,
  footprintTiles,
  interactionTiles,
  isSolidTile,
  queueSpots,
  refreshOrderStatuses,
  reviewProblem,
  setDayReady,
  shelfCapacities,
  shelfCapacity,
  shelfSlots,
  shelfUnitSlots,
  storedPaintMatches,
  tick,
  tileAt,
  withShelfCapacity,
  type Can,
  type CanLocation,
  type CartChange,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type OrderItem,
  type PlayerId,
  type SheenId,
  type StoreLayout,
  type TilePoint,
} from '@/src/sim'
import { toOunces } from '@/src/sim/paint'
import { openDay, testCan } from './simHelpers'
import { sampleSave } from './saveHelpers'

/** The first two shelf upgrades (to 4 and 8 cans). */
const [FOUR, EIGHT] = CONFIG.storageUpgrades

/*
 * 3.5: leftover paint and storage. The shelf's upgrades (bought through the cart, built at once
 * and saved), paint kept on the shelf matched to new orders and delivered from there, and
 * throwing it away as waste.
 */

const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

const shelf = (stationId: string, slot: number): CanLocation => ({ kind: 'slot', stationId, slot })
const HELD: CanLocation = { kind: 'player', playerId: 'p1' }
const AT_SHELF_0 = { x: 8500, y: 2400 }
const AT_CUSTOMER_1 = { x: center(4), y: center(8) - 400 }
const AT_BIN = { x: 12500, y: 2400 }
const AWAY = { x: 11500, y: 4500 }

function finished(id: string, location: CanLocation, color = 'BLU-02', sheen: SheenId = 'matte') {
  return testCan(id, location, finishedCanContents(color, sheen))
}

function item(color: string, sheen: SheenId = 'matte'): OrderItem {
  return { color, sheen, status: 'toDo' }
}

function order(number: number, items: OrderItem[]): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items,
    placedTick: 0,
    status: 'open',
    claims: [],
  }
}

function waiting(number: number, x: number): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(x),
    y: center(8),
    tile: { x, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 1500,
    patienceTotal: 1900,
    ordering: null,
    orderNumber: number,
    waitSpot: { x, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

/** An open store with p1 at `p1`, these cans, and these orders (each with a waiting customer). */
function shop(cans: Can[], orders: Order[] = [], p1 = AWAY): GameState {
  const game = createGame(5, NO_ARRIVALS)
  return {
    ...game,
    players: game.players.map((p) => (p.id === 'p1' ? { ...p, ...p1 } : p)),
    cans,
    nextCanId: 100,
    orders,
    customers: orders.map((o, i) => waiting(o.number, 4 + i * 6)),
    nextCustomerId: 10,
    nextOrderNumber: 10,
    day: openDay(),
    tick: 100,
  }
}

function press(state: GameState, id: PlayerId = 'p1'): GameState {
  return tick(state, { [id]: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
}

/** Day 1's results with both players ready and this much cash. */
function resultsReady(cash = 5000): GameState {
  const base = createGame(5, NO_ARRIVALS)
  const state: GameState = {
    ...base,
    cash,
    day: { ...base.day, phase: 'results', ticksLeft: null },
  }
  return setDayReady(setDayReady(state, 'p1', true), 'p2', true)
}

function upgrade(state: GameState, pack: number, delta = 1, player: PlayerId = 'p1') {
  const step = dayStep(state.day)
  if (!step) throw new Error('shop closed')
  const change: CartChange = { step, product: 'shelf', pack, delta }
  return changeCart(state, player, change, NO_ARRIVALS)
}

function mustUpgrade(state: GameState, ...packs: number[]): GameState {
  let s = state
  for (const pack of packs) {
    const changed = upgrade(s, pack)
    if (!changed.ok) throw new Error(changed.reason)
    s = changed.value
  }
  return s
}

function mustConfirm(state: GameState): GameState {
  const ready = setDayReady(setDayReady(state, 'p1', true), 'p2', true)
  const confirmed = confirmDay(ready, NO_ARRIVALS)
  if (!confirmed.ok) throw new Error(confirmed.reason)
  return confirmed.value
}

/** Tiles players can walk to from the first spawn tile (open, non-solid tiles). */
function walkable(layout: StoreLayout): Set<string> {
  const start = CONFIG.store.spawns[0]
  const seen = new Set([`${start.x},${start.y}`])
  const queue: TilePoint[] = [start]
  while (queue.length > 0) {
    const t = queue.shift()!
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = { x: t.x + dx, y: t.y + dy }
      const key = `${n.x},${n.y}`
      if (seen.has(key) || isSolidTile(layout, n.x, n.y)) continue
      seen.add(key)
      queue.push(n)
    }
  }
  return seen
}

describe('the shelf at each capacity', () => {
  const start = createGame(1).layout

  it('starts with the configured two slots, and every capacity is buildable', () => {
    expect(shelfCapacity(start)).toBe(CONFIG.storage.startingCapacity)
    expect(shelfCapacities()).toEqual([2, 4, 8, 16, 24])
    for (const capacity of shelfCapacities()) {
      const layout = withShelfCapacity(start, capacity)
      expect(shelfCapacity(layout)).toBe(capacity)
      expect(shelfSlots(layout)).toHaveLength(capacity)
    }
    // Filled in order, two slots a tile at most.
    expect(shelfUnitSlots(8).map((u) => [u.unit.id, u.slots])).toEqual([
      ['shelf-1', 4],
      ['shelf-2', 4],
    ])
    expect(shelfUnitSlots(24).map((u) => [u.unit.id, u.slots])).toEqual([
      ['shelf-1', 4],
      ['shelf-2', 8],
      ['shelf-3', 4],
      ['shelf-4', 4],
      ['shelf-5', 2],
      ['shelf-6', 2],
    ])
    // The starting store's shelf is the first unit's two slots.
    expect(withShelfCapacity(start, 2)).toBe(start)
    expect(() => withShelfCapacity(start, 25)).toThrow()
  })

  it('never blocks a walkway, working spot, the queue, collection spots or the warehouse door', () => {
    const queue = queueSpots(start)
    const spots = collectionSpots(start)
    for (const capacity of shelfCapacities()) {
      const layout = withShelfCapacity(start, capacity)
      const open = walkable(layout)
      // Every shelf stands on employee floor.
      for (const station of layout.stations.filter((s) => s.type === 'shelf')) {
        for (const t of footprintTiles(station)) {
          expect(tileAt(layout, t.x, t.y)?.zone, `${station.id} ${capacity}`).toBe('employee')
          expect(tileAt(layout, t.x, t.y)?.area).toBe('none')
        }
      }
      // Every station's working spots can be reached (shelves included).
      for (const station of layout.stations) {
        for (const t of interactionTiles(station)) {
          expect(open.has(`${t.x},${t.y}`), `${station.id} at ${capacity}`).toBe(true)
        }
      }
      // The employee opening, the warehouse door's tile and the open equipment area stay clear.
      for (const key of ['12,5', '12,6', '10,1', '8,3', '10,4']) {
        expect(open.has(key), `${key} at ${capacity}`).toBe(true)
      }
      // The customer side is as it was.
      expect(queueSpots(layout)).toEqual(queue)
      expect(collectionSpots(layout)).toEqual(spots)
      // Both spawns are free.
      for (const spawn of CONFIG.store.spawns) {
        expect(isSolidTile(layout, spawn.x, spawn.y)).toBe(false)
      }
    }
  })

  it('turns the decorative desk end into a storage counter from 8 cans', () => {
    expect(start.stations.some((s) => s.id === 'front-desk-end')).toBe(true)
    const big = withShelfCapacity(start, 8)
    expect(big.stations.some((s) => s.id === 'front-desk-end')).toBe(false)
    expect(big.stations.find((s) => s.id === 'shelf-2')).toMatchObject({
      x: 8,
      y: 6,
      width: 4,
      facing: 'north',
      slots: 4,
    })
    // Shelf units already there keep their place in the station list.
    const index = start.stations.findIndex((s) => s.id === 'shelf-1')
    expect(big.stations.findIndex((s) => s.id === 'shelf-1')).toBe(index)
  })
})

describe('buying shelf upgrades', () => {
  it('adds them in order, once each, and takes later ones out with an earlier one', () => {
    const start = resultsReady()
    expect(upgrade(start, 1)).toEqual({ ok: false, reason: 'Shelf upgrades are bought in order.' })
    const one = mustUpgrade(start, 0)
    // Adding clears the ready marks, as any cart change.
    expect(one.day.ready).toEqual([])
    expect(one.day.cart).toEqual([{ product: 'shelf', pack: 0, count: 1 }])
    expect(upgrade(one, 0)).toEqual({ ok: false, reason: 'That upgrade is in the cart.' })
    expect(upgrade(one, 0, 2).ok).toBe(false)
    const three = mustUpgrade(one, 1, 2)
    expect(three.day.cart.map((l) => l.pack)).toEqual([0, 1, 2])
    // Taking the 8-can shelf out takes the 16-can one too.
    const back = upgrade(three, 1, -1)
    expect(back.ok && back.value.day.cart).toEqual([{ product: 'shelf', pack: 0, count: 1 }])
  })

  it('refuses one already owned, and one the cash can’t cover', () => {
    const owned = { ...resultsReady(), layout: withShelfCapacity(createGame(5).layout, 8) }
    expect(upgrade(owned, 0)).toEqual({ ok: false, reason: 'The shelf already has that upgrade.' })
    expect(upgrade(owned, 3)).toEqual({ ok: false, reason: 'Shelf upgrades are bought in order.' })
    expect(mustUpgrade(owned, 2).day.cart).toEqual([{ product: 'shelf', pack: 2, count: 1 }])
    expect(upgrade(resultsReady(FOUR.cost - 1), 0)).toEqual({
      ok: false,
      reason: 'Not enough cash.',
    })
  })

  it('charges storage once and builds the bigger shelf when the host confirms', () => {
    const cart = mustUpgrade(resultsReady(2000), 0, 1)
    const next = mustConfirm(cart)
    expect(next.day).toMatchObject({ number: 2, phase: 'beforeOpening', cart: [] })
    expect(next.cash).toBe(2000 - FOUR.cost - EIGHT.cost)
    expect(next.stats.spentOnStorage).toBe(FOUR.cost + EIGHT.cost)
    expect(next.day.stats.spentOnStorage).toBe(FOUR.cost + EIGHT.cost)
    expect(shelfCapacity(next.layout)).toBe(8)
    // Buying is not a cost of the day's trading.
    expect(next.stats.waste).toBe(0)
    // Nothing more happens on a second confirm: the next day waits for its own marks.
    expect(confirmDay(next, NO_ARRIVALS).ok).toBe(false)
    expect(next.cash).toBe(2000 - FOUR.cost - EIGHT.cost)
  })

  it('builds the bigger shelf with paint already on it, the upgrades added by both players', () => {
    const base = resultsReady(2000)
    const withCans: GameState = {
      ...base,
      cans: [
        finished('can-1', { kind: 'slot', stationId: 'shelf-1', slot: 0 }, 'WHT-01'),
        finished('can-2', { kind: 'slot', stationId: 'shelf-1', slot: 1 }),
      ],
      nextCanId: 3,
    }
    const one = upgrade(withCans, 0, 1, 'p1')
    if (!one.ok) throw new Error(one.reason)
    const two = upgrade(one.value, 1, 1, 'p2')
    if (!two.ok) throw new Error(two.reason)
    const next = mustConfirm(two.value)
    expect(next.cash).toBe(2000 - FOUR.cost - EIGHT.cost)
    expect(shelfCapacity(next.layout)).toBe(8)
    expect(next.cans.map((c) => c.location)).toEqual([
      { kind: 'slot', stationId: 'shelf-1', slot: 0 },
      { kind: 'slot', stationId: 'shelf-1', slot: 1 },
    ])
  })

  it('builds before opening too, moving a player standing where a new shelf goes', () => {
    const base = createGame(5, NO_ARRIVALS)
    const onShelf3 = { x: center(1), y: center(3) }
    const before = {
      ...base,
      cash: 5000,
      layout: withShelfCapacity(base.layout, 8),
      players: base.players.map((p) => (p.id === 'p1' ? { ...p, ...onShelf3 } : p)),
    }
    const next = mustConfirm(mustUpgrade(before, 2))
    expect(shelfCapacity(next.layout)).toBe(16)
    expect(isSolidTile(next.layout, 1, 3)).toBe(true)
    const p1 = next.players.find((p) => p.id === 'p1')!
    expect(isSolidTile(next.layout, Math.floor(p1.x / SCALE), Math.floor(p1.y / SCALE))).toBe(false)
    expect(Math.abs(p1.x - onShelf3.x) + Math.abs(p1.y - onShelf3.y)).toBe(SCALE)
  })

  it("lets the next day's review keep as many cans as the new shelf holds", () => {
    const next = mustConfirm(mustUpgrade(resultsReady(), 0))
    const cans = [0, 1, 2, 3].map((i) => finished(`can-${i + 1}`, shelf('front-counter', i)))
    expect(reviewProblem({ cans, layout: next.layout }, [])).toBeNull()
    expect(
      reviewProblem({ cans: [...cans, finished('can-9', HELD)], layout: next.layout }, [])
    ).toBe('The shelf holds 4 cans: throw 1 more away.')
  })

  it('shows the upgrades in the shop', () => {
    const state = mustUpgrade(resultsReady(), 0)
    const shop = selectPlayerHud(state, 'p1').day.shop!
    expect(shop.shelfCapacity).toBe(2)
    expect(shop.projectedShelfCapacity).toBe(4)
    expect(shop.total).toBe(FOUR.cost)
    const [, , sixteen, twentyFour] = CONFIG.storageUpgrades
    expect(shop.upgrades.map((u) => [u.capacity, u.cost, u.owned, u.inCart, u.addProblem])).toEqual(
      [
        [4, FOUR.cost, false, true, 'That upgrade is in the cart.'],
        [8, EIGHT.cost, false, false, null],
        [16, sixteen.cost, false, false, 'Shelf upgrades are bought in order.'],
        [24, twentyFour.cost, false, false, 'Shelf upgrades are bought in order.'],
      ]
    )
  })
})

describe('paint kept on the shelf for new orders', () => {
  it('matches a stored can of exactly the recipe and sheen to a new order', () => {
    const state = shop(
      [
        finished('can-1', shelf('shelf-1', 0), 'BLU-02', 'semiGloss'),
        finished('can-2', shelf('shelf-1', 1), 'BLU-02', 'matte'),
      ],
      [order(1, [item('BLU-02', 'matte')])]
    )
    expect(storedPaintMatches(state)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-2' }])
    const ticket = selectPlayerHud(refreshOrderStatuses(state), 'p1').tickets[0]
    expect(ticket.items[0]).toMatchObject({ onShelf: true, status: 'inProgress' })
    // The shelved can's tag names the order; the other one only its code and sheen.
    expect(canTags(state).map((t) => [t.canId, t.text, t.forOrder])).toEqual([
      ['can-1', 'BLU-02 SG ★', null],
      ['can-2', 'BLU-02 M ★', 1],
    ])
  })

  it('prefers stored paint to a newer can on its way, and gives one can to one order', () => {
    const state = shop(
      [
        testCan('can-1', shelf('front-counter', 0), {
          sheen: 'matte',
          ounces: toOunces({ white: 1 }),
          state: 'mixing',
        }),
        finished('can-5', shelf('shelf-1', 1)),
      ],
      [order(1, [item('BLU-02')]), order(2, [item('BLU-02')])]
    )
    // Order 1 gets the stored can; order 2 the newer can on its way.
    expect(storedPaintMatches(state)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-5' }])
    const tickets = selectPlayerHud(refreshOrderStatuses(state), 'p1').tickets
    expect(tickets.map((t) => [t.items[0].status, t.items[0].onShelf])).toEqual([
      ['inProgress', true],
      ['inProgress', false],
    ])
  })

  it('keeps a shelf can with its order when an older can of the same paint finishes', () => {
    // #1 and #2 both want BLU-02 Matte: #1 has the shelf can, #2 the can still shaking.
    const shaking = { ...finished('can-1', shelf('shaker-1', 0)), state: 'shaking' as const }
    const before = shop(
      [shaking, finished('can-5', shelf('shelf-1', 1))],
      [order(1, [item('BLU-02')]), order(2, [item('BLU-02')])]
    )
    expect(storedPaintMatches(before)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-5' }])
    // The older can finishes: #1 keeps the shelf can (its tag doesn't jump to #2).
    const after: GameState = {
      ...before,
      cans: before.cans.map((c) => (c.id === 'can-1' ? { ...c, state: 'finished' } : c)),
    }
    expect(storedPaintMatches(after)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-5' }])
  })

  it("doesn't count unfinished, custom or off-shelf paint as stored", () => {
    const orders = [order(1, [item('BLU-02')])]
    const sealed = testCan('can-1', shelf('shelf-1', 0), {
      ...finishedCanContents('BLU-02', 'matte'),
      state: 'sealed',
    })
    expect(storedPaintMatches(shop([sealed], orders))).toEqual([])
    expect(
      storedPaintMatches(shop([finished('can-1', shelf('front-counter', 0))], orders))
    ).toEqual([])
    expect(storedPaintMatches(shop([finished('can-1', shelf('shelf-1', 0))], []))).toEqual([])
  })

  it("never takes a station's focus from its own working spot, at any capacity", () => {
    const carried = testCan('can-1', HELD, { sheen: 'matte', ounces: toOunces({}), state: 'empty' })
    for (const capacity of shelfCapacities()) {
      const base = shop([])
      const layout = withShelfCapacity(base.layout, capacity, CONFIG)
      for (const station of layout.stations) {
        if (station.type === 'shelf' || station.facing !== 'south') continue
        for (let x = station.x; x < station.x + station.width; x++) {
          const at = {
            x: center(x),
            y: center(station.y + station.height),
            facingX: 0 as const,
            facingY: -1 as const,
          }
          for (const cans of [[], [carried]]) {
            const state: GameState = {
              ...base,
              layout,
              cans,
              players: base.players.map((p) => (p.id === 'p1' ? { ...p, ...at } : p)),
            }
            const focus = findFocus(state, 'p1', NO_ARRIVALS)
            expect(
              focus?.stationId.startsWith('shelf') ?? false,
              `${capacity} ${station.id} ${x} ${cans.length} ${JSON.stringify(focus)}`
            ).toBe(false)
          }
        }
      }
    }
  })

  it('names the shelved can in focus in full: code, name and sheen, and its order', () => {
    const state = shop(
      [finished('can-1', shelf('shelf-1', 0), 'BLU-02', 'semiGloss')],
      [order(3, [item('BLU-02', 'semiGloss')])],
      AT_SHELF_0
    )
    const focus = findFocus(state, 'p1', NO_ARRIVALS)
    expect(focus).toEqual({ stationId: 'shelf-1', slot: 0, action: 'pickUp' })
    expect(shelfCard(state, focus)).toMatchObject({
      canId: 'can-1',
      title: 'BLU-02 Sky Blue',
      detail: 'Semi-Gloss',
      forOrder: 3,
    })
    expect(shelfCard(state, null)).toBeNull()
    // The HUD prompt names the paint and its customer too.
    const hudFocus = selectPlayerHud(state, 'p1').focus
    expect(hudFocus?.detail).toEqual({ orderNumber: 3, color: 'BLU-02', cans: 1 })
    expect(promptText('pickUp', 'shelf', hudFocus?.detail)).toBe(
      'Pick up Sky Blue from the shelf for customer #3'
    )
  })

  it('raises every other tag on a crowded shelf', () => {
    const base = shop([
      finished('can-1', shelf('shelf-1', 0)),
      finished('can-2', shelf('shelf-1', 1)),
    ])
    expect(canTags(base).map((t) => t.raised)).toEqual([false, false])
    const big = { ...base, layout: withShelfCapacity(base.layout, 4) }
    expect(canTags(big).map((t) => t.raised)).toEqual([false, true])
  })

  it('is picked up from the shelf and delivered as it is, paid once', () => {
    const start = shop(
      [finished('can-1', shelf('shelf-1', 0))],
      [order(1, [item('BLU-02')])],
      AT_SHELF_0
    )
    const taken = press(start)
    expect(taken.cans[0].location).toEqual(HELD)
    expect(taken.cans[0].state).toBe('finished')
    // The order is still matched to the can, now in hand.
    expect(storedPaintMatches(taken)).toEqual([])
    expect(taken.orders[0].items[0].status).toBe('inProgress')
    const atCustomer = {
      ...taken,
      players: taken.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_CUSTOMER_1 } : p)),
    }
    expect(findFocus(atCustomer, 'p1', NO_ARRIVALS)?.action).toBe('deliver')
    const paid = press(atCustomer)
    const price = 26
    expect(paid.cans).toEqual([])
    expect(paid.orders).toEqual([])
    expect(paid.stats.cansSold).toBe(1)
    expect(paid.stats.sales).toBe(price)
    expect(paid.stats.materialCost).toBe(finishedCanContents('BLU-02', 'matte').cost)
    expect(paid.cash).toBeGreaterThan(start.cash + price - 1)
    // Pressing again sells nothing more.
    expect(press(paid).stats.sales).toBe(price)
  })
})

describe('throwing shelved paint away', () => {
  it('records its material cost as waste and refunds nothing', () => {
    const start = shop([finished('can-1', shelf('shelf-1', 0))], [], AT_SHELF_0)
    const held = press(start)
    const atBin = {
      ...held,
      players: held.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_BIN } : p)),
    }
    const armed = press(atBin)
    expect(armed.cans).toHaveLength(1)
    const thrown = press(armed)
    const cost = finishedCanContents('BLU-02', 'matte').cost
    expect(thrown.cans).toEqual([])
    expect(thrown.cash).toBe(start.cash)
    expect(thrown.stats.waste).toBe(cost)
    expect(thrown.day.stats.waste).toBe(cost)
    // The slot is free again.
    expect(findFocus({ ...thrown, players: start.players }, 'p1', NO_ARRIVALS)).toBeNull()
  })
})

describe('storage across days and saves', () => {
  const lobby = () => {
    const base = createLobby('Rosa')
    return {
      ...base,
      players: [
        { ...base.players[0], name: 'Rosa', apron: 'teal' as const },
        { ...base.players[0], id: 'p2' as const, name: 'Theo', apron: 'orange' as const },
      ],
    }
  }

  it('keeps an upgraded shelf and its cans through the next days', () => {
    let state = mustConfirm(mustUpgrade(resultsReady(), 0, 1, 2))
    state = { ...state, cans: [finished('can-1', shelf('shelf-3', 3))], nextCanId: 2 }
    // Day 2 opens, then straight to its results and the next day.
    state = { ...state, day: { ...state.day, phase: 'results', ticksLeft: null, discard: [] } }
    state = mustConfirm(state)
    expect(state.day.number).toBe(3)
    expect(shelfCapacity(state.layout)).toBe(16)
    expect(state.cans.map((c) => c.location)).toEqual([shelf('shelf-3', 3)])
  })

  it('saves the capacity and puts the cans back on the upgraded shelf on load', async () => {
    const base = createGame(5, NO_ARRIVALS)
    const game: GameState = {
      ...base,
      layout: withShelfCapacity(base.layout, 24),
      cans: [
        finished('can-1', shelf('shelf-6', 1), 'WHT-01', 'semiGloss'),
        finished('can-2', shelf('shelf-2', 7)),
      ],
      nextCanId: 3,
    }
    const campaign = captureCampaign(game, lobby())!
    expect(campaign.shelfCapacity).toBe(24)
    const save = { ...sampleSave(), campaign }
    const decoded = await decodeSaveCode(await encodeSaveCode(save))
    expect(decoded.ok && decoded.save.campaign.shelfCapacity).toBe(24)
    if (!decoded.ok) return
    const loaded = createGameFromCampaign(9, decoded.save.campaign, NO_ARRIVALS)
    expect(shelfCapacity(loaded.layout)).toBe(24)
    expect(loaded.cans.map((c) => [c.location, c.sheen])).toEqual([
      [shelf('shelf-6', 1), 'semiGloss'],
      [shelf('shelf-2', 7), 'matte'],
    ])
    expect(loaded.stats.waste).toBe(0)
  })

  it('loads a save with the starting shelf as it was', () => {
    const loaded = createGameFromCampaign(9, sampleSave().campaign, NO_ARRIVALS)
    expect(loaded.layout).toEqual(createGame(9, NO_ARRIVALS).layout)
  })
})
