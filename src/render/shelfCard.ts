import {
  CONFIG,
  deskClaims,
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
} from '@/src/sim'
import { canPaintColor } from './baseLook'

/*
 * Cans carry no labels in the store (the user: "not worth the visual clutter"). What a can holds is
 * said where a player asks: the card over the shelved can in their focus, and the arrow over the
 * paint the selected ticket can have. Worked out from sim state alone so it can be tested without
 * PixiJS.
 */

/**
 * The can the selected ticket's arrow points at: paint kept on the shelf that the order wants
 * (`storedPaintMatches`), or set out on the front counter for its customer to take
 * (`deskClaims`). `null` if there's none.
 */
export function orderCan(
  state: GameState,
  orderNumber: number | null,
  config: Config = CONFIG
): Can | null {
  if (orderNumber === null) return null
  const ids = new Set([
    ...storedPaintMatches(state, config)
      .filter((m) => m.orderNumber === orderNumber)
      .map((m) => m.canId),
    ...deskClaims(state, config)
      .filter((c) => c.order === orderNumber)
      .map((c) => c.canId),
  ])
  return state.cans.find((c) => ids.has(c.id)) ?? null
}

/** Whether a can is in the slot of this focus. */
export function canInFocus(can: Readonly<Can>, focus: Readonly<Focus> | null): boolean {
  return (
    focus !== null &&
    can.location.kind === 'slot' &&
    can.location.stationId === focus.stationId &&
    can.location.slot === focus.slot
  )
}

/**
 * What's in a can that isn't a color or a custom mix yet, or `null` if it's empty. 8.1: a base
 * before pigments is what's in it and its scoops of powder ("Base · Water 2 · Resin 2 · 4 sc"), or
 * once mixed its amount and the sheen its scoops made ("Base 4 oz Matte"). With pigments, its
 * ounces by ingredient and the total ("Water 2 · Resin 2 · W1.6 · 5.6 oz").
 */
function contentsText(can: Readonly<Can>, config: Config): string | null {
  if (can.state === 'base' || can.state === 'baseShaking') {
    const scoops = can.scoops ? ` · ${can.scoops} sc` : ''
    return `Base · ${mixText(can, config)}${scoops}`
  }
  if (can.state === 'baseMixed') {
    const sheenId = sheenForScoops(can.scoops, config)
    const sheen = config.sheens.find((x) => x.id === sheenId)?.name
    return `Base ${formatOunces(mixTotal(can))} oz${sheen ? ` ${sheen}` : ''}`
  }
  if (matchCan(can, config).kind !== 'partial') return null
  return `${mixText(can, config)} · ${formatOunces(mixTotal(can))} oz`
}

/**
 * The card over a shelved can the player is about to pick up (the Leftover paint spec: code, name
 * and sheen), or `null` if the focus isn't on a can on a shelf.
 */
export interface ShelfCard {
  canId: string
  /** "8 oz BLU-02 Sky Blue", "Custom mix" or "Water 2 · Resin 2 · W1.6 · 5.6 oz". */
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
  const can = state.cans.find((c) => canInFocus(c, focus))
  if (!can) return null
  const match = matchCan(can, config)
  const title =
    match.kind === 'color'
      ? `${formatOunces(match.amount)} oz ${match.color.code} ${match.color.name}`
      : match.kind === 'custom'
        ? 'Custom mix'
        : (contentsText(can, config) ?? 'Empty can')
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
