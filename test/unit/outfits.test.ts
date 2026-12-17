import { describe, expect, it } from 'vitest'
import { CUSTOMER_LOOKS } from '@/src/render/looks'
import {
  BUILD_RANGE,
  CLOTH,
  DOG_COATS,
  HAIRS,
  HATS,
  KNITS,
  RAINWEAR,
  TOPS,
  WEAR,
  buildOf,
  dogOf,
  dressOf,
  idShare,
  outfitOf,
  showcaseDress,
  sunnyDay,
  type DressDay,
} from '@/src/render/three/outfits'
import { WEATHERS, type Weather } from '@/src/render/three/weather'

/* A varied crowd (characters plan, stage 5): builds, outfits and dogs from the customer's id. */

const ids = Array.from({ length: 2000 }, (_, i) => `customer-${i + 1}`)
/** The game's seed the tests dress for. */
const SEED = 7
const day = (weather: Weather | null, sunny = true): DressDay => ({ seed: SEED, weather, sunny })
const share = (count: number) => count / ids.length

describe('builds', () => {
  it('stay within about 6% of the usual figure, and vary', () => {
    const builds = ids.map((id) => buildOf(id, SEED))
    for (const { tall, wide } of builds) {
      expect(Math.abs(tall - 1)).toBeLessThanOrEqual(BUILD_RANGE.tall)
      expect(Math.abs(wide - 1)).toBeLessThanOrEqual(BUILD_RANGE.wide)
    }
    expect(Math.max(...builds.map((b) => b.tall))).toBeGreaterThan(1.04)
    expect(Math.min(...builds.map((b) => b.tall))).toBeLessThan(0.96)
    expect(Math.max(...builds.map((b) => b.wide))).toBeGreaterThan(1.05)
    expect(Math.min(...builds.map((b) => b.wide))).toBeLessThan(0.95)
  })

  it('are the same for the same id, and not in step for ids in a row', () => {
    expect(buildOf('customer-7')).toEqual(buildOf('customer-7'))
    const talls = ids.slice(0, 40).map((id) => buildOf(id).tall)
    const rising = talls.slice(1).filter((t, i) => t > talls[i]).length
    expect(rising).toBeGreaterThan(10)
    expect(rising).toBeLessThan(30)
  })
})

describe('idShare', () => {
  it('is spread evenly over 0..1', () => {
    const shares = ids.map((id) => idShare(id, 3))
    for (const s of shares) expect(s).toBeGreaterThanOrEqual(0)
    for (const s of shares) expect(s).toBeLessThan(1)
    for (let tenth = 0; tenth < 10; tenth++) {
      const inIt = shares.filter((s) => Math.floor(s * 10) === tenth).length
      expect(share(inIt)).toBeGreaterThan(0.07)
      expect(share(inIt)).toBeLessThan(0.13)
    }
  })
})

describe('outfits', () => {
  it('are the same for the same customer and day, whoever works them out', () => {
    for (const weather of WEATHERS) {
      expect(outfitOf('customer-12', 3, day(weather))).toEqual(
        outfitOf('customer-12', 3, day(weather))
      )
    }
  })

  it('wear every hair, hat and top there is in some weather, and keep a look its own often', () => {
    const outfits = WEATHERS.flatMap((weather) =>
      ids.slice(0, 300).map((id, i) => outfitOf(id, i, day(weather)))
    )
    for (const hair of HAIRS) expect(outfits.some((o) => o.hair === hair)).toBe(true)
    for (const hat of HATS) expect(outfits.some((o) => o.hat === hat)).toBe(true)
    for (const top of TOPS) expect(outfits.some((o) => o.top === top)).toBe(true)
    const own = ids.filter((id, i) => {
      const look = CUSTOMER_LOOKS[i % CUSTOMER_LOOKS.length]
      const outfit = outfitOf(id, i, day('cloudy'))
      return look.style === 'cap' ? outfit.hat === 'cap' : outfit.hair === look.style
    })
    expect(share(own.length)).toBeGreaterThan(WEAR.ownHair)
  })

  it('keep the weather pieces to their weather', () => {
    for (const weather of WEATHERS) {
      const outfits = ids.map((id, i) => outfitOf(id, i, day(weather)))
      const rainy = weather === 'rain' || weather === 'storm'
      if (!rainy)
        expect(outfits.some((o) => o.top === 'raincoat' || o.umbrella !== null)).toBe(false)
      if (weather !== 'snow' && weather !== 'snowstorm') {
        expect(outfits.some((o) => o.hat === 'woolly' || o.scarf !== null)).toBe(false)
      }
      if (weather !== 'clear') expect(outfits.some((o) => o.sunglasses)).toBe(false)
    }
  })

  it('dress most for rain and snow, and some in sunglasses on a sunny day', () => {
    const among = (
      weather: Weather,
      sunny: boolean,
      worn: (o: ReturnType<typeof outfitOf>) => boolean
    ) => share(ids.filter((id, i) => worn(outfitOf(id, i, day(weather, sunny)))).length)
    expect(among('rain', true, (o) => o.top === 'raincoat' || o.umbrella !== null)).toBeGreaterThan(
      0.7
    )
    // Not all in raincoats, and theirs in many colours.
    const coats = among('rain', true, (o) => o.top === 'raincoat')
    expect(coats).toBeGreaterThan(0.38)
    expect(coats).toBeLessThan(0.52)
    for (const color of RAINWEAR) {
      expect(
        among('rain', true, (o) => o.top === 'raincoat' && o.topColor === color)
      ).toBeGreaterThan(0.04)
    }
    expect(among('storm', true, (o) => o.umbrella !== null)).toBeGreaterThan(0.45)
    expect(among('snow', true, (o) => o.hat === 'woolly')).toBeGreaterThan(0.6)
    expect(among('snow', true, (o) => o.scarf !== null)).toBeGreaterThan(0.6)
    // A snowstorm (winter's storm) is dressed for as snow: no umbrellas.
    expect(among('snowstorm', true, (o) => o.hat === 'woolly')).toBeGreaterThan(0.6)
    expect(among('snowstorm', true, (o) => o.umbrella !== null || o.top === 'raincoat')).toBe(0)
    const shades = among('clear', true, (o) => o.sunglasses)
    expect(shades).toBeGreaterThan(0.2)
    expect(shades).toBeLessThan(0.4)
    expect(among('clear', false, (o) => o.sunglasses)).toBe(0)
  })

  it('never put hair that pokes through under a hat', () => {
    for (const weather of WEATHERS) {
      for (const [i, id] of ids.entries()) {
        const { hair, hat } = outfitOf(id, i, day(weather))
        if (hat) expect(['short', 'bob', 'ponytail', 'bald']).toContain(hair)
      }
    }
  })

  it('wear colours from their own sets, and an umbrella apart from its raincoat', () => {
    for (const weather of WEATHERS) {
      for (const [i, id] of ids.entries()) {
        const o = outfitOf(id, i, day(weather))
        const own = CUSTOMER_LOOKS[i % CUSTOMER_LOOKS.length].shirt
        if (o.top === 'raincoat') expect(RAINWEAR).toContain(o.topColor)
        else if (o.top) expect(CLOTH).toContain(o.topColor)
        if (o.hat === 'woolly') expect(KNITS).toContain(o.hatColor)
        else if (o.hat === 'beret') expect(CLOTH).toContain(o.hatColor)
        else if (o.hat === 'cap') expect([...CLOTH, own]).toContain(o.hatColor)
        if (o.scarf !== null) expect(KNITS).toContain(o.scarf)
        if (o.umbrella !== null) expect(RAINWEAR).toContain(o.umbrella)
        if (o.top === 'raincoat' && o.umbrella !== null) expect(o.umbrella).not.toBe(o.topColor)
      }
    }
  })

  it('wear nothing for the weather in high contrast, which shows none', () => {
    for (const [i, id] of ids.entries()) {
      const o = outfitOf(id, i, day(null))
      expect(o.top === 'raincoat' || o.umbrella !== null || o.scarf !== null).toBe(false)
      expect(o.hat === 'woolly' || o.sunglasses).toBe(false)
    }
  })

  it('give sunglasses on some clear days, the same on both screens', () => {
    const days = Array.from({ length: 200 }, (_, d) => sunnyDay(42, d + 1))
    expect(days.filter(Boolean).length / days.length).toBeGreaterThan(WEAR.sunnyDays - 0.1)
    expect(days.filter(Boolean).length / days.length).toBeLessThan(WEAR.sunnyDays + 0.1)
    expect(sunnyDay(42, 9)).toBe(sunnyDay(42, 9))
  })
})

describe('dogs', () => {
  it('come with about one customer in eleven, the same one every time', () => {
    const dogs = ids.map((id) => dogOf(id, SEED))
    const share = dogs.filter(Boolean).length / ids.length
    expect(share).toBeGreaterThan(0.06)
    expect(share).toBeLessThan(0.12)
    expect(dogOf('customer-32')).toEqual(dogOf('customer-32'))
    for (const dog of dogs) if (dog) expect(DOG_COATS).toContain(dog.coat)
  })

  it('differ from game to game, so the first day of most games has one now and then', () => {
    // Ids count from 1 in every game: the game's seed makes each game's crowd its own.
    const seeds = Array.from({ length: 400 }, (_, i) => (i * 2654435761) >>> 0)
    const firstDay = ids.slice(0, 12)
    const withDog = seeds.filter((seed) => firstDay.some((id) => dogOf(id, seed) !== null))
    expect(withDog.length / seeds.length).toBeGreaterThan(0.45)
    expect(withDog.length / seeds.length).toBeLessThan(0.9)
    // The same game's are the same, on both screens and after rejoining.
    for (const seed of seeds.slice(0, 20)) {
      for (const id of firstDay) expect(dogOf(id, seed)).toEqual(dogOf(id, seed))
    }
    const builds = (seed: number) => firstDay.map((id) => buildOf(id, seed).tall)
    expect(builds(seeds[1])).not.toEqual(builds(seeds[2]))
    const looks = (seed: number) =>
      firstDay.map((id) => outfitOf(id, 0, { seed, weather: 'rain', sunny: false }))
    expect(looks(seeds[1])).not.toEqual(looks(seeds[2]))
    expect(dressOf('customer-3', 2, day('snow'))).toEqual(dressOf('customer-3', 2, day('snow')))
  })

  it("don't change with the weather", () => {
    for (const id of ids.slice(0, 200)) {
      const dogs = WEATHERS.map((weather) => dressOf(id, 0, day(weather)).dog)
      for (const dog of dogs) expect(dog).toEqual(dogs[0])
    }
  })
})

describe('the line-up of poses', () => {
  it('wears, between the first few, every piece there is and a dog', () => {
    const dresses = Array.from({ length: 24 }, (_, i) => showcaseDress(i))
    const outfits = dresses.map((d) => d.outfit)
    for (const hair of HAIRS) expect(outfits.some((o) => o.hair === hair && !o.hat)).toBe(true)
    for (const hat of HATS) expect(outfits.some((o) => o.hat === hat)).toBe(true)
    for (const top of TOPS) expect(outfits.some((o) => o.top === top)).toBe(true)
    expect(outfits.some((o) => o.scarf !== null)).toBe(true)
    expect(outfits.some((o) => o.umbrella !== null)).toBe(true)
    expect(outfits.some((o) => o.sunglasses)).toBe(true)
    expect(dresses.some((d) => d.dog !== null)).toBe(true)
    for (const { build } of dresses) {
      expect(Math.abs(build.tall - 1)).toBeLessThanOrEqual(BUILD_RANGE.tall + 1e-9)
      expect(Math.abs(build.wide - 1)).toBeLessThanOrEqual(BUILD_RANGE.wide + 1e-9)
    }
  })
})
