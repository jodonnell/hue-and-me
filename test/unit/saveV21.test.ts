// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { SAVE_FORMAT_VERSION, decodeSaveCode, encodeSaveCode, parseSave } from '@/src/save'
import { CONFIG } from '@/src/sim'
import { sampleSave } from './saveHelpers'

/*
 * Format 20 → 21 (characters 9.2): campaigns remember the colours sold, for the wall of colours.
 * Older saves load with an empty wall.
 */

type Json = Record<string, unknown>

const withWall = (colorsSold: unknown) => {
  const save = JSON.parse(JSON.stringify(sampleSave())) as Json
  ;(save.campaign as Json).colorsSold = colorsSold
  return save
}

describe('the wall of colours in saves', () => {
  it('is format 21', () => {
    expect(SAVE_FORMAT_VERSION).toBe(21)
  })

  it('keeps the colours sold, in order', () => {
    const save = sampleSave({
      campaign: { ...sampleSave().campaign, colorsSold: ['GRN-01', 'WHT-01', 'BLU-02'] },
    })
    expect(parseSave(JSON.parse(JSON.stringify(save)))).toEqual({ ok: true, save })
  })

  it('round-trips a full wall through a save code', async () => {
    const all = CONFIG.colors.map((c) => c.code).reverse()
    const save = sampleSave({ campaign: { ...sampleSave().campaign, colorsSold: all } })
    expect(await decodeSaveCode(await encodeSaveCode(save))).toEqual({ ok: true, save })
  })

  it('loads a format 20 save with an empty wall', () => {
    const old = JSON.parse(JSON.stringify(sampleSave())) as Json
    old.version = 20
    delete (old.campaign as Json).colorsSold
    expect(parseSave(old)).toEqual({ ok: true, save: sampleSave() })
    // Whatever a format 20 save held there is ignored.
    ;(old.campaign as Json).colorsSold = ['WHT-01']
    expect(parseSave(old)).toEqual({ ok: true, save: sampleSave() })
  })

  it('leaves out colours the game no longer has, repeats and any past the wall', () => {
    const wall = ['NOPE-01', 'WHT-01', 'WHT-01', 'BLU-02']
    const read = parseSave(withWall(wall))
    expect(read.ok && read.save.campaign.colorsSold).toEqual(['WHT-01', 'BLU-02'])
    const many = [...CONFIG.colors.map((c) => c.code), ...Array(40).fill('WHT-01')]
    const long = parseSave(withWall(many))
    expect(long.ok && long.save.campaign.colorsSold).toHaveLength(CONFIG.colors.length)
  })

  it('refuses a wall that is not a list of codes, without throwing', () => {
    for (const bad of [undefined, null, 'WHT-01', [3], ['WHT-01', {}], Array(300).fill('WHT-01')]) {
      expect(() => parseSave(withWall(bad))).not.toThrow()
      expect(parseSave(withWall(bad))).toEqual({ ok: false, error: 'invalid' })
    }
  })
})
