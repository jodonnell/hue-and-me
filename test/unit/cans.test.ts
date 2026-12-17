import {
  CAN_STATES,
  CONFIG,
  addScoop,
  allUnlocks,
  baseShakeTicks,
  canContentsProblem,
  contentsOf,
  createGame,
  emptyCanContents,
  finishShaking,
  finishedCanContents,
  hammerLid,
  hammerTicks,
  markReady,
  markStored,
  materialCost,
  maxScoops,
  mixedBaseContents,
  normalizeCanProgress,
  pourBaseInto,
  pourBaseLiquid,
  pourIngredient,
  pourInto,
  pourOut,
  putLid,
  readCanContents,
  readStock,
  scoopPowder,
  scoopProblem,
  shakeCan,
  shakeTicks,
  shakeTotal,
  shakingDone,
  startShaking,
  startingStock,
  startingUnlocks,
  takeEmptyCan,
  toOunces,
  toUnits,
  totalOunces,
  unlockEverything,
  unlockGroup,
  unlockSheen,
  unmarkFinished,
  updateCan,
  type Can,
  type CanContents,
  type CanState,
  type GameState,
  type Outcome,
} from '@/src/sim'

const HAMMER = hammerTicks()
const SHAKE = shakeTicks()
const BASE_SHAKE = baseShakeTicks()

function value<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`refused: ${outcome.reason}`)
  return outcome.value
}

function reason<T>(outcome: Outcome<T>): string {
  if (outcome.ok) throw new Error('expected a refusal')
  return outcome.reason
}

/** An unmixed base (8.1): a full can's water and resin and 2 scoops (Satin, once mixed). */
function unmixedBase(): CanContents {
  const base = { ...emptyCanContents(), state: 'base' as const, water: 200, resin: 200, scoops: 2 }
  return { ...base, cost: materialCost(base) }
}

/**
 * A can that could exist in each state (a Matte base from baseMixed, Sky Blue Matte from mixing
 * on; mixing is a full can).
 */
function sample(state: CanState): CanContents {
  const finished = finishedCanContents('BLU-02', 'matte')
  switch (state) {
    case 'empty':
      return emptyCanContents()
    case 'base':
      return unmixedBase()
    case 'baseShaking':
      return { ...unmixedBase(), state, shakeTicks: 1 }
    case 'baseMixed':
      return mixedBaseContents('matte')
    case 'mixing':
      return { ...finished, state, hammerTicks: 0, shakeTicks: 0 }
    case 'looseLid':
      return { ...finished, state, hammerTicks: 0, shakeTicks: 0 }
    case 'hammering':
      return { ...finished, state, hammerTicks: 1, shakeTicks: 0 }
    case 'sealed':
      return { ...finished, state, shakeTicks: 0 }
    case 'shaking':
      return { ...finished, state, shakeTicks: 1 }
    default:
      return { ...finished, state }
  }
}

describe('a can through production', () => {
  it('goes empty → base → base shaking → mixed base → mixing → loose lid → hammering → sealed → shaking → finished', () => {
    let can = emptyCanContents()
    const check = () => {
      expect(canContentsProblem(can)).toBeNull()
      expect(can.cost).toBe(materialCost(can))
    }
    check()
    // The base (8.1): 2 oz of water, 2 oz of resin and 2 scoops for Satin.
    can = value(pourBaseInto(can, 'water', 200))
    expect(can.state).toBe('base')
    check()
    can = value(pourBaseInto(can, 'resin', 200))
    can = value(addScoop(can))
    can = value(addScoop(can))
    expect(can).toMatchObject({ state: 'base', water: 200, resin: 200, scoops: 2, sheen: null })
    check()
    can = value(startShaking(can))
    expect(can).toMatchObject({ state: 'baseShaking', shakeTicks: 0 })
    can = value(shakeCan(can, BASE_SHAKE - 1))
    expect(reason(finishShaking(can))).toBe('Still shaking.')
    can = value(shakeCan(can, 5))
    expect(can.shakeTicks).toBe(BASE_SHAKE)
    check()
    can = value(finishShaking(can))
    expect(can).toEqual(mixedBaseContents('satin'))
    // Pigments: Guac Talk's recipe (1:2:1) scaled to a full can's 4 oz of pigments.
    for (const ingredient of ['white', 'yellow', 'yellow', 'blue'] as const) {
      can = value(pourInto(can, ingredient, 100))
      expect(can.state).toBe('mixing')
      check()
    }
    expect(can.ounces).toEqual(toOunces({ white: 1, yellow: 2, blue: 1 }))
    // Guac Talk Satin: $3 can + $2 powder + $1 resin + $3.50 pigments, rounded.
    expect(can.cost).toBe(10)
    can = value(putLid(can))
    expect(can.state).toBe('looseLid')
    can = value(hammerLid(can, 10))
    expect(can).toMatchObject({ state: 'hammering', hammerTicks: 10 })
    check()
    // Interrupted: progress is kept, and the rest seals it (never past the total).
    can = value(hammerLid(can, HAMMER))
    expect(can).toMatchObject({ state: 'sealed', hammerTicks: HAMMER })
    check()
    can = value(startShaking(can))
    expect(can).toMatchObject({ state: 'shaking', shakeTicks: 0 })
    can = value(shakeCan(can, SHAKE - 1))
    expect(shakingDone(can)).toBe(false)
    expect(reason(finishShaking(can))).toBe('Still shaking.')
    can = value(shakeCan(can, 5))
    expect(shakingDone(can)).toBe(true)
    expect(can.shakeTicks).toBe(SHAKE)
    check()
    can = value(finishShaking(can))
    expect(can).toEqual(finishedCanContents('GRN-02', 'satin'))
    can = value(markReady(can))
    expect(can.state).toBe('ready')
    can = value(unmarkFinished(can))
    can = value(markStored(can))
    expect(can.state).toBe('stored')
    check()
  })

  it('never changes the can it was given', () => {
    const can = sample('baseMixed')
    const copy = structuredClone(can)
    pourInto(can, 'white', 100)
    pourOut(can)
    const base = sample('base')
    const baseCopy = structuredClone(base)
    pourBaseInto(base, 'water', 10)
    addScoop(base)
    startShaking(base)
    expect(can).toEqual(copy)
    expect(base).toEqual(baseCopy)
  })
})

describe('can transitions', () => {
  type Transition = (can: CanContents) => Outcome<unknown>
  const transitions: [string, Transition, CanState[]][] = [
    ['pourBaseInto', (c) => pourBaseInto(c, 'water', 10), ['empty', 'base']],
    ['addScoop', (c) => addScoop(c), ['empty', 'base']],
    ['pourInto', (c) => pourInto(c, 'white', 10), ['baseMixed', 'mixing']],
    ['pourOut', (c) => pourOut(c), ['base', 'baseMixed', 'mixing']],
    ['putLid', (c) => putLid(c), ['mixing']],
    ['hammerLid', (c) => hammerLid(c, 1), ['looseLid', 'hammering']],
    ['startShaking', (c) => startShaking(c), ['base', 'sealed']],
    ['shakeCan', (c) => shakeCan(c, 1), ['baseShaking', 'shaking']],
    [
      'finishShaking',
      (c) => finishShaking({ ...c, shakeTicks: shakeTotal(c) }),
      ['baseShaking', 'shaking'],
    ],
    ['markReady', (c) => markReady(c), ['finished']],
    ['markStored', (c) => markStored(c), ['finished']],
    ['unmarkFinished', (c) => unmarkFinished(c), ['ready', 'stored']],
  ]

  it.each(transitions)('%s is allowed only from %j', (_, transition, allowed) => {
    for (const state of CAN_STATES) {
      const outcome = transition(sample(state))
      expect([state, outcome.ok]).toEqual([state, allowed.includes(state)])
      if (!outcome.ok) expect(outcome.reason).toMatch(/\w/)
    }
  })

  it('every sample can is one that could exist', () => {
    for (const state of CAN_STATES) expect(canContentsProblem(sample(state))).toBeNull()
  })

  it('a base takes water, resin and scoops before it is mixed, never past the can’s capacity', () => {
    let can = value(pourBaseInto(emptyCanContents(), 'resin', 37))
    expect(can).toMatchObject({ state: 'base', water: 0, resin: 37, scoops: 0 })
    expect(can.cost).toBe(materialCost(can))
    // A scoop alone makes a base too (it takes no room).
    expect(value(addScoop(emptyCanContents()))).toMatchObject({ state: 'base', scoops: 1 })
    for (let i = 0; i < maxScoops(); i++) can = value(addScoop(can))
    expect(can.scoops).toBe(4)
    expect(reason(addScoop(can))).toBe('No more than 4 scoops in a base.')
    expect(reason(pourBaseInto(can, 'glue' as never, 10))).toBe('Unknown liquid.')
    expect(reason(pourBaseInto(can, 'water', 0))).toBe('Nothing to pour.')
    expect(reason(pourBaseInto(can, 'water', 1.5))).toBe('Nothing to pour.')
    // Water has room up to the can's capacity (10 oz), and no more.
    const full = value(pourBaseInto(can, 'water', 2000))
    expect(full.water + full.resin).toBe(toUnits(CONFIG.mixing.canCapacityOunces))
    expect(reason(pourBaseInto(full, 'resin', 1))).toBe('The can is full.')
    // Once it's in the shaker or mixed, nothing more goes in at the base station.
    for (const [state, why] of [
      ['baseShaking', 'The base is in the shaker.'],
      ['baseMixed', 'The base is already mixed.'],
      ['mixing', 'The base is already mixed.'],
      ['looseLid', 'The lid is already on.'],
    ] as const) {
      expect(reason(pourBaseInto(sample(state), 'water', 10))).toBe(why)
      expect(reason(addScoop(sample(state)))).toBe(why)
    }
  })

  it('a base gets its sheen from its scoops when its shake is done', () => {
    const sheens = [
      [0, 'highGloss'],
      [1, 'semiGloss'],
      [2, 'satin'],
      [3, 'eggshell'],
      [4, 'matte'],
    ] as const
    for (const [scoops, sheen] of sheens) {
      let can = { ...unmixedBase(), scoops }
      can = { ...can, cost: materialCost(can) }
      can = value(shakeCan(value(startShaking(can)), BASE_SHAKE))
      expect(value(finishShaking(can))).toMatchObject({ state: 'baseMixed', sheen, scoops })
    }
    // A base needs water or resin to be shaken: scoops alone are refused.
    expect(reason(startShaking(value(addScoop(emptyCanContents()))))).toBe('Pour the base first.')
    expect(reason(startShaking(sample('empty')))).toBe('Prepare a base first.')
    expect(reason(startShaking(sample('baseMixed')))).toBe('The base is already mixed.')
    expect(reason(startShaking(sample('baseShaking')))).toBe('Already shaking.')
  })

  it('pour pigments only on a mixed base, in hundredths of an ounce, never past the can’s capacity', () => {
    expect(reason(pourInto(emptyCanContents(), 'white', 10))).toBe('Prepare a base first.')
    expect(reason(pourInto(sample('base'), 'white', 10))).toBe('Mix the base first.')
    expect(reason(pourInto(sample('baseShaking'), 'white', 10))).toBe('Mix the base first.')
    expect(reason(pourInto(sample('looseLid'), 'white', 10))).toBe('The lid is already on.')
    expect(reason(pourInto(sample('baseMixed'), 'glue' as never, 10))).toBe('Unknown ingredient.')
    expect(reason(pourInto(sample('baseMixed'), 'white', 0))).toBe('Nothing to pour.')
    expect(reason(pourInto(sample('baseMixed'), 'white', 0.5))).toBe('Nothing to pour.')
    // Fractional ounces: 0.37 oz, then topped up.
    const partial = value(pourInto(sample('baseMixed'), 'white', 37))
    expect(partial.ounces).toEqual(toOunces({ white: 0.37 }))
    expect(value(pourInto(partial, 'blue', 120)).ounces).toEqual(
      toOunces({ white: 0.37, blue: 1.2 })
    )
    // An 8 oz can (4 oz of base, 4 of pigments) leaves room: a pour stops at the 10 oz capacity,
    // base included, and a full can takes no more.
    const full = value(pourInto(sample('mixing'), 'white', 600))
    expect(totalOunces(full.ounces)).toBe(600)
    expect(full.water + full.resin + totalOunces(full.ounces)).toBe(
      toUnits(CONFIG.mixing.canCapacityOunces)
    )
    expect(canContentsProblem(full)).toBeNull()
    expect(reason(pourInto(full, 'white', 1))).toBe('The can is full.')
  })

  it('pour out wastes the base and paint, leaving an empty can', () => {
    for (const state of ['base', 'baseMixed', 'mixing'] as const) {
      const before = sample(state)
      const { can, wasted } = value(pourOut(before))
      expect(can).toEqual(emptyCanContents())
      expect(wasted).toBe(before.cost - can.cost)
      expect(canContentsProblem(can)).toBeNull()
    }
    expect(reason(pourOut(sample('empty')))).toBe('There is nothing to pour out.')
    expect(reason(pourOut(sample('looseLid')))).toBe('The can is closed.')
  })

  it('lid any can with paint in it (5.4: no fixed amount), never a base', () => {
    const partial = value(pourInto(sample('baseMixed'), 'white', 30))
    expect(value(putLid(partial)).state).toBe('looseLid')
    expect(reason(putLid(emptyCanContents()))).toBe('Pour some paint first.')
    expect(reason(putLid(sample('base')))).toBe('Mix the base first.')
    expect(reason(putLid(sample('baseShaking')))).toBe('Mix the base first.')
    expect(reason(putLid(sample('baseMixed')))).toBe('Add pigments at the mixer first.')
    expect(reason(putLid(sample('looseLid')))).toBe('The can already has a lid.')
  })

  it('hammer only a loose lid, and only forwards', () => {
    expect(reason(hammerLid(sample('mixing'), 1))).toBe('Put a lid on first.')
    expect(reason(hammerLid(sample('sealed'), 1))).toBe('Already sealed.')
    expect(reason(hammerLid(sample('looseLid'), 0))).toBe('Nothing to hammer.')
    expect(reason(hammerLid(sample('looseLid'), 1.5))).toBe('Nothing to hammer.')
    expect(value(hammerLid(sample('looseLid'), HAMMER - 1)).state).toBe('hammering')
    expect(value(hammerLid(sample('looseLid'), HAMMER)).state).toBe('sealed')
  })

  it('shake only sealed cans, for exactly the configured time', () => {
    expect(reason(startShaking(sample('looseLid')))).toBe(
      'Only sealed cans and bases can be shaken.'
    )
    expect(reason(startShaking(sample('hammering')))).toBe(
      'Only sealed cans and bases can be shaken.'
    )
    expect(reason(startShaking(sample('shaking')))).toBe('Already shaking.')
    expect(reason(shakeCan(sample('sealed'), 1))).toBe('The can is not in the shaker.')
    expect(reason(shakeCan(sample('shaking'), -1))).toBe('Nothing to shake.')
    let can = value(startShaking(sample('sealed')))
    for (let i = 0; i < SHAKE; i++) can = value(shakeCan(can, 1))
    expect(can.shakeTicks).toBe(SHAKE)
    expect(SHAKE).toBe(CONFIG.shakeSeconds * CONFIG.tickRate)
    expect(HAMMER).toBe(CONFIG.hammerSeconds * CONFIG.tickRate)
    expect(BASE_SHAKE).toBe(CONFIG.baseShakeSeconds * CONFIG.tickRate)
    expect(reason(shakeCan(can, 1))).toBe('Already done.')
    expect(value(finishShaking(can)).state).toBe('finished')
  })

  it('put away only finished paint', () => {
    expect(reason(markReady(sample('shaking')))).toBe(
      'Only finished paint goes in the pickup area.'
    )
    expect(reason(markStored(sample('sealed')))).toBe('Only finished paint goes on the shelf.')
    expect(reason(unmarkFinished(sample('finished')))).toBe('The can is not put away.')
  })
})

describe('canContentsProblem', () => {
  it('refuses contents the sim could never make', () => {
    const bad: CanContents[] = [
      { ...sample('empty'), ounces: toOunces({ white: 1 }) },
      { ...sample('empty'), water: 10 },
      { ...sample('empty'), sheen: 'matte' },
      { ...sample('empty'), hammerTicks: 1 },
      { ...sample('base'), sheen: 'satin' }, // the sheen comes from the shake
      { ...sample('base'), ounces: toOunces({ white: 1 }) }, // pigments before the base is mixed
      { ...sample('base'), scoops: 5 }, // more scoops than any sheen takes
      { ...sample('base'), water: -1 },
      { ...sample('base'), resin: 0.5 },
      { ...sample('baseShaking'), shakeTicks: BASE_SHAKE + 1 },
      { ...sample('baseShaking'), water: 0, resin: 0 },
      { ...sample('baseMixed'), sheen: 'satin' }, // not what its 4 scoops make
      { ...sample('baseMixed'), water: 0, resin: 0 },
      { ...sample('mixing'), sheen: null },
      { ...sample('mixing'), ounces: toOunces({}) },
      { ...sample('mixing'), water: 0, resin: 0 }, // paint without a base
      { ...sample('mixing'), ounces: toOunces({ white: 6.01 }) }, // over the can's capacity
      { ...sample('mixing'), ounces: { ...toOunces({}), white: 150.5 } }, // not whole hundredths
      { ...sample('mixing'), ounces: toOunces({ white: -1, blue: 1 }) },
      { ...sample('looseLid'), ounces: toOunces({}) }, // a lid on no paint
      { ...sample('looseLid'), hammerTicks: 1 },
      { ...sample('hammering'), hammerTicks: 0 },
      { ...sample('hammering'), hammerTicks: HAMMER },
      { ...sample('sealed'), hammerTicks: HAMMER - 1 },
      { ...sample('sealed'), shakeTicks: 1 },
      { ...sample('shaking'), shakeTicks: SHAKE + 1 },
      { ...sample('finished'), shakeTicks: SHAKE - 1 },
      { ...sample('stored'), cost: -1 },
      { ...sample('stored'), cost: sample('stored').cost + 1 }, // not the contents' cost
      { ...sample('empty'), cost: 4 }, // not an empty can's cost
      { ...sample('baseMixed'), cost: sample('baseMixed').cost - 1 }, // powder not paid for
      { ...sample('stored'), cost: 1.5 },
      { ...sample('stored'), state: 'sold' as never },
      { ...sample('stored'), sheen: 'glitter' as never },
    ]
    for (const can of bad) expect(canContentsProblem(can)).not.toBeNull()
  })

  it('fits saved progress to a retuned config', () => {
    expect(normalizeCanProgress({ ...sample('sealed'), hammerTicks: 3 })).toEqual(sample('sealed'))
    expect(normalizeCanProgress({ ...sample('hammering'), hammerTicks: 10_000 }).hammerTicks).toBe(
      HAMMER - 1
    )
    expect(normalizeCanProgress({ ...sample('stored'), shakeTicks: 2 })).toEqual(sample('stored'))
    expect(normalizeCanProgress({ ...sample('shaking'), shakeTicks: 10_000 }).shakeTicks).toBe(
      SHAKE
    )
    expect(normalizeCanProgress(sample('mixing'))).toEqual(sample('mixing'))
  })
})

describe('readCanContents', () => {
  it('reads only what the sim could have made, copying only content fields', () => {
    const raw = JSON.parse(JSON.stringify({ ...sample('shaking'), id: 'x', extra: 1 }))
    expect(readCanContents(raw)).toEqual(sample('shaking'))
    expect(readCanContents({ ...raw, cost: raw.cost + 1 })).toBeNull()
    expect(readCanContents({ ...raw, shakeTicks: SHAKE + 1 })).toBeNull()
    expect(readCanContents({ ...raw, ounces: { white: 4 } })).toBeNull()
    expect(readCanContents(null)).toBeNull()
  })

  it('fits saved progress and cost to the current config when asked', () => {
    const raw = { ...sample('sealed'), hammerTicks: 3, cost: 999 }
    expect(readCanContents(raw)).toBeNull()
    expect(readCanContents(raw, CONFIG, { fitToConfig: true })).toEqual(sample('sealed'))
  })

  it('reads stock with every amount bounded', () => {
    expect(readStock(JSON.parse(JSON.stringify(startingStock())), 10_000)).toEqual(startingStock())
    expect(readStock(startingStock(), 2000)).toBeNull() // 96 oz (9600) of White is over the cap
    const fraction = { ...startingStock(), ounces: { ...startingStock().ounces, white: 12.5 } }
    expect(readStock(fraction, 10_000)).toBeNull() // hundredths of an ounce are whole
    expect(readStock({ ...startingStock(), resin: undefined }, 10_000)).toBeNull()
    expect(readStock({ ...startingStock(), powder: -1 }, 10_000)).toBeNull()
  })
})

describe('stock', () => {
  const HELD = { kind: 'player', playerId: 'p1' } as const

  it("starts with the Inventory spec's supplies", () => {
    expect(startingStock()).toEqual({
      emptyCans: 16,
      ounces: { white: 9600, yellow: 4800, blue: 4800, red: 0, black: 0 }, // hundredths of an oz
      resin: 4800, // 48 oz, in hundredths of an oz (8.1)
      powder: 60, // scoops
    })
    // 5.10: the front starts full from it (6 cans, 16 oz in each of the mixer's canisters), the
    // rest in the warehouse. 8.4: and the base station's resin canister (32 oz) and powder hopper
    // (48 scoops). 8.5: from 16 oz and 24 scoops, leaving 16 oz and 12 scoops in the warehouse
    // (from 32 oz and 36).
    const game = createGame(1)
    expect(game.stock).toEqual({
      emptyCans: 10,
      ounces: { white: 8000, yellow: 3200, blue: 3200, red: 0, black: 0 },
      resin: 1600,
      powder: 12,
    })
    expect(game.front.emptyCans).toBe(6)
    expect([game.front.resin, game.front.powder]).toEqual([3200, 48])
    expect(game.front.canisters).toEqual([
      { stationId: 'mixer-1', ounces: { white: 1600, yellow: 1600, blue: 1600, red: 0, black: 0 } },
    ])
  })

  it('taking an empty can uses one up front, and none are left to take when out', () => {
    let state = createGame(1)
    for (let i = 0; i < 6; i++) {
      const taken = value(takeEmptyCan(state, { kind: 'slot', stationId: 'shelf-1', slot: 0 }))
      expect(taken.can).toEqual({
        id: `can-${i + 1}`,
        ...emptyCanContents(),
        location: { kind: 'slot', stationId: 'shelf-1', slot: 0 },
        assignment: null,
      })
      state = taken.state
    }
    expect(state.front.emptyCans).toBe(0)
    // The warehouse still has 10: a case has to be fetched for more.
    expect(state.stock.emptyCans).toBe(10)
    expect(reason(takeEmptyCan(state, HELD))).toBe('Out of empty cans.')
  })

  const IN_MIXER = { kind: 'slot', stationId: 'mixer-1', slot: 0 } as const
  const AT_BASE = { kind: 'slot', stationId: 'base-station', slot: 0 } as const

  function withCan(
    contents: CanContents = emptyCanContents(),
    location: Can['location'] = HELD
  ): GameState {
    const game = createGame(1)
    return {
      ...game,
      cans: [{ id: 'can-1', ...contents, location, assignment: null }],
      nextCanId: 2,
    }
  }

  it('at the base station, water is free, resin comes from its canister and adds its cost', () => {
    let state = withCan(emptyCanContents(), AT_BASE)
    const start = state.front
    const warehouse = state.stock
    let poured = value(pourBaseLiquid(state, 'can-1', 'water', 200))
    expect(poured.poured).toBe(200)
    state = poured.state
    expect(state.front).toEqual(start)
    expect(state.cans[0]).toMatchObject({ state: 'base', water: 200, cost: 3 })
    poured = value(pourBaseLiquid(state, 'can-1', 'resin', 200))
    state = poured.state
    // 8.4: from the station's own canister; the warehouse is untouched.
    expect(state.front).toEqual({ ...start, resin: start.resin - 200 })
    expect(state.stock).toBe(warehouse)
    expect(state.cans[0]).toMatchObject({ resin: 200, cost: 3 + 1 })
    // Never more resin than the canister has: then it's empty, though the warehouse has some.
    const low = { ...state, front: { ...state.front, resin: 30 } }
    poured = value(pourBaseLiquid(low, 'can-1', 'resin', 50))
    expect(poured.poured).toBe(30)
    expect(poured.state.front.resin).toBe(0)
    expect(poured.state.stock.resin).toBeGreaterThan(0)
    expect(reason(pourBaseLiquid(poured.state, 'can-1', 'resin', 10))).toBe(
      'The resin canister is empty.'
    )
    // Water has no stock to run out of.
    expect(value(pourBaseLiquid(poured.state, 'can-1', 'water', 10)).poured).toBe(10)
    expect(reason(pourBaseLiquid(withCan(), 'can-1', 'water', 10))).toBe(
      'Put the can in the base station first.'
    )
    expect(reason(pourBaseLiquid(state, 'can-9', 'water', 10))).toBe('No such can.')
  })

  it('a scoop of matting powder comes from the station’s hopper, one at a time, up to 4', () => {
    let state = withCan(emptyCanContents(), AT_BASE)
    const start = state.front
    const warehouse = state.stock
    for (let i = 1; i <= 4; i++) {
      state = value(scoopPowder(state, 'can-1'))
      expect(state.front).toEqual({ ...start, powder: start.powder - i })
      expect(state.cans[0]).toMatchObject({ state: 'base', scoops: i, cost: 3 + i })
    }
    expect(state.stock).toBe(warehouse)
    expect(reason(scoopPowder(state, 'can-1'))).toBe('No more than 4 scoops in a base.')
    expect(state.front.powder).toBe(start.powder - 4)
    // 8.4: an empty hopper scoops nothing, though the warehouse has powder.
    const out = withCan(emptyCanContents(), AT_BASE)
    expect(reason(scoopPowder({ ...out, front: { ...out.front, powder: 0 } }, 'can-1'))).toBe(
      'The powder hopper is empty.'
    )
    expect(reason(scoopPowder(withCan(), 'can-1'))).toBe('Put the can in the base station first.')
  })

  it('says why a scoop of powder cannot go in, the same for the sim and the panel (8.1)', () => {
    expect(scoopProblem(sample('empty'), 5)).toBeNull()
    expect(scoopProblem({ ...sample('base'), scoops: 3 }, 1)).toBeNull()
    expect(scoopProblem({ ...sample('base'), scoops: 4 }, 5)).toBe(
      'No more than 4 scoops in a base.'
    )
    expect(scoopProblem(sample('base'), 0)).toBe('The powder hopper is empty.')
    expect(scoopProblem(sample('baseShaking'), 5)).toBe('The base is in the shaker.')
    expect(scoopProblem(sample('baseMixed'), 5)).toBe('The base is already mixed.')
    expect(scoopProblem(sample('mixing'), 5)).toBe('The base is already mixed.')
    for (const lidded of ['looseLid', 'hammering', 'sealed', 'shaking', 'finished'] as const) {
      expect(scoopProblem(sample(lidded), 5), lidded).toBe('The lid is already on.')
    }
    // The base's problem comes first, then the scoops, then the stock.
    expect(scoopProblem({ ...sample('baseMixed'), scoops: 4 }, 0)).toBe(
      'The base is already mixed.'
    )
    // scoopPowder gives the same reason for a lidded can at the base station.
    const lidded = withCan(sample('sealed'), AT_BASE)
    expect(reason(scoopPowder(lidded, 'can-1'))).toBe('The lid is already on.')
  })

  it("pouring takes what it pours from the mixer's canister and adds its cost", () => {
    let state = withCan(sample('baseMixed'), IN_MIXER)
    const warehouse = state.stock
    state = value(pourIngredient(state, 'can-1', 'white', 200)).state
    state = value(pourIngredient(state, 'can-1', 'blue', 200)).state
    expect(state.front.canisters[0].ounces).toEqual(toOunces({ white: 14, yellow: 16, blue: 14 }))
    // The warehouse is untouched (5.10).
    expect(state.stock).toBe(warehouse)
    // A Matte base ($3 can, $4 powder, $1 resin), then $1 of White and $2 of Blue.
    expect(state.cans[0]).toMatchObject({ state: 'mixing', cost: 8 + 1 + 2 })
    // Fractional pours, and never more than the canister holds or the can's room.
    const low = {
      ...state,
      front: {
        ...state.front,
        canisters: [{ stationId: 'mixer-1', ounces: { ...toOunces({ white: 14 }), blue: 25 } }],
      },
    }
    const poured = value(pourIngredient(low, 'can-1', 'blue', 40))
    expect(poured.poured).toBe(25)
    expect(poured.state.front.canisters[0].ounces.blue).toBe(0)
    expect(poured.state.cans[0].ounces.blue).toBe(225)
    // Then the empty canister pours nothing, though the warehouse has Blue.
    expect(poured.state.stock.ounces.blue).toBe(3200)
    expect(reason(pourIngredient(poured.state, 'can-1', 'blue', 10))).toBe(
      'The Blue canister is empty.'
    )
  })

  it('refuses a pour that is locked, out of stock or into a full can, using nothing', () => {
    const start = withCan(sample('baseMixed'), IN_MIXER)
    expect(reason(pourIngredient(start, 'can-1', 'red', 10))).toBe('That ingredient is locked.')
    const unlocked = { ...start, unlocks: allUnlocks() }
    expect(reason(pourIngredient(unlocked, 'can-1', 'red', 10))).toBe('The Red canister is empty.')
    const full = withCan(value(pourInto(sample('mixing'), 'white', 200)), IN_MIXER)
    expect(reason(pourIngredient(full, 'can-1', 'white', 10))).toBe('The can is full.')
    expect(
      reason(pourIngredient(withCan(emptyCanContents(), IN_MIXER), 'can-1', 'white', 10))
    ).toBe('Prepare a base first.')
    expect(reason(pourIngredient(withCan(sample('base'), IN_MIXER), 'can-1', 'white', 10))).toBe(
      'Mix the base first.'
    )
    expect(reason(pourIngredient(withCan(sample('baseMixed')), 'can-1', 'white', 10))).toBe(
      'Put the can in a mixer first.'
    )
  })

  it('runs a can of Sky Blue Matte off the starting stock exactly', () => {
    let state = createGame(1)
    const taken = value(takeEmptyCan(state, AT_BASE))
    const id = taken.can.id
    state = value(pourBaseLiquid(taken.state, id, 'water', 200)).state
    state = value(pourBaseLiquid(state, id, 'resin', 200)).state
    for (let i = 0; i < 4; i++) state = value(scoopPowder(state, id))
    state = value(updateCan(state, id, startShaking))
    state = value(updateCan(state, id, (c) => shakeCan(c, BASE_SHAKE)))
    state = value(updateCan(state, id, finishShaking))
    // Into the mixer (by hand) for Sky Blue's pigments: 3 oz White, 1 oz Blue.
    state = {
      ...state,
      cans: state.cans.map((c) => (c.id === id ? { ...c, location: IN_MIXER } : c)),
    }
    state = value(pourIngredient(state, id, 'white', 300)).state
    state = value(pourIngredient(state, id, 'blue', 100)).state
    state = value(updateCan(state, id, putLid))
    expect(state.stock).toEqual(createGame(1).stock)
    // 8.5: from a fuller canister and hopper (32 oz and 48 scoops, from 16 oz and 24).
    expect([state.front.resin, state.front.powder]).toEqual([3000, 44])
    expect(state.front.emptyCans).toBe(5)
    expect(state.front.canisters[0].ounces).toEqual(toOunces({ white: 13, yellow: 16, blue: 15 }))
    expect(contentsOf(state.cans[0])).toEqual({
      ...finishedCanContents('BLU-02', 'matte'),
      state: 'looseLid',
      hammerTicks: 0,
      shakeTicks: 0,
    })
    expect(state.cans[0].cost).toBe(11)
    expect(reason(updateCan(state, 'can-9', putLid))).toBe('No such can.')
  })
})

describe('unlocks', () => {
  it('start with the start group (the Days spec, days 1–2), Matte and Semi-Gloss, one-can orders', () => {
    expect(startingUnlocks()).toEqual({
      ingredients: ['white', 'yellow', 'blue'],
      sheens: ['matte', 'semiGloss'],
      colors: ['WHT-01', 'BLU-02', 'YLW-02'],
      orderSize: 1,
      machines: ['shaker', 'mixer', 'lidStation'],
      expansions: ['warehouse'],
    })
    expect(createGame(1).unlocks).toEqual(startingUnlocks())
  })

  it('open a group at a time, keeping catalog order', () => {
    const start = { ...startingUnlocks(), colors: ['WHT-01', 'BLU-02', 'YLW-02'] }
    const red = unlockGroup(start, 'red')
    expect(red.ingredients).toEqual(['white', 'yellow', 'blue', 'red'])
    expect(red.colors).toEqual([
      'WHT-01',
      'BLU-02',
      'YLW-02',
      'RED-01',
      'PNK-01',
      'ORG-01',
      'PUR-01',
      'ORG-02',
      'PUR-02',
      'CRL-01',
    ])
    expect(unlockGroup(red, 'red')).toEqual(red)
    expect(unlockSheen(red, 'eggshell').sheens).toEqual(['matte', 'semiGloss', 'eggshell'])
  })

  it('can all be unlocked by the debug toggle', () => {
    const all = allUnlocks()
    expect(all.ingredients).toHaveLength(5)
    expect(all.sheens).toHaveLength(5)
    expect(all.colors).toEqual(CONFIG.colors.map((c) => c.code))
    expect(all.orderSize).toBe(4)
    expect(unlockEverything(createGame(1)).unlocks).toEqual(all)
    const debug = { ...CONFIG, debug: { ...CONFIG.debug, unlockEverything: true } }
    expect(createGame(1, debug).unlocks).toEqual(all)
  })
})
