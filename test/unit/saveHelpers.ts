import { SAVE_FORMAT_VERSION, type CampaignSave } from '../../src/save'

/** A valid save (Rosa hosting, Theo as partner, one can on the shelf), with changes. */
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
      storedCans: [{ stationId: 'shelf-1', slot: 1, base: 'white', state: 'open' }],
    },
    ...change,
  }
}
