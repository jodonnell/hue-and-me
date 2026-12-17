// @vitest-environment node
import { shelfCard } from '@/src/render/shelfCard'
import {
  colorByCode,
  createGame,
  mixedBaseContents,
  paintTarget,
  swatchColor,
  toOunces,
  type Can,
} from '@/src/sim'
import { mixedBaseLook } from '@/src/render/baseLook'
import { testCan } from './simHelpers'

const SKY = colorByCode('BLU-02')!

/** The card over a can with these contents, on a shelf and in focus. */
function card(contents: Partial<Can>) {
  const can = testCan('can-1', { kind: 'slot', stationId: 'shelf-1', slot: 0 }, contents)
  const focus = { stationId: 'shelf-1', slot: 0, action: 'pickUp' } as const
  return shelfCard({ ...createGame(1), cans: [can] }, focus)!
}

/** A full can's base with these pigments, being mixed. */
const onBase = (pigments: Parameters<typeof toOunces>[0]): Partial<Can> => ({
  ounces: toOunces(pigments),
  water: 100,
  resin: 100,
  state: 'mixing',
})

describe('the card over the shelved can in focus', () => {
  it('names paint that sells as a color, else Custom mix or its ounces', () => {
    const finished = (amount: number) => card({ ...paintTarget(SKY, amount), state: 'finished' })
    expect(finished(400).title).toBe('4 oz BLU-02 Sky Blue')
    expect(finished(200).title).toBe('2 oz BLU-02 Sky Blue')
    expect(card(onBase({ white: 0.5, yellow: 0.5, blue: 0.5, black: 0.5 })).title).toBe(
      'Custom mix'
    )
    expect(card(onBase({ white: 0.8 })).title).toBe('Water 1 · Resin 1 · W0.8 · 2.8 oz')
    expect(card({}).title).toBe('Empty can')
  })

  it('names a base by what is in it, and a mixed one by its amount and sheen (8.1, 8.2)', () => {
    const base = { water: 100, resin: 100, state: 'base', scoops: 4 } as const
    expect(card(base).title).toBe('Base · Water 1 · Resin 1 · 4 sc')
    expect(card({ ...base, resin: 0, scoops: 0 }).title).toBe('Base · Water 1')
    expect(card(mixedBaseContents('matte')).title).toBe('Base 2 oz Matte')
  })

  it('shows the whole can’s colour: the base, then the swatch once pigmented (8.3)', () => {
    expect(card(mixedBaseContents('matte')).swatch).toBe(mixedBaseLook(4).color)
    // An unmixed base has no one colour yet.
    expect(card({ ...mixedBaseContents('matte'), state: 'base' }).swatch).toBeNull()
    const sky = paintTarget(SKY, 400)
    expect(card({ ...sky, state: 'finished' }).swatch).toBe(swatchColor(sky.ounces))
  })
})
