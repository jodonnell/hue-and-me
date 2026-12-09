import {
  CONFIG,
  complexity,
  paintTarget,
  recipeOunces,
  recipeUnits,
  recipeParts,
  sellingPrice,
  type IngredientId,
  type CatalogColor,
  type Config,
  type Ounces,
  type SheenId,
  type UnlockGroup,
} from '@/src/sim'

/*
 * The color book (the Mixing spec): each player's own searchable list of the catalog, with every
 * color's recipe and price. The book is a local reference only (never sim state, never sent to
 * the partner, never fills in the mixer); these pure functions decide what it lists and in what
 * order, so the UI only draws them. Presentation only, so they live here rather than in `sim`;
 * prices and recipes come from `sim`.
 */

/** One color as the book shows it. */
export interface ColorBookEntry {
  color: CatalogColor
  /** The recipe as the book shows it: parts per ingredient (7.1; 0 for ingredients not used). */
  parts: Record<IngredientId, number>
  /** The recipe scaled to a full can, in hundredths of an ounce (for the swatch and price). */
  ounces: Ounces
  /** Number of different ingredients. */
  complexity: number
  /** Whether the players can make and sell it yet. */
  unlocked: boolean
  /** When it unlocks (for a locked color's note). */
  unlockGroup: UnlockGroup
  /** Whether this player pinned it. */
  pinned: boolean
  /** Selling price with the chosen sheen, in whole dollars (the Pricing spec). */
  price: number
}

export interface ColorBookQuery {
  /** What the player typed: matched against codes and names (see `colorMatchesSearch`). */
  search: string
  /** Unlocked color codes (`GameState.unlocks.colors`). */
  unlockedColors: readonly string[]
  /** This player's pinned color codes, oldest first. */
  pins: readonly string[]
  /** The sheen prices are shown for. */
  sheen: SheenId
  /** Whether locked colors are listed (marked) or left out. Default: listed. */
  showLocked?: boolean
}

/** Lower case letters and digits only: "BLU-02" → "blu02", "Sky Blue" → "skyblue". */
export function normalizeSearch(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

/**
 * Whether a color matches what the player typed: every word of the search (split at spaces and
 * punctuation) must appear in its code or its name, ignoring case, spaces and dashes. So "blu02",
 * "BLU-02", "blu 02", "sky", "sky blue" and "skyblue" all find BLU-02 Sky Blue. An empty search
 * matches everything.
 */
export function colorMatchesSearch(color: Readonly<CatalogColor>, search: string): boolean {
  const words = search
    .split(/[^\p{L}\p{N}]+/u)
    .map(normalizeSearch)
    .filter((word) => word.length > 0)
  if (words.length === 0) return true
  const code = normalizeSearch(color.code)
  const name = normalizeSearch(color.name)
  const whole = normalizeSearch(search)
  // "blu02" typed as one word matches the code even though it spans the dash.
  if (code.includes(whole) || name.includes(whole)) return true
  return words.every((word) => code.includes(word) || name.includes(word))
}

/**
 * What the book lists for a search: matching colors, pinned ones first (in the order they were
 * pinned), then unlocked colors, then locked ones (marked, or left out with `showLocked: false`),
 * each group in catalog order. Prices come from `sellingPrice`, never worked out elsewhere.
 */
export function colorBookEntries(query: ColorBookQuery, config: Config = CONFIG): ColorBookEntry[] {
  const unlocked = new Set(query.unlockedColors)
  const pinOrder = new Map(query.pins.map((code, index) => [code, index]))
  const showLocked = query.showLocked ?? true
  const entries = config.colors
    .filter((color) => colorMatchesSearch(color, query.search))
    .map((color): ColorBookEntry => {
      const ounces = recipeOunces(color, config)
      return {
        color,
        parts: recipeParts(color),
        ounces,
        complexity: complexity(ounces),
        unlocked: unlocked.has(color.code),
        unlockGroup: color.unlockGroup,
        pinned: pinOrder.has(color.code),
        // Every catalog recipe is a full can, so it always has a price.
        price:
          sellingPrice(paintTarget(color, recipeUnits(config), config), query.sheen, config) ?? 0,
      }
    })
    .filter((entry) => showLocked || entry.unlocked || entry.pinned)
  const rank = (entry: ColorBookEntry) => (entry.pinned ? 0 : entry.unlocked ? 1 : 2)
  const catalogIndex = new Map(config.colors.map((color, index) => [color.code, index]))
  return entries.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (pinOrder.get(a.color.code) ?? 0) - (pinOrder.get(b.color.code) ?? 0) ||
      (catalogIndex.get(a.color.code) ?? 0) - (catalogIndex.get(b.color.code) ?? 0)
  )
}
