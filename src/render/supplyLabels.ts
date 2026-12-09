import {
  CONFIG,
  isCartridge,
  isSheenProduct,
  productName,
  type Config,
  type GameState,
  type PlayerId,
  type ProductId,
  upgradedConfig,
} from '@/src/sim'
import { PALETTE } from './palette'

/*
 * What the players carrying a case or cartridge show (5.10), worked out from sim state alone so it
 * can be tested without PixiJS (drawn by `supplyViews.ts`). Supplies have no tag: their stock is
 * drawn unit by unit (6.5, `supplyStock.ts`), and the mixers' canisters show their levels with no
 * words (playtest: "remove any extra warnings, i want it to be all visual"; the HUD's stock
 * warnings stay).
 */

export interface CarriedSupply {
  playerId: PlayerId
  product: ProductId
  cartridge: boolean
  /** What it is, short: "Cans", "Matte", "White". */
  text: string
  swatch: number
}

export interface SupplyLabels {
  carried: CarriedSupply[]
}

/** What the carriers show (see the module comment). */
export function supplyLabels(state: GameState, base: Config = CONFIG): SupplyLabels {
  // 6.9: the front's limits as the store's upgrades make them.
  const config = upgradedConfig(base, state.upgrades)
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
  return { carried }
}
