// @vitest-environment node
import { markedFocus } from '@/src/render/scene'
import { CONFIG } from '@/src/sim/config'
import {
  applyAction,
  findFocus,
  focusActs,
  interactionPoint,
  unavailableReason,
} from '@/src/sim/interaction'
import { finishedCanContents, mixedBaseContents } from '@/src/sim/cans'
import { toOunces } from '@/src/sim/paint'
import type { Can, CanContents, GameState, ProductId } from '@/src/sim/types'
import { gameWithPlayers, testCan } from './simHelpers'

/*
 * 6.1: "arrow shows for many squares you cannot put paint". The world marks a focus (outline and
 * arrow) only where Interact would do something with what the player holds, by the same rule
 * (`focusActs`) that `applyAction` uses to refuse. So for every place and every held item: a
 * marked focus changes the game when Interact is pressed, and an unmarked one changes nothing.
 */

const PARKED = { x: 11500, y: 4500 }

/** Where a player stands to use a station's slot (just off its working side). */
function standAt(stationId: string, slot: number | null): { x: number; y: number } {
  const station = CONFIG.store.stations.find((s) => s.id === stationId)!
  const point = interactionPoint(station, slot)
  const step = 400
  switch (station.facing) {
    case 'north':
      return { x: point.x, y: point.y - step }
    case 'south':
      return { x: point.x, y: point.y + step }
    case 'west':
      return { x: point.x - step, y: point.y }
    case 'east':
      return { x: point.x + step, y: point.y }
  }
}

type Held =
  | { kind: 'nothing' }
  | { kind: 'can'; contents: Partial<CanContents> }
  | { kind: 'supply'; product: ProductId }

const HELD: Record<string, Held> = {
  nothing: { kind: 'nothing' },
  'a new empty can': { kind: 'can', contents: {} },
  'an unmixed base': {
    kind: 'can',
    contents: { ...mixedBaseContents('matte'), sheen: null, state: 'base' },
  },
  'a mixed base': { kind: 'can', contents: mixedBaseContents('matte') },
  'a can being mixed': {
    kind: 'can',
    contents: { ...mixedBaseContents('matte'), ounces: toOunces({ white: 1 }), state: 'mixing' },
  },
  'a sealed can': {
    kind: 'can',
    contents: { ...finishedCanContents('WHT-01', 'matte'), state: 'sealed', shakeTicks: 0 },
  },
  'a finished can': { kind: 'can', contents: finishedCanContents('WHT-01', 'matte') },
  'a case of cans': { kind: 'supply', product: 'emptyCans' },
  'a white cartridge': { kind: 'supply', product: 'white' },
}

const FINISHED = HELD['a finished can'].kind === 'can' ? HELD['a finished can'].contents : {}

/** Cans standing in every slot of a station. */
function fill(stationId: string, from = 10): Can[] {
  const station = CONFIG.store.stations.find((s) => s.id === stationId)!
  return Array.from({ length: station.slots }, (_, slot) =>
    testCan(`can-${from + slot}`, { kind: 'slot', stationId, slot }, FINISHED)
  )
}

interface Place {
  at: { x: number; y: number }
  cans: Can[]
  edit?: (state: GameState) => GameState
}

const PLACES: Record<string, Place> = {
  'a full shelf': { at: standAt('shelf-1', 0), cans: fill('shelf-1') },
  'an empty shelf': { at: standAt('shelf-1', 0), cans: [] },
  'a full front counter': { at: standAt('front-counter', 1), cans: fill('front-counter') },
  'an empty front counter': { at: standAt('front-counter', 1), cans: [] },
  'the mixer': { at: standAt('mixer-1', 0), cans: [] },
  'a mixer with empty canisters': {
    at: standAt('mixer-1', 0),
    cans: [],
    edit: (s) => ({ ...s, front: { ...s.front, canisters: [] } }),
  },
  'a busy shaker': {
    at: standAt('shaker-1', 0),
    cans: [
      testCan(
        'can-10',
        { kind: 'slot', stationId: 'shaker-1', slot: 0 },
        {
          ...FINISHED,
          state: 'shaking',
        }
      ),
    ],
  },
  'the empty shaker': { at: standAt('shaker-1', 0), cans: [] },
  'the base station': { at: standAt('base-station', 0), cans: [] },
  'an empty can supply': {
    at: standAt('can-supply', null),
    cans: [],
    edit: (s) => ({ ...s, front: { ...s.front, emptyCans: 0 } }),
  },
  'the disposal bin': { at: standAt('disposal-bin', null), cans: [] },
}

function scene(placeName: string, heldName: string): GameState {
  const place = PLACES[placeName]
  const held = HELD[heldName]
  let state = gameWithPlayers(CONFIG, { p1: place.at, p2: PARKED })
  const cans = [...place.cans]
  if (held.kind === 'can')
    cans.push(testCan('can-1', { kind: 'player', playerId: 'p1' }, held.contents))
  state = { ...state, cans, nextCanId: 100 }
  if (held.kind === 'supply') {
    state = {
      ...state,
      players: state.players.map((p) => (p.id === 'p1' ? { ...p, carrying: held.product } : p)),
    }
  }
  return place.edit ? place.edit(state) : state
}

/** Interact at `state` with the focus the sim works out (a picker's choice made, where needed). */
function interact(state: GameState): GameState {
  const focus = findFocus(state, 'p1')
  return applyAction(state, 'p1', 'interact', focus, CONFIG, { supply: 'emptyCans' })
}

describe('the focus agrees with what Interact does (6.1)', () => {
  const cases = Object.keys(PLACES).flatMap((place) =>
    Object.keys(HELD).map((held) => [place, held] as const)
  )

  it.each(cases)('at %s, holding %s', (place, held) => {
    const state = scene(place, held)
    const focus = findFocus(state, 'p1')
    // Hammering a loose lid is done by holding Interact; no case here has one.
    expect(focus?.action).not.toBe('hammer')
    const after = interact(state)
    if (focusActs(focus)) {
      expect(after).not.toBe(state)
      expect(markedFocus(focus)).toBe(focus)
    } else {
      expect(after).toBe(state)
      expect(markedFocus(focus)).toBeNull()
    }
  })

  it('marks nothing at a full shelf or a full counter for a player holding paint', () => {
    for (const place of ['a full shelf', 'a full front counter']) {
      for (const held of ['a finished can', 'a can being mixed', 'a sealed can']) {
        const focus = findFocus(scene(place, held), 'p1')
        expect(markedFocus(focus), `${place}, ${held}`).toBeNull()
      }
    }
  })

  it('marks a free slot that takes the paint', () => {
    for (const place of ['an empty shelf', 'an empty front counter']) {
      const focus = findFocus(scene(place, 'a finished can'), 'p1')
      expect(markedFocus(focus)).toMatchObject({ action: 'place' })
    }
  })

  it('marks what an empty-handed player can pick up or use, and nothing else', () => {
    expect(markedFocus(findFocus(scene('a full shelf', 'nothing'), 'p1'))).toMatchObject({
      stationId: 'shelf-1',
      action: 'pickUp',
    })
    expect(markedFocus(findFocus(scene('an empty shelf', 'nothing'), 'p1'))).toBeNull()
    expect(markedFocus(findFocus(scene('a full front counter', 'nothing'), 'p1'))).toMatchObject({
      action: 'pickUp',
    })
    // An empty can supply has no can to take: no mark, but the HUD still says why.
    for (const place of ['an empty can supply']) {
      const state = scene(place, 'nothing')
      const focus = findFocus(state, 'p1')
      expect(focus?.action).toBe('unavailable')
      expect(markedFocus(focus)).toBeNull()
      expect(unavailableReason(state, 'p1', focus)).toBeTruthy()
    }
  })

  it('marks no machine that refuses what the player holds, but still says why', () => {
    const refusals: [string, string, string][] = [
      ['the mixer', 'a new empty can', 'Prepare a base first.'],
      ['the mixer', 'an unmixed base', 'Mix the base first.'],
      ['the base station', 'a mixed base', ''],
      ['the empty shaker', 'a new empty can', 'Prepare a base first.'],
      ['the empty shaker', 'a can being mixed', 'Seal the can first.'],
      ['the empty shaker', 'a finished can', 'Already shaken.'],
      ['a busy shaker', 'a sealed can', ''],
      ['the mixer', 'a case of cans', ''],
      ['the mixer', 'a white cartridge', 'The White canister is already full.'],
    ]
    for (const [place, held, reason] of refusals) {
      const state = scene(place, held)
      const focus = findFocus(state, 'p1')
      expect(focus?.action, `${place}, ${held}`).toBe('unavailable')
      expect(markedFocus(focus)).toBeNull()
      expect(interact(state)).toBe(state)
      const said = unavailableReason(state, 'p1', focus)
      if (reason) expect(said).toBe(reason)
      else expect(said).toBeTruthy()
    }
    // The same machine marked once it would take the item.
    expect(markedFocus(findFocus(scene('the mixer', 'a mixed base'), 'p1'))).toMatchObject({
      stationId: 'mixer-1',
      action: 'place',
    })
    expect(
      markedFocus(findFocus(scene('a mixer with empty canisters', 'a white cartridge'), 'p1'))
    ).toMatchObject({ stationId: 'mixer-1', action: 'installCartridge' })
  })

  it('refuses an unavailable focus in applyAction even if one is sent', () => {
    const state = scene('the mixer', 'a new empty can')
    const focus = { stationId: 'mixer-1', slot: 0, action: 'unavailable' } as const
    expect(applyAction(state, 'p1', 'interact', focus)).toBe(state)
  })
})
