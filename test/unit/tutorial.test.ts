import { describe, expect, it } from 'vitest'
import {
  holdTicksFor,
  pourUnitsPerTick,
  CONFIG,
  TUTORIAL_STEPS,
  captureCampaign,
  confirmDayProblem,
  createGame,
  createTutorialGame,
  openStore,
  openTicks,
  sanitizeInput,
  tick,
  tutorialMoveTicks,
  tutorialTargets,
  type GameState,
  baseShakeTicks,
  scoopsForSheen,
} from '@/src/sim'
import { createDriver, doTutorialStep, playTutorialUntil } from './tutorialDriver'

/*
 * The tutorial (5.5): each step's trigger (what it sets up) and completion (what moves it on),
 * the "each of you" steps waiting for both players, skipping a step or all of it, doing a step
 * early, and the tutorial staying out of campaigns.
 */

const step = (state: GameState) => state.tutorial?.step

const playUntil = playTutorialUntil
const doStep = doTutorialStep

describe('a new tutorial', () => {
  it('is an open store on day 1 with only White in two sheens and nobody due', () => {
    const game = createTutorialGame(1, ['p1'])
    expect(game.tutorial).toMatchObject({ step: 'move', players: ['p1'], moveTicks: [0] })
    expect(game.unlocks.ingredients).toEqual(['white'])
    expect(game.unlocks.colors).toEqual(['WHT-01'])
    expect(game.unlocks.sheens).toEqual(['matte', 'semiGloss'])
    expect(game.day).toMatchObject({ number: 1, phase: 'open', arrivals: [] })
    expect(createTutorialGame(1, ['p2', 'p1']).tutorial?.players).toEqual(['p1', 'p2'])
    // A campaign has none.
    expect(createGame(1).tutorial).toBeNull()
  })

  it('stops the clock, keeps customers patient and brings no one but its own', () => {
    const d = playUntil('colorBook')
    expect(d.state.customers).toHaveLength(1)
    for (let i = 0; i < 2000; i++) d.step()
    expect(d.state.day.ticksLeft).toBe(openTicks())
    expect(d.state.day.phase).toBe('open')
    expect(d.state.customers).toHaveLength(1)
    const customer = d.state.customers[0]
    expect(customer.phase).toBe('waiting')
    expect(customer.patience).toBe(customer.patienceTotal)
  })
})

describe('each step', () => {
  it('starts with walking, done once each player has walked a moment', () => {
    const d = createDriver(createTutorialGame(1, ['p1', 'p2']))
    d.walk('p1', tutorialMoveTicks() * 2)
    expect(step(d.state)).toBe('move')
    expect(d.state.tutorial?.moveTicks).toEqual([tutorialMoveTicks(), 0])
    d.walk('p2', tutorialMoveTicks() * 2)
    expect(step(d.state)).toBe('takeOrder')
  })

  it('takeOrder: brings in a customer for White Matte; taking the order moves on', () => {
    const d = playUntil('takeOrder')
    d.step()
    expect(d.state.customers).toHaveLength(1)
    expect(d.state.tutorial?.customers[0]).toMatchObject({ color: 'WHT-01', sheen: 'matte' })
    expect(tutorialTargets(d.state, 'p1').stations).toEqual(
      d.state.layout.stations.filter((s) => s.type === 'register').map((s) => s.id)
    )
    d.takeOrder('p1')
    expect(d.state.orders[0].items).toEqual([
      { color: 'WHT-01', sheen: 'matte', amount: 400, status: 'toDo' },
    ])
    d.step()
    expect(step(d.state)).toBe('colorBook')
  })

  it('colorBook: waits for each player to open their book, at this step only', () => {
    const d = playUntil('colorBook', ['p1', 'p2'])
    d.tutorial('p1', { kind: 'book', step: 'colorBook' })
    expect(d.state.tutorial?.booked).toEqual(['p1'])
    expect(step(d.state)).toBe('colorBook')
    // A press made for another step doesn't count.
    d.tutorial('p2', { kind: 'book', step: 'move' })
    expect(d.state.tutorial?.booked).toEqual(['p1'])
    d.tutorial('p2', { kind: 'book', step: 'colorBook' })
    expect(step(d.state)).toBe('base')
  })

  it('solo: the idle partner never counts, for walking or the book', () => {
    const d = playUntil('colorBook')
    d.tutorial('p2', { kind: 'book', step: 'colorBook' })
    expect(d.state.tutorial?.booked).toEqual([])
    d.tutorial('p1', { kind: 'book', step: 'colorBook' })
    expect(step(d.state)).toBe('base')
  })

  it('base, baseShake, pour, lid, shake: each moves on when its can gets there', () => {
    const d = playUntil('base')
    const targets = (s: GameState) =>
      tutorialTargets(s, 'p1').stations.map(
        (id) => s.layout.stations.find((st) => st.id === id)?.type
      )
    expect(targets(d.state)).toEqual(['canSupply'])
    d.standAt('p1', 'canSupply')
    d.interact('p1', 'takeCan')
    // 8.1: the base station, then the shaker to mix the base, then the mixer.
    expect(targets(d.state)).toEqual(['baseStation'])
    expect(step(d.state)).toBe('base')
    d.standAt('p1', 'baseStation')
    d.interact('p1', 'place')
    d.step({ p1: { moveX: 0, moveY: 0, pour: 'water' } })
    d.step({ p1: { moveX: 0, moveY: 0, action: 'mixerTake' } })
    expect(targets(d.state)).toEqual(['shaker'])
    // 8.5: a base in hand isn't enough: it moves on once the base is in the shaker.
    expect(step(d.state)).toBe('base')
    d.step({ p1: { moveX: 0, moveY: 0, action: 'mixerEmpty' } })
    d.pourBase('p1', 'matte')
    d.step()
    expect(step(d.state)).toBe('baseShake')
    expect(targets(d.state)).toEqual(['shaker'])
    for (let i = 0; i < baseShakeTicks(); i++) d.step()
    // Shaken, but not taken out yet: the sheen comes with taking it out.
    expect(step(d.state)).toBe('baseShake')
    d.interact('p1', 'pickUp')
    d.step()
    expect(step(d.state)).toBe('pour')
    expect(targets(d.state)).toEqual(['mixer'])

    d.standAt('p1', 'mixer')
    d.interact('p1', 'place')
    // 8.1: a full can's 2 oz of White on its base.
    for (let i = 0; i < holdTicksFor(200, pourUnitsPerTick()); i++) {
      d.step({ p1: { moveX: 0, moveY: 0, pour: 'white' } })
    }
    for (let i = 0; i < 10; i++) d.step()
    // Poured, but still in the mixer: not yet.
    expect(step(d.state)).toBe('pour')
    d.step({ p1: { moveX: 0, moveY: 0, action: 'mixerTake' } })
    d.step()
    expect(step(d.state)).toBe('lid')
    expect(targets(d.state)).toEqual(['lidStation'])

    d.standAt('p1', 'lidStation')
    d.interact('p1', 'place')
    for (let i = 0; i < 20; i++) d.step({ p1: { moveX: 0, moveY: 0, hold: true } })
    expect(step(d.state)).toBe('lid')
    for (let i = 0; i < 40; i++) d.step({ p1: { moveX: 0, moveY: 0, hold: true } })
    d.step()
    expect(step(d.state)).toBe('shake')

    d.interact('p1', 'pickUp')
    d.standAt('p1', 'shaker')
    d.interact('p1', 'place')
    for (let i = 0; i < 302; i++) d.step()
    expect(step(d.state)).toBe('shake')
    d.interact('p1', 'pickUp')
    d.step()
    expect(step(d.state)).toBe('deliver')
  })

  it('pour: paint that sells as nothing in hand doesn’t count', () => {
    const d = playUntil('pour')
    d.standAt('p1', 'mixer')
    d.interact('p1', 'place')
    for (let i = 0; i < 10; i++) d.step({ p1: { moveX: 0, moveY: 0, pour: 'white' } })
    d.step({ p1: { moveX: 0, moveY: 0, action: 'mixerTake' } })
    d.step()
    expect(step(d.state)).toBe('pour')
  })

  it('pour: an overpoured first can can be emptied and redone without a bag (8.5)', () => {
    const d = playUntil('pour')
    const held = () => d.state.cans.find((c) => c.location.kind === 'player')
    d.standAt('p1', 'mixer')
    d.interact('p1', 'place')
    // Far too much White, then Empty: the paint and the base under it go.
    for (let i = 0; i < 80; i++) d.step({ p1: { moveX: 0, moveY: 0, pour: 'white' } })
    for (let i = 0; i < 10; i++) d.step({ p1: { moveX: 0, moveY: 0 } })
    d.step({ p1: { moveX: 0, moveY: 0, action: 'mixerEmpty' } })
    d.step({ p1: { moveX: 0, moveY: 0, action: 'mixerTake' } })
    expect(held()?.state).toBe('empty')
    // The hopper still has another Matte base's scoops in it.
    const sheen = CONFIG.tutorial.firstOrder.sheen
    expect(d.state.front.powder).toBeGreaterThanOrEqual(scoopsForSheen(sheen))
    d.pourBase('p1', sheen)
    doStep(d, 'baseShake', ['p1'])
    expect(held()).toMatchObject({ state: 'baseMixed', sheen })
    doStep(d, 'pour', ['p1'])
    d.step()
    expect(step(d.state)).toBe('lid')
  })

  it('deliver: the customer collecting from the counter moves on', () => {
    const d = playUntil('deliver')
    expect(tutorialTargets(d.state, 'p1').customers).toEqual([
      d.state.tutorial?.customers[0].customerId,
    ])
    d.setOnCounter('p1')
    d.until((s) => step(s) === 'storage', 'served')
    expect(d.state.stats.customersServed).toBe(1)
  })

  it('storage: puts a leftover can out once; shelving it moves on', () => {
    const d = playUntil('storage')
    d.step()
    const leftovers = d.state.cans.filter((c) => c.sheen === 'semiGloss')
    expect(leftovers).toHaveLength(1)
    expect(leftovers[0]).toMatchObject({ state: 'finished', location: { kind: 'slot' } })
    for (let i = 0; i < 5; i++) d.step()
    expect(d.state.cans.filter((c) => c.sheen === 'semiGloss')).toHaveLength(1)
    doStep(d, 'storage', ['p1'])
    d.step()
    expect(step(d.state)).toBe('shop')
  })

  it('shop: closes the store for the shop; needs something in the cart; buying moves on', () => {
    const d = playUntil('shop')
    expect(d.state.day).toMatchObject({ phase: 'beforeOpening', ticksLeft: null, cart: [] })
    expect(d.state.customers).toEqual([])
    let ready = d.state
    for (const p of ready.players) {
      ready = tick(ready, {
        [p.id]: {
          moveX: 0,
          moveY: 0,
          action: 'dayReady',
          ready: true,
          readyFor: { day: 1, step: 'open' },
        },
      })
    }
    expect(confirmDayProblem(ready)).toBe('Put something in the cart first.')
    d.shop()
    expect(d.state.stats.spentOnCans).toBeGreaterThan(0)
    d.step()
    expect(step(d.state)).toBe('case')
    // The countdown runs, then the store opens with nobody scheduled.
    d.until((s) => s.day.phase === 'open', 'opening')
    expect(d.state.day.arrivals).toEqual([])
  })

  it('case: the can supply is short; a case of cans from the warehouse fills it (5.10)', () => {
    const d = playUntil('case')
    const types = (s: GameState) =>
      tutorialTargets(s, 'p1').stations.map(
        (id) => s.layout.stations.find((st) => st.id === id)?.type
      )
    d.until((s) => s.day.phase === 'open', 'the store open again')
    expect(d.state.front.emptyCans).toBeLessThan(CONFIG.front.emptyCans)
    expect(types(d.state)).toEqual(['canCases'])
    d.standAt('p1', 'canCases')
    d.interact('p1', 'takeSupply')
    expect(d.state.players[0].carrying).toBe('emptyCans')
    expect(types(d.state)).toEqual(['canSupply'])
    expect(step(d.state)).toBe('case')
    const warehouse = d.state.stock.emptyCans
    const missing = CONFIG.front.emptyCans - d.state.front.emptyCans
    d.standAt('p1', 'canSupply')
    d.interact('p1', 'unloadCase')
    expect(d.state.front.emptyCans).toBe(CONFIG.front.emptyCans)
    expect(d.state.stock.emptyCans).toBe(warehouse - missing)
    d.step()
    expect(step(d.state)).toBe('bag')
  })

  it('bag: the powder hopper is low; a bag from the base shelf tops it up (8.5)', () => {
    const d = playUntil('bag')
    const types = (s: GameState) =>
      tutorialTargets(s, 'p1').stations.map(
        (id) => s.layout.stations.find((st) => st.id === id)?.type
      )
    d.until((s) => s.day.phase === 'open', 'the store open again')
    // The tutorial's hopper starts short of full, less the first base's scoops (Matte's 4).
    expect(d.state.front.powder).toBeLessThan(CONFIG.front.powderScoops)
    expect(types(d.state)).toEqual(['baseShelf'])
    d.standAt('p1', 'baseShelf')
    d.interact('p1', 'takeSupply', { supply: 'powder' })
    expect(d.state.players[0].carrying).toBe('powder')
    expect(types(d.state)).toEqual(['baseStation'])
    expect(step(d.state)).toBe('bag')
    d.standAt('p1', 'baseStation')
    d.interact('p1', 'unloadCase')
    expect(d.state.front.powder).toBe(CONFIG.front.powderScoops)
    d.step()
    expect(step(d.state)).toBe('cartridge')
  })

  it('cartridge: a Yellow cartridge from the rack, installed in the mixer, moves on', () => {
    const d = playUntil('cartridge')
    d.until((s) => s.day.phase === 'open', 'the store open again')
    expect(d.state.unlocks.ingredients).toContain('yellow')
    const yellow = (s: GameState) => s.front.canisters.reduce((sum, c) => sum + c.ounces.yellow, 0)
    expect(yellow(d.state)).toBe(0)
    const rack = d.state.layout.stations.find((s) => s.type === 'cartridgeRack')
    expect(tutorialTargets(d.state, 'p1').stations).toEqual([rack?.id])
    d.standAt('p1', 'cartridgeRack')
    d.interact('p1', 'takeSupply', { supply: 'yellow' })
    d.standAt('p1', 'mixer')
    d.interact('p1', 'installCartridge')
    expect(yellow(d.state)).toBe(CONFIG.front.canisterOunces * 100)
    d.step()
    expect(step(d.state)).toBe('mixing')
  })

  it('mixing: unlocks Yellow and Butter Up; serving its customer finishes the tutorial', () => {
    const d = playUntil('mixing')
    expect(d.state.unlocks.ingredients).toEqual(['white', 'yellow'])
    expect(d.state.unlocks.colors).toEqual(['WHT-01', 'YLW-02'])
    d.until((s) => s.customers.length === 1, 'the mixing customer')
    doStep(d, 'mixing', ['p1'])
    expect(d.state.tutorial).toMatchObject({ step: 'done', skipped: [], skippedAll: false })
    // Nothing more comes.
    for (let i = 0; i < 400; i++) d.step()
    expect(d.state.customers.filter((c) => c.phase !== 'leaving')).toEqual([])
  })
})

describe('the whole tutorial', () => {
  it('can be played from start to end solo, and the same for two players', () => {
    for (const players of [['p1'], ['p1', 'p2']] as ('p1' | 'p2')[][]) {
      const d = playUntil('done', players)
      expect(d.state.tutorial).toMatchObject({ step: 'done', skipped: [], skippedAll: false })
      expect(d.state.tutorial?.reached).toEqual(
        expect.arrayContaining([
          'ordered',
          'based',
          'sheen',
          'poured',
          'sealed',
          'shaken',
          'served',
          'shelved',
          'bought',
          'restocked',
          'powder',
          'cartridge',
          'mixed',
        ])
      )
    }
  })

  it('counts a step done early once it gets there, one step a tick', () => {
    const d = createDriver(createTutorialGame(2, ['p1']))
    // A can with a sheen while still at the walking step.
    d.standAt('p1', 'canSupply')
    d.interact('p1', 'takeCan')
    d.prepareBase('p1', 'matte')
    expect(d.state.tutorial?.reached).toContain('sheen')
    expect(step(d.state)).toBe('move')
    d.walk('p1', tutorialMoveTicks() * 2)
    d.takeOrder('p1')
    d.tutorial('p1', { kind: 'book', step: 'colorBook' })
    expect(step(d.state)).toBe('base')
    d.step()
    expect(step(d.state)).toBe('baseShake')
    d.step()
    expect(step(d.state)).toBe('pour')
  })
})

describe('skipping', () => {
  it('skips the step it was pressed at, and only that one', () => {
    const d = createDriver(createTutorialGame(1, ['p1', 'p2']))
    d.tutorial('p2', { kind: 'skip', step: 'move' })
    expect(d.state.tutorial).toMatchObject({ step: 'takeOrder', skipped: ['move'] })
    // A late press for the step before does nothing.
    d.tutorial('p1', { kind: 'skip', step: 'move' })
    expect(step(d.state)).toBe('takeOrder')
    d.tutorial('p1', { kind: 'skip', step: 'takeOrder' })
    expect(d.state.tutorial).toMatchObject({ step: 'colorBook', skipped: ['move', 'takeOrder'] })
  })

  it('every step can be skipped, and the store ends open with the tutorial done', () => {
    const d = createDriver(createTutorialGame(1, ['p1']))
    for (const id of TUTORIAL_STEPS) {
      expect(step(d.state)).toBe(id)
      d.tutorial('p1', { kind: 'skip', step: id })
      d.step()
    }
    expect(d.state.tutorial).toMatchObject({ step: 'done', skippedAll: false })
    expect(d.state.tutorial?.skipped).toEqual([...TUTORIAL_STEPS])
    expect(d.state.day.phase).toBe('open')
  })

  it('skipping the shop opens the store again', () => {
    const d = playUntil('shop')
    d.tutorial('p1', { kind: 'skip', step: 'shop' })
    expect(d.state.day.phase).toBe('open')
    expect(step(d.state)).toBe('case')
    d.tutorial('p1', { kind: 'skip', step: 'case' })
    d.tutorial('p1', { kind: 'skip', step: 'bag' })
    d.tutorial('p1', { kind: 'skip', step: 'cartridge' })
    expect(step(d.state)).toBe('mixing')
    d.step()
    expect(d.state.customers).toHaveLength(1)
  })

  it('skipping the whole tutorial ends it for everyone, even from the shop', () => {
    const d = playUntil('shop', ['p1', 'p2'])
    d.tutorial('p2', { kind: 'skipAll', step: 'shop' })
    expect(d.state.tutorial).toMatchObject({ step: 'done', skippedAll: true })
    expect(d.state.day.phase).toBe('open')
    // Done is done: no more customers, and further commands change nothing.
    const before = d.state.tutorial
    d.tutorial('p1', { kind: 'skip', step: 'done' })
    for (let i = 0; i < 200; i++) d.step()
    expect(d.state.tutorial).toEqual(before)
    expect(d.state.customers).toEqual([])
  })

  it('keeps malformed tutorial commands out', () => {
    for (const tutorial of [
      null,
      {},
      { kind: 'skip' },
      { kind: 'jump', step: 'move' },
      { kind: 'skip', step: 'nap' },
    ]) {
      expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'tutorial', tutorial }).action).toBe(
        'none'
      )
    }
    expect(
      sanitizeInput({
        moveX: 0,
        moveY: 0,
        action: 'tutorial',
        tutorial: { kind: 'skipAll', step: 'pour' },
      })
    ).toEqual({
      moveX: 0,
      moveY: 0,
      action: 'tutorial',
      tutorial: { kind: 'skipAll', step: 'pour' },
    })
    // Outside a tutorial a command does nothing.
    const game = createGame(1)
    expect(
      tick(game, {
        p1: { moveX: 0, moveY: 0, action: 'tutorial', tutorial: { kind: 'skip', step: 'move' } },
      }).tutorial
    ).toBeNull()
  })
})

describe('the tutorial and campaigns', () => {
  it('is never captured as a campaign', () => {
    const lobby = {
      players: [
        { id: 'p1' as const, name: 'A', apron: 'teal' as const, ready: true },
        { id: 'p2' as const, name: 'B', apron: 'orange' as const, ready: true },
      ],
    }
    expect(captureCampaign(createTutorialGame(1, ['p1', 'p2']), lobby)).toBeNull()
    expect(captureCampaign(playUntil('done').state, lobby)).toBeNull()
    expect(captureCampaign(createGame(1), lobby)).not.toBeNull()
  })

  it('leaves a campaign day exactly as before: the same arrivals, customers and orders', () => {
    // Values recorded from the game before the tutorial existed (seed 9, day 1), recorded again
    // for 5.10's day 1 demand (8–10 cans), and 8.5 re-recorded them for day 1's demand of 7–8
    // cans: the tutorial's hooks in the day, customer and tick code must not change a campaign's
    // draws or schedule.
    const opened = openStore(createGame(9))
    expect(opened.tutorial).toBeNull()
    expect(opened.day.arrivals).toEqual(
      [60, 878, 1690, 2260, 2806, 3451, 3967].map((at) => ({
        tick: at,
        cans: 1,
      }))
    )
    let idle = opened
    for (let i = 0; i < 1200; i++) idle = tick(idle, {})
    expect(idle.rng).toEqual({ seed: 3031295965 })
    expect(idle.day.ticksLeft).toBe(3600)
    expect(idle.customers.map((c) => [c.id, c.phase])).toEqual([['customer-2', 'queueing']])

    const d = createDriver(opened)
    d.takeOrder('p1')
    d.takeOrder('p1')
    // 6.4: 13 ticks sooner than 1076 with the shorter order reveal (0.35 s, was 1 s). 8.5: 972
    // (from 1063), the second customer arriving 91 ticks sooner.
    expect(d.state.tick).toBe(972)
    expect(d.state.rng).toEqual({ seed: 503953285 })
    expect(d.state.orders.map((o) => [o.customerId, o.items])).toEqual([
      ['customer-1', [{ color: 'WHT-01', sheen: 'semiGloss', amount: 400, status: 'toDo' }]],
      ['customer-2', [{ color: 'WHT-01', sheen: 'semiGloss', amount: 400, status: 'toDo' }]],
    ])
  })
})
