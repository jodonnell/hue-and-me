import {
  CONFIG,
  expansionsOwned,
  type Config,
  type GameState,
  type StoreLayout,
  type UpgradeId,
} from '@/src/sim'
import { hash2 } from './hash'
import { fitsOnBackWall } from './storeDecor'
import type { DecorFace } from './looks'

/*
 * From scruffy to smart (characters 9.1): the store opens a little worn, and is put right as the
 * team spends on it. Looks only: it goes by what the game state already holds, the store upgrades
 * bought and the expansions built, so both screens and a loaded save show the same store. Neither
 * can be undone, so the store never goes back to looking worn. Planned here without three.js, so
 * it can be tested.
 */

/** The signs of a worn store, in the order they're put right. */
export type WornThing = 'posters' | 'lamps' | 'paint' | 'sign'

export const WORN_THINGS: readonly WornThing[] = ['posters', 'lamps', 'paint', 'sign']

/**
 * How many improvements put each right: the posters go into frames, the bare bulbs get shades, the
 * chipped paint is touched up and the hand-lettered card is replaced by the sign painted on the
 * wall. Spread so the store changes over the first days and weeks: the cheapest upgrades are sold
 * from day 2, the expansions from day 13.
 */
export const PUT_RIGHT_AT: Readonly<Record<WornThing, number>> = {
  posters: 1,
  lamps: 3,
  paint: 5,
  sign: 8,
}

/** An upgrade that puts one thing right as soon as it's bought, whatever the count. */
const PUT_RIGHT_BY: Readonly<Partial<Record<WornThing, UpgradeId>>> = {
  // Better signage starts with the store's own sign.
  sign: 'signage',
}

/** How many improvements an expansion counts as: it's a bigger purchase than an upgrade's tier. */
export const EXPANSION_IMPROVEMENTS = 2

/** What's worn (`false`) and what's been put right (`true`). */
export type StoreCondition = Record<WornThing, boolean>

/** Everything put right: the plain store high contrast shows. */
export const SMART: Readonly<StoreCondition> = {
  posters: true,
  lamps: true,
  paint: true,
  sign: true,
}

/**
 * How many improvements the store has had: each tier of a store upgrade bought, and each expansion
 * built beyond the starting store's (`EXPANSION_IMPROVEMENTS` each). Machines and shelves don't
 * count: they can be sold again, and the store mustn't go back to looking worn.
 */
export function improvementsBought(
  state: Pick<GameState, 'upgrades' | 'layout'>,
  config: Config = CONFIG
): number {
  let tiers = 0
  // (Counted without making a list: a guest's upgrades are new with each snapshot.)
  for (const id in state.upgrades) tiers += Math.max(0, state.upgrades[id as UpgradeId] ?? 0)
  const expansions = Math.max(0, expansionsOwned(state.layout, config) - config.startingExpansions)
  return tiers + expansions * EXPANSION_IMPROVEMENTS
}

/**
 * The store's condition for `state`: each worn thing put right once enough improvements are
 * bought (`PUT_RIGHT_AT`), or its own upgrade (`PUT_RIGHT_BY`). Fills in `out` if given, so a
 * frame need make nothing. `count` stands in for the improvements bought (the dev-only
 * `&improvements=` address option).
 */
export function storeCondition(
  state: Pick<GameState, 'upgrades' | 'layout'>,
  config: Config = CONFIG,
  out: StoreCondition = { ...SMART },
  count: number = improvementsBought(state, config)
): StoreCondition {
  for (const thing of WORN_THINGS) {
    const by = PUT_RIGHT_BY[thing]
    out[thing] = count >= PUT_RIGHT_AT[thing] || (by !== undefined && (state.upgrades[by] ?? 0) > 0)
  }
  return out
}

/** A chip in the green panelling's paint, showing the older, paler coat (or the wood) under it. */
export interface PaintChip {
  /** Which back wall (as `DECOR_PLACES`): `south` is the north wall, `east` the west wall. */
  face: DecorFace
  /** Tiles along the wall, from its start. */
  along: number
  /** World pixels up from the floor, to its middle. */
  z: number
  /** Across, in tiles. */
  size: number
  /** 0..1, for its outline and what shows under it. */
  seed: number
}

/** Where chips may go on the panelling: clear of the skirting and the rail, in world pixels. */
export const CHIP_HEIGHTS = { low: 10, high: 38 } as const

/**
 * The chips in the panelling's paint in `layout`: up to three on most back wall tiles with floor in
 * front, mostly near the panelling's top and bottom edges, where paint gets knocked, placed by the
 * tile alone (so they stay put as the store grows, and both screens agree), none where a station
 * stands against the wall and would hide them.
 */
export function planPaintChips(layout: StoreLayout): PaintChip[] {
  const chips: PaintChip[] = []
  const runs: [DecorFace, number][] = [
    ['south', layout.width],
    ['east', layout.height],
  ]
  for (const [face, length] of runs) {
    for (let along = 1; along < length; along++) {
      if (!fitsOnBackWall(layout, face, along, 1) || stationAgainst(layout, face, along)) continue
      const salt = face === 'south' ? 0 : 50
      const count = Math.floor(hash2(along + salt, 7) * 3.4)
      for (let i = 0; i < count; i++) {
        const a = hash2(along * 3 + i + salt, 11)
        const b = hash2(along * 5 + i + salt, 23)
        const { low, high } = CHIP_HEIGHTS
        // Near the top or the bottom edge, now and then between.
        const share = b < 0.4 ? b * 0.4 : b < 0.8 ? 1 - (b - 0.4) * 0.4 : 0.3 + (b - 0.8) * 2
        chips.push({
          face,
          along: along + 0.14 + 0.72 * a,
          z: low + (high - low) * share,
          size: 0.07 + 0.08 * hash2(along + i * 13 + salt, 31),
          seed: hash2(along + salt, i + 41),
        })
      }
    }
  }
  return chips
}

/** Whether a station stands against this back wall tile. */
function stationAgainst(layout: StoreLayout, face: DecorFace, along: number): boolean {
  return layout.stations.some((s) =>
    face === 'south'
      ? s.y === 1 && along >= s.x && along < s.x + s.width
      : s.x === 1 && along >= s.y && along < s.y + s.height
  )
}

/**
 * How far a worn poster hangs off straight (radians, either way), from where it hangs: a little,
 * as if pinned up in a hurry, never so far it looks about to fall.
 */
export function posterTilt(face: DecorFace, along: number): number {
  const lean = hash2(along + (face === 'south' ? 3 : 61), 17)
  const sign = lean < 0.5 ? -1 : 1
  return sign * (0.025 + 0.03 * Math.abs(lean * 2 - 1))
}
