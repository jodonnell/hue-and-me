/*
 * The seasons outside the 3D store (7.3 of the characters plan): blossom, green leaves, orange
 * leaves, then bare branches, going round by the day's number, which both players share. Only
 * looks. Pure, no three.js.
 */

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const
export type Season = (typeof SEASONS)[number]

/**
 * Days in each season. A sitting of an hour or so plays about ten days, so it sees two or three
 * seasons, and a game of twenty-odd days goes round the year at least once.
 */
export const SEASON_DAYS = 4

/** The season on day `day` (the first is 1): spring first. */
export function seasonOn(day: number): Season {
  const days = Math.max(0, Math.floor(day) - 1)
  return SEASONS[Math.floor(days / SEASON_DAYS) % SEASONS.length]
}

/** The trees' leaves in each season (a colour, 0xRRGGBB), or `null` for bare branches. */
export const LEAVES: Record<Season, number | null> = {
  // Blossom, a dusty pink in the street's dark.
  spring: 0xb5899a,
  summer: 0x46703d,
  autumn: 0xa85a28,
  winter: null,
}
