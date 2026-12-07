import { NET_CONFIG } from '../../src/net'
import {
  SAVE_CONFIG,
  SAVE_FORMAT_VERSION,
  campaignLabel,
  createSaveStore,
  isCampaignId,
  newCampaignId,
  parseSave,
} from '../../src/save'
import { memoryStorage } from './netHelpers'
import { sampleSave } from './saveHelpers'

/** A save as untrusted JSON, with changes. */
function raw(change: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...JSON.parse(JSON.stringify(sampleSave())), ...change }
}

function rawCampaign(change: Record<string, unknown>) {
  return raw({ campaign: { ...(raw().campaign as object), ...change } })
}

describe('parseSave', () => {
  it('accept a good save as it is', () => {
    expect(parseSave(raw())).toEqual({ ok: true, save: sampleSave() })
  })

  it('drop unknown fields, everywhere', () => {
    const value = raw({ extra: 1, ['__proto__']: { polluted: true } })
    ;(value.campaign as Record<string, unknown>).more = 2
    const result = parseSave(JSON.parse(JSON.stringify(value)))
    expect(result).toEqual({ ok: true, save: sampleSave() })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('refuse saves with missing or out-of-range essentials', () => {
    const broken = [
      null,
      [],
      'save',
      raw({ version: 0 }),
      raw({ version: '1' }),
      raw({ id: 'not-hex' }),
      raw({ savedAt: -1 }),
      raw({ savedAt: 1.5 }),
      raw({ createdAt: Number.MAX_SAFE_INTEGER }),
      raw({ selfId: 'p3' }),
      raw({ fromPartner: 'yes' }),
      raw({ campaign: null }),
      rawCampaign({ players: [] }),
      rawCampaign({
        players: [
          { id: 'p1', name: 'A', apron: 'teal' },
          { id: 'p1', name: 'B', apron: 'orange' },
        ],
      }),
      rawCampaign({
        players: [
          { id: 'p1', name: 'A', apron: 'teal' },
          { id: 'p2', name: 'B', apron: 'teal' },
        ],
      }),
      rawCampaign({
        players: [
          { id: 'p1', name: 'A', apron: 'purple' },
          { id: 'p2', name: 'B', apron: 'teal' },
        ],
      }),
      rawCampaign({ storedCans: {} }),
      rawCampaign({
        storedCans: [{ stationId: 'shelf-1', slot: -1, base: 'white', state: 'open' }],
      }),
      rawCampaign({
        storedCans: [
          { stationId: 'shelf-1', slot: SAVE_CONFIG.maxSlots, base: 'white', state: 'open' },
        ],
      }),
      rawCampaign({ storedCans: [{ stationId: '', slot: 0, base: 'white', state: 'open' }] }),
      rawCampaign({ storedCans: [{ stationId: 'shelf-1', slot: 0, base: 'deep', state: 'open' }] }),
      rawCampaign({ storedCans: [{ stationId: 'shelf-1', slot: 0, base: 'white', state: 'wet' }] }),
      rawCampaign({
        storedCans: Array.from({ length: SAVE_CONFIG.maxStoredCans + 1 }, (_, slot) => ({
          stationId: 'shelf-1',
          slot: slot % 2,
          base: 'white',
          state: 'open',
        })),
      }),
    ]
    for (const value of broken) expect(parseSave(value)).toEqual({ ok: false, error: 'invalid' })
  })

  it('clean names and labels, and leave out malformed extras', () => {
    const result = parseSave(
      raw({
        label: '  Our\u0000  shop ‮' + 'x'.repeat(100),
        roomCode: 'not a code',
        createdAt: Date.UTC(2027, 0, 1),
        campaign: {
          players: [
            { id: 'p2', name: '  Theo\n', apron: 'orange' },
            { id: 'p1', name: '🎨', apron: 'teal' },
          ],
          storedCans: [],
        },
      })
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.save.label).toBe(`Our shop ${'x'.repeat(SAVE_CONFIG.maxLabelChars - 9)}`)
    expect(result.save.roomCode).toBeNull()
    // Never created after it was saved.
    expect(result.save.createdAt).toBe(result.save.savedAt)
    // In id order; an emoji-only name gets the default.
    expect(result.save.campaign.players).toEqual([
      { id: 'p1', name: 'Player 1', apron: 'teal' },
      { id: 'p2', name: 'Theo', apron: 'orange' },
    ])
  })

  it('label a campaign after its players when it has no label', () => {
    expect(parseSave(raw({ label: ' ' }))).toMatchObject({
      ok: true,
      save: { label: 'Rosa & Theo' },
    })
    expect(campaignLabel(sampleSave().campaign)).toBe('Rosa & Theo')
  })

  it('refuse saves from a newer format', () => {
    expect(parseSave(raw({ version: SAVE_FORMAT_VERSION + 1 }))).toEqual({
      ok: false,
      error: 'futureVersion',
    })
  })
})

describe('campaign ids', () => {
  it('are random hex of the configured length', () => {
    const id = newCampaignId()
    expect(id).toHaveLength(SAVE_CONFIG.campaignIdBytes * 2)
    expect(isCampaignId(id)).toBe(true)
    expect(newCampaignId()).not.toBe(id)
    expect(newCampaignId((bytes) => bytes.fill(0xab))).toBe(
      'ab'.repeat(SAVE_CONFIG.campaignIdBytes)
    )
  })
})

describe('the save store', () => {
  const at = (minutes: number) => Date.UTC(2026, 11, 7, 12, minutes)
  const idOf = (n: number) => n.toString(16).padStart(16, '0')

  it('list, load and delete campaigns, newest first', () => {
    const storage = memoryStorage()
    const saves = createSaveStore(storage)
    expect(saves.list()).toEqual([])
    const older = sampleSave({ id: idOf(1), savedAt: at(1), createdAt: at(0) })
    const newer = sampleSave({ id: idOf(2), savedAt: at(5), createdAt: at(0) })
    expect(saves.put(older)).toBe('stored')
    expect(saves.put(newer)).toBe('stored')
    expect(saves.list()).toEqual([newer, older])
    expect(saves.get(idOf(1))).toEqual(older)
    expect(saves.get(idOf(9))).toBeNull()

    // Saving a campaign again replaces it.
    const again = { ...older, savedAt: at(9) }
    expect(saves.put(again)).toBe('stored')
    expect(saves.list()).toEqual([again, newer])
    // But never by an older save of it (e.g. an old code imported again).
    expect(saves.put(older)).toBe('newerKept')
    expect(saves.list()).toEqual([again, newer])

    saves.remove(idOf(1))
    expect(saves.list()).toEqual([newer])
    // Another store on the same storage (another tab) sees the same.
    expect(createSaveStore(storage).list()).toEqual([newer])
  })

  it('keep at most the configured number, forgetting the least recently saved', () => {
    const saves = createSaveStore(memoryStorage())
    for (let n = 0; n < SAVE_CONFIG.maxCampaigns + 3; n++) {
      saves.put(sampleSave({ id: idOf(n + 1), savedAt: at(n), createdAt: at(0) }))
    }
    const list = saves.list()
    expect(list).toHaveLength(SAVE_CONFIG.maxCampaigns)
    expect(list.at(-1)?.id).toBe(idOf(4))
    // One older than everything kept doesn't fit, and says so.
    expect(saves.put(sampleSave({ id: idOf(99), savedAt: at(0), createdAt: at(0) }))).toBe(
      'evicted'
    )
    expect(saves.get(idOf(99))).toBeNull()
  })

  it("never let a partner's copy push out this browser's own saves", () => {
    const saves = createSaveStore(memoryStorage())
    for (let n = 0; n < SAVE_CONFIG.maxCampaigns; n++) {
      saves.put(sampleSave({ id: idOf(n + 1), savedAt: at(n), createdAt: at(0) }))
    }
    const flood = (n: number) =>
      saves.putPartnerCopy(sampleSave({ id: idOf(100 + n), savedAt: at(50 + n), createdAt: at(0) }))
    expect(flood(1)).toBe('evicted')
    expect(saves.list().every((s) => !s.fromPartner)).toBe(true)
    expect(saves.list()).toHaveLength(SAVE_CONFIG.maxCampaigns)
    // With a partner copy in the list, a newer copy replaces that one, never an own save.
    saves.remove(idOf(1))
    expect(flood(2)).toBe('stored')
    expect(flood(3)).toBe('stored')
    const list = saves.list()
    expect(list.filter((s) => s.fromPartner).map((s) => s.id)).toEqual([idOf(103)])
    expect(list.filter((s) => !s.fromPartner)).toHaveLength(SAVE_CONFIG.maxCampaigns - 1)
  })

  it('skip anything unreadable in storage', () => {
    const storage = memoryStorage()
    const good = sampleSave()
    storage.setItem(
      SAVE_CONFIG.storageKey,
      JSON.stringify([good, { id: 'junk' }, 7, { ...good, version: SAVE_FORMAT_VERSION + 1 }])
    )
    expect(createSaveStore(storage).list()).toEqual([good])
    for (const junk of ['{', '{}', 'x'.repeat(SAVE_CONFIG.maxStoredChars + 1)]) {
      storage.setItem(SAVE_CONFIG.storageKey, junk)
      expect(createSaveStore(storage).list()).toEqual([])
    }
  })

  it('keep a partner copy only if it is newer than what this browser has', () => {
    const saves = createSaveStore(memoryStorage())
    const own = sampleSave({ savedAt: at(5) })
    saves.put(own)
    const copy = { ...own, selfId: 'p2' as const, fromPartner: true }
    expect(saves.putPartnerCopy(copy)).toBe('alreadySaved')
    expect(saves.putPartnerCopy({ ...copy, savedAt: at(4) })).toBe('newerKept')
    expect(saves.list()).toEqual([own])
    const later = { ...copy, savedAt: at(6) }
    expect(saves.putPartnerCopy(later)).toBe('stored')
    expect(saves.list()).toEqual([later])
  })

  it('cope with storage that is missing, full or blocked', () => {
    expect(createSaveStore(null).put(sampleSave())).toBe('failed')
    expect(createSaveStore(null).list()).toEqual([])
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
    }
    const saves = createSaveStore(blocked)
    expect(saves.put(sampleSave())).toBe('failed')
    expect(saves.list()).toEqual([])
    expect(() => saves.remove(sampleSave().id)).not.toThrow()
  })
})

describe('size limits', () => {
  it('match between the save layer and the protocol', () => {
    expect(NET_CONFIG.maxSaveCodeChars).toBe(SAVE_CONFIG.maxCodeChars)
  })
})
