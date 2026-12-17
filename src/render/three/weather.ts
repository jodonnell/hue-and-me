import { seasonOn, type Season } from './seasons'

/*
 * The weather outside the 3D store. Only looks: each day's is worked out from the game's seed and
 * the day's number, which both players share, so they see the same. Pure, no three.js.
 */

export const WEATHERS = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow', 'snowstorm'] as const
export type Weather = (typeof WEATHERS)[number]

/**
 * Out of a hundred days: mostly clear, so the sun's own show isn't lost. Snow falls only in winter,
 * which has it in place of rain, and a snowstorm in place of a storm; the rest of the year has rain
 * and storms in their place (`weatherOn`), so a snowstorm has no chance of its own.
 */
const CHANCES: Record<Weather, number> = {
  clear: 50,
  cloudy: 14,
  rain: 15,
  storm: 7,
  fog: 7,
  snow: 7,
  snowstorm: 0,
}

/** A well-mixed number from two, 0 up to 1. */
function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39)
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000
}

/**
 * The weather on day `day` of the game with `seed`, in `season` (the day's own, `seasonOn`, unless
 * told otherwise). The first day is always clear.
 */
export function weatherOn(seed: number, day: number, season: Season = seasonOn(day)): Weather {
  if (day <= 1) return 'clear'
  let left = hash(seed, day) * 100
  for (const weather of WEATHERS) {
    left -= CHANCES[weather]
    if (left >= 0) continue
    // Winter's rain and storms are snow and snowstorms, and other seasons' the other way round.
    if (season === 'winter')
      return weather === 'rain' ? 'snow' : weather === 'storm' ? 'snowstorm' : weather
    return weather === 'snow' ? 'rain' : weather === 'snowstorm' ? 'storm' : weather
  }
  return 'clear'
}

/** How a weather looks, every part 0..1 (`sun` and `sky` are shares of a clear day's). */
export interface WeatherLook {
  /** Direct sun or moonlight, its beams and shadows. */
  sun: number
  /** The sky's soft light. */
  sky: number
  /** How grey and cool the light is. */
  grey: number
  rain: number
  snow: number
  fog: number
  /** How wet the ground is, and how white. */
  wet: number
  white: number
  wind: number
  /** Whether there's lightning. */
  storm: number
}

const DRY = { rain: 0, snow: 0, fog: 0, wet: 0, white: 0, storm: 0 } as const
export const WEATHER_LOOKS: Record<Weather, WeatherLook> = {
  clear: { ...DRY, wind: 0.15, sun: 1, sky: 1, grey: 0 },
  cloudy: { ...DRY, wind: 0.9, sun: 0.35, sky: 0.95, grey: 0.6 },
  rain: { ...DRY, wind: 0.5, sun: 0.12, sky: 0.8, grey: 0.9, rain: 0.65, wet: 1 },
  storm: { ...DRY, wind: 1, sun: 0.04, sky: 0.62, grey: 1, rain: 1, wet: 1, storm: 1 },
  fog: { ...DRY, wind: 0, sun: 0.2, sky: 0.9, grey: 0.7, fog: 1, wet: 0.35 },
  snow: { ...DRY, wind: 0.4, sun: 0.3, sky: 1, grey: 0.75, snow: 1, white: 1 },
  // Thick snow on a hard wind, and now and then lightning (thundersnow).
  snowstorm: { ...DRY, wind: 1, sun: 0.08, sky: 0.8, grey: 1, snow: 1, white: 1, storm: 1 },
}

/** Whether people put umbrellas up in `weather`, and whether they wrap up for snow. */
export const rainy = (weather: Weather | null): boolean => weather === 'rain' || weather === 'storm'
export const snowy = (weather: Weather | null): boolean =>
  weather === 'snow' || weather === 'snowstorm'

const CHANGE_MS = 1200

/** The look `deltaMs` later, easing to another weather (at once if `still`). */
export function stepWeather(
  now: WeatherLook,
  to: WeatherLook,
  deltaMs: number,
  still: boolean
): WeatherLook {
  if (now === to) return now
  const ease = 1 - Math.exp(-Math.max(0, deltaMs) / CHANGE_MS)
  const next = { ...now }
  let apart = 0
  for (const part of Object.keys(to) as (keyof WeatherLook)[]) {
    next[part] = now[part] + (to[part] - now[part]) * ease
    apart = Math.max(apart, Math.abs(to[part] - next[part]))
  }
  return still || apart < 0.004 ? to : next
}

/** Lightning: at most one flash in each stretch this long, never near its ends. */
export const FLASH_EVERY_MS = 16_000
const FLASH_MS = 650

/**
 * When the flash in stretch `stretch` (of `FLASH_EVERY_MS`) starts, from the start of time (ms), or
 * `null` if that stretch passes without one.
 */
export function flashStart(stretch: number): number | null {
  if (hash(stretch, 77) < 0.3) return null
  return stretch * FLASH_EVERY_MS + 2000 + hash(stretch, 5) * 5000
}

/**
 * How bright lightning is at `nowMs` (0..1). Soft and rare, so it's safe to look at: one swell that
 * fades, never a flicker, and at least 10 s from one to the next. `nowMs` is the game's time, so both
 * screens see the same flashes.
 */
export function lightning(nowMs: number): number {
  const start = flashStart(Math.floor(nowMs / FLASH_EVERY_MS))
  if (start === null) return 0
  const t = (nowMs - start) / FLASH_MS
  if (t <= 0 || t >= 1) return 0
  return t < 0.15 ? t / 0.15 : ((1 - t) / 0.85) ** 2
}

/** Page time with the game's time standing still that counts as a pause (ms): longer than a guest waits between snapshots. */
export const STILL_GAME_MS = 300
/** How quickly a flash fades once the game pauses (ms, to about a third). */
const PAUSE_FADE_MS = 180

export interface Lightning {
  /** How bright lightning is now (0..1), given the game's time and the page time since last frame. */
  step(gameMs: number, deltaMs: number): number
  /** Whether thunder is off now: the game paused, or the flash it paused in. */
  quiet(): boolean
}

/**
 * Lightning by the game's time (`lightning`), which stands still while the game is paused: then the
 * flash fades out instead of holding the store lit, no new one comes, and the one it paused in is
 * over for good (its thunder too). Both screens pause together, so they still agree.
 */
export function createLightning(): Lightning {
  let lastGameMs = Number.NaN
  let stillMs = 0
  let shown = 0
  /** The stretch (of `FLASH_EVERY_MS`) a pause cut short, whose flash and thunder don't come back. */
  let cut = Number.NaN
  let quiet = false
  return {
    step(gameMs, deltaMs) {
      if (gameMs === lastGameMs) stillMs += deltaMs
      else {
        lastGameMs = gameMs
        stillMs = 0
      }
      const stretch = Math.floor(gameMs / FLASH_EVERY_MS)
      if (stillMs >= STILL_GAME_MS) {
        cut = stretch
        quiet = true
        shown *= Math.exp(-deltaMs / PAUSE_FADE_MS)
        return shown
      }
      quiet = stretch === cut
      shown = quiet ? 0 : lightning(gameMs)
      return shown
    },
    quiet: () => quiet,
  }
}

/**
 * Thunder people flinch at (3.6 of the characters plan): only after the flashes close by, so it's
 * rare; a moment after the flash, each person a little apart; and not everyone. Times in ms.
 */
export const THUNDER = {
  /** The share of flashes close enough to make anyone jump. */
  close: 0.4,
  /** From the flash's start to the clap, and how far apart people jump at it. */
  afterMs: 260,
  spreadMs: 220,
  /** The share of people who do. */
  jumpy: 0.7,
} as const

/**
 * How far into a flinch person `who` (`idOf`) is at `nowMs` (the game's time), for one `lengthMs`
 * long, or `null` for none: the same on every screen.
 */
export function flinchAt(who: number, nowMs: number, lengthMs: number): number | null {
  const stretch = Math.floor(nowMs / FLASH_EVERY_MS)
  const start = flashStart(stretch)
  if (start === null || hash(stretch, 91) >= THUNDER.close) return null
  if (hash(who, stretch * 7 + 3) >= THUNDER.jumpy) return null
  const ms = nowMs - start - THUNDER.afterMs - hash(stretch, who + 17) * THUNDER.spreadMs
  return ms >= 0 && ms < lengthMs ? ms : null
}
