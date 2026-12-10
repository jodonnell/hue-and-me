// @vitest-environment node
import {
  colorBookEntries,
  colorMatchesSearch,
  normalizeSearch,
  type ColorBookQuery,
} from '@/src/session'
import {
  CONFIG,
  allUnlocks,
  colorByCode,
  colorPrice,
  sellingPrice,
  paintTarget,
  sheenPremium,
  startingUnlocks,
  type CatalogColor,
} from '@/src/sim'

/** The start group's colors (the open store also unlocks the early ones; see the last test). */
const START = CONFIG.colors.filter((c) => c.unlockGroup === 'start').map((c) => c.code)

function query(patch: Partial<ColorBookQuery> = {}): ColorBookQuery {
  return { search: '', unlockedColors: START, pins: [], sheen: 'matte', ...patch }
}

const codes = (q: Partial<ColorBookQuery>) => colorBookEntries(query(q)).map((e) => e.color.code)
const color = (code: string) => colorByCode(code) as CatalogColor

describe('color book search', () => {
  it('finds colors by code, ignoring case, dashes and spaces', () => {
    for (const search of ['BLU-02', 'blu-02', 'blu02', 'blu 02', ' BLU-02 ']) {
      expect(codes({ search })).toEqual(['BLU-02'])
    }
    expect(codes({ search: 'GRN' })).toEqual(['GRN-01', 'GRN-02', 'GRN-03', 'GRN-04'])
    // A code family: unlocked first, then locked.
    expect(codes({ search: 'pur' })).toEqual(['PUR-01', 'PUR-02', 'PUR-04', 'PUR-05'])
  })

  it('finds colors by name, whole or in part, in any case', () => {
    expect(codes({ search: 'sky blue' })).toEqual(['BLU-02'])
    expect(codes({ search: 'SkyBlue' })).toEqual(['BLU-02'])
    expect(codes({ search: 'candy' })).toEqual(['PNK-01'])
    // Every word must match the code or the name.
    expect(codes({ search: 'blue monday' })).toEqual(['BLU-04'])
    expect(codes({ search: 'blu monday' })).toEqual(['BLU-04'])
    // "blue" is in several names (unlocked ones first).
    expect(codes({ search: 'blue' })).toEqual(['BLU-02', 'BLU-01', 'BLU-03', 'BLU-04'])
  })

  it('finds nothing for a search that matches no code or name', () => {
    expect(codes({ search: 'zzz' })).toEqual([])
    expect(colorMatchesSearch(color('WHT-01'), 'sky')).toBe(false)
  })

  it('lists everything for an empty search', () => {
    expect(codes({ search: '  ' })).toHaveLength(CONFIG.colors.length)
    expect(normalizeSearch(' BLU-02 ')).toBe('blu02')
  })
})

describe('color book entries', () => {
  it('marks locked colors and lists them after the unlocked ones', () => {
    const entries = colorBookEntries(query())
    expect(entries.slice(0, 3).map((e) => [e.color.code, e.unlocked])).toEqual([
      ['WHT-01', true],
      ['BLU-02', true],
      ['YLW-02', true],
    ])
    expect(entries.slice(3).every((e) => !e.unlocked)).toBe(true)
    expect(entries.find((e) => e.color.code === 'RED-01')).toMatchObject({
      unlocked: false,
      unlockGroup: 'red',
    })
  })

  it('unlocks the three start colors on day 1', () => {
    const open = codes({ showLocked: false, unlockedColors: startingUnlocks(CONFIG).colors })
    expect(open).toHaveLength(3)
    for (const code of open) expect(colorByCode(code)?.unlockGroup).toBe('start')
  })

  it('can leave locked colors out', () => {
    expect(codes({ showLocked: false })).toEqual(['WHT-01', 'BLU-02', 'YLW-02'])
    // Everything unlocked: nothing is locked.
    const all = allUnlocks(CONFIG).colors
    expect(codes({ showLocked: false, unlockedColors: all })).toHaveLength(CONFIG.colors.length)
  })

  it('lists pinned colors first, in the order they were pinned', () => {
    const entries = colorBookEntries(query({ pins: ['YLW-02', 'RED-01', 'WHT-01'] }))
    expect(entries.slice(0, 4).map((e) => [e.color.code, e.pinned])).toEqual([
      ['YLW-02', true],
      ['RED-01', true],
      ['WHT-01', true],
      ['BLU-02', false],
    ])
    // A pinned locked color stays marked locked, even with locked colors left out.
    expect(codes({ pins: ['RED-01'], showLocked: false })).toEqual([
      'RED-01',
      'WHT-01',
      'BLU-02',
      'YLW-02',
    ])
    // Pins don't get past the search.
    expect(codes({ pins: ['RED-01'], search: 'sky' })).toEqual(['BLU-02'])
  })

  it('shows each recipe as ounces per ingredient, and its complexity', () => {
    const [entry] = colorBookEntries(query({ search: 'GRN-02' }))
    expect(entry.ounces).toEqual({ white: 100, yellow: 200, blue: 100, red: 0, black: 0 })
    expect(entry.complexity).toBe(3)
  })

  it('gives each recipe in parts too (7.1), which the book shows', () => {
    const [entry] = colorBookEntries(query({ search: 'YLW-02' }))
    expect(entry.parts).toEqual({ white: 3, yellow: 1, blue: 0, red: 0, black: 0 })
    expect(entry.ounces).toEqual({ white: 300, yellow: 100, blue: 0, red: 0, black: 0 })
  })

  it("prices colors with the chosen sheen using the sim's selling price", () => {
    const price = (code: string, sheen: ColorBookQuery['sheen']) =>
      colorBookEntries(query({ search: code, sheen }))[0].price
    // The Pricing spec's table.
    expect(price('WHT-01', 'matte')).toBe(20)
    expect(price('BLU-02', 'matte')).toBe(26)
    expect(price('PNK-01', 'semiGloss')).toBe(31)
    expect(price('GRN-02', 'satin')).toBe(43)
    expect(price('PUR-04', 'satin')).toBe(45)
    expect(price('PUR-05', 'highGloss')).toBe(56)
    for (const c of CONFIG.colors) {
      // 8.1: a full can of the color, base and all.
      expect(price(c.code, 'eggshell')).toBe(sellingPrice(paintTarget(c, 400), 'eggshell'))
      expect(price(c.code, 'eggshell')).toBe(colorPrice(c, 'eggshell'))
    }
  })

  it('gives every sheen premium from config', () => {
    expect(CONFIG.sheens.map((s) => [s.id, sheenPremium(s.id)])).toEqual([
      ['matte', 0],
      ['semiGloss', 5],
      ['eggshell', 4],
      ['satin', 7],
      ['highGloss', 12],
    ])
  })
})

describe('ingredients', () => {
  it('each have a distinct name, short id and symbol', () => {
    const distinct = (values: string[]) => new Set(values).size === values.length
    const { ingredients } = CONFIG
    expect(ingredients).toHaveLength(5)
    expect(distinct(ingredients.map((i) => i.name.toLowerCase()))).toBe(true)
    expect(distinct(ingredients.map((i) => i.shortId))).toBe(true)
    expect(distinct(ingredients.map((i) => i.symbol))).toBe(true)
    for (const i of ingredients) expect(i.name.trim()).not.toBe('')
  })
})
