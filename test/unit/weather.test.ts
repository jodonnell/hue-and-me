import { describe, expect, it } from 'vitest'
import {
  FLASH_EVERY_MS,
  WEATHERS,
  WEATHER_LOOKS,
  lightning,
  stepWeather,
  weatherOn,
} from '@/src/render/three/weather'

/* The weather outside the 3D store. */

describe('the forecast', () => {
  it('is the same for both players, clear on day 1, and mostly clear after', () => {
    const days = Array.from({ length: 2000 }, (_, i) => weatherOn(1 + (i % 50), 2 + i))
    expect(days).toEqual(days.map((_, i) => weatherOn(1 + (i % 50), 2 + i)))
    for (const seed of [1, 2, 99, 123456789]) expect(weatherOn(seed, 1)).toBe('clear')
    const share = (w: string) => days.filter((d) => d === w).length / days.length
    expect(share('clear')).toBeGreaterThan(0.45)
    expect(share('clear')).toBeLessThan(0.55)
    // A snowstorm is winter's storm, so a quarter as common.
    for (const weather of WEATHERS)
      expect(share(weather)).toBeGreaterThan(weather === 'snowstorm' ? 0.01 : 0.04)
  })

  it('stays what it was from version to version', () => {
    const week = Array.from({ length: 8 }, (_, i) => weatherOn(7, i + 1))
    expect(week).toEqual(['clear', 'clear', 'clear', 'cloudy', 'clear', 'clear', 'clear', 'clear'])
  })

  it('differs from game to game and day to day', () => {
    const fortnight = (seed: number) =>
      Array.from({ length: 14 }, (_, i) => weatherOn(seed, i + 2)).join()
    expect(new Set([1, 2, 3, 4, 5, 6].map(fortnight)).size).toBe(6)
    expect(new Set(fortnight(1).split(',')).size).toBeGreaterThan(1)
  })
})

describe('a change in the weather', () => {
  it('comes gradually, and gets there', () => {
    let look = WEATHER_LOOKS.clear
    const first = stepWeather(look, WEATHER_LOOKS.rain, 16, false)
    expect(first.rain).toBeGreaterThan(0)
    expect(first.rain).toBeLessThan(0.05)
    for (let i = 0; i < 1000; i++) look = stepWeather(look, WEATHER_LOOKS.rain, 16, false)
    expect(look).toBe(WEATHER_LOOKS.rain)
  })

  it('is at once with reduced motion', () => {
    const { clear, snow } = WEATHER_LOOKS
    expect(stepWeather(clear, snow, 16, true)).toBe(snow)
  })
})

describe('lightning', () => {
  it('flashes softly and rarely: one swell at a time, never within 10 seconds', () => {
    const step = 10
    let last = 0
    let ended = -Infinity
    let flashes = 0
    // (Judged at the end: an assertion for each moment would take seconds.)
    let [lowest, highest, jump, gap] = [1, 0, 0, Infinity]
    for (let ms = 0; ms < 60 * FLASH_EVERY_MS; ms += step) {
      const now = lightning(ms)
      lowest = Math.min(lowest, now)
      highest = Math.max(highest, now)
      jump = Math.max(jump, Math.abs(now - last))
      if (now > 0 && last === 0) {
        gap = Math.min(gap, ms - ended)
        flashes++
      }
      if (now === 0 && last > 0) ended = ms
      last = now
    }
    expect(lowest).toBe(0)
    expect(highest).toBeLessThanOrEqual(1)
    // No jumps from dark to bright.
    expect(jump).toBeLessThan(0.15)
    expect(gap).toBeGreaterThan(10_000)
    expect(flashes).toBeGreaterThan(20)
  })
})
