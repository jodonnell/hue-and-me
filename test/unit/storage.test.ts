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
  shelfCapacity,
  shelfSlots,
  storedPaintMatches,
  tick,
  tileAt,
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
  builtShelves,
  cartTotal,
  hasUpperTier,
  hasValidShelves,
  interactionPoint,
  isOnShelf,
  maxShelfPurchases,
  shelfPack,
  shelfPurchasePrice,
  shelfPurchasesOwned,
  slotPlace,
  startingShelves,
  withShelfPurchase,
  withShelves,
  type ShelfPurchase,
} from '@/src/sim'
import { fullShelves, shelfStages } from './shelfHelpers'
import { toOunces } from '@/src/sim/paint'
import { openDay, testCan } from './simHelpers'
import { sampleSave } from './saveHelpers'

/** The first prices of an upgrade, a warehouse shelf and a front shelf. */
const { upgrade: UPGRADE, warehouse: WAREHOUSE, front: FRONT } = CONFIG.storage.prices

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
  return { color, sheen, amount: 800, status: 'toDo' }
}

function order(number: number, items: OrderItem[]): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items,
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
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

/** The package the next shelf purchase of this kind goes in the cart as. */
function nextPack(state: GameState, purchase: ShelfPurchase): number {
  const inCart = state.day.cart.filter((l) => l.product === 'shelf').length
  return shelfPack(purchase, shelfPurchasesOwned(state.layout) + inCart)
}

/** Adds these shelf purchases to the cart, in order (by `player`). */
function buy(state: GameState, purchases: ShelfPurchase[], player: PlayerId = 'p1'): GameState {
  let s = state
  for (const purchase of purchases) {
    const changed = upgrade(s, nextPack(s, purchase), 1, player)
    if (!changed.ok) throw new Error(changed.reason)
    s = changed.value
  }
  return s
}

/** Shelf purchases owned: the layout with them built (shop prices as if bought one by one). */
function owning(state: GameState, purchases: ShelfPurchase[]): GameState {
  let shelves = builtShelves(state.layout)
  for (const purchase of purchases) {
    const next = withShelfPurchase(shelves, purchase)
    if (!next.ok) throw new Error(next.reason)
    shelves = next.value
  }
  return { ...state, layout: withShelves(state.layout, shelves) }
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

describe('the shelf units', () => {
  const start = createGame(1).layout

  it('starts with one shelf of two slots, and every purchase adds two', () => {
    expect(shelfCapacity(start)).toBe(2)
    expect(builtShelves(start)).toEqual([{ id: 'shelf-1', slots: 2 }])
    const stages = shelfStages()
    // The starting shelf's upgrade, five front shelves, two warehouse shelves and their upgrades.
    expect(stages).toHaveLength(maxShelfPurchases() + 1)
    expect(maxShelfPurchases()).toBe(15)
    for (const [i, stage] of stages.entries()) {
      const layout = withShelves(start, stage)
      expect(shelfCapacity(layout), `${i}`).toBe(2 + 2 * i)
      expect(shelfSlots(layout)).toHaveLength(2 + 2 * i)
      expect(shelfPurchasesOwned(layout), `${i}`).toBe(i)
      expect(hasValidShelves(layout)).toBe(true)
    }
    expect(withShelves(start, startingShelves())).toBe(start)
  })

  it('never blocks a walkway, working spot, the queue, collection spots or a door', () => {
    const queue = queueSpots(start)
    const spots = collectionSpots(start)
    for (const [i, stage] of shelfStages().entries()) {
      const layout = withShelves(start, stage)
      const open = walkable(layout)
      // Every shelf stands on employee floor, front ones in the store, the others in the warehouse.
      for (const station of layout.stations.filter((s) => s.type === 'shelf')) {
        const unit = CONFIG.storage.shelves.find((u) => u.id === station.id)!
        for (const t of footprintTiles(station)) {
          expect(tileAt(layout, t.x, t.y)?.zone, `${station.id} ${i}`).toBe('employee')
          expect(tileAt(layout, t.x, t.y)?.area).toBe('none')
          expect(t.x < 13, station.id).toBe(unit.place === 'front')
        }
      }
      // Every station's working spots can be reached (shelves included).
      for (const station of layout.stations) {
        for (const t of interactionTiles(station)) {
          expect(open.has(`${t.x},${t.y}`), `${station.id} at ${i}`).toBe(true)
        }
      }
      // The employee opening, both warehouse door tiles, the open equipment area, the way past
      // the warehouse shelves and the tiles beside the bulk supply room's door stay clear.
      for (const key of ['12,5', '12,6', '10,1', '8,3', '10,4', '13,5', '13,6', '19,2', '19,3']) {
        expect(open.has(key), `${key} at ${i}`).toBe(true)
      }
      expect(queueSpots(layout)).toEqual(queue)
      expect(collectionSpots(layout)).toEqual(spots)
      for (const spawn of CONFIG.store.spawns) {
        expect(isSolidTile(layout, spawn.x, spawn.y)).toBe(false)
      }
    }
  })

  it('turns the decorative desk end into a storage counter with the first front shelf', () => {
    expect(start.stations.some((s) => s.id === 'front-desk-end')).toBe(true)
    const big = withShelves(start, [
      { id: 'shelf-1', slots: 2 },
      { id: 'shelf-2', slots: 2 },
    ])
    expect(big.stations.some((s) => s.id === 'front-desk-end')).toBe(false)
    expect(big.stations.find((s) => s.id === 'shelf-2')).toMatchObject({
      x: 8,
      y: 6,
      width: 4,
      facing: 'north',
      slots: 2,
    })
    // Shelf units already there keep their place in the station list.
    const index = start.stations.findIndex((s) => s.id === 'shelf-1')
    expect(big.stations.findIndex((s) => s.id === 'shelf-1')).toBe(index)
  })

  it('puts an upgraded shelf’s new slots on a second tier, each reached from its own spot', () => {
    const tall = withShelves(start, [{ id: 'shelf-1', slots: 4 }])
    const station = tall.stations.find((s) => s.id === 'shelf-1')!
    expect(hasUpperTier(station)).toBe(true)
    expect([0, 1, 2, 3].map((slot) => slotPlace(station, slot))).toEqual([
      { column: 0, columns: 2, tier: 0, reach: 0 },
      { column: 1, columns: 2, tier: 0, reach: 2 },
      { column: 0, columns: 2, tier: 1, reach: 1 },
      { column: 1, columns: 2, tier: 1, reach: 3 },
    ])
    // A one-tile shelf of 4: four spots along its front, all within its span.
    const small = withShelves(createGame(1).layout, [
      { id: 'shelf-1', slots: 2 },
      { id: 'shelf-2', slots: 2 },
      { id: 'shelf-3', slots: 2 },
      { id: 'shelf-4', slots: 2 },
      { id: 'shelf-5', slots: 4 },
    ])
    const five = small.stations.find((s) => s.id === 'shelf-5')!
    const points = [0, 1, 2, 3].map((slot) => interactionPoint(five, slot))
    expect(new Set(points.map((p) => p.x)).size).toBe(4)
    for (const p of points) {
      expect(p.x).toBeGreaterThan(five.x * SCALE)
      expect(p.x).toBeLessThan((five.x + 1) * SCALE)
      expect(p.y).toBe((five.y + 1) * SCALE)
    }
    // Standing in front of each spot focuses that slot (empty-handed, all four full).
    const state = shop(
      [0, 1, 2, 3].map((slot) => finished(`can-${slot}`, shelf('shelf-5', slot))),
      [],
      AWAY
    )
    for (const [slot, p] of points.entries()) {
      const at = { ...state, layout: small }
      const here = {
        ...at,
        players: at.players.map((pl) =>
          pl.id === 'p1'
            ? { ...pl, x: p.x, y: p.y + SCALE / 2, facingX: 0 as const, facingY: -1 as const }
            : pl
        ),
      }
      expect(findFocus(here, 'p1', NO_ARRIVALS), `${slot}`).toEqual({
        stationId: 'shelf-5',
        slot,
        action: 'pickUp',
      })
    }
  })
})

describe('buying shelves', () => {
  it('starts at $40 for an upgrade, $80 for a warehouse shelf, $120 for a front shelf', () => {
    expect([UPGRADE, WAREHOUSE, FRONT]).toEqual([40, 80, 120])
    expect(shelfPurchasePrice('upgrade', 0)).toBe(40)
    expect(shelfPurchasePrice('warehouse', 0)).toBe(80)
    expect(shelfPurchasePrice('front', 0)).toBe(120)
    const shop = selectPlayerHud(resultsReady(), 'p1').day.shop!
    expect(shop.shelves.map((s) => [s.purchase, s.price, s.owned, s.total, s.left])).toEqual([
      ['front', 120, 1, 6, 5],
      ['warehouse', 80, 0, 2, 2],
      ['upgrade', 40, 0, 1, 8],
    ])
  })

  it('makes every purchase dearer than the one before, at the same rate for all three', () => {
    for (const purchase of ['upgrade', 'warehouse', 'front'] as const) {
      const ladder = Array.from({ length: maxShelfPurchases() }, (_, i) =>
        shelfPurchasePrice(purchase, i)
      )
      for (let i = 1; i < ladder.length; i++) expect(ladder[i]).toBeGreaterThan(ladder[i - 1])
      expect(ladder.every((p) => p % CONFIG.storage.priceRounding === 0)).toBe(true)
    }
    // A warehouse shelf stays cheaper than a front one at the same point.
    expect(shelfPurchasePrice('upgrade', 1)).toBe(50)
    expect(shelfPurchasePrice('warehouse', 1)).toBe(95)
    expect(shelfPurchasePrice('front', 1)).toBe(145)
    // The shop's prices rise with each one in the cart and each one owned.
    const one = buy(resultsReady(), ['front'])
    const after = selectPlayerHud(one, 'p1').day.shop!
    expect(after.total).toBe(120)
    expect(after.shelves.map((s) => [s.price, s.inCart])).toEqual([
      [145, 1],
      [95, 0],
      [50, 0],
    ])
    const owned = selectPlayerHud(owning(resultsReady(), ['front', 'upgrade']), 'p1').day.shop!
    expect(owned.shelves.map((s) => s.price)).toEqual([
      shelfPurchasePrice('front', 2),
      shelfPurchasePrice('warehouse', 2),
      shelfPurchasePrice('upgrade', 2),
    ])
  })

  it('adds each purchase as its own line, numbered on, never out of turn', () => {
    const start = resultsReady()
    const two = buy(start, ['upgrade', 'warehouse'])
    // Adding clears the ready marks, as any cart change.
    expect(two.day.ready).toEqual([])
    expect(two.day.cart).toEqual([
      { product: 'shelf', pack: shelfPack('upgrade', 0), count: 1 },
      { product: 'shelf', pack: shelfPack('warehouse', 1), count: 1 },
    ])
    expect(cartTotal(two.day.cart)).toBe(40 + 95)
    // The same line again, a skipped place, a place already taken, or two at once: refused.
    expect(upgrade(two, shelfPack('upgrade', 0))).toEqual({
      ok: false,
      reason: 'Each shelf line is one purchase.',
    })
    expect(upgrade(two, shelfPack('front', 3)).ok).toBe(false)
    expect(upgrade(two, shelfPack('front', 1)).ok).toBe(false)
    expect(upgrade(start, shelfPack('front', 0), 2).ok).toBe(false)
    expect(upgrade(start, shelfPack('front', maxShelfPurchases())).ok).toBe(false)
  })

  it('moves later purchases up when one comes out, dropping any with nowhere to go', () => {
    const cart = buy(resultsReady(), ['front', 'upgrade', 'upgrade'])
    // Two upgrades: the starting shelf's, then the new front shelf's.
    expect(cartTotal(cart.day.cart)).toBe(120 + 50 + 60)
    const out = upgrade(cart, shelfPack('front', 0), -1)
    if (!out.ok) throw new Error(out.reason)
    // Without the new shelf only one upgrade has a shelf left; it's now the first purchase.
    expect(out.value.day.cart).toEqual([
      { product: 'shelf', pack: shelfPack('upgrade', 0), count: 1 },
    ])
    expect(cartTotal(out.value.day.cart)).toBe(40)
  })

  it('refuses past the last unit or upgrade, and what the cash can’t cover', () => {
    const fronts = owning(resultsReady(100_000), ['front', 'front', 'front', 'front', 'front'])
    expect(upgrade(fronts, nextPack(fronts, 'front'))).toEqual({
      ok: false,
      reason: 'Every front shelf is bought.',
    })
    const stores = owning(fronts, ['warehouse', 'warehouse'])
    expect(upgrade(stores, nextPack(stores, 'warehouse'))).toEqual({
      ok: false,
      reason: 'Every warehouse shelf is bought.',
    })
    expect(upgrade(resultsReady(), nextPack(resultsReady(), 'upgrade')).ok).toBe(true)
    const upgraded = owning(resultsReady(), ['upgrade'])
    expect(upgrade(upgraded, nextPack(upgraded, 'upgrade'))).toEqual({
      ok: false,
      reason: 'Buy a shelf first.',
    })
    // But a shelf bought earlier in the same cart can be upgraded.
    expect(buy(upgraded, ['warehouse', 'upgrade']).day.cart).toHaveLength(2)
    const shop = selectPlayerHud(stores, 'p1').day.shop!
    expect(shop.shelves.map((s) => s.left)).toEqual([0, 0, 8])
    expect(upgrade(resultsReady(39), nextPack(resultsReady(), 'upgrade'))).toEqual({
      ok: false,
      reason: 'Not enough cash.',
    })
  })

  it('sells upgrades until every unit is bought and upgraded, waiting for a shelf to upgrade', () => {
    const row = (state: GameState) => selectPlayerHud(state, 'p1').day.shop!.shelves[2]
    // The starting shelf at 4 slots: nothing to upgrade now, but shelves to buy.
    const upgraded = owning(resultsReady(), ['upgrade'])
    expect(row(upgraded)).toMatchObject({
      price: shelfPurchasePrice('upgrade', 1),
      left: maxShelfPurchases() - 1 - 7,
      addProblem: 'Buy a shelf first.',
    })
    // A shelf in the cart can be upgraded in the same cart.
    expect(row(buy(upgraded, ['front']))).toMatchObject({ addProblem: null })
    // Every unit bought and upgraded: all bought.
    const fronts: ShelfPurchase[] = ['front', 'front', 'front', 'front', 'front']
    const everything = owning(resultsReady(), [
      ...fronts,
      'warehouse',
      'warehouse',
      ...Array.from({ length: 8 }, () => 'upgrade' as const),
    ])
    expect(row(everything)).toMatchObject({ left: 0, inCart: 0 })
  })

  it('charges storage once and builds the shelves when the host confirms', () => {
    const cart = buy(resultsReady(2000), ['upgrade', 'warehouse', 'front'])
    const cost = 40 + 95 + 175
    expect(cartTotal(cart.day.cart)).toBe(cost)
    const next = mustConfirm(cart)
    expect(next.day).toMatchObject({ number: 2, phase: 'beforeOpening', cart: [] })
    expect(next.cash).toBe(2000 - cost)
    expect(next.stats.spentOnStorage).toBe(cost)
    expect(next.day.stats.spentOnStorage).toBe(cost)
    expect(builtShelves(next.layout)).toEqual([
      { id: 'shelf-1', slots: 4 },
      { id: 'shelf-2', slots: 2 },
      { id: 'warehouse-shelf-1', slots: 2 },
    ])
    expect(shelfCapacity(next.layout)).toBe(8)
    expect(next.layout.stations.find((s) => s.id === 'warehouse-shelf-1')).toMatchObject({
      x: 19,
      y: 5,
      facing: 'west',
    })
    // Buying is not a cost of the day's trading.
    expect(next.stats.waste).toBe(0)
    // Nothing more happens on a second confirm: the next day waits for its own marks.
    expect(confirmDay(next, NO_ARRIVALS).ok).toBe(false)
    expect(next.cash).toBe(2000 - cost)
  })

  it('upgrades a shelf with paint on it, the purchases added by both players', () => {
    const base = resultsReady(2000)
    const withCans: GameState = {
      ...base,
      cans: [
        finished('can-1', { kind: 'slot', stationId: 'shelf-1', slot: 0 }, 'WHT-01'),
        finished('can-2', { kind: 'slot', stationId: 'shelf-1', slot: 1 }),
      ],
      nextCanId: 3,
    }
    const two = buy(buy(withCans, ['front'], 'p1'), ['upgrade'], 'p2')
    const next = mustConfirm(two)
    expect(next.cash).toBe(2000 - 120 - 50)
    expect(shelfCapacity(next.layout)).toBe(6)
    expect(next.layout.stations.find((s) => s.id === 'shelf-1')?.slots).toBe(4)
    expect(next.cans.map((c) => c.location)).toEqual([
      { kind: 'slot', stationId: 'shelf-1', slot: 0 },
      { kind: 'slot', stationId: 'shelf-1', slot: 1 },
    ])
  })

  it('builds before opening too, moving a player standing where a new shelf goes', () => {
    const base = createGame(5, NO_ARRIVALS)
    const onShelf3 = { x: center(1), y: center(3) }
    const before = {
      ...owning({ ...base, cash: 5000 }, ['front']),
      players: base.players.map((p) => (p.id === 'p1' ? { ...p, ...onShelf3 } : p)),
    }
    const next = mustConfirm(buy(before, ['front']))
    expect(next.layout.stations.find((s) => s.id === 'shelf-3')?.slots).toBe(2)
    expect(isSolidTile(next.layout, 1, 3)).toBe(true)
    const p1 = next.players.find((p) => p.id === 'p1')!
    expect(isSolidTile(next.layout, Math.floor(p1.x / SCALE), Math.floor(p1.y / SCALE))).toBe(false)
    expect(Math.abs(p1.x - onShelf3.x) + Math.abs(p1.y - onShelf3.y)).toBe(SCALE)
  })

  it("lets the next day's review keep as many cans as the new shelf holds", () => {
    const next = mustConfirm(buy(resultsReady(), ['upgrade']))
    const cans = [0, 1, 2, 3].map((i) => finished(`can-${i + 1}`, shelf('front-counter', i)))
    expect(reviewProblem({ cans, layout: next.layout }, [])).toBeNull()
    expect(
      reviewProblem({ cans: [...cans, finished('can-9', HELD)], layout: next.layout }, [])
    ).toBe('The shelf holds 4 cans: throw 1 more away.')
  })

  it('shows the shelf now and once the cart is bought', () => {
    const shop = selectPlayerHud(buy(resultsReady(), ['upgrade']), 'p1').day.shop!
    expect(shop.shelfCapacity).toBe(2)
    expect(shop.projectedShelfCapacity).toBe(4)
    expect(shop.total).toBe(40)
    expect(shop.shelves[2]).toMatchObject({
      purchase: 'upgrade',
      inCart: 1,
      removePack: shelfPack('upgrade', 0),
      left: 7,
      addProblem: 'Buy a shelf first.',
    })
  })
})

describe('a warehouse shelf', () => {
  /** p1 in front of warehouse shelf 1 (worked from the west), facing it. */
  const AT_WAREHOUSE_SHELF = { x: center(18) + 300, y: center(5), facingX: 1, facingY: 0 } as const

  it('holds paint and gives it back like a front shelf, for an order that wants it', () => {
    const base = shop([], [order(1, [item('BLU-02')])], AT_WAREHOUSE_SHELF)
    const state = owning(base, ['warehouse'])
    const carried = { ...state, cans: [finished('can-1', HELD)], nextCanId: 2 }
    expect(findFocus(carried, 'p1', NO_ARRIVALS)).toMatchObject({
      stationId: 'warehouse-shelf-1',
      action: 'place',
    })
    const placed = press(carried)
    expect(placed.cans[0].location).toMatchObject({ kind: 'slot', stationId: 'warehouse-shelf-1' })
    expect(isOnShelf(placed.cans[0], placed.layout)).toBe(true)
    expect(storedPaintMatches(placed)).toEqual([{ orderNumber: 1, item: 0, canId: 'can-1' }])
    const taken = press(placed)
    expect(taken.cans[0].location).toEqual(HELD)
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
      ['can-1', '8 oz BLU-02 SG ★', null],
      ['can-2', '8 oz BLU-02 M ★', 1],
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

  it("never takes a station's focus from its own working spot, at any shelf size", () => {
    const carried = testCan('can-1', HELD, { sheen: 'matte', ounces: toOunces({}), state: 'empty' })
    for (const [capacity, stage] of shelfStages().entries()) {
      const base = shop([])
      const layout = withShelves(base.layout, stage, CONFIG)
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
      title: '8 oz BLU-02 Sky Blue',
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

  it('raises every other tag on a crowded shelf, only on the upper tier of a tall one', () => {
    const base = shop([
      finished('can-1', shelf('shelf-1', 0)),
      finished('can-2', shelf('shelf-1', 1)),
    ])
    expect(canTags(base).map((t) => t.raised)).toEqual([false, false])
    const small = withShelves(base.layout, [
      { id: 'shelf-1', slots: 2 },
      { id: 'shelf-2', slots: 2 },
      { id: 'shelf-3', slots: 2 },
      { id: 'shelf-4', slots: 2 },
      { id: 'shelf-5', slots: 4 },
    ])
    const cans = [0, 1, 2, 3].map((slot) => finished(`can-${slot}`, shelf('shelf-5', slot)))
    expect(canTags({ ...base, layout: small, cans }).map((t) => t.raised)).toEqual([
      false,
      false,
      false,
      true,
    ])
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
    let state = mustConfirm(
      buy(resultsReady(), ['front', 'front', 'upgrade', 'upgrade', 'upgrade'])
    )
    state = { ...state, cans: [finished('can-1', shelf('shelf-3', 3))], nextCanId: 2 }
    // Day 2 opens, then straight to its results and the next day.
    state = { ...state, day: { ...state.day, phase: 'results', ticksLeft: null, discard: [] } }
    state = mustConfirm(state)
    expect(state.day.number).toBe(3)
    expect(shelfCapacity(state.layout)).toBe(12)
    expect(state.cans.map((c) => c.location)).toEqual([shelf('shelf-3', 3)])
  })

  it('saves the shelves and puts the cans back on them on load', async () => {
    const base = createGame(5, NO_ARRIVALS)
    const shelves = [...fullShelves().slice(0, 7), { id: 'warehouse-shelf-2', slots: 2 }]
    const game: GameState = {
      ...base,
      layout: withShelves(base.layout, shelves),
      cans: [
        finished('can-1', shelf('shelf-6', 3), 'WHT-01', 'semiGloss'),
        finished('can-2', shelf('warehouse-shelf-1', 2)),
      ],
      nextCanId: 3,
    }
    const campaign = captureCampaign(game, lobby())!
    expect(campaign.shelves).toEqual(shelves)
    const save = { ...sampleSave(), campaign }
    const decoded = await decodeSaveCode(await encodeSaveCode(save))
    expect(decoded.ok && decoded.save.campaign.shelves).toEqual(shelves)
    if (!decoded.ok) return
    const loaded = createGameFromCampaign(9, decoded.save.campaign, NO_ARRIVALS)
    expect(shelfCapacity(loaded.layout)).toBe(30)
    expect(loaded.cans.map((c) => [c.location, c.sheen])).toEqual([
      [shelf('shelf-6', 3), 'semiGloss'],
      [shelf('warehouse-shelf-1', 2), 'matte'],
    ])
    expect(loaded.stats.waste).toBe(0)
  })

  it('loads a save with the starting shelf as it was', () => {
    const loaded = createGameFromCampaign(9, sampleSave().campaign, NO_ARRIVALS)
    expect(loaded.layout).toEqual(createGame(9, NO_ARRIVALS).layout)
  })
})
