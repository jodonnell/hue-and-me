import { fireEvent, render, screen, within } from '@testing-library/react'
import {
  DEFAULT_KEY_BINDINGS,
  createKeyboardInput,
  selectPlayerHud,
  type LobbyView,
  type MixerPanelHud,
  type NetGame,
  type PlayerHud,
  createSignalChannel,
} from '../../src/session'
import { createGame, toOunces, type Ounces } from '../../src/sim'
import OnlineGameScreen from '../../src/ui/OnlineGameScreen'
import { ProductionPanels } from '../../src/ui/ProductionPanels'
import { scoopText } from '../../src/ui/baseText'

vi.mock('../../src/ui/useGameCanvas', () => ({
  useGameCanvas: () => ({ hostRef: { current: null }, error: null }),
}))

const BASE: PlayerHud = selectPlayerHud(createGame(1), 'p1')

/** The mixer panel on a mixed Matte base (2 oz of water, 2 oz of resin, 4 scoops). */
const MIXER: MixerPanelHud = {
  kind: 'mixer',
  stationId: 'mixer-1',
  canId: 'can-1',
  sheen: 'matte',
  state: 'baseMixed',
  ounces: toOunces({}),
  water: 200,
  resin: 200,
  scoops: 4,
  scoopSheen: 'matte',
  resinLeft: 1600,
  powderLeft: 24,
  resinCapacity: 1600,
  powderCapacity: 24,
  resinLow: false,
  powderLow: false,
  ingredients: [
    { id: 'white', available: 6400, capacity: 6400, low: false, inWarehouse: 0 },
    { id: 'yellow', available: 1200, capacity: 6400, low: true, inWarehouse: 0 },
    { id: 'blue', available: 0, capacity: 6400, low: false, inWarehouse: 0 },
  ],
  pouring: null,
  flow: 0,
  targets: [
    {
      orderNumber: 3,
      item: 0,
      color: 'YLW-02',
      amount: 800,
      sheen: 'matte',
      matched: false,
      mine: false,
    },
  ],
}

function setup(hud: PlayerHud, disabled = false) {
  const game = {
    sendPanel: vi.fn(),
    closeSupplyPicker: vi.fn(),
    setPour: vi.fn(),
  }
  const input = createKeyboardInput()
  const setBlocked = vi.spyOn(input, 'setBlocked')
  const result = render(
    <ProductionPanels
      hud={hud}
      game={game}
      input={input}
      bindings={DEFAULT_KEY_BINDINGS}
      disabled={disabled}
    />
  )
  return { game, setBlocked, ...result }
}

const press = (code: string, repeat = false) => fireEvent.keyDown(window, { code, repeat })
const release = (code: string) => fireEvent.keyUp(window, { code })

describe('the mixer panel (dispenser)', () => {
  it("shows a canister per unlocked ingredient with the mixer's level and warnings", () => {
    const mixer: MixerPanelHud = {
      ...MIXER,
      ingredients: [
        { id: 'white', available: 1600, capacity: 1600, low: false, inWarehouse: 8000 },
        { id: 'yellow', available: 300, capacity: 1600, low: true, inWarehouse: 1600 },
        { id: 'blue', available: 0, capacity: 1600, low: false, inWarehouse: 1600 },
      ],
    }
    setup({ ...BASE, mixer })
    const white = screen.getByRole('button', { name: /^White: 16 oz of 16 in the canister\./ })
    expect(white).toHaveTextContent('1')
    expect(white).toHaveTextContent('16/16 oz')
    const yellow = screen.getByRole('button', { name: /^Yellow: 3 oz of 16 in the canister, low/ })
    expect(yellow).toHaveTextContent('Low')
    const blue = screen.getByRole('button', { name: /^Blue: 0 oz of 16 in the canister, empty/ })
    expect(blue).toHaveTextContent('Empty')
    expect(blue).toBeDisabled()
    expect(screen.queryByRole('button', { name: /^Red/ })).toBeNull()
    // No fetch-a-cartridge line: the canisters show it.
    expect(screen.getByRole('dialog', { name: 'Mixer' })).not.toHaveTextContent('cartridge')
  })

  it('shows the recipe to aim at and a measuring cup with 1 oz lines and no marks', () => {
    setup({ ...BASE, mixer: MIXER })
    expect(screen.getByRole('radio', { name: /#3 8 oz Butter Up/ })).toBeChecked()
    // 8.3: the can comes with its 4 oz base in it.
    const cup = screen.getByRole('img', { name: 'The can: 4 oz of 10' })
    expect(cup).toHaveTextContent(/1 oz.*2 oz.*3 oz.*4 oz.*5 oz.*6 oz.*7 oz.*8 oz.*9 oz.*10 oz/)
    // No marks for the recipe: its parts say how much of each to pour.
    expect(cup.querySelectorAll('.cup-mark')).toHaveLength(0)
  })

  it('gives the chosen recipe in parts (7.1), with no marks on the cup', () => {
    setup({
      ...BASE,
      mixer: {
        ...MIXER,
        targets: [
          ...MIXER.targets,
          {
            orderNumber: 4,
            item: 0,
            color: 'GRN-02',
            amount: 800,
            sheen: 'matte',
            matched: false,
            mine: true,
          },
        ],
      },
    })
    const panel = screen.getByRole('dialog', { name: 'Mixer' })
    const recipe = () => panel.querySelector('.dispenser-recipe') as HTMLElement
    expect(recipe()).toHaveTextContent('3 parts White, 1 part Yellow')
    expect(recipe()).not.toHaveTextContent(/oz/)
    expect(panel.querySelectorAll('.cup-mark')).toHaveLength(0)
    fireEvent.click(screen.getByRole('radio', { name: /#4 \(mine\) 8 oz Guac Talk/ }))
    expect(recipe()).toHaveTextContent('1 part White, 2 parts Yellow, 1 part Blue')
    expect(panel.querySelectorAll('.cup-mark')).toHaveLength(0)
  })

  it('offers the chosen order’s amount, 4 oz of Butter Up (7.2), with no marks on the cup', () => {
    setup({
      ...BASE,
      mixer: {
        ...MIXER,
        // A 4 oz can's 2 oz base.
        water: 100,
        resin: 100,
        targets: [
          {
            orderNumber: 5,
            item: 1,
            color: 'YLW-02',
            amount: 400,
            sheen: 'matte',
            matched: false,
            mine: false,
          },
        ],
      },
    })
    const panel = screen.getByRole('dialog', { name: 'Mixer' })
    expect(screen.getByRole('radio', { name: /#5 4 oz Butter Up/ })).toBeChecked()
    expect(screen.getByRole('img', { name: 'The can: 2 oz of 10' })).toBeInTheDocument()
    expect(panel.querySelectorAll('.cup-mark')).toHaveLength(0)
    // The recipe itself stays in parts.
    expect(panel.querySelector('.dispenser-recipe')).toHaveTextContent(
      '3 parts White, 1 part Yellow'
    )
  })

  it('draws the stream thickening and thinning with the flow (5.11), the amount live', () => {
    const at = (flow: number, white: number) => {
      const { container, unmount } = setup({
        ...BASE,
        mixer: { ...MIXER, pouring: 'white', flow, ounces: toOunces({ white }) },
      })
      const stream = container.querySelector<HTMLElement>('.cup-stream')
      const text = screen.getByRole('dialog', { name: 'Mixer' }).textContent
      unmount()
      return { width: stream?.style.width, text }
    }
    expect(at(0.25, 0.2).width).toBe('4px')
    expect(at(1, 4).width).toBe('8px')
    // Trailing off after the key is let go: thinner, and the amount (the whole can, 8.3) still
    // counts up.
    const tail = at(0.43, 4.6)
    expect(tail.width).toBe('5px')
    expect(tail.text).toContain('8.6 oz')
    const { container } = setup({ ...BASE, mixer: MIXER })
    expect(container.querySelector('.cup-stream')).toBeNull()
  })

  it('shows the paint in the cup as one mixed color, bluer as blue is added', () => {
    const cup = (ounces: Ounces) => {
      const { container, unmount } = setup({ ...BASE, mixer: { ...MIXER, ounces } })
      const paint = [...container.querySelectorAll<HTMLElement>('.cup-paint')].map((p) => ({
        background: p.style.background,
        height: p.style.height,
      }))
      unmount()
      return paint
    }
    const rgb = (css: string) => css.match(/\d+/g)!.slice(0, 3).map(Number)
    const white = cup(toOunces({ white: 3.5 }))
    const tinted = cup(toOunces({ white: 3.5, blue: 0.2 }))
    const bluer = cup(toOunces({ white: 3.5, blue: 1 }))
    // One fill, not a layer per ingredient, as high as everything in the can (8.3: base too).
    expect(tinted).toHaveLength(1)
    expect(tinted[0].height).toBe(`${(7.7 / 10) * 100}%`)
    // More blue: less red, so a bluer white each time.
    const [w, t, b] = [white, tinted, bluer].map((c) => rgb(c[0].background))
    expect(t[0]).toBeLessThan(w[0])
    expect(b[0]).toBeLessThan(t[0])
    expect(b[2]).toBeGreaterThan(b[0])
  })

  it('pours while a canister key is held and stops when it is let go', () => {
    const { game } = setup({ ...BASE, mixer: MIXER })
    press('Digit1')
    press('Digit1', true)
    expect(game.setPour).toHaveBeenLastCalledWith('white')
    expect(game.setPour).toHaveBeenCalledTimes(1)
    release('Digit2')
    expect(game.setPour).toHaveBeenCalledTimes(1)
    release('Digit1')
    expect(game.setPour).toHaveBeenLastCalledWith(null)
    press('Numpad2')
    expect(game.setPour).toHaveBeenLastCalledWith('yellow')
    fireEvent.blur(window)
    expect(game.setPour).toHaveBeenLastCalledWith(null)
    expect(game.sendPanel).not.toHaveBeenCalled()
  })

  it('pours while the mouse button is held on a canister', () => {
    const { game } = setup({ ...BASE, mixer: MIXER })
    const white = screen.getByRole('button', { name: /^White/ })
    fireEvent.pointerDown(white, { button: 0, pointerId: 1 })
    expect(game.setPour).toHaveBeenLastCalledWith('white')
    fireEvent.pointerUp(white, { button: 0, pointerId: 1 })
    expect(game.setPour).toHaveBeenLastCalledWith(null)
  })

  it('stops a mouse pour let go anywhere, or once the canister runs out', () => {
    const { game, rerender } = setup({ ...BASE, mixer: MIXER })
    const white = screen.getByRole('button', { name: /^White/ })
    fireEvent.pointerDown(white, { button: 0, pointerId: 1 })
    // Let go off the canister: the window hears it.
    fireEvent.pointerUp(window, { button: 0, pointerId: 1 })
    expect(game.setPour).toHaveBeenLastCalledWith(null)
    // Held while it runs dry: the canister is disabled and never hears the pointer go up.
    fireEvent.pointerDown(white, { button: 0, pointerId: 2 })
    expect(game.setPour).toHaveBeenLastCalledWith('white')
    const dry: MixerPanelHud = {
      ...MIXER,
      ingredients: MIXER.ingredients.map((i) => (i.id === 'white' ? { ...i, available: 0 } : i)),
    }
    const input = createKeyboardInput()
    rerender(
      <ProductionPanels
        hud={{ ...BASE, mixer: dry }}
        game={game}
        input={input}
        bindings={DEFAULT_KEY_BINDINGS}
      />
    )
    expect(game.setPour).toHaveBeenLastCalledWith(null)
  })

  it('keeps to the canisters, the cup, the recipes and the buttons: no words to read', () => {
    setup({ ...BASE, mixer: { ...MIXER, ounces: toOunces({ white: 7, yellow: 2 }) } })
    const panel = screen.getByRole('dialog', { name: 'Mixer' })
    // No title, how-to-pour line, ready light, per-ingredient readout or verdict.
    expect(within(panel).queryByRole('heading')).toBeNull()
    expect(within(panel).queryByRole('status')).toBeNull()
    expect(panel).not.toHaveTextContent(/READY|PERFECT|Hold a canister|Close enough|of 3/)
    expect(panel.querySelector('.dispenser-readout, .dispenser-verdict, .ready-light')).toBeNull()
    // And with nothing to aim at, no hint about pinning one.
    const none = setup({ ...BASE, mixer: { ...MIXER, targets: [] } })
    expect(none.container).not.toHaveTextContent('pin a color')
    expect(within(none.container).queryByRole('radiogroup')).toBeNull()
  })

  it('takes the can with Enter, empties it with Backspace and leaves with Esc', () => {
    const { game } = setup({ ...BASE, mixer: { ...MIXER, ounces: toOunces({ white: 4 }) } })
    press('Enter')
    press('Backspace')
    press('Escape')
    expect(game.sendPanel.mock.calls).toEqual([
      [{ kind: 'mixerTake' }],
      [{ kind: 'mixerEmpty' }],
      [{ kind: 'mixerCancel' }],
    ])
  })

  it('stops pouring and ignores keys while paused', () => {
    const { game } = setup({ ...BASE, mixer: MIXER }, true)
    press('Digit1')
    press('Escape')
    expect(game.sendPanel).not.toHaveBeenCalled()
    expect(game.setPour).not.toHaveBeenCalledWith('white')
    expect(game.setPour).toHaveBeenLastCalledWith(null)
  })

  it('stops pouring when it closes, and frees the game keys', () => {
    const { setBlocked, rerender, game } = setup({ ...BASE, mixer: MIXER })
    expect(setBlocked).toHaveBeenLastCalledWith(true)
    press('Digit1')
    const input = createKeyboardInput()
    rerender(
      <ProductionPanels hud={BASE} game={game} input={input} bindings={DEFAULT_KEY_BINDINGS} />
    )
    expect(game.setPour).toHaveBeenLastCalledWith(null)
    expect(setBlocked).toHaveBeenLastCalledWith(false)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('the base station panel (8.1, redrawn in 8.2)', () => {
  /** The base station's panel on a new empty can. */
  const BASE_PANEL: MixerPanelHud = {
    ...MIXER,
    kind: 'base',
    stationId: 'base-station',
    sheen: null,
    state: 'empty',
    water: 0,
    resin: 0,
    scoops: 0,
    scoopSheen: 'highGloss',
    ingredients: [],
    targets: [],
  }
  const dialog = () => screen.getByRole('dialog', { name: 'Base station' })
  const pips = () =>
    [...dialog().querySelectorAll('.base-scoop-pip')].map(
      (p) =>
        `${p.classList.contains('in') ? 'in' : '-'}${p.classList.contains('wanted') ? '*' : ''}`
    )

  it('opens for a base station lock instead of the mixer panel', () => {
    setup({ ...BASE, mixer: BASE_PANEL })
    expect(dialog()).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Mixer' })).toBeNull()
  })

  it('shows water, resin and the powder hopper with their symbols and levels (8.2, 8.4)', () => {
    setup({ ...BASE, mixer: { ...BASE_PANEL, resinLeft: 400, powderLeft: 6 } })
    const water = screen.getByRole('button', { name: /^Water: free, always full/ })
    const resin = screen.getByRole('button', { name: /^Resin: 4 oz of 16 in the canister\./ })
    const powder = screen.getByRole('button', {
      name: /^Matting powder: 6 scoops of 24 in the hopper\./,
    })
    const symbol = (el: HTMLElement) =>
      el.querySelector('.base-symbol')?.getAttribute('data-symbol')
    expect([water, resin, powder].map(symbol)).toEqual(['wave', 'hexagon', 'grains'])
    const level = (el: HTMLElement) =>
      (el.querySelector('.canister-level') as HTMLElement).style.height
    expect([water, resin, powder].map(level)).toEqual(['100%', '25%', '25%'])
    // All visual: no hints to read, and only the mixer's warning when a container is empty.
    expect(dialog().querySelector('.panel-hint')).toBeNull()
    expect(dialog()).not.toHaveTextContent(/Empty$|in stock/)
  })

  it('says the station’s resin or powder is low like the mixer does (8.4)', () => {
    setup({ ...BASE, mixer: { ...BASE_PANEL, resinLeft: 300, resinLow: true, powderLow: true } })
    expect(screen.getByRole('button', { name: /^Resin: .*, low\./ })).toHaveTextContent('Low')
    expect(screen.getByRole('button', { name: /^Matting powder: .*, low\./ })).toHaveTextContent(
      'Low'
    )
    expect(screen.getByRole('button', { name: /^Water/ })).not.toHaveTextContent('Low')
  })

  it('says a container is empty like the mixer does', () => {
    setup({ ...BASE, mixer: { ...BASE_PANEL, resinLeft: 0, powderLeft: 0 } })
    expect(screen.getByRole('button', { name: /^Resin: .*empty/ })).toHaveTextContent('Empty')
    expect(screen.getByRole('button', { name: /^Matting powder: .*empty/ })).toHaveTextContent(
      'Empty'
    )
    expect(screen.getByRole('button', { name: /^Water/ })).not.toHaveTextContent('Empty')
  })

  it('pours water or resin while its key or the mouse is held', () => {
    const { game } = setup({ ...BASE, mixer: BASE_PANEL })
    press('Digit1')
    press('Digit1', true)
    expect(game.setPour).toHaveBeenLastCalledWith('water')
    expect(game.setPour).toHaveBeenCalledTimes(1)
    release('Digit1')
    expect(game.setPour).toHaveBeenLastCalledWith(null)
    press('Digit2')
    expect(game.setPour).toHaveBeenLastCalledWith('resin')
    release('Digit2')
    expect(game.setPour).toHaveBeenLastCalledWith(null)
    const water = screen.getByRole('button', { name: /^Water/ })
    fireEvent.pointerDown(water, { button: 0, pointerId: 1 })
    expect(game.setPour).toHaveBeenLastCalledWith('water')
    fireEvent.pointerUp(water, { button: 0, pointerId: 1 })
    expect(game.setPour).toHaveBeenLastCalledWith(null)
    const resin = screen.getByRole('button', { name: /^Resin/ })
    fireEvent.pointerDown(resin, { button: 0, pointerId: 2 })
    expect(game.setPour).toHaveBeenLastCalledWith('resin')
    expect(game.sendPanel).not.toHaveBeenCalled()
  })

  it('draws the stream in the pouring liquid', () => {
    setup({
      ...BASE,
      mixer: { ...BASE_PANEL, state: 'base', water: 100, pouring: 'water', flow: 1 },
    })
    const stream = dialog().querySelector('.cup-stream') as HTMLElement
    expect(stream).toHaveClass('base-stream-water')
    expect(stream.dataset.flow).toBe('100')
  })

  it('adds one scoop per press of key 3 or click, and says plainly what the scoops make', () => {
    const { game, unmount } = setup({
      ...BASE,
      mixer: {
        ...BASE_PANEL,
        state: 'base',
        water: 200,
        resin: 200,
        scoops: 2,
        scoopSheen: 'satin',
      },
    })
    expect(dialog().querySelector('.base-scoops-text')).toHaveTextContent('2 scoops · Satin')
    expect(pips()).toEqual(['in', 'in', '-', '-'])
    const scoop = screen.getByRole('button', { name: /^Matting powder/ })
    press('Digit3')
    press('Digit3', true)
    fireEvent.click(scoop)
    expect(game.sendPanel.mock.calls).toEqual([[{ kind: 'baseScoop' }], [{ kind: 'baseScoop' }]])
    unmount()
    // No more than 4 scoops, and none with no powder left: the button says why, in the sim's
    // words (`scoopProblem`).
    for (const [mixer, why] of [
      [
        { ...BASE_PANEL, state: 'base' as const, scoops: 4, scoopSheen: 'matte' as const },
        'No more than 4 scoops in a base.',
      ],
      [{ ...BASE_PANEL, powderLeft: 0 }, 'The powder hopper is empty.'],
    ] as const) {
      const other = setup({ ...BASE, mixer })
      const button = screen.getByRole('button', { name: /^Matting powder/ })
      expect(button).toBeDisabled()
      expect(button).toHaveAttribute('title', why)
      press('Digit3')
      expect(other.game.sendPanel).not.toHaveBeenCalled()
      other.unmount()
    }
  })

  it('labels each scoop count with its sheen', () => {
    expect(scoopText(0, 'highGloss')).toBe('0 scoops · High-Gloss')
    expect(scoopText(1, 'semiGloss')).toBe('1 scoop · Semi-Gloss')
    expect(scoopText(3, 'eggshell')).toBe('3 scoops · Eggshell')
    expect(scoopText(4, 'matte')).toBe('4 scoops · Matte')
    expect(scoopText(5, null)).toBe('5 scoops')
  })

  it('offers a full can’s base with no orders, and the chosen order’s amount and sheen', () => {
    const { unmount } = setup({ ...BASE, mixer: BASE_PANEL })
    expect(screen.getByRole('radio', { name: 'Full can 8 oz' })).toBeChecked()
    // No marks on the cup; no sheen chosen, so no pips to fill.
    expect(dialog().querySelectorAll('.cup-mark')).toHaveLength(0)
    expect(pips()).toEqual(['-', '-', '-', '-'])
    unmount()
    setup({
      ...BASE,
      mixer: {
        ...BASE_PANEL,
        scoops: 1,
        targets: [
          {
            orderNumber: 3,
            item: 0,
            color: 'YLW-02',
            amount: 800,
            sheen: 'satin',
            matched: false,
            mine: true,
          },
          {
            orderNumber: 5,
            item: 1,
            color: 'BLU-02',
            amount: 400,
            sheen: 'matte',
            matched: false,
            mine: false,
          },
        ],
      },
    })
    // A full can is always offered last, to prepare a base in advance.
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      '#3 (mine) 8 oz Satin',
      '#5 4 oz Matte',
      'Full can 8 oz',
    ])
    expect(screen.getByRole('radio', { name: '#3 (mine) 8 oz Satin' })).toBeChecked()
    expect(pips()).toEqual(['in*', '-*', '-', '-'])
    fireEvent.click(screen.getByRole('radio', { name: '#5 4 oz Matte' }))
    expect(dialog().querySelectorAll('.cup-mark')).toHaveLength(0)
    expect(pips()).toEqual(['in*', '-*', '-*', '-*'])
    fireEvent.click(screen.getByRole('radio', { name: 'Full can 8 oz' }))
    expect(dialog().querySelectorAll('.cup-mark')).toHaveLength(0)
    expect(pips()).toEqual(['in', '-', '-', '-'])
  })

  it('shows the base distinct until it’s mixed, then one off-white, cloudier with more powder', () => {
    const cup = () => dialog().querySelector('.base-cup') as HTMLElement
    const { unmount } = setup({
      ...BASE,
      mixer: { ...BASE_PANEL, state: 'base', water: 200, resin: 200, scoops: 2 },
    })
    expect([...cup().querySelectorAll('.base-layer')].map((l) => l.className)).toEqual([
      'cup-paint base-layer base-layer-water',
      'cup-paint base-layer base-layer-resin',
    ])
    expect(cup().querySelector('.base-powder')).toHaveAttribute('data-scoops', '2')
    expect(cup().querySelector('.base-mixed')).toBeNull()
    expect(cup()).toHaveAccessibleName('The can: 4 oz of 10, 2 scoops of powder')
    unmount()
    const mixed = (scoops: number) => {
      const view = setup({
        ...BASE,
        mixer: { ...BASE_PANEL, state: 'baseMixed', water: 200, resin: 200, scoops },
      })
      const paint = cup().querySelector('.base-mixed') as HTMLElement
      expect(cup().querySelector('.base-layer')).toBeNull()
      expect(cup().querySelector('.base-powder')).toBeNull()
      const look = { opacity: Number(paint.dataset.opacity), gloss: Number(paint.dataset.gloss) }
      view.unmount()
      return look
    }
    const gloss = mixed(0)
    const matte = mixed(4)
    expect(matte.opacity).toBeGreaterThan(gloss.opacity)
    expect(matte.gloss).toBeLessThan(gloss.gloss)
    expect(gloss.opacity).toBeLessThan(1)
  })

  it('cannot pour resin with the canister empty', () => {
    setup({ ...BASE, mixer: { ...BASE_PANEL, resinLeft: 0 } })
    expect(screen.getByRole('button', { name: /^Resin/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Water/ })).toBeEnabled()
  })

  it('takes the can with Enter, empties it with Backspace and leaves with Esc', () => {
    const { game } = setup({
      ...BASE,
      mixer: { ...BASE_PANEL, state: 'base', water: 200, scoops: 1, scoopSheen: 'semiGloss' },
    })
    press('Enter')
    press('Backspace')
    press('Escape')
    expect(game.sendPanel.mock.calls).toEqual([
      [{ kind: 'mixerTake' }],
      [{ kind: 'mixerEmpty' }],
      [{ kind: 'mixerCancel' }],
    ])
  })
})

describe('the warehouse shelf picker (5.10)', () => {
  const picker = {
    stationId: 'cartridge-rack',
    kind: 'cartridgeRack' as const,
    options: [
      { id: 'white' as const, stock: 8000, fillsTo: 1600 },
      { id: 'yellow' as const, stock: 0, fillsTo: 1600 },
      { id: 'blue' as const, stock: 500, fillsTo: 1600 },
    ],
  }

  it('lists the cartridges with the warehouse stock and takes one by key or click', () => {
    const { game, setBlocked } = setup({ ...BASE, supplyPicker: picker })
    expect(setBlocked).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('dialog', { name: 'Take a cartridge' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /White/ })).toHaveTextContent('80 oz in stock')
    const yellow = screen.getByRole('button', { name: /Yellow/ })
    expect(yellow).toBeDisabled()
    expect(yellow).toHaveTextContent('None in the warehouse')
    press('Digit2')
    expect(game.sendPanel).not.toHaveBeenCalled()
    press('Digit3')
    expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'takeSupply', supply: 'blue' })
    fireEvent.click(screen.getByRole('button', { name: /White/ }))
    expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'takeSupply', supply: 'white' })
    press('Escape')
    expect(game.closeSupplyPicker).toHaveBeenCalledTimes(1)
  })

  it('says what a cartridge fills a canister to, with bigger canisters (6.9)', () => {
    const options = picker.options.map((o) => ({ ...o, fillsTo: 2400 }))
    setup({ ...BASE, supplyPicker: { ...picker, options } })
    expect(screen.getByText(/A cartridge fills/)).toHaveTextContent('to 24 oz')
  })

  it('offers a resin cartridge or a bag of powder at the base shelf (8.4)', () => {
    const { game } = setup({
      ...BASE,
      supplyPicker: {
        stationId: 'base-shelf',
        kind: 'baseShelf',
        options: [
          { id: 'resin', stock: 4800, fillsTo: 1600 },
          { id: 'powder', stock: 0, fillsTo: 24 },
        ],
      },
    })
    expect(screen.getByRole('dialog', { name: 'Take resin or powder' })).toBeInTheDocument()
    expect(screen.getByText(/resin cartridge fills/)).toHaveTextContent('to 16 oz')
    expect(screen.getByText(/resin cartridge fills/)).toHaveTextContent('up to 24 scoops')
    expect(screen.getByRole('button', { name: /Resin cartridge/ })).toHaveTextContent(
      '48 oz in stock'
    )
    const powder = screen.getByRole('button', { name: /Matting powder/ })
    expect(powder).toBeDisabled()
    expect(powder).toHaveTextContent('None in the warehouse')
    press('Digit2')
    expect(game.sendPanel).not.toHaveBeenCalled()
    press('Digit1')
    expect(game.sendPanel).toHaveBeenCalledWith({ kind: 'takeSupply', supply: 'resin' })
  })
})

describe('the online game screen with a panel open', () => {
  it('closes the mixer panel with Esc instead of opening the host menu', () => {
    const state = createGame(1)
    const hud = { ...selectPlayerHud(state, 'p1'), mixer: MIXER }
    const sendPanel = vi.fn()
    const game: NetGame = {
      role: 'host',
      selfId: 'p1',
      input: createKeyboardInput(),
      running: true,
      stop: () => {},
      getFrame: () => ({ previous: state, current: state, alpha: 1 }),
      latestState: () => state,
      getHud: () => hud,
      subscribe: () => () => {},
      sendPanel,
      closeSupplyPicker: () => {},
      setPour: () => {},
      signals: createSignalChannel({ selfId: 'p1', now: () => 0 }).board,
      sendSignal: () => {},
    }
    const view = {
      role: 'host',
      phase: 'started',
      roomCode: 'ABC234',
      selfId: 'p1',
      lobby: { players: [] },
      canStart: false,
      error: null,
      refused: null,
      connectError: null,
      notice: null,
      game: null,
      pause: null,
      link: 'connected',
      campaign: null,
      saved: null,
    } as unknown as LobbyView
    const onOpenMenu = vi.fn()
    render(
      <OnlineGameScreen
        game={game}
        view={view}
        onLeave={() => {}}
        onOpenMenu={onOpenMenu}
        onCloseMenu={() => {}}
      />
    )
    expect(screen.getByRole('region', { name: 'Player status' })).toHaveTextContent(
      'At the mixer panel'
    )
    press('Escape')
    expect(onOpenMenu).not.toHaveBeenCalled()
    expect(sendPanel).toHaveBeenCalledWith({ kind: 'mixerCancel' })
  })
})
