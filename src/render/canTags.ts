import {
  CONFIG,
  INGREDIENT_IDS,
  matchMix,
  swatchColor,
  totalOunces,
  type Can,
  type Config,
  type GameState,
} from '@/src/sim'

/*
 * The small tag on each can of mixed paint (the Mixing spec's accessibility rules): the color's
 * code in words, so no can has to be told apart by its look. Worked out from sim state alone so
 * it can be tested without PixiJS.
 */

export interface CanTag {
  canId: string
  /** The catalog code ("BLU-02"), "Custom", or a part-filled can's ounces ("W1 B1 · 2/4 oz"). */
  text: string
  /** Display color of the paint (looks only). */
  swatch: number | null
}

/**
 * What a can's tag says: the catalog code of a full can that matches a color, "Custom" for a full
 * can that doesn't, and for a part-filled can its ounces by short ingredient id and how full it is
 * ("W1 B1 · 2/4 oz"). Nothing for an empty can.
 */
export function canTagText(
  can: Readonly<Pick<Can, 'ounces'>>,
  config: Config = CONFIG
): string | null {
  const match = matchMix(can.ounces, config)
  if (match.kind === 'color') return match.color.code
  if (match.kind === 'custom') return 'Custom'
  if (match.kind !== 'partial') return null
  const parts = INGREDIENT_IDS.filter((id) => can.ounces[id] > 0).map((id) => {
    const shortId = config.ingredients.find((i) => i.id === id)?.shortId ?? id
    return `${shortId}${can.ounces[id]}`
  })
  return `${parts.join(' ')} · ${totalOunces(can.ounces)}/${config.canSizeOunces} oz`
}

/**
 * A tag for every can with paint in it, except a can in a mixer (the mixer's icon above it already
 * says what it makes).
 */
export function canTags(state: GameState, config: Config = CONFIG): CanTag[] {
  const mixers = new Set(
    state.layout.stations.filter((s) => s.type === 'mixer').map((station) => station.id)
  )
  const tags: CanTag[] = []
  for (const can of state.cans) {
    if (can.location.kind === 'slot' && mixers.has(can.location.stationId)) continue
    const text = canTagText(can, config)
    if (text === null) continue
    tags.push({ canId: can.id, text, swatch: swatchColor(can.ounces, config) })
  }
  return tags
}
