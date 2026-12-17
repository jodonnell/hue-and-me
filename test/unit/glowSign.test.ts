// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  createStoreLayout,
  openTicks,
  secondsToTicks,
  tileAt,
  withExpansions,
  withMachines,
  type DayState,
  type StoreLayout,
} from '@/src/sim'
import { CLOSING, lampsOutTimes } from '@/src/render/closing'
import { ledgePlant } from '@/src/render/scene'
import { HORIZON } from '@/src/render/three/surroundings'
import {
  SIGN_DUSK,
  SIGN_FADE,
  SIGN_FADE_GLSL,
  SIGN_FLICKER,
  SIGN_WARM_MS,
  planGlowSign,
  signFade,
  signFlicker,
  signGlow,
  signOnFor,
  type SignMoment,
} from '@/src/render/three/glowSign'

/* The store's glowing sign (7.5 of the characters plan). */

const home = createStoreLayout(CONFIG.store)
const layouts: StoreLayout[] = [
  ...Array.from({ length: CONFIG.expansions.length + 1 }, (_, n) => withExpansions(home, n)),
  withMachines(withExpansions(home, CONFIG.expansions.length), ['advancedMixer', 'dualShaker'])
    .layout,
]
const open = openTicks(CONFIG)
const after = secondsToTicks(CONFIG.days.afterHoursSeconds, CONFIG)
const day = (phase: DayState['phase'], ticksLeft: number | null) => ({ phase, ticksLeft })
const moment = (over: Partial<SignMoment> = {}): SignMoment => ({
  alpha: 0,
  lampsOutMs: null,
  lastLampMs: 900,
  still: false,
  ...over,
})

describe('where the sign goes', () => {
  it('is on the low front wall by the door, clear of the door and its plants, the same as it grows', () => {
    const first = planGlowSign(home)
    expect(first).not.toBeNull()
    for (const layout of layouts) {
      const spot = planGlowSign(layout)
      expect(spot).toEqual(first)
      if (!spot) continue
      const y = layout.height - 1
      expect(spot.y).toBe(layout.height)
      expect(spot.x1 - spot.x0).toBeGreaterThan(1.5)
      for (let x = Math.floor(spot.x0); x < spot.x1; x++) {
        expect(tileAt(layout, x, y)?.kind).toBe('wall')
        expect(ledgePlant(layout, x, y)).toBe(false)
        for (const side of [-1, 1]) expect(tileAt(layout, x + side, y)?.kind).not.toBe('entrance')
      }
    }
  })

  it('is left out when the front has no door', () => {
    const rows = CONFIG.store.rows.map((row) => row.replaceAll('E', '#'))
    expect(planGlowSign(createStoreLayout({ ...CONFIG.store, rows }))).toBeNull()
  })
})

describe('when it lights', () => {
  it('comes on at dusk, from the day alone, and stays on through after hours', () => {
    const onAt = Math.round(open * (1 - SIGN_DUSK))
    expect(signOnFor(day('beforeOpening', null), CONFIG)).toBeNull()
    expect(signOnFor(day('open', open), CONFIG)).toBeNull()
    expect(signOnFor(day('open', onAt + 1), CONFIG)).toBeNull()
    expect(signOnFor(day('open', onAt), CONFIG)).toBeCloseTo(0, 6)
    expect(signOnFor(day('open', onAt - 2), CONFIG)).toBeCloseTo(100, 6)
    // A frame drawn between ticks goes on from the tick.
    expect(signOnFor(day('open', onAt - 2), CONFIG, 0.5)).toBeCloseTo(125, 6)
    const late = signOnFor(day('open', 0), CONFIG)!
    expect(signOnFor(day('afterHours', after), CONFIG)).toBeCloseTo(late, 6)
    expect(signOnFor(day('afterHours', 10), CONFIG)).toBeGreaterThan(late)
  })

  it('flickers once as it comes on, never a strobe, and is then steady', () => {
    let dips = 0
    let lit = false
    let darkFor = 0
    for (let ms = 0; ms <= 3000; ms += 5) {
      const level = signFlicker(ms, false)
      expect(level).toBeGreaterThanOrEqual(0)
      expect(level).toBeLessThanOrEqual(1)
      if (lit && level < 0.5) dips++
      if (level < 0.5) darkFor += 5
      lit = level >= 0.5
    }
    expect(dips).toBe(1)
    // The dark moment is long enough to see, and short.
    expect(darkFor).toBeGreaterThanOrEqual(100)
    expect(darkFor).toBeLessThan(400)
    const settled = SIGN_FLICKER.at(-1)![0] + SIGN_WARM_MS
    expect(settled).toBeLessThan(1000)
    expect(signFlicker(settled, false)).toBe(1)
    expect(signFlicker(5000, false)).toBe(1)
    expect(signFlicker(-1, false)).toBe(0)
  })

  it('simply comes on with reduced motion', () => {
    for (const ms of [0, 50, 150, 300, 2000]) expect(signFlicker(ms, true)).toBe(1)
  })

  it('goes off with the last lamp at lights out, and stays off for the results', () => {
    const times = lampsOutTimes(home)
    const last = Math.max(...times)
    const at = (phase: DayState['phase'], lampsOutMs: number | null, still = false) =>
      signGlow(day(phase, null), CONFIG, moment({ lampsOutMs, lastLampMs: last, still }))
    expect(signGlow(day('afterHours', 20), CONFIG, moment())).toBe(1)
    expect(at('lightsOut', 0)).toBe(1)
    expect(at('lightsOut', last - 1)).toBe(1)
    expect(at('lightsOut', last + CLOSING.offMs / 2)).toBeGreaterThan(0)
    expect(at('lightsOut', last + CLOSING.offMs / 2)).toBeLessThan(1)
    expect(at('lightsOut', last + CLOSING.offMs)).toBe(0)
    expect(at('results', last + 5000)).toBe(0)
    // Not knowing when the lights went out, it's off; with reduced motion, off at once.
    expect(at('lightsOut', null)).toBe(0)
    expect(at('results', null)).toBe(0)
    expect(at('lightsOut', 0, true)).toBe(0)
  })

  it('is off in the morning, and the same on both screens', () => {
    expect(signGlow(day('beforeOpening', null), CONFIG, moment())).toBe(0)
    expect(signGlow(day('open', open - 100), CONFIG, moment())).toBe(0)
    const onAt = Math.round(open * (1 - SIGN_DUSK))
    for (let t = 0; t < 30; t++) {
      const state = day('open', onAt - t)
      expect(signGlow(state, CONFIG, moment())).toBe(signGlow({ ...state }, CONFIG, moment()))
    }
  })
})

describe('its light on the ground', () => {
  it('stays a number over the whole ground, in any store and window', () => {
    // From the sign's face, the ground runs at most its whole size either way (`HORIZON` is half).
    for (const rate of Object.values(SIGN_FADE)) {
      for (let back = -2 * HORIZON - 10; back <= 2 * HORIZON + 10; back += 0.25) {
        // As the shader holds it (32 bits), and as it's used: times a mask that's nought there.
        const fade = Math.fround(signFade(back, rate))
        expect(Number.isFinite(fade)).toBe(true)
        expect(fade).toBeGreaterThanOrEqual(0)
        expect(fade).toBeLessThanOrEqual(1)
        expect(Number.isNaN(0 * fade)).toBe(false)
      }
      expect(signFade(-40, rate)).toBe(1)
      expect(signFade(0, rate)).toBe(1)
      expect(signFade(3, rate)).toBeLessThan(signFade(1, rate))
    }
    // The shader's sums are the same, held at the face.
    expect(SIGN_FADE_GLSL).toContain('exp(-max(back, 0.0) * rate)')
  })
})
