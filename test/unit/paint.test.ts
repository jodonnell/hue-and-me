// @vitest-environment node
import {
  CONFIG,
  INGREDIENT_IDS,
  amountParts,
  canAmount,
  canStillBecome,
  closestColor,
  colorByCode,
  colorPrice,
  complexity,
  finishedCanContents,
  formatOunces,
  mixTotal,
  mixedBaseContents,
  mixAccuracy,
  materialCost,
  matchColor,
  matchMix,
  noOunces,
  offByText,
  orderAmounts,
  paintTarget,
  recipeForAmount,
  recipeOunces,
  recipeParts,
  recipeUnits,
  roundDollars,
  sameOunces,
  scoopsForSheen,
  sellingPrice,
  sellsAs,
  sheenForScoops,
  swatchColor,
  toOunces,
  tolerancesAt,
  totalOunces,
  totalParts,
  type CatalogColor,
  type IngredientId,
  type Mix,
  type Ounces,
  type SheenId,
} from '@/src/sim'

/**
 * The Mixing spec's catalog table: code, name, recipe (parts; a full 8 oz can holds twice as many
 * ounces), complexity, unlock group.
 */
const PHASE_4_TABLE: [string, string, Partial<Ounces>, number, string][] = [
  ['WHT-01', 'White', { white: 4 }, 1, 'start'],
  ['BLU-02', 'Sky Blue', { white: 3, blue: 1 }, 2, 'start'],
  ['YLW-02', 'Butter Up', { white: 3, yellow: 1 }, 2, 'start'],
  ['YLW-01', 'Sunny Side', { yellow: 4 }, 1, 'early'],
  ['BLU-01', 'True Blue', { blue: 4 }, 1, 'early'],
  ['BLU-03', 'Baby Blue', { white: 2, blue: 2 }, 2, 'early'],
  ['GRN-01', 'Green Light', { yellow: 2, blue: 2 }, 2, 'early'],
  ['GRN-02', 'Guac Talk', { white: 1, yellow: 2, blue: 1 }, 3, 'early'],
  ['GRN-03', 'Mint Condition', { white: 2, yellow: 1, blue: 1 }, 3, 'early'],
  ['RED-01', 'Red Alert', { red: 4 }, 1, 'red'],
  ['PNK-01', 'Cotton Candy', { white: 3, red: 1 }, 2, 'red'],
  ['ORG-01', 'Citrus Twist', { red: 2, yellow: 2 }, 2, 'red'],
  ['PUR-01', 'Grape Escape', { red: 2, blue: 2 }, 2, 'red'],
  ['ORG-02', 'Peach Fuzz', { white: 2, red: 1, yellow: 1 }, 3, 'red'],
  ['PUR-02', 'Lilac Attack', { white: 2, red: 1, blue: 1 }, 3, 'red'],
  ['CRL-01', 'Coral Chaos', { white: 1, red: 2, yellow: 1 }, 3, 'red'],
  ['GRY-01', 'Rain Check', { white: 3, black: 1 }, 2, 'black'],
  ['GRY-02', 'Storm Front', { white: 2, black: 2 }, 2, 'black'],
  ['BLK-01', 'Inkognito', { black: 4 }, 1, 'black'],
  ['BLU-04', 'Blue Monday', { blue: 3, black: 1 }, 2, 'black'],
  ['GRN-04', 'Moss Boss', { yellow: 2, blue: 1, black: 1 }, 3, 'black'],
  ['PUR-04', 'Plum Luck', { red: 2, blue: 1, black: 1 }, 3, 'black'],
  ['PUR-05', 'Drama Queen', { white: 1, red: 1, blue: 1, black: 1 }, 4, 'late'],
]

/**
 * The Pricing spec's example table: color code, sheen, sale, material cost, gross profit. 8.1: the
 * costs are a full can's: $3 can + a scoop of powder per $1 + 2 oz of resin + 4 oz of pigments.
 */
const PHASE_7_TABLE: [string, SheenId, number, number, number][] = [
  // $3 + $4 + $1 + 4 oz White $2.
  ['WHT-01', 'matte', 20, 10, 10],
  // $3 + $4 + $1 + 3 oz White $1.50 + 1 oz Blue $1 = $10.50 → $11.
  ['BLU-02', 'matte', 26, 11, 15],
  // $3 + $1 + $1 + 3 oz White $1.50 + 1 oz Red $1 = $7.50 → $8.
  ['PNK-01', 'semiGloss', 31, 8, 23],
  // $3 + $2 + $1 + 1 oz White $0.50 + 2 oz Yellow $2 + 1 oz Blue $1 = $9.50 → $10.
  ['GRN-02', 'satin', 43, 10, 33],
  // $3 + $2 + $1 + 2 oz Red $2 + 1 oz Blue $1 + 1 oz Black $1.50 = $10.50 → $11.
  ['PUR-04', 'satin', 45, 11, 34],
  // $3 + $0 + $1 + 1 oz White $0.50, Red $1, Blue $1, Black $1.50 = $8.
  ['PUR-05', 'highGloss', 56, 8, 48],
]

const oz = (partial: Partial<Ounces>) => toOunces(partial)

/** A recipe's parts as the ounces of pigments in a full 8 oz can (twice the parts). */
const fullCan = (parts: Partial<Ounces>) =>
  oz(Object.fromEntries(Object.entries(parts).map(([id, n]) => [id, n * 2])))

/** 8.1: pigments (ounces as people write them) on the right base for `amount` (default 8 oz). */
const onBase = (pigments: Partial<Ounces>, amount = 800): Mix => {
  const { water, resin } = amountParts(amount)
  return { ounces: oz(pigments), water, resin }
}

/** No paint and no base. */
const nothing = (): Mix => ({ ounces: noOunces(), water: 0, resin: 0 })

/** `mix` with some parts moved by whole hundredths of an ounce. */
const shifted = (
  mix: Readonly<Mix>,
  change: Partial<Record<IngredientId | 'water' | 'resin', number>>
): Mix => {
  const ounces = { ...mix.ounces }
  for (const id of INGREDIENT_IDS) ounces[id] += change[id] ?? 0
  return {
    ounces,
    water: mix.water + (change.water ?? 0),
    resin: mix.resin + (change.resin ?? 0),
  }
}

describe('the color catalog', () => {
  it('matches the Mixing spec: codes, names, recipes, complexity and unlock groups in order', () => {
    expect(
      CONFIG.colors.map((c) => [
        c.code,
        c.name,
        recipeOunces(c),
        complexity(recipeOunces(c)),
        c.unlockGroup,
      ])
    ).toEqual(
      PHASE_4_TABLE.map(([code, name, recipe, n, group]) => [code, name, fullCan(recipe), n, group])
    )
  })

  it('has unique codes, names and recipes, each filling exactly one can', () => {
    const codes = new Set(CONFIG.colors.map((c) => c.code))
    const names = new Set(CONFIG.colors.map((c) => c.name))
    expect(codes.size).toBe(CONFIG.colors.length)
    expect(names.size).toBe(CONFIG.colors.length)
    CONFIG.colors.forEach((a, i) => {
      expect(totalOunces(recipeOunces(a))).toBe(CONFIG.canSizeOunces * 100)
      expect(a.code).toMatch(/^[A-Z]{3}-\d{2}$/)
      CONFIG.colors.slice(i + 1).forEach((b) => {
        expect(sameOunces(recipeOunces(a), recipeOunces(b))).toBe(false)
      })
    })
  })

  it('never needs an ingredient that unlocks after the color', () => {
    const order = CONFIG.unlockGroups
    for (const color of CONFIG.colors) {
      for (const ingredient of CONFIG.ingredients) {
        if ((color.recipe[ingredient.id] ?? 0) === 0) continue
        expect(order.indexOf(ingredient.unlockGroup)).toBeLessThanOrEqual(
          order.indexOf(color.unlockGroup)
        )
      }
    }
  })

  it('finds colors by code', () => {
    expect(colorByCode('GRN-03')?.name).toBe('Mint Condition')
    expect(colorByCode('GRN-99')).toBeUndefined()
  })
})

describe('ingredients and sheens', () => {
  it('each have a distinct name, short id and symbol', () => {
    const { ingredients } = CONFIG
    expect(ingredients.map((i) => i.id)).toEqual(INGREDIENT_IDS)
    for (const key of ['name', 'shortId', 'symbol'] as const) {
      expect(new Set(ingredients.map((i) => i[key])).size).toBe(ingredients.length)
    }
    expect(ingredients.map((i) => i.name)).toEqual(['White', 'Yellow', 'Blue', 'Red', 'Black'])
  })

  it("have the Pricing spec's premiums, and (8.1) their scoops of matting powder", () => {
    expect(CONFIG.sheens.map((s) => [s.name, s.pricePremium, s.scoops])).toEqual([
      ['Matte', 0, 4],
      ['Semi-Gloss', 5, 1],
      ['Eggshell', 4, 3],
      ['Satin', 7, 2],
      ['High-Gloss', 12, 0],
    ])
  })
})

describe('matching paint to the catalog', () => {
  it('matches every catalog recipe exactly, on its base', () => {
    for (const color of CONFIG.colors) {
      expect(matchMix(paintTarget(color, 800))).toEqual({
        kind: 'color',
        color,
        accuracy: 'perfect',
        amount: 800,
      })
      expect(matchColor(paintTarget(color, 800))).toBe(color)
    }
  })

  it('calls paint far from every recipe a custom mix', () => {
    expect(matchMix(onBase({ white: 2, red: 2 }))).toEqual({ kind: 'custom' })
    expect(matchMix(onBase({ yellow: 1, blue: 1, red: 1, black: 1 }))).toEqual({
      kind: 'custom',
    })
    expect(matchColor(onBase({ white: 1, blue: 3 }))).toBeUndefined()
  })

  it('lists the colors a partly filled can can still become', () => {
    // 7.2: a full base and 2.5 oz of White (6.5 oz) sells as 6 oz of White (each part within
    // the tolerance at 6 oz), and shows as that (the nearest amount).
    expect(matchMix(onBase({ white: 2.5 }))).toMatchObject({
      kind: 'color',
      color: { code: 'WHT-01' },
      amount: 600,
    })
    // As a full can it's on its way to every color with at least half White.
    expect(canStillBecome(onBase({ white: 2.5 }), CONFIG, 800).map((c) => c.code)).toEqual(
      CONFIG.colors.filter((c) => (c.recipe.white ?? 0) >= 2).map((c) => c.code)
    )
    expect(matchMix(onBase({ white: 1, red: 1, black: 1 }))).toMatchObject({
      kind: 'partial',
      candidates: [{ code: 'PUR-05' }],
    })
    // Already off every recipe: it can only end up a custom mix.
    expect(matchMix(onBase({ yellow: 1, black: 2 }))).toEqual({ kind: 'custom' })
    expect(canStillBecome(onBase({ yellow: 1, black: 2 }))).toEqual([])
    expect(matchColor(onBase({ white: 1.6 }))).toBeUndefined()
  })

  it('knows an empty can', () => {
    expect(matchMix(nothing())).toEqual({ kind: 'empty' })
  })

  it('never matches an overfilled or malformed mix', () => {
    // The base takes 4 oz of the can's 10.
    expect(matchMix(onBase({ white: 6.01 }))).toEqual({ kind: 'invalid' })
    expect(matchMix(onBase({ white: 4, blue: 3 }))).toEqual({ kind: 'invalid' })
    expect(matchMix({ ...nothing(), ounces: { ...noOunces(), white: 300.5 } })).toEqual({
      kind: 'invalid',
    })
    expect(matchMix({ ...onBase({ white: 4 }), water: 200.5 })).toEqual({ kind: 'invalid' })
    expect(matchMix({ ...onBase({ white: 4 }), resin: -1 })).toEqual({ kind: 'invalid' })
    expect(matchMix(onBase({ white: 6, blue: -2 }))).toEqual({ kind: 'invalid' })
    expect(matchMix(onBase({ white: Number.NaN }))).toEqual({ kind: 'invalid' })
    expect(sellingPrice(onBase({ white: 6.01 }), 'matte')).toBeNull()
    // A full can (10 oz) is a mix like any other: here too much White to sell as White.
    expect(matchMix(onBase({ white: 6 }))).toEqual({ kind: 'custom' })
  })
})

describe('mix accuracy (5.4)', () => {
  const skyBlue = colorByCode('BLU-02')!
  const sky = paintTarget(skyBlue, 800)
  const { perfect, sale } = tolerancesAt(800)

  it('is perfect within the perfect tolerance of every part, good within the sale one, else off', () => {
    // 8.1: ±0.25 oz and ±0.75 oz at a full can (in whole hundredths).
    expect({ perfect, sale }).toEqual({
      perfect: toOunces({ white: CONFIG.mixing.perfectToleranceOunces }).white,
      sale: toOunces({ white: CONFIG.mixing.saleToleranceOunces }).white,
    })
    // At a full can (7.2: the amount given, whatever the total).
    const band = (change: Parameters<typeof shifted>[1]) =>
      mixAccuracy(shifted(sky, change), skyBlue, CONFIG, 800)
    expect(band({})).toBe('perfect')
    expect(band({ white: perfect })).toBe('perfect')
    expect(band({ white: -perfect, blue: perfect })).toBe('perfect')
    expect(band({ white: perfect + 1 })).toBe('good')
    expect(band({ blue: -sale })).toBe('good')
    expect(band({ white: sale, blue: sale })).toBe('good')
    expect(band({ white: sale + 1 })).toBe('off')
    expect(band({ blue: -sale - 1 })).toBe('off')
    // The base's water and resin count like any pigment (8.1).
    expect(band({ water: perfect, resin: -perfect })).toBe('perfect')
    expect(band({ resin: perfect + 1 })).toBe('good')
    expect(band({ water: -sale })).toBe('good')
    expect(band({ water: sale + 1 })).toBe('off')
    expect(band({ resin: -sale - 1 })).toBe('off')
    // Any ingredient not in the recipe counts too.
    expect(band({ yellow: sale })).toBe('good')
    expect(band({ yellow: sale + 1 })).toBe('off')
  })

  it('sells as a color within the sale tolerance, and says how well', () => {
    expect(matchMix(onBase({ white: 3.1, blue: 0.9 }))).toEqual({
      kind: 'color',
      color: skyBlue,
      accuracy: 'perfect',
      amount: 800,
    })
    expect(matchMix(onBase({ white: 3.6, blue: 1 }))).toEqual({
      kind: 'color',
      color: skyBlue,
      accuracy: 'good',
      amount: 800,
    })
    // Too far off: no color, and nothing more poured can fix it.
    expect(matchMix(onBase({ white: 3.8, blue: 1 }))).toEqual({ kind: 'custom' })
    expect(sellsAs(onBase({ white: 3.8, blue: 1 }), skyBlue)).toBe(false)
    // Prices go by the color it sells as.
    expect(sellingPrice(onBase({ white: 3.6, blue: 1 }), 'matte')).toBe(26)
  })

  it('matches the closest catalog color within tolerance', () => {
    const white = colorByCode('WHT-01')!
    // 3.4 White + 0.6 Blue is within 0.75 oz of both White and Sky Blue, but nearer Sky Blue.
    const mix = onBase({ white: 3.4, blue: 0.6 })
    expect(mixAccuracy(mix, white)).toBe('good')
    expect(closestColor(mix)).toBe(skyBlue)
    expect(matchColor(mix)).toBe(skyBlue)
    expect(sellsAs(mix, skyBlue)).toBe(true)
    expect(sellsAs(mix, white)).toBe(false)
    // Halfway between: it counts for either order (a tie favors the item), and shows as the
    // first in the book.
    const halfway = onBase({ white: 3.5, blue: 0.5 })
    expect(sellsAs(halfway, skyBlue)).toBe(true)
    expect(sellsAs(halfway, white)).toBe(true)
    expect(matchColor(halfway)).toBe(white)
  })

  it('ignores a color nearer overall that the mix is out of tolerance of', () => {
    const moss = colorByCode('GRN-04')!
    const sunny = colorByCode('YLW-01')!
    // On a full base, Yellow 2.62, Blue 0.32, Black 0.26: nearer Sunny Side in total (1.96 oz
    // off, but Yellow 1.38 oz short) than Moss Boss (2.04 oz off, every part within 0.75 oz).
    // With only full cans on order (7.2: else the closest color is read at 6 oz, nearest 7.2 oz).
    const full = { ...CONFIG, orderAmountsOunces: [8] }
    const mix = onBase({ yellow: 2.62, blue: 0.32, black: 0.26 })
    expect(closestColor(mix, full)).toBe(sunny)
    expect(mixAccuracy(mix, sunny, full)).toBe('off')
    expect(mixAccuracy(mix, moss, full)).toBe('good')
    expect(sellsAs(mix, moss, full)).toBe(true)
    expect(matchMix(mix, full)).toEqual({
      kind: 'color',
      color: moss,
      accuracy: 'good',
      amount: 800,
    })
  })

  it('shows ounces to a tenth', () => {
    expect([0, 1, 4, 10, 15, 100, 249, 250, 310, 500].map(formatOunces)).toEqual([
      '0',
      '0.1',
      '0.1',
      '0.1',
      '0.2',
      '1',
      '2.5',
      '2.5',
      '3.1',
      '5',
    ])
  })

  it('counts complexity as the number of ingredients used', () => {
    expect(complexity(noOunces())).toBe(0)
    expect(complexity(oz({ black: 4 }))).toBe(1)
    expect(complexity(oz({ white: 1, red: 1, blue: 1, black: 1 }))).toBe(4)
  })
})

describe('prices and costs', () => {
  it.each(PHASE_7_TABLE)('%s %s sells for $%i and costs $%i', (code, sheen, sale, cost, profit) => {
    const can = finishedCanContents(code, sheen)
    expect(sellingPrice(can, sheen)).toBe(sale)
    expect(materialCost(can)).toBe(cost)
    expect(can.cost).toBe(cost)
    expect(sale - cost).toBe(profit)
  })

  it('prices every catalog color and sheen in whole dollars', () => {
    for (const color of CONFIG.colors) {
      for (const sheen of CONFIG.sheens) {
        const can = finishedCanContents(color.code, sheen.id)
        const price = sellingPrice(can, sheen.id)
        expect(Number.isInteger(price)).toBe(true)
        expect(price).toBeGreaterThan(materialCost(can))
      }
    }
  })

  it('prices a can by its amount: $8 a can plus the rest by the ounce, rounded once (7.3)', () => {
    const at = (code: string, sheen: SheenId, ounces: number, config = CONFIG) =>
      colorPrice(colorByCode(code)!, sheen, config, ounces * 100)
    expect(CONFIG.pricing.canBasePrice).toBe(8)
    // [color, sheen, 2 oz, 4 oz, 6 oz, 8 oz]: $8 + (full − $8) × amount ÷ 8.
    const table: [string, SheenId, number, number, number, number][] = [
      // $20: 8 + 3, 6, 9.
      ['WHT-01', 'matte', 11, 14, 17, 20],
      // $26: 12.50 → 13, 17, 21.50 → 22, half up.
      ['BLU-02', 'matte', 13, 17, 22, 26],
      // $31: 13.75 → 14, 19.50 → 20, 25.25 → 25.
      ['PNK-01', 'semiGloss', 14, 20, 25, 31],
      // $45: 17.25 → 17, 26.50 → 27, 35.75 → 36.
      ['PUR-04', 'satin', 17, 27, 36, 45],
    ]
    for (const [code, sheen, ...prices] of table) {
      expect(
        [2, 4, 6, 8].map((q) => at(code, sheen, q)),
        code
      ).toEqual(prices)
      // A full can is the price as before (the default amount).
      expect(colorPrice(colorByCode(code)!, sheen)).toBe(prices[3])
    }
    // Every amount an order may ask for: whole dollars, never more for less paint, and a full
    // can at exactly its full-can price.
    for (const color of CONFIG.colors) {
      for (const sheen of CONFIG.sheens) {
        const prices = orderAmounts().map((a) => colorPrice(color, sheen.id, CONFIG, a))
        for (const price of prices) expect(Number.isInteger(price)).toBe(true)
        expect([...prices].sort((a, b) => a - b)).toEqual(prices)
        expect(prices.at(-1)).toBe(sellingPrice(paintTarget(color, 800), sheen.id))
      }
    }
    // Rounded once, from the unrounded full price: $8 + $12.50 × 6/8 = $17.375 → $17, not the
    // rounded $21's $8 + $13 × 6/8 = $17.75 → $18.
    const fractional = { ...CONFIG, pricing: { ...CONFIG.pricing, basePrice: 20.5 } }
    expect(at('WHT-01', 'matte', 6, fractional)).toBe(17)
    // With no fixed part, purely by the ounce; a full price under the fixed part isn't scaled.
    const byOunce = { ...CONFIG, pricing: { ...CONFIG.pricing, canBasePrice: 0 } }
    expect([2, 4, 6, 8].map((q) => at('BLU-02', 'matte', q, byOunce))).toEqual([7, 13, 20, 26])
    const cheap = { ...CONFIG, pricing: { ...CONFIG.pricing, basePrice: 1 } }
    expect(at('WHT-01', 'matte', 2, cheap)).toBe(at('WHT-01', 'matte', 8, cheap))
  })

  it('sells every color and sheen at every order amount for more than it costs to make (7.3)', () => {
    // The can and the sheen's scoops cost the same for any amount; resin and pigments go by the
    // ounce.
    let checked = 0
    for (const color of CONFIG.colors) {
      for (const sheen of CONFIG.sheens) {
        for (const amount of orderAmounts()) {
          const price = colorPrice(color, sheen.id, CONFIG, amount)
          const cost = materialCost(finishedCanContents(color.code, sheen.id, CONFIG, amount))
          expect(price, `${color.code} ${sheen.id} ${amount / 100} oz`).toBeGreaterThan(cost)
          checked++
        }
      }
    }
    expect(checked).toBe(CONFIG.colors.length * CONFIG.sheens.length * 4)
    // 2 oz of White Matte: $11 against $3 can + 4 scoops $4 + 0.5 oz resin $0.25 + 1 oz White
    // $0.50 = $7.75 → $8 (purely by the ounce it'd sell for $5).
    expect(colorPrice(colorByCode('WHT-01')!, 'matte', CONFIG, 200)).toBe(11)
    expect(materialCost(finishedCanContents('WHT-01', 'matte', CONFIG, 200))).toBe(8)
  })

  it("doesn't price custom mixes or unfinished paint", () => {
    expect(sellingPrice(onBase({ white: 2, red: 2 }), 'matte')).toBeNull()
    expect(sellingPrice(onBase({ white: 1.6 }), 'matte')).toBeNull()
    expect(sellingPrice(nothing(), 'matte')).toBeNull()
  })

  it('costs any contents: the can, resin by the ounce, powder by the scoop, pigments by the ounce', () => {
    expect(materialCost({ ounces: noOunces(), resin: 0, scoops: 0 })).toBe(3)
    expect(materialCost({ ounces: noOunces(), resin: 0, scoops: 4 })).toBe(3 + 4)
    expect(materialCost({ ounces: noOunces(), resin: 200, scoops: 0 })).toBe(3 + 1)
    expect(materialCost({ ounces: oz({ white: 2, red: 2 }), resin: 200, scoops: 4 })).toBe(
      3 + 4 + 1 + 1 + 2
    )
    expect(materialCost({ ounces: oz({ black: 2 }), resin: 0, scoops: 0 })).toBe(6)
    // Water is free: a mixed base costs the can, its resin and its scoops.
    expect(mixedBaseContents('matte').cost).toBe(3 + 1 + 4)
  })

  it('rounds dollars half up', () => {
    expect(roundDollars(2.5)).toBe(3)
    expect(roundDollars(2.49)).toBe(2)
    expect(roundDollars(7)).toBe(7)
  })

  it('rounds a fractional formula once, at the end', () => {
    const config = {
      ...CONFIG,
      pricing: { ...CONFIG.pricing, basePrice: 20.25, canCost: 2.25 },
      sheens: CONFIG.sheens.map((s) => (s.id === 'matte' ? { ...s, pricePremium: 0.25 } : s)),
    }
    expect(sellingPrice(onBase({ white: 4 }), 'matte', config)).toBe(21) // 20.5 → 21
    // $2.25 + 4 scoops $4 + 2 oz resin $1 + 4 oz White $2 = $9.25 → $9.
    expect(materialCost({ ounces: oz({ white: 4 }), resin: 200, scoops: 4 }, config)).toBe(9)
  })
})

describe('display swatches', () => {
  const channels = (rgb: number) => [(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff]

  it('show nothing for an empty can', () => {
    expect(swatchColor(noOunces())).toBeNull()
  })

  it('show a pure ingredient as itself', () => {
    for (const ingredient of CONFIG.ingredients) {
      const swatch = swatchColor(oz({ [ingredient.id]: 4 }))!
      channels(swatch).forEach((c, i) => {
        expect(Math.abs(c - channels(ingredient.swatch)[i])).toBeLessThanOrEqual(1)
      })
    }
  })

  it('mix like paint: Yellow and Blue make green, White lightens', () => {
    const [r, g, b] = channels(swatchColor(oz({ yellow: 2, blue: 2 }))!)
    expect(g).toBeGreaterThan(r)
    expect(g).toBeGreaterThan(b)
    const light = channels(swatchColor(oz({ white: 3, blue: 1 }))!)
    const mid = channels(swatchColor(oz({ white: 2, blue: 2 }))!)
    expect(light[0] + light[1] + light[2]).toBeGreaterThan(mid[0] + mid[1] + mid[2])
  })

  it('give every catalog color a different swatch', () => {
    const swatches = new Set(CONFIG.colors.map((c) => swatchColor(recipeOunces(c))))
    expect(swatches.size).toBe(CONFIG.colors.length)
  })
})

describe('recipes in parts (7.1)', () => {
  const custom = (recipe: CatalogColor['recipe']): CatalogColor => ({
    code: 'TST-01',
    name: 'Test',
    recipe,
    unlockGroup: 'start',
  })

  it('keeps every recipe in config as parts: ounces in the 4 oz of pigments on a full base, twice them in a full can', () => {
    for (const [code, , parts] of PHASE_4_TABLE) {
      const color = colorByCode(code)!
      // A full 8 oz can's 4 oz of pigments is the parts in ounces; 8 oz of them is twice that.
      expect(color.recipe).toEqual(parts)
      expect(totalParts(color)).toBe(4)
      expect(recipeForAmount(color, amountParts(800).pigments)).toEqual(toOunces(parts))
      expect(recipeOunces(color)).toEqual(fullCan(parts))
    }
    expect(recipeUnits()).toBe(800)
  })

  it('scales each ingredient to parts / total parts × the amount', () => {
    const butterUp = colorByCode('YLW-02')!
    expect(recipeParts(butterUp)).toEqual({ white: 3, yellow: 1, blue: 0, red: 0, black: 0 })
    expect(recipeForAmount(butterUp, 200)).toEqual(toOunces({ white: 1.5, yellow: 0.5 }))
    expect(recipeForAmount(butterUp, 100)).toEqual(toOunces({ white: 0.75, yellow: 0.25 }))
    const guac = colorByCode('GRN-02')!
    expect(recipeForAmount(guac, 300)).toEqual(toOunces({ white: 0.75, yellow: 1.5, blue: 0.75 }))
    expect(recipeForAmount(guac, 0)).toEqual(noOunces())
  })

  it('always adds up to exactly the amount, the leftover hundredths to the largest shares', () => {
    // 1 oz in thirds: 33.3 each, so one gets the spare hundredth (ingredient order breaks the tie).
    expect(recipeForAmount(custom({ white: 1, yellow: 1, blue: 1 }), 100)).toEqual({
      ...noOunces(),
      white: 34,
      yellow: 33,
      blue: 33,
    })
    // 2 parts to 1 at 1 oz: 66.7 and 33.3, the larger fraction rounds up.
    expect(recipeForAmount(custom({ white: 2, black: 1 }), 100)).toEqual({
      ...noOunces(),
      white: 67,
      black: 33,
    })
    for (const color of CONFIG.colors) {
      for (const amount of [1, 33, 100, 250, 399, 400, 500]) {
        expect(totalOunces(recipeForAmount(color, amount))).toBe(amount)
      }
    }
    // No parts at all: nothing.
    expect(recipeForAmount(custom({}), 400)).toEqual(noOunces())
  })

  it('reads the full can from config: a bigger can scales every rule with it', () => {
    const big = {
      ...CONFIG,
      canSizeOunces: 16,
      orderAmountsOunces: [16],
      mixing: { ...CONFIG.mixing, canCapacityOunces: 20 },
    }
    const sky = colorByCode('BLU-02')!
    expect(recipeOunces(sky, big)).toEqual(toOunces({ white: 12, blue: 4 }))
    // 8.1: a 16 oz can is 4 oz each of water and resin and 8 oz of pigments.
    expect(paintTarget(sky, 1600, big)).toEqual({
      ounces: toOunces({ white: 6, blue: 2 }),
      water: 400,
      resin: 400,
    })
    expect(matchColor(paintTarget(sky, 1600, big), big)).toBe(sky)
    expect(matchColor(paintTarget(sky, 800), big)).toBeUndefined()
  })
})

describe('8.1 bases', () => {
  const sheenScoops: [SheenId, number][] = [
    ['highGloss', 0],
    ['semiGloss', 1],
    ['satin', 2],
    ['eggshell', 3],
    ['matte', 4],
  ]

  it.each(sheenScoops)('makes %s from %i scoops of powder, in a can of any size', (sheen, n) => {
    expect(scoopsForSheen(sheen)).toBe(n)
    expect(sheenForScoops(n)).toBe(sheen)
    for (const amount of orderAmounts()) {
      const base = mixedBaseContents(sheen, CONFIG, amount)
      expect(base.scoops).toBe(n)
      expect(sheenForScoops(base.scoops)).toBe(sheen)
      expect(finishedCanContents('BLU-02', sheen, CONFIG, amount).scoops).toBe(n)
    }
  })

  it('makes no sheen from a count of scoops no sheen takes', () => {
    for (const n of [5, 6, -1, 1.5, Number.NaN]) expect(sheenForScoops(n)).toBeNull()
  })

  it('keeps every catalog color apart at every amount, and never sells one missing a part (8.5)', () => {
    for (const amount of orderAmounts()) {
      for (const color of CONFIG.colors) {
        const target = paintTarget(color, amount)
        // A color's exact recipe sells as itself and as no other color.
        for (const other of CONFIG.colors) {
          const label = `${color.code} as ${other.code} at ${amount}`
          expect(sellsAs(target, other, CONFIG, amount), label).toBe(other === color)
        }
        // Leaving out any one ingredient (water, resin or a pigment) never sells as the color.
        expect(sellsAs({ ...target, water: 0 }, color, CONFIG, amount)).toBe(false)
        expect(sellsAs({ ...target, resin: 0 }, color, CONFIG, amount)).toBe(false)
        for (const id of INGREDIENT_IDS) {
          if (target.ounces[id] === 0) continue
          const missing = { ...target, ounces: { ...target.ounces, [id]: 0 } }
          expect(sellsAs(missing, color, CONFIG, amount), `${color.code} without ${id}`).toBe(false)
        }
      }
    }
  })

  const butterUp = colorByCode('YLW-02')!

  describe.each(orderAmounts())('at %i hundredths of an ounce', (amount) => {
    const target = paintTarget(butterUp, amount)
    const parts = amountParts(amount)
    const { perfect, sale } = tolerancesAt(amount)
    const isButterUp = (mix: Mix) => sellsAs(mix, butterUp, CONFIG, amount)
    // Not shown as Butter Up at this amount (7.2: it may still be within the tolerances of a
    // neighbouring amount, whose base is only a quarter of 2 oz away).
    const shownAsButterUp = (mix: Mix) => {
      const match = matchMix(mix)
      return match.kind === 'color' && match.color === butterUp && match.amount === amount
    }

    it('is a quarter water, a quarter resin and the recipe scaled to the other half', () => {
      expect(parts.water + parts.resin + parts.pigments).toBe(amount)
      expect(target).toEqual({
        ounces: recipeForAmount(butterUp, parts.pigments),
        water: parts.water,
        resin: parts.resin,
      })
      expect(mixTotal(target)).toBe(amount)
    })

    it('calls exactly the right base and pigments the color, perfect', () => {
      expect(matchMix(target)).toEqual({
        kind: 'color',
        color: butterUp,
        accuracy: 'perfect',
        amount,
      })
      expect(isButterUp(target)).toBe(true)
      expect(offByText(target, butterUp.code, CONFIG, amount)).toBe('')
    })

    it('refuses a base off by more than the sale tolerance, naming the part', () => {
      for (const off of [sale + 1, -sale - 1]) {
        const resin = shifted(target, { resin: off })
        expect(isButterUp(resin)).toBe(false)
        expect(mixAccuracy(resin, butterUp, CONFIG, amount)).toBe('off')
        expect(shownAsButterUp(resin)).toBe(false)
        expect(offByText(resin, butterUp.code, CONFIG, amount)).toBe(
          `Resin ${formatOunces(target.resin + off)} oz (needs ${formatOunces(target.resin)})`
        )
        const water = shifted(target, { water: off })
        expect(isButterUp(water)).toBe(false)
        expect(shownAsButterUp(water)).toBe(false)
        expect(offByText(water, butterUp.code, CONFIG, amount)).toBe(
          `Water ${formatOunces(target.water + off)} oz (needs ${formatOunces(target.water)})`
        )
      }
      // Both off: water first, then resin.
      const both = shifted(target, { water: sale + 1, resin: sale + 1 })
      expect(offByText(both, butterUp.code, CONFIG, amount)).toMatch(/^Water .*, Resin .*\)$/)
    })

    it('refuses pigments off by more than the sale tolerance on the right base', () => {
      for (const change of [{ white: sale + 1 }, { white: -sale - 1 }, { blue: sale + 1 }]) {
        const mix = shifted(target, change)
        expect(isButterUp(mix)).toBe(false)
        expect(shownAsButterUp(mix)).toBe(false)
      }
    })

    it('sells a base and pigments both within the tolerances, perfect only within the perfect one', () => {
      const close = shifted(target, { water: perfect, resin: -perfect, white: perfect })
      expect(mixAccuracy(close, butterUp, CONFIG, amount)).toBe('perfect')
      expect(isButterUp(close)).toBe(true)
      expect(shownAsButterUp(close)).toBe(true)
      const fair = shifted(target, { water: sale, resin: -sale, white: -sale, yellow: sale })
      expect(mixAccuracy(fair, butterUp, CONFIG, amount)).toBe('good')
      expect(isButterUp(fair)).toBe(true)
      expect(shownAsButterUp(fair)).toBe(true)
      expect(offByText(fair, butterUp.code, CONFIG, amount)).toBe('')
    })

    it("doesn't count the powder's scoops in the amount", () => {
      for (const sheen of CONFIG.sheens) {
        const can = finishedCanContents(butterUp.code, sheen.id, CONFIG, amount)
        expect(can.scoops).toBe(sheen.scoops)
        expect(mixTotal(can)).toBe(amount)
        expect(canAmount(can)).toBe(amount)
        expect(matchMix(can)).toEqual({
          kind: 'color',
          color: butterUp,
          accuracy: 'perfect',
          amount,
        })
      }
    })
  })
})
