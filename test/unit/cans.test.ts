import {
  CAN_STATES,
  CONFIG,
  allUnlocks,
  applySheen,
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
  normalizeCanProgress,
  pourIngredient,
  pourOunce,
  pourOut,
  putLid,
  readCanContents,
  readStock,
  setSheen,
  shakeCan,
  shakeTicks,
  shakingDone,
  startShaking,
  startingStock,
  startingUnlocks,
  takeEmptyCan,
  toOunces,
  unlockEverything,
  unlockGroup,
  unlockSheen,
  unmarkFinished,
  updateCan,
  type CanContents,
  type CanState,
  type GameState,
  type Outcome,
} from '@/src/sim'

const HAMMER = hammerTicks()
const SHAKE = shakeTicks()

function value<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`refused: ${outcome.reason}`)
  return outcome.value
}

function reason<T>(outcome: Outcome<T>): string {
  if (outcome.ok) throw new Error('expected a refusal')
  return outcome.reason
}

/** A can that could exist in each state (Sky Blue Matte from mixing on; mixing is full). */
function sample(state: CanState): CanContents {
  const finished = finishedCanContents('BLU-02', 'matte')
  switch (state) {
    case 'empty':
      return { ...emptyCanContents(), sheen: 'matte', cost: 5 }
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
  it('goes empty → sheen → mixing → loose lid → hammering → sealed → shaking → finished', () => {
    let can = emptyCanContents()
    const check = () => {
      expect(canContentsProblem(can)).toBeNull()
      expect(can.cost).toBe(materialCost(can.ounces, can.sheen))
    }
    check()
    can = value(setSheen(can, 'satin'))
    check()
    for (const ingredient of ['white', 'yellow', 'yellow', 'blue'] as const) {
      can = value(pourOunce(can, ingredient))
      expect(can.state).toBe('mixing')
      check()
    }
    expect(can.ounces).toEqual(toOunces({ white: 1, yellow: 2, blue: 1 }))
    expect(can.cost).toBe(14) // Guac Talk Satin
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
    expect(can).toEqual({ ...finishedCanContents('GRN-02', 'satin') })
    can = value(markReady(can))
    expect(can.state).toBe('ready')
    can = value(unmarkFinished(can))
    can = value(markStored(can))
    expect(can.state).toBe('stored')
    check()
  })

  it('never changes the can it was given', () => {
    const can = sample('empty')
    const copy = structuredClone(can)
    pourOunce(can, 'white')
    pourOut(sample('mixing'))
    expect(can).toEqual(copy)
  })
})

describe('can transitions', () => {
  type Transition = (can: CanContents) => Outcome<unknown>
  const transitions: [string, Transition, CanState[]][] = [
    ['pourOunce', (c) => pourOunce(c, 'white'), ['empty']], // the mixing sample is full
    ['pourOut', (c) => pourOut(c), ['mixing']],
    ['putLid', (c) => putLid(c), ['mixing']],
    ['hammerLid', (c) => hammerLid(c, 1), ['looseLid', 'hammering']],
    ['startShaking', (c) => startShaking(c), ['sealed']],
    ['shakeCan', (c) => shakeCan(c, 1), ['shaking']],
    ['finishShaking', (c) => finishShaking({ ...c, shakeTicks: SHAKE }), ['shaking']],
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

  it('choose a sheen only once, before the paint', () => {
    const can = emptyCanContents()
    expect(value(setSheen(can, 'matte')).sheen).toBe('matte')
    expect(reason(setSheen(sample('empty'), 'satin'))).toBe('This can already has a sheen.')
    expect(reason(setSheen(sample('mixing'), 'satin'))).toBe('Sheen goes in before the paint.')
    expect(reason(setSheen(can, 'glitter' as never))).toBe('Unknown sheen.')
  })

  it('pour only with a sheen, never past a full can', () => {
    expect(reason(pourOunce(emptyCanContents(), 'white'))).toBe('Choose a sheen first.')
    expect(reason(pourOunce(sample('mixing'), 'white'))).toBe('The can is full.')
    expect(reason(pourOunce(sample('looseLid'), 'white'))).toBe('The lid is already on.')
    expect(reason(pourOunce(sample('empty'), 'glue' as never))).toBe('Unknown ingredient.')
    // A partly filled can is topped up.
    const partial = value(pourOunce(sample('empty'), 'white'))
    expect(value(pourOunce(partial, 'blue')).ounces).toEqual(toOunces({ white: 1, blue: 1 }))
  })

  it('pour out wastes the paint but keeps the can and sheen', () => {
    const mixing = sample('mixing')
    const { can, wasted } = value(pourOut(mixing))
    expect(can).toMatchObject({ state: 'empty', sheen: 'matte', ounces: toOunces({}) })
    expect(can.cost).toBe(materialCost(toOunces({}), 'matte'))
    expect(wasted).toBe(mixing.cost - can.cost)
    expect(canContentsProblem(can)).toBeNull()
    expect(reason(pourOut(sample('empty')))).toBe('There is no paint to pour out.')
  })

  it('lid only a full can with a sheen', () => {
    const partial = value(pourOunce(sample('empty'), 'white'))
    expect(reason(putLid(partial))).toBe("The can isn't full yet.")
    expect(reason(putLid(emptyCanContents()))).toBe('Choose a sheen first.')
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
    expect(reason(startShaking(sample('looseLid')))).toBe('Only sealed cans can be shaken.')
    expect(reason(startShaking(sample('hammering')))).toBe('Only sealed cans can be shaken.')
    expect(reason(startShaking(sample('shaking')))).toBe('Already shaking.')
    expect(reason(shakeCan(sample('sealed'), 1))).toBe('The can is not in the shaker.')
    expect(reason(shakeCan(sample('shaking'), -1))).toBe('Nothing to shake.')
    let can = value(startShaking(sample('sealed')))
    for (let i = 0; i < SHAKE; i++) can = value(shakeCan(can, 1))
    expect(can.shakeTicks).toBe(SHAKE)
    expect(SHAKE).toBe(CONFIG.shakeSeconds * CONFIG.tickRate)
    expect(HAMMER).toBe(CONFIG.hammerSeconds * CONFIG.tickRate)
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
      { ...sample('empty'), hammerTicks: 1 },
      { ...sample('mixing'), sheen: null },
      { ...sample('mixing'), ounces: toOunces({}) },
      { ...sample('mixing'), ounces: toOunces({ white: 5 }) },
      { ...sample('mixing'), ounces: toOunces({ white: 1.5 }) },
      { ...sample('mixing'), ounces: toOunces({ white: -1, blue: 1 }) },
      { ...sample('looseLid'), ounces: toOunces({ white: 3 }) },
      { ...sample('looseLid'), hammerTicks: 1 },
      { ...sample('hammering'), hammerTicks: 0 },
      { ...sample('hammering'), hammerTicks: HAMMER },
      { ...sample('sealed'), hammerTicks: HAMMER - 1 },
      { ...sample('sealed'), shakeTicks: 1 },
      { ...sample('shaking'), shakeTicks: SHAKE + 1 },
      { ...sample('finished'), shakeTicks: SHAKE - 1 },
      { ...sample('stored'), cost: -1 },
      { ...sample('stored'), cost: sample('stored').cost + 1 }, // not the contents' cost
      { ...sample('empty'), cost: 3 }, // sheen not paid for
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
    expect(readStock(JSON.parse(JSON.stringify(startingStock())), 100)).toEqual(startingStock())
    expect(readStock(startingStock(), 20)).toBeNull() // 32 oz of White is over the cap
    expect(readStock({ ...startingStock(), sheens: {} }, 100)).toBeNull()
  })
})

describe('stock', () => {
  const HELD = { kind: 'player', playerId: 'p1' } as const

  it("starts with the Inventory spec's supplies", () => {
    expect(startingStock()).toEqual({
      emptyCans: 16,
      sheens: { matte: 12, semiGloss: 12, eggshell: 0, satin: 0, highGloss: 0 },
      ounces: { white: 48, yellow: 16, blue: 16, red: 0, black: 0 },
    })
    expect(createGame(1).stock).toEqual(startingStock())
  })

  it('taking an empty can uses one, and none are left to take when out', () => {
    let state = createGame(1)
    for (let i = 0; i < 16; i++) {
      const taken = value(takeEmptyCan(state, { kind: 'slot', stationId: 'shelf-1', slot: 0 }))
      expect(taken.can).toEqual({
        id: `can-${i + 1}`,
        ...emptyCanContents(),
        location: { kind: 'slot', stationId: 'shelf-1', slot: 0 },
        assignment: null,
      })
      state = taken.state
    }
    expect(state.stock.emptyCans).toBe(0)
    expect(reason(takeEmptyCan(state, HELD))).toBe('Out of empty cans.')
  })

  function withCan(contents: CanContents = emptyCanContents()): GameState {
    const game = createGame(1)
    return {
      ...game,
      cans: [{ id: 'can-1', ...contents, location: HELD, assignment: null }],
      nextCanId: 2,
    }
  }

  it('choosing a sheen uses one unit and adds its cost', () => {
    const state = value(applySheen(withCan(), 'can-1', 'semiGloss'))
    expect(state.stock.sheens.semiGloss).toBe(11)
    expect(state.stock.sheens.matte).toBe(12)
    expect(contentsOf(state.cans[0])).toEqual({
      ...emptyCanContents(),
      sheen: 'semiGloss',
      cost: 6,
    })
  })

  it('refuses a sheen that is locked, out of stock or not wanted, using nothing', () => {
    const start = withCan()
    expect(reason(applySheen(start, 'can-1', 'eggshell'))).toBe('That sheen is still locked.')
    const unlocked = { ...start, unlocks: allUnlocks() }
    expect(reason(applySheen(unlocked, 'can-1', 'eggshell'))).toBe('Out of Eggshell.')
    const out = { ...start, stock: { ...start.stock, sheens: { ...start.stock.sheens, matte: 0 } } }
    expect(reason(applySheen(out, 'can-1', 'matte'))).toBe('Out of Matte.')
    const twice = value(applySheen(start, 'can-1', 'matte'))
    expect(reason(applySheen(twice, 'can-1', 'matte'))).toBe('This can already has a sheen.')
    expect(reason(applySheen(start, 'can-9', 'matte'))).toBe('No such can.')
  })

  it('pouring uses one ounce per pour and adds its cost', () => {
    let state = withCan(sample('empty'))
    state = value(pourIngredient(state, 'can-1', 'white'))
    state = value(pourIngredient(state, 'can-1', 'blue'))
    expect(state.stock.ounces).toEqual({ white: 47, yellow: 16, blue: 15, red: 0, black: 0 })
    expect(state.cans[0]).toMatchObject({ state: 'mixing', cost: 5 + 1 + 2 })
  })

  it('refuses a pour that is locked, out of stock or into a full can, using nothing', () => {
    const start = withCan(sample('empty'))
    expect(reason(pourIngredient(start, 'can-1', 'red'))).toBe('That ingredient is locked.')
    const unlocked = { ...start, unlocks: allUnlocks() }
    expect(reason(pourIngredient(unlocked, 'can-1', 'red'))).toBe('Out of Red.')
    const full = withCan(sample('mixing'))
    expect(reason(pourIngredient(full, 'can-1', 'white'))).toBe('The can is full.')
    expect(reason(pourIngredient(withCan(), 'can-1', 'white'))).toBe('Choose a sheen first.')
  })

  it('runs a can of Sky Blue Matte off the starting stock exactly', () => {
    let state = createGame(1)
    const taken = value(takeEmptyCan(state, HELD))
    state = value(applySheen(taken.state, taken.can.id, 'matte'))
    for (const ingredient of ['white', 'white', 'white', 'blue'] as const) {
      state = value(pourIngredient(state, taken.can.id, ingredient))
    }
    state = value(updateCan(state, taken.can.id, putLid))
    expect(state.stock).toEqual({
      emptyCans: 15,
      sheens: { ...startingStock().sheens, matte: 11 },
      ounces: { ...startingStock().ounces, white: 45, blue: 15 },
    })
    expect(state.cans[0]).toMatchObject({ state: 'looseLid', cost: 10 })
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
      expansions: [],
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
    expect(all.orderSize).toBe(3)
    expect(unlockEverything(createGame(1)).unlocks).toEqual(all)
    const debug = { ...CONFIG, debug: { ...CONFIG.debug, unlockEverything: true } }
    expect(createGame(1, debug).unlocks).toEqual(all)
  })
})
