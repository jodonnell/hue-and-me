import { Container, Graphics, Text } from 'pixi.js'
import { CONFIG, type Config, type GameState, type PlayerId } from '@/src/sim'
import { baseIngredient } from './baseLook'
import { PALETTE } from './palette'
import { supplyLabels } from './supplyLabels'
import { FONT } from './art/kit'

/*
 * The cases and cartridges carried from the warehouse (5.10), drawn from sim state each frame: a
 * player carrying a case or a cartridge has it drawn in front of them, with what it is. The words
 * come from `supplyLabels.ts` (pure, tested without PixiJS). Supplies and mixers have no tag:
 * their stock is drawn unit by unit and their canisters' levels show on them (6.5,
 * `supplyStockViews.ts`; playtest: the mixer's "Low:/Empty:" word is gone, it's all visual).
 */

interface Entry {
  /** The name pill, over everything so it can always be read. */
  root: Container
  pill: Graphics
  /** The thing itself, depth-sorted with the holder (under their arms when held in front). */
  g: Graphics
  label: Text
  drawn: string
}

/** Where a player's hands are on screen, and the depth of their body. */
export interface CarrySpot {
  x: number
  y: number
  zIndex: number
  /** Facing away, the thing is held beyond the body, so it is drawn behind it. */
  behind: boolean
}

export interface SupplyViews {
  /**
   * Draws what players carry in `state`; `playerSpot` gives where a player's hands are on screen (or
   * `undefined` if they aren't drawn).
   */
  update(
    state: GameState,
    playerSpot: (id: PlayerId) => CarrySpot | undefined,
    highContrast: boolean
  ): void
  destroy(): void
}

/** `layer` holds the name pills, `itemLayer` (depth-sorted) the things carried. */
export function createSupplyViews(
  layer: Container,
  itemLayer: Container,
  config: Config = CONFIG
): SupplyViews {
  const entries = new Map<string, Entry>()
  const entry = (key: string): Entry => {
    let e = entries.get(key)
    if (!e) {
      const root = new Container()
      const g = new Graphics()
      const label = new Text({
        text: '',
        resolution: 2,
        style: { fontFamily: FONT, fontSize: 13, fontWeight: '700', fill: PALETTE.ink },
      })
      label.anchor.set(0.5, 0.5)
      const pill = new Graphics()
      root.addChild(pill, label)
      layer.addChild(root)
      itemLayer.addChild(g)
      e = { root, pill, g, label, drawn: '' }
      entries.set(key, e)
    }
    return e
  }
  return {
    update(state, playerSpot, highContrast) {
      const labels = supplyLabels(state, config)
      const live = new Set<string>()
      for (const carried of labels.carried) {
        const p = playerSpot(carried.playerId)
        if (!p) continue
        const key = `carry/${carried.playerId}`
        live.add(key)
        const e = entry(key)
        const drawn = `${carried.product}/${highContrast}`
        if (e.drawn !== drawn) {
          e.drawn = drawn
          e.g.clear()
          e.pill.clear()
          if (carried.form === 'cartridge') {
            // A tall cartridge with a colored cap (8.4: resin's milky white under its amber cap).
            const resin = carried.product === 'resin'
            e.g
              .roundRect(-9, -34, 18, 34, 4)
              .fill(resin ? baseIngredient('resin').color : PALETTE.can)
              .stroke({ width: 2, color: PALETTE.ink })
            e.g
              .roundRect(-9, -40, 18, 10, 3)
              .fill(carried.swatch)
              .stroke({ width: 2, color: PALETTE.ink })
          } else if (carried.form === 'bag') {
            // 8.4: a white sack of matting powder, tied at the neck, banded in the hopper's grey.
            e.g
              .moveTo(-16, 0)
              .lineTo(-18, -20)
              .quadraticCurveTo(-14, -30, -5, -32)
              .lineTo(5, -32)
              .quadraticCurveTo(14, -30, 18, -20)
              .lineTo(16, 0)
              .closePath()
              .fill(0xf4f2ea)
              .stroke({ width: 2, color: PALETTE.ink })
            e.g.rect(-17, -14, 34, 6).fill(carried.swatch)
            e.g.roundRect(-5, -39, 10, 8, 2).fill(0xf4f2ea).stroke({ width: 2, color: PALETTE.ink })
            e.g.rect(-6, -33, 12, 3).fill(carried.swatch)
          } else {
            // A case: a box with a stripe.
            e.g.rect(-20, -26, 40, 26).fill(carried.swatch).stroke({ width: 2, color: PALETTE.ink })
            e.g.rect(-20, -16, 40, 6).fill(PALETTE.teal)
          }
          e.label.text = carried.text
          e.label.style.fill = highContrast ? 0x000000 : PALETTE.ink
          const w = e.label.width + 10
          const h = e.label.height + 2
          e.pill
            .roundRect(-w / 2, 4, w, h, h / 2)
            .fill(highContrast ? 0xffffff : PALETTE.cream)
            .stroke({ width: 2, color: PALETTE.ink })
          e.label.position.set(0, 4 + h / 2)
        }
        e.root.position.set(p.x, p.y)
        e.root.zIndex = Number.MAX_SAFE_INTEGER - 10
        e.g.position.set(p.x, p.y)
        e.g.zIndex = p.zIndex + (p.behind ? -0.25 : 0.25)
      }
      for (const [key, e] of entries) {
        if (live.has(key)) continue
        e.root.destroy({ children: true })
        e.g.destroy()
        entries.delete(key)
      }
    },
    destroy() {
      for (const e of entries.values()) {
        e.root.destroy({ children: true })
        e.g.destroy()
      }
      entries.clear()
    },
  }
}
