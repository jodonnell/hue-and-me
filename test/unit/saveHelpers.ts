import { SAVE_FORMAT_VERSION, type CampaignSave } from '../../src/save'
import {
  emptyFront,
  finishedCanContents,
  noUpgrades,
  SHEEN_IDS,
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
        spentOnBase: 0,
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
      colorsSold: [],
      day: 1,
    },
    ...change,
  }
}

/**
 * `save` (plain JSON or a current save) as an older format wrote it, if its version says so.
 * Before 20 (8 oz cans): half the ounces in the stock (ingredients and resin), up front (canisters
 * and resin) and in stored and carried cans (ounces, water and resin); the rewrites below then
 * work on those halved figures.
 * Before 18 (8.1, paint bases): no water, resin or scoops in cans, sheen units in the stock and
 * up front instead of resin and powder, and `spentOnSheens` (from format 6) for `spentOnBase`.
 * Before 13: no supplies up front. Before 12: whole ounces in cans and stock, and no 5.4 totals.
 * Returns a plain JSON copy.
 */
export function legacy<T>(save: T): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(save)) as Record<string, unknown>
  const campaign = copy.campaign as Record<string, unknown> | undefined
  if (typeof copy.version !== 'number' || copy.version >= 20 || !campaign) return copy
  const version = copy.version
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
  // Halves the numbers in `record`'s fields `keys` (the copy is its own, so in place).
  const halve = (record: Record<string, unknown>, keys: string[]) => {
    for (const key of keys) {
      const value = record[key]
      if (typeof value === 'number') record[key] = value / 2
    }
  }
  const halveOunces = (record: unknown) => {
    if (isRecord(record) && isRecord(record.ounces)) {
      halve(record.ounces, Object.keys(record.ounces))
    }
  }
  if (isRecord(campaign.stock)) {
    halveOunces(campaign.stock)
    halve(campaign.stock, ['resin'])
  }
  if (isRecord(campaign.front)) {
    const canisters = campaign.front.canisters
    if (Array.isArray(canisters)) canisters.forEach(halveOunces)
    halve(campaign.front, ['resin'])
  }
  for (const key of ['storedCans', 'carriedCans']) {
    const cans = campaign[key]
    if (!Array.isArray(cans)) continue
    for (const can of cans) {
      halveOunces(can)
      if (isRecord(can)) halve(can, ['water', 'resin'])
    }
  }
  if (version >= 18) return copy
  const noSheens = Object.fromEntries(SHEEN_IDS.map((id) => [id, 0]))
  const whole = (ounces: unknown) =>
    isRecord(ounces) && version < 12
      ? Object.fromEntries(
          Object.entries(ounces).map(([id, n]) => [id, typeof n === 'number' ? n / 100 : n])
        )
      : ounces
  for (const key of ['storedCans', 'carriedCans']) {
    const cans = campaign[key]
    if (!Array.isArray(cans)) continue
    campaign[key] = cans.map((can: unknown) => {
      if (!isRecord(can)) return can
      const { water: _water, resin: _resin, scoops: _scoops, ...old } = can
      void [_water, _resin, _scoops]
      return 'ounces' in old ? { ...old, ounces: whole(old.ounces) } : old
    })
  }
  const stock = campaign.stock
  if (isRecord(stock)) {
    const { resin: _resin, powder: _powder, ...old } = stock
    void [_resin, _powder]
    campaign.stock = { sheens: noSheens, ...old, ounces: whole(old.ounces) }
  }
  // The supplies up front came with format 13.
  const front = campaign.front
  if (version < 13) delete campaign.front
  else if (isRecord(front)) campaign.front = { sheens: noSheens, ...front }
  const stats = campaign.stats
  if (isRecord(stats)) {
    const { spentOnBase, ...old } = stats
    // Spending by category came with format 6.
    campaign.stats =
      version >= 6 && spentOnBase !== undefined ? { ...old, spentOnSheens: spentOnBase } : old
    if (version < 12) {
      delete (campaign.stats as Record<string, unknown>).perfectMixes
      delete (campaign.stats as Record<string, unknown>).mixBonuses
    }
  }
  return copy
}
