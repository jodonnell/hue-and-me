import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import {
  DEFAULT_KEY_BINDINGS,
  KEYBOARD_LAYOUTS,
  QWERTY_LAYOUT,
  createSettingsStore,
  selectDayHud,
  selectTutorialHud,
  type TutorialHud,
} from '@/src/session'
import { TUTORIAL_STEPS, type TutorialStepId } from '@/src/sim'
import { DayPanel } from '@/src/ui/DayPanels'
import { useMarkTutorialSeen, useTutorialBook } from '@/src/ui/useTutorialBook'
import { playTutorialUntil } from './tutorialDriver'
import { MainMenu } from '@/src/ui/MainMenu'
import { TutorialCard } from '@/src/ui/TutorialCard'
import { SettingsContext } from '@/src/ui/settingsContext'
import { choiceKeyLabel } from '@/src/ui/panelKeys'
import { tutorialCardText } from '@/src/ui/tutorialText'
import { memoryStorage } from './netHelpers'

/*
 * The tutorial's overlay (5.5): the instruction card and the main menu's
 * suggestion.
 */

function hud(step: TutorialStepId, change: Partial<TutorialHud> = {}): TutorialHud {
  return {
    step,
    number: TUTORIAL_STEPS.indexOf(step as never) + 1,
    count: TUTORIAL_STEPS.length,
    forEach: step === 'move' || step === 'colorBook',
    selfTakesPart: true,
    partnerTakesPart: true,
    selfDone: false,
    partnerDone: false,
    skipped: 0,
    skippedAll: false,
    ...change,
  }
}

function card(tutorial: TutorialHud, solo = false) {
  const onCommand = vi.fn()
  const onLeave = vi.fn()
  const view = render(
    <TutorialCard
      tutorial={tutorial}
      bindings={DEFAULT_KEY_BINDINGS}
      layout={QWERTY_LAYOUT}
      solo={solo}
      host
      partnerName="Theo"
      onCommand={onCommand}
      onLeave={onLeave}
    />
  )
  return { onCommand, onLeave, ...view }
}

describe('the tutorial card text', () => {
  it('has a title and some text for every step, keys in the player’s layout', () => {
    for (const step of [...TUTORIAL_STEPS, 'done'] as TutorialStepId[]) {
      const text = tutorialCardText(step, DEFAULT_KEY_BINDINGS, QWERTY_LAYOUT, {
        solo: false,
        host: true,
        skippedAll: false,
      })
      expect(text.title.length).toBeGreaterThan(0)
      expect(text.lines.flat().length).toBeGreaterThan(0)
    }
    const keys = (layout: typeof QWERTY_LAYOUT) =>
      tutorialCardText('move', DEFAULT_KEY_BINDINGS, layout, {
        solo: true,
        host: true,
        skippedAll: false,
      })
        .lines.flat()
        .filter((part) => typeof part !== 'string')
    expect(keys(QWERTY_LAYOUT)).not.toEqual(keys(KEYBOARD_LAYOUTS.azerty))
  })

  it('explains what the removed warehouse tip did (6.1): stock, cases, cartridges, Arrange', () => {
    const text = (step: TutorialStepId) =>
      tutorialCardText(step, DEFAULT_KEY_BINDINGS, QWERTY_LAYOUT, {
        solo: true,
        host: true,
        skippedAll: false,
      })
        .lines.flat()
        .filter((part) => typeof part === 'string')
        .join('')
    expect(text('shop')).toContain('lands on the warehouse shelves')
    expect(text('shop')).toContain('Arrange')
    expect(text('case')).toContain('case shelf')
    expect(text('cartridge')).toContain('throws away whatever was left')
  })

  it('gives recipes in parts (7.1), and the lines a full can pours them to in ounces', () => {
    const text = (step: TutorialStepId) =>
      tutorialCardText(step, DEFAULT_KEY_BINDINGS, QWERTY_LAYOUT, {
        solo: true,
        host: true,
        skippedAll: false,
      })
        .lines.flat()
        .filter((part) => typeof part === 'string')
        .join('')
    expect(text('colorBook')).toContain('Recipes are in parts')
    expect(text('colorBook')).toContain('8 oz can')
    expect(text('mixing')).toContain('3 parts White + 1 part Yellow')
    expect(text('mixing')).not.toMatch(/\d oz White|\d oz Yellow/)
    // 8.1: the pigments go on a 4 oz base (water and resin), so their lines start there.
    expect(text('mixing')).toContain('White up to the 7 oz line, then Yellow up to 8')
    // 8.5: the base card names the scoops for the first order's sheen (Matte: 4).
    expect(text('base')).toContain('4 times for Matte')
    // No marks on the cup (from the user): the card gives the lines a full can's base reaches.
    expect(text('base')).toContain('in a full can water up to the 2 oz line, then resin up to 4')
    expect(text('baseShake')).toMatch(/\d+ s\./)
  })
})

describe('the canister keys on the cards', () => {
  const keysOf = (step: TutorialStepId, layout: typeof QWERTY_LAYOUT) =>
    tutorialCardText(step, DEFAULT_KEY_BINDINGS, layout, {
      solo: true,
      host: true,
      skippedAll: false,
    })
      .lines.flat()
      .filter((part) => typeof part !== 'string')
      .map((part) => part.key)

  it('names the number-row keys the mixer answers to, in the player’s layout', () => {
    // 8.5: the base station's water, resin and powder keys.
    expect(keysOf('base', QWERTY_LAYOUT)).toEqual(expect.arrayContaining(['1', '2', '3']))
    expect(keysOf('pour', QWERTY_LAYOUT)).toContain('1')
    expect(keysOf('mixing', QWERTY_LAYOUT)).toEqual(expect.arrayContaining(['1', '2']))
    // AZERTY: the keys the mixer panel shows for its first two canisters (by position).
    const azerty = KEYBOARD_LAYOUTS.azerty
    expect(keysOf('pour', azerty)).toContain(choiceKeyLabel(0, azerty))
    expect(keysOf('mixing', azerty)).toEqual(
      expect.arrayContaining([choiceKeyLabel(0, azerty), choiceKeyLabel(1, azerty)])
    )
  })
})

describe('the tutorial card', () => {
  it('shows the step, and who has done an “each of you” step', () => {
    card(hud('colorBook', { partnerDone: true }))
    expect(screen.getByText('Tutorial 3/15')).toBeInTheDocument()
    expect(screen.getByText(/Theo ✓ done/)).toBeInTheDocument()
    expect(screen.getByText(/You …/)).toBeInTheDocument()
  })

  it('has no partner line solo', () => {
    card(hud('move'), true)
    expect(screen.queryByText(/Theo/)).not.toBeInTheDocument()
  })

  it('skips the step, or the whole tutorial after a confirm', () => {
    const { onCommand } = card(hud('pour'))
    fireEvent.click(screen.getByRole('button', { name: 'Skip step' }))
    expect(onCommand).toHaveBeenLastCalledWith({ kind: 'skip', step: 'pour' })
    fireEvent.click(screen.getByRole('button', { name: 'Skip tutorial' }))
    expect(screen.getByText(/for both of you/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'No, carry on' }))
    expect(onCommand).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Skip tutorial' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, skip it' }))
    expect(onCommand).toHaveBeenLastCalledWith({ kind: 'skipAll', step: 'pour' })
  })

  it('Esc says no to the skip question, before the game menu sees it', () => {
    const { onCommand } = card(hud('pour'))
    const menu = vi.fn((event: KeyboardEvent) => event.defaultPrevented)
    window.addEventListener('keydown', menu)
    fireEvent.click(screen.getByRole('button', { name: 'Skip tutorial' }))
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' })
    expect(screen.queryByText(/for both of you/)).not.toBeInTheDocument()
    expect(menu).toHaveReturnedWith(true)
    expect(onCommand).not.toHaveBeenCalled()
    // With no question open, Esc goes on to the menu.
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' })
    expect(menu).toHaveLastReturnedWith(false)
    window.removeEventListener('keydown', menu)
  })

  it('folds away, and opens again at the next step', () => {
    const { rerender, onCommand, onLeave } = card(hud('lid'))
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByRole('button', { name: 'Skip step' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Show the tutorial/ })).toBeInTheDocument()
    rerender(
      <TutorialCard
        tutorial={hud('shake')}
        bindings={DEFAULT_KEY_BINDINGS}
        layout={QWERTY_LAYOUT}
        solo={false}
        host
        partnerName="Theo"
        onCommand={onCommand}
        onLeave={onLeave}
      />
    )
    expect(screen.getByRole('button', { name: 'Skip step' })).toBeInTheDocument()
  })

  it('offers the way back to the menu once done', () => {
    const { onLeave } = card(hud('done'))
    expect(screen.queryByRole('button', { name: 'Skip step' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(onLeave).toHaveBeenCalled()
  })
})

describe('the main menu', () => {
  it('suggests the tutorial on a first visit, and can be told no thanks', () => {
    const onDismiss = vi.fn()
    const onSelect = vi.fn()
    const { rerender } = render(
      <MainMenu onSelect={onSelect} suggestTutorial onDismissNudge={onDismiss} />
    )
    expect(screen.getByRole('note')).toHaveTextContent(/tutorial/i)
    fireEvent.click(screen.getByRole('button', { name: /^Tutorial/ }))
    expect(onSelect).toHaveBeenCalledWith('tutorial')
    rerender(<MainMenu onSelect={onSelect} />)
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})

describe('the shop step', () => {
  it('shows only the supplies in the tutorial: no upgrades, nothing new today', () => {
    const state = playTutorialUntil('shop').state
    const panel = (tutorial: boolean) =>
      render(
        <DayPanel
          day={selectDayHud(state, 'p1')}
          partnerName="Theo"
          confirms
          hostName="Rosa"
          onReady={() => {}}
          onConfirm={() => {}}
          tutorial={tutorial}
        />
      )
    const plain = panel(false)
    expect(screen.getByRole('tab', { name: 'Upgrades' })).toBeInTheDocument()
    plain.unmount()
    const { container } = panel(true)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Supplies'])
    expect(container).not.toHaveTextContent(/Forecast|Coming up|Needed|New today/)
    expect(screen.getByRole('button', { name: 'Add Empty cans' })).toBeInTheDocument()
  })
})

describe('the color book press', () => {
  it('is sent once the book opens, and again every second until it counts', () => {
    vi.useFakeTimers()
    try {
      const sendPanel = vi.fn()
      const game = { sendPanel }
      const at = playTutorialUntil('colorBook').state
      const tutorial = selectTutorialHud(at, 'p1')
      const { rerender } = renderHook(({ open, t }) => useTutorialBook(game, t, open), {
        initialProps: { open: false, t: tutorial },
      })
      act(() => vi.advanceTimersByTime(3000))
      expect(sendPanel).not.toHaveBeenCalled()
      rerender({ open: true, t: tutorial })
      expect(sendPanel).toHaveBeenCalledTimes(1)
      // Closed again before it counted (a lost press): still sent.
      rerender({ open: false, t: tutorial })
      act(() => vi.advanceTimersByTime(2000))
      expect(sendPanel.mock.calls.length).toBeGreaterThanOrEqual(3)
      expect(sendPanel).toHaveBeenLastCalledWith({
        kind: 'tutorial',
        command: { kind: 'book', step: 'colorBook' },
      })
      const sent = sendPanel.mock.calls.length
      rerender({ open: false, t: tutorial && { ...tutorial, selfDone: true } })
      act(() => vi.advanceTimersByTime(3000))
      expect(sendPanel).toHaveBeenCalledTimes(sent)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('playing the tutorial', () => {
  it('marks it seen, however it started', () => {
    const store = createSettingsStore(memoryStorage())
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SettingsContext.Provider value={store}>{children}</SettingsContext.Provider>
    )
    const { rerender } = renderHook(({ on }) => useMarkTutorialSeen(on), {
      wrapper,
      initialProps: { on: false },
    })
    expect(store.get().tutorialSeen).toBe(false)
    rerender({ on: true })
    expect(store.get().tutorialSeen).toBe(true)
  })
})
