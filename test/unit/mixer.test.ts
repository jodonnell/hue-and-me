import { emptyCanContents, mixedBaseContents } from '@/src/sim/cans'
import {
  CONFIG,
  POUR_FLOW_FULL,
  baseShakeTicks,
  flowUnits,
  pourEase,
  pourUnitsPerTick,
} from '@/src/sim/config'
import { tick } from '@/src/sim/game'
import { carriedCan, findFocus, unavailableReason } from '@/src/sim/interaction'
import { contentsOf } from '@/src/sim/cans'
import {
  basePourProblem,
  easedPourUnits,
  holdTicksFor,
  mixerLockOf,
  nextPourFlow,
  pourAt,
  releaseAllMixerLocks,
  releaseMixerLock,
} from '@/src/sim/mixer'
import { materialCost, mixTotal, swatchColor, toOunces, toUnits } from '@/src/sim/paint'
import { restock } from '@/src/sim/cans'
import { sanitizeInput } from '@/src/sim/movement'
import { mixerIcons } from '@/src/render/machineIcons'
import { mixedBaseLook } from '@/src/render/baseLook'
import type { Can, GameState, PlayerId, PlayerInput, PourId } from '@/src/sim/types'
import { gameWithPlayers, isPlainJson, player, testCan } from './simHelpers'

/*
 * The real starting store: can supply worked from (1500, 2000), base station (2500, 2000), mixer
 * (4500, 2000), shaker (7500, 2000), all from the south.
 */
const PARKED = { x: 11500, y: 4500 }
const AT_CANS = { x: 1500, y: 2400 }
const AT_BASE = { x: 2500, y: 2400 }
const AT_MIXER = { x: 4500, y: 2400 }
const AT_SHAKER = { x: 7500, y: 2400 }
const NEAR_MIXER = { x: 3500, y: 2600 }

function game(p1: { x: number; y: number }, p2 = PARKED, cans: Can[] = []): GameState {
  const state = gameWithPlayers(CONFIG, { p1, p2 })
  return { ...state, cans, nextCanId: cans.length + 1 }
}

/** A mixed Matte base (2 oz: 1 oz water, 1 oz resin) in the mixer (or the given contents). */
function mixerCan(contents: Partial<Can> = {}): Can {
  const base = { ...mixedBaseContents('matte'), ...contents }
  return testCan(
    'can-1',
    { kind: 'slot', stationId: 'mixer-1', slot: 0 },
    { ...base, cost: materialCost(base) }
  )
}

/** A can in the base station (an empty can, or the given contents). */
function baseCan(contents: Partial<Can> = {}): Can {
  const base = { ...emptyCanContents(), ...contents }
  return testCan(
    'can-1',
    { kind: 'slot', stationId: 'base-station', slot: 0 },
    { ...base, cost: materialCost(base) }
  )
}

function step(state: GameState, inputs: Partial<Record<PlayerId, Partial<PlayerInput>>> = {}) {
  const full: Partial<Record<PlayerId, PlayerInput>> = {}
  for (const [id, input] of Object.entries(inputs) as [PlayerId, Partial<PlayerInput>][]) {
    full[id] = { moveX: 0, moveY: 0, ...input }
  }
  return tick(state, full)
}

function steps(state: GameState, count: number): GameState {
  let next = state
  for (let i = 0; i < count; i++) next = step(next)
  return next
}

function canOf(state: GameState, id = 'can-1'): Can {
  const can = state.cans.find((c) => c.id === id)
  if (!can) throw new Error(`no ${id}`)
  return can
}

/**
 * Hundredths of an ounce the standard mixer pours over `ticks` ticks of a key held from a
 * standing start, not counting the tail after it's let go (5.11).
 */
function heldUnits(ticks: number): number {
  let flow = null
  let total = 0
  for (let i = 0; i < ticks; i++) {
    flow = nextPourFlow(flow, 'white')
    total += flowUnits(pourUnitsPerTick(), flow?.level ?? 0)
  }
  return total
}

/** Ticks with no key held, enough for any pour's tail to run out. */
const TAIL_TICKS = Math.ceil(CONFIG.mixing.pourEaseOutSeconds * CONFIG.tickRate) + 2

/** Holds a canister's (or, at the base station, a liquid's) key for `ticks` ticks. */
function pourFor(state: GameState, ingredient: PourId, ticks: number, id: PlayerId = 'p1') {
  let next = state
  for (let i = 0; i < ticks; i++) next = step(next, { [id]: { pour: ingredient } })
  return next
}

/** The mixer's canister of `ingredient` set to `units` hundredths of an ounce (5.10). */
function withCanister(
  state: GameState,
  ingredient: Exclude<PourId, 'water' | 'resin'>,
  units: number
): GameState {
  return {
    ...state,
    front: {
      ...state.front,
      canisters: state.front.canisters.map((c) =>
        c.stationId === 'mixer-1' ? { ...c, ounces: { ...c.ounces, [ingredient]: units } } : c
      ),
    },
  }
}

/** Hundredths of an ounce left in mixer-1's canister of `ingredient`. */
function canister(state: GameState, ingredient: Exclude<PourId, 'water' | 'resin'>): number {
  return state.front.canisters.find((c) => c.stationId === 'mixer-1')?.ounces[ingredient] ?? 0
}

function openAtMixer(state: GameState, id: PlayerId = 'p1') {
  return step(state, { [id]: { action: 'interact' } })
}

describe('can supply', () => {
  it('takes an empty can, using one, until the stock runs out', () => {
    let state = game(AT_CANS)
    state = { ...state, front: { ...state.front, emptyCans: 1 } }
    const warehouse = state.stock.emptyCans
    state = step(state, { p1: { action: 'interact' } })
    expect(carriedCan(state, 'p1')?.state).toBe('empty')
    expect(state.front.emptyCans).toBe(0)
    expect(state.stock.emptyCans).toBe(warehouse)
    // Put it away (by hand) and come back: out of cans is a refusal with a reason.
    state = { ...state, cans: [] }
    const focus = findFocus(state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(state, 'p1', focus)).toBe('Out of empty cans.')
    const after = step(state, { p1: { action: 'interact' } })
    expect(after.cans).toEqual([])
    expect(after.front.emptyCans).toBe(0)
  })
})

describe('base station (8.1)', () => {
  const holding = (contents: Partial<Can> = {}) => {
    const can = { ...emptyCanContents(), ...contents }
    return game(AT_BASE, PARKED, [
      testCan('can-1', { kind: 'player', playerId: 'p1' }, { ...can, cost: materialCost(can) }),
    ])
  }
  const unmixed = { state: 'base' as const, water: 100, resin: 100, scoops: 2 }
  const reason = (state: GameState) => unavailableReason(state, 'p1', findFocus(state, 'p1'))
  const opened = (contents: Partial<Can> = {}) =>
    openAtMixer(game(AT_BASE, PARKED, [baseCan(contents)]))

  it('takes an empty can or an unmixed base and opens its panel in the same press', () => {
    for (const contents of [{}, unmixed]) {
      const start = holding(contents)
      expect(findFocus(start, 'p1')).toEqual({
        stationId: 'base-station',
        slot: 0,
        action: 'place',
      })
      const next = step(start, { p1: { action: 'interact' } })
      expect(canOf(next).location).toEqual({ kind: 'slot', stationId: 'base-station', slot: 0 })
      expect(mixerLockOf(next, 'p1')).toEqual({
        stationId: 'base-station',
        slot: 0,
        canId: 'can-1',
        pouring: null,
        flow: null,
      })
    }
  })

  it('refuses a mixed base and a lidded can, saying why', () => {
    const mixed = holding(mixedBaseContents('matte'))
    expect(findFocus(mixed, 'p1')?.action).toBe('unavailable')
    expect(reason(mixed)).toBe('The base is already mixed.')
    expect(step(mixed, { p1: { action: 'interact' } }).cans).toEqual(mixed.cans)
    const lidded = holding({ ...mixedBaseContents('matte'), ounces: toOunces({ white: 2 }) })
    const lid = { ...canOf(lidded), state: 'looseLid' as const }
    const withLid = { ...lidded, cans: [lid] }
    expect(reason(withLid)).toBe('The lid is already on.')
    expect(step(withLid, { p1: { action: 'interact' } }).cans).toEqual(withLid.cans)
  })

  it('pours water for free and resin from the station’s canister while their keys are held', () => {
    const open = opened()
    let state = pourFor(open, 'water', 30)
    state = steps(state, TAIL_TICKS)
    const water = easedPourUnits(30, pourUnitsPerTick())
    expect(canOf(state)).toMatchObject({ state: 'base', water, resin: 0, sheen: null })
    expect(state.stock).toEqual(open.stock)
    expect(state.front).toEqual(open.front)
    state = pourFor(state, 'resin', 10)
    expect(mixerLockOf(state, 'p1')?.pouring).toBe('resin')
    expect(pourAt(state, 'base-station', 0)).toMatchObject({ ingredient: 'resin' })
    state = steps(state, TAIL_TICKS)
    const resin = easedPourUnits(10, pourUnitsPerTick())
    expect(canOf(state)).toMatchObject({ water, resin, cost: materialCost(canOf(state)) })
    // 8.4: from the base station's own canister; the warehouse is untouched.
    expect(state.front).toEqual({ ...open.front, resin: open.front.resin - resin })
    expect(state.stock).toEqual(open.stock)
    // Pigments don't pour here.
    const white = pourFor(state, 'white', 5)
    expect(canOf(white)).toEqual(canOf(state))
    expect(white.front).toEqual(state.front)
  })

  it('stops pouring resin when the canister runs dry, while water still pours', () => {
    const open = opened()
    const low = { ...open, front: { ...open.front, resin: 15 } }
    let state = pourFor(low, 'resin', 10)
    expect(canOf(state).resin).toBe(15)
    expect(state.front.resin).toBe(0)
    expect(state.stock.resin).toBe(open.stock.resin)
    expect(mixerLockOf(state, 'p1')).toMatchObject({ pouring: null, flow: null })
    state = steps(pourFor(state, 'water', 3), TAIL_TICKS)
    expect(canOf(state).water).toBe(easedPourUnits(3, pourUnitsPerTick()))
  })

  it('adds a scoop of powder from the hopper per press, up to 4, and none when empty', () => {
    let state = opened()
    const powder = state.front.powder
    for (let i = 1; i <= 4; i++) {
      state = step(state, { p1: { action: 'baseScoop' } })
      expect(canOf(state)).toMatchObject({ state: 'base', scoops: i })
      expect(state.front.powder).toBe(powder - i)
    }
    const fifth = step(state, { p1: { action: 'baseScoop' } })
    expect(canOf(fifth).scoops).toBe(4)
    expect(fifth.front).toEqual(state.front)
    const out = opened()
    const noPowder = { ...out, front: { ...out.front, powder: 0 } }
    const refused = step(noPowder, { p1: { action: 'baseScoop' } })
    expect(canOf(refused)).toEqual(canOf(noPowder))
    expect(refused.front.powder).toBe(0)
    expect(refused.stock.powder).toBe(out.stock.powder)
    // A scoop only goes in at the base station's panel, not the mixer's.
    const atMixer = openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
    expect(step(atMixer, { p1: { action: 'baseScoop' } })).toEqual(step(atMixer))
  })

  it('Empty pours the base away, keeping the can and the panel open; Take hands it over', () => {
    const start = opened(unmixed)
    const emptied = step(start, { p1: { action: 'mixerEmpty' } })
    expect(contentsOf(canOf(emptied))).toEqual(emptyCanContents())
    expect(mixerLockOf(emptied, 'p1')).not.toBeNull()
    expect(emptied.stock).toEqual(start.stock)
    expect(emptied.stats.waste).toBe(start.stats.waste + canOf(start).cost - canOf(emptied).cost)
    const taken = step(start, { p1: { action: 'mixerTake' } })
    expect(mixerLockOf(taken, 'p1')).toBeNull()
    expect(canOf(taken)).toMatchObject({ ...unmixed, location: { kind: 'player', playerId: 'p1' } })
  })

  it('says how to open it, even for a full base: powder takes no room', () => {
    const state = game(AT_BASE, PARKED, [baseCan(unmixed)])
    expect(findFocus(state, 'p1')?.action).toBe('openMixer')
    // A full can (5 oz of base) has no room for liquid, but still takes scoops.
    const full = game(AT_BASE, PARKED, [baseCan({ ...unmixed, water: 400 })])
    expect(findFocus(full, 'p1')?.action).toBe('openMixer')
    const open = step(full, { p1: { action: 'interact' } })
    expect(mixerLockOf(open, 'p1')).not.toBeNull()
    const scooped = step(open, { p1: { action: 'baseScoop' } })
    expect(canOf(scooped)).toMatchObject({ state: 'base', scoops: unmixed.scoops + 1 })
    expect(basePourProblem(canOf(scooped), 'water', 100)).toBe('The can is full.')
  })
})

describe('base shake (8.1)', () => {
  const carrying = (contents: Partial<Can>) => {
    const can = { ...emptyCanContents(), ...contents }
    return game(AT_SHAKER, PARKED, [
      testCan('can-1', { kind: 'player', playerId: 'p1' }, { ...can, cost: materialCost(can) }),
    ])
  }

  it('shakes an open base for the base shake time, then it comes out mixed, with its sheen', () => {
    for (const [scoops, sheen] of [
      [4, 'matte'],
      [1, 'semiGloss'],
      [0, 'highGloss'],
    ] as const) {
      let state = carrying({ state: 'base', water: 100, resin: 100, scoops })
      expect(findFocus(state, 'p1')?.action).toBe('place')
      state = step(state, { p1: { action: 'interact' } })
      expect(canOf(state)).toMatchObject({
        state: 'baseShaking',
        location: { kind: 'slot', stationId: 'shaker-1', slot: 0 },
      })
      state = steps(state, baseShakeTicks() - 2)
      expect(findFocus(state, 'p1')?.action).toBe('unavailable')
      state = steps(state, 2)
      expect(canOf(state).shakeTicks).toBe(baseShakeTicks())
      state = step(state, { p1: { action: 'interact' } })
      expect(contentsOf(canOf(state))).toEqual(mixedBaseContents(sheen))
      expect(canOf(state).location).toEqual({ kind: 'player', playerId: 'p1' })
    }
    expect(baseShakeTicks()).toBe(CONFIG.baseShakeSeconds * CONFIG.tickRate)
  })

  it('refuses a base with nothing poured, an empty can and a mixed base, saying why', () => {
    const reason = (state: GameState) => unavailableReason(state, 'p1', findFocus(state, 'p1'))
    const scoopsOnly = carrying({ state: 'base', scoops: 2 })
    expect(reason(scoopsOnly)).toBe('Pour the base first.')
    expect(step(scoopsOnly, { p1: { action: 'interact' } }).cans).toEqual(scoopsOnly.cans)
    expect(reason(carrying({}))).toBe('Prepare a base first.')
    expect(reason(carrying(mixedBaseContents('matte')))).toBe('The base is already mixed.')
  })
})

describe('mixer panel lock', () => {
  it('opens the panel for any can with room for more, and picks a full one up', () => {
    const state = game(AT_MIXER, PARKED, [mixerCan()])
    expect(findFocus(state, 'p1')?.action).toBe('openMixer')
    // Part poured, or passing through a color on the way to another (White 2 + Blue 2 is Baby
    // Blue on the way to Guac Talk, say): still the panel, never picked up by mistake.
    for (const ounces of [
      { white: 1.3 },
      { white: 1, blue: 1 },
      { white: 1.5, blue: 0.5 },
      { yellow: 1, red: 1 },
    ]) {
      const part = game(AT_MIXER, PARKED, [mixerCan({ ounces: toOunces(ounces), state: 'mixing' })])
      expect(findFocus(part, 'p1')?.action).toBe('openMixer')
    }
    // Filled to the brim (5 oz, 2 of them base): picked up.
    const full = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 2, blue: 1 }), state: 'mixing' }),
    ])
    expect(findFocus(full, 'p1')?.action).toBe('pickUp')
    const taken = step(full, { p1: { action: 'interact' } })
    expect(canOf(taken).location).toEqual({ kind: 'player', playerId: 'p1' })
    expect(mixerLockOf(taken, 'p1')).toBeNull()
  })

  it('picks up a can whose base is not mixed (the mixer has nothing to do for it)', () => {
    const unmixed = { ...emptyCanContents(), state: 'base' as const, water: 100, resin: 100 }
    const state = game(AT_MIXER, PARKED, [mixerCan(unmixed)])
    expect(findFocus(state, 'p1')?.action).toBe('pickUp')
  })

  it('opening holds the player in place and gives them no focus', () => {
    const open = openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
    expect(mixerLockOf(open, 'p1')).toEqual({
      stationId: 'mixer-1',
      slot: 0,
      canId: 'can-1',
      pouring: null,
      flow: null,
    })
    expect(findFocus(open, 'p1')).toBeNull()
    const walked = step(open, { p1: { moveX: 1, moveY: 1 } })
    expect(player(walked, 'p1')).toMatchObject({ x: AT_MIXER.x, y: AT_MIXER.y, moving: false })
    // Key commands do nothing while at the panel.
    const space = step(open, { p1: { action: 'interact' } })
    expect(canOf(space).location).toEqual(canOf(open).location)
  })

  it('keeps the partner from opening the mixer or taking its can meanwhile', () => {
    const open = openAtMixer(game(AT_MIXER, NEAR_MIXER, [mixerCan()]))
    const focus = findFocus(open, 'p2')
    expect(focus).toEqual({ stationId: 'mixer-1', slot: 0, action: 'unavailable' })
    expect(unavailableReason(open, 'p2', focus)).toBe('Your partner is using the mixer.')
    const grab = step(open, { p2: { action: 'interact' } })
    expect(canOf(grab).location.kind).toBe('slot')
    const again = step(open, { p2: { action: 'interact' } })
    expect(mixerLockOf(again, 'p2')).toBeNull()
  })

  it('gives the mixer to exactly one player when both open it in the same tick', () => {
    const start = game(AT_MIXER, NEAR_MIXER, [mixerCan()])
    const both = step(start, { p1: { action: 'interact' }, p2: { action: 'interact' } })
    expect(mixerLockOf(both, 'p1')).not.toBeNull()
    expect(mixerLockOf(both, 'p2')).toBeNull()
  })

  it('Cancel lets the player go with nothing poured', () => {
    const start = game(AT_MIXER, PARKED, [mixerCan()])
    const open = openAtMixer(start)
    const cancelled = step(open, { p1: { action: 'mixerCancel', moveX: 1 } })
    expect(mixerLockOf(cancelled, 'p1')).toBeNull()
    expect(canOf(cancelled)).toEqual(canOf(start))
    expect(cancelled.stock).toEqual(start.stock)
    // The player walks in the same tick the panel closes.
    expect(player(cancelled, 'p1').x).toBeGreaterThan(AT_MIXER.x)
  })

  it('ignores panel commands and held canisters from a player who is not at the panel', () => {
    const start = game(AT_MIXER, PARKED, [mixerCan()])
    const held = step(start, { p1: { pour: 'white' } })
    expect(held.cans).toEqual(start.cans)
    expect(held.stock).toEqual(start.stock)
    expect(step(start, { p1: { action: 'mixerEmpty' } }).cans).toEqual(start.cans)
  })

  it('lets go if the can is no longer in the mixer, and on releaseMixerLock', () => {
    const open = openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
    const gone = step({ ...open, cans: [] })
    expect(mixerLockOf(gone, 'p1')).toBeNull()
    expect(mixerLockOf(releaseMixerLock(open, 'p1'), 'p1')).toBeNull()
    expect(releaseAllMixerLocks(open).players.every((p) => p.mixerLock === null)).toBe(true)
  })
})

describe('one interact key at the mixer', () => {
  const held = (contents: Partial<Can> = {}) => {
    const can = mixerCan(contents)
    return game(AT_MIXER, PARKED, [{ ...can, location: { kind: 'player', playerId: 'p1' } }])
  }

  it('puts a mixed base in and opens the panel in the same press', () => {
    const start = held()
    expect(findFocus(start, 'p1')).toEqual({ stationId: 'mixer-1', slot: 0, action: 'place' })
    const next = step(start, { p1: { action: 'interact' } })
    expect(canOf(next).location).toEqual({ kind: 'slot', stationId: 'mixer-1', slot: 0 })
    expect(mixerLockOf(next, 'p1')).toMatchObject({ stationId: 'mixer-1', canId: 'can-1' })
  })

  it('puts a full can in without opening the panel; the next press takes it back', () => {
    const start = held({ ounces: toOunces({ white: 3 }), state: 'mixing' })
    const next = step(start, { p1: { action: 'interact' } })
    expect(canOf(next).location.kind).toBe('slot')
    expect(mixerLockOf(next, 'p1')).toBeNull()
    expect(findFocus(next, 'p1')?.action).toBe('pickUp')
  })

  it('refuses an empty can, an unmixed base or a can with a lid, saying why', () => {
    const plain = held(emptyCanContents())
    const focus = findFocus(plain, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(plain, 'p1', focus)).toBe('Prepare a base first.')
    expect(step(plain, { p1: { action: 'interact' } }).cans).toEqual(plain.cans)
    const unmixed = held({ ...emptyCanContents(), state: 'base', water: 100, resin: 100 })
    expect(unavailableReason(unmixed, 'p1', findFocus(unmixed, 'p1'))).toBe('Mix the base first.')
    expect(step(unmixed, { p1: { action: 'interact' } }).cans).toEqual(unmixed.cans)
    const lidded = held({ ounces: toOunces({ white: 2 }), state: 'looseLid' })
    expect(unavailableReason(lidded, 'p1', findFocus(lidded, 'p1'))).toBe('The lid is already on.')
  })

  it("the panel's Take the can closes it and hands over the can as it is", () => {
    let state = openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
    state = pourFor(state, 'white', 3)
    const taken = step(state, { p1: { action: 'mixerTake' } })
    expect(mixerLockOf(taken, 'p1')).toBeNull()
    expect(canOf(taken).location).toEqual({ kind: 'player', playerId: 'p1' })
    // Taking the can cuts the flow: no tail.
    expect(canOf(taken).ounces).toEqual({ ...toOunces({}), white: heldUnits(3) })
    // Without the panel open, Take does nothing.
    expect(step(taken, { p1: { action: 'mixerTake' } }).cans).toEqual(taken.cans)
  })
})

describe('hold to pour (5.4)', () => {
  const opened = (contents: Partial<Can> = {}, p2 = PARKED) =>
    openAtMixer(game(AT_MIXER, p2, [mixerCan(contents)]))

  it("pours at the mixer rate while the canister is held, using the mixer's canister", () => {
    const open = opened()
    const rate = pourUnitsPerTick()
    expect(rate).toBe((CONFIG.mixing.pourOuncesPerSecond * 100) / CONFIG.tickRate)
    let state = step(open, { p1: { pour: 'white' } })
    // In the can (and out of the canister) the same tick the key is down, slowly at first.
    const first = flowUnits(rate, pourEase().start)
    expect(canOf(state).ounces.white).toBe(first)
    expect(canOf(state).state).toBe('mixing')
    expect(canister(state, 'white')).toBe(canister(open, 'white') - first)
    expect(state.stock).toEqual(open.stock)
    expect(mixerLockOf(state, 'p1')?.pouring).toBe('white')
    expect(pourAt(state, 'mixer-1', 0)).toMatchObject({ ingredient: 'white', playerId: 'p1' })
    // Once up to speed, a full tick's worth every tick.
    state = pourFor(state, 'white', 20)
    const before = canOf(state).ounces.white
    state = pourFor(state, 'white', 1)
    expect(canOf(state).ounces.white - before).toBe(rate)
    expect(canister(state, 'white')).toBe(canister(open, 'white') - canOf(state).ounces.white)
    expect(isPlainJson(state)).toBe(true)
  })

  it('makes a perfect Sky Blue (1.5 oz White, 0.5 oz Blue on a base) by letting go early by the tail', () => {
    let state = pourFor(opened(), 'white', holdTicksFor(150, pourUnitsPerTick()))
    state = steps(state, TAIL_TICKS)
    state = pourFor(state, 'blue', holdTicksFor(50, pourUnitsPerTick()))
    state = steps(state, TAIL_TICKS)
    const { white, blue } = canOf(state).ounces
    expect(Math.abs(white - 150)).toBeLessThanOrEqual(5)
    expect(Math.abs(blue - 50)).toBeLessThanOrEqual(5)
    expect(canOf(state).cost).toBe(materialCost(canOf(state)))
    expect(mixerIcons(state)[0].text).toBe('4 oz BLU-02 Sky Blue ★')
  })

  it('stops once the tail after letting go has run out', () => {
    let state = pourFor(opened(), 'white', 20)
    const held = canOf(state).ounces.white
    state = step(state)
    // Still pouring a moment after the key is let go.
    expect(mixerLockOf(state, 'p1')?.pouring).toBe('white')
    expect(canOf(state).ounces.white).toBeGreaterThan(held)
    state = steps(state, TAIL_TICKS)
    expect(mixerLockOf(state, 'p1')).toMatchObject({ pouring: null, flow: null })
    expect(pourAt(state, 'mixer-1', 0)).toBeUndefined()
    const stopped = canOf(state).ounces
    expect(canOf(steps(state, 10)).ounces).toEqual(stopped)
  })

  it('a tap pours a few hundredths of an ounce (fine control)', () => {
    const state = steps(step(opened(), { p1: { pour: 'yellow' } }), TAIL_TICKS)
    expect(canOf(state).ounces).toEqual({
      ...toOunces({}),
      yellow: easedPourUnits(1, pourUnitsPerTick()),
    })
    // 8.5: 0.04 oz (from 0.06), since the mixer pours half as fast.
    expect(canOf(state).ounces.yellow).toBe(4)
  })

  it('stops dead when the canister runs empty, pouring only what is left', () => {
    // 8.5: 7 hundredths left (from 15), since the mixer pours half as fast.
    const low = withCanister(opened(), 'blue', 7)
    // 2 + 2 + 2 hundredths as it speeds up, then the last 1 of a tick that would pour 2.
    const state = pourFor(low, 'blue', 5)
    expect(canOf(state).ounces.blue).toBe(7)
    expect(canister(state, 'blue')).toBe(0)
    // The warehouse still has Blue: only a cartridge brings it to the mixer.
    expect(state.stock.ounces.blue).toBe(low.stock.ounces.blue)
    const dry = pourFor(state, 'blue', 1)
    expect(canOf(dry).ounces.blue).toBe(7)
    expect(mixerLockOf(dry, 'p1')).toMatchObject({ pouring: null, flow: null })
  })

  it('stops the tail dead when the canister runs empty after letting go', () => {
    const start = pourFor(opened(), 'blue', 20)
    const left = 12
    const low = withCanister(start, 'blue', left)
    const poured = canOf(low).ounces.blue
    const state = steps(low, TAIL_TICKS)
    expect(canOf(state).ounces.blue).toBe(poured + left)
    expect(canister(state, 'blue')).toBe(0)
    expect(mixerLockOf(state, 'p1')).toMatchObject({ pouring: null, flow: null })
  })

  it('stops when the can is full (its capacity, not the recipe size), tail or not', () => {
    // At the panel already (put back in to top up: interact would pick this can up).
    const can = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 2.91 }), state: 'mixing' }),
    ])
    const lock = { stationId: 'mixer-1', slot: 0, canId: 'can-1', pouring: null, flow: null }
    const start = {
      ...can,
      players: can.players.map((p) => (p.id === 'p1' ? { ...p, mixerLock: lock } : p)),
    }
    // A tap: 0.02 oz, then 0.02 oz of tail; three ticks more fill it to the brim (2 + 2 + 1 of
    // 2). 8.5: 2.91 oz to start (from 2.9) and three ticks (from two), since the mixer pours half
    // as fast; the last tick still pours only part of what it would.
    let state = steps(step(start, { p1: { pour: 'white' } }), TAIL_TICKS)
    expect(canOf(state).ounces.white).toBe(295)
    state = pourFor(state, 'white', 3)
    expect(mixTotal(canOf(state))).toBe(toUnits(CONFIG.mixing.canCapacityOunces))
    expect(canister(state, 'white')).toBe(canister(start, 'white') - 9)
    expect(mixerLockOf(state, 'p1')?.flow).not.toBeNull()
    // The tail has nowhere to go: it stops at once.
    state = step(state)
    expect(mixerLockOf(state, 'p1')).toMatchObject({ pouring: null, flow: null })
    expect(canister(state, 'white')).toBe(canister(start, 'white') - 9)
  })

  it('never pours a locked ingredient, or outside working hours', () => {
    const start = opened()
    expect(step(start, { p1: { pour: 'red' } }).front).toEqual(start.front)
    const closed = { ...start, day: { ...start.day, phase: 'results' as const, ticksLeft: null } }
    const after = step(closed, { p1: { pour: 'white' } })
    expect(canOf(after).ounces).toEqual(toOunces({}))
  })

  it('Empty pours the paint and its base away, keeping the can and the panel open', () => {
    const start = opened({ ounces: toOunces({ white: 1, yellow: 0.5 }), state: 'mixing' })
    const emptied = step(start, { p1: { action: 'mixerEmpty' } })
    // 8.1: the base goes too (powder can't be taken back out), so the can is empty again.
    expect(contentsOf(canOf(emptied))).toEqual(emptyCanContents())
    expect(mixerLockOf(emptied, 'p1')).not.toBeNull()
    // The paint is wasted: stock doesn't come back.
    expect(emptied.stock).toEqual(start.stock)
    // Nothing to pour out in an empty can.
    expect(step(emptied, { p1: { action: 'mixerEmpty' } }).cans).toEqual(emptied.cans)
  })

  it('both players can pour at once at two mixers, and one after the other at one', () => {
    let state = game(AT_MIXER, NEAR_MIXER, [mixerCan()])
    state = openAtMixer(state)
    state = pourFor(state, 'white', 10)
    state = steps(state, TAIL_TICKS)
    const white = canOf(state).ounces.white
    state = step(state, { p1: { action: 'mixerCancel' } })
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === 'p1' ? { ...p, ...PARKED } : { ...p, ...AT_MIXER }
      ),
    }
    state = openAtMixer(state, 'p2')
    state = pourFor(state, 'yellow', 10, 'p2')
    state = steps(state, TAIL_TICKS)
    expect(canOf(state).ounces).toEqual({ ...toOunces({}), white, yellow: white })
    expect(white).toBe(easedPourUnits(10, pourUnitsPerTick()))
  })
})

describe('eased pouring (5.11)', () => {
  const opened = () => openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
  const rate = pourUnitsPerTick()
  const easeInTicks = Math.round(CONFIG.mixing.pourEaseInSeconds * CONFIG.tickRate)

  it('takes its numbers from the config: 30% to full over 0.6 s, a stop over 0.35 s', () => {
    expect(CONFIG.mixing).toMatchObject({
      pourStartPercent: 30,
      pourEaseInSeconds: 0.6,
      pourEaseOutSeconds: 0.35,
    })
    expect(pourEase()).toEqual({ start: 300, up: 59, down: 143 })
  })

  it('eases in: slow at first, at full rate after the ramp, 0.38 oz over its 0.6 s', () => {
    const perTick: number[] = []
    let state = opened()
    for (let i = 0; i < easeInTicks + 2; i++) {
      const before = canOf(state).ounces.white
      state = step(state, { p1: { pour: 'white' } })
      perTick.push(canOf(state).ounces.white - before)
    }
    expect(perTick[0]).toBe(Math.round((rate * 30) / 100))
    for (let i = 1; i < perTick.length; i++)
      expect(perTick[i]).toBeGreaterThanOrEqual(perTick[i - 1])
    expect(perTick.slice(easeInTicks)).toEqual([rate, rate])
    expect(mixerLockOf(state, 'p1')?.flow).toEqual({ ingredient: 'white', level: POUR_FLOW_FULL })
    // The ramp's total: 0.38 oz where a full-rate pour would have made 0.6 oz (8.5: from 0.75
    // and 1.2 oz, since the mixer pours half as fast).
    expect(heldUnits(easeInTicks)).toBe(38)
  })

  it('eases out: slows to zero over 0.35 s after letting go (paint on 6 of its 7 ticks), 0.15 oz', () => {
    let state = pourFor(opened(), 'white', 30)
    const perTick: number[] = []
    for (let i = 0; i < TAIL_TICKS; i++) {
      const before = canOf(state).ounces.white
      state = step(state)
      perTick.push(canOf(state).ounces.white - before)
    }
    // 8.5: about half of what it was (9, 7, 6, 4, 3, 1: 0.30 oz), as the mixer pours half as fast.
    expect(perTick).toEqual([4, 4, 3, 2, 1, 1, 0, 0, 0])
    expect(perTick.reduce((a, b) => a + b)).toBe(15)
    // Stopped on the tail's 7th tick (0.35 s).
    expect(Math.round(CONFIG.mixing.pourEaseOutSeconds * CONFIG.tickRate)).toBe(7)
    // In all: held n ticks from still, ramp + full rate + tail.
    expect(easedPourUnits(30, rate)).toBe(38 + (30 - easeInTicks) * rate + 15)
    // A tap: 0.02 oz the tick it's pressed, 0.02 oz of tail (8.5: from 0.03 and 0.03).
    expect(easedPourUnits(1, rate)).toBe(4)
  })

  it('picks the hold that comes closest, tail included, on every machine rate', () => {
    // 8.5: the advanced mixer pours 1.5 oz a second (from 3).
    for (const r of [rate, pourUnitsPerTick(CONFIG, 1.5)]) {
      for (const target of [25, 50, 100, 150, 200, 250, 300, 400]) {
        const ticks = holdTicksFor(target, r)
        const off = Math.abs(easedPourUnits(ticks, r) - target)
        expect(off).toBeLessThanOrEqual(Math.abs(easedPourUnits(ticks + 1, r) - target))
        if (ticks > 1) {
          expect(off).toBeLessThanOrEqual(Math.abs(easedPourUnits(ticks - 1, r) - target))
        }
        // Inside the perfect band even at its narrowest (±0.08 oz; 8.1 halved the full can's to
        // ±0.125 oz, so half of that is finer than a tick's pour).
        expect(off).toBeLessThan(toUnits(CONFIG.mixing.minPerfectToleranceOunces))
      }
    }
  })

  it('pressing again during the tail speeds it back up without starting over', () => {
    let state = pourFor(opened(), 'white', 30)
    state = steps(state, 2)
    const slowing = mixerLockOf(state, 'p1')?.flow?.level ?? 0
    expect(slowing).toBeLessThan(POUR_FLOW_FULL)
    expect(slowing).toBeGreaterThan(pourEase().start)
    state = pourFor(state, 'white', 1)
    expect(mixerLockOf(state, 'p1')?.flow?.level).toBe(slowing + pourEase().up)
  })

  it("another canister's key waits for the tail to run out, then starts slow", () => {
    let state = pourFor(opened(), 'white', 30)
    const white = canOf(state).ounces.white
    state = pourFor(state, 'blue', 6)
    // The tail's first 6 ticks were White's; on its 7th (0.35 s) White is down to zero.
    // 8.5: 0.15 oz of tail (from 0.30), as the mixer pours half as fast.
    expect(canOf(state).ounces).toEqual({ ...toOunces({}), white: white + 15 })
    state = pourFor(state, 'blue', 1)
    expect(canOf(state).ounces.blue).toBe(flowUnits(rate, pourEase().start))
    expect(mixerLockOf(state, 'p1')?.flow).toEqual({ ingredient: 'blue', level: pourEase().start })
  })

  it('cuts the flow at once on Empty, Take the can, Cancel and when production stops', () => {
    const flowing = pourFor(opened(), 'white', 30)
    const emptied = step(flowing, { p1: { action: 'mixerEmpty' } })
    expect(canOf(emptied).ounces).toEqual(toOunces({}))
    expect(mixerLockOf(emptied, 'p1')).toMatchObject({ pouring: null, flow: null })
    expect(canOf(steps(emptied, TAIL_TICKS)).ounces).toEqual(toOunces({}))
    const taken = step(flowing, { p1: { action: 'mixerTake' } })
    expect(canOf(taken).ounces).toEqual(canOf(flowing).ounces)
    const cancelled = steps(step(flowing, { p1: { action: 'mixerCancel' } }), TAIL_TICKS)
    expect(canOf(cancelled).ounces).toEqual(canOf(flowing).ounces)
    const closed = {
      ...flowing,
      day: { ...flowing.day, phase: 'lightsOut' as const, ticksLeft: 100 },
    }
    const stopped = step(closed)
    expect(canOf(stopped).ounces).toEqual(canOf(flowing).ounces)
    expect(mixerLockOf(stopped, 'p1')?.flow ?? null).toBeNull()
  })

  it('waits, neither pouring nor easing, on a tick with no input from the player', () => {
    const flowing = pourFor(opened(), 'white', 5)
    const lock = mixerLockOf(flowing, 'p1')
    const waited = step(flowing, { p1: { missing: true } })
    expect(canOf(waited).ounces).toEqual(canOf(flowing).ounces)
    expect(mixerLockOf(waited, 'p1')).toEqual({ ...lock, pouring: null })
    // The pour carries on from where it was, as if the tick hadn't happened.
    const direct = pourFor(flowing, 'white', 3)
    const late = pourFor(waited, 'white', 3)
    expect(canOf(late).ounces).toEqual(canOf(direct).ounces)
    expect(mixerLockOf(late, 'p1')).toEqual(mixerLockOf(direct, 'p1'))
    expect(sanitizeInput({ moveX: 0, moveY: 0, missing: true }).missing).toBe(true)
    expect(sanitizeInput({ moveX: 0, moveY: 0, missing: 'yes' } as never).missing).toBeUndefined()
  })
})

describe('mixer inputs from untrusted sources', () => {
  it('keeps a valid canister or base liquid, and drops bad ones', () => {
    // 8.1: there is no sheen to choose any more; one sent anyway is dropped.
    expect(
      sanitizeInput({ moveX: 0, moveY: 0, action: 'interact', sheen: 'satin' } as never)
    ).toEqual({ moveX: 0, moveY: 0, action: 'interact' })
    expect(sanitizeInput({ moveX: 0, moveY: 0, pour: 'blue' })).toMatchObject({ pour: 'blue' })
    expect(sanitizeInput({ moveX: 0, moveY: 0, pour: 'water' })).toMatchObject({ pour: 'water' })
    expect(sanitizeInput({ moveX: 0, moveY: 0, pour: 'resin' })).toMatchObject({ pour: 'resin' })
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'baseScoop' }).action).toBe('baseScoop')
    for (const pour of ['paint', 3, ['white'], null]) {
      expect(sanitizeInput({ moveX: 0, moveY: 0, pour } as never).pour).toBeUndefined()
    }
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'mixerDispense' } as never).action).toBe(
      'none'
    )
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'mixerCancel' }).action).toBe('mixerCancel')
  })
})

describe('debug restock', () => {
  it('fills every supply up to at least its starting amount', () => {
    const start = game(AT_CANS)
    const low = {
      ...start,
      stock: { emptyCans: 0, ounces: toOunces({ white: 50 }), resin: 0, powder: 70 },
    }
    const full = restock(low)
    expect(full.stock.emptyCans).toBe(CONFIG.startingStock.emptyCans)
    expect(full.stock.resin).toBe(toUnits(CONFIG.startingStock.resin))
    expect(full.stock.powder).toBe(70)
    expect(full.stock.ounces).toEqual(toOunces({ white: 50, yellow: 24, blue: 24 }))
  })
})

describe('mixer icon', () => {
  it('shows a base waiting for pigments: the whole can, in the base’s look (8.3)', () => {
    const icon = {
      stationId: 'mixer-1',
      text: '2 oz',
      swatch: mixedBaseLook(4).color,
      pouring: false,
      paused: false,
    }
    expect(mixerIcons(game(AT_MIXER, PARKED, [mixerCan()]))).toEqual([icon])
    expect(mixerIcons(openAtMixer(game(AT_MIXER, PARKED, [mixerCan()])))).toEqual([icon])
    expect(mixerIcons(game(AT_MIXER, PARKED, []))).toEqual([])
  })

  it('shows what is in the can, and pouring while a canister is held', () => {
    let state = openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
    state = pourFor(state, 'white', 11)
    expect(mixerIcons(state)).toEqual([
      {
        stationId: 'mixer-1',
        // 8.3: the whole can, its 2 oz base and the White on it. 8.5: 2.3 oz (from 2.7), as the
        // mixer pours half as fast.
        text: '2.3 oz',
        swatch: expect.any(Number),
        pouring: true,
        paused: false,
      },
    ])
    // Still pouring during the tail, then done. 7.2: about 1 oz of White would sell as 1 oz of
    // White, but while it's being mixed the icon shows only what's been poured.
    state = step(state)
    expect(mixerIcons(state)[0].pouring).toBe(true)
    state = steps(state, TAIL_TICKS)
    expect(mixerIcons(state)[0]).toMatchObject({
      text: expect.stringMatching(/^2\.\d oz$|^3 oz$/),
      pouring: false,
    })
  })

  it('says "Custom mix" for paint that sells as no color, and the ounces otherwise', () => {
    const custom = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ yellow: 1, blue: 1, red: 1 }), state: 'mixing' }),
    ])
    expect(mixerIcons(custom)[0].text).toBe('Custom mix')
    const close = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 1.8, blue: 0.5 }), state: 'mixing' }),
    ])
    expect(mixerIcons(close)[0].text).toBe('4 oz BLU-02 Sky Blue')
    const partial = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 0.8 }), state: 'mixing' }),
    ])
    expect(mixerIcons(partial)[0].text).toBe('2.8 oz')
    // 7.2: while it's being mixed, a small amount shows what's been poured (8.3: the whole can),
    // even one that would sell as 2 oz of Sky Blue.
    const small = game(AT_MIXER, PARKED, [
      mixerCan({
        ...mixedBaseContents('matte', CONFIG, 200),
        ounces: toOunces({ white: 0.75, blue: 0.25 }),
        state: 'mixing',
      }),
    ])
    expect(mixerIcons(small)[0].text).toBe('2 oz')
    // Its swatch is the whole can's: Sky Blue's own swatch, the pigments being half of it.
    expect(mixerIcons(small)[0].swatch).toBe(swatchColor(toOunces({ white: 0.75, blue: 0.25 })))
  })
})
