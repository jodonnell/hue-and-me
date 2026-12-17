import { CONFIG, recipeOunces, swatchColor, type Config, type StoreLayout } from '@/src/sim'
import { hash2 } from './hash'
import type { DecorFace } from './looks'
import { COLOR_WALL_PLACE, fitsOnBackWall, planLamps } from './storeDecor'

/*
 * The wall of colours (characters 9.2): a dab of paint on the wall for each colour the store has
 * sold (`GameState.colorsSold`), in the paint's true colour, so every store's wall is its own.
 * Planned here without three.js, so it can be tested; `three/colorWall.ts` draws it.
 *
 * The dabs go in a tidy grid on the west wall over the customers' floor (`COLOR_WALL_PLACE`, its
 * tiles 9 to 11, above the rail and round the lamp), where nothing else hangs and no station can
 * ever stand in front, in any store size. The grid has a place for every colour the game remembers (`CONFIG.colorWall`), filled in
 * order, so a new colour always goes after the last. Each dab is turned and nudged a little, by its
 * place, as a brush leaves it, the same on both screens.
 */

/** The grid: rows up the wall, and places along each. */
export const COLOR_WALL_ROWS = 3
export const COLOR_WALL_COLUMNS = 10

/**
 * Where the grid sits on the wall: tiles kept clear at each end (the posters either side reach to
 * within 0.05 of it), and the heights of its bottom and top rows' middles (world pixels): over
 * the rail (47) and up to where a lamp's bulb and shade hang in front of the wall as seen.
 */
const MARGIN = 0.12
const LOW_Z = 62
const HIGH_Z = 104

/**
 * A lamp on the stretch hides the wall round its bulb as seen: it hangs 0.3 tiles out from the
 * wall, so it's seen that far along to the north of its tile's middle, and its shade is 0.19 across.
 * Places in the top row closer than this (tiles) to where it's seen, or south of it, are left out.
 */
const LAMP_OUT = 0.3
const LAMP_CLEAR = 0.32

/** A dab's size (tiles across and up the wall), before its own variation. */
export const DAB_SIZE = { across: 0.21, up: 0.18 } as const

/** One dab's place: `along` the wall (tiles), `z` up it (world pixels), turned and sized. */
export interface DabSpot {
  along: number
  z: number
  /** Radians off level, as seen. */
  turn: number
  /** Its size against `DAB_SIZE`. */
  scale: number
}

export interface ColorWallPlan {
  face: DecorFace
  /** Every place on the wall, in the order colours fill them. */
  spots: DabSpot[]
}

/**
 * The wall of colours for `layout`, with up to `places` places for dabs (default as many colours
 * as the game remembers), or `null` if its stretch of wall isn't there. They fill from the bottom
 * row up, each row from the left as seen (the west wall's south end), so a store that has sold a
 * few colours has them low on the wall; the top row starts past a lamp hanging over the stretch.
 */
export function planColorWall(
  layout: StoreLayout,
  places: number = CONFIG.colorWall.maxColors
): ColorWallPlan | null {
  const { face, along, width } = COLOR_WALL_PLACE
  if (!fitsOnBackWall(layout, face, along, width) || places <= 0) return null
  const seen = planLamps(layout)
    .filter((lamp) => lamp.face === face && lamp.along >= along && lamp.along < along + width)
    .map((lamp) => lamp.along + 0.5 - LAMP_OUT)
  const step = (width - 2 * MARGIN) / COLOR_WALL_COLUMNS
  const rise = (HIGH_Z - LOW_Z) / (COLOR_WALL_ROWS - 1)
  const spots: DabSpot[] = []
  for (let row = 0; row < COLOR_WALL_ROWS; row++) {
    for (let column = 0; column < COLOR_WALL_COLUMNS && spots.length < places; column++) {
      // From the left as seen: the west wall's south end, so the far end of the stretch.
      const middle = along + width - MARGIN - step * (column + 0.5)
      const top = row === COLOR_WALL_ROWS - 1
      // The top row starts past the lamp, so none is left on its own to the south of it.
      if (top && seen.some((lamp) => middle > lamp - LAMP_CLEAR)) continue
      // Each place's own nudge and turn, by where it is in the grid.
      const i = row * COLOR_WALL_COLUMNS + column
      spots.push({
        along: middle + (hash2(i, 3.1) - 0.5) * 0.02,
        z: LOW_Z + row * rise + (hash2(i, 7.7) - 0.5) * 1,
        turn: (hash2(i, 1.3) - 0.5) * 0.4,
        scale: 0.94 + hash2(i, 5.9) * 0.08,
      })
    }
  }
  return { face, spots }
}

/**
 * A catalog colour's true colour (0xRRGGBB): its swatch, as a correct can of it is (8.3); `null`
 * for a code the catalog doesn't have.
 */
export function dabColorOf(code: string, config: Config = CONFIG): number | null {
  const color = config.colors.find((c) => c.code === code)
  return color ? swatchColor(recipeOunces(color, config), config) : null
}

/** How long a new dab takes to go on (ms). */
export const DAB_POP_MS = 420

/**
 * How big a dab is `sinceMs` after its colour was first sold (0..1, a touch over on the way): it
 * swells onto the wall and settles. At once with reduced motion.
 */
export function dabGrowth(sinceMs: number, still: boolean): number {
  if (still || sinceMs >= DAB_POP_MS) return 1
  if (sinceMs <= 0) return 0
  const t = sinceMs / DAB_POP_MS
  // Eases out past full size, then back (an overshoot of about 8%).
  const back = 1.4
  const u = t - 1
  return 1 + (back + 1) * u * u * u + back * u * u
}
