import { render, screen } from '@testing-library/react'
import { DEFAULT_KEY_BINDINGS, type PlayerHud } from '@/src/session'
import type { FocusAction, StationType } from '@/src/sim'
import { PlayerHudPanel } from '@/src/ui/PlayerHudPanel'
import { describeCan, hudPrompt, keyLabel, movementKeysText, promptText } from '@/src/ui/prompts'

function hud(
  focus: {
    action: FocusAction
    stationType: StationType
    command: 'interact' | 'pickUpPlace'
  } | null,
  carrying = false
): PlayerHud {
  return {
    playerId: 'p1',
    carrying: carrying ? { id: 'can-1', base: 'white', state: 'open' } : null,
    focus: focus && { stationId: 'x', slot: null, ...focus },
  }
}

describe('prompt text', () => {
  it.each([
    ['takeBase', 'baseSupply', 'Take a White base can'],
    ['pickUp', 'frontCounter', 'Pick up the can from the front counter'],
    ['place', 'shaker', 'Put the can in the shaker'],
    ['place', 'shelf', 'Put the can on the shelf'],
    ['place', 'pickupArea', 'Put the can in the pickup area'],
    ['dispose', 'disposalBin', 'Throw the can away'],
    ['confirmDispose', 'disposalBin', 'Press again to confirm: throw the can away'],
  ] as const)('%s at %s reads "%s"', (action, type, text) => {
    expect(promptText(action, type)).toBe(text)
  })

  it('names keys briefly', () => {
    expect(keyLabel('KeyE')).toBe('E')
    expect(keyLabel('Digit3')).toBe('3')
    expect(keyLabel('Space')).toBe('Space')
    expect(keyLabel('ArrowUp')).toBe('↑')
  })

  it('lists the movement keys', () => {
    expect(movementKeysText(DEFAULT_KEY_BINDINGS)).toBe('W A S D or ↑ ← ↓ →')
    const mains = {
      ...DEFAULT_KEY_BINDINGS,
      moveUp: ['KeyI'],
      moveDown: ['KeyK'],
      moveLeft: ['KeyJ'],
      moveRight: ['KeyL'],
    }
    expect(movementKeysText(mains)).toBe('I J K L')
    // Only some directions have a second key: each direction's keys, none hidden.
    expect(movementKeysText({ ...mains, moveUp: ['KeyI', 'ArrowUp'] })).toBe('I/↑ J K L')
    expect(movementKeysText({ ...DEFAULT_KEY_BINDINGS, moveDown: ['KeyS'] })).toBe('W/↑ A/← S D/→')
    expect(movementKeysText({ ...mains, moveLeft: [] })).toBe('I (unbound) K L')
  })

  it('describes cans', () => {
    expect(describeCan({ base: 'white', state: 'open' })).toBe('White base can (open)')
  })

  it('shows the bound key for the focus command', () => {
    const take = hud({ action: 'takeBase', stationType: 'baseSupply', command: 'interact' })
    expect(hudPrompt(take, DEFAULT_KEY_BINDINGS)).toEqual({
      key: 'E',
      text: 'Take a White base can',
    })
    const remapped = { ...DEFAULT_KEY_BINDINGS, interact: ['KeyF'] }
    expect(hudPrompt(take, remapped)?.key).toBe('F')
    expect(hudPrompt(hud(null), DEFAULT_KEY_BINDINGS)).toBeNull()
  })
})

describe('PlayerHudPanel', () => {
  it('shows the name, the carried can and the prompt', () => {
    render(
      <PlayerHudPanel
        name="You"
        bindings={DEFAULT_KEY_BINDINGS}
        hud={hud({ action: 'place', stationType: 'frontCounter', command: 'pickUpPlace' }, true)}
      />
    )
    const panel = screen.getByRole('region', { name: 'Player status' })
    expect(panel).toHaveTextContent('You')
    expect(panel).toHaveTextContent('Carrying: White base can (open)')
    expect(panel).toHaveTextContent('Space Put the can on the front counter')
  })

  it('shows empty hands and no prompt', () => {
    render(<PlayerHudPanel name="You" bindings={DEFAULT_KEY_BINDINGS} hud={hud(null)} />)
    expect(screen.getByText('Hands free')).toBeInTheDocument()
    expect(screen.getByText('Nothing to do here')).toBeInTheDocument()
  })
})
