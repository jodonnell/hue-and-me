import { describe, expect, it } from 'vitest'
import { parseSave } from '@/src/save'
import { selectDayHud, selectPlayerHud } from '@/src/session'
import {
  CONFIG,
  MACHINE_KINDS,
  TILE_LEGEND,
  addLobbyPlayer,
  campaignUnlocks,
  captureCampaign,
  changeCart,
  confirmDay,
  createGame,
  createGameFromCampaign,
  createLobbyAs,
  createStoreLayout,
  dayStep,
  defaultDiscards,
  equipmentTileCount,
  expansionRows,
  expansionsOwned,
  finishedCanContents,
  findFocus,
  interactionTiles,
  isCustomerTile,
  isSolidTile,
  maxLineCount,
  moveMachine,
  operatingProfit,
  placementProblem,
  reachProblem,
  setDayReady,
  spawnCustomer,
  stockCapacity,
  tick,
  tileAt,
  withExpansions,
  zeroStats,
  type GameState,
  type MachineKind,
  type Station,
  type StoreLayout,
  type StoreStats,
  type TilePoint,
} from '@/src/sim'
import { decodeLayout, decodeSnapshotState } from '@/src/net/gameCodec'
import { isPlainJson, openDay, testCan } from './simHelpers'
import { legacy, sampleSave } from './saveHelpers'

/*
 * 4.3: the warehouse and the expansions after it. Since 5.10 the warehouse is part of the store
 * from day 1 (the door behind the desk open onto it); the worktable and supply rack unlock after
 * four completed days and 18 cans sold. Each expansion after it is bought through the cart and
 * adds employee-only floor (players walk in, customers never do) with room for machines, and the
 * bulk storage raises the storage limits for supplies. Saves keep the expansions and the machines
 * placed in them.
 */

const ok = <T>(outcome: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.value
}

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const lobby = () => addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')
const totals = (patch: Partial<StoreStats> = {}): StoreStats => ({ ...zeroStats(), ...patch })
const EVERYTHING = campaignUnlocks(100, totals({ sales: 1e6, spentOnCans: 1e6, cansSold: 1000 }))
const DOOR = { x: 13, y: 5 }
/** 6.7: the warehouse door is two tiles wide, `DOOR` and the tile south of it. */
const DOOR_TILES: TilePoint[] = [DOOR, { x: DOOR.x, y: DOOR.y + 1 }]
const STORE_WIDTH = CONFIG.store.rows[0].length

/** Day `day`'s results with everything unlocked (or these unlocks) and plenty of cash. */
function atResults(day = 20, cash = 100_000, unlocks = EVERYTHING): GameState {
  const base = createGame(3)
  return {
    ...base,
    cash,
    unlocks,
    day: { ...base.day, number: day, phase: 'results', ticksLeft: null },
  }
}

function add(state: GameState, product: 'expansion' | 'machine', pack: number, delta = 1) {
  return changeCart(state, 'p1', { step: dayStep(state.day)!, product, pack, delta })
}

const machinePack = (kind: MachineKind) => MACHINE_KINDS.indexOf(kind)

function confirm(state: GameState): GameState {
  return ok(confirmDay(setDayReady(setDayReady(state, 'p1', true), 'p2', true)))
}

/**
 * The state with its first `count` expansions, those it doesn't have yet bought through the cart
 * (and the day confirmed). The warehouse comes with the store (5.10).
 */
function bought(count: number, state = atResults()): GameState {
  let next = state
  for (let i = expansionsOwned(state.layout); i < count; i++) next = ok(add(next, 'expansion', i))
  return confirm(next)
}

/** `state` in the starting store without its warehouse (how stores were before 5.10). */
function withoutWarehouse(state: GameState): GameState {
  return { ...state, layout: createStoreLayout(CONFIG.store) }
}

const EXTENSION = CONFIG.expansions[1]

/** Tiles players can walk to from `start` (4-neighbour, open floor only). */
function reachable(layout: StoreLayout, start: TilePoint): Set<string> {
  const seen = new Set([`${start.x},${start.y}`])
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    const t = queue[i]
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

function allTiles(layout: StoreLayout) {
  return layout.tiles.map((tile, i) => ({
    tile,
    x: i % layout.width,
    y: Math.floor(i / layout.width),
  }))
}

/** A layout's stations bought as machines (not the starting ones). */
function boughtMachines(layout: StoreLayout): Station[] {
  return layout.stations.filter(
    (s) => s.machine !== null && !CONFIG.store.stations.some((start) => start.id === s.id)
  )
}

describe('unlocking the warehouse and the expansions', () => {
  const at = (day: number, cansSold: number) =>
    campaignUnlocks(day, totals({ sales: 1e6, spentOnCans: 1e6, cansSold })).expansions

  it('has the warehouse from the start, and its machines after 4 days and 18 cans sold', () => {
    expect(at(1, 0)).toEqual(['warehouse'])
    expect(at(4, 1000)).toEqual(['warehouse'])
    expect(at(30, 17)).toEqual(['warehouse'])
    expect(expansionsOwned(createGame(1).layout)).toBe(1)
    // The worktable and supply rack for the shop.
    const day5 = campaignUnlocks(5, totals({ cansSold: 18 }))
    expect(day5.machines).toEqual(expect.arrayContaining(['worktable', 'supplyRack']))
    expect(campaignUnlocks(5, totals({ cansSold: 17 })).machines).not.toContain('worktable')
  })

  it('unlocks the later expansions on days 13, 16 and 18', () => {
    expect(at(12, 18)).toEqual(['warehouse'])
    expect(at(13, 18)).toEqual(['warehouse', 'warehouseExtension'])
    expect(at(16, 18)).toEqual(['warehouse', 'warehouseExtension', 'bulkSupplyRoom'])
    expect(at(18, 18)).toEqual(CONFIG.expansions.map((e) => e.id))
  })

  it('unlocks at the start of the day after the 18th can is sold', () => {
    const before = atResults(4, 2000, campaignUnlocks(4, totals()))
    const day5 = confirm({ ...before, stats: totals({ cansSold: 18, sales: 400 }) })
    expect(day5.day.number).toBe(5)
    expect(day5.unlocks.machines).toEqual(expect.arrayContaining(['worktable', 'supplyRack']))
    expect(day5.day.newUnlocks).toContain('storageMachines')
    const short = confirm({ ...before, stats: totals({ cansSold: 17, sales: 400 }) })
    expect(short.unlocks.machines).not.toContain('worktable')
    // The HUD lists the warehouse as owned, and the extension locked, with what it takes.
    const hud = selectDayHud(atResults(4, 2000, campaignUnlocks(4, totals())), 'p1')
    expect(hud.shop?.expansions[0]).toMatchObject({ id: 'warehouse', owned: true })
    expect(hud.shop?.expansions[1]).toMatchObject({
      id: 'warehouseExtension',
      cost: EXTENSION.cost,
      unlocked: false,
      owned: false,
      addProblem: 'Locked',
    })
  })
})

describe('buying expansions', () => {
  it('sells the extension at its price, charged once as equipment, kept out of operating profit', () => {
    const cash = EXTENSION.cost + 200
    const results = atResults(13, cash, campaignUnlocks(13, totals({ cansSold: 18 })))
    const carted = ok(add(results, 'expansion', 1))
    expect(carted.day.cart).toEqual([{ product: 'expansion', pack: 1, count: 1 }])
    expect(carted.cash).toBe(cash)
    const next = confirm(carted)
    expect(next.cash).toBe(200)
    expect(next.stats.spentOnEquipment).toBe(EXTENSION.cost)
    expect(next.day.stats.spentOnEquipment).toBe(EXTENSION.cost)
    expect(operatingProfit(next.day.stats)).toBe(0)
    expect(expansionsOwned(next.layout)).toBe(2)
    // Charged once: the next day runs without charging it again.
    const later = Array.from({ length: 40 }).reduce<GameState>((s) => tick(s, {}), next)
    expect(later.cash).toBe(200)
    expect(isPlainJson(next)).toBe(true)
  })

  it('refuses a locked expansion, too little cash, a second one, one out of order or owned', () => {
    const locked = atResults(12, 50_000, campaignUnlocks(12, totals({ cansSold: 18 })))
    expect(add(locked, 'expansion', 1)).toEqual({
      ok: false,
      reason: "The warehouse extension isn't unlocked yet.",
    })
    expect(add(atResults(20, EXTENSION.cost - 1), 'expansion', 1)).toEqual({
      ok: false,
      reason: 'Not enough cash.',
    })
    const results = atResults()
    // The warehouse comes with the store (5.10).
    expect(add(results, 'expansion', 0)).toEqual({
      ok: false,
      reason: 'The store already has that expansion.',
    })
    expect(add(results, 'expansion', 2)).toEqual({
      ok: false,
      reason: 'Expansions are bought in order.',
    })
    const carted = ok(add(results, 'expansion', 1))
    expect(add(carted, 'expansion', 1)).toEqual({
      ok: false,
      reason: 'That expansion is in the cart.',
    })
    // Two in one cart, in order, is fine; taking the first out takes the second out too.
    const both = ok(add(carted, 'expansion', 2))
    expect(ok(add(both, 'expansion', 1, -1)).day.cart).toEqual([])
    const owned = { ...results, layout: withExpansions(results.layout, 2) }
    expect(add(owned, 'expansion', 1)).toEqual({
      ok: false,
      reason: 'The store already has that expansion.',
    })
    expect(ok(add(owned, 'expansion', 2)).day.cart).toHaveLength(1)
  })

  it('builds every expansion in order, each adding walkable floor and room for machines', () => {
    let state = atResults()
    let floor = allTiles(state.layout).filter((t) => t.tile.kind === 'floor').length
    let equipment = allTiles(state.layout).filter((t) => t.tile.area === 'equipment').length
    expect(expansionsOwned(state.layout)).toBe(1)
    for (let i = 1; i < CONFIG.expansions.length; i++) {
      const results = {
        ...state,
        day: { ...state.day, phase: 'results' as const, ticksLeft: null },
      }
      state = confirm(ok(add(results, 'expansion', i)))
      expect(expansionsOwned(state.layout)).toBe(i + 1)
      const tiles = allTiles(state.layout)
      const nextFloor = tiles.filter((t) => t.tile.kind === 'floor').length
      const nextEquipment = tiles.filter((t) => t.tile.area === 'equipment').length
      expect(nextFloor, CONFIG.expansions[i].id).toBeGreaterThan(floor)
      expect(nextEquipment, CONFIG.expansions[i].id).toBeGreaterThan(equipment)
      floor = nextFloor
      equipment = nextEquipment
      // The expansion's own stations are built with it.
      for (const s of CONFIG.expansions[i].stations) {
        expect(state.layout.stations.some((t) => t.id === s.id)).toBe(true)
      }
    }
    expect(state.stats.spentOnEquipment).toBe(
      CONFIG.expansions.slice(1).reduce((sum, e) => sum + e.cost, 0)
    )
  })
})

describe('the store with its expansions', () => {
  for (let count = 0; count <= CONFIG.expansions.length; count++) {
    it(`with ${count} expansions: closed walls, everything reachable, nothing for customers`, () => {
      const rows = expansionRows(count)
      const stations = CONFIG.expansions.slice(0, count).flatMap((e) => e.stations)
      // A valid store definition: stations on floor, no overlaps.
      const parsed = createStoreLayout({
        rows,
        stations: [...CONFIG.store.stations, ...stations],
        spawns: CONFIG.store.spawns,
      })
      const layout = withExpansions(createStoreLayout(CONFIG.store), count)
      expect(layout.tiles).toEqual(parsed.tiles)
      expect(expansionsOwned(layout)).toBe(count)
      expect(layout.height).toBe(CONFIG.store.rows.length)
      // The store's own tiles keep their coordinates.
      for (const [y, row] of CONFIG.store.rows.entries()) {
        for (const [x, char] of [...row].entries()) {
          if (DOOR_TILES.some((d) => d.x === x && d.y === y)) continue
          expect(tileAt(layout, x, y)).toEqual(TILE_LEGEND[char])
        }
      }
      const tiles = allTiles(layout)
      // Walls all round: no floor next to the outside or off the grid.
      for (const { tile, x, y } of tiles) {
        if (tile.kind !== 'floor') continue
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const n = tileAt(layout, x + dx, y + dy)
          expect(n && n.kind !== 'void', `${x},${y}`).toBe(true)
        }
      }
      // Every floor tile players could stand on is reachable from spawn.
      const fromSpawn = reachable(layout, CONFIG.store.spawns[0])
      for (const { tile, x, y } of tiles) {
        if (tile.kind !== 'floor' || isSolidTile(layout, x, y)) continue
        expect(fromSpawn.has(`${x},${y}`), `${x},${y}`).toBe(true)
      }
      expect(reachProblem(layout)).toBeNull()
      // Customers never set foot east of the store.
      for (const { x, y } of tiles) {
        if (x >= STORE_WIDTH - 1) expect(isCustomerTile(layout, x, y), `${x},${y}`).toBe(false)
      }
      expect(decodeLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout)
    })
  }

  it('opens the locked warehouse door into the warehouse, from day 1', () => {
    const before = withoutWarehouse(atResults())
    expect(tileAt(before.layout, DOOR.x, DOOR.y)?.kind).toBe('warehouseDoor')
    expect(isSolidTile(before.layout, DOOR.x, DOOR.y)).toBe(true)
    expect(before.layout.width).toBe(STORE_WIDTH)
    const after = createGame(1)
    expect(tileAt(after.layout, DOOR.x, DOOR.y)).toEqual({
      kind: 'floor',
      zone: 'employee',
      area: 'doorway',
    })
    expect(after.layout.width).toBeGreaterThan(STORE_WIDTH)
    expect(allTiles(after.layout).some((t) => t.tile.kind === 'warehouseDoor')).toBe(false)
  })

  it('lets players walk through the door into the warehouse, never without it', () => {
    const walkEast = (state: GameState) => {
      let s: GameState = {
        ...state,
        day: openDay(1),
        players: state.players.map((p) =>
          p.id === 'p1' ? { ...p, x: center(DOOR.x - 1), y: center(DOOR.y) } : p
        ),
      }
      for (let i = 0; i < 40; i++) s = tick(s, { p1: { moveX: 1, moveY: 0 } })
      return s.players.find((p) => p.id === 'p1')!
    }
    expect(walkEast(withoutWarehouse(atResults())).x).toBeLessThan(DOOR.x * SCALE)
    const inside = walkEast(atResults())
    expect(inside.x).toBeGreaterThan((DOOR.x + 2) * SCALE)
    expect(Math.floor(inside.y / SCALE)).toBe(DOOR.y)
  })

  it('keeps customers on the shop floor while the store is busy', () => {
    const base = bought(CONFIG.expansions.length)
    let s: GameState = { ...base, customers: [], orders: [], day: openDay(7) }
    let seen = 0
    for (let i = 0; i < 20 * 120; i++) {
      // A customer every few seconds (the debug spawn), while there's room.
      if (i % 60 === 0) {
        const spawned = spawnCustomer(s)
        if (spawned.ok) s = spawned.value
      }
      s = tick(s, {})
      for (const c of s.customers) {
        seen++
        expect(Math.floor(c.x / SCALE)).toBeLessThan(STORE_WIDTH - 1)
        expect(tileAt(s.layout, c.tile.x, c.tile.y)?.zone).toBe('customer')
      }
    }
    expect(seen).toBeGreaterThan(0)
  })

  it('refuses anything that would block a doorway', () => {
    const layout = withExpansions(createStoreLayout(CONFIG.store), CONFIG.expansions.length)
    const blocker: Station = {
      id: 'blocker',
      type: 'counter',
      x: DOOR.x + 1,
      y: DOOR.y,
      width: 1,
      height: 2,
      facing: 'north',
      customerFacing: 'none',
      interactive: false,
      slots: 0,
      machine: null,
    }
    // Through the doorway is the only way to the warehouse's shelves (5.10), so that's the reason
    // given first.
    expect(reachProblem({ ...layout, stations: [...layout.stations, blocker] })).toBe(
      'It would block the way to the can case shelf.'
    )
  })
})

describe('machines in the warehouse', () => {
  it('builds machines there once the area behind the desk is full, and they can be moved in', () => {
    let state = atResults()
    for (let i = 0; i < 5; i++) state = ok(add(state, 'machine', machinePack('shaker')))
    const next = confirm(state)
    const machines = boughtMachines(next.layout)
    expect(machines).toHaveLength(5)
    // Four behind the desk, the fifth in the warehouse.
    expect(machines.filter((m) => m.x > DOOR.x)).toHaveLength(1)
    // Between days, one behind the desk is moved into the warehouse.
    const results = { ...next, day: { ...next.day, phase: 'results' as const, ticksLeft: null } }
    const step = dayStep(results.day)!
    const moved = ok(
      moveMachine(results, 'p2', { step, stationId: machines[0].id, x: 16, y: 4, facing: 'south' })
    )
    expect(moved.layout.stations.find((s) => s.id === machines[0].id)).toMatchObject({
      x: 16,
      y: 4,
      facing: 'south',
    })
    // Not onto (or beside) a doorway or onto the warehouse's shelves; 6.8: plain staff floor is
    // fine.
    for (const [x, y, problem] of [
      [14, 5, 'It would block a doorway.'],
      [13, 5, 'It would block a doorway.'],
      [14, 1, 'Something is already there.'],
      [17, 6, null],
    ] as const) {
      const station = { ...machines[1], x, y }
      const others = {
        ...results.layout,
        stations: results.layout.stations.filter((s) => s.id !== machines[1].id),
      }
      expect(placementProblem(others, station), `${x},${y}`).toBe(problem)
    }
  })

  it('caps machines in a cart by the room the cart makes', () => {
    const tiles = (count: number) =>
      expansionRows(count).reduce(
        (sum, row) => sum + [...row].filter((c) => TILE_LEGEND[c]?.area === 'equipment').length,
        0
      )
    expect(equipmentTileCount()).toBe(tiles(CONFIG.expansions.length))
    expect(maxLineCount('machine')).toBe(equipmentTileCount())
    let state = atResults()
    let refused = null
    for (let i = 0; i < 60 && !refused; i++) {
      const next = add(state, 'machine', machinePack('shaker'))
      if (next.ok) state = next.value
      else refused = next.reason
    }
    expect(refused).toBe('No room for another machine.')
  })

  it('keeps doorways clear and the warehouse shelves’ working spots free', () => {
    const layout = withExpansions(createStoreLayout(CONFIG.store), 1)
    const rack = (x: number, y: number, facing: Station['facing']): Station => ({
      id: 'supply-rack-9',
      type: 'supplyRack',
      x,
      y,
      width: 1,
      height: 1,
      facing,
      customerFacing: 'none',
      interactive: true,
      slots: 0,
      machine: 'supplyRack',
    })
    // Next to the doorway (13,5), inside the warehouse: refused even though it's equipment floor
    // in a bigger store.
    const doorway = { ...layout, tiles: [...layout.tiles] }
    doorway.tiles[5 * layout.width + 14] = { kind: 'floor', zone: 'employee', area: 'equipment' }
    expect(placementProblem(doorway, rack(14, 5, 'east'))).toBe('It would block a doorway.')
    // Not worked from the floor in front of the warehouse shelves (5.10: they're worked from it).
    expect(placementProblem(layout, rack(15, 3, 'north'))).toBe(
      "That's where the can case shelf is worked from."
    )
    expect(placementProblem(layout, rack(15, 3, 'west'))).toBeNull()
  })

  it('sells the worktable and supply rack only with the warehouse', () => {
    const results = withoutWarehouse(atResults())
    for (const kind of ['worktable', 'supplyRack'] as const) {
      expect(add(results, 'machine', machinePack(kind))).toEqual({
        ok: false,
        reason: `The ${CONFIG.machines[kind].name.toLowerCase()} needs the warehouse.`,
      })
    }
    const carted = ok(add(ok(add(atResults(), 'machine', 7)), 'machine', 8))
    const next = confirm(carted)
    const kinds = boughtMachines(next.layout).map((s) => s.machine)
    expect(kinds).toEqual(['worktable', 'supplyRack'])
    expect(next.cash).toBe(100_000 - CONFIG.equipment.worktable - CONFIG.equipment.supplyRack)
  })

  it('a worktable holds two cans, and completed paint on it must still fit on the shelf', () => {
    const next = confirm(ok(add(atResults(), 'machine', 7)))
    const table = boughtMachines(next.layout).find((s) => s.machine === 'worktable')!
    expect(table.slots).toBe(2)
    const [spot] = interactionTiles(table)
    let s: GameState = {
      ...next,
      day: openDay(2),
      cans: [testCan('can-1', { kind: 'player', playerId: 'p1' })],
      nextCanId: 2,
      players: next.players.map((p) =>
        p.id === 'p1' ? { ...p, x: center(spot.x), y: center(spot.y) } : p
      ),
    }
    expect(findFocus(s, 'p1')).toMatchObject({ stationId: table.id, action: 'place' })
    s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } })
    expect(s.cans[0].location).toMatchObject({ kind: 'slot', stationId: table.id })
    expect(findFocus(s, 'p1')).toMatchObject({ stationId: table.id, action: 'pickUp' })
    // At night, finished paint on it counts against the shelf (two slots, both full).
    const finished = (id: string, location: GameState['cans'][number]['location']) =>
      testCan(id, location, finishedCanContents('BLU-02', 'matte'))
    const night: GameState = {
      ...next,
      cans: [
        finished('can-1', { kind: 'slot', stationId: 'shelf-1', slot: 0 }),
        finished('can-2', { kind: 'slot', stationId: 'shelf-1', slot: 1 }),
        finished('can-3', { kind: 'slot', stationId: table.id, slot: 0 }),
      ],
    }
    expect(defaultDiscards(night)).toEqual(['can-3'])
  })
})

describe('taking an expansion out of the cart', () => {
  it('takes out what needed it: supplies beyond the room left', () => {
    const base = atResults()
    const results = {
      ...base,
      layout: withExpansions(base.layout, 2),
      stock: { ...base.stock, emptyCans: 38 },
    }
    const step = dayStep(results.day)!
    const fiveCans = { step, product: 'emptyCans' as const, pack: 0, delta: 5 }
    let state = ok(add(results, 'expansion', 2))
    state = ok(changeCart(state, 'p1', fiveCans))
    state = ok(add(state, 'machine', machinePack('shaker')))
    expect(state.day.cart).toHaveLength(3)
    const removed = ok(add(state, 'expansion', 2, -1))
    // Without the bulk supply room, of the 5 cans only 2 fit in 40 with 38 in the warehouse; the
    // shaker stays.
    expect(removed.day.cart).toEqual([
      { product: 'emptyCans', pack: 0, count: 2 },
      { product: 'machine', pack: machinePack('shaker'), count: 1 },
    ])
    // What's left can be bought.
    expect(confirm(removed).stock.emptyCans).toBe(40)
  })

  it('keeps supplies that still fit, and trims a supply rack’s extra room', () => {
    const owned = { ...atResults(), layout: withExpansions(atResults().layout, 1) }
    const step = dayStep(owned.day)!
    let state = ok(add(owned, 'machine', machinePack('supplyRack')))
    // 40 cans of room with the warehouse, 50 with the rack: 45 in all.
    state = { ...state, stock: { ...state.stock, emptyCans: 40 } }
    state = ok(changeCart(state, 'p1', { step, product: 'emptyCans', pack: 0, delta: 5 }))
    const removed = ok(add(state, 'machine', machinePack('supplyRack'), -1))
    expect(removed.day.cart).toEqual([])
  })
})

describe('storage in the warehouse', () => {
  it('raises the limits for supplies: the bulk storage, then each supply rack', () => {
    const base = CONFIG.stockCapacity
    expect(stockCapacity(withoutWarehouse(atResults()))).toEqual(base)
    // The store has the warehouse's room from day 1 (5.10).
    const warehouse = atResults()
    const extra = CONFIG.expansions[0].capacity
    expect(stockCapacity(warehouse)).toEqual({
      emptyCans: base.emptyCans + extra.emptyCans,
      resinOunces: base.resinOunces + extra.resinOunces,
      powderScoops: base.powderScoops + extra.powderScoops,
      ouncesPerIngredient: base.ouncesPerIngredient + extra.ouncesPerIngredient,
    })
    expect(stockCapacity(warehouse)).toEqual({
      emptyCans: 40,
      resinOunces: 128,
      powderScoops: 120,
      ouncesPerIngredient: 256,
    })
    const rack = { ...warehouse, day: { ...warehouse.day, phase: 'results' as const } }
    const racked = confirm(ok(add(rack, 'machine', machinePack('supplyRack'))))
    expect(stockCapacity(racked)).toEqual({
      emptyCans: 50,
      resinOunces: 160,
      powderScoops: 150,
      ouncesPerIngredient: 320,
    })
    const all = bought(CONFIG.expansions.length)
    expect(stockCapacity(all)).toEqual({
      emptyCans: 80,
      resinOunces: 256,
      powderScoops: 240,
      ouncesPerIngredient: 512,
    })
  })

  it('lets the shop fill the new room, in the same cart as the bulk supply room', () => {
    const base = atResults()
    const results = {
      ...base,
      layout: withExpansions(base.layout, 2),
      stock: { ...base.stock, emptyCans: 40 },
    }
    const step = dayStep(results.day)!
    const oneCan = { step, product: 'emptyCans' as const, pack: 0, delta: 1 }
    const fiveCans = { ...oneCan, delta: 5 }
    expect(changeCart(results, 'p1', oneCan)).toEqual({
      ok: false,
      reason: 'No room: the store keeps 40 empty cans.',
    })
    let state = ok(add(results, 'expansion', 2))
    for (let i = 0; i < 8; i++) state = ok(changeCart(state, 'p1', fiveCans))
    expect(changeCart(state, 'p1', oneCan)).toEqual({
      ok: false,
      reason: 'No room: the store keeps 80 empty cans.',
    })
    expect(selectDayHud(state, 'p1').shop?.capacity.emptyCans).toBe(80)
    const next = confirm(state)
    expect(next.stock.emptyCans).toBe(80)
  })
})

describe('saving a store with expansions', () => {
  it('keeps the expansions and the machines placed in them through a save', () => {
    let state = ok(add(atResults(), 'expansion', 1))
    state = ok(add(state, 'machine', machinePack('supplyRack')))
    let next = confirm(state)
    const results = { ...next, day: { ...next.day, phase: 'results' as const, ticksLeft: null } }
    const rack = boughtMachines(next.layout)[0]
    next = ok(
      moveMachine(results, 'p1', {
        step: dayStep(results.day)!,
        stationId: rack.id,
        x: 17,
        y: 9,
        facing: 'east',
      })
    )
    const campaign = captureCampaign(next, lobby())!
    expect(campaign.expansions).toBe(2)
    expect(campaign.machines).toEqual([
      { kind: 'supplyRack', id: rack.id, x: 17, y: 9, facing: 'east' },
    ])
    const save = sampleSave({ campaign })
    const parsed = parseSave(JSON.parse(JSON.stringify(save)))
    expect(parsed).toEqual({ ok: true, save })
    const loaded = createGameFromCampaign(9, campaign)
    expect(expansionsOwned(loaded.layout)).toBe(2)
    expect(loaded.layout.tiles).toEqual(next.layout.tiles)
    expect(loaded.layout.stations.find((s) => s.id === rack.id)).toMatchObject({
      x: 17,
      y: 9,
      facing: 'east',
    })
    expect(stockCapacity(loaded)).toEqual(stockCapacity(next))
    expect(selectPlayerHud(loaded, 'p1').storeExpanded).toBe(true)
    // The store is bigger than the screen from day 1 (5.10): the camera follows.
    expect(selectPlayerHud(createGame(1), 'p1').storeExpanded).toBe(true)
  })

  it('migrates a format 10 save: the warehouse (5.10), the shop’s unlocks worked out again', () => {
    const v10 = JSON.parse(JSON.stringify(sampleSave()))
    v10.version = 10
    delete v10.campaign.expansions
    delete v10.campaign.unlocks.expansions
    v10.campaign.day = 6
    v10.campaign.stats.cansSold = 20
    // Sheen units as they were then (8.1 took them out): in stock, and spent on.
    v10.campaign.stats.spentOnSheens = v10.campaign.stats.spentOnBase
    delete v10.campaign.stats.spentOnBase
    const { emptyCans, ounces } = v10.campaign.stock
    const sheens = { matte: 12, semiGloss: 12, eggshell: 0, satin: 0, highGloss: 0 }
    v10.campaign.stock = { emptyCans, sheens, ounces }
    v10.campaign.front = { ...v10.campaign.front, sheens }
    const parsed = parseSave(legacy(v10))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.save.campaign.expansions).toBe(1)
    expect(parsed.save.campaign.unlocks.expansions).toEqual(['warehouse'])
    expect(parsed.save.campaign.unlocks.machines).toEqual(
      expect.arrayContaining(['worktable', 'supplyRack'])
    )
  })

  it('refuses a malformed expansion count and keeps no more than the game has', () => {
    const raw = (expansions: unknown) => {
      const save = JSON.parse(JSON.stringify(sampleSave()))
      save.campaign.expansions = expansions
      return save
    }
    for (const bad of [undefined, null, -1, 1.5, '2']) {
      expect(parseSave(raw(bad)), String(bad)).toEqual({ ok: false, error: 'invalid' })
    }
    const many = parseSave(raw(99))
    expect(many.ok && many.save.campaign.expansions).toBe(CONFIG.expansions.length)
  })
})

describe('expansions in snapshots', () => {
  it('carry the bigger layout and the unlocked expansions, refusing unknown ones', () => {
    const state = bought(2)
    const { layout, ...rest } = state
    const json = (value: unknown) => JSON.parse(JSON.stringify(value))
    const decodedLayout = decodeLayout(json(layout))
    expect(decodedLayout).toEqual(layout)
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const bad = { ...rest, unlocks: { ...rest.unlocks, expansions: ['spaceStation'] } }
    expect(decodeSnapshotState(json(bad), layout)).toBeNull()
    const outOfOrder = {
      ...rest,
      unlocks: { ...rest.unlocks, expansions: ['warehouseExtension', 'warehouse'] },
    }
    expect(decodeSnapshotState(json(outOfOrder), layout)).toBeNull()
    // A player in the warehouse is inside the layout.
    const inside = {
      ...rest,
      players: rest.players.map((p) => (p.id === 'p1' ? { ...p, x: center(17), y: center(5) } : p)),
    }
    expect(decodeSnapshotState(json(inside), layout)).toEqual(inside)
  })
})
