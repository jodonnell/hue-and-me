import { render, screen } from '@testing-library/react'
import {
  DEFAULT_KEY_BINDINGS,
  createKeyboardInput,
  selectPlayerHud,
  type MixerPanelHud,
  type MixerTargetHud,
} from '../../src/session'
import {
  CONFIG,
  colorByCode,
  createGame,
  noOunces,
  paintTarget,
  recipeOunces,
  swatchColor,
  toOunces,
  type Mix,
} from '../../src/sim'
import { canPaintLook, mixedBaseLook, pigmentShare } from '../../src/render/baseLook'
import { ProductionPanels } from '../../src/ui/ProductionPanels'
import { nearestBaseTarget, pigmentMarks } from '../../src/ui/mixerCup'

/*
 * 8.3: pigments on a prepared base. The can comes to the mixer with its base in it, half full
 * against the chosen amount; the pigments' marks stand on top of the base and the whole can is
 * one colour, a correct can its catalog swatch.
 */

const BUTTER_UP = colorByCode('YLW-02')!
const SKY_BLUE = colorByCode('BLU-02')!

/** A base of `water` and `resin` and these pigments (hundredths of an ounce for the base). */
function mixOf(water: number, resin: number, pigments: Parameters<typeof toOunces>[0]): Mix {
  return { ounces: toOunces(pigments), water, resin }
}

describe('the whole can’s look (8.3)', () => {
  it('counts the pigments’ share of the look against the base, full at half the can', () => {
    expect(pigmentShare(mixOf(100, 100, {}))).toBe(0)
    expect(pigmentShare(mixOf(100, 100, { white: 1 }))).toBe(0.5)
    expect(pigmentShare(mixOf(100, 100, { white: 1.5, yellow: 0.5 }))).toBe(1)
    // More pigment than base stays at full, and paint without a base is all pigment.
    expect(pigmentShare(mixOf(100, 100, { white: 3 }))).toBe(1)
    expect(pigmentShare(mixOf(0, 0, { white: 1 }))).toBe(1)
    expect(pigmentShare(mixOf(0, 0, {}))).toBe(0)
  })

  it('reads a correct can’s share of base and pigments from the config', () => {
    // Pigments three parts in four: a can is all pigment colour at 3 oz on a 1 oz base.
    const config = {
      ...CONFIG,
      mixing: { ...CONFIG.mixing, baseParts: { water: 0.5, resin: 0.5, pigments: 3 } },
    }
    expect(pigmentShare(mixOf(50, 50, { white: 1.5 }), config)).toBe(0.5)
    expect(pigmentShare(mixOf(50, 50, { white: 3 }), config)).toBe(1)
    const target = paintTarget(SKY_BLUE, 400, config)
    expect(target.water + target.resin).toBe(100)
    expect(canPaintLook(target, config)!.color).toBe(swatchColor(target.ounces, config))
  })

  it('gives an unmixed base no single colour: its parts still look apart', () => {
    for (const state of ['base', 'baseShaking'] as const) {
      expect(canPaintLook({ ...mixOf(100, 100, {}), scoops: 4, state })).toBeNull()
      expect(canPaintLook({ ...mixOf(100, 0, {}), state })).toBeNull()
    }
    expect(canPaintLook({ ...mixOf(100, 100, {}), scoops: 4, state: 'baseMixed' })).toEqual(
      mixedBaseLook(4)
    )
  })

  it('is the base’s off-white before pigments, and exactly the catalog swatch once correct', () => {
    expect(canPaintLook(mixOf(0, 0, {}))).toBeNull()
    expect(canPaintLook({ ...mixOf(100, 100, {}), scoops: 2 })).toEqual(mixedBaseLook(2))
    for (const color of [BUTTER_UP, SKY_BLUE, colorByCode('GRN-02')!, colorByCode('RED-01')!]) {
      expect(canPaintLook(paintTarget(color, 400))!.color).toBe(swatchColor(recipeOunces(color)))
      for (const amount of [100, 200, 300, 400]) {
        // The pigments' own mix (a small can's recipe rounds to hundredths of an ounce).
        const target = paintTarget(color, amount)
        const look = canPaintLook({ ...target, scoops: 4 })!
        expect(look.color, `${color.code} at ${amount}`).toBe(swatchColor(target.ounces))
        expect(look.opacity).toBe(1)
      }
    }
  })

  it('draws from the base towards the swatch as the pigments go in, more opaque', () => {
    const base = mixedBaseLook(0)
    const sky = swatchColor(recipeOunces(SKY_BLUE))!
    const red = (c: number) => c >> 16
    const half = canPaintLook({ ...mixOf(100, 100, { white: 0.375, blue: 0.125 }), scoops: 0 })!
    // A quarter of the way: still pale, nearer the base than the swatch.
    expect(red(half.color)).toBeLessThan(red(base.color))
    expect(red(half.color)).toBeGreaterThan(red(sky))
    expect(half.opacity).toBeGreaterThan(base.opacity)
    expect(half.opacity).toBeLessThan(1)
    // The shine is the base's (the sheen its powder made).
    expect(half.gloss).toBe(base.gloss)
  })
})

describe('the mixer cup’s marks on a base (8.3)', () => {
  it('stacks the pigments’ marks on top of the base in the can', () => {
    expect(pigmentMarks(200, paintTarget(BUTTER_UP, 400).ounces)).toEqual([
      { id: 'white', at: 350 },
      { id: 'yellow', at: 400 },
    ])
    // On a base poured a little over, the marks move up with it: the pigments are what count.
    expect(pigmentMarks(210, paintTarget(BUTTER_UP, 400).ounces)).toEqual([
      { id: 'white', at: 360 },
      { id: 'yellow', at: 410 },
    ])
    expect(pigmentMarks(200, noOunces())).toEqual([])
  })

  it('opens on the target whose amount takes the base in the can', () => {
    const targets = [400, 200, 100, 200].map((amount) => ({ color: BUTTER_UP, amount }))
    expect(nearestBaseTarget(targets, 200)).toBe(targets[0])
    expect(nearestBaseTarget(targets, 100)).toBe(targets[1])
    expect(nearestBaseTarget(targets, 55)).toBe(targets[2])
    expect(nearestBaseTarget([], 200)).toBeNull()
  })
})

/** The mixer panel on a mixed Satin base for a 4 oz can (1 oz of water, 1 oz of resin). */
const PANEL: MixerPanelHud = {
  kind: 'mixer',
  stationId: 'mixer-1',
  canId: 'can-1',
  sheen: 'satin',
  state: 'baseMixed',
  ounces: noOunces(),
  water: 100,
  resin: 100,
  scoops: 2,
  scoopSheen: 'satin',
  resinLeft: 800,
  powderLeft: 24,
  resinCapacity: 800,
  powderCapacity: 24,
  resinLow: false,
  powderLow: false,
  ingredients: [
    { id: 'white', available: 800, capacity: 800, low: false, inWarehouse: 0 },
    { id: 'yellow', available: 800, capacity: 800, low: false, inWarehouse: 0 },
    { id: 'blue', available: 800, capacity: 800, low: false, inWarehouse: 0 },
  ],
  pouring: null,
  flow: 0,
  targets: [
    {
      orderNumber: 3,
      item: 0,
      color: 'YLW-02',
      amount: 400,
      sheen: 'satin',
      matched: false,
      mine: false,
    },
  ],
}

function showPanel(mixer: MixerPanelHud) {
  const game = { sendPanel: vi.fn(), closeSupplyPicker: vi.fn(), setPour: vi.fn() }
  const hud = { ...selectPlayerHud(createGame(1), 'p1'), mixer }
  const result = render(
    <ProductionPanels
      hud={hud}
      game={game}
      input={createKeyboardInput()}
      bindings={DEFAULT_KEY_BINDINGS}
      disabled={false}
    />
  )
  const cup = result.container.querySelector('.mixer-cup') as HTMLElement
  const paint = () => cup.querySelector<HTMLElement>('.cup-paint')
  const marks = () => [...cup.querySelectorAll<HTMLElement>('.cup-mark')].map((m) => m.style.bottom)
  return { ...result, cup, paint, marks }
}

describe('the mixer panel on a prepared base (8.3)', () => {
  it('starts with the base in the cup, half full against the chosen amount', () => {
    const { cup, paint, marks } = showPanel(PANEL)
    expect(cup).toHaveAccessibleName('The can: 2 oz of 5')
    // The base fills 2 of the cup's 5 oz in its own translucent off-white.
    expect(paint()?.style.height).toBe('40%')
    const look = mixedBaseLook(2)
    expect(paint()?.getAttribute('data-opacity')).toBe(look.opacity.toFixed(2))
    // The marks go on top of it, the last at the 4 oz the order asks for: half full.
    expect(marks()).toEqual(['70%', '80%'])
    expect(cup).toHaveTextContent('2 oz')
  })

  it('raises the fill with the pigments, a correct can opaque in its swatch', () => {
    const { paint, cup } = showPanel({ ...PANEL, ounces: toOunces({ white: 1.5, yellow: 0.5 }) })
    expect(paint()?.style.height).toBe('80%')
    expect(paint()?.getAttribute('data-opacity')).toBe('1.00')
    const swatch = swatchColor(recipeOunces(BUTTER_UP))!
    const channels = [swatch >> 16, (swatch >> 8) & 0xff, swatch & 0xff]
    expect(paint()?.style.background.match(/\d+/g)!.slice(0, 3).map(Number)).toEqual(channels)
    expect(cup).toHaveAccessibleName('The can: 4 oz of 5')
  })

  it('opens on the order the base is for: a 1 oz base on the 2 oz order', () => {
    const targets: MixerTargetHud[] = [
      PANEL.targets[0],
      { ...PANEL.targets[0], orderNumber: 4, color: 'BLU-02', amount: 200 },
    ]
    const { marks } = showPanel({ ...PANEL, water: 50, resin: 50, targets })
    expect(screen.getByRole('radio', { name: /#4 2 oz Sky Blue/ })).toBeChecked()
    // Sky Blue's 1 oz of pigments on the 1 oz base: White to 1.75, Blue to 2.
    expect(marks()).toEqual(['35%', '40%'])
  })
})
