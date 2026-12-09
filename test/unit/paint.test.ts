import {
  CONFIG,
  INGREDIENT_IDS,
  canStillBecome,
  closestColor,
  colorByCode,
  colorPrice,
  complexity,
  formatOunces,
  mixAccuracy,
  materialCost,
  matchColor,
  matchMix,
  noOunces,
  orderAmounts,
  recipeForAmount,
  recipeOunces,
  recipeParts,
  recipeUnits,
  roundDollars,
  sameOunces,
  sellingPrice,
  sellsAs,
  swatchColor,
  toOunces,
  totalOunces,
  totalParts,
  type CatalogColor,
  type Ounces,
  type SheenId,
} from '@/src/sim'

/** The Mixing spec's catalog table: code, name, recipe (oz), complexity, unlock group. */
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

/** The Pricing spec's example table: color code, sheen, sale, material cost, gross profit. */
const PHASE_7_TABLE: [string, SheenId, number, number, number][] = [
  ['WHT-01', 'matte', 20, 9, 11],
  ['BLU-02', 'matte', 26, 10, 16],
  ['PNK-01', 'semiGloss', 31, 11, 20],
  ['GRN-02', 'satin', 43, 14, 29],
  ['PUR-04', 'satin', 45, 16, 29],
  ['PUR-05', 'highGloss', 56, 17, 39],
]

const oz = (partial: Partial<Ounces>) => toOunces(partial)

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
      PHASE_4_TABLE.map(([code, name, recipe, n, group]) => [code, name, oz(recipe), n, group])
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

  it("have the Pricing spec's premiums and costs", () => {
    expect(CONFIG.sheens.map((s) => [s.name, s.pricePremium, s.materialCost])).toEqual([
      ['Matte', 0, 2],
      ['Semi-Gloss', 5, 3],
      ['Eggshell', 4, 3],
      ['Satin', 7, 4],
      ['High-Gloss', 12, 6],
    ])
  })
})

describe('matching ounces to the catalog', () => {
  it('matches every catalog recipe exactly', () => {
    for (const color of CONFIG.colors) {
      expect(matchMix(recipeOunces(color))).toEqual({
        kind: 'color',
        color,
        accuracy: 'perfect',
        amount: 400,
      })
      expect(matchColor(recipeOunces(color))).toBe(color)
    }
  })

  it('calls paint far from every recipe a custom mix', () => {
    expect(matchMix(oz({ white: 2, red: 2 }))).toEqual({ kind: 'custom' })
    expect(matchMix(oz({ yellow: 1, blue: 1, red: 1, black: 1 }))).toEqual({ kind: 'custom' })
    expect(matchColor(oz({ white: 1, blue: 3 }))).toBeUndefined()
  })

  it('lists the colors a partly filled can can still become', () => {
    // 7.2: 2.5 oz of White sells as 3 oz of White, and shows as that (the nearest amount).
    expect(matchMix(oz({ white: 2.5 }))).toMatchObject({ kind: 'color', amount: 300 })
    // As a full can it's on its way to these.
    expect(canStillBecome(oz({ white: 2.5 }), CONFIG, 400).map((c) => c.code)).toEqual(
      CONFIG.colors
        .filter((c) => (c.recipe.white ?? 0) >= 2 && (c.recipe.white ?? 0) <= 3)
        .concat(CONFIG.colors.filter((c) => c.recipe.white === 4))
        .sort((a, b) => CONFIG.colors.indexOf(a) - CONFIG.colors.indexOf(b))
        .map((c) => c.code)
    )
    expect(matchMix(oz({ white: 1, red: 1, black: 1 }))).toMatchObject({
      kind: 'partial',
      candidates: [{ code: 'PUR-05' }],
    })
    // Already off every recipe: it can only end up a custom mix.
    expect(matchMix(oz({ yellow: 1, black: 2 }))).toEqual({ kind: 'custom' })
    expect(canStillBecome(oz({ yellow: 1, black: 2 }))).toEqual([])
    expect(matchColor(oz({ white: 1.6 }))).toBeUndefined()
  })

  it('knows an empty can', () => {
    expect(matchMix(noOunces())).toEqual({ kind: 'empty' })
  })

  it('never matches an overfilled or malformed mix', () => {
    expect(matchMix(oz({ white: 5.01 }))).toEqual({ kind: 'invalid' })
    expect(matchMix(oz({ white: 4, blue: 1.5 }))).toEqual({ kind: 'invalid' })
    expect(matchMix({ ...noOunces(), white: 150.5 })).toEqual({ kind: 'invalid' })
    expect(matchMix(oz({ white: 5, blue: -1 }))).toEqual({ kind: 'invalid' })
    expect(matchMix(oz({ white: Number.NaN }))).toEqual({ kind: 'invalid' })
    expect(sellingPrice(oz({ white: 5.01 }), 'matte')).toBeNull()
    // A full can (5 oz) is a mix like any other: here too much White to sell as White.
    expect(matchMix(oz({ white: 5 }))).toEqual({ kind: 'custom' })
  })
})

describe('mix accuracy (5.4)', () => {
  const skyBlue = colorByCode('BLU-02')!

  it('is perfect within ±0.25 oz of every ingredient, good within ±0.75, else off', () => {
    // At a full can (7.2: the amount given, whatever the total).
    const band = (white: number, blue: number) =>
      mixAccuracy(oz({ white, blue }), skyBlue, CONFIG, 400)
    expect(band(3, 1)).toBe('perfect')
    expect(band(3.25, 1)).toBe('perfect')
    expect(band(2.75, 1.25)).toBe('perfect')
    expect(band(3.26, 1)).toBe('good')
    expect(band(3, 0.25)).toBe('good')
    expect(band(3.75, 1.75)).toBe('good')
    expect(band(3.76, 1)).toBe('off')
    expect(band(3, 0.24)).toBe('off')
    // Any ingredient not in the recipe counts too.
    expect(mixAccuracy(oz({ white: 3, blue: 1, yellow: 0.3 }), skyBlue)).toBe('good')
    expect(mixAccuracy(oz({ white: 3, blue: 1, yellow: 0.8 }), skyBlue)).toBe('off')
  })

  it('sells as a color within the sale tolerance, and says how well', () => {
    expect(matchMix(oz({ white: 3.1, blue: 0.9 }))).toEqual({
      kind: 'color',
      color: skyBlue,
      accuracy: 'perfect',
      amount: 400,
    })
    expect(matchMix(oz({ white: 3.6, blue: 1 }))).toEqual({
      kind: 'color',
      color: skyBlue,
      accuracy: 'good',
      amount: 400,
    })
    // Too far off: no color, and nothing more poured can fix it.
    expect(matchMix(oz({ white: 3.8, blue: 1 }))).toEqual({ kind: 'custom' })
    expect(sellsAs(oz({ white: 3.8, blue: 1 }), skyBlue)).toBe(false)
    // Prices go by the color it sells as.
    expect(sellingPrice(oz({ white: 3.6, blue: 1 }), 'matte')).toBe(26)
  })

  it('matches the closest catalog color within tolerance', () => {
    const white = colorByCode('WHT-01')!
    // 3.4 White + 0.6 Blue is within 0.75 oz of both White and Sky Blue, but nearer Sky Blue.
    const mix = oz({ white: 3.4, blue: 0.6 })
    expect(mixAccuracy(mix, white)).toBe('good')
    expect(closestColor(mix)).toBe(skyBlue)
    expect(matchColor(mix)).toBe(skyBlue)
    expect(sellsAs(mix, skyBlue)).toBe(true)
    expect(sellsAs(mix, white)).toBe(false)
    // Halfway between: it counts for either order (a tie favors the item), and shows as the
    // first in the book.
    const halfway = oz({ white: 3.5, blue: 0.5 })
    expect(sellsAs(halfway, skyBlue)).toBe(true)
    expect(sellsAs(halfway, white)).toBe(true)
    expect(matchColor(halfway)).toBe(white)
  })

  it('ignores a color nearer overall that the mix is out of tolerance of', () => {
    const moss = colorByCode('GRN-04')!
    const sunny = colorByCode('YLW-01')!
    // Yellow 2.62, Blue 0.31, Black 0.27: nearer Sunny Side in total (1.96 oz off, but Yellow
    // 1.38 oz short) than Moss Boss (2.04 oz off, every ingredient within 0.75 oz).
    // With only full cans on order (7.2: else the closest color is read at 3 oz, nearest 3.2 oz).
    const full = { ...CONFIG, orderAmountsOunces: [4] }
    const mix = oz({ yellow: 2.62, blue: 0.31, black: 0.27 })
    expect(closestColor(mix, full)).toBe(sunny)
    expect(mixAccuracy(mix, sunny, full)).toBe('off')
    expect(mixAccuracy(mix, moss, full)).toBe('good')
    expect(sellsAs(mix, moss, full)).toBe(true)
    expect(matchMix(mix, full)).toEqual({
      kind: 'color',
      color: moss,
      accuracy: 'good',
      amount: 400,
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
    const ounces = recipeOunces(colorByCode(code)!)
    expect(sellingPrice(ounces, sheen)).toBe(sale)
    expect(materialCost(ounces, sheen)).toBe(cost)
    expect(sale - cost).toBe(profit)
  })

  it('prices every catalog color and sheen in whole dollars', () => {
    for (const color of CONFIG.colors) {
      for (const sheen of CONFIG.sheens) {
        const price = sellingPrice(recipeOunces(color), sheen.id)
        expect(Number.isInteger(price)).toBe(true)
        expect(price).toBeGreaterThan(materialCost(recipeOunces(color), sheen.id))
      }
    }
  })

  it('prices a can by its amount: $8 a can plus the rest by the ounce, rounded once (7.3)', () => {
    const at = (code: string, sheen: SheenId, ounces: number, config = CONFIG) =>
      colorPrice(colorByCode(code)!, sheen, config, ounces * 100)
    expect(CONFIG.pricing.canBasePrice).toBe(8)
    // [color, sheen, 1 oz, 2 oz, 3 oz, 4 oz]: $8 + (full − $8) × amount ÷ 4.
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
        [1, 2, 3, 4].map((q) => at(code, sheen, q)),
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
        expect(prices.at(-1)).toBe(sellingPrice(recipeOunces(color), sheen.id))
      }
    }
    // Rounded once, from the unrounded full price: $8 + $12.50 × 3/4 = $17.375 → $17, not the
    // rounded $21's $8 + $13 × 3/4 = $17.75 → $18.
    const fractional = { ...CONFIG, pricing: { ...CONFIG.pricing, basePrice: 20.5 } }
    expect(at('WHT-01', 'matte', 3, fractional)).toBe(17)
    // With no fixed part, purely by the ounce; a full price under the fixed part isn't scaled.
    const byOunce = { ...CONFIG, pricing: { ...CONFIG.pricing, canBasePrice: 0 } }
    expect([1, 2, 3, 4].map((q) => at('BLU-02', 'matte', q, byOunce))).toEqual([7, 13, 20, 26])
    const cheap = { ...CONFIG, pricing: { ...CONFIG.pricing, basePrice: 1 } }
    expect(at('WHT-01', 'matte', 1, cheap)).toBe(at('WHT-01', 'matte', 4, cheap))
  })

  it('sells every color and sheen at every order amount for more than it costs to make (7.3)', () => {
    // The can and sheen unit cost the same for any amount; the ingredients go by the ounce.
    let checked = 0
    for (const color of CONFIG.colors) {
      for (const sheen of CONFIG.sheens) {
        for (const amount of orderAmounts()) {
          const price = colorPrice(color, sheen.id, CONFIG, amount)
          const cost = materialCost(recipeForAmount(color, amount), sheen.id)
          expect(price, `${color.code} ${sheen.id} ${amount / 100} oz`).toBeGreaterThan(cost)
          checked++
        }
      }
    }
    expect(checked).toBe(CONFIG.colors.length * CONFIG.sheens.length * 4)
    // 1 oz of White Matte: $11 against $3 + $2 + $1 = $6 (purely by the ounce it'd be $5).
    expect(colorPrice(colorByCode('WHT-01')!, 'matte', CONFIG, 100)).toBe(11)
    expect(materialCost(recipeForAmount(colorByCode('WHT-01')!, 100), 'matte')).toBe(6)
  })

  it("doesn't price custom mixes or unfinished paint", () => {
    expect(sellingPrice(oz({ white: 2, red: 2 }), 'matte')).toBeNull()
    expect(sellingPrice(oz({ white: 1.6 }), 'matte')).toBeNull()
    expect(sellingPrice(noOunces(), 'matte')).toBeNull()
  })

  it('costs any contents: the can, the sheen if chosen, the ingredients by the ounce', () => {
    expect(materialCost(noOunces(), null)).toBe(3)
    expect(materialCost(noOunces(), 'highGloss')).toBe(9)
    expect(materialCost(oz({ white: 2, red: 2 }), 'matte')).toBe(3 + 2 + 2 + 4)
    expect(materialCost(oz({ black: 1 }), null)).toBe(6)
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
    expect(sellingPrice(oz({ white: 4 }), 'matte', config)).toBe(21) // 20.5 → 21
    expect(materialCost(oz({ white: 4 }), 'matte', config)).toBe(8) // 8.25 → 8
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

  it("keeps every recipe in config as parts, scaled to 4 oz to exactly today's ounces", () => {
    for (const [code, , ounces] of PHASE_4_TABLE) {
      const color = colorByCode(code)!
      // The parts are today's numbers, and a full can of them is today's recipe.
      expect(color.recipe).toEqual(ounces)
      expect(totalParts(color)).toBe(4)
      expect(recipeForAmount(color, toOunces({ white: 4 }).white)).toEqual(toOunces(ounces))
      expect(recipeOunces(color)).toEqual(toOunces(ounces))
    }
    expect(recipeUnits()).toBe(400)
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
      canSizeOunces: 8,
      orderAmountsOunces: [8],
      mixing: { ...CONFIG.mixing, canCapacityOunces: 10 },
    }
    const sky = colorByCode('BLU-02')!
    expect(recipeOunces(sky, big)).toEqual(toOunces({ white: 6, blue: 2 }))
    expect(matchColor(toOunces({ white: 6, blue: 2 }), big)).toBe(sky)
    expect(matchColor(toOunces({ white: 3, blue: 1 }), big)).toBeUndefined()
  })
})
