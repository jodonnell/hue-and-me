import { CONFIG, type Config } from './config'

/*
 * The wall of colours (characters 9.2): the store remembers each colour it has sold, so its wall can
 * show a dab of each. A colour is a catalog colour (its code, as the order asked for it), whatever
 * its sheen or amount: a can that sells as Sky Blue adds Sky Blue. Each colour counts once, in the
 * order first sold, and the list stops growing at `CONFIG.colorWall.maxColors` (the first colours
 * sold stay). Colours are added only by a sale (`recordSale` in `ledger.ts`), as it's credited, so a
 * refused hand-over adds nothing and no colour is counted twice.
 */

/**
 * `sold` with `colors` added in turn: each one not there yet goes on the end, until the wall is
 * full. Returns `sold` itself when nothing is added.
 */
export function withColorsSold(
  sold: readonly string[],
  colors: readonly string[],
  config: Config = CONFIG
): string[] {
  const room = Math.max(0, config.colorWall.maxColors)
  let next: string[] | null = null
  for (const color of colors) {
    const list: readonly string[] = next ?? sold
    if (list.length >= room) break
    if (list.includes(color)) continue
    next = [...list, color]
  }
  return next ?? (sold as string[])
}

/** How to read a list of colours sold from untrusted data (see `readColorsSold`). */
export interface ColorsSoldReading {
  /**
   * A snapshot (`strict`) refuses a list with a colour the catalog doesn't have, one listed twice
   * or more than the wall holds: the sim never makes one. A save leaves such colours out (one
   * retired in tuning) and keeps the first that fit.
   */
  strict: boolean
  /** The longest list read at all (a save's bound against huge lists). Default the wall's size. */
  maxEntries?: number
}

/** Colours sold, read from untrusted data, or `null` if it isn't a list of colour codes. */
export function readColorsSold(
  value: unknown,
  config: Config,
  reading: ColorsSoldReading
): string[] | null {
  const room = Math.max(0, config.colorWall.maxColors)
  if (!Array.isArray(value) || value.length > (reading.maxEntries ?? room)) return null
  const codes = new Set(config.colors.map((c) => c.code))
  const colors: string[] = []
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'string') return null
    const known = codes.has(entry) && !colors.includes(entry)
    if (!known && reading.strict) return null
    if (known && colors.length < room) colors.push(entry)
  }
  if (reading.strict && colors.length !== value.length) return null
  return colors
}
