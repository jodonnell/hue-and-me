import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage } from '@/src/net'
import {
  CONFIG,
  MACHINE_KINDS,
  createGame,
  startingUnlocks,
  materialCost,
  toOunces,
  withMachines,
  type Direction,
  type GameState,
  type StoreLayout,
} from '@/src/sim'
import { createProductionPanels } from '@/src/session'
import { netGamePair } from './netGameHelpers'
import { testCan } from './simHelpers'

/*
 * 4.2 in networked play: either player moves a machine between days, the host checks the move
 * and both players see the same layout (in the HUD's grid and in the drawn store).
 */

function atResults(): GameState {
  const base = createGame(5)
  return {
    ...base,
    cash: 5000,
    unlocks: { ...startingUnlocks(), machines: [...MACHINE_KINDS] },
    layout: withMachines(base.layout, ['shaker', 'shaker']).layout,
    day: { ...base.day, number: 13, phase: 'results', ticksLeft: null },
  }
}

function placeOf(layout: StoreLayout, id: string) {
  const s = layout.stations.find((st) => st.id === id)
  return s && [s.x, s.y, s.facing]
}

const step = { day: 13, step: 'next' as const }

describe('arranging machines in networked play', () => {
  it('uses protocol 22 or later (machine moves; 31: anything inside moves)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(31)
  })

  it('decodes a guest’s machine move and refuses malformed ones', () => {
    const decode = (action: string, machine: unknown, seenFocus: unknown = null) =>
      decodeGuestMessage(
        JSON.stringify({
          t: 'input',
          input: { seq: 1, moveX: 0, moveY: 0, action, seenFocus, machine },
        })
      )
    const machine = { step, stationId: 'shaker-2', x: 10, y: 3, facing: 'north' }
    expect(decode('moveMachine', machine)).toEqual({
      t: 'input',
      input: { seq: 1, moveX: 0, moveY: 0, action: 'moveMachine', seenFocus: null, machine },
    })
    for (const bad of [
      undefined,
      null,
      'shaker-2',
      { ...machine, step: { day: 13, step: 'later' } },
      { ...machine, stationId: 7 },
      { ...machine, stationId: '__proto__' },
      { ...machine, x: -1 },
      { ...machine, x: 64 },
      { ...machine, y: '3' },
      { ...machine, facing: 'up' },
    ]) {
      expect(decode('moveMachine', bad), JSON.stringify(bad)).toBeNull()
    }
    // A move carries no focus.
    expect(
      decode('moveMachine', machine, { stationId: 'shaker-2', slot: 0, action: 'place' })
    ).toBeNull()
  })

  it('applies moves from both players once, and both see the same layout', async () => {
    const pair = await netGamePair({ initialState: atResults(), config: CONFIG })
    await pair.run(200)
    const guest = pair.guest
    // Both ready: a move clears the marks.
    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    }
    await pair.run(200)
    expect(pair.host.state.day.ready).toHaveLength(2)

    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'shaker-2', x: 10, y: 3, facing: 'north' },
    })
    await pair.run(300)
    expect(placeOf(pair.host.state.layout, 'shaker-2')).toEqual([10, 3, 'north'])
    expect(pair.host.state.day.ready).toEqual([])
    expect(guest.getFrame().current.layout).toEqual(pair.host.state.layout)
    expect(guest.getHud().day.arrange).toEqual(pair.host.getHud().day.arrange)
    expect(guest.getHud().day.arrange?.stations.find((s) => s.id === 'shaker-2')).toMatchObject({
      x: 10,
      y: 3,
      facing: 'north',
    })

    // The host turns the other; the guest sees it.
    pair.host.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'shaker-3', x: 10, y: 4, facing: 'west' },
    })
    await pair.run(300)
    expect(placeOf(guest.getFrame().current.layout, 'shaker-3')).toEqual([10, 4, 'west'])

    // A move the host refuses (onto another machine) changes nothing for either player.
    const before = pair.host.state.layout
    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'shaker-2', x: 10, y: 4, facing: 'west' },
    })
    await pair.run(300)
    expect(pair.host.state.layout).toBe(before)
    expect(guest.getFrame().current.layout).toEqual(before)

    // After the next day opens, a late move is ignored.
    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: step })
    }
    await pair.run(200)
    expect(pair.host.confirmDay()).toBeNull()
    await pair.run(200)
    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'shaker-2', x: 8, y: 3, facing: 'west' },
    })
    await pair.run(300)
    expect(placeOf(pair.host.state.layout, 'shaker-2')).toEqual([10, 3, 'north'])
  })

  it('6.8: the guest moves a starting machine and a shelf with cans, the host a warehouse rack; both see it', async () => {
    const base = atResults()
    const shelfCan = testCan(
      'can-1',
      { kind: 'slot', stationId: 'shelf-1', slot: 1 },
      { sheen: 'matte', cost: materialCost(toOunces({}), 'matte') }
    )
    const poured = toOunces({ white: 2 })
    const mixerCan = testCan(
      'can-2',
      { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      { sheen: 'matte', ounces: poured, state: 'mixing', cost: materialCost(poured, 'matte') }
    )
    const initialState = { ...base, cans: [shelfCan, mixerCan], nextCanId: 3 }
    const pair = await netGamePair({ initialState, config: CONFIG })
    await pair.run(200)
    const guest = pair.guest
    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'mixer-1', x: 3, y: 3, facing: 'south' },
    })
    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'shelf-1', x: 5, y: 3, facing: 'west' },
    })
    pair.host.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'can-cases', x: 16, y: 5, facing: 'north' },
    })
    await pair.run(400)
    const host = pair.host.state.layout
    expect(placeOf(host, 'mixer-1')).toEqual([3, 3, 'south'])
    expect(placeOf(host, 'shelf-1')).toEqual([5, 3, 'west'])
    expect(placeOf(host, 'can-cases')).toEqual([16, 5, 'north'])
    // The cans go with their stations, on both screens.
    expect(pair.host.state.cans.map((c) => c.location)).toEqual([
      shelfCan.location,
      mixerCan.location,
    ])
    expect(guest.getFrame().current.layout).toEqual(host)
    expect(guest.getFrame().current.cans.map((c) => c.location)).toEqual([
      shelfCan.location,
      mixerCan.location,
    ])
    expect(guest.getHud().day.arrange).toEqual(pair.host.getHud().day.arrange)
    // The desk stays put, whoever asks.
    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'register', x: 3, y: 4, facing: 'south' },
    })
    await pair.run(300)
    expect(pair.host.state.layout).toBe(host)
  })

  it('6.8: a guest’s second move sent before the first one’s snapshot is checked against the layout the first makes', async () => {
    // Slow enough that the guest sends both moves before any snapshot with the first comes back.
    const pair = await netGamePair({
      initialState: atResults(),
      config: CONFIG,
      conditions: { latencyMs: 150 },
    })
    await pair.run(400)
    const guest = pair.guest
    const start = pair.host.state.layout
    const [x2, y2, facing2] = placeOf(start, 'shaker-2')! as [number, number, Direction]
    expect(guest.getHud().day.arrange?.waiting).toBe(false)

    // Shaker 2 goes to (10, 3); shaker 3 into the place shaker 2 left.
    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'shaker-2', x: 10, y: 3, facing: 'north' },
    })
    // Waiting from the press: the plan holds back until the layout has the move.
    expect(guest.getHud().day.arrange?.waiting).toBe(true)
    await pair.run(40)
    expect(placeOf(guest.getFrame().current.layout, 'shaker-2')).toEqual([x2, y2, facing2])
    expect(guest.getHud().day.arrange?.waiting).toBe(true)
    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'shaker-3', x: x2, y: y2, facing: facing2 },
    })
    // And one the first move makes impossible: onto shaker 2's new place.
    guest.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'mixer-1', x: 10, y: 3, facing: 'north' },
    })
    await pair.run(40)
    // None of them is back yet.
    expect(placeOf(guest.getFrame().current.layout, 'shaker-2')).toEqual([x2, y2, facing2])
    expect(guest.getHud().day.arrange?.waiting).toBe(true)
    expect(guest.getHud().day.arrange?.refused).toBeNull()

    await pair.run(600)
    const host = pair.host.state.layout
    expect(placeOf(host, 'shaker-2')).toEqual([10, 3, 'north'])
    expect(placeOf(host, 'shaker-3')).toEqual([x2, y2, facing2])
    expect(placeOf(host, 'mixer-1')).toEqual(placeOf(start, 'mixer-1'))
    expect(guest.getFrame().current.layout).toEqual(host)
    // The refused one says why, to the guest who sent it (in the plan and the HUD's notice).
    const arrange = guest.getHud().day.arrange
    expect(arrange?.waiting).toBe(false)
    expect(arrange?.refused).toMatchObject({
      stationId: 'mixer-1',
      x: 10,
      y: 3,
      facing: 'north',
      text: "Couldn't move the mixer: something is already there.",
    })
    expect(guest.getHud().notice).toBe(arrange?.refused?.text)
    // The host made no mistake of its own: nothing to say there.
    expect(pair.host.getHud().day.arrange?.refused).toBeNull()
  })

  it('6.8: the host’s own refused move says why too', async () => {
    const pair = await netGamePair({ initialState: atResults(), config: CONFIG })
    await pair.run(200)
    const [x3, y3] = placeOf(pair.host.state.layout, 'shaker-3')! as [number, number]
    pair.host.sendPanel({
      kind: 'moveMachine',
      move: { step, stationId: 'shaker-2', x: x3, y: y3, facing: 'west' },
    })
    expect(pair.host.getHud().day.arrange?.waiting).toBe(true)
    await pair.run(100)
    expect(pair.host.getHud().day.arrange).toMatchObject({
      waiting: false,
      refused: {
        stationId: 'shaker-2',
        text: "Couldn't move the shaker: something is already there.",
      },
    })
    expect(pair.guest.getHud().day.arrange?.refused).toBeNull()
  })

  it('6.8: a move that was not made but would be allowed now says to try again', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    const state = atResults()
    const [x, y] = placeOf(state.layout, 'shaker-3')! as [number, number]
    // Refused for a reason that still holds: says why.
    panels.settleMove({ step, stationId: 'shaker-2', x, y, facing: 'west' }, state)
    expect(panels.moveRefusal?.text).toBe("Couldn't move the shaker: something is already there.")
    // Not made, though it would be allowed now (what was in the way has gone).
    panels.settleMove({ step, stationId: 'mixer-1', x: 3, y: 3, facing: 'south' }, state)
    expect(panels.moveRefusal).toMatchObject({ id: 2, text: "The mixer wasn't moved; try again." })
    expect(panels.notice).toBe("The mixer wasn't moved; try again.")
  })
})
