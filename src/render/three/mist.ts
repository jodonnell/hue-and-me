import type { WeatherLook } from './weather'

/*
 * Mist on the store's glass (6.2 of the characters plan): the window and the front door's leaves fog
 * up on wet and cold days, thickest round their edges and low down, so the middle stays clear and
 * the light, the street and the sunlight still come through. Only looks: it goes by the weather
 * shown (`weatherOn`), which both screens share. Pure, no three.js: `MIST_GLSL` is the same sums
 * for the shaders.
 */

export const MIST = {
  /** How misted the glass gets at the most, in each kind of weather (at its full strength). */
  rain: 0.85,
  fog: 0.9,
  snow: 0.8,
  /** How much thinner it is at midday than at opening and closing, when the glass is coldest. */
  midday: 0.2,
  /** Nothing within this far of the middle (0 the middle, 1 the edge). */
  clear: 0.36,
  /** How much further in it reaches at the bottom than at the top. */
  low: 0.22,
  /** How much the mist hides at the most: the view behind always shows a little. */
  most: 0.82,
} as const

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/**
 * How misted the glass is (0..1) in weather that looks like `look`, `progress` through the open day
 * (0 at opening, 1 at closing). None on clear and cloudy days; as the weather eases from one day to
 * the next (`stepWeather`), so does the mist.
 */
export function mistOn(look: Readonly<WeatherLook>, progress: number): number {
  const wet = Math.max(MIST.rain * look.rain, MIST.fog * look.fog, MIST.snow * look.snow)
  const time = 1 - MIST.midday * Math.sin(Math.PI * clamp01(progress))
  return clamp01(wet * time)
}

const smoothstep = (from: number, to: number, x: number) => {
  const t = clamp01((x - from) / (to - from))
  return t * t * (3 - 2 * t)
}

/**
 * How much the mist hides at (`u`, `v`) on a pane (0..1 across, and up from its bottom), with the
 * glass `amount` misted (`mistOn`). The shaders mottle it a little (by up to a fifth).
 */
export function mistAt(u: number, v: number, amount: number): number {
  const x = Math.abs(u - 0.5) * 2
  const y = Math.abs(v - 0.5) * 2
  const far = 0.6 * Math.max(x, y) + 0.4 * Math.hypot(x, y) * Math.SQRT1_2
  const reach = far + MIST.low * (1 - clamp01(v))
  return clamp01(amount) * MIST.most * smoothstep(MIST.clear, 1, reach)
}

/**
 * `mistAt` for the shaders, mottled (keep the two the same: `mist.test.ts` holds them to it): `float mistAt(vec2 uv, float amount)`, `uv` across and up the
 * pane.
 */
export const MIST_GLSL = /* glsl */ `
  float mistGrain(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
  float mistMottle(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mistGrain(i), mistGrain(i + vec2(1.0, 0.0)), f.x),
               mix(mistGrain(i + vec2(0.0, 1.0)), mistGrain(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float mistAt(vec2 uv, float amount) {
    vec2 off = abs(uv - 0.5) * 2.0;
    float far = 0.6 * max(off.x, off.y) + 0.4 * length(off) * 0.70710678;
    float reach = far + ${MIST.low.toFixed(3)} * (1.0 - clamp(uv.y, 0.0, 1.0));
    float mottle = 0.8 + 0.2 * mistMottle(uv * 9.0);
    return clamp(amount, 0.0, 1.0) * ${MIST.most.toFixed(3)} * mottle *
           smoothstep(${MIST.clear.toFixed(3)}, 1.0, reach);
  }
`
