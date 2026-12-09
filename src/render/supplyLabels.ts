import {
  CONFIG,
  INGREDIENT_IDS,
  canistersOf,
  isCartridge,
  isSheenProduct,
  productName,
  toUnits,
  type Config,
  type GameState,
  type PlayerId,
  type ProductId,
  upgradedConfig,
} from '@/src/sim'
import { PALETTE } from './palette'

/*
 * What the mixers' canisters and the players carrying a case or cartridge show (5.10), worked
 * out from sim state alone so it can be tested without PixiJS (drawn by `supplyViews.ts`). The
 * can and sheen supplies have no tag: their stock is drawn unit by unit (6.5, `supplyStock.ts`).
 */

export type SupplyLevel = 'ok' | 'low' | 'out'

export interface CanisterGauge {
  stationId: string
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
  gauges: CanisterGauge[]
  carried: CarriedSupply[]
}

/** What the mixers and carriers show (see the module comment). */
export function supplyLabels(state: GameState, base: Config = CONFIG): SupplyLabels {
  // 6.9: the front's limits as the store's upgrades make them.
  const config = upgradedConfig(base, state.upgrades)
  const { front } = state
  const gauges: CanisterGauge[] = []
  const lowCanister = toUnits(config.front.low.canisterOunces)
  for (const station of state.layout.stations) {
    if (station.type === 'mixer') {
      const ounces = canistersOf(front, station.id)
      const unlocked = INGREDIENT_IDS.filter((id) => state.unlocks.ingredients.includes(id))
      const short = (id: string) => config.ingredients.find((i) => i.id === id)?.shortId ?? id
      const empty = unlocked.filter((id) => ounces[id] <= 0)
      const low = unlocked.filter((id) => ounces[id] > 0 && ounces[id] <= lowCanister)
      const word = empty.length > 0 ? 'Empty' : low.length > 0 ? 'Low' : null
      const which = empty.length > 0 ? empty : low
      gauges.push({
        stationId: station.id,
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
  return { gauges, carried }
}
