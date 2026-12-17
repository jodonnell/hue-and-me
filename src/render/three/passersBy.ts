import { hash2 } from '../hash'
import { BUILD_RANGE, HAIRS, type Build, type Hair, type Hat, type Top } from './outfits'
import type { Season } from './seasons'
import { rainy, snowy, type Weather } from './weather'

/*
 * Passers-by (7.4 of the characters plan): now and then someone walks along the far pavement, past
 * the store and on, dressed for the season and the weather, with an umbrella up in the rain. Who
 * walks, when and where, from the game's time (by its ticks) and seed alone, so both screens show the
 * same people at the same places. Pure, no three.js: `passerViews.ts` draws them.
 *
 * They're never in the sim and never come near the store: they keep to the far pavement, between the
 * trees and the shops, always walking straight along the street (never turning towards the store),
 * in plainer, darker clothes than customers wear, with no mood on their faces, so nobody takes one
 * for a customer coming in.
 */

export const PASSERS = {
  /** The most walking at once: one to a turn (`passersAt`). */
  most: 3,
  /** How long one turn is (ms of game time): a walk, then a while with nobody. */
  everyMs: 90_000,
  /** The share of turns that someone walks in. */
  share: 0.35,
  /** How fast they walk, slowest and fastest (tiles a second): slower than customers, a stroll. */
  speed: [1.25, 1.55],
  /**
   * Where a walk starts and ends, either way along the street from the store's middle (tiles): past
   * the edge of any view, for every store size.
   */
  half: 48,
  /**
   * Their lanes, in tiles from the store's front: going east nearer the road, going west nearer the
   * shops. Both past the trees' pits and the lamps, and short of where the shops' roofs begin on
   * screen (`STREET.shops`).
   */
  lanes: { east: 6.6, west: 6.9 },
} as const

/** Someone walking past. */
export interface Passer {
  /** Their own number, different for every walk (it chooses how they look). */
  key: number
  /** Where they are: along the street, and across it (tiles, the sim's x and y). */
  x: number
  y: number
  /** The way they walk: 1 is east, -1 west. */
  ahead: 1 | -1
}

/** `PASSERS.most` passers to fill in (`passersAt`), made once. */
export function newPassers(): Passer[] {
  return Array.from({ length: PASSERS.most }, () => ({ key: 0, x: 0, y: 0, ahead: 1 }))
}

/** A number in 0..1 for turn `turn` of walker `slot` in the game with `seed`, for `salt`. */
function luck(seed: number, slot: number, turn: number, salt: number): number {
  return hash2(turn * 0.618 + slot * 37.3 + salt * 5.17, (seed % 9973) * 0.0131 + salt * 0.29)
}

/** The longest a walk takes (ms), at the slowest. */
const LONGEST_MS = ((2 * PASSERS.half) / PASSERS.speed[0]) * 1000

/**
 * Who's walking past at `gameMs` (ms of the game's time, by its ticks), in the game with `seed`,
 * outside a store `width` by `height` tiles: fills `out` (`newPassers`) from the start and returns
 * how many. Each of `PASSERS.most` walkers has turns of their own, a share of them with a walk, from
 * a time in the turn chosen so that it ends before the next one starts.
 */
export function passersAt(
  gameMs: number,
  seed: number,
  width: number,
  height: number,
  out: Passer[]
): number {
  let count = 0
  const middle = width / 2
  const slack = PASSERS.everyMs - LONGEST_MS
  for (let slot = 0; slot < PASSERS.most && count < out.length; slot++) {
    // (Each walker's turns start at a time of their own, so they don't all come at once.)
    const shift = (slot * PASSERS.everyMs) / PASSERS.most
    const turn = Math.floor((gameMs + shift) / PASSERS.everyMs)
    if (luck(seed, slot, turn, 1) >= PASSERS.share) continue
    const start = turn * PASSERS.everyMs - shift + luck(seed, slot, turn, 2) * slack
    const [slowest, fastest] = PASSERS.speed
    const speed = slowest + (fastest - slowest) * luck(seed, slot, turn, 3)
    const gone = ((gameMs - start) / 1000) * speed
    if (gone < 0 || gone > 2 * PASSERS.half) continue
    const ahead = luck(seed, slot, turn, 4) < 0.5 ? 1 : -1
    const passer = out[count++]
    passer.key = turn * PASSERS.most + slot
    passer.ahead = ahead
    passer.x = middle + ahead * (gone - PASSERS.half)
    passer.y = height + (ahead > 0 ? PASSERS.lanes.east : PASSERS.lanes.west)
  }
  return count
}

/** How a passer-by looks: plain, dark everyday clothes, and their skin and hair. */
export interface PasserLook {
  build: Build
  skin: number
  hair: Hair
  hairColor: number
  shirt: number
  trousers: number
  hat: Hat | null
  hatColor: number
  top: Top | null
  topColor: number
  scarf: number | null
  /** An open umbrella's colour, held up over them, or none. */
  umbrella: number | null
  sunglasses: boolean
}

/** Skin, a little darker than customers' (`CUSTOMER_LOOKS`), as the street is dimmer. */
export const PASSER_SKINS = [0xd6ae8c, 0x7a4f34, 0xc79c7b, 0x9a6a4a, 0xdab89c, 0x5c3b29] as const
export const PASSER_HAIR = [0x2a1e16, 0x1a1512, 0x4a3524, 0x6b4a2e, 0x5a5550, 0x14110e] as const
/** Shirts, coats and hats: dull and dark, darker than any customer's, so none stands out. */
export const PASSER_CLOTH = [
  0x3a4049, 0x4a3b30, 0x34443c, 0x4c463b, 0x3f3848, 0x523c36, 0x33405a, 0x47463f,
] as const
export const PASSER_TROUSERS = [0x2b2d33, 0x33302b, 0x2a3036, 0x3a3530, 0x262626] as const
/** Knits for winter, and umbrellas: muted too. */
export const PASSER_KNITS = [0x5e3430, 0x34495a, 0x66522e, 0x3f4f37, 0x5c5952] as const
export const PASSER_UMBRELLAS = [
  0x22252c, 0x2f3a55, 0x4d2c2c, 0x2e4234, 0x45454c, 0x3b2f45,
] as const

/** How often each is worn, by the season and the weather. */
export const PASSER_WEAR = {
  /** A jacket, by the season, and in snow. */
  jacket: { spring: 0.35, summer: 0.08, autumn: 0.6, winter: 0.85 } as Record<Season, number>,
  jacketSnow: 0.9,
  vest: 0.1,
  /** In rain a raincoat (else a jacket by the season), and an umbrella up. */
  raincoat: 0.4,
  umbrella: { rain: 0.8, storm: 0.9 },
  /** A woolly hat and a scarf in winter, more in snow, and a scarf now and then in autumn. */
  woolly: { winter: 0.35, snow: 0.7 },
  scarf: { autumn: 0.12, winter: 0.45, snow: 0.7 },
  cap: 0.12,
  beret: 0.05,
  /** Sunglasses on clear days in spring and summer. */
  sunglasses: 0.2,
} as const

/** Hair that fits under a hat (as `outfits.ts`). */
const UNDER_A_HAT: ReadonlySet<Hair> = new Set(['short', 'bob', 'ponytail', 'bald'])

/** One of `list`, picked by `share` (0..1). */
const pick = <T>(list: readonly T[], share: number): T =>
  list[Math.min(list.length - 1, Math.floor(share * list.length))]

/**
 * How passer-by `key` (`Passer.key`) of the game with `seed` looks in `season` and `weather`:
 * everyday clothes for the season, an umbrella up in the rain, a woolly hat and scarf in the snow.
 */
export function passerLook(
  key: number,
  seed: number,
  season: Season,
  weather: Weather
): PasserLook {
  const share = (salt: number) => hash2(key * 0.731 + salt * 3.11, (seed % 9973) * 0.017 + salt)
  const spread = (s: number, most: number) => 1 + (s * 2 - 1) * most
  const wet = rainy(weather)
  const snow = snowy(weather)
  let hair = pick(HAIRS, share(1))
  const h = share(2)
  let hat: Hat | null = null
  let hatColor: number = pick(PASSER_CLOTH, share(3))
  const woolly = snow
    ? PASSER_WEAR.woolly.snow
    : season === 'winter'
      ? PASSER_WEAR.woolly.winter
      : 0
  if (h < woolly) {
    hat = 'woolly'
    hatColor = pick(PASSER_KNITS, share(3))
  } else if (!snow && h - woolly < PASSER_WEAR.cap) hat = 'cap'
  else if (!snow && h - woolly < PASSER_WEAR.cap + PASSER_WEAR.beret) hat = 'beret'
  if (hat !== null && !UNDER_A_HAT.has(hair)) hair = 'short'
  const t = share(4)
  const jacket = snow ? PASSER_WEAR.jacketSnow : PASSER_WEAR.jacket[season]
  let top: Top | null = t < jacket ? 'jacket' : t < jacket + PASSER_WEAR.vest ? 'vest' : null
  if (wet && share(5) < PASSER_WEAR.raincoat) top = 'raincoat'
  const scarfShare = snow
    ? PASSER_WEAR.scarf.snow
    : season === 'winter'
      ? PASSER_WEAR.scarf.winter
      : season === 'autumn'
        ? PASSER_WEAR.scarf.autumn
        : 0
  const umbrellaShare = wet ? PASSER_WEAR.umbrella[weather === 'storm' ? 'storm' : 'rain'] : 0
  const bright = weather === 'clear' && (season === 'spring' || season === 'summer')
  return {
    build: {
      tall: spread(share(6), BUILD_RANGE.tall),
      wide: spread(share(7), BUILD_RANGE.wide),
    },
    skin: pick(PASSER_SKINS, share(8)),
    hair,
    hairColor: pick(PASSER_HAIR, share(9)),
    shirt: pick(PASSER_CLOTH, share(10)),
    trousers: pick(PASSER_TROUSERS, share(11)),
    hat,
    hatColor,
    top,
    topColor: pick(PASSER_CLOTH, share(12)),
    scarf: share(13) < scarfShare ? pick(PASSER_KNITS, share(14)) : null,
    umbrella: share(15) < umbrellaShare ? pick(PASSER_UMBRELLAS, share(16)) : null,
    sunglasses: bright && share(17) < PASSER_WEAR.sunglasses,
  }
}
