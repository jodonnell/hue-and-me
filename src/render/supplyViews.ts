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
 * - each mixer: a row of small level bars, one per unlocked ingredient, in the ingredient's color
 *   with its short id under it, and an "Empty" or "Low" word under the row when one is;
 * - a player carrying a case or a cartridge: it, drawn in front of them, with what it is.
 * The words come from `supplyLabels.ts` (pure, tested without PixiJS).
 */

const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif'
const LEVEL_COLORS: Record<SupplyLevel, { fill: number; text: number }> = {
  ok: { fill: PALETTE.cream, text: PALETTE.ink },
  low: { fill: PALETTE.orange, text: PALETTE.ink },
  out: { fill: PALETTE.focusWarning, text: PALETTE.cream },
}
const BAR_WIDTH = 9
const BAR_HEIGHT = 22
const BAR_GAP = 3
/** Screen pixels below a station's slot spot of its tag or gauge (under the machine tag). */
const BELOW = 26
/** Further down for a mixer's gauge, whose box reaches up above its anchor. */
const GAUGE_DROP = 20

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
        const p = stationSpot(state, gauge.stationId)
        if (!p) continue
        const key = `gauge/${gauge.stationId}`
        live.add(key)
        const e = entry(key)
        const bars = gauge.bars.map((b) => `${b.short}${b.fraction.toFixed(2)}`).join()
        const drawn = `${bars}/${gauge.text}/${highContrast}`
        if (e.drawn !== drawn) {
          e.drawn = drawn
          e.g.clear()
          const n = gauge.bars.length
          const width = n * BAR_WIDTH + (n - 1) * BAR_GAP
          const left = -width / 2
          e.g
            .roundRect(left - 5, -BAR_HEIGHT - 5, width + 10, BAR_HEIGHT + 10, 5)
            .fill(highContrast ? 0xffffff : PALETTE.cream)
            .stroke({ width: 2, color: highContrast ? 0x000000 : PALETTE.ink })
          gauge.bars.forEach((bar, i) => {
            const x = left + i * (BAR_WIDTH + BAR_GAP)
            e.g.rect(x, -BAR_HEIGHT, BAR_WIDTH, BAR_HEIGHT).fill(PALETTE.metalDark)
            const h = Math.round(bar.fraction * BAR_HEIGHT)
            if (h > 0) e.g.rect(x, -h, BAR_WIDTH, h).fill(bar.swatch)
            e.g.rect(x, -BAR_HEIGHT, BAR_WIDTH, BAR_HEIGHT).stroke({ width: 1, color: PALETTE.ink })
          })
          e.label.text = gauge.text ?? ''
          e.label.visible = gauge.word !== null
          e.label.style.fill = highContrast ? 0x000000 : PALETTE.cream
          if (gauge.word) {
            const w = e.label.width + 12
            const h = e.label.height + 2
            e.g
              .roundRect(-w / 2, 6, w, h, h / 2)
              .fill(
                highContrast
                  ? 0xffffff
                  : gauge.word === 'Empty'
                    ? PALETTE.focusWarning
                    : PALETTE.orange
              )
              .stroke({ width: 2, color: highContrast ? 0x000000 : PALETTE.ink })
            e.label.style.fill = highContrast
              ? 0x000000
              : gauge.word === 'Low'
                ? PALETTE.ink
                : PALETTE.cream
            e.label.position.set(0, 6 + h / 2)
          }
        }
        // Clear of the machine's own state tag ("Free", "Bad mix") just above.
        e.root.position.set(p.x, p.y + GAUGE_DROP)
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
