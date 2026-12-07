import { playerHudEqual, selectPlayerHud, type PlayerHud } from '@/src/session/hud'
import { CONFIG } from '@/src/sim/config'
import type { GameState } from '@/src/sim/types'
import { gameWithPlayers } from './simHelpers'

function game(p1: { x: number; y: number }, cans: GameState['cans'] = []): GameState {
  return { ...gameWithPlayers(CONFIG, { p1, p2: { x: 11500, y: 4500 } }), cans }
}

describe('selectPlayerHud', () => {
  it('describes the focus with its station type and command key', () => {
    expect(selectPlayerHud(game({ x: 1500, y: 2400 }), 'p1')).toEqual({
      playerId: 'p1',
      carrying: null,
      focus: {
        stationId: 'white-base',
        stationType: 'baseSupply',
        slot: null,
        action: 'takeBase',
        command: 'interact',
      },
    })
  })

  it('shows the carried can and a place prompt', () => {
    const hud = selectPlayerHud(
      game({ x: 7500, y: 2400 }, [
        { id: 'can-4', base: 'white', state: 'open', location: { kind: 'player', playerId: 'p1' } },
      ]),
      'p1'
    )
    expect(hud.carrying).toEqual({ id: 'can-4', base: 'white', state: 'open' })
    expect(hud.focus).toMatchObject({
      stationType: 'shaker',
      action: 'place',
      command: 'pickUpPlace',
    })
  })

  it('has no focus with nothing in reach', () => {
    expect(selectPlayerHud(game({ x: 5500, y: 4000 }), 'p1').focus).toBeNull()
  })
})

describe('playerHudEqual', () => {
  const base: PlayerHud = selectPlayerHud(game({ x: 1500, y: 2400 }), 'p1')

  it('compares by value', () => {
    expect(playerHudEqual(base, structuredClone(base))).toBe(true)
    expect(playerHudEqual(base, { ...base, focus: null })).toBe(false)
    expect(playerHudEqual(base, { ...base, playerId: 'p2' })).toBe(false)
    const carrying = { ...base, carrying: { id: 'can-1', base: 'white', state: 'open' } as const }
    expect(playerHudEqual(carrying, structuredClone(carrying))).toBe(true)
    expect(
      playerHudEqual(carrying, { ...carrying, carrying: { ...carrying.carrying, id: 'can-2' } })
    ).toBe(false)
    expect(playerHudEqual(base, { ...base, focus: { ...base.focus!, action: 'pickUp' } })).toBe(
      false
    )
  })
})
