import {
  CONFIG,
  productName,
  supplyForm,
  type Config,
  type GameState,
  type PlayerId,
  type ProductId,
  upgradedConfig,
} from '@/src/sim'
import { BASE_CAPS } from './baseLook'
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
  /** 8.4: a case (empty cans), a cartridge (an ingredient's or resin's) or a bag (powder). */
  form: 'case' | 'cartridge' | 'bag'
  /** What it is, short: "Cans", "White", "Resin", "Powder". */
  text: string
  /** The case's colour, a cartridge's cap or a bag's band. */
  swatch: number
}

export interface SupplyLabels {
  carried: CarriedSupply[]
}

/** What carrying `product` shows. */
export function carriedSupply(
  playerId: PlayerId,
  product: ProductId,
  config: Config = CONFIG
): CarriedSupply {
  const ingredient = config.ingredients.find((i) => i.id === product)
  return {
    playerId,
    product,
    form: supplyForm(product),
    text:
      product === 'emptyCans'
        ? 'Cans'
        : product === 'powder'
          ? 'Powder'
          : productName(product, config),
    swatch:
      product === 'emptyCans'
        ? PALETTE.can
        : product === 'resin' || product === 'powder'
          ? BASE_CAPS[product]
          : (ingredient?.swatch ?? PALETTE.metal),
  }
}

/** What the carriers show (see the module comment). */
export function supplyLabels(state: GameState, base: Config = CONFIG): SupplyLabels {
  // 6.9: the front's limits as the store's upgrades make them.
  const config = upgradedConfig(base, state.upgrades)
  const carried: CarriedSupply[] = []
  for (const player of state.players) {
    if (player.carrying) carried.push(carriedSupply(player.id, player.carrying, config))
  }
  return { carried }
}
