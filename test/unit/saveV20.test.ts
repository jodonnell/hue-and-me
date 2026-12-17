// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseSave } from '@/src/save'
import { emptyFront } from '@/src/sim'
import { sampleSave } from './saveHelpers'

/*
 * Format 19 → 20 (from the user: a full can is 8 oz, was 4). Every amount in ounces doubled, so
 * a save from format 19 loads with each of its ounce amounts doubled and means the same.
 */

type Json = Record<string, unknown>

const half = (n: unknown) => {
  if (typeof n !== 'number' || !Number.isInteger(n / 2)) throw new Error(`can't halve ${n}`)
  return n / 2
}
const halfEach = (o: unknown) =>
  Object.fromEntries(Object.entries(o as Json).map(([k, v]) => [k, half(v)]))

describe('loading a format 19 save (4 oz cans)', () => {
  it('doubles the stock, the front and the paint in cans', () => {
    const current = sampleSave({
      campaign: {
        ...sampleSave().campaign,
        front: { ...emptyFront(), resin: 1600 },
      },
    })
    const old = JSON.parse(JSON.stringify(current)) as Json
    old.version = 19
    const campaign = old.campaign as Json
    const stock = campaign.stock as Json
    stock.ounces = halfEach(stock.ounces)
    stock.resin = half(stock.resin)
    const front = campaign.front as Json
    front.resin = half(front.resin)
    for (const can of campaign.storedCans as Json[]) {
      can.ounces = halfEach(can.ounces)
      can.water = half(can.water)
      can.resin = half(can.resin)
    }
    expect(parseSave(old)).toEqual({ ok: true, save: current })
  })

  it('passes anything that is not whole hundredths on for the decoder to refuse', () => {
    const old = JSON.parse(JSON.stringify(sampleSave())) as Json
    old.version = 19
    ;((old.campaign as Json).stock as Json).resin = 'lots'
    expect(parseSave(old)).toEqual({ ok: false, error: 'invalid' })
  })
})
