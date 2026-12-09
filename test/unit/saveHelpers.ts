import { SAVE_FORMAT_VERSION, type CampaignSave } from '../../src/save'
import {
  emptyFront,
  finishedCanContents,
  noUpgrades,
  startingStock,
  startingUnlocks,
} from '../../src/sim'

/**
 * A valid save (Rosa hosting, Theo as partner, a stored can of Sky Blue Matte on the shelf, the
 * starting stock and unlocks), with changes.
 */
export function sampleSave(change: Partial<CampaignSave> = {}): CampaignSave {
  return {
    version: SAVE_FORMAT_VERSION,
    id: '0123456789abcdef',
    label: 'Rosa & Theo',
    createdAt: Date.UTC(2026, 11, 1),
    savedAt: Date.UTC(2026, 11, 7, 15, 4),
    roomCode: 'HUE234',
    selfId: 'p1',
    fromPartner: false,
    campaign: {
      players: [
        { id: 'p1', name: 'Rosa', apron: 'teal' },
        { id: 'p2', name: 'Theo', apron: 'orange' },
      ],
      storedCans: [
        {
          stationId: 'shelf-1',
          slot: 1,
          ...finishedCanContents('BLU-02', 'matte'),
          state: 'stored',
        },
      ],
      carriedCans: [],
      stock: startingStock(),
      front: emptyFront(),
      unlocks: startingUnlocks(),
      upgrades: noUpgrades(),
      cash: 150,
      creditOwed: 0,
      stats: {
        cansSold: 0,
        sales: 0,
        tips: 0,
        customersServed: 0,
        customersLost: 0,
        materialCost: 0,
        waste: 0,
        walkOutTips: 0,
        spentOnCans: 0,
        spentOnSheens: 0,
        spentOnIngredients: 0,
        spentOnStorage: 0,
        spentOnEquipment: 0,
        creditTaken: 0,
        creditRepaid: 0,
        fulfilmentTicks: 0,
        satisfaction: 0,
        perfectMixes: 0,
        mixBonuses: 0,
      },
      // What the review before day 1 would have kept: the shelf's can.
      closing: {
        day: 0,
        storedValue: finishedCanContents('BLU-02', 'matte').cost,
        workInProgress: 0,
      },
      shelves: [{ id: 'shelf-1', slots: 2 }],
      expansions: 0,
      machines: [],
      arranged: [],
      day: 1,
    },
    ...change,
  }
}

/**
 * `save` (plain JSON or a current save) as a format before 12 wrote it, if its version says so:
 * whole ounces in cans and stock, and no 5.4 totals. Returns a plain JSON copy.
 */
export function legacy<T>(save: T): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(save)) as Record<string, unknown>
  const campaign = copy.campaign as Record<string, unknown> | undefined
  if (typeof copy.version !== 'number' || copy.version >= 12 || !campaign) return copy
  const whole = (ounces: unknown) =>
    ounces && typeof ounces === 'object'
      ? Object.fromEntries(
          Object.entries(ounces).map(([id, n]) => [id, typeof n === 'number' ? n / 100 : n])
        )
      : ounces
  for (const key of ['storedCans', 'carriedCans']) {
    const cans = campaign[key]
    if (!Array.isArray(cans)) continue
    campaign[key] = cans.map((can: unknown) =>
      can && typeof can === 'object' && 'ounces' in can
        ? { ...can, ounces: whole(can.ounces) }
        : can
    )
  }
  const stock = campaign.stock as Record<string, unknown> | undefined
  if (stock && typeof stock === 'object') stock.ounces = whole(stock.ounces)
  const stats = campaign.stats as Record<string, unknown> | undefined
  if (stats && typeof stats === 'object') {
    delete stats.perfectMixes
    delete stats.mixBonuses
  }
  return copy
}
