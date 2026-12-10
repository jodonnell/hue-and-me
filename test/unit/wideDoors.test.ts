// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseSave } from '@/src/save'
import {
  CONFIG,
  MACHINE_KINDS,
  addLobbyPlayer,
  createLobbyAs,
  captureCampaign,
  createGame,
  createGameFromCampaign,
  createStoreLayout,
  expansionRows,
  isSolidTile,
  machineFootprint,
  placedMachines,
  placementProblem,
  reachProblem,
  tick,
  footprintTiles,
  tileAt,
  withExpansions,
  withPlacedMachines,
  type Config,
  type GameState,
  type MachineKind,
  type PlacedMachine,
  type Station,
  type StoreLayout,
  type TilePoint,
} from '@/src/sim'
import { openDay } from './simHelpers'
import { sampleSave } from './saveHelpers'

/*
 * 6.7: the door between the store and the warehouse, and the doorways into the later expansions,
 * are two tiles wide, so both players can pass each other in them. The second tile of each was
 * wall, with nothing but wall or plain floor (never equipment floor) next to it, so no machine a
 * campaign has placed is ever in the wider door's way: saves keep their format, and anything a
 * save puts where a door now is goes to the first free spot when it's loaded.
 */

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const ALL = CONFIG.expansions.length

/** Each door: its two tiles, and which way is through it (east, from the store's side). */
const DOORS: { name: string; tiles: [TilePoint, TilePoint] }[] = [
  {
    name: 'warehouse',
    tiles: [
      { x: 13, y: 5 },
      { x: 13, y: 6 },
    ],
  },
  {
    name: 'bulk supply room',
    tiles: [
      { x: 20, y: 2 },
      { x: 20, y: 3 },
    ],
  },
  {
    name: 'production annex',
    tiles: [
      { x: 20, y: 9 },
      { x: 20, y: 10 },
    ],
  },
]

/** The tiles of the layout with this many expansions that are doorways. */
function doorwayTiles(layout: StoreLayout): TilePoint[] {
  const tiles: TilePoint[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      if (tileAt(layout, x, y)?.area === 'doorway') tiles.push({ x, y })
    }
  }
  return tiles
}

const full = () => withExpansions(createStoreLayout(CONFIG.store), ALL)

/**
 * The config as it was before 6.7: every door one tile wide (the second tile of each was wall,
 * or kept the wall under it).
 */
function narrowDoorConfig(): Config {
  const set = (rows: readonly string[], y: number, x: number, char: string) =>
    rows.map((row, i) => (i === y ? row.slice(0, x) + char + row.slice(x + 1) : row))
  const [warehouse, extension, bulk, annex] = CONFIG.expansions
  const tiles = (e: typeof warehouse, rows: string[]) => ({ ...e, tiles: { ...e.tiles, rows } })
  return {
    ...CONFIG,
    store: { ...CONFIG.store, rows: set(CONFIG.store.rows, 6, 13, '#') },
    expansions: [
      tiles(warehouse, set(warehouse.tiles.rows, 6, 0, ' ')),
      extension,
      tiles(bulk, set(bulk.tiles.rows, 2, 0, ' ')),
      tiles(annex, set(annex.tiles.rows, 10, 0, ' ')),
    ],
  }
}

function machine(kind: MachineKind, spot: Omit<PlacedMachine, 'kind' | 'id'>, id: string): Station {
  const spec = CONFIG.machines[kind]
  return {
    id,
    type: spec.type,
    ...machineFootprint(kind, spot),
    customerFacing: 'none',
    interactive: true,
    slots: spec.slots,
    machine: kind,
  }
}

/** A plain solid station on one tile. */
function crate(t: TilePoint): Station {
  return {
    id: `crate-${t.x}-${t.y}`,
    type: 'counter',
    x: t.x,
    y: t.y,
    width: 1,
    height: 1,
    facing: 'north',
    customerFacing: 'none',
    interactive: false,
    slots: 0,
    machine: null,
  }
}

describe('two-tile doors (6.7)', () => {
  it('makes every door two tiles wide, both of them walkable', () => {
    const layout = full()
    expect(doorwayTiles(layout)).toEqual(
      DOORS.flatMap((d) => d.tiles).sort((a, b) => a.y - b.y || a.x - b.x)
    )
    for (const door of DOORS) {
      for (const t of door.tiles) {
        expect(tileAt(layout, t.x, t.y), `${door.name} ${t.x},${t.y}`).toEqual({
          kind: 'floor',
          zone: 'employee',
          area: 'doorway',
        })
        expect(isSolidTile(layout, t.x, t.y)).toBe(false)
        // Floor on both sides, so each tile is a way through on its own.
        expect(isSolidTile(layout, t.x - 1, t.y), `west of ${t.x},${t.y}`).toBe(false)
        expect(isSolidTile(layout, t.x + 1, t.y), `east of ${t.x},${t.y}`).toBe(false)
      }
    }
    // Without the warehouse, both tiles of its door are the locked door.
    const store = createStoreLayout(CONFIG.store)
    for (const t of DOORS[0].tiles) {
      expect(tileAt(store, t.x, t.y)?.kind).toBe('warehouseDoor')
      expect(isSolidTile(store, t.x, t.y)).toBe(true)
    }
    // Each expansion's door opens only once it's built.
    for (const [i, door] of DOORS.entries()) {
      const count = i === 0 ? 1 : i + 2
      for (const t of door.tiles) {
        expect(expansionRows(count - 1)[t.y]?.[t.x] ?? '_').not.toBe('D')
        expect(expansionRows(count)[t.y][t.x]).toBe('D')
      }
    }
  })

  it('keeps the shelf units clear of the door (the tile north of the old one has one beside it)', () => {
    const layout = full()
    for (const unit of CONFIG.storage.shelves) {
      for (const door of DOORS) {
        for (const t of door.tiles) {
          const beside = [t.x - 1, t.x + 1].some(
            (x) =>
              x >= unit.x && x < unit.x + unit.width && t.y >= unit.y && t.y < unit.y + unit.height
          )
          expect(beside, `${unit.id} beside ${t.x},${t.y}`).toBe(false)
        }
      }
    }
    expect(reachProblem(layout)).toBeNull()
  })

  for (const door of DOORS) {
    it(`lets players walk through either tile of the ${door.name} door`, () => {
      for (const t of door.tiles) {
        let s: GameState = {
          ...createGame(1),
          day: openDay(1),
        }
        s = { ...s, layout: full() }
        s = {
          ...s,
          players: s.players.map((p) =>
            p.id === 'p1'
              ? { ...p, x: center(t.x - 1), y: center(t.y) }
              : { ...p, x: center(5), y: center(5) }
          ),
        }
        for (let i = 0; i < 30; i++) s = tick(s, { p1: { moveX: 1, moveY: 0 } })
        const p1 = s.players.find((p) => p.id === 'p1')!
        expect(Math.floor(p1.x / SCALE), `${t.x},${t.y}`).toBeGreaterThan(t.x)
        expect(Math.floor(p1.y / SCALE)).toBe(t.y)
      }
    })
  }

  it('lets two players pass each other in the warehouse doorway', () => {
    const [north, south] = DOORS[0].tiles
    let s: GameState = { ...createGame(1), day: openDay(1) }
    s = {
      ...s,
      players: s.players.map((p) =>
        p.id === 'p1'
          ? { ...p, x: center(north.x - 2), y: center(north.y) }
          : { ...p, x: center(south.x + 2), y: center(south.y) }
      ),
    }
    let bothInDoor = false
    for (let i = 0; i < 60; i++) {
      s = tick(s, { p1: { moveX: 1, moveY: 0 }, p2: { moveX: -1, moveY: 0 } })
      const [p1, p2] = ['p1', 'p2'].map((id) => s.players.find((p) => p.id === id)!)
      if (Math.floor(p1.x / SCALE) === north.x && Math.floor(p2.x / SCALE) === south.x) {
        bothInDoor = true
      }
    }
    expect(bothInDoor).toBe(true)
    const p1 = s.players.find((p) => p.id === 'p1')!
    const p2 = s.players.find((p) => p.id === 'p2')!
    // Each got through: p1 into the warehouse, p2 into the store (up to the desk's opening).
    expect(Math.floor(p1.x / SCALE)).toBeGreaterThan(north.x + 1)
    expect(Math.floor(p1.y / SCALE)).toBe(north.y)
    expect(Math.floor(p2.x / SCALE)).toBeLessThan(south.x)
    expect(Math.floor(p2.y / SCALE)).toBe(south.y)
  })

  for (const door of DOORS) {
    it(`refuses anything that blocks either tile of the ${door.name} door, or its sides`, () => {
      const layout = full()
      for (const t of door.tiles) {
        for (const spot of [t, { x: t.x - 1, y: t.y }, { x: t.x + 1, y: t.y }]) {
          const blocked = { ...layout, stations: [...layout.stations, crate(spot)] }
          expect(reachProblem(blocked), `${spot.x},${spot.y}`).not.toBeNull()
          // A machine never goes there either: on the door tile itself it isn't equipment floor;
          // beside it, even were that tile equipment floor, it's refused for the doorway.
          const beside = spot.x !== t.x
          const tiles = layout.tiles.map((tile, i) =>
            beside && i === spot.y * layout.width + spot.x
              ? { kind: 'floor' as const, zone: 'employee' as const, area: 'equipment' as const }
              : tile
          )
          const open = { ...layout, tiles }
          for (const kind of MACHINE_KINDS) {
            for (const facing of ['north', 'south', 'east', 'west'] as const) {
              const station = machine(kind, { ...spot, facing }, 'shaker-9')
              const reason = placementProblem(open, station)
              const label = `${kind} ${spot.x},${spot.y} ${facing}`
              if (beside) expect(reason, label).toBe('It would block a doorway.')
              else expect(reason, label).not.toBeNull()
            }
          }
        }
      }
    })
  }

  it('still fits every machine anywhere it could stand before the doors were widened', () => {
    const narrow = narrowDoorConfig()
    const before = withExpansions(createStoreLayout(narrow.store), ALL, narrow)
    const after = full()
    expect(doorwayTiles(before)).toHaveLength(DOORS.length)
    let checked = 0
    for (let y = 0; y < after.height; y++) {
      for (let x = 0; x < after.width; x++) {
        for (const kind of MACHINE_KINDS) {
          for (const facing of ['north', 'south', 'east', 'west'] as const) {
            const station = machine(kind, { x, y, facing }, 'shaker-9')
            // Machines only stood on equipment floor before 6.8 (saves from then hold no more).
            const onEquipment = footprintTiles(station).every(
              (t) => tileAt(before, t.x, t.y)?.area === 'equipment'
            )
            if (!onEquipment || placementProblem(before, station, narrow) !== null) continue
            checked++
            expect(placementProblem(after, station), `${kind} ${x},${y} ${facing}`).toBeNull()
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100)
  })
})

describe('saves from before the wider doors (6.7)', () => {
  /** Machines packed into the annex and bulk supply room, next to where the new door tiles are. */
  const PACKED: PlacedMachine[] = [
    { kind: 'shaker', id: 'shaker-2', x: 22, y: 8, facing: 'west' },
    { kind: 'shaker', id: 'shaker-3', x: 22, y: 9, facing: 'west' },
    { kind: 'shaker', id: 'shaker-4', x: 22, y: 10, facing: 'west' },
    { kind: 'shaker', id: 'shaker-5', x: 21, y: 4, facing: 'east' },
    { kind: 'shaker', id: 'shaker-6', x: 21, y: 5, facing: 'east' },
  ]

  function campaignWith(machines: PlacedMachine[]) {
    const save = JSON.parse(JSON.stringify(sampleSave()))
    save.campaign.expansions = ALL
    save.campaign.machines = machines
    const parsed = parseSave(save)
    if (!parsed.ok) throw new Error(parsed.error)
    return parsed.save.campaign
  }

  it('keeps the save format and every machine where it stood, with the doors two tiles wide', () => {
    // These spots were all valid with one-tile doors.
    const narrow = narrowDoorConfig()
    const old = withPlacedMachines(
      withExpansions(createStoreLayout(narrow.store), ALL, narrow),
      PACKED,
      narrow
    )
    expect(old.dropped).toEqual([])
    expect(placedMachines(old.layout, narrow)).toEqual(PACKED)

    const loaded = createGameFromCampaign(9, campaignWith(PACKED))
    expect(placedMachines(loaded.layout)).toEqual(PACKED)
    expect(doorwayTiles(loaded.layout)).toHaveLength(DOORS.length * 2)
    expect(reachProblem(loaded.layout)).toBeNull()
    // And saved again unchanged.
    const lobby = addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')
    expect(captureCampaign(loaded, lobby)?.machines).toEqual(PACKED)
  })

  it('moves a machine a save puts where a door now is to the first free spot', () => {
    for (const door of DOORS) {
      const [, added] = door.tiles
      const stray: PlacedMachine = { kind: 'shaker', id: 'shaker-2', ...added, facing: 'west' }
      const loaded = createGameFromCampaign(9, campaignWith([stray]))
      const placed = placedMachines(loaded.layout)
      expect(placed).toHaveLength(1)
      expect(placed[0].id).toBe('shaker-2')
      expect({ x: placed[0].x, y: placed[0].y }, door.name).not.toEqual({ x: added.x, y: added.y })
      for (const t of door.tiles) expect(isSolidTile(loaded.layout, t.x, t.y)).toBe(false)
      expect(reachProblem(loaded.layout)).toBeNull()
    }
  })
})
