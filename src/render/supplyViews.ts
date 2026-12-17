import { Container, Graphics, type BitmapText } from 'pixi.js'
import { CONFIG, type Config, type GameState, type PlayerId } from '@/src/sim'
import type { ScreenPoint } from './iso'
import { PALETTE } from './palette'
import { supplyLabels } from './supplyLabels'
import { createWords } from './words'

/*
 * What the cases and cartridges carried from the warehouse (5.10) are, on a pill under each, drawn from
 * sim state each frame (the 3D store draws the things themselves). The words come from
 * `supplyLabels.ts` (pure, tested without PixiJS). Supplies and mixers have no tag: their stock and
 * their canisters' levels show on them (6.5; playtest: the mixer's "Low:/Empty:" word is gone, it's
 * all visual).
 */

interface Entry {
  root: Container
  pill: Graphics
  label: BitmapText
  drawn: string
}

export interface SupplyViews {
  /**
   * Names what players carry in `state`; `hands` gives where a player's hands are on screen (or
   * `undefined` if they aren't drawn).
   */
  update(
    state: GameState,
    hands: (id: PlayerId) => ScreenPoint | undefined,
    highContrast: boolean
  ): void
  destroy(): void
}

export function createSupplyViews(layer: Container, config: Config = CONFIG): SupplyViews {
  const entries = new Map<string, Entry>()
  const entry = (key: string): Entry => {
    let e = entries.get(key)
    if (!e) {
      const root = new Container()
      const label = createWords('', { size: 13, fill: PALETTE.ink })
      label.anchor.set(0.5, 0.5)
      const pill = new Graphics()
      root.addChild(pill, label)
      // Over everything, so it can always be read.
      root.zIndex = Number.MAX_SAFE_INTEGER - 10
      layer.addChild(root)
      e = { root, pill, label, drawn: '' }
      entries.set(key, e)
    }
    return e
  }
  return {
    update(state, hands, highContrast) {
      const live = new Set<string>()
      for (const carried of supplyLabels(state, config).carried) {
        const p = hands(carried.playerId)
        if (!p) continue
        live.add(carried.playerId)
        const e = entry(carried.playerId)
        const drawn = `${carried.product}/${highContrast}`
        if (e.drawn !== drawn) {
          e.drawn = drawn
          e.label.text = carried.text
          e.label.style.fill = highContrast ? 0x000000 : PALETTE.ink
          const w = e.label.width + 10
          const h = e.label.height + 2
          e.pill
            .clear()
            .roundRect(-w / 2, 4, w, h, h / 2)
            .fill(highContrast ? 0xffffff : PALETTE.cream)
            .stroke({ width: 2, color: PALETTE.ink })
          e.label.position.set(0, 4 + h / 2)
        }
        e.root.position.set(p.x, p.y)
      }
      for (const [key, e] of entries) {
        if (live.has(key)) continue
        e.root.destroy({ children: true })
        entries.delete(key)
      }
    },
    destroy() {
      for (const e of entries.values()) e.root.destroy({ children: true })
      entries.clear()
    },
  }
}
