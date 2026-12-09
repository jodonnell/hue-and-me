import type { MixerPanelHud } from '@/src/session'
import { amountParts, recipeUnits, type BaseLiquidId, type SheenId } from '@/src/sim'
import { sheenName } from './prompts'

/*
 * The base station panel's words and marks (8.2), apart from the panel so they can be tested on
 * their own.
 */

/** A base to aim at: an order item (its amount and sheen), or a full can of any sheen. */
export interface BaseTarget {
  key: string
  /** "#3 (mine)" or "Full can". */
  label: string
  /** Hundredths of an ounce of paint the base is for. */
  amount: number
  sheen: SheenId | null
}

/**
 * The orders the panel offers, then always a full can last, so a base can be prepared in advance
 * whatever is open.
 */
export function baseTargets(panel: Readonly<MixerPanelHud>): BaseTarget[] {
  return [
    ...panel.targets.map((t) => ({
      key: `order:${t.orderNumber}/${t.item}`,
      label: `#${t.orderNumber}${t.mine ? ' (mine)' : ''}`,
      amount: t.amount,
      sheen: t.sheen,
    })),
    { key: 'full', label: 'Full can', amount: recipeUnits(), sheen: null },
  ]
}

/** "2 scoops · Satin", "1 scoop · Semi-Gloss", or just the scoops if they make no sheen. */
export function scoopText(scoops: number, sheen: SheenId | null): string {
  const count = `${scoops} scoop${scoops === 1 ? '' : 's'}`
  return sheen ? `${count} · ${sheenName(sheen)}` : count
}

/**
 * Where the cup's marks go for a base of `amount` (8.2: a quarter of it water, a quarter resin):
 * the water's level, then the resin's on top of it, in hundredths of an ounce.
 */
export function baseMarks(amount: number): { id: BaseLiquidId; at: number }[] {
  const parts = amountParts(amount)
  return [
    { id: 'water', at: parts.water },
    { id: 'resin', at: parts.water + parts.resin },
  ]
}
