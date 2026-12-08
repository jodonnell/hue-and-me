import type { Seat, SeatNet } from '@/src/session'
import { CONFIG, type Config } from '@/src/sim'

/*
 * Test shortcuts in the page address, read once when the app opens:
 *
 * - `?solo`: a one-player game in this browser (one keyboard player, the partner stands still).
 * - `?seat=1` / `?seat=2`: two tabs of one browser play together over `BroadcastChannel`; seat 1
 *   hosts. Add `&net=peer` to go over PeerJS instead.
 *
 * Anything else (unknown values, repeated or conflicting parameters) opens the main menu.
 *
 * In `vite dev` only, `&orders=2` (every order is 2 cans) or `&orders=1-3` (1 to 3 cans) changes
 * the order size of a `?solo` or `?seat` game, to try multi-can orders before days unlock them.
 */

export type StartMode =
  { kind: 'menu' } | { kind: 'solo' } | { kind: 'seat'; seat: Seat; net: SeatNet }

/** The parameters the shortcuts use. */
export const START_PARAMS = ['solo', 'seat', 'net'] as const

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
  const [solo, seat, net] = START_PARAMS.map((name) => params.getAll(name))
  if (solo.length + seat.length + net.length === 0) return MENU
  // Each at most once.
  if (solo.length > 1 || seat.length > 1 || net.length > 1) return MENU

  if (solo.length === 1) {
    return seat.length === 0 && net.length === 0 && SOLO_VALUES.has(solo[0])
      ? { kind: 'solo' }
      : MENU
  }
  if (seat.length === 0) return MENU
  const seatNumber = seat[0] === '1' ? 1 : seat[0] === '2' ? 2 : null
  const seatNet = net.length === 0 ? 'tabs' : Object.hasOwn(NETS, net[0]) ? NETS[net[0]] : null
  if (!seatNumber || !seatNet) return MENU
  return { kind: 'seat', seat: seatNumber, net: seatNet }
}

/** Parameters removed with the shortcuts when leaving a shortcut game. */
const CLEARED_PARAMS = [...START_PARAMS, 'orders']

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

/**
 * The game config for a shortcut game: `config` with the order size from `&orders=` when `dev`
 * (`import.meta.env.DEV`), otherwise `config` unchanged.
 */
export function devConfigFromUrl(pageUrl: string, dev: boolean, config: Config = CONFIG): Config {
  const orderSize = dev ? orderSizeFromUrl(pageUrl) : null
  if (!orderSize) return config
  return { ...config, customers: { ...config.customers, orderSize } }
}
