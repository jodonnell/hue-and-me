/*
 * The weather outside the 3D store. Only looks: each day's is worked out from the game's seed and
 * the day's number, which both players share, so they see the same. Pure, no three.js.
 */

export const WEATHERS = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'] as const
export type Weather = (typeof WEATHERS)[number]

/** Out of a hundred days: mostly clear, so the sun's own show isn't lost. */
const CHANCES: Record<Weather, number> = {
  clear: 50,
  cloudy: 14,
  rain: 15,
  storm: 7,
  fog: 7,
  snow: 7,
}

/** A well-mixed number from two, 0 up to 1. */
function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39)
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000
}

/** The weather on day `day` of the game with `seed`. The first day is always clear. */
export function weatherOn(seed: number, day: number): Weather {
  if (day <= 1) return 'clear'
  let left = hash(seed, day) * 100
  for (const weather of WEATHERS) {
    left -= CHANCES[weather]
    if (left < 0) return weather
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
}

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
 * How bright lightning is at `nowMs` (0..1). Soft and rare, so it's safe to look at: one swell that
 * fades, never a flicker, and at least 10 s from one to the next.
 */
export function lightning(nowMs: number): number {
  const stretch = Math.floor(nowMs / FLASH_EVERY_MS)
  // Some stretches pass without one.
  if (hash(stretch, 77) < 0.3) return 0
  const start = 2000 + hash(stretch, 5) * 5000
  const t = (nowMs - stretch * FLASH_EVERY_MS - start) / FLASH_MS
  if (t <= 0 || t >= 1) return 0
  return t < 0.15 ? t / 0.15 : ((1 - t) / 0.85) ** 2
}
