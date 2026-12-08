import {
  CONFIG,
  INGREDIENT_IDS,
  canistersOf,
  canisterUnits,
  isCartridge,
  isSheenProduct,
  productName,
  toUnits,
  type Config,
  type GameState,
  type PlayerId,
  type ProductId,
} from '@/src/sim'
import { PALETTE } from './palette'

/*
 * What the front supplies, the mixers' canisters and the players carrying a case or cartridge
 * show (5.10), worked out from sim state alone so it can be tested without PixiJS (drawn by
 * `supplyViews.ts`).
 */

export type SupplyLevel = 'ok' | 'low' | 'out'

export interface SupplyTag {
  stationId: string
  text: string
  level: SupplyLevel
}

export interface CanisterGauge {
  stationId: string
  bars: { short: string; swatch: number; fraction: number }[]
  /** "Empty" if a canister is empty, else "Low" if one is low, else `null`. */
  word: 'Empty' | 'Low' | null
  /** The words under the row: "Empty: Y", "Low: W R", or `null`. */
  text: string | null
}

export interface CarriedSupply {
  playerId: PlayerId
  product: ProductId
  cartridge: boolean
  /** What it is, short: "Cans", "Matte", "White". */
  text: string
  swatch: number
}

export interface SupplyLabels {
  tags: SupplyTag[]
  gauges: CanisterGauge[]
  carried: CarriedSupply[]
}

function levelOf(amount: number, low: number): SupplyLevel {
  return amount <= 0 ? 'out' : amount <= low ? 'low' : 'ok'
}

const WORST: SupplyLevel[] = ['ok', 'low', 'out']

/** What the front supplies, mixers and carriers show (see the module comment). */
export function supplyLabels(state: GameState, config: Config = CONFIG): SupplyLabels {
  const { front } = state
  const tags: SupplyTag[] = []
  const gauges: CanisterGauge[] = []
  const lowCanister = toUnits(config.front.low.canisterOunces)
  const full = canisterUnits(config)
  for (const station of state.layout.stations) {
    if (station.type === 'canSupply') {
      tags.push({
        stationId: station.id,
        text: `Cans ${front.emptyCans}/${config.front.emptyCans}`,
        level: levelOf(front.emptyCans, config.front.low.emptyCans),
      })
    } else if (station.type === 'sheenSupply') {
      const parts = state.unlocks.sheens.map((id) => {
        const sheen = config.sheens.find((s) => s.id === id)
        return {
          text: `${sheen?.shortName ?? id}${front.sheens[id]}`,
          level: levelOf(front.sheens[id], config.front.low.sheenUnits),
        }
      })
      const level = parts.reduce<SupplyLevel>(
        (worst, p) => (WORST.indexOf(p.level) > WORST.indexOf(worst) ? p.level : worst),
        'ok'
      )
      tags.push({ stationId: station.id, text: parts.map((p) => p.text).join(' '), level })
    } else if (station.type === 'mixer') {
      const ounces = canistersOf(front, station.id)
      const unlocked = INGREDIENT_IDS.filter((id) => state.unlocks.ingredients.includes(id))
      const bars = unlocked.map((id) => {
        const ingredient = config.ingredients.find((i) => i.id === id)
        return {
          short: ingredient?.shortId ?? id,
          swatch: ingredient?.swatch ?? PALETTE.metal,
          fraction: Math.max(0, Math.min(1, ounces[id] / full)),
        }
      })
      const short = (id: string) => config.ingredients.find((i) => i.id === id)?.shortId ?? id
      const empty = unlocked.filter((id) => ounces[id] <= 0)
      const low = unlocked.filter((id) => ounces[id] > 0 && ounces[id] <= lowCanister)
      const word = empty.length > 0 ? 'Empty' : low.length > 0 ? 'Low' : null
      const which = empty.length > 0 ? empty : low
      gauges.push({
        stationId: station.id,
        bars,
        word,
        text: word ? `${word}: ${which.map(short).join(' ')}` : null,
      })
    }
  }
  const carried: CarriedSupply[] = []
  for (const player of state.players) {
    const product = player.carrying
    if (!product) continue
    const cartridge = isCartridge(product)
    const ingredient = config.ingredients.find((i) => i.id === product)
    carried.push({
      playerId: player.id,
      product,
      cartridge,
      text: product === 'emptyCans' ? 'Cans' : productName(product, config),
      swatch: cartridge
        ? (ingredient?.swatch ?? PALETTE.metal)
        : isSheenProduct(product)
          ? PALETTE.woodLight
          : PALETTE.can,
    })
  }
  return { tags, gauges, carried }
}
