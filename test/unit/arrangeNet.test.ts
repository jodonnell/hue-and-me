import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage } from '@/src/net'
import {
  CONFIG,
  MACHINE_KINDS,
  createGame,
  startingUnlocks,
  withMachines,
  type GameState,
  type StoreLayout,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'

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
  it('uses protocol 22 or later (machine moves)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(22)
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
})
