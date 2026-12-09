import { CONFIG, disposalConfirmTicks } from '@/src/sim/config'
import { tick } from '@/src/sim/game'
import {
  applyAction,
  canInSlot,
  carriedCan,
  findFocus,
  interactionPoint,
  seenFocusMatches,
  unavailableReason,
} from '@/src/sim/interaction'
import { setLogSink } from '@/src/sim/log'
import { finishedCanContents, mixedBaseContents } from '@/src/sim/cans'
import { noOunces } from '@/src/sim/paint'
import type { Can, GameState, PlayerAction, PlayerId, Station, TickInputs } from '@/src/sim/types'
import { gameWithPlayers, isPlainJson, player, testCan } from './simHelpers'

/** `state` one tick on with nothing done: the tick and the day's timer moved, nothing else. */
function idle(state: GameState): GameState {
  const left = state.day.ticksLeft
  return { ...state, tick: state.tick + 1, day: { ...state.day, ticksLeft: left && left - 1 } }
}

/*
 * Uses the real starting store. Working points (position units) of the stations used here:
 * can supply (1500, 2000), shaker (7500, 2000), shelf (8500 / 9500, 2000), disposal bin
 * (12500, 2000), all worked from the south; front counter slots (4500 / 5500 / 6500 / 7500, 6000),
 * worked from the north.
 */

const PARKED = { x: 11500, y: 4500 }
const AT_BASE = { x: 1500, y: 2400 }
const AT_BIN = { x: 12500, y: 2400 }
const AT_COUNTER_0 = { x: 4500, y: 5600 }

function game(p1: { x: number; y: number }, p2 = PARKED, cans: Can[] = []): GameState {
  const state = gameWithPlayers(CONFIG, { p1, p2 })
  return { ...state, cans, nextCanId: cans.length + 1 }
}

function heldBy(playerId: PlayerId, id = 'can-1'): Can {
  return testCan(id, { kind: 'player', playerId })
}

function inSlot(stationId: string, slot: number, id = 'can-1'): Can {
  return testCan(id, { kind: 'slot', stationId, slot })
}

/** One tick with the given commands and no movement. */
function act(state: GameState, actions: Partial<Record<PlayerId, PlayerAction>>): GameState {
  const inputs: TickInputs = {}
  for (const [id, action] of Object.entries(actions) as [PlayerId, PlayerAction][]) {
    inputs[id] = { moveX: 0, moveY: 0, action }
  }
  return tick(state, inputs)
}

function station(id: string): Station {
  const found = CONFIG.store.stations.find((s) => s.id === id)
  if (!found) throw new Error(id)
  return found
}

describe('creating cans', () => {
  it('interacting with the can supply puts a new empty can in the player’s hands', () => {
    const start = game(AT_BASE)
    const next = act(start, { p1: 'interact' })
    expect(next.cans).toEqual([heldBy('p1')])
    expect(next.nextCanId).toBe(2)
    expect(carriedCan(next, 'p1')?.id).toBe('can-1')
    // From the can supply up front (5.10); the warehouse's stock is untouched.
    expect(next.front.emptyCans).toBe(start.front.emptyCans - 1)
    expect(next.stock.emptyCans).toBe(start.stock.emptyCans)
  })

  it('refuses a second can while the player is carrying one, using no stock', () => {
    const once = act(game(AT_BASE), { p1: 'interact' })
    const twice = act(once, { p1: 'interact' })
    expect(twice.cans).toEqual(once.cans)
    expect(twice.nextCanId).toBe(2)
    expect(twice.stock).toEqual(once.stock)
    expect(twice.front).toEqual(once.front)
  })

  it('says the can supply is out of cans and refuses when out of empty cans', () => {
    const start = game(AT_BASE)
    const empty = { ...start, front: { ...start.front, emptyCans: 0 } }
    const out = findFocus(empty, 'p1')
    expect(out).toEqual({ stationId: 'can-supply', slot: null, action: 'unavailable' })
    expect(unavailableReason(empty, 'p1', out)).toBe('Out of empty cans.')
    expect(act(empty, { p1: 'interact' })).toEqual(idle(empty))
    // Even with a focus seen before the stock ran out, nothing is made.
    const focus = { stationId: 'can-supply', slot: null, action: 'takeCan' } as const
    const next = applyAction(empty, 'p1', 'interact', focus)
    expect(next).toBe(empty)
  })

  it('takes the last empty can exactly once when both players reach for it', () => {
    const point = interactionPoint(station('can-supply'), null)
    const start = game(AT_BASE, { x: point.x + 300, y: point.y + 400 })
    const last = { ...start, front: { ...start.front, emptyCans: 1 } }
    expect(findFocus(last, 'p2')?.action).toBe('takeCan')
    const next = act(last, { p1: 'interact', p2: 'interact' })
    expect(next.cans).toEqual([heldBy('p1')])
    expect(next.front.emptyCans).toBe(0)
  })

  it('gives every can a new id, never reusing a thrown-away one', () => {
    let state = act(game(AT_BASE), { p1: 'interact' })
    state = { ...state, cans: [] } // as if it had been thrown away
    state = act(state, { p1: 'interact' })
    expect(state.cans.map((c) => c.id)).toEqual(['can-2'])
  })

  it('has one key command: the old pick up / place command does nothing', () => {
    const state = game(AT_BASE)
    expect(act(state, { p1: 'pickUpPlace' as PlayerAction }).cans).toEqual([])
  })
})

describe('picking up and placing', () => {
  it('places the carried can in the nearest empty slot and picks it up again', () => {
    const placed = act(game(AT_COUNTER_0, PARKED, [heldBy('p1')]), { p1: 'interact' })
    expect(placed.cans).toEqual([inSlot('front-counter', 0)])
    expect(carriedCan(placed, 'p1')).toBeUndefined()
    const taken = act(placed, { p1: 'interact' })
    expect(taken.cans).toEqual([heldBy('p1')])
  })

  it.each([
    ['front counter', 'front-counter', 1, { x: 5500, y: 5600 }],
    ['shelf', 'shelf-1', 1, { x: 9500, y: 2400 }],
  ])('works on the %s', (_name, stationId, slot, at) => {
    const placed = act(game(at, PARKED, [heldBy('p1')]), { p1: 'interact' })
    expect(placed.cans).toEqual([inSlot(stationId, slot)])
    expect(act(placed, { p1: 'interact' }).cans).toEqual([heldBy('p1')])
  })

  it('takes only finished paint some order needs in the pickup area (see delivery tests)', () => {
    const state = game({ x: 2000, y: 5600 }, PARKED, [heldBy('p1')])
    expect(findFocus(state, 'p1')).toMatchObject({
      stationId: 'pickup-area',
      action: 'unavailable',
    })
    expect(unavailableReason(state, 'p1', findFocus(state, 'p1'))).toBe(
      'Only finished paint goes in the pickup area.'
    )
    expect(act(state, { p1: 'interact' }).cans).toEqual(state.cans)
  })

  it('works on the lid station with a full can of paint', () => {
    const paint = finishedCanContents('WHT-01', 'matte')
    const full = { ...paint, state: 'mixing', hammerTicks: 0, shakeTicks: 0 } as const
    const held = testCan('can-1', { kind: 'player', playerId: 'p1' }, full)
    const placed = act(game({ x: 5500, y: 2400 }, PARKED, [held]), { p1: 'interact' })
    // Put down, it gets its loose lid in the same press; the next press hammers it (see the
    // finishing tests), it doesn't pick it up.
    const lidded = { ...held, state: 'looseLid', location: inSlot('lid-station-1', 0).location }
    expect(placed.cans).toEqual([lidded])
    expect(act(placed, { p1: 'interact' }).cans).toEqual([
      { ...lidded, state: 'hammering', hammerTicks: 1 },
    ])
  })

  it('refuses the old pick up / place command from a guest input too', () => {
    const state = game(AT_COUNTER_0, PARKED, [heldBy('p1')])
    const next = tick(state, { p1: { moveX: 0, moveY: 0, action: 'pickUpPlace' as PlayerAction } })
    expect(next.cans).toEqual(state.cans)
  })
})

describe('slot occupancy', () => {
  it('never puts a can into an occupied slot', () => {
    // The shelf's slots are full; carrying another, the player has nothing to place it in.
    const state = game({ x: 9000, y: 2400 }, PARKED, [
      inSlot('shelf-1', 0, 'can-1'),
      inSlot('shelf-1', 1, 'can-3'),
      heldBy('p1', 'can-2'),
    ])
    expect(findFocus(state, 'p1')).toBeNull()
    expect(act(state, { p1: 'interact' }).cans).toEqual(state.cans)
  })

  it('uses the next empty slot within reach', () => {
    const between = { x: 5000, y: 5600 }
    const state = game(between, PARKED, [
      inSlot('front-counter', 0, 'can-1'),
      heldBy('p1', 'can-2'),
    ])
    const next = act(state, { p1: 'interact' })
    expect(canInSlot(next, 'front-counter', 0)?.id).toBe('can-1')
    expect(canInSlot(next, 'front-counter', 1)?.id).toBe('can-2')
  })

  it('picks up only from occupied slots', () => {
    const between = { x: 5000, y: 5600 }
    const state = game(between, PARKED, [inSlot('front-counter', 1)])
    expect(findFocus(state, 'p1')).toEqual({
      stationId: 'front-counter',
      slot: 1,
      action: 'pickUp',
    })
  })

  it('holds one can per slot across every slot of a station', () => {
    let state = game({ x: 9000, y: 2400 }, PARKED)
    for (const id of ['can-1', 'can-2', 'can-3']) {
      state = { ...state, cans: [...state.cans, heldBy('p1', id)] }
      state = act(state, { p1: 'interact' })
    }
    expect(canInSlot(state, 'shelf-1', 0)?.id).toBe('can-1')
    expect(canInSlot(state, 'shelf-1', 1)?.id).toBe('can-2')
    // The shelf is full, so the third can stays in the player's hands.
    expect(carriedCan(state, 'p1')?.id).toBe('can-3')
  })
})

describe('handoff via a surface', () => {
  it('one player puts a can down and the other picks it up', () => {
    const p1 = { x: 4300, y: 5600 }
    const p2 = { x: 5100, y: 5600 }
    let state = game(p1, p2, [heldBy('p1')])
    // p2 can't reach for a can that isn't there yet.
    state = act(state, { p1: 'interact', p2: 'interact' })
    expect(state.cans).toEqual([inSlot('front-counter', 0)])
    state = act(state, { p2: 'interact' })
    expect(state.cans).toEqual([heldBy('p2')])
  })
})

describe('a mixed base kept for later (8.1)', () => {
  it('sits on a shelf, is picked up later and takes pigments at the mixer', () => {
    const AT_SHELF_0 = { x: 8500, y: 2400 }
    const AT_MIXER = { x: 4200, y: 2400 }
    const base = testCan('can-1', { kind: 'player', playerId: 'p1' }, mixedBaseContents('satin'))
    let state = act(game(AT_SHELF_0, PARKED, [base]), { p1: 'interact' })
    expect(canInSlot(state, 'shelf-1', 0)).toMatchObject({ id: 'can-1', state: 'baseMixed' })
    // A while later, it's as it was put down.
    for (let i = 0; i < 100; i++) state = tick(state, {})
    expect(canInSlot(state, 'shelf-1', 0)).toEqual({
      ...base,
      location: { kind: 'slot', stationId: 'shelf-1', slot: 0 },
    })
    state = act(state, { p1: 'interact' })
    expect(carriedCan(state, 'p1')).toMatchObject({ id: 'can-1', state: 'baseMixed' })
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_MIXER } : p)),
    }
    expect(findFocus(state, 'p1')).toMatchObject({ stationId: 'mixer-1', action: 'place' })
    // Put in the mixer, its panel opens; holding White pours.
    state = act(state, { p1: 'interact' })
    expect(player(state, 'p1').mixerLock).toMatchObject({ stationId: 'mixer-1', canId: 'can-1' })
    for (let i = 0; i < 20; i++) {
      state = tick(state, { p1: { moveX: 0, moveY: 0, action: 'none', pour: 'white' } })
    }
    const mixing = canInSlot(state, 'mixer-1', 0)!
    expect(mixing).toMatchObject({ id: 'can-1', state: 'mixing', sheen: 'satin' })
    expect(mixing.ounces.white).toBeGreaterThan(0)
    expect({ ...mixing.ounces, white: 0 }).toEqual(noOunces())
    // The base is untouched.
    expect(mixing).toMatchObject({ water: base.water, resin: base.resin, scoops: base.scoops })
  })
})

describe('disposal', () => {
  const carrying = () => game(AT_BIN, PARKED, [heldBy('p1')])

  it('removes the can after a second interact within the confirm window', () => {
    const started = act(carrying(), { p1: 'interact' })
    expect(started.cans).toHaveLength(1)
    expect(player(started, 'p1').disposalConfirm).toEqual({
      canId: 'can-1',
      stationId: 'disposal-bin',
      untilTick: disposalConfirmTicks(),
    })
    expect(findFocus(started, 'p1')?.action).toBe('confirmDispose')
    const done = act(started, { p1: 'interact' })
    expect(done.cans).toEqual([])
    expect(player(done, 'p1').disposalConfirm).toBeNull()
  })

  it('confirms on the last tick of the window but not after it', () => {
    const window = disposalConfirmTicks()
    let state = act(carrying(), { p1: 'interact' })
    for (let i = 1; i < window; i++) state = act(state, {})
    expect(act(state, { p1: 'interact' }).cans).toEqual([])
    state = act(state, {})
    expect(player(state, 'p1').disposalConfirm).toBeNull()
    const restarted = act(state, { p1: 'interact' })
    expect(restarted.cans).toHaveLength(1)
    expect(player(restarted, 'p1').disposalConfirm).not.toBeNull()
  })

  it('never throws away on a hold: it takes two presses', () => {
    const hold = (state: GameState) =>
      tick(state, { p1: { moveX: 0, moveY: 0, action: 'none', hold: true } })
    let state = carrying()
    for (let i = 0; i < 10; i++) state = hold(state)
    expect(state.cans).toHaveLength(1)
    expect(player(state, 'p1').disposalConfirm).toBeNull()
    // One press arms it; holding the key down after it doesn't confirm.
    state = tick(state, { p1: { moveX: 0, moveY: 0, action: 'interact', hold: true } })
    for (let i = 0; i < disposalConfirmTicks() + 5; i++) state = hold(state)
    expect(state.cans).toHaveLength(1)
    expect(player(state, 'p1').disposalConfirm).toBeNull()
  })

  it('cancels when the player walks away from the bin', () => {
    let state = act(carrying(), { p1: 'interact' })
    for (let i = 0; i < 8; i++) state = tick(state, { p1: { moveX: -1, moveY: 0 } })
    expect(player(state, 'p1').disposalConfirm).toBeNull()
  })

  it('does nothing for an empty-handed player', () => {
    const state = game(AT_BIN)
    expect(findFocus(state, 'p1')).toBeNull()
    expect(act(state, { p1: 'interact' })).toEqual(idle(state))
  })

  it('takes the confirm window from config', () => {
    expect(disposalConfirmTicks()).toBe(Math.round(CONFIG.disposalConfirmSeconds * CONFIG.tickRate))
    expect(disposalConfirmTicks({ ...CONFIG, disposalConfirmSeconds: 0 })).toBe(1)
  })
})

describe('rejecting invalid commands', () => {
  afterEach(() => setLogSink(null))

  it('ignores commands with nothing in reach', () => {
    const state = game({ x: 5500, y: 4000 }, PARKED, [heldBy('p1')])
    expect(findFocus(state, 'p1')).toBeNull()
    for (const action of ['interact', 'interact'] as const) {
      expect(act(state, { p1: action })).toEqual(idle(state))
    }
  })

  it('ignores stations worked from the other side', () => {
    // On the customer side of the front counter, right in front of a can.
    const state = game({ x: 4500, y: 6400 }, PARKED, [inSlot('front-counter', 0)])
    expect(findFocus(state, 'p1')).toBeNull()
    expect(act(state, { p1: 'interact' }).cans).toEqual(state.cans)
  })

  it('ignores stations just out of reach', () => {
    const point = interactionPoint(station('can-supply'), null)
    const reach = CONFIG.interactionReach
    expect(findFocus(game({ x: point.x, y: point.y + reach }), 'p1')?.action).toBe('takeCan')
    expect(findFocus(game({ x: point.x, y: point.y + reach + 1 }), 'p1')).toBeNull()
  })

  it.each([
    ['an unknown action', { moveX: 0, moveY: 0, action: 'grab' }],
    ['a number', { moveX: 0, moveY: 0, action: 1 }],
    ['an object', JSON.parse('{"moveX":0,"moveY":0,"action":{"toString":1}}')],
    ['a prototype key', { moveX: 0, moveY: 0, action: 'toString' }],
  ])('treats %s as no command', (_name, input) => {
    const sink = vi.fn()
    setLogSink(sink)
    const state = game(AT_BASE)
    const next = tick(state, { p1: input } as unknown as TickInputs)
    expect(next.cans).toEqual([])
    expect(sink).toHaveBeenCalledWith('warn', expect.any(String), expect.any(Object))
  })

  it('rejects a command whose focus is stale or missing without changing state', () => {
    const state = game(AT_COUNTER_0, PARKED, [heldBy('p1')])
    const stale = { stationId: 'front-counter', slot: 0, action: 'pickUp' as const }
    expect(applyAction(state, 'p1', 'interact', stale)).toBe(state)
    const badSlot = { stationId: 'front-counter', slot: 9, action: 'place' as const }
    expect(applyAction(state, 'p1', 'interact', badSlot)).toBe(state)
    const noStation = { stationId: 'nowhere', slot: 0, action: 'place' as const }
    expect(applyAction(state, 'p1', 'interact', noStation)).toBe(state)
    expect(applyAction(state, 'p1', 'interact', null)).toBe(state)
  })
})

describe('two players, one can, one tick', () => {
  it('lets exactly one player take a can both reach for', () => {
    const p1 = { x: 4200, y: 5600 }
    const p2 = { x: 4800, y: 5600 }
    const state = game(p1, p2, [inSlot('front-counter', 0)])
    expect(findFocus(state, 'p1')).toEqual(findFocus(state, 'p2'))
    const next = act(state, { p1: 'interact', p2: 'interact' })
    expect(next.cans).toEqual([heldBy('p1')])
    expect(carriedCan(next, 'p2')).toBeUndefined()
  })

  it('lets exactly one player fill a slot both reach for', () => {
    // Two cans aimed at the mixer's only slot in the same tick.
    const p1 = { x: 4200, y: 2400 }
    const p2 = { x: 4800, y: 2400 }
    const mixedBase = (playerId: PlayerId, id: string) =>
      testCan(id, { kind: 'player', playerId }, mixedBaseContents('matte'))
    const state = game(p1, p2, [mixedBase('p1', 'can-1'), mixedBase('p2', 'can-2')])
    const next = act(state, { p1: 'interact', p2: 'interact' })
    expect(canInSlot(next, 'mixer-1', 0)?.id).toBe('can-1')
    expect(carriedCan(next, 'p2')?.id).toBe('can-2')
    expect(next.cans).toHaveLength(2)
  })

  it('does not hand the loser a different can than the one they saw', () => {
    // Both see can-1 in slot 0; can-2 in slot 1 is only within p2's reach after can-1 is gone.
    const p1 = { x: 4200, y: 5600 }
    const p2 = { x: 4900, y: 5600 }
    const state = game(p1, p2, [
      inSlot('front-counter', 0, 'can-1'),
      inSlot('front-counter', 1, 'can-2'),
    ])
    expect(findFocus(state, 'p2')?.slot).toBe(0)
    const next = act(state, { p1: 'interact', p2: 'interact' })
    expect(carriedCan(next, 'p1')?.id).toBe('can-1')
    expect(carriedCan(next, 'p2')).toBeUndefined()
  })

  it('only ever has one can per player and per slot', () => {
    let state = game({ x: 1700, y: 2400 }, { x: 2600, y: 2400 })
    const script: Partial<Record<PlayerId, PlayerAction>>[] = [
      { p1: 'interact', p2: 'interact' },
      { p1: 'interact' },
    ]
    for (const actions of script) state = act(state, actions)
    const holders = state.cans.map((c) => (c.location.kind === 'player' ? c.location.playerId : ''))
    expect(new Set(holders).size).toBe(holders.length)
  })
})

describe('findFocus', () => {
  it('picks the nearest actionable slot', () => {
    const state = game({ x: 6100, y: 5600 }, PARKED, [heldBy('p1')])
    expect(findFocus(state, 'p1')).toEqual({
      stationId: 'front-counter',
      slot: 2,
      action: 'place',
    })
  })

  it('breaks ties by the lower slot', () => {
    const state = game({ x: 9000, y: 2400 }, PARKED, [heldBy('p1')])
    expect(findFocus(state, 'p1')?.slot).toBe(0)
  })

  it('returns null for an unknown player', () => {
    expect(findFocus(game(AT_BASE), 'p3' as PlayerId)).toBeNull()
  })
})

describe('interactionPoint', () => {
  it('spreads slots evenly along the working edge', () => {
    const pickup = station('pickup-area')
    expect([0, 1, 2].map((slot) => interactionPoint(pickup, slot))).toEqual([
      { x: 2333, y: 6000 },
      { x: 3000, y: 6000 },
      { x: 3666, y: 6000 },
    ])
    expect(interactionPoint(station('disposal-bin'), null)).toEqual({ x: 12500, y: 2000 })
  })

  it('uses the east or west edge for stations facing that way', () => {
    const base: Station = { ...station('shaker-1'), x: 3, y: 3, height: 2, slots: 2 }
    expect(interactionPoint({ ...base, facing: 'east' }, 1)).toEqual({ x: 4000, y: 4500 })
    expect(interactionPoint({ ...base, facing: 'west' }, 0)).toEqual({ x: 3000, y: 3500 })
  })
})

describe('cans in state', () => {
  it('stay plain JSON and replay deterministically', () => {
    const script: TickInputs[] = [
      { p1: { moveX: 0, moveY: 0, action: 'interact' } },
      ...Array.from({ length: 30 }, () => ({ p1: { moveX: 1 as const, moveY: 0 as const } })),
      { p1: { moveX: 0, moveY: 0, action: 'interact' } },
    ]
    const run = (start: GameState) => script.reduce((s, inputs) => tick(s, inputs), start)
    const a = run(game(AT_BASE))
    const b = run(JSON.parse(JSON.stringify(game(AT_BASE))))
    expect(a).toEqual(b)
    expect(isPlainJson(a)).toBe(true)
    expect(a.cans).toHaveLength(1)
  })
})

describe('commands checked against the focus the player saw', () => {
  const twoCans = () =>
    game({ x: 5900, y: 5600 }, PARKED, [
      inSlot('front-counter', 1),
      inSlot('front-counter', 2, 'can-2'),
    ])

  it('runs a command whose seen focus still matches', () => {
    const state = twoCans()
    const seenFocus = findFocus(state, 'p1')
    expect(seenFocus).toMatchObject({ stationId: 'front-counter', slot: 1, action: 'pickUp' })
    const next = tick(state, { p1: { moveX: 0, moveY: 0, action: 'interact', seenFocus } })
    expect(carriedCan(next, 'p1')?.id).toBe('can-1')
  })

  it('rejects one whose focus changed, rather than acting on something else', () => {
    // The player saw slot 1's can, but it's gone; slot 2's is now the focus.
    const state = { ...twoCans(), cans: [inSlot('front-counter', 2, 'can-2')] }
    expect(findFocus(state, 'p1')).toMatchObject({ slot: 2 })
    const seenFocus = { stationId: 'front-counter', slot: 1, action: 'pickUp' } as const
    const next = tick(state, { p1: { moveX: 0, moveY: 0, action: 'interact', seenFocus } })
    expect(next.cans).toEqual(state.cans)
    // Movement still applies.
    const moved = tick(state, { p1: { moveX: 0, moveY: -1, action: 'interact', seenFocus } })
    expect(player(moved, 'p1').y).toBeLessThan(player(state, 'p1').y)
    expect(moved.cans).toEqual(state.cans)
  })

  it('rejects a command made with nothing in focus, and a malformed seen focus', () => {
    const state = twoCans()
    const bad: unknown[] = [null, { stationId: 'front-counter', slot: 1 }, 'front-counter', 7]
    for (const seenFocus of bad) {
      const inputs = { p1: { moveX: 0, moveY: 0, action: 'interact', seenFocus } }
      expect(tick(state, inputs as unknown as TickInputs).cans).toEqual(state.cans)
    }
  })
})

describe('seenFocusMatches', () => {
  const bin = { stationId: 'disposal-bin', slot: null }
  it('matches the same focus, and a seen dispose against a confirm at the same bin', () => {
    expect(seenFocusMatches({ ...bin, action: 'dispose' }, { ...bin, action: 'dispose' })).toBe(
      true
    )
    expect(
      seenFocusMatches({ ...bin, action: 'dispose' }, { ...bin, action: 'confirmDispose' })
    ).toBe(true)
    expect(seenFocusMatches(null, null)).toBe(true)
  })

  it('matches nothing else', () => {
    expect(
      seenFocusMatches({ ...bin, action: 'confirmDispose' }, { ...bin, action: 'dispose' })
    ).toBe(false)
    expect(
      seenFocusMatches(
        { ...bin, action: 'dispose' },
        { stationId: 'other-bin', slot: null, action: 'confirmDispose' }
      )
    ).toBe(false)
    expect(
      seenFocusMatches(
        { stationId: 'shelf-1', slot: 0, action: 'place' },
        { stationId: 'shelf-1', slot: 0, action: 'pickUp' }
      )
    ).toBe(false)
    expect(seenFocusMatches({ ...bin, action: 'dispose' }, null)).toBe(false)
  })
})
