import { openTicks, secondsToTicks, type Config, type DayPhase, type DayState } from '@/src/sim'

/*
 * The wall clock's time (characters 1.6), from the business day. Pure: the 3D clock only turns its
 * hands to it (`three/wallClock.ts`). Plain decoration: the HUD's clock is the one to read.
 *
 * The store keeps shop hours, nine to five: the hands stand at nine before opening, go round to
 * five through the opening period, on to six through after hours, and stay at six at lights out and
 * over the results. Between days they go on round to nine.
 */

/** Hours on the clock (on a 24-hour day): opening, closing, and the end of after hours. */
export const SHOP_HOURS = { opens: 9, closes: 17, home: 18 } as const

/** How fast the hands sweep forward to a time they jumped to (clock hours a second). */
const SWEEP = 6

/** The time on the clock for `day`, with `ticksLeft` allowed to be part of a tick. */
export function clockHours(day: Readonly<DayState>, config: Config): number {
  return hoursAt(day.phase, day.ticksLeft, config)
}

function hoursAt(phase: DayPhase, ticksLeft: number | null, config: Config): number {
  const { opens, closes, home } = SHOP_HOURS
  switch (phase) {
    case 'beforeOpening':
      return opens
    case 'open':
      return opens + (closes - opens) * done(ticksLeft, openTicks(config))
    case 'afterHours':
      return (
        closes +
        (home - closes) * done(ticksLeft, secondsToTicks(config.days.afterHoursSeconds, config))
      )
    case 'lightsOut':
    case 'results':
      return home
  }
}

/** How much of a `total` ticks long period is over (none if the clock isn't running). */
function done(ticksLeft: number | null, total: number): number {
  return ticksLeft === null ? 0 : 1 - Math.min(1, Math.max(0, ticksLeft / total))
}

/**
 * The time between two states `alpha` of the way, so the hands move smoothly between ticks. Across a
 * change of phase it's the newer state's.
 */
export function clockHoursBetween(
  previous: Readonly<DayState>,
  current: Readonly<DayState>,
  alpha: number,
  config: Config
): number {
  const a = Math.min(1, Math.max(0, alpha))
  if (
    previous.phase !== current.phase ||
    previous.ticksLeft === null ||
    current.ticksLeft === null
  ) {
    return clockHours(current, config)
  }
  const ticksLeft = previous.ticksLeft + (current.ticksLeft - previous.ticksLeft) * a
  return hoursAt(current.phase, ticksLeft, config)
}

/**
 * Where the hands are after `deltaMs`, on a 12-hour face (0 up to 12), going to `target`: at once
 * when it's near or `still`, else forward round the face at `SWEEP`, as a clock being set does. A
 * target a little behind (a tick's rounding) is taken at once, not the long way round.
 */
export function followClock(shown: number, target: number, deltaMs: number, still: boolean) {
  const goal = wrap(target)
  const ahead = wrap(goal - shown)
  const step = (SWEEP * Math.max(0, deltaMs)) / 1000
  if (still || ahead <= step || ahead > 11.5) return goal
  return wrap(shown + step)
}

function wrap(hours: number): number {
  const h = hours % 12
  return h < 0 ? h + 12 : h
}

/** The turn of each hand, clockwise from twelve, in radians. */
export interface HandTurns {
  hour: number
  minute: number
}

/** The hands' turns for `hours` on the face (written into `into`, if given, to make nothing new). */
export function handTurns(hours: number, into: HandTurns = { hour: 0, minute: 0 }): HandTurns {
  const h = wrap(hours)
  into.hour = (h / 12) * Math.PI * 2
  into.minute = (h % 1) * Math.PI * 2
  return into
}
