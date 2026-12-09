import {
  CONFIG,
  deskClaims,
  hasUpperTier,
  slotPlace,
  formatOunces,
  matchCan,
  mixText,
  mixTotal,
  sheenForScoops,
  storedPaintMatches,
  type Can,
  type Config,
  type Focus,
  type GameState,
  type Station,
} from '@/src/sim'
import { canPaintColor } from './baseLook'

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
   * The amount and catalog code ("4 oz BLU-02"), "Custom", or a part-filled can's ounces ("W1 B1 ·
   * 2/4 oz"); on a shelf followed by the sheen's short name ("4 oz BLU-02 SG").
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
   * Whether the tag sits one row higher: on a shelf with more than one slot (column) per tile,
   * every other column's tag is raised so neighbouring tags don't overlap; on a tall shelf only
   * the upper tier's (a raised lower tag would cover the upper cans).
   */
  raised: boolean
}

/**
 * What a can's tag says: the amount it's shown as (`matchCan`) and the catalog code of the color it
 * sells as (7.2: "2 oz BLU-02"), with a star for a perfect mix ("4 oz BLU-02 ★", 5.4), "Custom"
 * for paint that can't be sold, and for a can still being mixed that isn't a full can of a color
 * its ounces by short ingredient id and the total ("W1.2 B0.9 · 2.1 oz").
 * Nothing for an empty can.
 */
export function canTagText(
  can: Readonly<Pick<Can, 'ounces' | 'water' | 'resin'>> & {
    state?: Can['state']
    scoops?: number
  },
  config: Config = CONFIG
): string | null {
  const state = can.state ?? 'mixing'
  // 8.1: a base before pigments: what's in it, and its scoops of powder ("Base · Water 1 ·
  // Resin 1 · 4 sc"), or once mixed its amount and the sheen its scoops made ("Base 2 oz Matte",
  // 8.2: so bases stocked in advance tell apart at a glance).
  if (state === 'base' || state === 'baseShaking') {
    const scoops = can.scoops ? ` · ${can.scoops} sc` : ''
    return `Base · ${mixText(can, config)}${scoops}`
  }
  if (state === 'baseMixed') {
    const sheenId = sheenForScoops(can.scoops ?? 0, config)
    const sheen = config.sheens.find((x) => x.id === sheenId)?.name
    return `Base ${formatOunces(mixTotal(can))} oz${sheen ? ` ${sheen}` : ''}`
  }
  const match = matchCan({ ...can, state }, config)
  if (match.kind === 'color') {
    // 7.2: the amount it's shown as comes first ("2 oz BLU-02").
    const text = `${formatOunces(match.amount)} oz ${match.color.code}`
    return match.accuracy === 'perfect' ? `${text} ★` : text
  }
  if (match.kind === 'custom') return 'Custom'
  if (match.kind !== 'partial') return null
  return `${mixText(can, config)} · ${formatOunces(mixTotal(can))} oz`
}

/** Whether the tag of the can in `slot` of a shelf is raised (see `CanTag.raised`). */
function raisedTag(shelf: Readonly<Station>, slot: number, config: Config): boolean {
  const place = slotPlace(shelf, slot, config)
  const tall = shelf.facing !== 'north' && hasUpperTier(shelf, config)
  const columns = tall ? place.columns : shelf.slots
  const column = tall ? place.column : slot
  return columns > edgeTiles(shelf) && column % 2 === 1 && (!tall || place.tier > 0)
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
    // A mixed base's tag names its sheen already.
    const sheen =
      shelf && can.sheen && can.state !== 'baseMixed'
        ? config.sheens.find((s) => s.id === can.sheen)
        : undefined
    tags.push({
      canId: can.id,
      // The sheen after the code, a perfect mix's star last ("BLU-02 M ★").
      text: sheen ? text.replace(/( ★)?$/, ` ${sheen.shortName}$1`) : text,
      // 8.3: the whole can's colour, its base included.
      swatch: canPaintColor(can, config),
      forOrder: stored.get(can.id) ?? null,
      raised: shelf !== null && location.kind === 'slot' && raisedTag(shelf, location.slot, config),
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
  /** "4 oz BLU-02 Sky Blue", "Custom mix" or "W1.2 B0.9 · 2.1 oz". */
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
  const match = matchCan(can, config)
  const title =
    match.kind === 'color'
      ? `${formatOunces(match.amount)} oz ${match.color.code} ${match.color.name}`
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
    swatch: canPaintColor(can, config),
  }
}
