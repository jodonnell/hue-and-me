// @vitest-environment node
import { canTagText, canTags } from '@/src/render/canTags'
import {
  CONFIG,
  colorByCode,
  createGame,
  mixedBaseContents,
  paintTarget,
  swatchColor,
  toOunces,
  type Can,
  type GameState,
  type Mix,
} from '@/src/sim'
import { canPaintColor, mixedBaseLook } from '@/src/render/baseLook'
import { testCan } from './simHelpers'

function withCans(cans: Can[]): GameState {
  return { ...createGame(1), cans }
}

const SKY = colorByCode('BLU-02')!
const SKY_BLUE = paintTarget(SKY, 400)

/** 8.1: a base of `water` and `resin` and these pigments (all in hundredths of an ounce). */
function mixOf(water: number, resin: number, pigments: Parameters<typeof toOunces>[0]): Mix {
  return { ounces: toOunces(pigments), water, resin }
}

/** A full can's base with these pigments. */
const onBase = (pigments: Parameters<typeof toOunces>[0]) => mixOf(100, 100, pigments)

describe('can tags (code text on cans)', () => {
  it('names paint that sells as a color by code (starred when perfect), else Custom or its ounces', () => {
    expect(canTagText(SKY_BLUE)).toBe('4 oz BLU-02 ★')
    expect(canTagText(onBase({ white: 1.75, blue: 0.5 }))).toBe('4 oz BLU-02')
    // 7.2: a lidded can shows the amount nearest its total it sells at.
    const lidded = (mix: Mix) => canTagText({ ...mix, state: 'finished' })
    expect(lidded(paintTarget(SKY, 200))).toBe('2 oz BLU-02 ★')
    expect(lidded(paintTarget(SKY, 100))).toBe('1 oz BLU-02 ★')
    // An underpoured full can of Butter Up (a full base and 1.48 oz of pigments) also sells as
    // 3 oz, the nearer: the tag says 3 oz, though it fills a 4 oz order too (the tag is display
    // only).
    expect(lidded(onBase({ white: 1.15, yellow: 0.33 }))).toBe('3 oz YLW-02')
    // Still being mixed, only a full can is named: anything smaller shows what's poured so far,
    // base first (8.1).
    expect(canTagText(paintTarget(SKY, 200))).toBe('Water 0.5 · Resin 0.5 · W0.8 B0.3 · 2 oz')
    expect(canTagText(mixOf(25, 25, { white: 0.5 }))).toBe('Water 0.3 · Resin 0.3 · W0.5 · 1 oz')
    expect(canTagText(onBase({ white: 0.5, yellow: 0.5, blue: 0.5, black: 0.5 }))).toBe('Custom')
    expect(canTagText(onBase({ white: 0.8 }))).toBe('Water 1 · Resin 1 · W0.8 · 2.8 oz')
    expect(canTagText(onBase({ white: 0.27, black: 0.6 }))).toBe(
      'Water 1 · Resin 1 · W0.3 K0.6 · 2.9 oz'
    )
    // Lidded short of any color: it can't be finished as one.
    expect(canTagText({ ...onBase({ white: 0.8 }), state: 'looseLid' })).toBe('Custom')
    expect(canTagText(mixOf(0, 0, {}))).toBeNull()
  })

  it('names a base by what is in it, and a mixed one by its amount and sheen (8.1, 8.2)', () => {
    expect(canTagText({ ...mixOf(100, 100, {}), state: 'base', scoops: 4 })).toBe(
      'Base · Water 1 · Resin 1 · 4 sc'
    )
    expect(canTagText({ ...mixOf(100, 0, {}), state: 'base', scoops: 0 })).toBe('Base · Water 1')
    expect(canTagText(mixedBaseContents('matte'))).toBe('Base 2 oz Matte')
    expect(canTagText(mixedBaseContents('highGloss'))).toBe('Base 2 oz High-Gloss')
    expect(canTagText({ ...mixedBaseContents('satin'), water: 50, resin: 50 })).toBe(
      'Base 1 oz Satin'
    )
    // On a shelf the sheen isn't added twice.
    const shelved = withCans([
      testCan(
        'can-1',
        { kind: 'slot', stationId: 'shelf-1', slot: 0 },
        mixedBaseContents('eggshell')
      ),
    ])
    expect(canTags(shelved).map((t) => t.text)).toEqual(['Base 2 oz Eggshell'])
  })

  it('tags carried and placed cans, but not one in the mixer (its icon names the color)', () => {
    const partial = onBase({ white: 0.8 })
    const state = withCans([
      testCan('can-1', { kind: 'player', playerId: 'p1' }, { ...SKY_BLUE, state: 'finished' }),
      testCan(
        'can-2',
        { kind: 'slot', stationId: 'shelf-1', slot: 0 },
        { ...SKY_BLUE, sheen: 'matte' }
      ),
      testCan('can-3', { kind: 'slot', stationId: 'mixer-1', slot: 0 }, { ...SKY_BLUE }),
      testCan('can-4', { kind: 'slot', stationId: 'front-counter', slot: 1 }, {}),
      testCan(
        'can-5',
        { kind: 'slot', stationId: 'front-counter', slot: 2 },
        { ...partial, state: 'mixing' }
      ),
    ])
    const plain = { forOrder: null, raised: false }
    expect(canTags(state, CONFIG)).toEqual([
      { canId: 'can-1', text: '4 oz BLU-02 ★', swatch: swatchColor(SKY_BLUE.ounces), ...plain },
      // On the shelf, with its sheen.
      {
        canId: 'can-2',
        text: '4 oz BLU-02 M ★',
        swatch: swatchColor(SKY_BLUE.ounces),
        ...plain,
      },
      {
        canId: 'can-5',
        text: 'Water 1 · Resin 1 · W0.8 · 2.8 oz',
        // 8.3: the whole can, its base lightening White that is short of half the can.
        swatch: canPaintColor(partial),
        ...plain,
      },
    ])
  })

  it('give each tag the whole can’s colour: the base, then the swatch once pigmented (8.3)', () => {
    const tagged = (contents: Partial<Can>) =>
      canTags(withCans([testCan('can-1', { kind: 'player', playerId: 'p1' }, contents)]))[0]
    // A mixed base: its off-white.
    expect(tagged(mixedBaseContents('matte')).swatch).toBe(mixedBaseLook(4).color)
    // An unmixed base has no one colour yet, even water alone.
    expect(tagged({ ...mixedBaseContents('matte'), state: 'base' }).swatch).toBeNull()
    expect(
      tagged({ ...mixedBaseContents('matte'), resin: 0, state: 'baseShaking' }).swatch
    ).toBeNull()
    // A correct can, open or finished, is exactly its catalog swatch.
    expect(tagged({ ...SKY_BLUE, state: 'mixing' }).swatch).toBe(swatchColor(SKY_BLUE.ounces))
    expect(tagged({ ...paintTarget(SKY, 200), state: 'finished' }).swatch).toBe(
      swatchColor(SKY_BLUE.ounces)
    )
  })
})
