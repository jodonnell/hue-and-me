import { describe, expect, it } from 'vitest'
import { encodeSaveCode, decodeSaveCode } from '@/src/save'
import { selectDayHud, selectReview } from '@/src/session'
import {
  CONFIG,
  MACHINE_KINDS,
  addLobbyPlayer,
  captureCampaign,
  createLobbyAs,
  finishedCanContents,
  mixedBaseContents,
  pourUnitsPerTick,
  changeCart,
  confirmDay,
  createGame,
  createGameFromCampaign,
  dayStep,
  findFocus,
  footprintTiles,
  hammerTicks,
  interactionTiles,
  isSolidTile,
  machineCounts,
  machinePlacement,
  machineStatuses,
  machinesFit,
  queueSpots,
  collectionSpots,
  reachProblem,
  setDayReady,
  shakeTicks,
  shakingDone,
  startingUnlocks,
  tick,
  tileAt,
  withMachine,
  withMachines,
  type Can,
  type CanContents,
  type GameState,
  type MachineKind,
  type PlayerId,
  type PlayerInput,
  type Station,
  type StoreLayout,
  withShelves,
  startingShelves,
  type BuiltShelf,
} from '@/src/sim'
import { fullShelves, sampleShelfStages, slotsOf } from './shelfHelpers'
import { toOunces } from '@/src/sim/paint'
import { decodeLayout } from '@/src/net/gameCodec'
import { promptText } from '@/src/ui/prompts'
import { reviewCanPlace } from '@/src/ui/dayText'
import { lidGauges, shakerGauges } from '@/src/render/machineIcons'
import { stationKey } from '@/src/render/artKeys'
import { isPlainJson, openGame, testCan } from './simHelpers'
import { sampleSave } from './saveHelpers'

/*
 * 4.1: machines bought in the shop's equipment tab. Each is bought through the cart once,
 * charged once through the ledger and built in the first free spot of the equipment area, which
 * keeps the store walkable; each works as its spec says (express and dual shakers, the advanced
 * mixer, the auto-lid hammer) and shows its state.
 */

const ok = <T>(outcome: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.value
}

const ALL_MACHINES = { ...startingUnlocks(), machines: [...MACHINE_KINDS] }
const RICH = 100_000
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const lobby = () => addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')

/** Day `day`'s results with every machine sold and plenty of cash. */
function atResults(day = 13, cash = RICH): GameState {
  const base = createGame(3)
  return {
    ...base,
    cash,
    unlocks: ALL_MACHINES,
    day: { ...base.day, number: day, phase: 'results', ticksLeft: null },
  }
}

/**
 * The store without the warehouse (5.10 builds it from day 1): the room behind the desk alone,
 * which four one-tile machines fill.
 */
const BASE_LAYOUT = createGame(3, { ...CONFIG, startingExpansions: 0 }).layout

function inBase(state: GameState): GameState {
  return { ...state, layout: BASE_LAYOUT }
}

function addMachine(state: GameState, kind: MachineKind, playerId: PlayerId = 'p1') {
  const step = dayStep(state.day)!
  const pack = MACHINE_KINDS.indexOf(kind)
  return changeCart(state, playerId, { step, product: 'machine', pack, delta: 1 })
}

function confirm(state: GameState): GameState {
  return ok(confirmDay(setDayReady(setDayReady(state, 'p1', true), 'p2', true)))
}

function machinesOf(layout: StoreLayout): Station[] {
  return layout.stations.filter((s) => s.machine !== null && /-\d+$/.test(s.id) && !isStart(s))
}

function isStart(s: Station): boolean {
  return CONFIG.store.stations.some((start) => start.id === s.id)
}

/** An open store with the machines built and both players parked, and these cans. */
function openWith(
  kinds: MachineKind[],
  cans: Can[] = [],
  shelves: BuiltShelf[] = startingShelves()
): GameState {
  const base = openGame(1)
  const layout = withMachines(withShelves(base.layout, shelves), kinds).layout
  return {
    ...base,
    layout,
    unlocks: ALL_MACHINES,
    cans,
    nextCanId: cans.length + 1,
    // Out of the way: on the open floor west of the equipment area.
    players: base.players.map((p) => ({ ...p, x: p.id === 'p1' ? 5500 : 4500, y: 3500 })),
  }
}

function station(state: GameState, id: string): Station {
  const found = state.layout.stations.find((s) => s.id === id)
  if (!found) throw new Error(`no ${id}`)
  return found
}

/** Player `id` standing on the station's working spot. */
function standAt(state: GameState, id: PlayerId, at: Station): GameState {
  const [spot] = interactionTiles(at)
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === id ? { ...p, x: center(spot.x), y: center(spot.y) } : p
    ),
  }
}

function step(state: GameState, inputs: Partial<Record<PlayerId, Partial<PlayerInput>>> = {}) {
  const full: Partial<Record<PlayerId, PlayerInput>> = {}
  for (const [id, input] of Object.entries(inputs) as [PlayerId, Partial<PlayerInput>][]) {
    full[id] = { moveX: 0, moveY: 0, ...input }
  }
  return tick(state, full)
}

function canOf(state: GameState, id: string): Can {
  const can = state.cans.find((c) => c.id === id)
  if (!can) throw new Error(`no ${id}`)
  return can
}

/** A full can of White on a Matte base (what the mixer makes), with these changes. */
function full(extra: Partial<CanContents> = {}): Partial<CanContents> {
  const paint = finishedCanContents('WHT-01', 'matte')
  return { ...paint, state: 'mixing', hammerTicks: 0, shakeTicks: 0, ...extra }
}

const inSlot = (stationId: string, slot = 0) => ({ kind: 'slot', stationId, slot }) as const
const held = (playerId: PlayerId) => ({ kind: 'player', playerId }) as const

describe('buying machines', () => {
  it('buys each machine once: charged once as equipment, built in the first free spot', () => {
    // The worktable and supply rack need the warehouse (see expansions.test.ts).
    for (const kind of MACHINE_KINDS.filter((k) => !CONFIG.machines[k].requires)) {
      const results = atResults()
      const carted = ok(addMachine(results, kind))
      expect(carted.cash).toBe(RICH)
      const next = confirm(carted)
      const price = CONFIG.equipment[kind]
      expect(next.cash, kind).toBe(RICH - price)
      expect(next.stats.spentOnEquipment, kind).toBe(price)
      expect(next.day.stats.spentOnEquipment, kind).toBe(price)
      const built = machinesOf(next.layout)
      expect(
        built.map((s) => s.machine),
        kind
      ).toEqual([kind])
      const [spot] = CONFIG.equipmentArea.spots
      expect(built[0]).toMatchObject({ x: spot.x, y: spot.y, facing: spot.facing, machine: kind })
      expect(built[0].slots).toBe(CONFIG.machines[kind].slots)
      expect(machineCounts(next.layout)[kind]).toBe(machineCounts(results.layout)[kind] + 1)
      // The next day runs without charging it again, and the campaign keeps it.
      const later = Array.from({ length: 40 }).reduce<GameState>((s) => tick(s, {}), next)
      expect(later.cash).toBe(next.cash)
      expect(later.stats.spentOnEquipment).toBe(price)
      expect(captureCampaign(next, lobby())?.machines).toEqual([
        { kind, id: built[0].id, x: spot.x, y: spot.y, facing: spot.facing },
      ])
      expect(isPlainJson(next)).toBe(true)
    }
  })

  it('numbers new machines and fills the spots in cart order', () => {
    let state = atResults()
    for (const kind of ['shaker', 'expressShaker', 'shaker'] as const) {
      state = ok(addMachine(state, kind, kind === 'expressShaker' ? 'p2' : 'p1'))
    }
    const next = confirm(state)
    // Built in the cart's order (the shop's order: shakers before express shakers).
    expect(machinesOf(next.layout).map((s) => [s.id, s.x, s.y, s.facing])).toEqual([
      ['shaker-2', 8, 3, 'west'],
      ['shaker-3', 8, 4, 'west'],
      ['express-shaker-1', 10, 3, 'north'],
    ])
    expect(next.stats.spentOnEquipment).toBe(
      CONFIG.equipment.shaker * 2 + CONFIG.equipment.expressShaker
    )
  })

  it('refuses a locked machine, one the cash can’t cover, and one with no room', () => {
    const locked = { ...atResults(), unlocks: startingUnlocks() }
    expect(startingUnlocks().machines).toEqual(['shaker', 'mixer', 'lidStation'])
    expect(addMachine(locked, 'expressShaker').ok).toBe(false)
    expect(addMachine(locked, 'shaker').ok).toBe(true)
    expect(addMachine(atResults(13, CONFIG.equipment.shaker - 1), 'shaker').ok).toBe(false)
    // Four one-tile machines fill the equipment area behind the desk; more go on the rest of the
    // staff floor (6.8: players may have moved things out of the way), until that's full too.
    let state = inBase(atResults())
    for (let i = 0; i < 4; i++) state = ok(addMachine(state, 'shaker'))
    let more = 0
    for (let refused = false; !refused;) {
      const next = addMachine(state, 'mixer')
      if (next.ok) {
        state = next.value
        more += 1
      } else {
        expect(next.reason).toMatch(/room/i)
        refused = true
      }
    }
    expect(more).toBeGreaterThan(0)
    const full = confirm(state)
    const areas = machinesOf(full.layout).map((s) => tileAt(full.layout, s.x, s.y)?.area)
    expect(areas.slice(0, 4)).toEqual(['equipment', 'equipment', 'equipment', 'equipment'])
    expect(areas.slice(4).every((area) => area !== 'equipment')).toBe(true)
    expect(reachProblem(full.layout)).toBeNull()
    // A dual shaker first leaves room for two more one-tile machines in the equipment area.
    let dual = ok(addMachine(inBase(atResults()), 'dualShaker'))
    dual = ok(addMachine(ok(addMachine(dual, 'shaker')), 'lidStation'))
    const built = confirm(dual)
    // The shaker takes the first spot; the dual shaker the two tiles at the east side.
    expect(machinesOf(built.layout).map((s) => [s.machine, s.x, s.y, s.width, s.height])).toEqual([
      ['shaker', 8, 3, 1, 1],
      ['dualShaker', 10, 3, 1, 2],
      ['lidStation', 8, 4, 1, 1],
    ])
  })

  it('shows the machines and the room left in the shop', () => {
    const state = ok(addMachine(inBase(atResults()), 'dualShaker'))
    const shop = selectDayHud(state, 'p1').shop!
    expect(shop.machines.map((m) => m.kind)).toEqual([...MACHINE_KINDS])
    expect(shop.machines.find((m) => m.kind === 'dualShaker')).toMatchObject({
      owned: 0,
      inCart: 1,
      price: CONFIG.equipment.dualShaker,
      unlocked: true,
    })
    expect(shop.machines.find((m) => m.kind === 'shaker')?.owned).toBe(1)
    // Two more in the equipment area, then the rest of the staff floor (6.8).
    expect(shop.machineRoom).toBe(6)
    const early = selectDayHud(inBase({ ...atResults(3), unlocks: startingUnlocks() }), 'p1').shop!
    expect(early.machines.find((m) => m.kind === 'autoLidHammer')).toMatchObject({
      unlocked: false,
      addProblem: 'Locked',
    })
    // Four in the equipment area and four more on the rest of the staff floor (6.8).
    expect(early.machineRoom).toBe(8)
    // With the warehouse (from day 1, 5.10) there's room for more on its floor.
    expect(selectDayHud(atResults(3), 'p1').shop!.machineRoom).toBe(18)
  })

  it('rebuilds bought machines from a campaign, in the order bought', () => {
    let state = atResults()
    for (const kind of ['autoLidHammer', 'dualShaker'] as const) state = ok(addMachine(state, kind))
    const next = confirm(state)
    const campaign = captureCampaign(next, lobby())!
    expect(campaign.machines.map((m) => m.kind)).toEqual(['dualShaker', 'autoLidHammer'])
    const loaded = createGameFromCampaign(1, campaign)
    expect(machinesOf(loaded.layout)).toEqual(machinesOf(next.layout))
  })
})

describe('where machines go', () => {
  const start = createGame(1).layout
  const combos: MachineKind[][] = [
    ['shaker', 'shaker', 'shaker', 'shaker'],
    ['dualShaker', 'mixer', 'autoLidHammer'],
    ['mixer', 'dualShaker', 'lidStation'],
    ['advancedMixer', 'expressShaker', 'dualShaker'],
    ['lidStation', 'mixer', 'shaker', 'expressShaker'],
  ]

  it('keeps every station, the queue, collection spots, opening and door reachable, at every shelf size', () => {
    const queue = queueSpots(start)
    const spots = collectionSpots(start)
    for (const [capacity, stage] of sampleShelfStages().entries()) {
      const shelved = withShelves(start, stage)
      for (const combo of combos) {
        const { layout, dropped } = withMachines(shelved, combo)
        const label = `${capacity}: ${combo.join(',')}`
        expect(dropped, label).toEqual([])
        expect(reachProblem(layout), label).toBeNull()
        for (const s of layout.stations.filter((st) => !isStart(st) && st.machine)) {
          for (const t of footprintTiles(s)) {
            expect(tileAt(layout, t.x, t.y)?.area, label).toBe('equipment')
          }
          for (const t of interactionTiles(s)) {
            expect(isSolidTile(layout, t.x, t.y), label).toBe(false)
          }
        }
        expect(queueSpots(layout)).toEqual(queue)
        expect(collectionSpots(layout)).toEqual(spots)
        // A shelf bought after the machines leaves them working too.
        expect(reachProblem(withShelves(withMachines(start, combo).layout, stage))).toBe(null)
      }
    }
  })

  it('says when there is no room, and never builds over another station', () => {
    const start = BASE_LAYOUT
    // The equipment area full, then the rest of the staff floor (6.8): no room anywhere.
    let fullArea = withMachines(start, ['shaker', 'shaker', 'shaker', 'shaker']).layout
    for (let next = withMachine(fullArea, 'shaker'); next; next = withMachine(fullArea, 'shaker')) {
      fullArea = next
    }
    expect(machinePlacement(fullArea, 'shaker')).toBeNull()
    expect(withMachine(fullArea, 'mixer')).toBeNull()
    expect(reachProblem(fullArea)).toBeNull()
    expect(machinesFit(start, ['dualShaker', 'shaker', 'shaker'])).toBe(true)
    const many = Array.from({ length: 40 }, () => 'shaker' as const)
    expect(machinesFit(start, many)).toBe(false)
    const tiles = new Set<string>()
    for (const s of fullArea.stations) {
      for (const t of footprintTiles(s)) {
        const key = `${t.x},${t.y}`
        expect(tiles.has(key), key).toBe(false)
        tiles.add(key)
      }
    }
  })

  it('gives each machine the focus from its own working spot, whatever else is built', () => {
    const sizes = [startingShelves(), fullShelves()]
    for (const [combo, shelves] of combos.flatMap((c) => sizes.map((n) => [c, n] as const))) {
      const base = openWith(combo, [], shelves)
      for (const s of base.layout.stations.filter((st) => st.machine && !isStart(st))) {
        const contents: Partial<CanContents> =
          s.type === 'shaker'
            ? full({ state: 'sealed', hammerTicks: hammerTicks(CONFIG) })
            : s.type === 'lidStation'
              ? full()
              : mixedBaseContents('matte')
        for (const spot of interactionTiles(s)) {
          const state: GameState = {
            ...base,
            cans: [testCan('can-1', held('p1'), contents)],
            players: base.players.map((p) =>
              p.id === 'p1' ? { ...p, x: center(spot.x), y: center(spot.y) } : p
            ),
          }
          const focus = findFocus(state, 'p1')
          const label = `${slotsOf(shelves)}: ${combo.join(',')} ${s.id} ${spot.x},${spot.y}`
          expect(focus?.stationId, label).toBe(s.id)
          expect(focus?.action).toBe('place')
        }
      }
    }
  })

  it('never shares a working spot with the shelf: every shelf slot is focused from its own spot', () => {
    const paint = finishedCanContents('BLU-02', 'matte')
    for (const combo of combos) {
      const base = openWith(combo, [], fullShelves())
      const machineSpots = new Set(
        base.layout.stations
          .filter((s) => s.machine)
          .flatMap((s) => interactionTiles(s).map((t) => `${t.x},${t.y}`))
      )
      for (const shelf of base.layout.stations.filter((s) => s.type === 'shelf')) {
        for (const spot of interactionTiles(shelf)) {
          expect(machineSpots.has(`${spot.x},${spot.y}`), `${shelf.id} ${spot.x},${spot.y}`).toBe(
            false
          )
          // Standing in the middle of the spot, with paint for the shelf: the shelf has the focus.
          const state: GameState = {
            ...base,
            cans: [testCan('can-1', held('p1'), paint)],
            players: base.players.map((p) =>
              p.id === 'p1' ? { ...p, x: center(spot.x), y: center(spot.y) } : p
            ),
          }
          expect(
            findFocus(state, 'p1'),
            `${combo.join(',')} ${shelf.id} ${spot.x},${spot.y}`
          ).toMatchObject({ stationId: shelf.id, action: 'place' })
        }
      }
    }
  })
})

/** Ticks until `done` holds, from `state` with no input (at most `limit`). */
function ticksUntil(state: GameState, done: (s: GameState) => boolean, limit = 2000) {
  let next = state
  for (let n = 0; n < limit; n++) {
    if (done(next)) return { ticks: n, state: next }
    next = tick(next, {})
  }
  throw new Error('never done')
}

describe('how each machine works', () => {
  const sealed = () => full({ state: 'sealed', hammerTicks: hammerTicks(CONFIG) })

  it('shakes in each shaker’s own time: express 10 s, standard and dual 15 s', () => {
    for (const kind of ['shaker', 'expressShaker'] as const) {
      const state = openWith([kind])
      const id = machinesOf(state.layout)[0].id
      const loaded = standAt(
        { ...state, cans: [testCan('can-1', held('p1'), sealed())], nextCanId: 2 },
        'p1',
        station(state, id)
      )
      const placed = step(loaded, { p1: { action: 'interact' } })
      expect(canOf(placed, 'can-1')).toMatchObject({ location: inSlot(id), state: 'shaking' })
      const { ticks, state: done } = ticksUntil(placed, (s) => shakingDone(canOf(s, 'can-1')))
      // Shaking from the tick after it went in.
      expect(ticks, kind).toBe(CONFIG.machines[kind].shakeSeconds! * CONFIG.tickRate)
      expect(canOf(done, 'can-1').shakeTicks).toBe(shakeTicks(CONFIG))
    }
  })

  it('shakes two cans at once in a dual shaker, both players loading it', () => {
    const state = openWith(['dualShaker'])
    const dual = machinesOf(state.layout)[0]
    const [first, second] = interactionTiles(dual)
    const start: GameState = {
      ...state,
      cans: [testCan('can-1', held('p1'), sealed()), testCan('can-2', held('p2'), sealed())],
      nextCanId: 3,
      players: state.players.map((p) =>
        p.id === 'p1'
          ? { ...p, x: center(first.x), y: center(first.y) }
          : { ...p, x: center(second.x), y: center(second.y) }
      ),
    }
    const both = step(start, { p1: { action: 'interact' }, p2: { action: 'interact' } })
    expect(both.cans.map((c) => [c.id, c.location, c.state])).toEqual([
      ['can-1', inSlot(dual.id, 0), 'shaking'],
      ['can-2', inSlot(dual.id, 1), 'shaking'],
    ])
    const { ticks } = ticksUntil(both, (s) => s.cans.every((c) => shakingDone(c)))
    expect(ticks).toBe(CONFIG.machines.dualShaker.shakeSeconds! * CONFIG.tickRate)
    expect(shakerGauges(both).map((g) => [g.stationId, g.slot])).toEqual([
      [dual.id, 0],
      [dual.id, 1],
    ])
  })

  it('uses two shakers at once, one for each player', () => {
    const state = openWith(['shaker'])
    const second = machinesOf(state.layout)[0]
    let both = standAt(standAt(state, 'p1', station(state, 'shaker-1')), 'p2', second)
    both = {
      ...both,
      cans: [testCan('can-1', held('p1'), sealed()), testCan('can-2', held('p2'), sealed())],
      nextCanId: 3,
    }
    const loaded = step(both, { p1: { action: 'interact' }, p2: { action: 'interact' } })
    expect(loaded.cans.map((c) => c.location)).toEqual([inSlot('shaker-1'), inSlot(second.id)])
    expect(machineStatuses(loaded).filter((m) => m.status === 'processing')).toHaveLength(2)
    const { state: done } = ticksUntil(loaded, (s) => s.cans.every((c) => shakingDone(c)))
    const out = step(done, { p1: { action: 'interact' }, p2: { action: 'interact' } })
    expect(out.cans.map((c) => [c.location, c.state])).toEqual([
      [held('p1'), 'finished'],
      [held('p2'), 'finished'],
    ])
  })

  it('pours faster in the advanced mixer (3 oz a second to 2)', () => {
    // 8.5 halved them (to 1.5 and 1 oz a second, as a can's pigments are half the can); the 8 oz
    // can doubled them back.
    const poured: number[] = []
    for (const kind of ['mixer', 'advancedMixer'] as const) {
      const opened = openWith([kind])
      const id = machinesOf(opened.layout)[0].id
      // A bought mixer's canisters start empty (5.10): a White cartridge installed.
      const state = {
        ...opened,
        front: {
          ...opened.front,
          canisters: [
            ...opened.front.canisters,
            { stationId: id, ounces: toOunces({ white: 16 }) },
          ],
        },
      }
      const can = testCan('can-1', inSlot(id), mixedBaseContents('matte'))
      let s = step(standAt({ ...state, cans: [can], nextCanId: 2 }, 'p1', station(state, id)), {
        p1: { action: 'interact' },
      })
      // White held until it's up to speed (5.11: the pour eases in), then half a second more.
      const easeIn = Math.round(CONFIG.mixing.pourEaseInSeconds * CONFIG.tickRate)
      for (let i = 0; i < easeIn; i++) s = step(s, { p1: { pour: 'white' } })
      const upToSpeed = canOf(s, 'can-1').ounces.white
      for (let i = 0; i < CONFIG.tickRate / 2; i++) s = step(s, { p1: { pour: 'white' } })
      // From the mixer's own canister; the warehouse is untouched.
      const canister = s.front.canisters.find((c) => c.stationId === id)!
      expect(canister.ounces.white).toBe(1600 - canOf(s, 'can-1').ounces.white)
      expect(s.stock).toEqual(state.stock)
      poured.push(canOf(s, 'can-1').ounces.white - upToSpeed)
    }
    // A tick pours whole hundredths: 2 oz a second is 10 a tick and 3 oz a second 15 (1 oz and
    // 1.5 oz in half a second).
    expect(poured).toEqual([
      (pourUnitsPerTick(CONFIG, CONFIG.machines.mixer.pourOuncesPerSecond) * CONFIG.tickRate) / 2,
      (pourUnitsPerTick(CONFIG, CONFIG.machines.advancedMixer.pourOuncesPerSecond) *
        CONFIG.tickRate) /
        2,
    ])
    expect(poured).toEqual([100, 150])
  })

  it('lids and seals a can by itself on the auto-lid hammer', () => {
    const state = openWith(['autoLidHammer'])
    const auto = machinesOf(state.layout)[0]
    const loaded = standAt(
      { ...state, cans: [testCan('can-1', held('p1'), full())], nextCanId: 2 },
      'p1',
      auto
    )
    expect(findFocus(loaded, 'p1')).toMatchObject({ stationId: auto.id, action: 'place' })
    expect(promptText('place', 'lidStation', null, 'autoLidHammer')).toMatch(/auto-lid hammer/)
    const placed = step(loaded, { p1: { action: 'interact' } })
    expect(canOf(placed, 'can-1')).toMatchObject({ location: inSlot(auto.id), state: 'looseLid' })
    expect(lidGauges(placed)[0]).toMatchObject({ stationId: auto.id, auto: true })
    // Nobody can take it off half sealed, or hammer it.
    const busy = step(placed, { p1: { action: 'interact', hold: true } })
    expect(canOf(busy, 'can-1').location).toEqual(inSlot(auto.id))
    const { ticks, state: sealedState } = ticksUntil(
      placed,
      (s) => canOf(s, 'can-1').state === 'sealed'
    )
    const expected = CONFIG.machines.autoLidHammer.sealSeconds! * CONFIG.tickRate
    expect(Math.abs(ticks + 1 - expected)).toBeLessThanOrEqual(1)
    expect(canOf(sealedState, 'can-1').hammerTicks).toBe(hammerTicks(CONFIG))
    expect(machineStatuses(sealedState).find((m) => m.stationId === auto.id)?.status).toBe(
      'complete'
    )
    const taken = step(sealedState, { p1: { action: 'interact' } })
    expect(canOf(taken, 'can-1').location).toEqual(held('p1'))
  })

  it('holds its work outside working hours', () => {
    const state = openWith(['expressShaker'])
    const id = machinesOf(state.layout)[0].id
    const shaking = testCan(
      'can-1',
      inSlot(id),
      full({ state: 'shaking', hammerTicks: hammerTicks(CONFIG) })
    )
    const closed: GameState = {
      ...state,
      cans: [shaking],
      day: { ...state.day, phase: 'lightsOut', ticksLeft: 1000 },
    }
    const later = ticksUntil(closed, () => true).state
    const after = Array.from({ length: 50 }).reduce<GameState>((s) => tick(s, {}), later)
    expect(canOf(after, 'can-1').shakeTicks).toBe(0)
    expect(machineStatuses(closed).find((m) => m.stationId === id)).toMatchObject({
      status: 'processing',
      paused: true,
    })
  })
})

describe('machine states', () => {
  it('says available, occupied, processing, complete, missing ingredients and invalid', () => {
    const status = (state: GameState, id: string, slot = 0) =>
      machineStatuses(state).find((m) => m.stationId === id && m.slot === slot)?.status
    const empty = openWith([])
    expect(machineStatuses(empty).map((m) => [m.stationId, m.kind, m.status])).toEqual([
      ['mixer-1', 'mixer', 'available'],
      ['lid-station-1', 'lidStation', 'available'],
      ['shaker-1', 'shaker', 'available'],
    ])
    const custom = toOunces({ white: 1, yellow: 1 })
    const states = openWith(
      ['dualShaker'],
      [
        testCan('can-1', inSlot('mixer-1'), {
          ...mixedBaseContents('matte'),
          // 7.2: short of any amount of any color.
          ounces: toOunces({ white: 0.8 }),
          state: 'mixing',
        }),
        testCan(
          'can-2',
          inSlot('lid-station-1'),
          full({ state: 'sealed', hammerTicks: hammerTicks(CONFIG) })
        ),
        testCan(
          'can-3',
          inSlot('shaker-1'),
          full({ state: 'shaking', hammerTicks: hammerTicks(CONFIG) })
        ),
        testCan(
          'can-4',
          inSlot('dual-shaker-1', 0),
          full({
            state: 'shaking',
            hammerTicks: hammerTicks(CONFIG),
            shakeTicks: shakeTicks(CONFIG),
          })
        ),
        testCan(
          'can-5',
          inSlot('dual-shaker-1', 1),
          full({ state: 'sealed', ounces: custom, hammerTicks: hammerTicks(CONFIG) })
        ),
      ]
    )
    expect(status(states, 'mixer-1')).toBe('occupied')
    expect(status(states, 'lid-station-1')).toBe('complete')
    expect(status(states, 'shaker-1')).toBe('processing')
    expect(status(states, 'dual-shaker-1', 0)).toBe('complete')
    expect(status(states, 'dual-shaker-1', 1)).toBe('invalid')
    // Its canisters empty (5.10), though the warehouse has plenty.
    const dry = { ...states, front: { ...states.front, canisters: [] } }
    expect(status(dry, 'mixer-1')).toBe('missingIngredients')
    expect(status({ ...dry, cans: [] }, 'mixer-1')).toBe('missingIngredients')
  })

  it('draws each machine as itself, and the net layout carries the machine', () => {
    const layout = withMachines(createGame(1).layout, ['expressShaker', 'dualShaker']).layout
    const express = layout.stations.find((s) => s.machine === 'expressShaker')!
    expect(stationKey(express)).toBe('station/expressShaker/1x1/west')
    expect(stationKey(station({ ...createGame(1), layout }, 'shaker-1'))).toBe(
      'station/shaker/1x1/south'
    )
    const sent = decodeLayout(JSON.parse(JSON.stringify(layout)))
    expect(sent).toEqual(layout)
    const tamper = (change: Partial<Station>) =>
      decodeLayout(
        JSON.parse(
          JSON.stringify({
            ...layout,
            stations: layout.stations.map((s) => (s.id === express.id ? { ...s, ...change } : s)),
          })
        )
      )
    expect(tamper({ machine: 'hoverShaker' as MachineKind })).toBeNull()
    expect(tamper({ machine: 'mixer' })).toBeNull()
    expect(tamper({ slots: 2 })).toBeNull()
    expect(() => tamper({ machine: { x: 1 } as unknown as MachineKind })).not.toThrow()
  })
})

describe('cans in bought machines', () => {
  const sealed = () => full({ state: 'sealed', hammerTicks: hammerTicks(CONFIG) })

  it('go back into the same machine when a saved campaign loads', async () => {
    const base = createGame(5)
    const layout = withMachines(base.layout, ['dualShaker', 'autoLidHammer', 'lidStation']).layout
    const shaking = full({ state: 'shaking', hammerTicks: hammerTicks(CONFIG), shakeTicks: 40 })
    const game: GameState = {
      ...base,
      layout,
      cans: [
        testCan('can-1', inSlot('dual-shaker-1', 1), shaking),
        testCan('can-2', inSlot('auto-lid-1'), sealed()),
        testCan('can-3', inSlot('lid-station-2'), sealed()),
        testCan('can-4', inSlot('lid-station-1'), sealed()),
      ],
      nextCanId: 5,
    }
    const campaign = captureCampaign(game, lobby())!
    expect(campaign.machines.map((m) => m.kind)).toEqual([
      'dualShaker',
      'autoLidHammer',
      'lidStation',
    ])
    const decoded = await decodeSaveCode(await encodeSaveCode({ ...sampleSave(), campaign }))
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const loaded = createGameFromCampaign(9, decoded.save.campaign)
    expect(machinesOf(loaded.layout)).toEqual(machinesOf(layout))
    expect(loaded.cans.map((c) => [c.location, c.state, c.shakeTicks])).toEqual([
      [inSlot('dual-shaker-1', 1), 'shaking', 40],
      [inSlot('auto-lid-1'), 'sealed', 0],
      [inSlot('lid-station-2'), 'sealed', 0],
      [inSlot('lid-station-1'), 'sealed', 0],
    ])
    expect(loaded.stats.waste).toBe(0)
  })

  it('never puts a can the auto-lid hammer could not seal into it', () => {
    const base = createGame(5)
    const layout = withMachines(base.layout, ['autoLidHammer']).layout
    const campaign = captureCampaign({ ...base, layout }, lobby())!
    // A full, unlidded can saved on the auto-lid (only a broken save has one) goes elsewhere.
    const loaded = createGameFromCampaign(9, {
      ...campaign,
      storedCans: [{ stationId: 'auto-lid-1', slot: 0, ...(full() as CanContents) }],
    })
    expect(loaded.cans).toHaveLength(1)
    expect(loaded.cans[0].location).not.toEqual(inSlot('auto-lid-1'))
  })

  it('are named by machine in the round-end review', () => {
    const state: GameState = {
      ...openWith(['shaker', 'expressShaker', 'autoLidHammer', 'lidStation']),
      cans: [
        testCan('can-1', inSlot('shaker-2'), sealed()),
        testCan('can-2', inSlot('express-shaker-1'), sealed()),
        testCan('can-3', inSlot('auto-lid-1'), sealed()),
        testCan('can-4', inSlot('lid-station-2'), sealed()),
        testCan('can-5', inSlot('shaker-1'), sealed()),
      ],
    }
    const review = selectReview({ ...state, day: { ...state.day, phase: 'results' } }, 'p1')
    expect(review.cans.map((c) => reviewCanPlace(c, 'Theo'))).toEqual([
      'in shaker 2',
      'in the express shaker',
      'on the auto-lid hammer',
      'at lid station 2',
      'in shaker 1',
    ])
  })

  it('names a can left at the base station in the round-end review (8.1)', () => {
    const state: GameState = {
      ...openWith([]),
      cans: [testCan('can-1', inSlot('base-station'), mixedBaseContents('satin'))],
    }
    const review = selectReview({ ...state, day: { ...state.day, phase: 'results' } }, 'p1')
    expect(review.cans.map((c) => reviewCanPlace(c, 'Theo'))).toEqual(['at the base station'])
  })
})
