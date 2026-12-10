import { Text, type Container, type Sprite } from 'pixi.js'
import type { StationView } from './canViews'
import type { CanTag, ShelfCard } from './canTags'
import type { MoneyFloatView } from './deliveryViews'
import { worldToScreen } from './iso'
import type { MixerIcon } from './machineIcons'
import { createKeyedViews } from './keyedViews'
import { ART_HEIGHTS } from './artHeights'
import { PALETTE } from './palette'
import { createCanTag, createMixerIcon, createShelfCard } from './pillLabels'
import { FOCUS_MARKER_LIFT, slotSpot } from './scene'
import { FONT } from './art/kit'

/*
 * The labels over the store, drawn from sim state each frame and each rebuilt when what it says
 * changes (`keyedViews.ts`): the code tag over each can of mixed paint, the card naming the
 * shelved can in the local player's focus, the icon over each mixer that pours or holds paint,
 * and the money floating up from a customer who just paid.
 */

/** Height above a mixer's can spot of the bottom of its icon, clear of the focus arrow. */
const MIXER_ICON_LIFT = FOCUS_MARKER_LIFT + 44
/** Gap between the top of a can and the bottom of its code tag, in world pixels. */
const CAN_TAG_GAP = 3
/** How much higher a raised tag sits (every other slot on a crowded shelf), in world pixels. */
const CAN_TAG_ROW = 30
/** Height above a can's top of the bottom of the card naming a shelved can in focus. */
const SHELF_CARD_LIFT = 64
/** Floating payment amounts: how far they rise (world pixels) and the gap between stacked ones. */
const MONEY_RISE = 60
const MONEY_STACK_GAP = 30

export interface LabelViews {
  /**
   * The code tag just above each can of mixed paint, following its can (and hidden with it); the
   * can `hidden` (the shelf card's) has none showing.
   */
  updateCanTags(
    list: readonly CanTag[],
    hidden: string | null,
    can: (id: string) => Sprite | undefined
  ): void
  /**
   * The card over the shelved can in the local player's focus (code and name, sheen, and the
   * order it's kept for), standing in for its tag.
   */
  updateShelfCard(view: ShelfCard | null, can: (id: string) => Sprite | undefined): void
  /** The icon above each mixer that is pouring or holds paint. */
  updateMixerIcons(
    list: readonly MixerIcon[],
    station: (id: string) => StationView | undefined
  ): void
  /**
   * The floating "+$26" over a customer who just paid: it rises and fades out (with reduced
   * motion, `still`, it stays put and only fades). Amounts paid together stack up.
   */
  updateMoneyFloats(list: readonly MoneyFloatView[], still: boolean): void
  /** The tag over a can, if one is drawn. */
  canTag(canId: string): Container | undefined
  destroy(): void
}

export function createLabelViews(layer: Container): LabelViews {
  const destroyLabel = (label: Container) => label.destroy({ children: true })
  const tags = createKeyedViews<string, Container>(destroyLabel)
  const card = createKeyedViews<'card', Container>(destroyLabel)
  const icons = createKeyedViews<string, Container>(destroyLabel)
  const floats = createKeyedViews<number, Text>((text) => text.destroy())

  /** Where a can's tag stands: just above the can, raised a row if asked. */
  const tagPosition = (sprite: Sprite, raised: boolean) => ({
    x: sprite.x,
    y: sprite.y - ART_HEIGHTS.can - CAN_TAG_GAP - (raised ? CAN_TAG_ROW : 0),
  })

  return {
    updateCanTags(list, hidden, can) {
      for (const tag of list) {
        const sprite = can(tag.canId)
        if (!sprite) continue
        const label = tags.use(tag.canId, `${tag.text}/${tag.swatch}/${tag.forOrder}`, () => {
          const made = createCanTag(tag)
          layer.addChild(made)
          return made
        })
        // The shelf card stands in for the tag of the can in focus.
        label.visible = sprite.visible && tag.canId !== hidden
        const p = tagPosition(sprite, tag.raised)
        label.position.set(p.x, p.y)
        // Stored paint an order wants is drawn over its neighbours' tags.
        label.zIndex = tag.forOrder === null ? sprite.y : sprite.y + 100_000
      }
      tags.prune()
    },
    updateShelfCard(view, can) {
      const sprite = view ? can(view.canId) : undefined
      if (view && sprite) {
        const key = `${view.canId}/${view.title}/${view.detail}/${view.forOrder}/${view.swatch}`
        const label = card.use('card', key, () => {
          const made = createShelfCard(view)
          made.zIndex = Number.MAX_SAFE_INTEGER - 3
          layer.addChild(made)
          return made
        })
        label.visible = sprite.visible
        // Above the focus marker, which points at the can.
        label.position.set(sprite.x, sprite.y - ART_HEIGHTS.can - SHELF_CARD_LIFT)
      }
      card.prune()
    },
    updateMixerIcons(list, station) {
      for (const icon of list) {
        const holder = station(icon.stationId)
        if (!holder) continue
        const key = `${icon.text}/${icon.swatch}/${icon.pouring}/${icon.paused}`
        const label = icons.use(icon.stationId, key, () => {
          const made = createMixerIcon(icon)
          layer.addChild(made)
          return made
        })
        const spot = slotSpot(holder.station, 0)
        const p = worldToScreen(spot.x, spot.y, spot.z + MIXER_ICON_LIFT)
        label.position.set(p.x, p.y)
        label.zIndex = p.y
      }
      icons.prune()
    },
    updateMoneyFloats(list, still) {
      for (const view of list) {
        const text = floats.use(view.id, '', () => {
          const made = new Text({
            text: view.text,
            resolution: 2,
            style: {
              fontFamily: FONT,
              fontSize: 30,
              fontWeight: '800',
              fill: view.kind === 'sale' ? PALETTE.money : PALETTE.tip,
              stroke: { color: PALETTE.cream, width: 6 },
            },
          })
          made.anchor.set(0.5, 1)
          layer.addChild(made)
          return made
        })
        const p = worldToScreen(view.x, view.y)
        const rise = still ? 0 : view.progress * MONEY_RISE
        text.position.set(
          p.x,
          p.y - ART_HEIGHTS.customerBadge - 44 - view.stack * MONEY_STACK_GAP - rise
        )
        text.alpha = 1 - Math.max(0, view.progress - 0.6) / 0.4
        text.zIndex = Number.MAX_SAFE_INTEGER - 2
      }
      floats.prune()
    },
    canTag(canId) {
      return tags.get(canId)
    },
    destroy() {
      tags.destroy()
      card.destroy()
      icons.destroy()
      floats.destroy()
    },
  }
}
