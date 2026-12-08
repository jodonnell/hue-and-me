import { emptyCanContents } from '@/src/sim/cans'
import { CONFIG, pourTicks } from '@/src/sim/config'
import { tick } from '@/src/sim/game'
import { carriedCan, findFocus, unavailableReason } from '@/src/sim/interaction'
import {
  dispenseProblem,
  mixerLockOf,
  mixerTargetOunces,
  pourAt,
  releaseAllMixerLocks,
  releaseMixerLock,
} from '@/src/sim/mixer'
import { materialCost, toOunces } from '@/src/sim/paint'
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

function dispense(state: GameState, pours: IngredientId[], id: PlayerId = 'p1') {
  return step(state, { [id]: { action: 'mixerDispense', pours } })
}

function openAtMixer(state: GameState, id: PlayerId = 'p1') {
  return step(state, { [id]: { action: 'interact' } })
}

describe('can supply', () => {
  it('takes an empty can, using one, until the stock runs out', () => {
    let state = game(AT_CANS)
    state = { ...state, stock: { ...state.stock, emptyCans: 1 } }
    state = step(state, { p1: { action: 'interact' } })
    expect(carriedCan(state, 'p1')?.state).toBe('empty')
    expect(state.stock.emptyCans).toBe(0)
    // Put it away (by hand) and come back: out of cans is a refusal with a reason.
    state = { ...state, cans: [] }
    const focus = findFocus(state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(state, 'p1', focus)).toBe('Out of empty cans.')
    const after = step(state, { p1: { action: 'interact' } })
    expect(after.cans).toEqual([])
    expect(after.stock.emptyCans).toBe(0)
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
    expect(next.stock.sheens.semiGloss).toBe(start.stock.sheens.semiGloss - 1)
  })

  it('does nothing for interact without a sheen (the picker is opened locally)', () => {
    const start = holding()
    expect(step(start, { p1: { action: 'interact' } }).cans).toEqual(start.cans)
  })

  it('refuses a locked sheen and one that is out of stock, using nothing', () => {
    const start = holding()
    const locked = step(start, { p1: { action: 'interact', sheen: 'satin' } })
    expect(canOf(locked).sheen).toBeNull()
    expect(locked.stock).toEqual(start.stock)
    const noMatte = {
      ...start,
      stock: { ...start.stock, sheens: { ...start.stock.sheens, matte: 0 } },
    }
    const out = step(noMatte, { p1: { action: 'interact', sheen: 'matte' } })
    expect(canOf(out).sheen).toBeNull()
    expect(out.stock).toEqual(noMatte.stock)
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
      stock: { ...start.stock, sheens: { ...start.stock.sheens, matte: 0, semiGloss: 0 } },
    }
    expect(findFocus(allOut, 'p1')?.action).toBe('unavailable')
    expect(reason(allOut)).toBe('Out of sheens.')
  })
})

describe('mixer panel lock', () => {
  it('opens the panel for a can with a sheen that is not full, and picks a full one up', () => {
    const state = game(AT_MIXER, PARKED, [mixerCan()])
    expect(findFocus(state, 'p1')?.action).toBe('openMixer')
    const part = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 2 }), state: 'mixing' }),
    ])
    expect(findFocus(part, 'p1')?.action).toBe('openMixer')
    const full = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 3, blue: 1 }), state: 'mixing' }),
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
    expect(mixerLockOf(open, 'p1')).toEqual({ stationId: 'mixer-1', slot: 0, canId: 'can-1' })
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

  it('ignores panel commands from a player who is not at the panel', () => {
    const start = game(AT_MIXER, PARKED, [mixerCan()])
    expect(dispense(start, ['white']).pours).toEqual([])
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
    expect(mixerLockOf(next, 'p1')).toEqual({ stationId: 'mixer-1', slot: 0, canId: 'can-1' })
  })

  it('puts a full can in without opening the panel; the next press takes it back', () => {
    const start = held({ ounces: toOunces({ white: 4 }), state: 'mixing' })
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

  it("the panel's Take the can closes it and hands over a partly filled can", () => {
    let state = dispense(openAtMixer(game(AT_MIXER, PARKED, [mixerCan()])), ['white'])
    state = steps(state, pourTicks())
    state = openAtMixer(state)
    expect(mixerLockOf(state, 'p1')).not.toBeNull()
    const taken = step(state, { p1: { action: 'mixerTake' } })
    expect(mixerLockOf(taken, 'p1')).toBeNull()
    expect(canOf(taken).location).toEqual({ kind: 'player', playerId: 'p1' })
    expect(canOf(taken).ounces).toEqual(toOunces({ white: 1 }))
    // Without the panel open, Take does nothing.
    expect(step(taken, { p1: { action: 'mixerTake' } }).cans).toEqual(taken.cans)
  })

  it('refuses interact while pouring, and Take never pulls a pouring can', () => {
    const state = dispense(openAtMixer(game(AT_MIXER, PARKED, [mixerCan()])), ['white', 'white'])
    const focus = findFocus(state, 'p1')
    expect(unavailableReason(state, 'p1', focus)).toBe('The mixer is pouring.')
    expect(step(state, { p1: { action: 'mixerTake' } }).cans).toEqual(state.cans)
  })
})

describe('dispensing and pouring', () => {
  const opened = (contents: Partial<Can> = {}, p2 = PARKED) =>
    openAtMixer(game(AT_MIXER, p2, [mixerCan(contents)]))

  it('pours one ounce every pourTicks, using stock as it pours', () => {
    const open = opened()
    const every = pourTicks()
    expect(every).toBe(Math.round(CONFIG.pourSeconds * CONFIG.tickRate))
    let state = dispense(open, ['white', 'white', 'white', 'blue'])
    expect(mixerLockOf(state, 'p1')).toBeNull()
    expect(pourAt(state, 'mixer-1', 0)?.queue).toEqual(['white', 'white', 'white', 'blue'])
    expect(canOf(state).ounces).toEqual(toOunces({}))
    // Ounce n is in the can at the tick `dispense tick + n * every`.
    const dispenseTick = open.tick
    state = steps(state, every - 2)
    expect(state.tick).toBe(dispenseTick + every - 1)
    expect(canOf(state).ounces.white).toBe(0)
    state = step(state)
    expect(canOf(state).ounces.white).toBe(1)
    expect(canOf(state).state).toBe('mixing')
    expect(state.stock.ounces.white).toBe(open.stock.ounces.white - 1)
    state = steps(state, every * 3)
    expect(state.tick).toBe(dispenseTick + every * 4)
    expect(canOf(state).ounces).toEqual(toOunces({ white: 3, blue: 1 }))
    expect(canOf(state).cost).toBe(materialCost(toOunces({ white: 3, blue: 1 }), 'matte'))
    expect(state.pours).toEqual([])
    expect(state.stock.ounces.blue).toBe(open.stock.ounces.blue - 1)
    expect(isPlainJson(state)).toBe(true)
  })

  it('lets the pourer walk away while the can stays put until pouring is done', () => {
    let state = dispense(opened(), ['white', 'white'])
    state = step(state, { p1: { moveX: 0, moveY: 1 } })
    expect(player(state, 'p1').y).toBeGreaterThan(AT_MIXER.y)
    // Back at the mixer while pouring: nothing to do but wait, and no taking the can.
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_MIXER } : p)),
    }
    const focus = findFocus(state, 'p1')
    expect(focus?.action).toBe('unavailable')
    expect(unavailableReason(state, 'p1', focus)).toBe('The mixer is pouring.')
    const grab = step(state, { p1: { action: 'interact', seenFocus: null } })
    expect(canOf(grab).location.kind).toBe('slot')
    const done = steps(state, pourTicks() * 2)
    // Two of four ounces: interact opens the panel again for a top-up.
    expect(findFocus(done, 'p1')?.action).toBe('openMixer')
  })

  it('tops up a partly filled can later', () => {
    let state = dispense(opened(), ['white', 'white'])
    state = steps(state, pourTicks() * 2)
    expect(canOf(state).ounces).toEqual(toOunces({ white: 2 }))
    state = openAtMixer(state)
    expect(dispenseProblem(state, 'p1', ['white', 'blue', 'blue'])).toBe(
      'That would overfill the can.'
    )
    state = dispense(state, ['blue', 'blue'])
    state = steps(state, pourTicks() * 2)
    expect(canOf(state).ounces).toEqual(toOunces({ white: 2, blue: 2 }))
  })

  it('refuses overfilling, and lets the player go anyway', () => {
    const start = opened({ ounces: toOunces({ white: 3 }), state: 'mixing' })
    const next = dispense(start, ['white', 'white'])
    expect(next.pours).toEqual([])
    expect(mixerLockOf(next, 'p1')).toBeNull()
    expect(canOf(next).ounces).toEqual(toOunces({ white: 3 }))
    expect(next.stock).toEqual(start.stock)
  })

  it('refuses locked ingredients and more than the stock (counting other pours)', () => {
    const start = opened()
    expect(dispenseProblem(start, 'p1', ['red'])).toBe('Red is locked.')
    expect(dispense(start, ['red']).pours).toEqual([])
    const low = { ...start, stock: { ...start.stock, ounces: { ...start.stock.ounces, blue: 1 } } }
    expect(dispenseProblem(low, 'p1', ['blue', 'blue'])).toBe('Not enough Blue left.')
    const promised = {
      ...low,
      pours: [
        {
          stationId: 'mixer-2',
          slot: 0,
          canId: 'can-9',
          queue: ['blue' as const],
          nextPourTick: 99,
        },
      ],
    }
    expect(dispenseProblem(promised, 'p1', ['blue'])).toBe('Not enough Blue left.')
    expect(dispenseProblem(start, 'p1', [])).toBe('Add some paint first.')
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

  it('both players can use the mixer one after the other', () => {
    let state = game(AT_MIXER, NEAR_MIXER, [mixerCan()])
    state = openAtMixer(state)
    state = dispense(state, ['white', 'white'])
    // p1 steps aside; p2 steps up once pouring is done and tops up.
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === 'p1' ? { ...p, ...PARKED } : { ...p, ...AT_MIXER }
      ),
    }
    state = steps(state, pourTicks() * 2)
    state = openAtMixer(state, 'p2')
    expect(mixerLockOf(state, 'p2')).not.toBeNull()
    state = dispense(state, ['white', 'yellow'], 'p2')
    state = steps(state, pourTicks() * 2)
    expect(canOf(state).ounces).toEqual(toOunces({ white: 3, yellow: 1 }))
  })
})

describe('mixer inputs from untrusted sources', () => {
  it('keeps a valid sheen and pours, and drops the command for bad ones', () => {
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'interact', sheen: 'satin' })).toEqual({
      moveX: 0,
      moveY: 0,
      action: 'interact',
      sheen: 'satin',
    })
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'interact', sheen: 'shiny' }).action).toBe(
      'none'
    )
    expect(
      sanitizeInput({ moveX: 0, moveY: 0, action: 'mixerDispense', pours: ['white', 'blue'] })
    ).toEqual({ moveX: 0, moveY: 0, action: 'mixerDispense', pours: ['white', 'blue'] })
    for (const pours of [
      undefined,
      'white',
      ['white', 'paint'],
      Array(CONFIG.canSizeOunces + 1).fill('white'),
    ]) {
      expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'mixerDispense', pours }).action).toBe(
        'none'
      )
    }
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
    expect(full.stock.ounces).toEqual(toOunces({ white: 50, yellow: 16, blue: 16 }))
  })
})

describe('mixer icon', () => {
  it('shows nothing for an empty can, and never the pours being entered', () => {
    expect(mixerIcons(game(AT_MIXER, PARKED, [mixerCan()]))).toEqual([])
    expect(mixerIcons(openAtMixer(game(AT_MIXER, PARKED, [mixerCan()])))).toEqual([])
  })

  it('shows the color being made once pouring starts, then what is in the can', () => {
    let state = dispense(openAtMixer(game(AT_MIXER, PARKED, [mixerCan()])), [
      'white',
      'white',
      'white',
      'blue',
    ])
    expect(mixerIcons(state)).toEqual([
      {
        stationId: 'mixer-1',
        text: 'BLU-02 Sky Blue',
        swatch: expect.any(Number),
        pouring: true,
        paused: false,
      },
    ])
    // Outside working hours the pour is held: the icon says so instead of "Pouring…".
    const closed = { ...state, day: { ...state.day, phase: 'results' as const, ticksLeft: null } }
    expect(mixerIcons(closed)[0]).toMatchObject({ pouring: false, paused: true })
    expect(mixerTargetOunces(state, 'mixer-1', 0)).toEqual(toOunces({ white: 3, blue: 1 }))
    state = steps(state, pourTicks() * 4)
    expect(mixerIcons(state)[0]).toMatchObject({ text: 'BLU-02 Sky Blue', pouring: false })
  })

  it('says "Custom mix" for a full can that is no catalog color, and how full otherwise', () => {
    const custom = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ yellow: 3, blue: 1 }), state: 'mixing' }),
    ])
    expect(mixerIcons(custom)[0].text).toBe('Custom mix')
    const partial = game(AT_MIXER, PARKED, [
      mixerCan({ ounces: toOunces({ white: 2 }), state: 'mixing' }),
    ])
    expect(mixerIcons(partial)[0].text).toBe(`2/${CONFIG.canSizeOunces} oz`)
  })
})
