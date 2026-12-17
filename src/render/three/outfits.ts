import { CUSTOMER_LOOKS } from '../looks'
import type { Weather } from './weather'

/*
 * A varied crowd (stage 5 of the characters plan): each customer's build, what they wear over their
 * look, dressed for the day's weather, and now and then a dog. All from the customer's id and the
 * game's seed (ids count from 1 in every game, so the seed makes each game's crowd its own), the
 * weather `weatherOn` gives and the day, which both players share, so both screens show the same
 * person dressed the same way with the same dog, and a screen that rejoins does too. Only looks: the
 * sim's draws (`CONFIG.customers.looks`) are left alone. Pure, no three.js: `characters.ts` draws
 * it.
 */

/** A well-mixed number in 0..1 from a customer's id, what it's for (`salt`) and the game's seed. */
export function idShare(id: string, salt: number, seed = 0): number {
  let h = 0x811c9dc5 ^ Math.imul(salt + 1, 0x9e3779b9) ^ Math.imul(seed | 0, 0x2c1b3c6d)
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000
}

/** What each choice is drawn by (`idShare`'s salt), so no two go together. */
const SALT = {
  tall: 1,
  wide: 2,
  hair: 3,
  ownHair: 4,
  hat: 5,
  hatColor: 6,
  top: 7,
  topColor: 8,
  rain: 9,
  rainColor: 10,
  snow: 11,
  scarfColor: 12,
  sun: 13,
  dog: 14,
  dogCoat: 15,
  scarf: 17,
} as const

/** How much taller or shorter, and wider or narrower, than the usual figure someone may be. */
export const BUILD_RANGE = { tall: 0.05, wide: 0.06 } as const

/** Someone's build: their height and their width (and depth) against the usual figure's. */
export interface Build {
  tall: number
  wide: number
}

/** A customer's build (5.1): within about 6% either way, so badges, bubbles and labels sit right. */
export function buildOf(id: string, seed = 0): Build {
  const spread = (share: number, most: number) => 1 + (share * 2 - 1) * most
  return {
    tall: spread(idShare(id, SALT.tall, seed), BUILD_RANGE.tall),
    wide: spread(idShare(id, SALT.wide, seed), BUILD_RANGE.wide),
  }
}

export const HAIRS = ['short', 'bob', 'ponytail', 'curly', 'bun', 'bald'] as const
export type Hair = (typeof HAIRS)[number]

/** A woolly hat is only for snow. */
export const HATS = ['cap', 'beret', 'woolly'] as const
export type Hat = (typeof HATS)[number]

/** Over the shirt: a raincoat is only for rain. */
export const TOPS = ['jacket', 'vest', 'raincoat'] as const
export type Top = (typeof TOPS)[number]

/** Hair that fits under a hat: the rest would poke through it. */
const UNDER_A_HAT: ReadonlySet<Hair> = new Set(['short', 'bob', 'ponytail', 'bald'])

/** What a customer wears over their look, and in what colours. */
export interface Outfit {
  hair: Hair
  hat: Hat | null
  hatColor: number
  top: Top | null
  topColor: number
  /** A scarf's colour, or none. */
  scarf: number | null
  /** A folded umbrella's colour, or none. */
  umbrella: number | null
  sunglasses: boolean
}

/** Everyday cloth: muted, so no hat or jacket passes for a paint to match. */
export const CLOTH = [
  0x4a5568, 0x7a4b3a, 0x2f5d50, 0x8a7a5c, 0x5b4a7a, 0x9a5b4f, 0x3d4f6e, 0x6e6a60,
] as const
/** Raincoats and umbrellas: the bright yellow of a rain hat, and others from deep to light. */
export const RAINWEAR = [
  0xe8c547, 0x2e4a7d, 0xb8453a, 0x3f6e4a, 0x6b7a86, 0x7d4a7a, 0x3e8c88,
] as const
/** Woolly hats and scarves: warm knits. */
export const KNITS = [0xb5473f, 0x3e6e8e, 0xd49a3a, 0x5d7d4a, 0xe8e0d0, 0x7b4a78] as const

/** How often each piece is worn (shares of the crowd). */
export const WEAR = {
  /** Keeping the hair (or cap) their look has, rather than another style. */
  ownHair: 0.45,
  cap: 0.14,
  beret: 0.07,
  jacket: 0.2,
  vest: 0.12,
  /** On grey days (cloudy, fog), and in snow, more wear jackets. */
  jacketGrey: 0.38,
  jacketSnow: 0.55,
  /** In rain: a raincoat and umbrella, a raincoat alone, or an umbrella alone (the rest neither). */
  rainBoth: 0.2,
  raincoatOnly: 0.25,
  umbrellaOnly: 0.3,
  /** In snow. */
  woolly: 0.7,
  scarf: 0.72,
  /** On a sunny day (`sunnyDay`), and how many clear days are sunny. */
  sunglasses: 0.3,
  sunnyDays: 0.6,
  /** Customers with a dog (5.4). */
  dog: 0.09,
} as const

/** Whether day `day` of the game with `seed` is bright enough for sunglasses, if it's clear. */
export function sunnyDay(seed: number, day: number): boolean {
  return idShare(`${seed}/${day}`, SALT.sun) < WEAR.sunnyDays
}

/** The day's weather, as dress goes by it: `null` in high contrast, which shows none. */
export interface DressDay {
  /** The game's seed (`DayState.seed`), the same all game. */
  seed: number
  weather: Weather | null
  /** Bright enough for sunglasses (`sunnyDay`), on a clear day. */
  sunny: boolean
}

/** One of `list`, picked by `share` (0..1), skipping `avoid` (a colour already worn) if it can. */
function pick<T>(list: readonly T[], share: number, avoid?: T): T {
  const i = Math.min(list.length - 1, Math.floor(share * list.length))
  return list[i] === avoid && list.length > 1 ? list[(i + 1) % list.length] : list[i]
}

/**
 * What customer `id`, of look `look`, wears on `day` (5.2, 5.3): their hair (more often their look's
 * own), sometimes a hat and a jacket or vest, in their own colours; in rain a raincoat or folded
 * umbrella or both, in snow a woolly hat and scarf, on some clear days sunglasses.
 */
export function outfitOf(id: string, look: number, day: DressDay): Outfit {
  const own = CUSTOMER_LOOKS[Math.abs(Math.trunc(look)) % CUSTOMER_LOOKS.length]
  const share = (salt: number) => idShare(id, salt, day.seed)
  const ownStyle = share(SALT.ownHair) < WEAR.ownHair
  let hair: Hair = ownStyle
    ? own.style === 'cap'
      ? 'short'
      : own.style
    : pick(HAIRS, share(SALT.hair))
  const h = share(SALT.hat)
  let hat: Hat | null =
    ownStyle && own.style === 'cap'
      ? 'cap'
      : h < WEAR.cap
        ? 'cap'
        : h < WEAR.cap + WEAR.beret
          ? 'beret'
          : null
  let hatColor: number = pick(CLOTH, share(SALT.hatColor), own.shirt as (typeof CLOTH)[number])
  // A cap goes with the shirt, as the look's own always did.
  if (hat === 'cap' && ownStyle) hatColor = own.shirt
  const { weather } = day
  const t = share(SALT.top)
  const jackets =
    weather === 'snow'
      ? WEAR.jacketSnow
      : weather === 'cloudy' || weather === 'fog'
        ? WEAR.jacketGrey
        : WEAR.jacket
  let top: Top | null = t < jackets ? 'jacket' : t < jackets + WEAR.vest ? 'vest' : null
  let topColor: number = pick(CLOTH, share(SALT.topColor), own.shirt as (typeof CLOTH)[number])
  let scarf: number | null = null
  let umbrella: number | null = null
  let sunglasses = false
  if (weather === 'rain' || weather === 'storm') {
    const r = share(SALT.rain)
    const c = Math.floor(share(SALT.rainColor) * RAINWEAR.length)
    const coatUpTo = WEAR.rainBoth + WEAR.raincoatOnly
    const raincoat = r < coatUpTo
    const brolly = r < WEAR.rainBoth || (r >= coatUpTo && r < coatUpTo + WEAR.umbrellaOnly)
    if (raincoat) {
      top = 'raincoat'
      topColor = RAINWEAR[c]
    }
    // (An umbrella with a raincoat is another colour, so they read as two things.)
    if (brolly) umbrella = RAINWEAR[(c + (raincoat ? 2 : 0)) % RAINWEAR.length]
  } else if (weather === 'snow') {
    const s = share(SALT.snow)
    if (s < WEAR.woolly) {
      hat = 'woolly'
      hatColor = pick(KNITS, share(SALT.hatColor))
    }
    if (share(SALT.scarf) < WEAR.scarf) {
      scarf = pick(KNITS, share(SALT.scarfColor), hat === 'woolly' ? hatColor : undefined)
    }
  } else if (weather === 'clear' && day.sunny) {
    sunglasses = share(SALT.sun) < WEAR.sunglasses
  }
  if (hat !== null && !UNDER_A_HAT.has(hair)) hair = 'short'
  return { hair, hat, hatColor, top, topColor, scarf, umbrella, sunglasses }
}

/**
 * A dog's coat: shades of brown, cream, white and grey, none so dark it reads as a post from behind in
 * the store's light.
 */
export const DOG_COATS = [0x8a5a32, 0xece3d2, 0xd9c4a0, 0xb07a3e, 0x8d8a86, 0xc4824a] as const

/** A customer's dog: its coat. */
export interface Dog {
  coat: number
}

/** Customer `id`'s dog (5.4), or `null`: about one in eleven has one. */
export function dogOf(id: string, seed = 0): Dog | null {
  if (idShare(id, SALT.dog, seed) >= WEAR.dog) return null
  return {
    coat: pick(DOG_COATS, idShare(id, SALT.dogCoat, seed)),
  }
}

/** Everything a customer is drawn with beyond their look. */
export interface Dress {
  build: Build
  outfit: Outfit
  dog: Dog | null
}

/** Customer `id`'s build, outfit and dog on `day`. */
export function dressOf(id: string, look: number, day: DressDay): Dress {
  return {
    build: buildOf(id, day.seed),
    outfit: outfitOf(id, look, day),
    dog: dogOf(id, day.seed),
  }
}

/** The usual figure, in their look's own hair and nothing over it. */
export const PLAIN: Dress = {
  build: { tall: 1, wide: 1 },
  outfit: {
    hair: 'short',
    hat: null,
    hatColor: CLOTH[0],
    top: null,
    topColor: CLOTH[0],
    scarf: null,
    umbrella: null,
    sunglasses: false,
  },
  dog: null,
}

/**
 * The `index`th of a set of outfits that between them wear every piece there is, with a dog now and
 * then: for the line-up of poses (`&poses`), so one picture shows how each fits every pose.
 */
export function showcaseDress(index: number): Dress {
  const i = Math.abs(Math.trunc(index))
  const weather = i % 4
  // (A beret on every other of the sunglasses' turn, so every hair shows without a hat too.)
  const hat: Hat | null =
    weather === 2
      ? 'woolly'
      : weather === 1
        ? 'cap'
        : weather === 3 && Math.floor(i / 4) % 2 === 1
          ? 'beret'
          : null
  const top: Top | null =
    weather === 1 ? 'raincoat' : ([null, 'jacket', 'vest'][i % 3] as Top | null)
  let hair = HAIRS[i % HAIRS.length]
  if (hat !== null && !UNDER_A_HAT.has(hair)) hair = 'short'
  return {
    build: {
      tall: 1 + ((i % 3) - 1) * BUILD_RANGE.tall,
      wide: 1 + ((i % 5) / 2 - 1) * BUILD_RANGE.wide,
    },
    outfit: {
      hair,
      hat,
      hatColor: weather === 2 ? KNITS[i % KNITS.length] : CLOTH[i % CLOTH.length],
      top,
      topColor: weather === 1 ? RAINWEAR[i % RAINWEAR.length] : CLOTH[(i + 3) % CLOTH.length],
      scarf: weather === 2 ? KNITS[(i + 2) % KNITS.length] : null,
      umbrella: weather === 1 ? RAINWEAR[(i + 1) % RAINWEAR.length] : null,
      sunglasses: weather === 3,
    },
    dog: i % 5 === 2 ? { coat: DOG_COATS[i % DOG_COATS.length] } : null,
  }
}
