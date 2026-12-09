import { Container, Graphics, Text } from 'pixi.js'
import { CONFIG, type Config, type GameState, type PlayerId } from '@/src/sim'
import { worldToScreen, type ScreenPoint } from './iso'
import { PALETTE } from './palette'
import { slotSpot } from './scene'
import { supplyLabels, type SupplyLevel } from './supplyLabels'

/*
 * The front supplies' levels and the cases and cartridges carried from the warehouse (5.10),
 * drawn from sim state each frame:
 * - the can supply: a tag "Cans 4/6", and the sheen supply one with each unlocked sheen's units
 *   ("M4 E1 S0"); orange when low, red when out, with a word ("Low", "Out") as well as the color;
 * - each mixer: "Empty: Y" or "Low: W R" under it when a canister is (6.5: the canisters on top
 *   show every level, drawn by `supplyStockViews.ts`, so the old row of level bars is gone);
 * - a player carrying a case or a cartridge: it, drawn in front of them, with what it is.
 * The words come from `supplyLabels.ts` (pure, tested without PixiJS).
 */

const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif'
const LEVEL_COLORS: Record<SupplyLevel, { fill: number; text: number }> = {
  ok: { fill: PALETTE.cream, text: PALETTE.ink },
  low: { fill: PALETTE.orange, text: PALETTE.ink },
  out: { fill: PALETTE.focusWarning, text: PALETTE.cream },
}
/** Screen pixels below a station's slot spot of its tag or gauge (under the machine tag). */
const BELOW = 26
/**
 * Where a mixer's low/empty word goes from its tag spot: under its own state tag ("Free", "Bad
 * mix") and shifted west, clear of the tag of a machine beside it to the east.
 */
const GAUGE_OFFSET = { x: -40, y: 16 }

interface Entry {
  root: Container
  g: Graphics
  label: Text
  drawn: string
}

export interface SupplyViews {
  /**
   * Draws the levels for `state`; `playerSpot` gives where a player's hands are on screen (or
   * `undefined` if they aren't drawn).
   */
  update(
    state: GameState,
    playerSpot: (id: PlayerId) => ScreenPoint | undefined,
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
      const g = new Graphics()
      const label = new Text({
        text: '',
        resolution: 2,
        style: { fontFamily: FONT, fontSize: 13, fontWeight: '700', fill: PALETTE.ink },
      })
      label.anchor.set(0.5, 0.5)
      root.addChild(g, label)
      layer.addChild(root)
      e = { root, g, label, drawn: '' }
      entries.set(key, e)
    }
    return e
  }
  const pill = (e: Entry, text: string, fill: number, color: number, contrast: boolean) => {
    e.label.text = text
    e.label.style.fill = contrast ? 0x000000 : color
    const w = e.label.width + 14
    const h = e.label.height + 4
    e.g
      .roundRect(-w / 2, -h / 2, w, h, h / 2)
      .fill(contrast ? 0xffffff : fill)
      .stroke({ width: contrast ? 3 : 2, color: contrast ? 0x000000 : PALETTE.ink })
  }
  const stationSpot = (state: GameState, stationId: string): ScreenPoint | null => {
    const station = state.layout.stations.find((s) => s.id === stationId)
    if (!station) return null
    const spot = slotSpot(station, 0)
    const p = worldToScreen(spot.x, spot.y, 6)
    return { x: p.x, y: p.y + BELOW }
  }
  return {
    update(state, playerSpot, highContrast) {
      const labels = supplyLabels(state, config)
      const live = new Set<string>()
      for (const tag of labels.tags) {
        const p = stationSpot(state, tag.stationId)
        if (!p) continue
        const key = `tag/${tag.stationId}`
        live.add(key)
        const e = entry(key)
        const word = tag.level === 'out' ? ' · Out' : tag.level === 'low' ? ' · Low' : ''
        const drawn = `${tag.text}${word}/${tag.level}/${highContrast}`
        if (e.drawn !== drawn) {
          e.drawn = drawn
          e.g.clear()
          const c = LEVEL_COLORS[tag.level]
          pill(e, `${tag.text}${word}`, c.fill, c.text, highContrast)
        }
        e.root.position.set(p.x, p.y)
        e.root.zIndex = p.y
      }
      for (const gauge of labels.gauges) {
        // 6.5: the canisters on the mixer show their levels; the word says which are low or out.
        if (!gauge.word || !gauge.text) continue
        const p = stationSpot(state, gauge.stationId)
        if (!p) continue
        const key = `gauge/${gauge.stationId}`
        live.add(key)
        const e = entry(key)
        const drawn = `${gauge.text}/${highContrast}`
        if (e.drawn !== drawn) {
          e.drawn = drawn
          e.g.clear()
          const out = gauge.word === 'Empty'
          pill(
            e,
            gauge.text,
            out ? PALETTE.focusWarning : PALETTE.orange,
            out ? PALETTE.cream : PALETTE.ink,
            highContrast
          )
        }
        e.root.position.set(p.x + GAUGE_OFFSET.x, p.y + GAUGE_OFFSET.y)
        e.root.zIndex = p.y
      }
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
          if (carried.cartridge) {
            // A tall cartridge with a colored cap.
            e.g
              .roundRect(-9, -34, 18, 34, 4)
              .fill(PALETTE.can)
              .stroke({ width: 2, color: PALETTE.ink })
            e.g
              .roundRect(-9, -40, 18, 10, 3)
              .fill(carried.swatch)
              .stroke({ width: 2, color: PALETTE.ink })
          } else {
            // A case: a box with a stripe.
            e.g.rect(-20, -26, 40, 26).fill(carried.swatch).stroke({ width: 2, color: PALETTE.ink })
            e.g.rect(-20, -16, 40, 6).fill(PALETTE.teal)
          }
          e.label.text = carried.text
          e.label.style.fill = highContrast ? 0x000000 : PALETTE.ink
          const w = e.label.width + 10
          const h = e.label.height + 2
          e.g
            .roundRect(-w / 2, 4, w, h, h / 2)
            .fill(highContrast ? 0xffffff : PALETTE.cream)
            .stroke({ width: 2, color: PALETTE.ink })
          e.label.position.set(0, 4 + h / 2)
        }
        e.root.position.set(p.x, p.y)
        e.root.zIndex = Number.MAX_SAFE_INTEGER - 10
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
