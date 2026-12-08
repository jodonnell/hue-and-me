import type { DayResults } from '@/src/sim'

/*
 * The small celebration at the day's results (the Audio spec's "subtle celebration"): a banner
 * naming the day's rating with paint splats bursting round it, more for a better rating. Worked
 * out here, pure, so it's the same every time and can be tested; `DayResultsView` draws it.
 * With reduced motion the splats are simply there (the page turns CSS animations off).
 */

export type Rating = DayResults['rating']

/** Splats per rating, the time they take to land in turn, and the paint they use (rendering only). */
export const CELEBRATION_CONFIG = {
  splats: { gold: 10, silver: 7, bronze: 5 },
  /** Delay between one splat landing and the next, in ms. */
  staggerMs: 70,
  /** Splat sizes, in rem, smallest to largest. */
  sizes: [1, 1.35, 1.7],
  /**
   * The banner's padding at each end, in rem (the CSS matches): splats stay inside it, in two
   * columns this far (rem) from the edge, so they never cover the title however narrow it is.
   */
  gutterRem: 4.5,
  columnsRem: [0.95, 2.75],
  colors: ['#e0473c', '#3b6fd8', '#f4c63d', '#3fa35b', '#d4489b', '#3cc4d6', '#f08a3c'],
} as const

/** What the banner says for each rating. */
const TITLES: Record<NonNullable<Rating>, string> = {
  gold: 'Masterpiece of a day!',
  silver: 'Great day!',
  bronze: 'Nice work!',
}

export interface Splat {
  /** Which end of the banner it lands at. */
  side: 'left' | 'right'
  /** Its centre's distance from that end, in rem (inside the banner's padding there). */
  inset: number
  /** Its centre's height in the banner, in percent. */
  top: number
  /** Diameter in rem. */
  size: number
  color: string
  /** Turn of the blob, in degrees, so they don't all look alike. */
  rotate: number
  delayMs: number
}

export interface Celebration {
  rating: NonNullable<Rating>
  title: string
  splats: Splat[]
}

/**
 * The celebration for a day's rating, or `null` for a day with no rating (nothing to
 * celebrate). Splats sit in the banner's padding at its two ends, never over its words.
 */
export function celebrationFor(rating: Rating): Celebration | null {
  if (rating === null) return null
  const { splats: counts, staggerMs, sizes, colors, columnsRem } = CELEBRATION_CONFIG
  const count = counts[rating]
  const splats: Splat[] = []
  for (let i = 0; i < count; i++) {
    // Alternate the left and right ends of the banner, in two columns down each end.
    const step = Math.floor(i / 2)
    splats.push({
      side: i % 2 === 0 ? 'left' : 'right',
      inset: columnsRem[step % columnsRem.length],
      top: 15 + ((step * 37 + (i % 2) * 23) % 70),
      size: sizes[(i * 7) % sizes.length],
      color: colors[(i * 3) % colors.length],
      rotate: (i * 67) % 360,
      delayMs: i * staggerMs,
    })
  }
  return { rating, title: TITLES[rating], splats }
}
