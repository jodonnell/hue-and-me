import { canTagText, canTags } from '@/src/render/canTags'
import { CONFIG, createGame, swatchColor, toOunces, type Can, type GameState } from '@/src/sim'
import { testCan } from './simHelpers'

function withCans(cans: Can[]): GameState {
  return { ...createGame(1), cans }
}

const SKY_BLUE = toOunces({ white: 3, blue: 1 })

describe('can tags (code text on cans)', () => {
  it('names paint that sells as a color by code (starred when perfect), else Custom or its ounces', () => {
    expect(canTagText({ ounces: SKY_BLUE })).toBe('BLU-02 ★')
    expect(canTagText({ ounces: toOunces({ white: 3.5, blue: 1 }) })).toBe('BLU-02')
    expect(canTagText({ ounces: toOunces({ white: 1, yellow: 1, blue: 1, black: 1 }) })).toBe(
      'Custom'
    )
    expect(canTagText({ ounces: toOunces({ white: 2.5 }) })).toBe('W2.5 · 2.5 oz')
    expect(canTagText({ ounces: toOunces({ white: 1.23, black: 0.9 }) })).toBe('W1.2 K0.9 · 2.1 oz')
    // Lidded short of any color: it can't be finished as one.
    expect(canTagText({ ounces: toOunces({ white: 2.5 }), state: 'looseLid' })).toBe('Custom')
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
        { ounces: toOunces({ white: 1, blue: 1 }), state: 'mixing' }
      ),
    ])
    const plain = { forOrder: null, raised: false }
    expect(canTags(state, CONFIG)).toEqual([
      { canId: 'can-1', text: 'BLU-02 ★', swatch: swatchColor(SKY_BLUE), ...plain },
      // On the shelf, with its sheen.
      { canId: 'can-2', text: 'BLU-02 M ★', swatch: swatchColor(SKY_BLUE), ...plain },
      {
        canId: 'can-5',
        text: 'W1 B1 · 2 oz',
        swatch: swatchColor(toOunces({ white: 1, blue: 1 })),
        ...plain,
      },
    ])
  })
})
