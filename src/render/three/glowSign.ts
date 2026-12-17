import {
  openTicks,
  secondsToTicks,
  tileAt,
  type Config,
  type DayState,
  type StoreLayout,
} from '@/src/sim'
import { isBackWall, ledgePlant } from '../scene'
import { entranceDoorways } from '../storeDecor'
import { lampSwitch } from '../closing'

/*
 * The store's glowing sign (7.5 of the characters plan): its name in lit letters along the front of
 * the low wall by the door, facing the street. It's the store's own, on its own wall, so it stands in
 * front of nothing, and the wet road mirrors the store's front (the camera looks over the street at
 * it), so that's where its light lies on a wet evening. The shops across the street face away from
 * the road: their signs could never show in it. Where it goes and how it lights, pure and tested;
 * `glowSignView.ts` builds it.
 *
 * It flickers on at dusk, once (not a strobe; none with reduced motion), and goes off as the last
 * lamp does at lights out, all by the day's state and the game's time, so both screens agree.
 */

/** Where the sign goes: along the store's front (tiles, the sim's x), on the face at `y`. */
export interface SignSpot {
  x0: number
  x1: number
  /** The low wall's outer face, in tiles south. */
  y: number
}

/** How many wall tiles the sign spans, and how far in from their ends it stops. */
export const SIGN_TILES = { most: 2, inset: 0.1 } as const

/**
 * Where the sign goes in `layout`: along the low front wall (the south edge), on the tiles nearest a
 * door without a potted plant (`ledgePlant`) or a door beside them, east of the first door if
 * there's room, else west; away from the corners. The same tiles as the store grows (its
 * expansions only add to the east). `null` if no stretch of wall is long enough.
 */
export function planGlowSign(layout: StoreLayout): SignSpot | null {
  const y = layout.height - 1
  const door = entranceDoorways(layout).find((d) => d.y === y)
  if (!door) return null
  const free = (x: number) =>
    tileAt(layout, x, y)?.kind === 'wall' &&
    !isBackWall(x, y) &&
    !ledgePlant(layout, x, y) &&
    tileAt(layout, x - 1, y)?.kind !== 'entrance' &&
    tileAt(layout, x + 1, y)?.kind !== 'entrance' &&
    // Not the corner: the low wall turns north there.
    x < layout.width - 1 &&
    tileAt(layout, x + 1, y)?.kind === 'wall'
  const run = (from: number, way: 1 | -1) => {
    let x = from
    while (x >= 0 && x < layout.width && !free(x) && Math.abs(x - from) < 3) x += way
    const start = x
    let length = 0
    while (length < SIGN_TILES.most && free(x + way * length)) length++
    return { start, length }
  }
  const tryWay = (way: 1 | -1): SignSpot | null => {
    const from = way > 0 ? door.x + door.width : door.x - 1
    const { start, length } = run(from, way)
    if (length < SIGN_TILES.most) return null
    const [a, b] = way > 0 ? [start, start + length] : [start - length + 1, start + 1]
    return { x0: a + SIGN_TILES.inset, x1: b - SIGN_TILES.inset, y: y + 1 }
  }
  return tryWay(1) ?? tryWay(-1)
}

/** The share of the open day after which it's dusk and the sign comes on. */
export const SIGN_DUSK = 0.7

/**
 * How long the sign has been on (ms of game time), `alpha` ticks past `day`'s state, or `null` while
 * it's off: before dusk and before opening. From the day's phase and ticks left, so both screens
 * agree. (At lights out and the results it's been on a while: `signGlow` turns it off.)
 */
export function signOnFor(
  day: Pick<DayState, 'phase' | 'ticksLeft'>,
  config: Config,
  alpha = 0
): number | null {
  const onAt = openTicks(config) * (1 - SIGN_DUSK)
  const ms = (ticks: number) => (ticks * 1000) / config.tickRate
  switch (day.phase) {
    case 'beforeOpening':
      return null
    case 'open': {
      if (day.ticksLeft === null) return ms(onAt)
      const since = onAt - day.ticksLeft + alpha
      return since < 0 ? null : ms(since)
    }
    case 'afterHours': {
      const after = secondsToTicks(config.days.afterHoursSeconds, config)
      return ms(onAt + after - (day.ticksLeft ?? 0) + alpha)
    }
    default:
      return ms(onAt + secondsToTicks(config.days.afterHoursSeconds, config))
  }
}

/**
 * The flicker as it comes on: lit a moment, dark, then on for good, warming up to full. One flicker,
 * not a strobe. Each step: from when (ms after it came on), and how bright (0..1).
 */
export const SIGN_FLICKER: readonly (readonly [number, number])[] = [
  [0, 0.85],
  [110, 0.06],
  [280, 0.7],
]
/** From the last step of the flicker to full brightness (ms). */
export const SIGN_WARM_MS = 450

/** How bright the sign is (0..1) `sinceMs` after it came on: at once with reduced motion (`still`). */
export function signFlicker(sinceMs: number, still: boolean): number {
  if (sinceMs < 0) return 0
  if (still) return 1
  let level = 0
  let from = 0
  for (const [at, bright] of SIGN_FLICKER) {
    if (sinceMs < at) return level
    level = bright
    from = at
  }
  return level + (1 - level) * Math.min(1, (sinceMs - from) / SIGN_WARM_MS)
}

/** What `signGlow` goes by besides the day. */
export interface SignMoment {
  /** How far past the state this frame is drawn (ticks, 0..1). */
  alpha: number
  /**
   * At closing time, how long ago the lights went out (ms of game time), or `null` (`lampsOutMs`).
   */
  lampsOutMs: number | null
  /** When the last lamp goes out after lights out (ms, `lampsOutTimes`'s latest). */
  lastLampMs: number
  still: boolean
}

/**
 * How bright the sign is this frame (0..1): off till dusk, flickering on then, and on through after
 * hours; at lights out it goes off with the last lamp (the one nearest the door, as whoever switched
 * them off goes out), and stays off through the results. Not knowing when the lights went out, it's
 * off then.
 */
export function signGlow(
  day: Pick<DayState, 'phase' | 'ticksLeft'>,
  config: Config,
  { alpha, lampsOutMs, lastLampMs, still }: SignMoment
): number {
  if (day.phase === 'lightsOut' || day.phase === 'results') {
    return lampsOutMs === null ? 0 : lampSwitch(lastLampMs, lampsOutMs, still)
  }
  const since = signOnFor(day, config, alpha)
  return since === null ? 0 : signFlicker(since, still)
}

/**
 * How the sign's light on the ground fades south of its face (per tile): its faint spill on the
 * pavement, and its longer reflection on wet ground.
 */
export const SIGN_FADE = { spill: 2.2, reflection: 0.55 } as const

/**
 * How much of the sign's light reaches the ground `back` tiles south of its face, fading at `rate`
 * (`SIGN_FADE`). North of the face it's full, not more: the ground runs far behind the store, and
 * growing there it would overflow (in a shader, to infinity, and nought times that is no number,
 * which blacks out what the glow spreads it over).
 */
export function signFade(back: number, rate: number): number {
  return Math.exp(-Math.max(back, 0) * rate)
}

/** `signFade` for the shaders. */
export const SIGN_FADE_GLSL = /* glsl */ `
  float signFade(float back, float rate) { return exp(-max(back, 0.0) * rate); }
`
