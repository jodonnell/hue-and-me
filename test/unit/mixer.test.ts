import { emptyCanContents } from '@/src/sim/cans'
import { CONFIG, pourUnitsPerTick } from '@/src/sim/config'
import { tick } from '@/src/sim/game'
import { carriedCan, findFocus, unavailableReason } from '@/src/sim/interaction'
import { mixerLockOf, pourAt, releaseAllMixerLocks, releaseMixerLock } from '@/src/sim/mixer'
import { materialCost, toOunces, toUnits, totalOunces } from '@/src/sim/paint'
import { restock } from '@/src/sim/cans'
import { sanitizeInput } from '@/src/sim/movement'
import { mixerIcons } from '@/src/render/machineIcons'
import type { Can, GameState, IngredientId, PlayerId, PlayerInput } from '@/src/sim/types'
import { gameWithPlayers, isPlainJson, player, testCan } from './simHelpers'

/*
 * The real starting store: can supply worked from (1500, 2000), sheen supply (2500, 2000), mixer
 * (4500, 2000), all from the south.
 */
const PARKED = { x: 11500, y: 4500 }
const AT_CANS = { x: 1500, y: 2400 }
const AT_SHEENS = { x: 2500, y: 2400 }
const AT_MIXER = { x: 4500, y: 2400 }
const NEAR_MIXER = { x: 4500, y: 2900 }

function game(p1: { x: number; y: number }, p2 = PARKED, cans: Can[] = []): GameState {
  const state = gameWithPlayers(CONFIG, { p1, p2 })
  return { ...state, cans, nextCanId: cans.length + 1 }
}

/** An empty can with a sheen in the mixer (or the given contents). */
function mixerCan(contents: Partial<Can> = {}): Can {
  const base = { ...emptyCanContents(), sheen: 'matte' as const, ...contents }
  return testCan(
    'can-1',
    { kind: 'slot', stationId: 'mixer-1', slot: 0 },
    {
      ...base,
      cost: materialCost(base.ounces, base.sheen),
    }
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

/** Ounces one tick of pouring puts in at the standard mixer. */
const PER_TICK_OZ = pourUnitsPerTick() / 100

/** Holds a canister for `ticks` ticks. */
function pourFor(state: GameState, ingredient: IngredientId, ticks: number, id: PlayerId = 'p1') {
  let next = state
  for (let i = 0; i < ticks; i++) next = step(next, { [id]: { pour: ingredient } })
  return next
}

/** The mixer's canister of `ingredient` set to `units` hundredths of an ounce (5.10). */
function withCanister(state: GameState, ingredient: IngredientId, units: number): GameState {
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
function canister(state: GameState, ingredient: IngredientId): number {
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

describe('sheen supply', () => {
  const holding = (contents: Partial<Can> = {}) =>
    game(AT_SHEENS, PARKED, [testCan('can-1', { kind: 'player', playerId: 'p1' }, contents)])

  it('offers to choose a sheen for a carried empty can', () => {
    expect(findFocus(holding(), 'p1')).toEqual({
      stationId: 'sheen-supply',
      slot: null,
      action: 'chooseSheen',
    })
  })

  it('chooses an unlocked sheen with interact, using one unit and adding its cost', () => {
    const start = holding()
    const next = step(start, { p1: { action: 'interact', sheen: 'semiGloss' } })
    expect(canOf(next).sheen).toBe('semiGloss')
    expect(canOf(next).cost).toBe(materialCost(toOunces({}), 'semiGloss'))
    expect(next.front.sheens.semiGloss).toBe(start.front.sheens.semiGloss - 1)
    expect(next.stock.sheens.semiGloss).toBe(start.stock.sheens.semiGloss)
  })

  it('does nothing for interact without a sheen (the picker is opened locally)', () => {
    const start = holding()
    expect(step(start, { p1: { action: 'interact' } }).cans).toEqual(start.cans)
  })

  it('refuses a locked sheen and one that is out of stock, using nothing', () => {
    const start = holding()
    const locked = step(start, { p1: { action: 'interact', sheen: 'satin' } })
    expect(canOf(locked).sheen).toBeNull()
    expect(locked.front).toEqual(start.front)
    const noMatte = {
      ...start,
      front: { ...start.front, sheens: { ...start.front.sheens, matte: 0 } },
    }
    const out = step(noMatte, { p1: { action: 'interact', sheen: 'matte' } })
    expect(canOf(out).sheen).toBeNull()
    expect(out.front).toEqual(noMatte.front)
  })

  it('says why when nothing can be done', () => {
    const reason = (state: GameState) => unavailableReason(state, 'p1', findFocus(state, 'p1'))
    expect(reason(game(AT_SHEENS))).toBe('Bring an empty can to choose its sheen.')
    expect(reason(holding({ sheen: 'matte', cost: materialCost(toOunces({}), 'matte') }))).toBe(
      'This can already has a sheen.'
    )
    const start = holding()
    const allOut = {
      ...start,
      front: { ...start.front, sheens: { ...start.front.sheens, matte: 0, semiGloss: 0 } },
    }
    expect(findFocus(allOut, 'p1')?.action).toBe('unavailable')
    expect(reason(allOut)).toBe('Out of sheens.')
  })
})

describe('mixer panel lock', () => {
  it('opens the panel for any can with room for more, and picks a full one up', () => {
    const state = game(AT_MIXER, PARKED, [mixerCan()])
    expect(findFocus(state, 'p1')?.action).toBe('openMixer')
    // Part poured, or passing through a color on the way to another (White 2 + Blue 2 is Baby
    // Blue on the way to Guac Talk, say): still the panel, never picked up by mistake.
    for (const ounces of [
      { white: 2.3 },
      { white: 2, blue: 2 },
      { white: 3, blue: 1 },
      { yellow: 2, red: 2 },
    ]) {
      const part = game(AT_MIXER, PARKED, [mixerCan({ ounces: toOunces(ounces), state: 'mixing' })])
      expect(findFocus(part, 'p1')?.action).toBe('openMixer')
    }
    // Filled to the brim (5 oz): picked up.
    const full = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 4, blue: 1 }), state: 'mixing' }),
    ])
    expect(findFocus(full, 'p1')?.action).toBe('pickUp')
    const taken = step(full, { p1: { action: 'interact' } })
    expect(canOf(taken).location).toEqual({ kind: 'player', playerId: 'p1' })
    expect(mixerLockOf(taken, 'p1')).toBeNull()
  })

  it('picks up a can without a sheen (one left there by an older save)', () => {
    const state = game(AT_MIXER, PARKED, [mixerCan({ sheen: null })])
    expect(findFocus(state, 'p1')?.action).toBe('pickUp')
  })

  it('opening holds the player in place and gives them no focus', () => {
    const open = openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
    expect(mixerLockOf(open, 'p1')).toEqual({
      stationId: 'mixer-1',
      slot: 0,
      canId: 'can-1',
      pouring: null,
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

  it('puts a can with a sheen in and opens the panel in the same press', () => {
    const start = held()
    expect(findFocus(start, 'p1')).toEqual({ stationId: 'mixer-1', slot: 0, action: 'place' })
    const next = step(start, { p1: { action: 'interact' } })
    expect(canOf(next).location).toEqual({ kind: 'slot', stationId: 'mixer-1', slot: 0 })
    expect(mixerLockOf(next, 'p1')).toMatchObject({ stationId: 'mixer-1', canId: 'can-1' })
  })

  it('puts a full can in without opening the panel; the next press takes it back', () => {
    const start = held({ ounces: toOunces({ white: 5 }), state: 'mixing' })
    const next = step(start, { p1: { action: 'interact' } })
    expect(canOf(next).location.kind).toBe('slot')
    expect(mixerLockOf(next, 'p1')).toBeNull()
    expect(findFocus(next, 'p1')?.action).toBe('pickUp')
  })

  it('refuses a can without a sheen or with a lid, saying why', () => {
    const plain = held({ sheen: null })
    const focus = findFocus(plain, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(plain, 'p1', focus)).toBe('Choose a sheen first.')
    expect(step(plain, { p1: { action: 'interact' } }).cans).toEqual(plain.cans)
    const lidded = held({ ounces: toOunces({ white: 4 }), state: 'looseLid' })
    expect(unavailableReason(lidded, 'p1', findFocus(lidded, 'p1'))).toBe('The lid is already on.')
  })

  it("the panel's Take the can closes it and hands over the can as it is", () => {
    let state = openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
    state = pourFor(state, 'white', 3)
    const taken = step(state, { p1: { action: 'mixerTake' } })
    expect(mixerLockOf(taken, 'p1')).toBeNull()
    expect(canOf(taken).location).toEqual({ kind: 'player', playerId: 'p1' })
    expect(canOf(taken).ounces).toEqual(toOunces({ white: 3 * PER_TICK_OZ }))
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
    // In the can (and out of the canister) the same tick the key is down.
    expect(canOf(state).ounces.white).toBe(rate)
    expect(canOf(state).state).toBe('mixing')
    expect(canister(state, 'white')).toBe(canister(open, 'white') - rate)
    expect(state.stock).toEqual(open.stock)
    expect(mixerLockOf(state, 'p1')?.pouring).toBe('white')
    expect(pourAt(state, 'mixer-1', 0)).toMatchObject({ ingredient: 'white', playerId: 'p1' })
    // 3 oz of White, then 1 oz of Blue: Sky Blue (1 oz is 10 ticks at 2 oz/s).
    state = pourFor(state, 'white', 3 * 10 - 1)
    state = pourFor(state, 'blue', 10)
    expect(canOf(state).ounces).toEqual(toOunces({ white: 3, blue: 1 }))
    expect(canOf(state).cost).toBe(materialCost(toOunces({ white: 3, blue: 1 }), 'matte'))
    expect(isPlainJson(state)).toBe(true)
  })

  it('stops the tick the canister is let go', () => {
    let state = pourFor(opened(), 'white', 4)
    const before = canOf(state).ounces
    state = step(state)
    expect(mixerLockOf(state, 'p1')?.pouring).toBeNull()
    expect(pourAt(state, 'mixer-1', 0)).toBeUndefined()
    state = steps(state, 10)
    expect(canOf(state).ounces).toEqual(before)
  })

  it('a tap pours one tick’s worth (fine control)', () => {
    const state = step(step(opened(), { p1: { pour: 'yellow' } }))
    expect(canOf(state).ounces).toEqual(toOunces({ yellow: PER_TICK_OZ }))
  })

  it('stops when the canister runs empty, pouring only what is left', () => {
    const low = withCanister(opened(), 'blue', 15)
    let state = step(low, { p1: { pour: 'blue' } })
    state = step(state, { p1: { pour: 'blue' } })
    expect(canOf(state).ounces.blue).toBe(15)
    expect(canister(state, 'blue')).toBe(0)
    // The warehouse still has Blue: only a cartridge brings it to the mixer.
    expect(state.stock.ounces.blue).toBe(low.stock.ounces.blue)
    state = step(state, { p1: { pour: 'blue' } })
    expect(canOf(state).ounces.blue).toBe(15)
    expect(mixerLockOf(state, 'p1')?.pouring).toBeNull()
  })

  it('stops when the can is full (its capacity, not the recipe size)', () => {
    // At the panel already (put back in to top up: interact would pick this can up).
    const can = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 4.95 }), state: 'mixing' }),
    ])
    const lock = { stationId: 'mixer-1', slot: 0, canId: 'can-1', pouring: null }
    const start = {
      ...can,
      players: can.players.map((p) => (p.id === 'p1' ? { ...p, mixerLock: lock } : p)),
    }
    let state = step(start, { p1: { pour: 'white' } })
    expect(totalOunces(canOf(state).ounces)).toBe(toUnits(CONFIG.mixing.canCapacityOunces))
    expect(canister(state, 'white')).toBe(canister(start, 'white') - 5)
    state = step(state, { p1: { pour: 'white' } })
    expect(mixerLockOf(state, 'p1')?.pouring).toBeNull()
    expect(canister(state, 'white')).toBe(canister(start, 'white') - 5)
  })

  it('never pours a locked ingredient, or outside working hours', () => {
    const start = opened()
    expect(step(start, { p1: { pour: 'red' } }).front).toEqual(start.front)
    const closed = { ...start, day: { ...start.day, phase: 'results' as const, ticksLeft: null } }
    const after = step(closed, { p1: { pour: 'white' } })
    expect(canOf(after).ounces).toEqual(toOunces({}))
  })

  it('Empty pours the paint away, keeping the can, its sheen and the panel open', () => {
    const start = opened({ ounces: toOunces({ white: 2, yellow: 1 }), state: 'mixing' })
    const emptied = step(start, { p1: { action: 'mixerEmpty' } })
    expect(canOf(emptied)).toMatchObject({ state: 'empty', sheen: 'matte', ounces: toOunces({}) })
    expect(canOf(emptied).cost).toBe(materialCost(toOunces({}), 'matte'))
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
    state = step(state, { p1: { action: 'mixerCancel' } })
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === 'p1' ? { ...p, ...PARKED } : { ...p, ...AT_MIXER }
      ),
    }
    state = openAtMixer(state, 'p2')
    state = pourFor(state, 'yellow', 10, 'p2')
    expect(canOf(state).ounces).toEqual(toOunces({ white: 1, yellow: 1 }))
  })
})

describe('mixer inputs from untrusted sources', () => {
  it('keeps a valid sheen and canister, and drops bad ones', () => {
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'interact', sheen: 'satin' })).toEqual({
      moveX: 0,
      moveY: 0,
      action: 'interact',
      sheen: 'satin',
    })
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'interact', sheen: 'shiny' }).action).toBe(
      'none'
    )
    expect(sanitizeInput({ moveX: 0, moveY: 0, pour: 'blue' })).toMatchObject({ pour: 'blue' })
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
      stock: {
        emptyCans: 0,
        sheens: { ...start.stock.sheens, matte: 0 },
        ounces: toOunces({ white: 50 }),
      },
    }
    const full = restock(low)
    expect(full.stock.emptyCans).toBe(CONFIG.startingStock.emptyCans)
    expect(full.stock.sheens.matte).toBe(CONFIG.startingStock.sheens.matte)
    expect(full.stock.ounces).toEqual(toOunces({ white: 50, yellow: 24, blue: 24 }))
  })
})

describe('mixer icon', () => {
  it('shows nothing for an empty can', () => {
    expect(mixerIcons(game(AT_MIXER, PARKED, [mixerCan()]))).toEqual([])
    expect(mixerIcons(openAtMixer(game(AT_MIXER, PARKED, [mixerCan()])))).toEqual([])
  })

  it('shows what is in the can, and pouring while a canister is held', () => {
    let state = openAtMixer(game(AT_MIXER, PARKED, [mixerCan()]))
    state = pourFor(state, 'white', 30)
    expect(mixerIcons(state)).toEqual([
      {
        stationId: 'mixer-1',
        text: '3 oz',
        swatch: expect.any(Number),
        pouring: true,
        paused: false,
      },
    ])
    state = pourFor(state, 'blue', 10)
    state = step(state)
    expect(mixerIcons(state)[0]).toMatchObject({ text: 'BLU-02 Sky Blue ★', pouring: false })
  })

  it('says "Custom mix" for paint that sells as no color, and the ounces otherwise', () => {
    const custom = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ yellow: 3, blue: 2 }), state: 'mixing' }),
    ])
    expect(mixerIcons(custom)[0].text).toBe('Custom mix')
    const close = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 3.5, blue: 1 }), state: 'mixing' }),
    ])
    expect(mixerIcons(close)[0].text).toBe('BLU-02 Sky Blue')
    const partial = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 2.4 }), state: 'mixing' }),
    ])
    expect(mixerIcons(partial)[0].text).toBe('2.4 oz')
  })
})
