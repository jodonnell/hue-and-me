import { canTagText, canTags } from '@/src/render/canTags'
import { CONFIG, createGame, swatchColor, toOunces, type Can, type GameState } from '@/src/sim'
import { testCan } from './simHelpers'

function withCans(cans: Can[]): GameState {
  return { ...createGame(1), cans }
}

const SKY_BLUE = toOunces({ white: 3, blue: 1 })

describe('can tags (code text on cans)', () => {
  it('names paint that sells as a color by code (starred when perfect), else Custom or its ounces', () => {
    expect(canTagText({ ounces: SKY_BLUE })).toBe('4 oz BLU-02 ★')
    expect(canTagText({ ounces: toOunces({ white: 3.5, blue: 1 }) })).toBe('4 oz BLU-02')
    // 7.2: a lidded can shows the amount nearest its total it sells at.
    const lidded = (ounces: Parameters<typeof toOunces>[0]) =>
      canTagText({ ounces: toOunces(ounces), state: 'finished' })
    expect(lidded({ white: 1.5, blue: 0.5 })).toBe('2 oz BLU-02 ★')
    expect(lidded({ white: 0.8, blue: 0.2 })).toBe('1 oz BLU-02 ★')
    // An underpoured full can of Butter Up (3.45 oz) also sells as 3 oz, the nearer: the tag says
    // 3 oz, though it fills a 4 oz order too (the tag is display only).
    expect(lidded({ white: 2.4, yellow: 1.05 })).toBe('3 oz YLW-02')
    // Still being mixed, only a full can is named: anything smaller shows what's poured so far.
    expect(canTagText({ ounces: toOunces({ white: 1.5, blue: 0.5 }) })).toBe('W1.5 B0.5 · 2 oz')
    expect(canTagText({ ounces: toOunces({ white: 1 }) })).toBe('W1 · 1 oz')
    expect(canTagText({ ounces: toOunces({ white: 1, yellow: 1, blue: 1, black: 1 }) })).toBe(
      'Custom'
    )
    expect(canTagText({ ounces: toOunces({ white: 1.6 }) })).toBe('W1.6 · 1.6 oz')
    expect(canTagText({ ounces: toOunces({ white: 0.53, black: 1.2 }) })).toBe('W0.5 K1.2 · 1.7 oz')
    // Lidded short of any color: it can't be finished as one.
    expect(canTagText({ ounces: toOunces({ white: 1.6 }), state: 'looseLid' })).toBe('Custom')
    expect(canTagText({ ounces: toOunces({}) })).toBeNull()
  })

  it('tags carried and placed cans, but not one in the mixer (its icon names the color)', () => {
    const state = withCans([
      testCan('can-1', { kind: 'player', playerId: 'p1' }, { ounces: SKY_BLUE, state: 'finished' }),
      testCan(
        'can-2',
        { kind: 'slot', stationId: 'shelf-1', slot: 0 },
        { ounces: SKY_BLUE, sheen: 'matte' }
      ),
      testCan('can-3', { kind: 'slot', stationId: 'mixer-1', slot: 0 }, { ounces: SKY_BLUE }),
      testCan('can-4', { kind: 'slot', stationId: 'front-counter', slot: 1 }, {}),
      testCan(
        'can-5',
        { kind: 'slot', stationId: 'front-counter', slot: 2 },
        { ounces: toOunces({ white: 1.6 }), state: 'mixing' }
      ),
    ])
    const plain = { forOrder: null, raised: false }
    expect(canTags(state, CONFIG)).toEqual([
      { canId: 'can-1', text: '4 oz BLU-02 ★', swatch: swatchColor(SKY_BLUE), ...plain },
      // On the shelf, with its sheen.
      { canId: 'can-2', text: '4 oz BLU-02 M ★', swatch: swatchColor(SKY_BLUE), ...plain },
      {
        canId: 'can-5',
        text: 'W1.6 · 1.6 oz',
        swatch: swatchColor(toOunces({ white: 1.6 })),
        ...plain,
      },
    ])
  })
})
