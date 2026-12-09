import {
  CONFIG,
  maxScoops,
  mixTotal,
  swatchColor,
  totalOunces,
  type Config,
  type Mix,
} from '@/src/sim'
import { PALETTE, mix } from './palette'

/*
 * How a paint base looks (8.2, from the user: "water should be transparent, resin should be milky
 * white, and matting powder should be a fine white powder. Before mixing, the ingredients should
 * appear distinct. After mixing, they should form a uniform, slightly translucent off-white
 * liquid. Increasing matting powder should increase cloudiness and reduce surface reflections").
 * Looks only, so the numbers live here, not in sim config; shared by the base station's panel
 * cup, the cans in the store and the station's tanks, and tested without PixiJS.
 *
 * Every base ingredient has a name and a symbol (the Mixing spec's colorblind rule, as pigments
 * do), so nothing depends on its colour.
 */

/** What goes into a base: the two liquids and the matting powder. */
export type BaseIngredientId = 'water' | 'resin' | 'powder'

/** A base ingredient's symbol (none is a pigment's: circle, sun, drop, heart, square). */
export type BaseSymbol = 'wave' | 'hexagon' | 'grains'

export interface BaseIngredientLook {
  id: BaseIngredientId
  name: string
  symbol: BaseSymbol
  /** Its colour: the symbol's fill, its stream and (with `opacity`) the liquid or powder. */
  color: number
  /** How much it hides what's behind it, 0 (clear) to 1 (opaque). */
  opacity: number
}

/** The base's ingredients in panel order (keys 1, 2, 3). */
export const BASE_INGREDIENTS: readonly BaseIngredientLook[] = [
  // Clear, with only a hint of blue so it reads as water at all.
  { id: 'water', name: 'Water', symbol: 'wave', color: 0x8fcbe6, opacity: 0.28 },
  // Milky white, the whitest and most opaque of all: hides what's behind it.
  { id: 'resin', name: 'Resin', symbol: 'hexagon', color: 0xfafaf7, opacity: 0.96 },
  // A fine white powder.
  { id: 'powder', name: 'Matting powder', symbol: 'grains', color: 0xfdfdfb, opacity: 1 },
]

/**
 * The colour of each base container's cap (8.2), so the three tell apart at a glance; the symbol
 * on its label says which it is without colour. 8.4: the resin cartridges and powder bags carried
 * from the warehouse wear the same colours as where they go.
 */
export const BASE_CAPS: Record<BaseIngredientId, number> = {
  water: 0x4f9fc8,
  resin: 0xd9a441,
  powder: PALETTE.metal,
}

/** A base ingredient's look. */
export function baseIngredient(id: BaseIngredientId): BaseIngredientLook {
  const found = BASE_INGREDIENTS.find((i) => i.id === id)
  if (!found) throw new Error(`No base ingredient ${id}`)
  return found
}

/** The specks in a heap of matting powder: a light grey on its white. */
export const POWDER_SPECK = 0xd6d1c4

/** A mixed base's look: an off-white liquid, how much it hides and how much it shines. */
export interface MixedBaseLook {
  color: number
  /** 0 (clear) to 1 (opaque): cloudier with more powder, but never quite opaque. */
  opacity: number
  /** Strength of the light reflected off its surface, 0 (none) to 1: less with more powder. */
  gloss: number
}

/**
 * A glossy base (no powder): a soft off-white, the most see-through and shiny. Both ends stay a
 * touch greyer and less opaque than raw resin, so a mixed base never reads as resin.
 */
const CLEAR_BASE = { color: 0xe8e5dc, opacity: 0.62, gloss: 0.95 }
/** A matte base (the most powder): paler and chalkier, cloudier and nearly dull. */
const CLOUDY_BASE = { color: 0xeeebe3, opacity: 0.86, gloss: 0.05 }

/**
 * How cloudy a base with `scoops` of matting powder is: 0 (none) to 1 (the most a base takes,
 * `maxScoops`).
 */
export function cloudiness(scoops: number, config: Config = CONFIG): number {
  const most = maxScoops(config)
  if (!(most > 0) || !(scoops > 0)) return 0
  return Math.min(1, scoops / most)
}

/**
 * A mixed base with `scoops` of matting powder: uniform, slightly translucent off-white; each
 * scoop makes it cloudier (less see-through, paler) and less reflective, evenly from High-Gloss's
 * none to Matte's four.
 */
export function mixedBaseLook(scoops: number, config: Config = CONFIG): MixedBaseLook {
  const t = cloudiness(scoops, config)
  const lerp = (a: number, b: number) => a + (b - a) * t
  return {
    color: mix(CLEAR_BASE.color, CLOUDY_BASE.color, t),
    opacity: lerp(CLEAR_BASE.opacity, CLOUDY_BASE.opacity),
    gloss: lerp(CLEAR_BASE.gloss, CLOUDY_BASE.gloss),
  }
}

/** A layer of an unmixed base, bottom to top, in hundredths of an ounce from the bottom. */
export interface BaseLayer {
  id: 'water' | 'resin'
  from: number
  to: number
}

/**
 * An unmixed base's liquids as layers, so they look distinct: the water at the bottom and the
 * resin over it, whatever order they went in (the cup's marks say water first, then resin). The
 * powder sits on top as a fine layer (`powderLayer`), taking no volume.
 */
export function baseLayers(base: { water: number; resin: number }): BaseLayer[] {
  const layers: BaseLayer[] = []
  if (base.water > 0) layers.push({ id: 'water', from: 0, to: base.water })
  if (base.resin > 0) layers.push({ id: 'resin', from: base.water, to: base.water + base.resin })
  return layers
}

/** Pixels of powder per scoop, on top of an unmixed base in the panel's cup. */
export const POWDER_LAYER_PX = 4

/**
 * The scoops of a base as a can's top shows them (`can/...` art keys): its liquids as present or
 * not and its scoops, or once mixed only its scoops, so a can's image changes only when its look
 * does.
 */
export function baseLookKey(base: {
  state: string
  water: number
  resin: number
  scoops: number
}): string | null {
  if (base.state === 'baseMixed') return `s${base.scoops}`
  if (base.state === 'base' || base.state === 'baseShaking') {
    return `w${base.water > 0 ? 1 : 0}r${base.resin > 0 ? 1 : 0}s${base.scoops}`
  }
  return null
}

/** Parses `baseLookKey` back: what to draw on a base can's top. */
export function parseBaseLookKey(
  key: string
): { water: boolean; resin: boolean; scoops: number } | null {
  const found = /^(?:w([01])r([01]))?s(\d+)$/.exec(key)
  if (!found) return null
  return {
    water: found[1] === '1',
    resin: found[2] === '1',
    scoops: Number(found[3]),
  }
}

/**
 * How much of a can's look its pigments give (8.3): 0 with none (a bare base) up to 1 once the
 * pigments stand to the base's liquids as a correct can's do (`mixing.baseParts`: 2 oz of
 * pigments on a 2 oz base), so a correct can is all pigment colour; 1 too for paint with no base
 * at all.
 */
export function pigmentShare(can: Readonly<Mix>, config: Config = CONFIG): number {
  const base = can.water + can.resin
  const pigments = totalOunces(can.ounces)
  if (!(base > 0)) return pigments > 0 ? 1 : 0
  const parts = config.mixing.baseParts
  const baseParts = parts.water + parts.resin
  // A config with no pigments in a can, or no base, reads the pigments as all of its look.
  if (!(parts.pigments > 0) || !(baseParts > 0)) return 1
  return Math.min(1, (pigments * baseParts) / (base * parts.pigments))
}

/** The whole can's look (8.3): its colour, how much it hides and how much it shines. */
export type CanPaintLook = MixedBaseLook

/**
 * A can's paint as one colour, read from everything in it (8.3, the user: "adding pigments
 * should increase the fill level, with the existing mixing mechanic blending the ingredients into
 * the final color"): the mixed base's off-white (`mixedBaseLook`) drawn towards the pigments' own
 * mix (`swatchColor`, the catalog swatch's colour) as they're poured, reaching it once they make
 * their share of a correct can (`pigmentShare`), so a correct can looks exactly like its swatch
 * and the base only lightens a can short of pigment. It grows opaque the same way; its shine is
 * the base's (the sheen its powder made). `null` for an empty can, and for a base not mixed yet
 * (`base`, `baseShaking`): its parts still look distinct (`baseLayers`), not one colour.
 * Looks only.
 */
export function canPaintLook(
  can: Readonly<Mix> & { scoops?: number; state?: string },
  config: Config = CONFIG
): CanPaintLook | null {
  if (can.state === 'base' || can.state === 'baseShaking') return null
  const base = mixedBaseLook(can.scoops ?? 0, config)
  const pigments = swatchColor(can.ounces, config)
  if (pigments === null) return mixTotal(can) > 0 ? base : null
  const t = pigmentShare(can, config)
  return {
    color: mix(base.color, pigments, t),
    opacity: base.opacity + (1 - base.opacity) * t,
    gloss: base.gloss,
  }
}

/**
 * The whole can's display colour (`canPaintLook`), or `null` for an empty can or an unmixed base.
 * Looks only.
 */
export function canPaintColor(
  can: Readonly<Mix> & { scoops?: number; state?: string },
  config: Config = CONFIG
): number | null {
  return canPaintLook(can, config)?.color ?? null
}
