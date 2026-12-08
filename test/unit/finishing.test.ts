import { finishedCanContents } from '@/src/sim/cans'
import { CONFIG, hammerTicks, shakeTicks } from '@/src/sim/config'
import { placeProblem } from '@/src/sim/finishing'
import { tick } from '@/src/sim/game'
import { canInSlot, carriedCan, findFocus, unavailableReason } from '@/src/sim/interaction'
import { materialCost, toOunces } from '@/src/sim/paint'
import type {
  Can,
  CanContents,
  GameState,
  PlayerId,
  PlayerInput,
  Station,
  TickInputs,
} from '@/src/sim/types'
import { gameWithPlayers, testCan } from './simHelpers'

/*
 * The lid station (5500, 2000) and the shaker (7500, 2000) in the real starting store, both worked
 * from the south.
 */

const AT_LID = { x: 5500, y: 2400 }
const NEAR_LID = { x: 5900, y: 2500 }
const AT_SHAKER = { x: 7500, y: 2400 }
const NEAR_SHAKER = { x: 7100, y: 2500 }
const PARKED = { x: 11500, y: 4500 }
const LID_SLOT = { kind: 'slot', stationId: 'lid-station-1', slot: 0 } as const
const SHAKER_SLOT = { kind: 'slot', stationId: 'shaker-1', slot: 0 } as const
const HAMMER = hammerTicks(CONFIG)
const SHAKE = shakeTicks(CONFIG)

function station(id: string): Station {
  const found = CONFIG.store.stations.find((s) => s.id === id)
  if (!found) throw new Error(id)
  return found
}

function game(p1: { x: number; y: number }, p2 = PARKED, cans: Can[] = []): GameState {
  return { ...gameWithPlayers(CONFIG, { p1, p2 }), cans, nextCanId: cans.length + 1 }
}

/** A full can of White with a sheen: what the mixer makes, ready for a lid. */
function fullContents(extra: Partial<CanContents> = {}): Partial<CanContents> {
  const ounces = toOunces({ white: 4 })
  return { sheen: 'matte', ounces, state: 'mixing', cost: materialCost(ounces, 'matte'), ...extra }
}

function held(playerId: PlayerId, contents: Partial<CanContents> = {}, id = 'can-1'): Can {
  return testCan(id, { kind: 'player', playerId }, contents)
}

function sealedContents(): Partial<CanContents> {
  return fullContents({ state: 'sealed', hammerTicks: HAMMER })
}

/** One tick: each player's input, given as a command and/or holding interact. */
function step(
  state: GameState,
  inputs: Partial<Record<PlayerId, { action?: PlayerInput['action']; hold?: boolean }>> = {}
): GameState {
  const tickInputs: TickInputs = {}
  for (const [id, input] of Object.entries(inputs) as [PlayerId, Partial<PlayerInput>][]) {
    tickInputs[id] = { moveX: 0, moveY: 0, ...input }
  }
  return tick(state, tickInputs)
}

function run(state: GameState, ticks: number, inputs: Parameters<typeof step>[1] = {}) {
  let next = state
  for (let i = 0; i < ticks; i++) next = step(next, inputs)
  return next
}

function lidCan(state: GameState): Can | undefined {
  return canInSlot(state, 'lid-station-1', 0)
}

function shakerCan(state: GameState): Can | undefined {
  return canInSlot(state, 'shaker-1', 0)
}

describe('the lid station', () => {
  it('takes 2.5 s (50 ticks) of hammering, the shaker 15 s (300 ticks)', () => {
    expect(HAMMER).toBe(50)
    expect(SHAKE).toBe(300)
  })

  it.each([
    ['an empty can without a sheen', {}, 'Needs a sheen.'],
    [
      'an empty can with a sheen',
      { sheen: 'matte', cost: materialCost(toOunces({}), 'matte') },
      'Fill the can before lidding.',
    ],
    [
      'a part-filled can',
      {
        sheen: 'matte',
        state: 'mixing',
        ounces: toOunces({ white: 3 }),
        cost: materialCost(toOunces({ white: 3 }), 'matte'),
      },
      'Fill the can before lidding.',
    ],
    ['a sealed can', sealedContents(), 'Already sealed.'],
  ] as [string, Partial<CanContents>, string][])(
    'refuses %s, saying why, and keeps it in the player’s hands',
    (_name, contents, reason) => {
      const state = game(AT_LID, PARKED, [held('p1', contents)])
      const focus = findFocus(state, 'p1')
      expect(focus).toEqual({ stationId: 'lid-station-1', slot: 0, action: 'unavailable' })
      expect(unavailableReason(state, 'p1', focus)).toBe(reason)
      const next = step(state, { p1: { action: 'pickUpPlace' } })
      expect(next.cans).toEqual(state.cans)
      // Interact does nothing either.
      expect(step(state, { p1: { action: 'interact', hold: true } }).cans).toEqual(state.cans)
    }
  )

  it('takes a full can with a sheen, then interact puts a loose lid on', () => {
    let state = game(AT_LID, PARKED, [held('p1', fullContents())])
    expect(findFocus(state, 'p1')?.action).toBe('place')
    state = step(state, { p1: { action: 'pickUpPlace' } })
    expect(lidCan(state)?.state).toBe('mixing')
    expect(findFocus(state, 'p1')).toEqual({
      stationId: 'lid-station-1',
      slot: 0,
      action: 'putLid',
    })
    state = step(state, { p1: { action: 'interact' } })
    expect(lidCan(state)).toMatchObject({ state: 'looseLid', hammerTicks: 0 })
    expect(findFocus(state, 'p1')?.action).toBe('hammer')
  })

  it('press and hold puts the lid on, then seals it after exactly 50 ticks of holding', () => {
    let state = game(AT_LID, PARKED, [testCan('can-1', LID_SLOT, fullContents())])
    state = step(state, { p1: { action: 'interact', hold: true } })
    expect(lidCan(state)).toMatchObject({ state: 'looseLid', hammerTicks: 0 })
    state = run(state, HAMMER - 1, { p1: { hold: true } })
    expect(lidCan(state)).toMatchObject({ state: 'hammering', hammerTicks: HAMMER - 1 })
    state = step(state, { p1: { hold: true } })
    expect(lidCan(state)).toMatchObject({ state: 'sealed', hammerTicks: HAMMER })
    // Holding on does nothing more; the sealed can is only picked up.
    expect(findFocus(state, 'p1')?.action).toBe('pickUp')
    expect(step(state, { p1: { hold: true } }).cans).toEqual(state.cans)
  })

  it('pauses when interact is let go and keeps the progress', () => {
    let state = game(AT_LID, PARKED, [
      testCan('can-1', LID_SLOT, fullContents({ state: 'looseLid' })),
    ])
    state = run(state, 20, { p1: { hold: true } })
    expect(lidCan(state)?.hammerTicks).toBe(20)
    state = run(state, 30)
    expect(lidCan(state)).toMatchObject({ state: 'hammering', hammerTicks: 20 })
    state = run(state, HAMMER - 20, { p1: { hold: true } })
    expect(lidCan(state)?.state).toBe('sealed')
  })

  it('pauses when the player walks away while holding', () => {
    let state = game(AT_LID, PARKED, [
      testCan('can-1', LID_SLOT, fullContents({ state: 'looseLid' })),
    ])
    state = run(state, 10, { p1: { hold: true } })
    // Walking south out of reach, still holding.
    for (let i = 0; i < 10; i++) {
      state = tick(state, { p1: { moveX: 0, moveY: 1, action: 'none', hold: true } })
    }
    const progress = lidCan(state)?.hammerTicks ?? 0
    expect(progress).toBeLessThan(20)
    expect(findFocus(state, 'p1')).toBeNull()
    state = run(state, 20, { p1: { hold: true } })
    expect(lidCan(state)?.hammerTicks).toBe(progress)
  })

  it('lets the other player carry on where the first stopped', () => {
    let state = game(AT_LID, NEAR_LID, [
      testCan('can-1', LID_SLOT, fullContents({ state: 'looseLid' })),
    ])
    expect(findFocus(state, 'p2')?.action).toBe('hammer')
    state = run(state, 30, { p1: { hold: true } })
    state = run(state, HAMMER - 31, { p2: { hold: true } })
    expect(lidCan(state)).toMatchObject({ state: 'hammering', hammerTicks: HAMMER - 1 })
    state = step(state, { p2: { hold: true } })
    expect(lidCan(state)?.state).toBe('sealed')
  })

  it('does not go faster with both players hammering at once', () => {
    let state = game(AT_LID, NEAR_LID, [
      testCan('can-1', LID_SLOT, fullContents({ state: 'looseLid' })),
    ])
    state = run(state, HAMMER - 1, { p1: { hold: true }, p2: { hold: true } })
    expect(lidCan(state)).toMatchObject({ state: 'hammering', hammerTicks: HAMMER - 1 })
    state = step(state, { p1: { hold: true }, p2: { action: 'interact', hold: true } })
    expect(lidCan(state)?.state).toBe('sealed')
  })

  it('counts a press as one tick of hammering, once per tick', () => {
    let state = game(AT_LID, PARKED, [
      testCan('can-1', LID_SLOT, fullContents({ state: 'looseLid' })),
    ])
    state = step(state, { p1: { action: 'interact' } })
    expect(lidCan(state)?.hammerTicks).toBe(1)
    state = step(state, { p1: { action: 'interact', hold: true } })
    expect(lidCan(state)?.hammerTicks).toBe(2)
  })

  it('does not count a press refused for a stale seen focus', () => {
    const state = game(AT_LID, PARKED, [
      testCan('can-1', LID_SLOT, fullContents({ state: 'looseLid' })),
    ])
    const hammer = { stationId: 'lid-station-1', slot: 0, action: 'hammer' } as const
    const stale = tick(state, {
      p1: { moveX: 0, moveY: 0, action: 'interact', seenFocus: { ...hammer, action: 'putLid' } },
    })
    expect(lidCan(stale)?.hammerTicks).toBe(0)
    const seen = tick(state, { p1: { moveX: 0, moveY: 0, action: 'interact', seenFocus: hammer } })
    expect(lidCan(seen)?.hammerTicks).toBe(1)
    // Holding still hammers, whatever the press saw.
    const held = tick(state, {
      p1: {
        moveX: 0,
        moveY: 0,
        action: 'interact',
        seenFocus: { ...hammer, action: 'putLid' },
        hold: true,
      },
    })
    expect(lidCan(held)?.hammerTicks).toBe(1)
  })

  it('keeps hammering progress with the can when it is carried off and brought back', () => {
    let state = game(AT_LID, PARKED, [
      testCan('can-1', LID_SLOT, fullContents({ state: 'looseLid' })),
    ])
    state = run(state, 15, { p1: { hold: true } })
    state = step(state, { p1: { action: 'pickUpPlace' } })
    expect(carriedCan(state, 'p1')).toMatchObject({ state: 'hammering', hammerTicks: 15 })
    // Holding interact with the can in hands hammers nothing.
    state = run(state, 5, { p1: { hold: true } })
    expect(carriedCan(state, 'p1')?.hammerTicks).toBe(15)
    expect(findFocus(state, 'p1')?.action).toBe('place')
    state = step(state, { p1: { action: 'pickUpPlace' } })
    state = run(state, HAMMER - 15, { p1: { hold: true } })
    expect(lidCan(state)?.state).toBe('sealed')
  })

  it('lets the partner take the can away mid-hammer without hammering anything else', () => {
    let state = game(AT_LID, NEAR_LID, [
      testCan('can-1', LID_SLOT, fullContents({ state: 'looseLid' })),
    ])
    state = run(state, 5, { p1: { hold: true } })
    state = step(state, { p1: { hold: true }, p2: { action: 'pickUpPlace' } })
    // p2's pick-up ran first in the tick's commands, so p1's hold found no can.
    expect(carriedCan(state, 'p2')).toMatchObject({ hammerTicks: 5 })
    expect(state.cans).toHaveLength(1)
  })
})

describe('the shaker', () => {
  it.each([
    ['an empty can', {}],
    ['a can being mixed', fullContents()],
    ['a loose lid', fullContents({ state: 'looseLid' })],
    ['a part-hammered lid', fullContents({ state: 'hammering', hammerTicks: 10 })],
  ] as [string, Partial<CanContents>][])('refuses %s: seal the can first', (_name, contents) => {
    const state = game(AT_SHAKER, PARKED, [held('p1', contents)])
    const focus = findFocus(state, 'p1')
    expect(focus).toEqual({ stationId: 'shaker-1', slot: 0, action: 'unavailable' })
    expect(unavailableReason(state, 'p1', focus)).toBe('Seal the can first.')
    expect(step(state, { p1: { action: 'pickUpPlace' } }).cans).toEqual(state.cans)
  })

  it('refuses finished paint', () => {
    const can = testCan(
      'can-1',
      { kind: 'player', playerId: 'p1' },
      finishedCanContents('WHT-01', 'matte')
    )
    expect(placeProblem(station('shaker-1'), can)).toBe('Already shaken.')
    const state = game(AT_SHAKER, PARKED, [can])
    expect(unavailableReason(state, 'p1', findFocus(state, 'p1'))).toBe('Already shaken.')
  })

  it('says it is busy to a player carrying another can', () => {
    const state = game(AT_SHAKER, PARKED, [
      testCan('can-1', SHAKER_SLOT, fullContents({ state: 'shaking', hammerTicks: HAMMER })),
      held('p1', sealedContents(), 'can-2'),
    ])
    const focus = findFocus(state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(state, 'p1', focus)).toBe('Shaker is busy.')
    const next = step(state, { p1: { action: 'pickUpPlace' } })
    expect(carriedCan(next, 'p1')?.id).toBe('can-2')
    expect(shakerCan(next)?.id).toBe('can-1')
  })

  it('starts on a sealed can and runs exactly 300 ticks unattended', () => {
    let state = game(AT_SHAKER, PARKED, [held('p1', sealedContents())])
    expect(findFocus(state, 'p1')?.action).toBe('place')
    state = step(state, { p1: { action: 'pickUpPlace' } })
    const startTick = state.tick
    expect(shakerCan(state)).toMatchObject({ state: 'shaking', shakeTicks: 0 })
    // Nobody needs to stay: the player walks off.
    for (let i = 0; i < 20; i++) state = tick(state, { p1: { moveX: 0, moveY: 1, action: 'none' } })
    state = run(state, SHAKE - 1 - 20)
    expect(state.tick - startTick).toBe(SHAKE - 1)
    expect(shakerCan(state)).toMatchObject({ state: 'shaking', shakeTicks: SHAKE - 1 })
    state = step(state)
    expect(state.tick - startTick).toBe(SHAKE)
    expect(shakerCan(state)).toMatchObject({ state: 'shaking', shakeTicks: SHAKE })
    // Done, it stays put (and occupied) until someone takes it out.
    state = run(state, 100)
    expect(shakerCan(state)).toMatchObject({ state: 'shaking', shakeTicks: SHAKE })
  })

  it('keeps the can in until it is done, then taking it out marks it finished', () => {
    let state = game(AT_SHAKER, PARKED, [
      testCan('can-1', SHAKER_SLOT, fullContents({ state: 'shaking', hammerTicks: HAMMER })),
    ])
    state = run(state, SHAKE - 1)
    const focus = findFocus(state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(state, 'p1', focus)).toBe('Still shaking.')
    const refused = step(state, { p1: { action: 'pickUpPlace' } })
    // The press is refused; the shaker runs its last tick anyway.
    expect(shakerCan(refused)).toMatchObject({ state: 'shaking', shakeTicks: SHAKE })
    expect(findFocus(refused, 'p1')?.action).toBe('pickUp')
    const taken = step(refused, { p1: { action: 'pickUpPlace' } })
    expect(shakerCan(taken)).toBeUndefined()
    expect(carriedCan(taken, 'p1')).toMatchObject({
      state: 'finished',
      shakeTicks: SHAKE,
      hammerTicks: HAMMER,
    })
  })

  it('gives a finished can to exactly one of two players taking it in the same tick', () => {
    const state = game(AT_SHAKER, NEAR_SHAKER, [
      testCan(
        'can-1',
        SHAKER_SLOT,
        fullContents({ state: 'shaking', hammerTicks: HAMMER, shakeTicks: SHAKE })
      ),
    ])
    expect(findFocus(state, 'p2')?.action).toBe('pickUp')
    const next = step(state, { p1: { action: 'pickUpPlace' }, p2: { action: 'pickUpPlace' } })
    expect(next.cans).toHaveLength(1)
    expect(carriedCan(next, 'p1')?.state).toBe('finished')
    expect(carriedCan(next, 'p2')).toBeUndefined()
    // Pressing again finds nothing more to take.
    const again = step(next, { p2: { action: 'pickUpPlace' } })
    expect(again.cans).toEqual(next.cans)
  })

  it('goes from a full can to finished paint through the whole line', () => {
    let state = game(AT_LID, PARKED, [held('p1', fullContents())])
    state = step(state, { p1: { action: 'pickUpPlace' } })
    state = step(state, { p1: { action: 'interact', hold: true } })
    state = run(state, HAMMER, { p1: { hold: true } })
    state = step(state, { p1: { action: 'pickUpPlace' } })
    expect(carriedCan(state, 'p1')?.state).toBe('sealed')
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_SHAKER } : p)),
    }
    state = step(state, { p1: { action: 'pickUpPlace' } })
    state = run(state, SHAKE)
    state = step(state, { p1: { action: 'pickUpPlace' } })
    const can = carriedCan(state, 'p1')
    expect(can).toMatchObject({ id: 'can-1', state: 'finished' })
    expect(can?.cost).toBe(materialCost(toOunces({ white: 4 }), 'matte'))
    expect(state.cans).toHaveLength(1)
  })
})
