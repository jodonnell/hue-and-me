import type { Seat, SeatNet } from '@/src/session'
import { CONFIG, type Config } from '@/src/sim'
import { SEASONS, type Season } from '@/src/render/three/seasons'
import { WEATHERS, type Weather } from '@/src/render/three/weather'

/*
 * Test shortcuts in the page address, read once when the app opens:
 *
 * - `?solo`: a one-player game in this browser (one keyboard player, the partner stands still).
 * - `?seat=1` / `?seat=2`: two tabs of one browser play together over `BroadcastChannel`; seat 1
 *   hosts. Add `&net=peer` to go over PeerJS instead.
 * - `&tutorial` with either plays the tutorial (5.5) instead (only seat 1's counts: it hosts);
 *   `?tutorial` alone is the solo tutorial.
 *
 * Anything else (unknown values, repeated or conflicting parameters) opens the main menu.
 *
 * In `vite dev` only, `&orders=2` (every order is 2 cans) or `&orders=1-3` (1 to 3 cans) changes
 * the order size of a `?solo` or `?seat` game, to try multi-can orders before days unlock them;
 * `&day=N` starts a new game on day N (1 to 999), and `&daylen=S` shortens the open period to S
 * seconds (10 to 600; after hours becomes a quarter of that, at least 5 s and at most the usual);
 * `&broke` starts a new game with no cash and no supplies, to try the emergency supplier credit;
 * `&stress=N` (1 to 60) keeps N customers in the store while it's open, to measure the frame rate
 * (see `stressArrival` in `src/sim/customers.ts` and `scripts/perf-stress.mjs`); `&quality=N` (0 to
 * 4) draws the 3D store at one quality instead of going by how quick the frames are;
 * `&weather=rain` (or `clear`, `cloudy`, `storm`, `fog`, `snow`) sets the weather outside, and
 * `&season=winter` (or `spring`, `summer`, `autumn`) the season (its weather, unless given); `&poses`
 * lines up people in every pose and face on the 3D store's floor (`src/render/three/poseLineUp.ts`).
 */

export type StartMode =
  | { kind: 'menu' }
  | { kind: 'solo'; tutorial?: true }
  | { kind: 'seat'; seat: Seat; net: SeatNet; tutorial?: true }

/** The parameters the shortcuts use. */
export const START_PARAMS = ['solo', 'seat', 'net', 'tutorial'] as const

const MENU: StartMode = { kind: 'menu' }

/** `?solo` takes no value, but `?solo=1` and `?solo=true` are read the same way. */
const SOLO_VALUES = new Set(['', '1', 'true'])

const NETS: Record<string, SeatNet> = { tabs: 'tabs', peer: 'peer' }

/** How the app should start, from the page address. */
export function startModeFromUrl(pageUrl: string): StartMode {
  let params: URLSearchParams
  try {
    params = new URL(pageUrl).searchParams
  } catch {
    return MENU
  }
  const [solo, seat, net, tutorial] = START_PARAMS.map((name) => params.getAll(name))
  if (solo.length + seat.length + net.length + tutorial.length === 0) return MENU
  // Each at most once.
  if (solo.length > 1 || seat.length > 1 || net.length > 1 || tutorial.length > 1) return MENU
  if (tutorial.length === 1 && !SOLO_VALUES.has(tutorial[0])) return MENU
  const withTutorial = tutorial.length === 1 ? { tutorial: true as const } : {}

  if (solo.length === 1 || (tutorial.length === 1 && seat.length === 0 && net.length === 0)) {
    return seat.length === 0 && net.length === 0 && (solo.length === 0 || SOLO_VALUES.has(solo[0]))
      ? { kind: 'solo', ...withTutorial }
      : MENU
  }
  if (seat.length === 0) return MENU
  const seatNumber = seat[0] === '1' ? 1 : seat[0] === '2' ? 2 : null
  const seatNet = net.length === 0 ? 'tabs' : Object.hasOwn(NETS, net[0]) ? NETS[net[0]] : null
  if (!seatNumber || !seatNet) return MENU
  return { kind: 'seat', seat: seatNumber, net: seatNet, ...withTutorial }
}

/** Parameters removed with the shortcuts when leaving a shortcut game. */
const CLEARED_PARAMS = [...START_PARAMS, 'orders', 'day', 'daylen', 'broke', 'cash', 'stress']

/** The page address without the shortcut parameters (so a reload opens the menu). */
export function withoutStartParams(pageUrl: string): string {
  const url = new URL(pageUrl)
  for (const name of CLEARED_PARAMS) url.searchParams.delete(name)
  return url.toString()
}

/** Whether the page address has any shortcut parameter. */
export function hasStartParams(pageUrl: string): boolean {
  try {
    const params = new URL(pageUrl).searchParams
    return CLEARED_PARAMS.some((name) => params.has(name))
  } catch {
    return false
  }
}

/** Most cans `&orders=` may ask for (the Mixing spec's largest orders). */
const MAX_ORDER_SIZE = 3

/**
 * The order size from `&orders=N` or `&orders=A-B` (1 to 3 cans, A <= B), or `null` if it's
 * missing, repeated or invalid. Only `vite dev` reads it (see `devConfigFromUrl`).
 */
export function orderSizeFromUrl(pageUrl: string): { min: number; max: number } | null {
  let values: string[]
  try {
    values = new URL(pageUrl).searchParams.getAll('orders')
  } catch {
    return null
  }
  if (values.length !== 1) return null
  const match = /^([1-9])(?:-([1-9]))?$/.exec(values[0])
  if (!match) return null
  const min = Number(match[1])
  const max = match[2] === undefined ? min : Number(match[2])
  if (min > max || max > MAX_ORDER_SIZE) return null
  return { min, max }
}

/** A whole number from `&name=` within [min, max], or `null` if missing, repeated or invalid. */
function wholeParam(pageUrl: string, name: string, min: number, max: number): number | null {
  let values: string[]
  try {
    values = new URL(pageUrl).searchParams.getAll(name)
  } catch {
    return null
  }
  if (values.length !== 1 || !/^[1-9][0-9]{0,5}$/.test(values[0])) return null
  const value = Number(values[0])
  return value >= min && value <= max ? value : null
}

/** The starting day from `&day=N` (1 to 999), or `null`. Only `vite dev` reads it. */
export function startDayFromUrl(pageUrl: string): number | null {
  return wholeParam(pageUrl, 'day', 1, 999)
}

/** The open period from `&daylen=S` (10 to 600 seconds), or `null`. Only `vite dev` reads it. */
export function dayLengthFromUrl(pageUrl: string): number | null {
  return wholeParam(pageUrl, 'daylen', 10, 600)
}

/** The starting cash from `&cash=N` (1 to 999999 dollars), or `null`. Only `vite dev` reads it. */
export function startCashFromUrl(pageUrl: string): number | null {
  return wholeParam(pageUrl, 'cash', 1, 999_999)
}

/**
 * The stress fill from `&stress=N` (1 to `debug.maxStressCustomers` customers), or `null`. Only
 * `vite dev` reads it.
 */
export function stressCustomersFromUrl(pageUrl: string): number | null {
  return wholeParam(pageUrl, 'stress', 1, CONFIG.debug.maxStressCustomers)
}

/** Whether the page address has `&broke` (once, with no value or `1`). Only `vite dev` reads it. */
export function brokeFromUrl(pageUrl: string): boolean {
  try {
    const values = new URL(pageUrl).searchParams.getAll('broke')
    return values.length === 1 && SOLO_VALUES.has(values[0])
  } catch {
    return false
  }
}

/**
 * The game config for a shortcut game: when `dev` (`import.meta.env.DEV`), `config` with the
 * order size from `&orders=`, the starting day from `&day=`, the open period from `&daylen=`
 * (after hours shortened to match), a broke start from `&broke` and the starting cash from
 * `&cash=` (to try buying machines) and the stress fill from `&stress=`; otherwise `config`
 * unchanged.
 */
export function devConfigFromUrl(pageUrl: string, dev: boolean, config: Config = CONFIG): Config {
  if (!dev) return config
  const orderSize = orderSizeFromUrl(pageUrl)
  const startDay = startDayFromUrl(pageUrl)
  const openSeconds = dayLengthFromUrl(pageUrl)
  const broke = brokeFromUrl(pageUrl)
  const cash = startCashFromUrl(pageUrl)
  const stress = stressCustomersFromUrl(pageUrl)
  if (
    !orderSize &&
    startDay === null &&
    openSeconds === null &&
    !broke &&
    cash === null &&
    stress === null
  ) {
    return config
  }
  let next: Config = config
  if (stress !== null) next = { ...next, debug: { ...next.debug, stressCustomers: stress } }
  if (cash !== null) next = { ...next, pricing: { ...next.pricing, startingCash: cash } }
  if (broke) next = { ...next, debug: { ...next.debug, startBroke: true } }
  if (orderSize) next = { ...next, customers: { ...next.customers, orderSize } }
  if (startDay !== null) next = { ...next, debug: { ...next.debug, startDay } }
  if (openSeconds !== null) {
    const afterHoursSeconds = Math.min(
      config.days.afterHoursSeconds,
      Math.max(5, Math.round(openSeconds / 4))
    )
    next = { ...next, days: { ...next.days, openSeconds, afterHoursSeconds } }
  }
  return next
}

/**
 * The weather to show every day from `&weather=rain` (any of `WEATHERS`), or `null` for each day's
 * own. Only `vite dev` reads it, to compare pictures.
 */
export function weatherFromUrl(pageUrl: string): Weather | null {
  try {
    const wanted = new URL(pageUrl).searchParams.get('weather')
    return WEATHERS.find((weather) => weather === wanted) ?? null
  } catch {
    return null
  }
}

/**
 * The season to show every day from `&season=winter` (any of `SEASONS`), or `null` for each day's
 * own. Only `vite dev` reads it, to compare pictures.
 */
export function seasonFromUrl(pageUrl: string): Season | null {
  try {
    const wanted = new URL(pageUrl).searchParams.get('season')
    return SEASONS.find((season) => season === wanted) ?? null
  } catch {
    return null
  }
}

/**
 * How many improvements the 3D store shows as bought (characters 9.1: from scruffy to smart) from
 * `&improvements=N` (0 to 99), or `null` for what the game has. Only `vite dev` reads it, to
 * compare pictures.
 */
export function improvementsFromUrl(pageUrl: string): number | null {
  try {
    const values = new URL(pageUrl).searchParams.getAll('improvements')
    return values.length === 1 && /^\d{1,2}$/.test(values[0]) ? Number(values[0]) : null
  } catch {
    return null
  }
}

/**
 * Whether to line up every pose and face in the 3D store (`&poses`, no value needed). Only
 * `vite dev` reads it, for screenshots.
 */
export function posesFromUrl(pageUrl: string): boolean {
  try {
    const values = new URL(pageUrl).searchParams.getAll('poses')
    return values.length === 1 && SOLO_VALUES.has(values[0])
  } catch {
    return false
  }
}

/**
 * The quality to draw the 3D store at from `&quality=N` (0, everything, to 4, the plainest: the
 * steps of `QUALITY_STEPS` in `src/render/three/quality.ts`), or `null` to leave it automatic. Only
 * `vite dev` reads it, to compare pictures.
 */
export function qualityFromUrl(pageUrl: string): number | null {
  try {
    const values = new URL(pageUrl).searchParams.getAll('quality')
    return values.length === 1 && /^[0-4]$/.test(values[0]) ? Number(values[0]) : null
  } catch {
    return null
  }
}
