import { Graphics, type Container, type Filter } from 'pixi.js'
import { CONFIG, type Config, type GameState } from '@/src/sim'
import { IN_STATION_DEPTH } from './depth'
import { drawStationStock } from './supplyArt'
import { supplyStock, type StationStock } from './supplyStock'

/*
 * The stock standing on the supplies, mixers and warehouse shelves (6.5), one Graphics per
 * station in the object layer, just over the station (under its cans and anything in front of
 * it). What's drawn is worked out again only when the stock, the front, the unlocks or the layout
 * change, and a station's Graphics is redrawn only when what it shows does.
 */

/** Where a station's sprite is and its depth rank, or `undefined` if it isn't drawn. */
export type StationPlace = (
  stationId: string
) => { x: number; y: number; zIndex: number } | undefined

export interface SupplyStockViews {
  update(state: GameState, place: StationPlace): void
  /** Lights up the stock on the station in the local player's focus (with its sprite), or none. */
  highlight(stationId: string | null, filter: Filter): void
  destroy(): void
}

export function createSupplyStockViews(
  layer: Container,
  config: Config = CONFIG
): SupplyStockViews {
  const entries = new Map<string, { g: Graphics; key: string; lit: boolean }>()
  let lit: { stationId: string | null; filter: Filter | null } = { stationId: null, filter: null }
  let source: unknown[] = []
  let list: StationStock[] = []
  return {
    update(state, place) {
      // What players carry (a case in hands is off its shelf); not the players themselves, who
      // change every tick as they move.
      const carried = state.players.map((p) => p.carrying ?? '').join()
      const inputs = [state.layout, state.front, state.stock, state.unlocks, carried]
      if (inputs.some((x, i) => x !== source[i])) {
        source = inputs
        list = supplyStock(state, config)
      }
      const live = new Set<string>()
      for (const stock of list) {
        const at = place(stock.stationId)
        if (!at) continue
        live.add(stock.stationId)
        let entry = entries.get(stock.stationId)
        if (!entry) {
          entry = { g: new Graphics(), key: '', lit: false }
          layer.addChild(entry.g)
          entries.set(stock.stationId, entry)
        }
        if (entry.key !== stock.key) {
          entry.key = stock.key
          drawStationStock(entry.g, stock)
        }
        entry.g.position.set(at.x, at.y)
        entry.g.zIndex = at.zIndex + IN_STATION_DEPTH.stock
        const on = lit.stationId === stock.stationId && lit.filter !== null
        if (on !== entry.lit) {
          entry.lit = on
          entry.g.filters = on && lit.filter ? [lit.filter] : []
        }
      }
      for (const [id, entry] of entries) {
        if (live.has(id)) continue
        entry.g.destroy()
        entries.delete(id)
      }
    },
    highlight(stationId, filter) {
      lit = { stationId, filter }
    },
    destroy() {
      for (const entry of entries.values()) entry.g.destroy()
      entries.clear()
    },
  }
}
