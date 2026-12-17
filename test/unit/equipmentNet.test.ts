import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage } from '@/src/net'
import {
  CONFIG,
  MACHINE_KINDS,
  createGame,
  finishedCanContents,
  mixedBaseContents,
  hammerTicks,
  interactionTiles,
  machineCounts,
  shakingDone,
  startingUnlocks,
  toOunces,
  withMachines,
  type Can,
  type GameState,
  type MachineKind,
  type Station,
  type StoreLayout,
  type TilePoint,
  easedPourUnits,
  machineStatuses,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openGame } from './simHelpers'

/*
 * 4.1 in networked play: machines bought from both players' carts, built once on the host's
 * confirm and drawn by the guest from the layout it's sent, and both players working two shakers
 * at once.
 */

const ALL_MACHINES = { ...startingUnlocks(), machines: [...MACHINE_KINDS] }
const pack = (kind: MachineKind) => MACHINE_KINDS.indexOf(kind)
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

function atResults(cash = 5000): GameState {
  const base = createGame(5)
  return {
    ...base,
    cash,
    unlocks: ALL_MACHINES,
    day: { ...base.day, number: 13, phase: 'results', ticksLeft: null },
  }
}

function sealedCan(id: string, playerId: 'p1' | 'p2'): Can {
  return {
    id,
    ...finishedCanContents('WHT-01', 'matte'),
    state: 'sealed',
    hammerTicks: hammerTicks(CONFIG),
    shakeTicks: 0,
    location: { kind: 'player', playerId },
    assignment: null,
  }
}

const slotOf = (stationId: string, slot: number) => ({ kind: 'slot', stationId, slot }) as const
const held = (playerId: 'p1' | 'p2') => ({ kind: 'player', playerId }) as const

function stationIn(layout: StoreLayout, id: string): Station {
  const found = layout.stations.find((s) => s.id === id)
  if (!found) throw new Error(`no ${id}`)
  return found
}

/**
 * An open store with these machines bought and each player on a tile (`tiles`), p1 holding
 * sealed can-1 and p2 sealed can-2 (or the given cans).
 */
function standing(
  kinds: MachineKind[],
  tiles: (layout: StoreLayout) => Record<'p1' | 'p2', TilePoint>,
  cans: Can[] = [sealedCan('can-1', 'p1'), sealedCan('can-2', 'p2')]
): GameState {
  const base = openGame(1)
  const layout = withMachines(base.layout, kinds).layout
  const at = tiles(layout)
  return {
    ...base,
    layout,
    unlocks: ALL_MACHINES,
    players: base.players.map((p) => ({ ...p, x: center(at[p.id].x), y: center(at[p.id].y) })),
    cans,
    nextCanId: 3,
  }
}

describe('machines in networked play', () => {
  it('uses protocol 21 or later (machines)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(21)
  })

  it('takes a machine from the guest, and refuses malformed ones', () => {
    const decode = (cart: unknown) =>
      decodeGuestMessage(
        JSON.stringify({
          t: 'input',
          input: { seq: 1, moveX: 0, moveY: 0, action: 'cartChange', seenFocus: null, cart },
        })
      )
    const cart = { step: { day: 13, step: 'next' }, product: 'machine', pack: 2, delta: 1 }
    expect(decode(cart)).toMatchObject({ input: { action: 'cartChange', cart } })
    for (const bad of [
      { ...cart, product: 'machines' },
      { ...cart, pack: MACHINE_KINDS.length },
      { ...cart, pack: -1 },
      { ...cart, pack: 'shaker' },
    ]) {
      expect(decode(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  it("builds both players' machines once on the host's confirm, and the guest draws them", async () => {
    const pair = await netGamePair({ initialState: atResults(), config: CONFIG })
    await pair.run(200)
    const guest = pair.guest
    const step = { day: 13, step: 'next' as const }
    guest.sendPanel({
      kind: 'cartChange',
      step,
      product: 'machine',
      pack: pack('shaker'),
      delta: 1,
    })
    pair.host.sendPanel({
      kind: 'cartChange',
      step,
      product: 'machine',
      pack: pack('autoLidHammer'),
      delta: 1,
    })
    await pair.run(200)
    const price = CONFIG.equipment.shaker + CONFIG.equipment.autoLidHammer
    expect(guest.getHud().day.shop?.total).toBe(price)
    expect(guest.getHud().day.shop?.machines.find((m) => m.kind === 'shaker')?.inCart).toBe(1)
    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    }
    await pair.run(200)
    expect(pair.host.confirmDay()).toBeNull()
    await pair.run(300)
    const state = pair.host.state
    expect(state.day.number).toBe(14)
    expect(state.cash).toBe(5000 - price)
    expect(state.stats.spentOnEquipment).toBe(price)
    expect(machineCounts(state.layout)).toMatchObject({ shaker: 2, autoLidHammer: 1 })
    // The guest gets the new layout and draws from it, with the bought machines' states.
    const drawn = guest.getFrame().current
    expect(drawn.layout).toEqual(state.layout)
    expect(machineStatuses(drawn).map((l) => [l.stationId, l.status])).toEqual([
      ['mixer-1', 'available'],
      ['lid-station-1', 'available'],
      ['shaker-1', 'available'],
      ['shaker-2', 'available'],
      ['auto-lid-1', 'available'],
    ])
    expect(guest.getHud().cash).toBe(5000 - price)
    await pair.run(500)
    expect(pair.host.state.cash).toBe(5000 - price)
  })

  it('lets both players shake a can at once in two shakers', async () => {
    const base = openGame(1)
    const layout = withMachines(base.layout, ['shaker']).layout
    const second = layout.stations.find((s) => s.id === 'shaker-2')!
    const first = layout.stations.find((s) => s.id === 'shaker-1')!
    const at = (s: typeof first) => {
      const [t] = interactionTiles(s)
      return { x: center(t.x), y: center(t.y) }
    }
    const initialState: GameState = {
      ...base,
      layout,
      players: base.players.map((p) => ({ ...p, ...at(p.id === 'p1' ? first : second) })),
      cans: [sealedCan('can-1', 'p1'), sealedCan('can-2', 'p2')],
      nextCanId: 3,
    }
    const pair = await netGamePair({ initialState, config: CONFIG })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({ stationId: 'shaker-2', action: 'place' })
    pair.hostKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(300)
    const loaded = pair.host.state
    expect(loaded.cans.map((c) => [c.id, c.location, c.state])).toEqual([
      ['can-1', { kind: 'slot', stationId: 'shaker-1', slot: 0 }, 'shaking'],
      ['can-2', { kind: 'slot', stationId: 'shaker-2', slot: 0 }, 'shaking'],
    ])
    await pair.run(300)
    expect(
      machineStatuses(pair.guest.getFrame().current)
        .filter((l) => l.stationId.startsWith('shaker'))
        .map((l) => l.status)
    ).toEqual(['processing', 'processing'])
    await pair.run(CONFIG.machines.shaker.shakeSeconds! * 1000)
    expect(pair.host.state.cans.every((c) => shakingDone(c))).toBe(true)
    pair.hostKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(pair.host.state.cans.map((c) => [c.location, c.state])).toEqual([
      [{ kind: 'player', playerId: 'p1' }, 'finished'],
      [{ kind: 'player', playerId: 'p2' }, 'finished'],
    ])
    expect(pair.guest.getFrame().current.cans.map((c) => c.location.kind)).toEqual([
      'player',
      'player',
    ])
  })

  it('lets both players load the two slots of one dual shaker', async () => {
    const pair = await netGamePair({
      initialState: standing(['dualShaker'], (layout) => {
        const [a, b] = interactionTiles(stationIn(layout, 'dual-shaker-1'))
        return { p1: a, p2: b }
      }),
      config: CONFIG,
    })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({
      stationId: 'dual-shaker-1',
      slot: 1,
      action: 'place',
      machine: 'dualShaker',
    })
    pair.hostKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(600)
    expect(pair.host.state.cans.map((c) => [c.id, c.location, c.state])).toEqual([
      ['can-1', slotOf('dual-shaker-1', 0), 'shaking'],
      ['can-2', slotOf('dual-shaker-1', 1), 'shaking'],
    ])
    expect(
      machineStatuses(pair.guest.getFrame().current)
        .filter((l) => l.stationId === 'dual-shaker-1')
        .map((l) => l.status)
    ).toEqual(['processing', 'processing'])
    await pair.run(CONFIG.machines.dualShaker.shakeSeconds! * 1000)
    expect(pair.host.state.cans.every((c) => shakingDone(c))).toBe(true)
    pair.hostKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(pair.host.state.cans.map((c) => c.location)).toEqual([held('p1'), held('p2')])
  })

  it("runs the express shaker's 10 s for the guest, and the guest sees it done", async () => {
    const pair = await netGamePair({
      initialState: standing(['expressShaker'], (layout) => ({
        p1: { x: 4, y: 3 },
        p2: interactionTiles(stationIn(layout, 'express-shaker-1'))[0],
      })),
      config: CONFIG,
    })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({
      stationId: 'express-shaker-1',
      action: 'place',
      machine: 'expressShaker',
    })
    pair.guestKeys.press('interact')
    await pair.run(300)
    const started = pair.host.state.tick
    expect(pair.host.state.cans.find((c) => c.id === 'can-2')?.location).toEqual(
      slotOf('express-shaker-1', 0)
    )
    // Not done a second before its 10 s; done by then, on the host and on the guest's screen.
    await pair.run(CONFIG.machines.expressShaker.shakeSeconds! * 1000 - 1300)
    const can = () => pair.host.state.cans.find((c) => c.id === 'can-2')!
    expect(shakingDone(can())).toBe(false)
    await pair.run(1500)
    expect(shakingDone(can())).toBe(true)
    expect(pair.host.state.tick - started).toBeLessThan(
      CONFIG.machines.shaker.shakeSeconds! * CONFIG.tickRate
    )
    await pair.run(300)
    const seen = pair.guest.getFrame().current.cans.find((c) => c.id === 'can-2')!
    expect(shakingDone(seen)).toBe(true)
    expect(pair.guest.getHud().focus).toMatchObject({ action: 'pickUp' })
  })

  it('lets the guest pour at the advanced mixer panel, twice as fast', async () => {
    const base: Can = {
      id: 'can-2',
      ...mixedBaseContents('matte'),
      location: held('p2'),
      assignment: null,
    }
    const stood = standing(
      ['advancedMixer'],
      (layout) => ({
        p1: { x: 4, y: 3 },
        p2: interactionTiles(stationIn(layout, 'advanced-mixer-1'))[0],
      }),
      [base]
    )
    // A bought mixer's canisters start empty (5.10): a White cartridge installed.
    const initialState = {
      ...stood,
      front: {
        ...stood.front,
        canisters: [
          ...stood.front.canisters,
          { stationId: 'advanced-mixer-1', ounces: toOunces({ white: 16 }) },
        ],
      },
    }
    const pair = await netGamePair({ initialState, config: CONFIG })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({
      stationId: 'advanced-mixer-1',
      machine: 'advancedMixer',
    })
    // One press puts the can in and opens the panel.
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(pair.host.state.players.find((p) => p.id === 'p2')?.mixerLock).toMatchObject({
      stationId: 'advanced-mixer-1',
    })
    const canister = () =>
      pair.host.state.front.canisters.find((c) => c.stationId === 'advanced-mixer-1')!.ounces
    const white = canister().white
    const warehouse = pair.host.state.stock
    // Holding White: 3 oz a second at the advanced mixer (15 hundredths a tick).
    // 8.5 halved it (to 1.5 oz a second); the 8 oz can doubled it back.
    pair.guest.setPour('white')
    await pair.run(1000)
    pair.guest.setPour(null)
    await pair.run(400)
    const can = pair.host.state.cans.find((c) => c.id === 'can-2')!
    expect(can.location).toEqual(slotOf('advanced-mixer-1', 0))
    // Every held tick poured once, easing in and out (5.11).
    const holds = Array.from({ length: 40 }, (_, n) => easedPourUnits(n + 1, 15))
    expect(holds).toContain(can.ounces.white)
    // At least 2.4 oz (8.5: 1.2 oz at the slower rate, from 2.3; doubled with the 8 oz can).
    expect(can.ounces.white).toBeGreaterThanOrEqual(toOunces({ white: 2.4 }).white)
    // From the mixer's canister; the warehouse is untouched.
    expect(canister().white).toBe(white - can.ounces.white)
    expect(pair.host.state.stock).toEqual(warehouse)
    expect(pair.guest.getFrame().current.cans.find((c) => c.id === 'can-2')?.ounces).toEqual(
      can.ounces
    )
  })

  it('lets the guest put a can on the auto-lid hammer and take it off sealed', async () => {
    const full: Can = { ...sealedCan('can-2', 'p2'), state: 'mixing', hammerTicks: 0 }
    const pair = await netGamePair({
      initialState: standing(
        ['autoLidHammer'],
        (layout) => ({
          p1: { x: 4, y: 3 },
          p2: interactionTiles(stationIn(layout, 'auto-lid-1'))[0],
        }),
        [full]
      ),
      config: CONFIG,
    })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({
      stationId: 'auto-lid-1',
      action: 'place',
      machine: 'autoLidHammer',
    })
    pair.guestKeys.press('interact')
    await pair.run(300)
    const can = () => pair.host.state.cans.find((c) => c.id === 'can-2')!
    expect(can().location).toEqual(slotOf('auto-lid-1', 0))
    expect(['looseLid', 'hammering']).toContain(can().state)
    // Pressing again before it's sealed doesn't take it off.
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(can().location).toEqual(slotOf('auto-lid-1', 0))
    await pair.run(CONFIG.machines.autoLidHammer.sealSeconds! * 1000)
    expect(can()).toMatchObject({ state: 'sealed', hammerTicks: hammerTicks(CONFIG) })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({ stationId: 'auto-lid-1', action: 'pickUp' })
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(can()).toMatchObject({ location: held('p2'), state: 'sealed' })
    expect(pair.host.state.cans).toHaveLength(1)
  })
})
