import type { BitmapText, Container, Sprite } from 'pixi.js'
import type { StationView } from './canViews'
import type { ShelfCard } from './shelfCard'
import type { MoneyFloatView } from './deliveryViews'
import { worldToScreen } from './iso'
import type { MixerIcon } from './machineIcons'
import { createKeyedViews } from './keyedViews'
import { ART_HEIGHTS } from './artHeights'
import { createMixerIcon, createShelfCard } from './pillLabels'
import { FOCUS_MARKER_LIFT, slotSpot } from './scene'
import { createMoney } from './words'

/*
 * The labels over the store, drawn from sim state each frame and each rebuilt when what it says
 * changes (`keyedViews.ts`): the card naming the shelved can in the local player's focus, the
 * icon over each mixer that pours or holds paint, and the money floating up from a
 * customer who just paid.
 */

/** Height above a mixer's can spot of the bottom of its icon, clear of the focus arrow. */
const MIXER_ICON_LIFT = FOCUS_MARKER_LIFT + 44
/** Height above a can's top of the bottom of the card naming a shelved can in focus. */
const SHELF_CARD_LIFT = 64
/** Floating payment amounts: how far they rise (world pixels) and the gap between stacked ones. */
const MONEY_RISE = 60
const MONEY_STACK_GAP = 30

export interface LabelViews {
  /**
   * The card over the shelved can in the local player's focus (code and name, sheen, and the
   * order it's kept for).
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
  destroy(): void
}

export function createLabelViews(layer: Container): LabelViews {
  const destroyLabel = (label: Container) => label.destroy({ children: true })
  const card = createKeyedViews<'card', Container>(destroyLabel)
  const icons = createKeyedViews<string, Container>(destroyLabel)
  const floats = createKeyedViews<number, BitmapText>((text) => text.destroy())

  return {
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
          const made = createMoney(view.text, view.kind === 'sale' ? 'sale' : 'tip')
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
    destroy() {
      card.destroy()
      icons.destroy()
      floats.destroy()
    },
  }
}
