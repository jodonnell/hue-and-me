import { describe, expect, it } from 'vitest'
import { decodeSaveCode, encodeSaveCode } from '@/src/save'
import {
  CONFIG,
  MACHINE_KINDS,
  addLobbyPlayer,
  arrangedStations,
  canistersOf,
  captureCampaign,
  createGame,
  createGameFromCampaign,
  createLobbyAs,
  dayStep,
  daySchedule,
  findFocus,
  interactionTiles,
  machineMoveOptions,
  materialCost,
  mixedBaseContents,
  moveMachine,
  moveMachineProblem,
  reachProblem,
  reachableTiles,
  secondsToTicks,
  startTutorial,
  startingUnlocks,
  toOunces,
  turnedFootprint,
  withArrangedStations,
  withExpansions,
  withMachines,
  type Direction,
  type GameState,
  type MachineMove,
  type PlayerId,
  type Station,
  type StoreLayout,
  withShelves,
} from '@/src/sim'
import { fullShelves, shelfStages } from './shelfHelpers'
import { runBots } from './playtestBot'
import { sampleSave } from './saveHelpers'
import { SIMULATION_TIMEOUT_MS, testCan } from './simHelpers'

/*
 * 6.8: arranging everything inside. Between days the players move and turn every machine (the
 * starting ones too), the supplies, the bin, worktables, supply racks, the storage shelves and the
 * warehouse's shelves and racks; the desk stays. Cans go with their stations, the rules keep paths,
 * doors and working spots clear, the arrangement is saved, and the bots still play in it.
 */

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const lobby = () => addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')

function ok<T>(outcome: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.value
}

/** The game without the warehouse shelves (their spots in the warehouse's corner kept clear). */
const FRONT_SHELVES: typeof CONFIG = {
  ...CONFIG,
  storage: {
    ...CONFIG.storage,
    shelves: CONFIG.storage.shelves.filter((u) => u.place === 'front'),
  },
}

/** Day 13's results with everything unlocked, the players out of the way at the back. */
function between(expansions = CONFIG.startingExpansions): GameState {
  const base = createGame(3)
  return {
    ...base,
    cash: 100_000,
    unlocks: { ...startingUnlocks(), machines: [...MACHINE_KINDS] },
    layout: withExpansions(base.layout, expansions),
    day: { ...base.day, number: 13, phase: 'results', ticksLeft: null },
    players: base.players.map((p) => ({ ...p, x: center(p.id === 'p1' ? 5 : 7), y: center(5) })),
  }
}

function stationOf(layout: StoreLayout, id: string): Station {
  const found = layout.stations.find((s) => s.id === id)
  if (!found) throw new Error(`no ${id}`)
  return found
}

const place = (layout: StoreLayout, id: string) => {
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
): GameState {
  return ok(moveMachine(state, playerId, { step: dayStep(state.day)!, stationId, x, y, facing }))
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

function problem(state: GameState, stationId: string, x: number, y: number, facing: Direction) {
  return moveMachineProblem(state, { step: dayStep(state.day)!, stationId, x, y, facing })
}

/** The station a player standing on its (first) working tile, facing it, focuses, once open. */
function focusedFrom(state: GameState, id: string): string | null {
  const station = stationOf(state.layout, id)
  const [spot] = interactionTiles(station)
  const toward = { north: [0, 1], south: [0, -1], east: [-1, 0], west: [1, 0] } as const
  const [fx, fy] = toward[station.facing]
  const open: GameState = {
    ...state,
    day: { ...state.day, phase: 'open', ticksLeft: 4000 },
    players: state.players.map((p) =>
      p.id === 'p1'
        ? { ...p, x: center(spot.x), y: center(spot.y), facingX: fx, facingY: fy }
        : { ...p, x: center(spot.x === 5 ? 7 : 5), y: center(5) }
    ),
  }
  return findFocus(open, 'p1')?.stationId ?? null
}

describe('moving everything inside between days', () => {
  it('moves and turns the starting machines, supplies and bin, which work where they now stand', () => {
    let state = between()
    const poured = { ...mixedBaseContents('matte'), ounces: toOunces({ white: 1 }) }
    const mixing = testCan(
      'can-1',
      { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      { ...poured, state: 'mixing', cost: materialCost(poured) }
    )
    state = { ...state, cans: [mixing], nextCanId: 2 }
    const canisters = canistersOf(state.front, 'mixer-1')
    state = moved(state, 'mixer-1', 3, 3, 'south')
    state = moved(state, 'lid-station-1', 6, 3, 'west')
    state = moved(state, 'shaker-1', 15, 4, 'north')
    state = moved(state, 'can-supply', 9, 3, 'west')
    state = moved(state, 'base-station', 10, 3, 'north')
    state = moved(state, 'disposal-bin', 17, 6, 'north')
    // The mixer is two tiles long (playtest).
    expect(place(state.layout, 'mixer-1')).toEqual([3, 3, 2, 1, 'south'])
    expect(place(state.layout, 'lid-station-1')).toEqual([6, 3, 1, 1, 'west'])
    expect(place(state.layout, 'shaker-1')).toEqual([15, 4, 1, 1, 'north'])
    expect(place(state.layout, 'can-supply')).toEqual([9, 3, 1, 1, 'west'])
    expect(place(state.layout, 'base-station')).toEqual([10, 3, 1, 1, 'north'])
    expect(place(state.layout, 'disposal-bin')).toEqual([17, 6, 1, 1, 'north'])
    // The can in the mixer and its canisters went with it; the ids and the list's order stayed.
    expect(state.cans).toEqual([mixing])
    expect(canistersOf(state.front, 'mixer-1')).toEqual(canisters)
    expect(state.layout.stations.map((s) => s.id)).toEqual(
      between().layout.stations.map((s) => s.id)
    )
    // Used from where they now stand (empty-handed: the mixer's can, a can from the supply).
    for (const id of ['mixer-1', 'can-supply']) expect(focusedFrom(state, id), id).toBe(id)
    expect(reachProblem(state.layout)).toBeNull()
  })

  it('moves a shelf with its cans, turned, and keeps it there through shelf upgrades', () => {
    let state = between()
    const cans = [0, 1].map((slot) =>
      testCan(
        `can-${slot + 1}`,
        { kind: 'slot', stationId: 'shelf-1', slot },
        mixedBaseContents('matte')
      )
    )
    state = { ...state, cans, nextCanId: 3 }
    // Two tiles wide worked from the south becomes two tall worked from the west.
    expect(
      turnedFootprint(stationOf(state.layout, 'shelf-1'), { x: 5, y: 3, facing: 'west' })
    ).toEqual({ x: 5, y: 3, width: 1, height: 2, facing: 'west' })
    state = moved(state, 'shelf-1', 5, 3, 'west')
    expect(place(state.layout, 'shelf-1')).toEqual([5, 3, 1, 2, 'west'])
    expect(state.cans).toEqual(cans)
    expect(focusedFrom(state, 'shelf-1')).toBe('shelf-1')
    // Every upgrade keeps the moved unit where it stands and builds the others where they go.
    for (const [capacity, stage] of shelfStages().entries()) {
      const shelved = withShelves(state.layout, stage)
      expect(place(shelved, 'shelf-1')).toEqual([5, 3, 1, 2, 'west'])
      for (const unit of CONFIG.storage.shelves.slice(1)) {
        const built = shelved.stations.find((s) => s.id === unit.id)
        if (built) expect([built.x, built.y, built.facing]).toEqual([unit.x, unit.y, unit.facing])
      }
      expect(reachProblem(shelved), `${capacity}`).toBeNull()
    }
    // A unit an upgrade built moves too (the desk's storage counter stays with the desk).
    const big = { ...state, layout: withShelves(state.layout, fullShelves()) }
    expect(place(moved(big, 'shelf-3', 9, 3, 'east').layout, 'shelf-3')).toEqual([
      9,
      3,
      1,
      2,
      'east',
    ])
    expect(problem(big, 'shelf-2', 3, 3, 'east')).toBe('The shelf stays where it is.')
  })

  it('moves the warehouse shelves and racks, bought machines, and the bulk storage of later rooms', () => {
    let state = between(CONFIG.expansions.length)
    state = { ...state, layout: withMachines(state.layout, ['worktable', 'supplyRack']).layout }
    state = moved(state, 'can-cases', 16, 5, 'north')
    state = moved(state, 'cartridge-rack', 14, 3, 'east')
    state = moved(state, 'worktable-1', 22, 8, 'east')
    state = moved(state, 'supply-rack-1', 4, 3, 'south')
    // Bulk storage isn't worked: only its footprint needs room.
    state = moved(state, 'bulk-storage-3', 22, 4, 'east')
    expect(place(state.layout, 'can-cases')).toEqual([16, 5, 2, 1, 'north'])
    expect(place(state.layout, 'cartridge-rack')).toEqual([14, 3, 1, 2, 'east'])
    expect(place(state.layout, 'bulk-storage-3')).toEqual([22, 4, 1, 2, 'east'])
    expect(focusedFrom(state, 'can-cases')).toBe('can-cases')
    expect(focusedFrom(state, 'cartridge-rack')).toBe('cartridge-rack')
    expect(reachProblem(state.layout)).toBeNull()
  })

  it('refuses spots with the reason, changing nothing', () => {
    const state = between()
    const staff = 'Only on the staff floor: behind the desk or in the back rooms.'
    expect(problem(state, 'mixer-1', 4, 8, 'north')).toBe(staff)
    expect(problem(state, 'mixer-1', 0, 3, 'east')).toBe(staff)
    expect(problem(state, 'mixer-1', 7, 5, 'north')).toBe("That's where you start the day.")
    expect(problem(state, 'mixer-1', 12, 6, 'north')).toBe('It would block the employee opening.')
    expect(problem(state, 'mixer-1', 14, 5, 'north')).toBe('It would block a doorway.')
    // Beside the bulk supply room's doorway, before that room is built.
    expect(problem(state, 'mixer-1', 19, 2, 'west')).toBe('It would block a doorway.')
    // Where a shelf upgrade builds a unit, or works it from.
    expect(problem(state, 'mixer-1', 6, 1, 'south')).toBe("That's kept clear for a shelf upgrade.")
    expect(problem(state, 'mixer-1', 11, 4, 'west')).toBe("That's kept clear for a shelf upgrade.")
    expect(problem(state, 'mixer-1', 4, 2, 'south')).toBe(
      'It would block the way to the lid station.'
    )
    expect(problem(state, 'mixer-1', 5, 3, 'north')).toBe(
      "That's where the lid station is worked from."
    )
    expect(problem(state, 'mixer-1', 7, 1, 'south')).toBe('Something is already there.')
    expect(problem(state, 'register', 3, 3, 'south')).toBe('The register stays where it is.')
    expect(problem(state, 'pickup-area', 3, 3, 'south')).toBe('The pickup area stays where it is.')
    expect(problem(state, 'front-desk-end', 3, 3, 'south')).toBe('The counter stays where it is.')
    expect(problem(state, 'brush-aisle', 3, 3, 'south')).toBe('The brush aisle stays where it is.')
    expect(
      moveMachine(state, 'p1', {
        step: dayStep(state.day)!,
        stationId: 'mixer-1',
        x: 4,
        y: 8,
        facing: 'north',
      }).ok
    ).toBe(false)
    // During the day nothing moves.
    const open = { ...state, day: { ...state.day, phase: 'open' as const, ticksLeft: 100 } }
    expect(problem({ ...open, day: { ...open.day } }, 'mixer-1', 3, 3, 'south')).toBe(
      'Things can only be moved before opening or at the results.'
    )
    expect(machineMoveOptions(state, 'register', { x: 0, y: 0, width: 5, height: 5 })).toEqual([])
    // Nor during the tutorial (it has no Arrange tab, and the host refuses a move sent anyway).
    const tutorial = startTutorial(state, ['p1', 'p2'])
    expect(problem({ ...tutorial, day: state.day }, 'mixer-1', 3, 3, 'south')).toBe(
      'Things can be moved once the tutorial is over.'
    )
  })

  /** `state` with the players standing on these tiles. */
  const standing = (state: GameState, p1: [number, number], p2: [number, number]) => ({
    ...state,
    players: state.players.map((p) => {
      const [x, y] = p.id === 'p1' ? p1 : p2
      return { ...p, x: center(x), y: center(y) }
    }),
  })
  const tileOf = (state: GameState, id: PlayerId) => {
    const p = state.players.find((player) => player.id === id)!
    return [Math.floor(p.x / SCALE), Math.floor(p.y / SCALE)]
  }

  it('never shuts a player in a pocket where they stand', () => {
    // The warehouse shelves' spots in the corner aren't kept clear here (a store without them).
    // Theo stands in the warehouse's corner, (19, 6). The bin goes north of him (fine: he can
    // still walk out west)...
    let state = standing(between(), [5, 5], [19, 6])
    state = ok(moveMachine(state, 'p1', move(state, 'disposal-bin', 19, 5, 'west'), FRONT_SHELVES))
    // ...but a shaker west of him would close the corner off: refused, with the reason.
    const closing = move(state, 'shaker-1', 18, 6, 'west')
    expect(moveMachineProblem(state, closing, FRONT_SHELVES)).toBe('It would shut someone in.')
    const refused = moveMachine(state, 'p1', closing, FRONT_SHELVES)
    expect(refused.ok).toBe(false)
    // The plan shows it red there too.
    const option = machineMoveOptions(
      state,
      'shaker-1',
      { x: 18, y: 6, width: 1, height: 1 },
      FRONT_SHELVES
    )
    expect(option.find((o) => o.facing === 'west')?.problem).toBe('It would shut someone in.')
    // With nobody in the corner the same move is fine (an empty corner is just floor).
    const away = standing(state, [5, 5], [7, 5])
    expect(
      moveMachineProblem(away, move(away, 'shaker-1', 18, 6, 'west'), FRONT_SHELVES)
    ).toBeNull()
  })

  it('moves a player standing where a station goes out to where they can walk on, never into a pocket', () => {
    // Theo stands at (18, 6), Rosa just north of him at (18, 5). With the bin at (19, 5) and the
    // lid station at (17, 6) (in a store without the warehouse shelves), a shaker put down on Theo leaves the corner (19, 6) the nearest
    // free tile, but closed off: he steps out the other way instead.
    let state = standing(between(), [18, 5], [18, 6])
    state = ok(moveMachine(state, 'p1', move(state, 'disposal-bin', 19, 5, 'north'), FRONT_SHELVES))
    state = ok(moveMachine(state, 'p1', move(state, 'lid-station-1', 17, 6, 'west'), FRONT_SHELVES))
    state = ok(moveMachine(state, 'p1', move(state, 'shaker-1', 18, 6, 'north'), FRONT_SHELVES))
    expect(tileOf(state, 'p1')).toEqual([18, 5])
    const [x, y] = tileOf(state, 'p2')
    expect([x, y]).not.toEqual([19, 6])
    expect(reachableTiles(state.layout, CONFIG).has(`${x},${y}`)).toBe(true)
  })
})

describe('saving the arrangement', () => {
  it('keeps where everything stands, with its cans, through a save code', async () => {
    let state = between()
    const shelfCan = testCan(
      'can-1',
      { kind: 'slot', stationId: 'shelf-1', slot: 1 },
      mixedBaseContents('matte')
    )
    state = { ...state, cans: [shelfCan], nextCanId: 2 }
    state = { ...state, layout: withMachines(state.layout, ['shaker']).layout }
    state = moved(state, 'mixer-1', 3, 3, 'south')
    state = moved(state, 'shelf-1', 6, 3, 'west')
    state = moved(state, 'can-cases', 16, 5, 'north')
    state = moved(state, 'shaker-2', 15, 4, 'north')
    const campaign = captureCampaign(state, lobby())!
    expect(campaign.arranged).toEqual([
      { id: 'mixer-1', x: 3, y: 3, facing: 'south' },
      { id: 'shelf-1', x: 6, y: 3, facing: 'west' },
      { id: 'can-cases', x: 16, y: 5, facing: 'north' },
    ])
    expect(campaign.machines).toEqual([
      { kind: 'shaker', id: 'shaker-2', x: 15, y: 4, facing: 'north' },
    ])
    const decoded = await decodeSaveCode(await encodeSaveCode({ ...sampleSave(), campaign }))
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const loaded = createGameFromCampaign(9, decoded.save.campaign)
    for (const id of ['mixer-1', 'shelf-1', 'can-cases', 'shaker-2']) {
      expect(place(loaded.layout, id), id).toEqual(place(state.layout, id))
    }
    expect(loaded.cans.map((c) => c.location)).toEqual([shelfCan.location])
    // Nothing moved: nothing listed.
    expect(captureCampaign(between(), lobby())!.arranged).toEqual([])
  })

  it('restores two stations that traded places, and leaves one whose spot is gone where it was', () => {
    const start = between().layout
    // The can supply and the base station trade places, the bin stands where the can supply was.
    let state = between()
    state = moved(state, 'can-supply', 3, 3, 'south')
    state = moved(state, 'base-station', 1, 1, 'south')
    state = moved(state, 'can-supply', 2, 1, 'south')
    const arranged = arrangedStations(state.layout)
    expect(arranged).toEqual([
      { id: 'can-supply', x: 2, y: 1, facing: 'south' },
      { id: 'base-station', x: 1, y: 1, facing: 'south' },
    ])
    const restored = withArrangedStations(start, arranged)
    expect(place(restored, 'can-supply')).toEqual([2, 1, 1, 1, 'south'])
    expect(place(restored, 'base-station')).toEqual([1, 1, 1, 1, 'south'])
    // A saved spot that no longer fits (on the customer floor) keeps the station where it is, and
    // a fixed station or an unknown id is never moved.
    const kept = withArrangedStations(start, [
      { id: 'mixer-1', x: 4, y: 8, facing: 'south' },
      { id: 'register', x: 3, y: 3, facing: 'south' },
      { id: 'nothing', x: 3, y: 3, facing: 'south' },
    ])
    expect(kept.stations).toEqual(start.stations)
  })
})

describe('the bots in a rearranged store', { timeout: SIMULATION_TIMEOUT_MS }, () => {
  it('play a whole day with the production line moved, serving everyone', () => {
    const start = createGame(1)
    const step = dayStep(start.day)!
    let state = start
    const moves: [string, number, number, Direction][] = [
      ['can-supply', 3, 3, 'south'],
      ['base-station', 4, 3, 'south'],
      ['mixer-1', 6, 3, 'south'],
      ['lid-station-1', 8, 3, 'south'],
      ['shaker-1', 9, 3, 'south'],
      ['disposal-bin', 1, 1, 'south'],
    ]
    for (const [stationId, x, y, facing] of moves) {
      state = ok(moveMachine(state, 'p1', { step, stationId, x, y, facing }))
    }
    expect(reachProblem(state.layout)).toBeNull()
    const report = runBots(state, secondsToTicks(400), {
      bots: ['p1', 'p2'],
      untilResults: true,
    })
    expect(report.state.day.phase).toBe('results')
    const due = daySchedule(start.day.seed, 1, start.unlocks)
    expect(report.customersServed).toBe(due.length)
    expect(report.lostInQueue + report.lostWaiting).toBe(0)
    // Still where they were put.
    expect(place(report.state.layout, 'mixer-1')).toEqual([6, 3, 2, 1, 'south'])
  })
})
