import {
  secondsToTicks,
  type Config,
  type DayPhase,
  type GameState,
  type StoreLayout,
} from '@/src/sim'
import type { Ambience } from './lighting'
import { entranceDoorways, planLamps } from './storeDecor'

/*
 * Closing time (characters 4.4 and 4.5), planned without WebGL so it can be tested: at lights out the
 * wall lamps go off one by one, the one furthest from a door first and the one nearest last, as if
 * someone were walking out switching them off; the store stays dark a moment, and then the results'
 * light comes up. Everything goes by the game's time and the layout, so both screens agree.
 */

export const CLOSING = {
  /** How long a lamp takes to go out once switched off (a bulb dims quickly, not at once), in ms. */
  offMs: 220,
  /** The least time between one lamp and the next, so each is seen to go. */
  leastGapMs: 170,
  /** Between lamps, for each tile nearer a door the next one is: as if walked. */
  msPerTile: 110,
  /** The last lamp goes off by then, however big the store (gaps shrink to fit). */
  mostMs: 1900,
  /** How long the store stays dark after the last lamp before the results' light comes up. */
  darkMs: 1000,
  /**
   * Seen jump from after hours (or lights out) to the results no longer than this (ticks): the screen
   * saw the day end, and knows when. After a longer gap (a hidden tab, a reconnect) it's over already.
   */
  seenTicks: 20,
} as const

/** Where a lamp is, in tiles (as the store's floor goes): just out from its wall, over its tile. */
function lampTile(face: 'south' | 'east', along: number): { x: number; y: number } {
  return face === 'south' ? { x: along + 0.5, y: 1.3 } : { x: 1.3, y: along + 0.5 }
}

/**
 * When each wall lamp (`planLamps`' order) goes off, in ms after lights out: the one furthest from
 * its nearest door at once (with the switch's click), then the rest nearer and nearer, further apart
 * the further between them, all within `CLOSING.mostMs`. Ties go in `planLamps`' order.
 */
export function lampsOutTimes(layout: StoreLayout): number[] {
  const doors = entranceDoorways(layout).map((d) => ({ x: d.x + d.width / 2, y: d.y + 0.5 }))
  const far = planLamps(layout).map(({ face, along }) => {
    const lamp = lampTile(face, along)
    let nearest = doors.length === 0 ? 0 : Infinity
    for (const door of doors)
      nearest = Math.min(nearest, Math.hypot(lamp.x - door.x, lamp.y - door.y))
    return nearest
  })
  const order = far.map((_, i) => i).sort((a, b) => far[b] - far[a] || a - b)
  const gaps = order.map((lamp, k) =>
    k === 0 ? 0 : Math.max(CLOSING.leastGapMs, (far[order[k - 1]] - far[lamp]) * CLOSING.msPerTile)
  )
  const total = gaps.reduce((sum, gap) => sum + gap, 0)
  const fit = total > CLOSING.mostMs ? CLOSING.mostMs / total : 1
  const times = new Array<number>(far.length)
  let at = 0
  order.forEach((lamp, k) => {
    at += gaps[k] * fit
    times[lamp] = at
  })
  return times
}

/** When the last lamp is out, in ms after lights out (0 with none). */
export function lampsOutEnd(times: readonly number[]): number {
  return times.length === 0 ? 0 : Math.max(...times) + CLOSING.offMs
}

/**
 * How on a lamp switched off `offAtMs` after lights out is, `sinceMs` after it (1 on, 0 off): it dims
 * quickly over `CLOSING.offMs`. With `still` (reduced motion) every lamp is off at once.
 */
export function lampSwitch(offAtMs: number, sinceMs: number, still: boolean): number {
  if (still) return sinceMs >= 0 ? 0 : 1
  const t = (sinceMs - offAtMs) / CLOSING.offMs
  if (t <= 0) return 1
  if (t >= 1) return 0
  return (1 - t) ** 2
}

/**
 * How dark closing time is `sinceMs` after lights out (0 the light of after hours, 1 of lights out),
 * from how many lamps are out (`times`, `lampsOutTimes`); or `null` when it's not closing time and the
 * day phase has its own light. That's at lights out, and at the results until the store has been dark
 * for `CLOSING.darkMs` after the last lamp. Not knowing when the lights went out (`sinceMs` null),
 * lights out is simply dark and the results have their own light.
 */
export function closingDark(
  phase: DayPhase,
  sinceMs: number | null,
  times: readonly number[],
  still: boolean
): number | null {
  if (phase !== 'lightsOut' && phase !== 'results') return null
  if (sinceMs === null) return phase === 'lightsOut' ? 1 : null
  if (phase === 'results' && sinceMs >= lampsOutEnd(times) + CLOSING.darkMs) return null
  if (times.length === 0) return sinceMs >= 0 ? 1 : 0
  let off = 0
  for (const at of times) off += 1 - lampSwitch(at, sinceMs, still)
  return off / times.length
}

/** `out` = `k` (0..1) of the way from light `a` to light `b`. */
export function mixAmbience(a: Ambience, b: Ambience, k: number, out: Ambience): Ambience {
  out.brightness = a.brightness + (b.brightness - a.brightness) * k
  out.red = a.red + (b.red - a.red) * k
  out.green = a.green + (b.green - a.green) * k
  out.blue = a.blue + (b.blue - a.blue) * k
  out.lamps = a.lamps + (b.lamps - a.lamps) * k
  out.sun = a.sun + (b.sun - a.sun) * k
  return out
}

/**
 * How long the results have been lit at game time `nowMs` (ms): from when they showed, or once the
 * results' light came up after the lamps went out (`times` as `lampsOutTimes`), whichever is later,
 * which the players' cheering goes by (4.5). `Infinity` at results this screen didn't see come (it's
 * long over), and `null` at any other part of the day.
 */
export function resultsLitMs(
  phase: DayPhase,
  { lightsOutMs, resultsMs }: Readonly<ClosingTimes>,
  times: readonly number[],
  nowMs: number
): number | null {
  if (phase !== 'results') return null
  if (resultsMs === null) return Infinity
  const lit = lightsOutMs === null ? resultsMs : lightsOutMs + lampsOutEnd(times) + CLOSING.darkMs
  return nowMs - Math.max(resultsMs, lit)
}

/** When the day ended, as this screen knows it (game ms, by the ticks: `tick * 1000 / tickRate`). */
export interface ClosingTimes {
  /** When the lights went out, or `null` if not known (another part of the day, or not seen). */
  lightsOutMs: number | null
  /** When the results showed, or `null` if not known. */
  resultsMs: number | null
}

export interface ClosingClock {
  /** Follows the state drawn; returns the same object each call, updated. */
  update(state: Pick<GameState, 'tick' | 'day'>): Readonly<ClosingTimes>
}

/**
 * Keeps when the day ended. At lights out that's known from its own timer (`ticksLeft` counts down
 * from `lightsOutSeconds`), the same on every screen, whenever it joined. The results don't say when
 * they came, so it's when this screen first saw them, if it saw the day just before (within
 * `CLOSING.seenTicks`: a screen that skipped a one-tick lights out puts it a tick before); a screen
 * that joined at the results, or came back after a long gap, knows neither.
 */
export function createClosingClock(config: Config): ClosingClock {
  const ms = (tick: number) => (tick * 1000) / config.tickRate
  const lightsOutTicks = secondsToTicks(config.days.lightsOutSeconds, config)
  const times: ClosingTimes = { lightsOutMs: null, resultsMs: null }
  /** The state last followed (`seen` false before the first), kept in place each frame. */
  const last: { seen: boolean; tick: number; day: number; phase: DayPhase } = {
    seen: false,
    tick: 0,
    day: 0,
    phase: 'beforeOpening',
  }
  return {
    update({ tick, day }) {
      const seen = last.seen
      const [before, beforeDay, beforePhase] = [last.tick, last.day, last.phase]
      last.seen = true
      last.tick = tick
      last.day = day.number
      last.phase = day.phase
      if (seen && beforeDay === day.number && beforePhase === day.phase && before <= tick) {
        return times
      }
      // (A new phase, day or game.)
      const justBefore =
        seen && beforeDay === day.number && tick >= before && tick - before <= CLOSING.seenTicks
      if (day.phase === 'lightsOut') {
        const ticksLeft = day.ticksLeft ?? lightsOutTicks
        times.lightsOutMs = ms(tick - (lightsOutTicks - ticksLeft))
        times.resultsMs = null
      } else if (day.phase === 'results') {
        const fromLightsOut =
          justBefore && beforePhase === 'lightsOut' && times.lightsOutMs !== null
        const fromAfterHours = justBefore && beforePhase === 'afterHours'
        if (fromAfterHours) times.lightsOutMs = ms(tick - 1)
        else if (!fromLightsOut) times.lightsOutMs = null
        times.resultsMs = fromLightsOut || fromAfterHours ? ms(tick) : null
      } else {
        times.lightsOutMs = times.resultsMs = null
      }
      return times
    },
  }
}

/** A box on the canvas, in its pixels. */
export interface CanvasBox {
  x: number
  y: number
  width: number
  height: number
}

/**
 * How far to move the store down the screen (canvas pixels) at the results, so the players
 * (`boxes`, each one's figure) stand clear below the results panel (`cover`) while they cheer or
 * slump (4.5): as far as gets the highest of those behind it `margin` under it, but never so far
 * that anyone's feet go off the bottom of the `view`. Anyone already off the view (a partner out of
 * a following camera's sight) counts for neither. 0 when nobody is behind it, or when the panel
 * leaves no room under it for a figure (a tall tab, as Arrange's).
 */
export function resultsLift(
  boxes: readonly CanvasBox[],
  cover: CanvasBox,
  view: { width: number; height: number },
  margin: number
): number {
  const under = cover.y + cover.height + margin
  let needed = 0
  let room = Infinity
  for (const box of boxes) {
    const seen =
      box.x < view.width && box.x + box.width > 0 && box.y < view.height && box.y + box.height > 0
    if (!seen) continue
    if (under + box.height > view.height - margin) return 0
    room = Math.min(room, view.height - margin - (box.y + box.height))
    const across = box.x < cover.x + cover.width && box.x + box.width > cover.x
    if (across && box.y < under) needed = Math.max(needed, under - box.y)
  }
  return Math.max(0, Math.min(needed, room))
}
