import {
  canisterProblem,
  createKeyboardInput,
  createKeyboardTracker,
  createLocalGame,
  createProductionPanels,
  panelCommandInput,
  type FrameScheduler,
  type MixerPanelHud,
} from '@/src/session'
import {
  CONFIG,
  easedPourUnits,
  holdTicksFor,
  mixedBaseContents,
  pourUnitsPerTick,
  tickDurationMs,
  toOunces,
} from '@/src/sim'
import type { Can, GameState, PlayerInput } from '@/src/sim/types'
import { gameWithPlayers, testCan } from './simHelpers'

const PARKED = { x: 11500, y: 4500 }
const AT_BASE = { x: 2500, y: 2400 }
const AT_MIXER = { x: 4500, y: 2400 }
const IDLE: PlayerInput = { moveX: 0, moveY: 0, action: 'none' }

function game(p1: { x: number; y: number }, cans: Can[] = []): GameState {
  return { ...gameWithPlayers(CONFIG, { p1, p2: PARKED }), cans, nextCanId: cans.length + 1 }
}

const carried = () => testCan('can-1', { kind: 'player', playerId: 'p1' })

/** A mixed Matte base in the mixer. */
function mixerCan(): Can {
  return testCan(
    'can-1',
    { kind: 'slot', stationId: 'mixer-1', slot: 0 },
    mixedBaseContents('matte')
  )
}

describe('production panels', () => {
  it('sends Interact at the base station straight to the sim (8.1: no sheen picker)', () => {
    const onChange = vi.fn()
    const panels = createProductionPanels({ selfId: 'p1', onChange })
    const input: PlayerInput = { moveX: 0, moveY: 0, action: 'interact' }
    expect(panels.next(input, game(AT_BASE, [carried()]))).toBe(input)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('passes other key commands through', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    const input: PlayerInput = { moveX: 1, moveY: 0, action: 'interact' }
    expect(panels.next(input, game(AT_MIXER, [mixerCan()]))).toBe(input)
  })

  it('sends a "mine" claim without swallowing a key press or a held interact', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    const state = game(AT_MIXER, [mixerCan()])
    const claim = { orderNumber: 3, mine: true }
    panels.send({ kind: 'claimOrder', ...claim })
    // A key press this tick goes first; the claim waits.
    const press: PlayerInput = { moveX: 1, moveY: 0, action: 'interact' }
    expect(panels.next(press, state)).toBe(press)
    // Next tick, with interact held (hammering), the claim goes and the hold stays.
    expect(panels.next({ moveX: 0, moveY: 1, action: 'none', hold: true }, state)).toEqual({
      moveX: 0,
      moveY: 1,
      action: 'claimOrder',
      claim,
      hold: true,
    })
    expect(panels.next(IDLE, state)).toEqual(IDLE)
  })

  it('turns panel buttons into sim commands, and forgets them on discard', () => {
    expect(panelCommandInput({ kind: 'mixerCancel' })).toEqual({ action: 'mixerCancel' })
    expect(panelCommandInput({ kind: 'mixerTake' })).toEqual({ action: 'mixerTake' })
    expect(panelCommandInput({ kind: 'baseScoop' })).toEqual({ action: 'baseScoop' })
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    panels.send({ kind: 'mixerEmpty' })
    panels.discard()
    expect(panels.next(IDLE, game(AT_MIXER))).toEqual(IDLE)
  })
})

describe('mixer panel canisters', () => {
  const panel: MixerPanelHud = {
    kind: 'mixer',
    stationId: 'mixer-1',
    canId: 'can-1',
    sheen: 'matte',
    state: 'mixing',
    ounces: toOunces({ white: 1 }),
    water: 100,
    resin: 100,
    scoops: 4,
    scoopSheen: 'matte',
    resinLeft: 800,
    powderLeft: 24,
    resinCapacity: 800,
    powderCapacity: 24,
    resinLow: false,
    powderLow: false,
    ingredients: [
      { id: 'white', available: 500, capacity: 3200, low: true, inWarehouse: 0 },
      { id: 'yellow', available: 1, capacity: 3200, low: true, inWarehouse: 0 },
      { id: 'blue', available: 0, capacity: 3200, low: false, inWarehouse: 0 },
    ],
    pouring: null,
    flow: 0,
    targets: [],
  }

  it('says why a canister would pour nothing (the sim’s own check)', () => {
    expect(canisterProblem(panel, 'white')).toBeNull()
    expect(canisterProblem(panel, 'yellow')).toBeNull()
    expect(canisterProblem(panel, 'blue')).toBe('The Blue canister is empty.')
    expect(canisterProblem(panel, 'red')).toBe('Red is locked.')
    // 5 oz in all: the 2 oz base and 3 oz of pigments.
    const full = { ...panel, ounces: toOunces({ white: CONFIG.mixing.canCapacityOunces - 2 }) }
    expect(canisterProblem(full, 'white')).toBe('The can is full.')
    // 8.1: pigments go only on a mixed base.
    expect(canisterProblem({ ...panel, state: 'base', ounces: toOunces({}) }, 'white')).toBe(
      'Mix the base first.'
    )
  })
})

describe('the held canister', () => {
  const atPanel = () => {
    const state = game(AT_MIXER, [mixerCan()])
    return {
      ...state,
      players: state.players.map((p) =>
        p.id === 'p1'
          ? {
              ...p,
              mixerLock: {
                stationId: 'mixer-1',
                slot: 0,
                canId: 'can-1',
                pouring: null,
                flow: null,
              },
            }
          : p
      ),
    }
  }

  it('goes with every tick’s input while held, and stops when let go', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    const state = atPanel()
    panels.setPour('white')
    expect(panels.pouring).toBe('white')
    expect(panels.next(IDLE, state)).toEqual({ ...IDLE, pour: 'white' })
    expect(panels.next(IDLE, state)).toEqual({ ...IDLE, pour: 'white' })
    panels.setPour(null)
    expect(panels.next(IDLE, state)).toEqual(IDLE)
  })

  it('pours one tick for a tap shorter than a tick', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    panels.setPour('yellow')
    panels.setPour(null)
    expect(panels.next(IDLE, atPanel())).toEqual({ ...IDLE, pour: 'yellow' })
    expect(panels.next(IDLE, atPanel())).toEqual(IDLE)
  })

  it('goes with a panel command in the same tick', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    panels.setPour('white')
    panels.send({ kind: 'mixerEmpty' })
    expect(panels.next(IDLE, atPanel())).toEqual({ ...IDLE, action: 'mixerEmpty', pour: 'white' })
  })

  it('is dropped once the panel is closed, and on discard', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    panels.setPour('white')
    expect(panels.next(IDLE, game(AT_MIXER, [mixerCan()]))).toEqual(IDLE)
    expect(panels.pouring).toBeNull()
    panels.setPour('blue')
    panels.discard()
    expect(panels.next(IDLE, atPanel())).toEqual(IDLE)
  })
})

describe('keyboard input while a panel is open', () => {
  function keyTarget() {
    const target = new EventTarget()
    const press = (code: string, type = 'keydown') => {
      const event = new KeyboardEvent(type, { code, cancelable: true })
      target.dispatchEvent(event)
      return event
    }
    return { target, press }
  }

  it('reads no movement or commands and leaves the keys to the panel', () => {
    const { target, press } = keyTarget()
    const tracker = createKeyboardTracker(target, undefined, null)
    const input = createKeyboardInput()
    input.plug(tracker)
    press('KeyW')
    expect(input.read().moveX).not.toBe(0)
    input.setBlocked(true)
    expect(input.read()).toEqual({ moveX: 0, moveY: 0, action: 'none' })
    // Space and E aren't taken from the page (so a focused button can be pressed).
    expect(press('Space').defaultPrevented).toBe(false)
    expect(press('KeyD').defaultPrevented).toBe(false)
    input.setBlocked(false)
    // Keys held before (or pressed during) the panel are forgotten.
    expect(input.read()).toEqual({ moveX: 0, moveY: 0, action: 'none' })
    expect(press('KeyE').defaultPrevented).toBe(true)
    expect(input.read().action).toBe('interact')
  })

  it('stays blocked for a tracker plugged in later', () => {
    const { target, press } = keyTarget()
    const input = createKeyboardInput()
    input.setBlocked(true)
    input.plug(createKeyboardTracker(target, undefined, null))
    expect(press('KeyW').defaultPrevented).toBe(false)
    input.setBlocked(false)
    expect(input.read()).toEqual({ moveX: 0, moveY: 0, action: 'none' })
  })
})

describe('local game with the production panels', () => {
  function harness(initialState: GameState, keys: PlayerInput[] = []) {
    let time = 0
    let pending: (() => void) | null = null
    const scheduleFrame: FrameScheduler = (callback) => {
      pending = callback
      return () => {
        if (pending === callback) pending = null
      }
    }
    const game = createLocalGame({
      readInput: () => keys.shift() ?? IDLE,
      initialState,
      now: () => time,
      scheduleFrame,
    })
    game.start()
    return {
      game,
      ticks(n: number) {
        for (let i = 0; i < n; i++) {
          time += tickDurationMs()
          const run = pending
          pending = null
          run?.()
        }
      },
    }
  }

  it('prepares a base at the base station: water and resin held, a scoop, Take', () => {
    const empty = testCan('can-1', { kind: 'player', playerId: 'p1' })
    const h = harness(game(AT_BASE, [empty]), [{ moveX: 0, moveY: 0, action: 'interact' }])
    h.ticks(1)
    expect(h.game.getHud().mixer).toMatchObject({
      kind: 'base',
      stationId: 'base-station',
      state: 'empty',
      scoops: 0,
      scoopSheen: 'highGloss',
    })
    const ticks = holdTicksFor(100, pourUnitsPerTick())
    for (const liquid of ['water', 'resin'] as const) {
      h.game.setPour(liquid)
      h.ticks(ticks)
      expect(h.game.getHud().mixer?.pouring).toBe(liquid)
      h.game.setPour(null)
      h.ticks(10)
    }
    h.game.sendPanel({ kind: 'baseScoop' })
    h.ticks(1)
    const poured = easedPourUnits(ticks, pourUnitsPerTick())
    expect(h.game.getHud().mixer).toMatchObject({
      state: 'base',
      water: poured,
      resin: poured,
      scoops: 1,
      scoopSheen: 'semiGloss',
      pouring: null,
    })
    h.game.sendPanel({ kind: 'mixerTake' })
    h.ticks(1)
    expect(h.game.getHud().mixer).toBeNull()
    expect(h.game.getHud().carrying).toMatchObject({ water: poured, resin: poured })
  })

  it('opens the mixer panel, pours while a canister is held, and takes the can', () => {
    const h = harness(game(AT_MIXER, [mixerCan()]), [{ moveX: 0, moveY: 0, action: 'interact' }])
    h.ticks(1)
    expect(h.game.getHud().mixer).toMatchObject({
      kind: 'mixer',
      stationId: 'mixer-1',
      canId: 'can-1',
      sheen: 'matte',
      pouring: null,
      flow: 0,
    })
    // 2 oz a second, easing in and out (5.11): White held for 1.5 oz, then Yellow for 0.5 oz
    // (Butter Up's pigments on the base).
    h.game.setPour('white')
    h.ticks(holdTicksFor(150, pourUnitsPerTick()))
    expect(h.game.getHud().mixer).toMatchObject({ pouring: 'white', flow: 1 })
    h.game.setPour(null)
    h.ticks(2)
    // Still pouring a moment after letting go, slowing down.
    const tail = h.game.getHud().mixer
    expect(tail?.pouring).toBe('white')
    expect(tail?.flow).toBeGreaterThan(0)
    expect(tail?.flow).toBeLessThan(1)
    h.ticks(10)
    h.game.setPour('yellow')
    h.ticks(holdTicksFor(50, pourUnitsPerTick()))
    h.game.setPour(null)
    h.ticks(10)
    expect(h.game.getHud().mixer).toMatchObject({ pouring: null, flow: 0 })
    const ounces = h.game.getFrame().current.cans[0].ounces
    expect(ounces).toEqual({
      ...toOunces({}),
      white: easedPourUnits(holdTicksFor(150, pourUnitsPerTick()), pourUnitsPerTick()),
      yellow: easedPourUnits(holdTicksFor(50, pourUnitsPerTick()), pourUnitsPerTick()),
    })
    expect(Math.abs(ounces.white - 150)).toBeLessThanOrEqual(5)
    expect(Math.abs(ounces.yellow - 50)).toBeLessThanOrEqual(5)
    h.game.sendPanel({ kind: 'mixerTake' })
    h.ticks(1)
    expect(h.game.getHud().mixer).toBeNull()
    expect(h.game.getHud().carrying?.ounces).toEqual(ounces)
  })

  it('restocks on the debug button', () => {
    const start = game(AT_MIXER)
    const h = harness({ ...start, stock: { ...start.stock, emptyCans: 0 } })
    h.game.restock()
    expect(h.game.getFrame().current.stock.emptyCans).toBe(CONFIG.startingStock.emptyCans)
  })
})
