import {
  addPourProblem,
  createKeyboardInput,
  createKeyboardTracker,
  createLocalGame,
  createProductionPanels,
  dispensePanelProblem,
  ouncesLeft,
  PANEL_NOTICE_SECONDS,
  panelCommandInput,
  type FrameScheduler,
  type MixerPanelHud,
} from '@/src/session'
import {
  CONFIG,
  emptyCanContents,
  materialCost,
  pourTicks,
  tickDurationMs,
  toOunces,
} from '@/src/sim'
import type { Can, GameState, PlayerInput } from '@/src/sim/types'
import { gameWithPlayers, testCan } from './simHelpers'

const PARKED = { x: 11500, y: 4500 }
const AT_SHEENS = { x: 2500, y: 2400 }
const AT_MIXER = { x: 4500, y: 2400 }
const IDLE: PlayerInput = { moveX: 0, moveY: 0, action: 'none' }

function game(p1: { x: number; y: number }, cans: Can[] = []): GameState {
  return { ...gameWithPlayers(CONFIG, { p1, p2: PARKED }), cans, nextCanId: cans.length + 1 }
}

const carried = () => testCan('can-1', { kind: 'player', playerId: 'p1' })

function mixerCan(): Can {
  return testCan(
    'can-1',
    { kind: 'slot', stationId: 'mixer-1', slot: 0 },
    {
      ...emptyCanContents(),
      sheen: 'matte',
      cost: materialCost(toOunces({}), 'matte'),
    }
  )
}

describe('production panels: sheen picker', () => {
  it('opens on Interact at the sheen supply instead of sending it to the sim', () => {
    const onChange = vi.fn()
    const panels = createProductionPanels({ selfId: 'p1', onChange })
    const state = game(AT_SHEENS, [carried()])
    const out = panels.next({ moveX: 0, moveY: 0, action: 'interact' }, state)
    expect(out.action).toBe('none')
    expect(panels.sheenPickerOpen).toBe(true)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('sends the chosen sheen as one interact command and closes', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    const state = game(AT_SHEENS, [carried()])
    panels.next({ moveX: 0, moveY: 0, action: 'interact' }, state)
    panels.send({ kind: 'chooseSheen', sheen: 'matte' })
    expect(panels.next(IDLE, state)).toEqual({
      moveX: 0,
      moveY: 0,
      action: 'interact',
      sheen: 'matte',
    })
    expect(panels.sheenPickerOpen).toBe(false)
    expect(panels.next(IDLE, state)).toEqual(IDLE)
  })

  it('Cancel closes it with nothing sent', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    const state = game(AT_SHEENS, [carried()])
    panels.next({ moveX: 0, moveY: 0, action: 'interact' }, state)
    panels.closeSheenPicker()
    expect(panels.sheenPickerOpen).toBe(false)
    expect(panels.next(IDLE, state)).toEqual(IDLE)
  })

  it('closes by itself when there is nothing left to choose for', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    const state = game(AT_SHEENS, [carried()])
    panels.next({ moveX: 0, moveY: 0, action: 'interact' }, state)
    const out = {
      ...state,
      stock: { ...state.stock, sheens: { ...state.stock.sheens, matte: 0, semiGloss: 0 } },
    }
    panels.next(IDLE, out)
    expect(panels.sheenPickerOpen).toBe(false)
  })

  it('drops a chosen sheen once the sheen supply is out of focus, never acting elsewhere', () => {
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    panels.next({ moveX: 0, moveY: 0, action: 'interact' }, game(AT_SHEENS, [carried()]))
    panels.send({ kind: 'chooseSheen', sheen: 'matte' })
    // By the time it goes, the player stands at the mixer: no interact there.
    expect(panels.next(IDLE, game(AT_MIXER, [mixerCan()]))).toEqual(IDLE)
    expect(panels.sheenPickerOpen).toBe(false)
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
    const press: PlayerInput = { moveX: 1, moveY: 0, action: 'pickUpPlace' }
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
    expect(panelCommandInput({ kind: 'mixerDispense', pours: ['white'] })).toEqual({
      action: 'mixerDispense',
      pours: ['white'],
    })
    const panels = createProductionPanels({ selfId: 'p1', onChange: () => {} })
    panels.send({ kind: 'mixerEmpty' })
    panels.discard()
    expect(panels.next(IDLE, game(AT_MIXER))).toEqual(IDLE)
  })
})

describe('mixer panel entries', () => {
  const panel: MixerPanelHud = {
    stationId: 'mixer-1',
    canId: 'can-1',
    sheen: 'matte',
    ounces: toOunces({ white: 1 }),
    ingredients: [
      { id: 'white', available: 5 },
      { id: 'yellow', available: 1 },
      { id: 'blue', available: 0 },
    ],
  }

  it('counts the ounces left to fill', () => {
    expect(ouncesLeft(panel, [])).toBe(CONFIG.canSizeOunces - 1)
    expect(ouncesLeft(panel, ['white', 'white', 'white'])).toBe(0)
  })

  it('refuses entries that would overfill, run out of stock, or are locked', () => {
    expect(addPourProblem(panel, [], 'white')).toBeNull()
    expect(addPourProblem(panel, ['white', 'white', 'white'], 'white')).toBe(
      'That would overfill the can.'
    )
    expect(addPourProblem(panel, ['yellow'], 'yellow')).toBe('Not enough Yellow left.')
    expect(addPourProblem(panel, [], 'blue')).toBe('Not enough Blue left.')
    expect(addPourProblem(panel, [], 'red')).toBe('Red is locked.')
  })

  it('says why Dispense is off', () => {
    expect(dispensePanelProblem(panel, [])).toBe('Add some paint first.')
    expect(dispensePanelProblem(panel, ['white', 'white', 'white', 'white'])).toBe(
      'That would overfill the can.'
    )
    expect(dispensePanelProblem(panel, ['yellow', 'yellow'])).toBe('Not enough Yellow left.')
    expect(dispensePanelProblem(panel, ['white', 'yellow'])).toBeNull()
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

  it('chooses a sheen through the picker', () => {
    const h = harness(game(AT_SHEENS, [carried()]), [{ moveX: 0, moveY: 0, action: 'interact' }])
    h.ticks(1)
    expect(h.game.getHud().sheenPicker).toEqual({
      options: [
        { id: 'matte', stock: CONFIG.startingStock.sheens.matte },
        { id: 'semiGloss', stock: CONFIG.startingStock.sheens.semiGloss },
      ],
    })
    expect(h.game.getFrame().current.cans[0].sheen).toBeNull()
    h.game.sendPanel({ kind: 'chooseSheen', sheen: 'semiGloss' })
    h.ticks(1)
    expect(h.game.getHud().sheenPicker).toBeNull()
    expect(h.game.getHud().carrying?.sheen).toBe('semiGloss')
  })

  it('opens the mixer panel, dispenses the entries and lets go', () => {
    const h = harness(game(AT_MIXER, [mixerCan()]), [{ moveX: 0, moveY: 0, action: 'interact' }])
    h.ticks(1)
    expect(h.game.getHud().mixer).toMatchObject({
      stationId: 'mixer-1',
      canId: 'can-1',
      sheen: 'matte',
    })
    h.game.sendPanel({ kind: 'mixerDispense', pours: ['white', 'white', 'white', 'yellow'] })
    h.ticks(1)
    expect(h.game.getHud().mixer).toBeNull()
    h.ticks(pourTicks() * 4)
    expect(h.game.getFrame().current.cans[0].ounces).toEqual(toOunces({ white: 3, yellow: 1 }))
  })

  it('tells the player when a Dispense pours nothing, for a few seconds', () => {
    const start = game(AT_MIXER, [mixerCan()])
    const low = { ...start, stock: { ...start.stock, ounces: { ...start.stock.ounces, blue: 1 } } }
    const h = harness(low, [{ moveX: 0, moveY: 0, action: 'interact' }])
    h.ticks(1)
    h.game.sendPanel({ kind: 'mixerDispense', pours: ['blue', 'blue'] })
    h.ticks(1)
    expect(h.game.getHud().mixer).toBeNull()
    expect(h.game.getHud().notice).toBe('Nothing poured: Not enough Blue left.')
    expect(h.game.getFrame().current.pours).toEqual([])
    h.ticks(PANEL_NOTICE_SECONDS * CONFIG.tickRate)
    expect(h.game.getHud().notice).toBeNull()
  })

  it('restocks on the debug button', () => {
    const start = game(AT_MIXER)
    const h = harness({ ...start, stock: { ...start.stock, emptyCans: 0 } })
    h.game.restock()
    expect(h.game.getFrame().current.stock.emptyCans).toBe(CONFIG.startingStock.emptyCans)
  })
})
