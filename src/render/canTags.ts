import {
  CONFIG,
  INGREDIENT_IDS,
  deskClaims,
  matchMix,
  storedPaintMatches,
  swatchColor,
  totalOunces,
  type Can,
  type Config,
  type Focus,
  type GameState,
  type Station,
} from '@/src/sim'

/*
 * The small tag on each can of mixed paint (the Mixing spec's accessibility rules): the color's
 * code in words, so no can has to be told apart by its look; on the shelf also the sheen, and the
 * order it's kept for (the Leftover paint spec). A shelved can in the player's focus gets a card
 * with its code, name and sheen in full. Worked out from sim state alone so it can be tested
 * without PixiJS.
 */

export interface CanTag {
  canId: string
  /**
   * The catalog code ("BLU-02"), "Custom", or a part-filled can's ounces ("W1 B1 · 2/4 oz"); on a
   * shelf followed by the sheen's short name ("BLU-02 SG").
   */
  text: string
  /** Display color of the paint (looks only). */
  swatch: number | null
  /**
   * Paint kept on the shelf that an open order wants (`storedPaintMatches`), or paint set out on
   * the front counter that a waiting customer will come and take (`deskClaims`): that order's
   * number, and the tag is highlighted. Otherwise `null`.
   */
  forOrder: number | null
  /**
   * Whether the tag sits one row higher: on a shelf with more than one slot per tile, every
   * other slot's tag is raised so neighbouring tags don't overlap.
   */
  raised: boolean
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

/** Tiles along a station's working side. */
function edgeTiles(station: Readonly<Station>): number {
  return station.facing === 'north' || station.facing === 'south' ? station.width : station.height
}

/**
 * A tag for every can with paint in it, except a can in a mixer (the mixer's icon above it already
 * says what it makes). Cans on the shelf also show their sheen, and stored paint an open order
 * wants says which order.
 */
export function canTags(state: GameState, config: Config = CONFIG): CanTag[] {
  const stations = new Map(state.layout.stations.map((s) => [s.id, s]))
  const stored = new Map(
    state.orders.length === 0
      ? []
      : [
          ...storedPaintMatches(state, config).map((m) => [m.canId, m.orderNumber] as const),
          ...deskClaims(state, config).map((c) => [c.canId, c.order] as const),
        ]
  )
  const tags: CanTag[] = []
  for (const can of state.cans) {
    const { location } = can
    const station = location.kind === 'slot' ? stations.get(location.stationId) : undefined
    if (station?.type === 'mixer') continue
    const text = canTagText(can, config)
    if (text === null) continue
    const shelf = station?.type === 'shelf' ? station : null
    const sheen = shelf && can.sheen ? config.sheens.find((s) => s.id === can.sheen) : undefined
    tags.push({
      canId: can.id,
      text: sheen ? `${text} ${sheen.shortName}` : text,
      swatch: swatchColor(can.ounces, config),
      forOrder: stored.get(can.id) ?? null,
      raised:
        shelf !== null &&
        location.kind === 'slot' &&
        shelf.slots > edgeTiles(shelf) &&
        location.slot % 2 === 1,
    })
  }
  return tags
}

/**
 * The card over a shelved can the player is about to pick up (the Leftover paint spec: code, name
 * and sheen), or `null` if the focus isn't on a can on a shelf.
 */
export interface ShelfCard {
  canId: string
  /** "BLU-02 Sky Blue", "Custom mix" or "W1 B1 · 2/4 oz". */
  title: string
  /** The sheen's name ("Semi-Gloss"), or "No sheen", and the can's state if it isn't finished. */
  detail: string
  /** The open order this paint is ready for, or `null`. */
  forOrder: number | null
  swatch: number | null
}

export function shelfCard(
  state: GameState,
  focus: Readonly<Focus> | null,
  config: Config = CONFIG
): ShelfCard | null {
  if (!focus || focus.slot === null) return null
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  if (station?.type !== 'shelf') return null
  const can = state.cans.find(
    (c) =>
      c.location.kind === 'slot' &&
      c.location.stationId === station.id &&
      c.location.slot === focus.slot
  )
  if (!can) return null
  const match = matchMix(can.ounces, config)
  const title =
    match.kind === 'color'
      ? `${match.color.code} ${match.color.name}`
      : match.kind === 'custom'
        ? 'Custom mix'
        : (canTagText(can, config) ?? 'Empty can')
  const sheen = config.sheens.find((s) => s.id === can.sheen)?.name ?? 'No sheen'
  const unfinished =
    can.state === 'finished' ? '' : ` · ${can.state === 'shaking' ? 'shaking' : 'not finished'}`
  const forOrder =
    state.orders.length === 0
      ? null
      : (storedPaintMatches(state, config).find((m) => m.canId === can.id)?.orderNumber ?? null)
  return {
    canId: can.id,
    title,
    detail: `${sheen}${unfinished}`,
    forOrder,
    swatch: totalOunces(can.ounces) > 0 ? swatchColor(can.ounces, config) : null,
  }
}
