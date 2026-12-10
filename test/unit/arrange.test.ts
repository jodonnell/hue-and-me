import { describe, expect, it } from 'vitest'
import { decodeSaveCode, encodeSaveCode } from '@/src/save'
import { selectArrangeOptions, selectDayHud } from '@/src/session'
import {
  CONFIG,
  MACHINE_KINDS,
  addLobbyPlayer,
  captureCampaign,
  changeCart,
  collectionSpots,
  confirmDay,
  createGame,
  createGameFromCampaign,
  createLobbyAs,
  dayStep,
  footprintTiles,
  hammerTicks,
  finishedCanContents,
  interactionTiles,
  machinePlacement,
  isConfigStationId,
  isMovableStation,
  isSolidTile,
  machineMoveOptions,
  moveMachine,
  moveMachineProblem,
  moveOptionProblem,
  queueSpots,
  reachProblem,
  sanitizeInput,
  setDayReady,
  startingUnlocks,
  tick,
  tileAt,
  withMachines,
  withPlacedMachines,
  type Direction,
  type GameState,
  type MachineKind,
  type MachineMove,
  type PlacedMachine,
  type PlayerId,
  type Station,
  type StoreLayout,
  withShelves,
} from '@/src/sim'
import { fullShelves, sampleShelfStages } from './shelfHelpers'
import { isPlainJson, testCan } from './simHelpers'
import { sampleSave } from './saveHelpers'

/*
 * 4.2: placing equipment. Between days either player moves or turns the machines they bought on
 * the grid behind the front desk; the sim refuses moves that collide, block a door, a path or a
 * working spot, and the layout is saved.
 */

const ALL_MACHINES = { ...startingUnlocks(), machines: [...MACHINE_KINDS] }
/**
 * These tests are about the floor behind the front desk alone: a store without the warehouse
 * (5.10 builds it from day 1; `expansions.test.ts` covers machines placed in it).
 */
const BASE = { ...CONFIG, startingExpansions: 0 }
/** `BASE`'s shelves: the front units alone (the warehouse ones have no floor here). */
const FRONT = {
  ...BASE,
  storage: { ...BASE.storage, shelves: BASE.storage.shelves.filter((u) => u.place === 'front') },
}
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const lobby = () => addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')

const ok = <T>(outcome: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.value
}

/** Day 13's results (or before opening) with these machines bought, players out of the way. */
function between(kinds: MachineKind[], phase: 'results' | 'beforeOpening' = 'results'): GameState {
  const base = createGame(3, BASE)
  return {
    ...base,
    cash: 100_000,
    unlocks: ALL_MACHINES,
    layout: withMachines(base.layout, kinds).layout,
    day: { ...base.day, number: 13, phase, ticksLeft: null },
    players: base.players.map((p) => ({ ...p, x: center(p.id === 'p1' ? 4 : 5), y: center(3) })),
  }
}

function move(
  state: GameState,
  stationId: string,
  x: number,
  y: number,
  facing: Direction
): MachineMove {
  return { step: dayStep(state.day)!, stationId, x, y, facing }
}

function stationOf(layout: StoreLayout, id: string): Station {
  const found = layout.stations.find((s) => s.id === id)
  if (!found) throw new Error(`no ${id}`)
  return found
}

/** Where shakers go, one after another, until there's no room left (`machinePlacement`). */
function shakerSpots(start: StoreLayout): Station[] {
  const spots: Station[] = []
  let layout = start
  for (;;) {
    const station = machinePlacement(layout, 'shaker')
    if (!station) return spots
    spots.push(station)
    layout = { ...layout, stations: [...layout.stations, station] }
  }
}

function place(layout: StoreLayout, id: string) {
  const s = stationOf(layout, id)
  return [s.x, s.y, s.width, s.height, s.facing]
}

function moved(
  state: GameState,
  stationId: string,
  x: number,
  y: number,
  facing: Direction,
  playerId: PlayerId = 'p1'
) {
  return moveMachine(state, playerId, move(state, stationId, x, y, facing))
}

/** Every station's working tiles are open floor and no two stations share one. */
function workingSpotsClear(layout: StoreLayout): string | null {
  const seen = new Map<string, string>()
  for (const s of layout.stations) {
    for (const t of interactionTiles(s)) {
      const key = `${t.x},${t.y}`
      if (isSolidTile(layout, t.x, t.y)) return `${s.id} is worked from a solid tile ${key}`
      const other = seen.get(key)
      if (other) return `${s.id} and ${other} share ${key}`
      seen.set(key, s.id)
    }
  }
  return null
}

describe('moving machines between days', () => {
  it('moves and turns a bought machine, clearing both ready marks', () => {
    const state = setDayReady(setDayReady(between(['shaker', 'shaker']), 'p1', true), 'p2', true)
    expect(place(state.layout, 'shaker-2')).toEqual([8, 3, 1, 1, 'west'])
    const there = ok(moved(state, 'shaker-2', 10, 3, 'north', 'p2'))
    expect(place(there.layout, 'shaker-2')).toEqual([10, 3, 1, 1, 'north'])
    expect(there.day.ready).toEqual([])
    // Turned where it stands: worked from the west instead.
    const turned = ok(moved(there, 'shaker-2', 10, 3, 'west'))
    expect(place(turned.layout, 'shaker-2')).toEqual([10, 3, 1, 1, 'west'])
    // The station list keeps its order (and ids), so focus ties and saves don't change.
    expect(turned.layout.stations.map((s) => s.id)).toEqual(state.layout.stations.map((s) => s.id))
    expect(isPlainJson(turned)).toBe(true)
    // A move to where it already is changes nothing (and keeps the ready marks).
    const readied = setDayReady(turned, 'p1', true)
    expect(ok(moved(readied, 'shaker-2', 10, 3, 'west'))).toBe(readied)
  })

  it('turns a dual shaker across its working side', () => {
    const state = between(['dualShaker'])
    expect(place(state.layout, 'dual-shaker-1')).toEqual([8, 3, 1, 2, 'west'])
    const turned = ok(moved(state, 'dual-shaker-1', 9, 4, 'north'))
    expect(place(turned.layout, 'dual-shaker-1')).toEqual([9, 4, 2, 1, 'north'])
    // Two tiles wide from (10, 4) would stand where the east-wall shelf (a later upgrade) is
    // worked from.
    expect(moveMachineProblem(state, move(state, 'dual-shaker-1', 10, 4, 'north'))).toBe(
      "That's kept clear for a shelf upgrade."
    )
  })

  it('moves a machine with the cans in it, and the work carries on', () => {
    const base = between(['shaker'])
    const can = testCan(
      'can-1',
      { kind: 'slot', stationId: 'shaker-2', slot: 0 },
      {
        sheen: 'matte',
        ounces: { white: 4, yellow: 0, blue: 0, red: 0, black: 0 },
        state: 'shaking',
        hammerTicks: 50,
        shakeTicks: 120,
      }
    )
    const state = { ...base, cans: [can], nextCanId: 2 }
    const next = ok(moved(state, 'shaker-2', 10, 4, 'west'))
    expect(next.cans).toEqual(state.cans)
    expect(place(next.layout, 'shaker-2')).toEqual([10, 4, 1, 1, 'west'])
  })

  it('moves a player standing where the machine goes to the nearest free tile', () => {
    const base = between(['shaker'])
    const state = {
      ...base,
      players: base.players.map((p) => (p.id === 'p2' ? { ...p, x: center(10), y: center(3) } : p)),
    }
    const next = ok(moved(state, 'shaker-2', 10, 3, 'north'))
    const p2 = next.players.find((p) => p.id === 'p2')!
    const tile = { x: Math.floor(p2.x / SCALE), y: Math.floor(p2.y / SCALE) }
    expect(isSolidTile(next.layout, tile.x, tile.y)).toBe(false)
    expect(Math.abs(tile.x - 10) + Math.abs(tile.y - 3)).toBe(1)
  })

  it('refuses invalid places with a reason, changing nothing', () => {
    const state = between(['shaker', 'shaker'])
    const problem = (id: string, x: number, y: number, facing: Direction) =>
      moveMachineProblem(state, move(state, id, x, y, facing))
    // 6.8: anywhere on the staff floor, not the customer floor, a wall or outside the store.
    const staffFloor = 'Only on the staff floor: behind the desk or in the back rooms.'
    expect(problem('shaker-2', 7, 3, 'west')).toBeNull()
    expect(problem('shaker-2', 5, 9, 'north')).toBe(staffFloor)
    expect(problem('shaker-2', 0, 0, 'south')).toBe(staffFloor)
    expect(problem('shaker-2', 200, 3, 'west')).toBe(staffFloor)
    // Not where the players start the day, nor in the employee opening.
    expect(problem('shaker-2', 5, 5, 'north')).toBe("That's where you start the day.")
    expect(problem('shaker-2', 12, 6, 'north')).toBe('It would block the employee opening.')
    // Onto another machine.
    expect(problem('shaker-2', 8, 4, 'west')).toBe('Something is already there.')
    // Worked from a tile another station is worked from: the shelf now, and shelf units only a
    // later upgrade builds (the desk's storage counter, the east-wall shelf).
    expect(problem('shaker-2', 8, 3, 'north')).toBe("That's where the shelf is worked from.")
    expect(problem('shaker-2', 10, 4, 'south')).toBe("That's kept clear for a shelf upgrade.")
    expect(problem('shaker-2', 10, 4, 'east')).toBe("That's kept clear for a shelf upgrade.")
    // Worked from inside another machine.
    expect(problem('shaker-3', 9, 3, 'west')).toBe("It couldn't be worked from there.")
    // 6.8: the starting machines move too; the desk stays put; unknown ids are refused.
    expect(problem('shaker-1', 10, 3, 'north')).toBeNull()
    expect(problem('register', 10, 3, 'north')).toBe('The register stays where it is.')
    expect(problem('front-counter', 10, 3, 'north')).toBe('The front counter stays where it is.')
    expect(problem('shaker-9', 10, 3, 'north')).toBe('Unknown station.')
    const refused = moved(state, 'shaker-2', 8, 4, 'west')
    expect(refused.ok).toBe(false)
  })

  it('refuses a place that blocks a path or another machine’s working spot', () => {
    // shaker-2 worked from the walkway at (9, 3); a machine on the walkway would block it.
    const state = ok(moved(between(['shaker', 'shaker']), 'shaker-2', 10, 3, 'west'))
    expect(moveMachineProblem(state, move(state, 'shaker-3', 9, 3, 'west'))).toBe(
      'It would block the way to the shaker.'
    )
    // Two machines can't share a working spot.
    expect(moveMachineProblem(state, move(state, 'shaker-3', 9, 4, 'north'))).toBe(
      "That's where the shaker is worked from."
    )
  })

  it('refuses a move that leaves no room for the machines in the cart', () => {
    // The rest of the staff floor is full, so machines bought go in the equipment area.
    const open = between(['shaker'])
    const outside = shakerSpots(open.layout).filter(
      (s) => tileAt(open.layout, s.x, s.y)?.area !== 'equipment'
    )
    const state = {
      ...open,
      layout: { ...open.layout, stations: [...open.layout.stations, ...outside] },
    }
    const carted = ok(
      changeCart(state, 'p1', {
        step: dayStep(state.day)!,
        product: 'machine',
        pack: MACHINE_KINDS.indexOf('dualShaker'),
        delta: 1,
      })
    )
    expect(moveMachineProblem(carted, move(carted, 'shaker-2', 9, 3, 'west'))).toBe(
      'The machines in the cart would have no room.'
    )
    // Without the dual shaker in the cart the same place is fine.
    expect(moveMachineProblem(state, move(state, 'shaker-2', 9, 3, 'west'))).toBeNull()
  })

  it('only moves machines before opening (until the countdown) and at the results', () => {
    const before = between(['shaker'], 'beforeOpening')
    expect(moveMachineProblem(before, move(before, 'shaker-2', 10, 3, 'north'))).toBeNull()
    const step = dayStep(before.day)!
    const counting = { ...before, day: { ...before.day, ticksLeft: 40 } }
    const open = { ...before, day: { ...before.day, phase: 'open' as const, ticksLeft: 4000 } }
    for (const state of [counting, open]) {
      const late = { step, stationId: 'shaker-2', x: 10, y: 3, facing: 'north' as const }
      expect(moveMachineProblem(state, late)).toBe(
        'Things can only be moved before opening or at the results.'
      )
      // A move sent as a command is ignored too.
      const after = tick(state, {
        p1: { moveX: 0, moveY: 0, action: 'moveMachine', machine: late },
      })
      expect(place(after.layout, 'shaker-2')).toEqual([8, 3, 1, 1, 'west'])
    }
    // A move made at the results doesn't count before the next day opens.
    const results = between(['shaker'])
    const stale = move(results, 'shaker-2', 10, 3, 'north')
    expect(moveMachineProblem({ ...before, day: { ...before.day, number: 14 } }, stale)).toBe(
      'That move was made for an earlier step.'
    )
  })

  it('takes both players’ moves in one tick in player order, each checked against the last', () => {
    const state = between(['shaker', 'shaker'])
    const both = (a: MachineMove, b: MachineMove) =>
      tick(state, {
        p1: { moveX: 0, moveY: 0, action: 'moveMachine', machine: a },
        p2: { moveX: 0, moveY: 0, action: 'moveMachine', machine: b },
      })
    // The same machine: p1's move, then p2's from there (p2's wins).
    const same = both(
      move(state, 'shaker-2', 10, 3, 'north'),
      move(state, 'shaker-2', 10, 4, 'west')
    )
    expect(place(same.layout, 'shaker-2')).toEqual([10, 4, 1, 1, 'west'])
    expect(same.layout.stations.filter((s) => s.id === 'shaker-2')).toHaveLength(1)
    // Two machines to the same tile: p1's goes there, p2's is refused and its machine stays.
    const clash = both(
      move(state, 'shaker-2', 10, 4, 'west'),
      move(state, 'shaker-3', 10, 4, 'west')
    )
    expect(place(clash.layout, 'shaker-2')).toEqual([10, 4, 1, 1, 'west'])
    expect(place(clash.layout, 'shaker-3')).toEqual([8, 4, 1, 1, 'west'])
    // A refused move alone leaves the very same layout.
    const refused = tick(state, {
      p2: {
        moveX: 0,
        moveY: 0,
        action: 'moveMachine',
        machine: move(state, 'shaker-3', 8, 3, 'west'),
      },
    })
    expect(refused.layout).toBe(state.layout)
  })

  it('runs as a player command through tick, and sanitizes malformed moves', () => {
    const state = between(['shaker'])
    const machine = move(state, 'shaker-2', 10, 3, 'north')
    const next = tick(state, { p2: { moveX: 0, moveY: 0, action: 'moveMachine', machine } })
    expect(place(next.layout, 'shaker-2')).toEqual([10, 3, 1, 1, 'north'])
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'moveMachine', machine })).toEqual({
      moveX: 0,
      moveY: 0,
      action: 'moveMachine',
      machine,
    })
    for (const bad of [
      undefined,
      { ...machine, x: -1 },
      { ...machine, y: 2.5 },
      { ...machine, facing: 'up' },
      { ...machine, stationId: '' },
      { ...machine, stationId: 'Shaker 2' },
      { ...machine, stationId: 'a'.repeat(65) },
      { ...machine, step: { day: 0, step: 'next' } },
    ]) {
      const input = sanitizeInput({ moveX: 0, moveY: 0, action: 'moveMachine', machine: bad })
      expect(input.action, JSON.stringify(bad)).toBe('none')
      expect(
        tick(state, { p1: { moveX: 0, moveY: 0, action: 'moveMachine', machine: bad as never } })
          .layout
      ).toBe(state.layout)
    }
  })

  it('puts a machine bought after rearranging in the first free place', () => {
    let state = ok(moved(between(['shaker']), 'shaker-2', 10, 3, 'north'))
    state = ok(
      changeCart(state, 'p1', {
        step: dayStep(state.day)!,
        product: 'machine',
        pack: MACHINE_KINDS.indexOf('mixer'),
        delta: 1,
      })
    )
    const next = ok(confirmDay(setDayReady(setDayReady(state, 'p1', true), 'p2', true)))
    expect(place(next.layout, 'shaker-2')).toEqual([10, 3, 1, 1, 'north'])
    // Mixers are two tiles long (playtest).
    expect(place(next.layout, 'mixer-2')).toEqual([8, 3, 1, 2, 'west'])
    // With every place taken in a way the spots don't expect, it still finds one.
    let packed = ok(moved(between(['shaker']), 'shaker-2', 9, 3, 'west'))
    const fit = withMachines(packed.layout, ['shaker']).layout
    packed = { ...packed, layout: fit }
    expect(reachProblem(packed.layout)).toBeNull()
    expect(workingSpotsClear(withShelves(packed.layout, fullShelves(FRONT)))).toBeNull()
  })
})

describe('placement checks', () => {
  const combos: MachineKind[][] = [
    ['shaker'],
    ['shaker', 'shaker'],
    ['dualShaker'],
    ['dualShaker', 'mixer'],
    ['shaker', 'expressShaker', 'autoLidHammer'],
    ['shaker', 'shaker', 'shaker', 'shaker'],
  ]

  it('every place a machine may go keeps paths, the queue, collection spots, the door, the opening and every working spot clear, at every shelf size', () => {
    const start = createGame(1).layout
    const queue = queueSpots(start)
    const spots = collectionSpots(start)
    let checked = 0
    for (const combo of combos) {
      const state = between(combo)
      // Every bought machine, and (6.8) everything else that moves, in the first combo.
      const movers = state.layout.stations.filter(
        (s) => /-\d+$/.test(s.id) && (combo === combos[0] || !isConfigStationId(s.id))
      )
      for (const machine of movers) {
        const options = machineMoveOptions(state, machine.id, {
          x: 0,
          y: 0,
          width: state.layout.width,
          height: state.layout.height,
        })
        if (!isMovableStation(machine)) {
          expect(options).toEqual([])
          continue
        }
        for (const option of options.filter((o) => o.problem === null)) {
          const next = ok(moved(state, machine.id, option.x, option.y, option.facing))
          const label = `${combo.join(',')}: ${machine.id} → ${option.x},${option.y} ${option.facing}`
          for (const t of footprintTiles(stationOf(next.layout, machine.id))) {
            expect(tileAt(next.layout, t.x, t.y)?.zone, label).toBe('employee')
          }
          for (const [capacity, stage] of sampleShelfStages(FRONT).entries()) {
            const shelved = withShelves(next.layout, stage)
            expect(reachProblem(shelved), `${label} @${capacity}`).toBeNull()
            expect(workingSpotsClear(shelved), `${label} @${capacity}`).toBeNull()
          }
          expect(queueSpots(next.layout), label).toEqual(queue)
          expect(collectionSpots(next.layout), label).toEqual(spots)
          checked += 1
        }
      }
    }
    // Enough places were tried to mean something.
    expect(checked).toBeGreaterThan(300)
  })

  it('shows the plan in the HUD only between days, and where a station picked up may go', () => {
    const state = between(['shaker', 'dualShaker'])
    const arrange = selectDayHud(state, 'p1').arrange!
    // 6.8: the staff floor and a tile round it (the customer side of the desk).
    expect(arrange).toMatchObject({
      step: { day: 13, step: 'next' },
      x: 0,
      y: 0,
      width: 14,
      height: 8,
    })
    expect(arrange.tiles).toHaveLength(14 * 8)
    expect(arrange.tiles.filter((t) => t === 'equipment')).toHaveLength(6)
    const shaker = arrange.stations.find((s) => s.id === 'shaker-2')!
    expect(shaker).toMatchObject({ name: 'Shaker 2', movable: true, x: 8, y: 3, facing: 'west' })
    expect(arrange.stations.find((s) => s.id === 'shaker-1')).toMatchObject({
      name: 'Shaker 1',
      movable: true,
    })
    expect(arrange.stations.find((s) => s.id === 'register')).toMatchObject({ movable: false })
    // The aisles on the customer floor are outside the plan.
    expect(arrange.stations.some((s) => s.id === 'brush-aisle')).toBe(false)
    const options = selectArrangeOptions(state, 'shaker-2')
    expect(options).toHaveLength(state.layout.width * state.layout.height * 4)
    expect(options.find((o) => o.x === 8 && o.y === 3 && o.facing === 'north')?.problem).toBe(
      "That's where the shelf is worked from."
    )
    // Worked out once per layout and station.
    expect(selectArrangeOptions(state, 'shaker-2')).toBe(options)
    expect(selectArrangeOptions(state, 'register')).toEqual([])
    // The partner sees the same plan.
    expect(selectDayHud(state, 'p2').arrange).toEqual(arrange)
    const open = { ...state, day: { ...state.day, phase: 'open' as const, ticksLeft: 100 } }
    expect(selectDayHud(open, 'p1').arrange).toBeNull()
    expect(selectArrangeOptions(open, 'shaker-2')).toEqual([])
  })
})

describe('saving the layout', () => {
  it('keeps each machine where it was moved, with its cans, through a save code', async () => {
    let state = between(['shaker', 'shaker', 'autoLidHammer'])
    state = ok(moved(state, 'shaker-3', 10, 4, 'west'))
    state = ok(moved(state, 'shaker-2', 9, 3, 'west'))
    const can = testCan(
      'can-1',
      { kind: 'slot', stationId: 'shaker-2', slot: 0 },
      {
        ...finishedCanContents('WHT-01', 'matte'),
        state: 'shaking',
        hammerTicks: hammerTicks(CONFIG),
        shakeTicks: 90,
      }
    )
    state = { ...state, cans: [can], nextCanId: 2 }
    const campaign = captureCampaign(state, lobby())!
    expect(campaign.machines).toEqual([
      { kind: 'shaker', id: 'shaker-2', x: 9, y: 3, facing: 'west' },
      { kind: 'shaker', id: 'shaker-3', x: 10, y: 4, facing: 'west' },
      { kind: 'autoLidHammer', id: 'auto-lid-1', x: 10, y: 3, facing: 'north' },
    ])
    const decoded = await decodeSaveCode(await encodeSaveCode({ ...sampleSave(), campaign }))
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const loaded = createGameFromCampaign(9, decoded.save.campaign)
    const machines = (layout: StoreLayout) =>
      layout.stations.filter((s) => /-\d+$/.test(s.id)).map((s) => place(layout, s.id))
    expect(machines(loaded.layout)).toEqual(machines(state.layout))
    expect(loaded.cans.map((c) => [c.location, c.shakeTicks])).toEqual([
      [{ kind: 'slot', stationId: 'shaker-2', slot: 0 }, 90],
    ])
  })

  it('puts a saved machine whose place is taken in the first free spot, keeping its id', () => {
    const start = createGame(1, BASE).layout
    const { layout, dropped } = withPlacedMachines(start, [
      { kind: 'shaker', id: 'shaker-2', x: 8, y: 3, facing: 'west' },
      // Clashes with the first: goes to the first free spot a two-tile mixer fits.
      { kind: 'mixer', id: 'mixer-2', x: 8, y: 3, facing: 'west' },
      // Not on the equipment floor; and an id that isn't a shaker's gets a new one.
      { kind: 'shaker', id: 'mixer-9', x: 2, y: 2, facing: 'south' },
    ])
    expect(dropped).toEqual([])
    expect(
      layout.stations.slice(start.stations.length).map((s) => [s.id, s.x, s.y, s.facing])
    ).toEqual([
      ['shaker-2', 8, 3, 'west'],
      ['mixer-2', 10, 3, 'west'],
      ['shaker-3', 8, 4, 'west'],
    ])
    expect(reachProblem(layout)).toBeNull()
    // More than fit: the rest are left out (once the equipment area and then the rest of the
    // staff floor are full).
    const room = shakerSpots(start).length
    expect(room).toBeGreaterThan(4)
    const crowded = withPlacedMachines(
      start,
      Array.from({ length: room + 2 }, (_, i) => ({
        kind: 'shaker' as const,
        id: `shaker-${i + 2}`,
        x: 8,
        y: 3,
        facing: 'west' as const,
      }))
    )
    expect(crowded.dropped).toEqual(['shaker', 'shaker'])
  })

  it('puts a machine on the rest of the staff floor once the equipment area is full', () => {
    const start = createGame(1, BASE).layout
    const spots = shakerSpots(start)
    const inArea = (s: { x: number; y: number }) => tileAt(start, s.x, s.y)?.area === 'equipment'
    expect(spots.some(inArea)).toBe(true)
    // The equipment area's spots come first, then the others.
    const firstOutside = spots.findIndex((s) => !inArea(s))
    expect(firstOutside).toBeGreaterThan(0)
    expect(spots.slice(firstOutside).every((s) => !inArea(s))).toBe(true)
    let layout = start
    for (const spot of spots) {
      layout = { ...layout, stations: [...layout.stations, spot] }
      expect(reachProblem(layout)).toBeNull()
    }
  })

  /** A campaign with these machines and a shaking can in each listed shaker. */
  function campaignWith(machines: PlacedMachine[], shakers: string[]) {
    const contents = {
      ...finishedCanContents('WHT-01', 'matte'),
      state: 'shaking' as const,
      hammerTicks: hammerTicks(CONFIG),
      shakeTicks: 40,
    }
    const base = captureCampaign(between([]), lobby())!
    return {
      ...base,
      machines,
      storedCans: shakers.map((stationId, i) => ({
        ...contents,
        shakeTicks: 40 + i,
        stationId,
        slot: 0,
      })),
    }
  }
  const at = (id: string, x: number, y: number, facing: Direction): PlacedMachine => ({
    kind: 'shaker',
    id,
    x,
    y,
    facing,
  })
  const shakingIn = (state: GameState) =>
    state.cans.map((c) => [c.location.kind === 'slot' ? c.location.stationId : null, c.shakeTicks])

  it('brings cans back to a machine that had to move', () => {
    const campaign = campaignWith(
      [at('shaker-2', 8, 3, 'west'), at('shaker-3', 8, 3, 'west'), at('shaker-4', 10, 3, 'north')],
      ['shaker-3', 'shaker-4']
    )
    const loaded = createGameFromCampaign(4, campaign, BASE)
    expect(place(loaded.layout, 'shaker-3')).toEqual([8, 4, 1, 1, 'west'])
    expect(shakingIn(loaded)).toEqual([
      ['shaker-3', 40],
      ['shaker-4', 41],
    ])
    expect(loaded.stats.waste).toBe(campaign.stats.waste)
  })

  it('keeps later machines’ ids when an earlier one is left out, and throws its can away once', () => {
    // shaker-3's place is taken and there's no room left (every other spot is filled): it's left
    // out, the rest keep theirs.
    const spots = shakerSpots(createGame(1, BASE).layout)
    const [first, ...others] = spots
    const machines = [
      at('shaker-2', first.x, first.y, first.facing),
      at('shaker-3', first.x, first.y, first.facing),
      ...others.map((s, i) => at(`shaker-${i + 4}`, s.x, s.y, s.facing)),
    ]
    const last = machines[machines.length - 1]
    const ids = ['shaker-1', ...machines.map((m) => m.id)]
    const campaign = campaignWith(machines, ids)
    const loaded = createGameFromCampaign(4, campaign, BASE)
    expect(loaded.layout.stations.some((s) => s.id === 'shaker-3')).toBe(false)
    expect(place(loaded.layout, last.id)).toEqual([last.x, last.y, 1, 1, last.facing])
    // Each can is back in its own shaker; shaker-3's had nowhere to go.
    expect(shakingIn(loaded)).toEqual(
      ids.map((id, i) => [id, 40 + i]).filter(([id]) => id !== 'shaker-3')
    )
    const cost = campaign.storedCans[2].cost
    expect(loaded.stats.waste).toBe(campaign.stats.waste + cost)
    expect(loaded.day.stats.waste).toBe(cost)
  })
})

describe('move option problems', () => {
  it("gives a listed place's own problem, and a place off the list as off the staff floor", () => {
    expect(moveOptionProblem({ x: 1, y: 2, facing: 'north', problem: null })).toBeNull()
    expect(moveOptionProblem({ x: 1, y: 2, facing: 'north', problem: 'Blocked.' })).toBe('Blocked.')
    expect(moveOptionProblem(undefined)).toBe(
      'Only on the staff floor: behind the desk or in the back rooms.'
    )
  })
})
