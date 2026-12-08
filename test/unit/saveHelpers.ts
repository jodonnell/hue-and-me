import { SAVE_FORMAT_VERSION, type CampaignSave } from '../../src/save'
import { finishedCanContents, startingStock, startingUnlocks } from '../../src/sim'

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
      unlocks: startingUnlocks(),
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
      },
      // What the review before day 1 would have kept: the shelf's can.
      closing: {
        day: 0,
        storedValue: finishedCanContents('BLU-02', 'matte').cost,
        workInProgress: 0,
      },
      shelfCapacity: 2,
      expansions: 0,
      machines: [],
      day: 1,
    },
    ...change,
  }
}
