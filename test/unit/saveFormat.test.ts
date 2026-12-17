// @vitest-environment node
import { NET_CONFIG } from '../../src/net'
import {
  SAVE_CONFIG,
  SAVE_FORMAT_VERSION,
  campaignLabel,
  createSaveStore,
  isCampaignId,
  newCampaignId,
  parseSave,
  type CampaignSave,
} from '../../src/save'
import {
  CONFIG,
  canAmount,
  canMatchesItem,
  zeroStats,
  emptyCanContents,
  finishedCanContents,
  mixedBaseContents,
  hammerTicks,
  materialCost,
  setLogSink,
  campaignUnlocks,
  createStoreLayout,
  createGameFromCampaign,
  emptyFront,
  fillFront,
  startingStock,
  toUnits,
  startingUnlocks,
} from '../../src/sim'
import { memoryStorage } from './netHelpers'
import { legacy, sampleSave } from './saveHelpers'

/**
 * What loading a save from before format 13 makes of it (5.10, `migrateV12`): the warehouse built
 * and unlocked, and the front filled from its stock (the can supply and the canisters of mixer-1
 * and the bought mixers), the rest staying in the warehouse. Format 18 (8.1, `migrateV17`) then
 * leaves out every kept can (its paint has no base) and gives it the starting resin and powder,
 * and format 19 (8.4, `migrateV18`) fills the base station's resin canister and powder hopper
 * from them.
 */
function migrated(save: CampaignSave): CampaignSave {
  const c = save.campaign
  const layout = createStoreLayout(CONFIG.store)
  const mixers = [
    ...layout.stations.filter((s) => s.type === 'mixer'),
    ...c.machines
      .filter((m) => CONFIG.machines[m.kind].type === 'mixer')
      .map((m) => ({ ...layout.stations[0], id: m.id, type: 'mixer' as const })),
  ]
  const filled = fillFront(c.stock, emptyFront(), { ...layout, stations: mixers }, c.unlocks)
  return {
    ...save,
    campaign: {
      ...c,
      expansions: Math.max(1, c.expansions),
      unlocks: {
        ...c.unlocks,
        expansions: [...new Set(['warehouse' as const, ...c.unlocks.expansions])],
      },
      storedCans: [],
      carriedCans: [],
      stock: {
        ...filled.stock,
        resin: startingStock().resin - baseFront().resin,
        powder: startingStock().powder - baseFront().powder,
      },
      front: { ...filled.front, ...baseFront() },
    },
  }
}

/**
 * A campaign as format 19 loads it from an older save with an empty front (8.4, `migrateV18`):
 * the base station's resin canister and powder hopper filled from its stock.
 */
function baseFilled(campaign: CampaignSave['campaign']): CampaignSave['campaign'] {
  const resin = Math.min(campaign.stock.resin, toUnits(CONFIG.front.resinOunces))
  const powder = Math.min(campaign.stock.powder, CONFIG.front.powderScoops)
  return {
    ...campaign,
    stock: {
      ...campaign.stock,
      resin: campaign.stock.resin - resin,
      powder: campaign.stock.powder - powder,
    },
    front: { ...campaign.front, resin, powder },
  }
}

/** The base station's resin and powder a migrated save starts with (8.4, from the starting stock). */
function baseFront(): { resin: number; powder: number } {
  return {
    resin: Math.min(startingStock().resin, toUnits(CONFIG.front.resinOunces)),
    powder: Math.min(startingStock().powder, CONFIG.front.powderScoops),
  }
}

/**
 * What a save from before format 6 kept, as loading it works out (`migrateV5`): nothing, as its
 * cans have no base (8.1) and can't be read any more.
 */
function nothingKept(save: CampaignSave): CampaignSave {
  const { closing } = save.campaign
  return {
    ...save,
    campaign: { ...save.campaign, closing: { ...closing, storedValue: 0, workInProgress: 0 } },
  }
}

/** A save as untrusted JSON, with changes. */
function raw(change: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...JSON.parse(JSON.stringify(sampleSave())), ...change }
}

function rawCampaign(change: Record<string, unknown>) {
  return raw({ campaign: { ...(raw().campaign as object), ...change } })
}

const NO_PAINT = { white: 0, yellow: 0, blue: 0, red: 0, black: 0 }

/** The sample save's stored can, as plain JSON. */
function storedCan(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(sampleSave().campaign.storedCans[0]))
}

function stock(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(sampleSave().campaign.stock))
}

function unlocks(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(sampleSave().campaign.unlocks))
}

/** A save as format 1 (v0.1) wrote it: one open White base can on the shelf. */
function v1Save(change: Record<string, unknown> = {}): Record<string, unknown> {
  const { campaign } = sampleSave()
  return {
    ...raw(),
    version: 1,
    campaign: {
      players: campaign.players,
      storedCans: [{ stationId: 'shelf-1', slot: 1, base: 'white', state: 'open' }],
    },
    ...change,
  }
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
        storedCans: Array.from({ length: SAVE_CONFIG.maxStoredCans + 1 }, (_, slot) => ({
          ...storedCan(),
          slot: slot % 2,
        })),
      }),
      rawCampaign({ stock: undefined }),
      rawCampaign({ stock: { ...stock(), emptyCans: -1 } }),
      rawCampaign({ stock: { ...stock(), emptyCans: SAVE_CONFIG.maxStockAmount + 1 } }),
      rawCampaign({ stock: { ...stock(), resin: undefined } }),
      rawCampaign({ stock: { ...stock(), resin: -1 } }),
      rawCampaign({ stock: { ...stock(), powder: 1.5 } }),
      rawCampaign({ stock: { ...stock(), ounces: { ...NO_PAINT, blue: 0.5 } } }),
      rawCampaign({ unlocks: undefined }),
      rawCampaign({ unlocks: { ...unlocks(), colors: 'all' } }),
      rawCampaign({ unlocks: { ...unlocks(), sheens: [1] } }),
    ]
    for (const value of broken) expect(parseSave(value)).toEqual({ ok: false, error: 'invalid' })
  })

  it("leave out (and log) a stored can it can't use, keeping the rest of the save", () => {
    const badCans: unknown[] = [
      null,
      'can',
      { ...storedCan(), slot: -1 },
      { ...storedCan(), slot: SAVE_CONFIG.maxSlots },
      { ...storedCan(), stationId: '' },
      { ...storedCan(), state: 'wet' },
      { ...storedCan(), sheen: 'glitter' },
      { ...storedCan(), sheen: undefined },
      { ...storedCan(), ounces: { white: 4 } },
      { ...storedCan(), ounces: { ...NO_PAINT, white: 1001 } }, // more than a can holds
      { ...storedCan(), ounces: { ...NO_PAINT, white: 2.5 } }, // not whole hundredths
      { ...storedCan(), ounces: NO_PAINT }, // stored, yet no paint
      { ...storedCan(), cost: -1 },
      { ...storedCan(), cost: 'free' },
      { ...storedCan(), state: 'empty' }, // empty, yet full of paint
      { ...storedCan(), sheen: null }, // paint without a sheen
      { stationId: 'shelf-1', slot: 0, base: 'white', state: 'open' }, // a v0.1 can in a v2 save
    ]
    const logged: string[] = []
    setLogSink((_level, message) => logged.push(message))
    try {
      for (const bad of badCans) {
        logged.length = 0
        const result = parseSave(rawCampaign({ storedCans: [bad, storedCan()] }))
        expect(result).toEqual({ ok: true, save: sampleSave() })
        expect(logged).toEqual(['Stored can left out of a save'])
      }
    } finally {
      setLogSink(null)
    }
  })

  it("recompute a stored can's cost at current prices", () => {
    const result = parseSave(rawCampaign({ storedCans: [{ ...storedCan(), cost: 999 }] }))
    expect(result).toEqual({ ok: true, save: sampleSave() })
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
          carriedCans: [],
          stock: stock(),
          front: JSON.parse(JSON.stringify(emptyFront())),
          unlocks: unlocks(),
          upgrades: {},
          cash: 150,
          creditOwed: 0,
          stats: sampleSave().campaign.stats,
          closing: { day: 0, storedValue: 0, workInProgress: 0 },
          shelves: [{ id: 'shelf-1', slots: 2 }],
          expansions: 0,
          machines: [],
          arranged: [],
          colorsSold: [],
          day: 1,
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

  it('keep stock, unlocks and part-done cans, fitting progress to the current config', () => {
    const hammering = { ...storedCan(), state: 'hammering', hammerTicks: 1_000_000, shakeTicks: 0 }
    const shaking = { ...storedCan(), state: 'shaking', shakeTicks: 7 }
    const sealed = { ...storedCan(), state: 'sealed', hammerTicks: 1, shakeTicks: 0 }
    const result = parseSave(
      rawCampaign({
        storedCans: [hammering, shaking, sealed],
        stock: { ...stock(), emptyCans: 2 },
        unlocks: {
          ingredients: ['red', 'white', 'glue'],
          sheens: ['satin'],
          colors: ['RED-01', 'OLD-99'],
          orderSize: 2,
          machines: ['dualShaker', 'shaker', 'hoverShaker'],
          expansions: ['warehouseExtension', 'spaceStation', 'warehouse'],
        },
      })
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const cans = result.save.campaign.storedCans
    expect(cans.map((c) => [c.state, c.hammerTicks, c.shakeTicks])).toEqual([
      ['hammering', hammerTicks() - 1, 0],
      ['shaking', hammerTicks(), 7],
      ['sealed', hammerTicks(), 0],
    ])
    expect(result.save.campaign.stock.emptyCans).toBe(2)
    // Config order; unknown entries (a retired color, say) left out.
    expect(result.save.campaign.unlocks).toEqual({
      ingredients: ['white', 'red'],
      sheens: ['satin'],
      colors: ['RED-01'],
      orderSize: 2,
      machines: ['shaker', 'dualShaker'],
      expansions: ['warehouse', 'warehouseExtension'],
    })
  })

  it('load a v0.1 save with the starting stock and unlocks, and no cans', () => {
    const result = parseSave(JSON.parse(JSON.stringify(v1Save())))
    expect(result).toEqual({
      ok: true,
      save: migrated({
        ...sampleSave(),
        campaign: {
          ...sampleSave().campaign,
          stock: startingStock(),
          unlocks: startingUnlocks(),
          // Format 6 counts its can (an empty can since format 2) kept as work in progress;
          // format 18 leaves the can out but not what the last review counted.
          closing: { day: 0, storedValue: 0, workInProgress: CONFIG.pricing.canCost },
        },
      }),
    })
    expect(SAVE_FORMAT_VERSION).toBe(21)
  })

  it('load a format 3 save (before days) at day 1, and keep the day of a format 4 save', () => {
    const { day: _day, ...beforeDays } = sampleSave().campaign
    void _day
    const v3 = { ...sampleSave(), version: 3, campaign: beforeDays }
    expect(parseSave(legacy(v3))).toEqual({ ok: true, save: nothingKept(migrated(sampleSave())) })
    const later = sampleSave({ campaign: { ...sampleSave().campaign, day: 12 } })
    expect(parseSave(JSON.parse(JSON.stringify(later)))).toEqual({ ok: true, save: later })
    for (const day of [0, -1, 1.5, '3', null]) {
      const bad = { ...sampleSave(), campaign: { ...sampleSave().campaign, day } }
      expect(parseSave(JSON.parse(JSON.stringify(bad)))).toEqual({ ok: false, error: 'invalid' })
    }
  })

  it('refuse a v0.1 save without a campaign or can list, and load one with bad cans', () => {
    const players = sampleSave().campaign.players
    for (const value of [
      v1Save({ campaign: null }),
      v1Save({ campaign: { players, storedCans: {} } }),
    ]) {
      expect(parseSave(value)).toEqual({ ok: false, error: 'invalid' })
    }
    const result = parseSave(
      v1Save({
        campaign: {
          players,
          storedCans: [
            { stationId: 'shelf-1', slot: 0, base: 'deep', state: 'open' },
            { stationId: 'shelf-1', slot: -1, base: 'white', state: 'open' },
            { stationId: 'shelf-1', slot: 0, base: 'white', state: 'wet' },
            { stationId: 'shelf-1', slot: 1, base: 'white', state: 'open' },
          ],
        },
      })
    )
    // Format 18 leaves out every can kept before it, good or bad.
    expect(result.ok && result.save.campaign.storedCans).toEqual([])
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

describe('format 3: cash, totals and carried cans', () => {
  it('loads a format 2 save with the starting cash, zero totals and nothing carried', () => {
    const v2Campaign = { ...(raw().campaign as Record<string, unknown>) }
    delete v2Campaign.carriedCans
    delete v2Campaign.cash
    delete v2Campaign.stats
    const result = parseSave(legacy({ ...raw(), version: 2, campaign: v2Campaign }))
    expect(result).toEqual({
      ok: true,
      save: nothingKept(
        migrated({
          ...sampleSave(),
          campaign: {
            ...sampleSave().campaign,
            carriedCans: [],
            cash: 150,
            stats: zeroStats(),
          },
        })
      ),
    })
  })

  it('keeps cash, totals and carried cans, and leaves out a carried can it cannot read', () => {
    setLogSink(() => {})
    const stats = {
      ...zeroStats(),
      cansSold: 4,
      sales: 110,
      tips: 7,
      customersServed: 3,
      customersLost: 2,
    }
    const result = parseSave(
      rawCampaign({
        cash: 321,
        stats,
        carriedCans: [
          { playerId: 'p2', ...emptyCanContents() },
          { playerId: 'p3', ...emptyCanContents() },
          { playerId: 'p1', ...emptyCanContents(), state: 'wet' },
        ],
      })
    )
    setLogSink(null)
    expect(result.ok && result.save.campaign).toMatchObject({
      cash: 321,
      stats,
      carriedCans: [{ playerId: 'p2', ...emptyCanContents() }],
    })
  })

  it.each([
    ['negative cash', { cash: -5 }],
    ['fractional cash', { cash: 2.5 }],
    ['no cash', { cash: undefined }],
    ['a negative total', { stats: { ...sampleSave().campaign.stats, sales: -1 } }],
    ['no totals', { stats: null }],
    ['carried cans that are not a list', { carriedCans: {} }],
    [
      'too many carried cans',
      {
        carriedCans: Array.from({ length: SAVE_CONFIG.maxCarriedCans + 1 }, () => ({
          playerId: 'p1',
          ...emptyCanContents(),
        })),
      },
    ],
  ])('refuses %s', (_name, change) => {
    expect(parseSave(rawCampaign(change))).toEqual({ ok: false, error: 'invalid' })
  })
})

describe('format 5: end-of-day results', () => {
  it('loads a format 4 save with zero material cost, waste, fulfilment and satisfaction', () => {
    const v4Stats = { cansSold: 4, sales: 110, tips: 7, customersServed: 3, customersLost: 2 }
    const result = parseSave(
      legacy({
        ...raw(),
        version: 4,
        campaign: { ...(raw().campaign as object), stats: v4Stats, day: 6 },
      })
    )
    expect(result).toEqual({
      ok: true,
      save: migrated({
        ...sampleSave(),
        campaign: {
          ...sampleSave().campaign,
          stats: { ...zeroStats(), ...v4Stats },
          // Its can has no base (8.1), so it counts for nothing.
          closing: { day: 5, storedValue: 0, workInProgress: 0 },
          // Worked out again from day 6 and $110 of sales (3.6): not enough sales for Red yet.
          unlocks: campaignUnlocks(6, { ...zeroStats(), ...v4Stats }),
          day: 6,
        },
      }),
    })
  })

  it('keeps every total of a format 5 save, and refuses a missing one', () => {
    const stats = {
      ...zeroStats(),
      materialCost: 40,
      waste: 9,
      fulfilmentTicks: 3600,
      satisfaction: 21_000,
    }
    const result = parseSave(rawCampaign({ stats }))
    expect(result.ok && result.save.campaign.stats).toEqual(stats)
    const missing: Partial<typeof stats> = { ...stats }
    delete missing.waste
    expect(parseSave(rawCampaign({ stats: missing }))).toEqual({ ok: false, error: 'invalid' })
  })
})

describe('format 6: accounting', () => {
  it('loads a format 5 save keeping every total, with zero new ones and nothing kept', () => {
    const v5Stats = {
      cansSold: 4,
      sales: 110,
      tips: 7,
      customersServed: 3,
      customersLost: 2,
      materialCost: 40,
      waste: 9,
      fulfilmentTicks: 3600,
      satisfaction: 21_000,
    }
    const v5Campaign = { ...(raw().campaign as Record<string, unknown>) }
    delete v5Campaign.closing
    const result = parseSave(
      legacy({
        ...raw(),
        version: 5,
        campaign: {
          ...v5Campaign,
          stats: v5Stats,
          day: 4,
          carriedCans: [{ playerId: 'p2', ...emptyCanContents(), sheen: 'matte', cost: 5 }],
        },
      })
    )
    expect(result.ok && result.save.campaign).toMatchObject({
      stats: { ...zeroStats(), ...v5Stats },
      // Its cans (the shelf's Sky Blue, a carried empty Matte can) have no base (8.1): they
      // can't be read any more, so they count for nothing, and format 18 leaves them out.
      closing: { day: 3, storedValue: 0, workInProgress: 0 },
      storedCans: [],
      carriedCans: [],
    })
  })

  it('keeps the closing figures of a format 6 save and refuses broken ones', () => {
    const closing = { day: 4, storedValue: 19, workInProgress: 5 }
    const result = parseSave(rawCampaign({ closing, day: 5 }))
    expect(result.ok && result.save.campaign.closing).toEqual(closing)
    for (const bad of [
      undefined,
      null,
      { ...closing, day: 5 },
      { ...closing, day: -1 },
      { ...closing, storedValue: -1 },
      { ...closing, workInProgress: 2.5 },
      { day: 4, storedValue: 19 },
    ]) {
      expect(parseSave(rawCampaign({ closing: bad, day: 5 }))).toEqual({
        ok: false,
        error: 'invalid',
      })
    }
    const stats = { ...zeroStats(), walkOutTips: 3, spentOnCans: 15, spentOnStorage: 100 }
    const parsed = parseSave(rawCampaign({ stats }))
    expect(parsed.ok && parsed.save.campaign.stats).toEqual(stats)
  })
})

describe('format 7: shelf storage', () => {
  it('loads a format 6 save with the starting shelf', () => {
    const v6Campaign = { ...(raw().campaign as Record<string, unknown>) }
    delete v6Campaign.shelves
    const result = parseSave(legacy({ ...raw(), version: 6, campaign: v6Campaign }))
    expect(result).toEqual({ ok: true, save: migrated(sampleSave()) })
    expect(result.ok && result.save.campaign.shelves).toEqual([{ id: 'shelf-1', slots: 2 }])
  })
})

describe('format 16: shelves bought one by one', () => {
  /** A format 15 save, which kept the shelf as one capacity. */
  function v15(capacity: unknown): Record<string, unknown> {
    const campaign: Record<string, unknown> = {
      ...(raw().campaign as Record<string, unknown>),
      shelfCapacity: capacity,
    }
    delete campaign.shelves
    return legacy({ ...raw(), version: 15, campaign })
  }

  it('loads an older save, whatever its capacity, with the starting shelf', () => {
    for (const capacity of [2, 4, 8, 16, 24, undefined, null, 8.5, '8', -2, 65]) {
      const result = parseSave(v15(capacity))
      expect(result.ok, JSON.stringify(capacity)).toBe(true)
      if (result.ok) {
        expect(result.save.campaign.shelves).toEqual([{ id: 'shelf-1', slots: 2 }])
        expect(Object.hasOwn(result.save.campaign, 'shelfCapacity')).toBe(false)
      }
    }
    // A can saved on a shelf that isn't there any more doesn't stop it loading.
    const campaign = {
      ...(v15(24).campaign as Record<string, unknown>),
      storedCans: [{ ...storedCan(), stationId: 'shelf-4', slot: 3 }],
    }
    const loaded = parseSave({ ...v15(24), campaign })
    expect(loaded.ok).toBe(true)
    if (loaded.ok) expect(() => createGameFromCampaign(1, loaded.save.campaign)).not.toThrow()
  })

  it('keeps the shelves, snaps slots to 2 or 4, leaves out unknown units, refuses junk', () => {
    const shelves = [
      { id: 'shelf-1', slots: 4 },
      { id: 'shelf-3', slots: 2 },
      { id: 'warehouse-shelf-1', slots: 4 },
    ]
    const kept = parseSave(rawCampaign({ shelves }))
    expect(kept.ok && kept.save.campaign.shelves).toEqual(shelves)
    const odd = parseSave(
      rawCampaign({
        shelves: [
          { id: 'shelf-2', slots: 3 },
          { id: 'shelf-9', slots: 2 },
          { id: 'shelf-4', slots: 64 },
        ],
      })
    )
    // The starting shelf is always there.
    expect(odd.ok && odd.save.campaign.shelves).toEqual([
      { id: 'shelf-1', slots: 2 },
      { id: 'shelf-2', slots: 2 },
      { id: 'shelf-4', slots: 4 },
    ])
    for (const bad of [
      undefined,
      null,
      'shelf-1',
      [1],
      [{ id: 'shelf-1' }],
      [{ id: 7, slots: 2 }],
      [{ id: 'shelf-1', slots: -1 }],
      [
        { id: 'shelf-1', slots: 2 },
        { id: 'shelf-1', slots: 4 },
      ],
      Array(65).fill({ id: 'shelf-1', slots: 2 }),
    ]) {
      expect(parseSave(rawCampaign({ shelves: bad })), JSON.stringify(bad)).toEqual({
        ok: false,
        error: 'invalid',
      })
    }
  })
})

describe('format 8: progression and supplier credit', () => {
  it("works out a format 7 save's unlocks again from its day and totals, with no credit", () => {
    const v7Campaign = { ...(raw().campaign as Record<string, unknown>) }
    delete v7Campaign.creditOwed
    const {
      creditTaken: _taken,
      creditRepaid: _repaid,
      ...v7Stats
    } = {
      ...zeroStats(),
      sales: 1600,
      spentOnCans: 400,
    }
    void _taken
    void _repaid
    // Task 2's open store unlocked the early colors on day 1 and kept one-can orders.
    const openStore = {
      ingredients: ['white', 'yellow', 'blue'],
      sheens: ['matte', 'semiGloss'],
      colors: CONFIG.colors
        .filter((c) => c.unlockGroup === 'start' || c.unlockGroup === 'early')
        .map((c) => c.code),
    }
    const load = (day: number) =>
      parseSave(
        legacy({
          ...raw(),
          version: 7,
          campaign: { ...v7Campaign, stats: v7Stats, unlocks: openStore, day },
        })
      )
    const day1 = load(1)
    expect(day1.ok && day1.save.campaign).toMatchObject({
      creditOwed: 0,
      stats: { ...zeroStats(), sales: 1600, spentOnCans: 400 },
      // Lined up with day 1 of the progression: the start colors only.
      unlocks: { ...startingUnlocks(), orderSize: 1 },
    })
    const day11 = load(11)
    expect(day11.ok && day11.save.campaign.unlocks).toEqual(
      campaignUnlocks(11, { ...zeroStats(), sales: 1600, spentOnCans: 400 })
    )
    expect(day11.ok && day11.save.campaign.unlocks).toMatchObject({
      ingredients: ['white', 'yellow', 'blue', 'red', 'black'],
      sheens: ['matte', 'semiGloss', 'eggshell', 'satin'],
      orderSize: 3,
    })
  })

  it('keeps the credit owed and the unlocked order size, and refuses broken ones', () => {
    const owed = parseSave(rawCampaign({ creditOwed: 66 }))
    expect(owed.ok && owed.save.campaign.creditOwed).toBe(66)
    const stats = { ...zeroStats(), creditTaken: 55, creditRepaid: 30 }
    const parsed = parseSave(rawCampaign({ stats, creditOwed: 36 }))
    expect(parsed.ok && parsed.save.campaign.stats).toEqual(stats)
    for (const bad of [undefined, null, -1, 2.5, '66']) {
      expect(parseSave(rawCampaign({ creditOwed: bad }))).toEqual({ ok: false, error: 'invalid' })
    }
    for (const orderSize of [undefined, 0, 1.5, SAVE_CONFIG.maxOrderSize + 1]) {
      expect(parseSave(rawCampaign({ unlocks: { ...unlocks(), orderSize } }))).toEqual({
        ok: false,
        error: 'invalid',
      })
    }
  })
})

describe('format 9: equipment', () => {
  /** A format 8 save: no machines, no equipment spending, no machines in the unlocks. */
  function v8Save(day: number) {
    const campaign: Record<string, unknown> = {
      ...(raw().campaign as Record<string, unknown>),
      day,
    }
    delete campaign.machines
    const { machines: _machines, ...v8Unlocks } = startingUnlocks()
    void _machines
    const { spentOnEquipment: _spent, ...v8Stats } = { ...zeroStats(), sales: 900 }
    void _spent
    return legacy({
      ...raw(),
      version: 8,
      campaign: { ...campaign, unlocks: v8Unlocks, stats: v8Stats },
    })
  }

  it('loads a format 8 save with the starting machines and the machines its day sells', () => {
    const early = parseSave(v8Save(3))
    expect(early.ok && early.save.campaign).toMatchObject({
      machines: [],
      stats: { ...zeroStats(), sales: 900, spentOnEquipment: 0 },
      unlocks: { machines: ['shaker', 'mixer', 'lidStation'] },
    })
    const late = parseSave(v8Save(13))
    expect(late.ok && late.save.campaign.unlocks.machines).toEqual([
      'shaker',
      'expressShaker',
      'dualShaker',
      'mixer',
      'advancedMixer',
      'lidStation',
      'autoLidHammer',
    ])
  })

  it('keeps the machines bought, leaves out unknown ones and refuses junk', () => {
    const v9 = (machines: unknown) => legacy({ ...rawCampaign({ machines }), version: 9 })
    const kept = parseSave(v9(['dualShaker', 'shaker', 'jetpack']))
    expect(kept.ok && kept.save.campaign.machines.map((m) => m.kind)).toEqual([
      'dualShaker',
      'shaker',
    ])
    for (const bad of [undefined, null, 'shaker', [1], Array(65).fill('shaker')]) {
      expect(parseSave(v9(bad)), JSON.stringify(bad)).toEqual({
        ok: false,
        error: 'invalid',
      })
    }
    const spent = { ...zeroStats(), spentOnEquipment: 800 }
    const parsed = parseSave(rawCampaign({ stats: spent }))
    expect(parsed.ok && parsed.save.campaign.stats).toEqual(spent)
  })
})

describe('format 10: machine places', () => {
  it('places a format 9 save’s machines where 4.1 built them', () => {
    const v9 = legacy({
      ...rawCampaign({ machines: ['shaker', 'dualShaker', 'mixer'], shelfCapacity: 24 }),
      version: 9,
    })
    const parsed = parseSave(v9)
    expect(parsed.ok && parsed.save.version).toBe(SAVE_FORMAT_VERSION)
    expect(parsed.ok && parsed.save.campaign.machines).toEqual([
      { kind: 'shaker', id: 'shaker-2', x: 8, y: 3, facing: 'west' },
      { kind: 'dualShaker', id: 'dual-shaker-1', x: 10, y: 3, facing: 'west' },
      // Two tiles long now (playtest): no room left in the equipment area, so elsewhere.
      { kind: 'mixer', id: 'mixer-2', x: 3, y: 3, facing: 'east' },
    ])
  })

  it('keeps each machine’s place and refuses malformed ones', () => {
    const machines = [
      { kind: 'expressShaker', id: 'express-shaker-3', x: 10, y: 4, facing: 'south' },
      { kind: 'jetpack', id: 'jetpack-1', x: 9, y: 3, facing: 'north' },
    ]
    const parsed = parseSave(rawCampaign({ machines }))
    expect(parsed.ok && parsed.save.campaign.machines).toEqual([machines[0]])
    const good = { kind: 'shaker', id: 'shaker-2', x: 8, y: 3, facing: 'west' }
    for (const bad of [
      ['shaker'],
      [{ ...good, x: -1 }],
      [{ ...good, y: 1.5 }],
      [{ ...good, x: SAVE_CONFIG.maxTile + 1 }],
      [{ ...good, facing: 'up' }],
      [{ ...good, kind: 3 }],
      [{ x: 8, y: 3, facing: 'west' }],
      [{ ...good, id: undefined }],
      [{ ...good, id: 'mixer-2' }],
      [{ ...good, id: 'shaker-0' }],
      [{ ...good, id: 'shaker-2x' }],
      [good, { ...good, x: 10 }],
      Array.from({ length: SAVE_CONFIG.maxMachines + 1 }, (_, i) => ({
        ...good,
        id: `shaker-${i + 2}`,
      })),
    ]) {
      expect(parseSave(rawCampaign({ machines: bad })), JSON.stringify(bad)).toEqual({
        ok: false,
        error: 'invalid',
      })
    }
  })
})

describe('format 12: fractions of an ounce (5.4)', () => {
  it('loads a format 11 save with its whole ounces as hundredths, and zero new totals', () => {
    const v11 = legacy({ ...raw(), version: 11 })
    const campaign = v11.campaign as { stock: { ounces: Record<string, number> } }
    expect(campaign.stock.ounces.white).toBe(48)
    expect(parseSave(v11)).toEqual({ ok: true, save: migrated(sampleSave()) })
  })

  it('keeps fractional paint in cans and stock, and the perfect-mix totals', () => {
    const ounces = { ...NO_PAINT, white: 155, blue: 42 }
    const base = mixedBaseContents('matte')
    const mixing = {
      playerId: 'p2',
      ...base,
      state: 'mixing',
      ounces,
      cost: materialCost({ ...base, ounces }),
    }
    const stats = { ...zeroStats(), perfectMixes: 3, mixBonuses: 7, tips: 7 }
    const stockNow = { ...stock(), ounces: { ...NO_PAINT, white: 1234, yellow: 5, blue: 99 } }
    const parsed = parseSave(rawCampaign({ carriedCans: [mixing], stock: stockNow, stats }))
    expect(parsed.ok && parsed.save.campaign).toMatchObject({
      carriedCans: [{ playerId: 'p2', ounces, state: 'mixing' }],
      stock: stockNow,
      stats,
    })
    // Not whole hundredths, or more than a can holds: refused (a carried can is left out).
    expect(
      parseSave(rawCampaign({ stock: { ...stockNow, ounces: { ...NO_PAINT, white: 1.5 } } }))
    ).toEqual({
      ok: false,
      error: 'invalid',
    })
    setLogSink(() => {})
    try {
      const over = { ...mixing, ounces: { ...NO_PAINT, white: 1001 } }
      const left = parseSave(rawCampaign({ carriedCans: [over] }))
      expect(left.ok && left.save.campaign.carriedCans).toEqual([])
    } finally {
      setLogSink(null)
    }
  })
})

describe('format 13: the warehouse from the start (5.10)', () => {
  it('loads a format 12 save with the warehouse, its stock in it and the front filled from it', () => {
    const base = sampleSave().campaign
    const v12 = legacy({
      ...raw(),
      version: 12,
      campaign: {
        ...(raw().campaign as object),
        expansions: 0,
        // No warehouse bought yet; a second mixer bought.
        unlocks: { ...base.unlocks, expansions: [] },
        machines: [{ kind: 'mixer', id: 'mixer-2', x: 8, y: 4, facing: 'west' }],
        stock: {
          emptyCans: 4,
          sheens: { matte: 9, semiGloss: 2, eggshell: 7, satin: 0, highGloss: 0 },
          ounces: { white: 4000, yellow: 2000, blue: 700, red: 1800, black: 0 },
        },
        front: undefined,
      },
    })
    const parsed = parseSave(v12)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const campaign = parsed.save.campaign
    expect(parsed.save.version).toBe(SAVE_FORMAT_VERSION)
    expect(campaign.expansions).toBe(1)
    expect(campaign.unlocks.expansions).toEqual(['warehouse'])
    // Up front: all 4 cans (6 would fit), and both mixers' canisters filled in turn: 16 oz each
    // while the warehouse has it (Red is locked, so it stays in the warehouse). Sheen units
    // are gone (format 18): the warehouse has the starting resin and powder instead, and the base
    // station's canister and hopper are filled from them (format 19).
    expect(campaign.front).toEqual({
      emptyCans: 4,
      canisters: campaign.front.canisters,
      ...baseFront(),
    })
    expect(campaign.front.canisters).toEqual([
      { stationId: 'mixer-1', ounces: { white: 1600, yellow: 1600, blue: 700, red: 0, black: 0 } },
      { stationId: 'mixer-2', ounces: { white: 1600, yellow: 400, blue: 0, red: 0, black: 0 } },
    ])
    expect(campaign.stock).toEqual({
      emptyCans: 0,
      ounces: { white: 800, yellow: 0, blue: 0, red: 1800, black: 0 },
      resin: startingStock().resin - baseFront().resin,
      powder: startingStock().powder - baseFront().powder,
    })
  })

  it('keeps a format 12 save that bought more expansions, and refuses a bad front', () => {
    const v12 = legacy({ ...rawCampaign({ expansions: 2 }), version: 12 })
    const parsed = parseSave(v12)
    expect(parsed.ok && parsed.save.campaign.expansions).toBe(2)
    for (const front of [undefined, null, { ...emptyFront(), emptyCans: -1 }]) {
      expect(parseSave(rawCampaign({ front }))).toEqual({ ok: false, error: 'invalid' })
    }
  })
})

describe('format 14: arranging everything inside (6.8)', () => {
  const arranged = [
    { id: 'mixer-1', x: 3, y: 3, facing: 'south' },
    { id: 'shelf-1', x: 9, y: 3, facing: 'west' },
    { id: 'can-cases', x: 16, y: 5, facing: 'north' },
  ]

  it('loads a format 13 save with nothing moved, and keeps a format 14 save’s moves', () => {
    const { arranged: _arranged, ...old } = raw().campaign as Record<string, unknown>
    void _arranged
    const v13 = legacy({ ...raw(), version: 13, campaign: old })
    const parsed = parseSave(v13)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.save.version).toBe(SAVE_FORMAT_VERSION)
    expect(parsed.save.campaign.arranged).toEqual([])
    // Its shelf's can is left out (format 18); the base station is filled (format 19).
    expect(parsed.save.campaign).toEqual(baseFilled({ ...sampleSave().campaign, storedCans: [] }))
    const kept = parseSave(rawCampaign({ arranged }))
    expect(kept.ok && kept.save.campaign.arranged).toEqual(arranged)
  })

  it('leaves out stations the game no longer has, and refuses malformed moves', () => {
    const parsed = parseSave(
      rawCampaign({ arranged: [...arranged, { id: 'retired-thing', x: 1, y: 1, facing: 'east' }] })
    )
    expect(parsed.ok && parsed.save.campaign.arranged).toEqual(arranged)
    const bad: unknown[] = [
      undefined,
      null,
      'mixer-1',
      [{ id: 'mixer-1', x: 3, y: 3, facing: 'up' }],
      [{ id: 'mixer-1', x: -1, y: 3, facing: 'south' }],
      [{ id: 'mixer-1', x: SAVE_CONFIG.maxTile + 1, y: 3, facing: 'south' }],
      [{ id: 7, x: 3, y: 3, facing: 'south' }],
      [{ id: 'x'.repeat(SAVE_CONFIG.maxStationIdChars + 1), x: 3, y: 3, facing: 'south' }],
      [arranged[0], arranged[0]],
      Array.from({ length: SAVE_CONFIG.maxArranged + 1 }, (_, i) => ({
        id: `shelf-${i}`,
        x: 1,
        y: 1,
        facing: 'south',
      })),
    ]
    for (const value of bad) {
      expect(parseSave(rawCampaign({ arranged: value })), JSON.stringify(value)).toEqual({
        ok: false,
        error: 'invalid',
      })
    }
  })
})

describe('format 17: orders in any size (7.2)', () => {
  it('keeps a small can’s amount on the shelf: it loads as the 4 oz can it was', () => {
    const small = { ...storedCan(), ...finishedCanContents('BLU-02', 'matte', CONFIG, 400) }
    const loaded = parseSave(rawCampaign({ storedCans: [{ ...small, state: 'stored' }] }))
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    const game = createGameFromCampaign(1, loaded.save.campaign)
    const [can] = game.cans
    expect(can).toMatchObject({ ounces: small.ounces, water: small.water, resin: small.resin })
    expect(canAmount(can)).toBe(400)
    expect(canMatchesItem(can, { color: 'BLU-02', sheen: 'matte', amount: 400 })).toBe(true)
    expect(canMatchesItem(can, { color: 'BLU-02', sheen: 'matte', amount: 800 })).toBe(false)
  })
})

describe('format 19: the base station’s own resin and powder (8.4)', () => {
  it('keeps the base station’s resin and powder, and refuses bad amounts', () => {
    const save = sampleSave({
      campaign: { ...sampleSave().campaign, front: { ...emptyFront(), resin: 350, powder: 7 } },
    })
    expect(parseSave(JSON.parse(JSON.stringify(save)))).toEqual({ ok: true, save })
    for (const change of [
      { resin: -1 },
      { resin: 2.5 },
      { powder: 'lots' },
      { powder: undefined },
    ]) {
      const front = { ...JSON.parse(JSON.stringify(emptyFront())), ...change }
      expect(parseSave(rawCampaign({ front })), JSON.stringify(change)).toEqual({
        ok: false,
        error: 'invalid',
      })
    }
  })

  it('loads a format 18 save with the base station filled from the warehouse', () => {
    const old = raw().campaign as Record<string, Record<string, unknown>>
    const { resin: _r, powder: _p, ...front18 } = old.front
    void _r
    void _p
    const v18 = (stock: Record<string, unknown>) =>
      legacy({ ...raw(), version: 18, campaign: { ...old, front: front18, stock } })
    // 8.5: 40 oz and 60 scoops (from 20 oz and 30), more than the bigger canister and hopper hold
    // (32 oz and 48 scoops, from 16 and 24).
    const parsed = parseSave(v18({ ...old.stock, resin: 4000, powder: 60 }))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.save.campaign.front).toMatchObject({
      resin: toUnits(CONFIG.front.resinOunces),
      powder: CONFIG.front.powderScoops,
    })
    expect(parsed.save.campaign.stock).toMatchObject({
      resin: 4000 - toUnits(CONFIG.front.resinOunces),
      powder: 60 - CONFIG.front.powderScoops,
    })
    // A warehouse with less than a canister or hopper's worth gives all it has.
    const short = parseSave(v18({ ...old.stock, resin: 240, powder: 3 }))
    expect(short.ok && short.save.campaign.front).toMatchObject({ resin: 240, powder: 3 })
    expect(short.ok && short.save.campaign.stock).toMatchObject({ resin: 0, powder: 0 })
    // A malformed stock is refused, never a crash.
    expect(() => parseSave(v18({ ...old.stock, resin: 'lots' }))).not.toThrow()
    expect(parseSave(v18({ ...old.stock, resin: 'lots' }))).toEqual({ ok: false, error: 'invalid' })
  })
})

describe('format 18: paint bases (8.1)', () => {
  it('keeps resin, powder, a mixed base on a shelf and a finished can carried', () => {
    expect(SAVE_FORMAT_VERSION).toBe(21)
    const base = { stationId: 'shelf-1', slot: 0, ...mixedBaseContents('satin') }
    const finished = { playerId: 'p2' as const, ...finishedCanContents('BLU-02', 'eggshell') }
    expect(finished).toMatchObject({ water: 200, resin: 200, scoops: 3, sheen: 'eggshell' })
    const save = sampleSave({
      campaign: {
        ...sampleSave().campaign,
        storedCans: [base, ...sampleSave().campaign.storedCans],
        carriedCans: [finished],
        stock: { ...startingStock(), resin: 1250, powder: 37 },
        stats: { ...zeroStats(), spentOnBase: 44 },
      },
    })
    expect(parseSave(JSON.parse(JSON.stringify(save)))).toEqual({ ok: true, save })
  })

  it('loads a format 17 save without its cans, with the starting resin and powder', () => {
    const v17Stats = { ...zeroStats(), sales: 300, spentOnBase: 12 }
    const v17 = legacy({
      ...raw(),
      version: 17,
      campaign: {
        ...(raw().campaign as object),
        carriedCans: [{ playerId: 'p2', ...finishedCanContents('BLU-02', 'matte') }],
        stats: v17Stats,
      },
    })
    const campaign = v17.campaign as Record<string, Record<string, unknown>>
    // As format 17 wrote it: sheen units, no resin or powder, and spending on sheens.
    campaign.stock.sheens = { matte: 6, semiGloss: 2, eggshell: 0, satin: 0, highGloss: 0 }
    campaign.front.sheens = { matte: 4, semiGloss: 2, eggshell: 0, satin: 0, highGloss: 0 }
    expect(campaign.stock).not.toHaveProperty('resin')
    expect(campaign.stats).toMatchObject({ spentOnSheens: 12 })
    expect(Object.keys(campaign.storedCans[0] as object)).not.toContain('water')
    expect(() => parseSave(v17)).not.toThrow()
    expect(parseSave(v17)).toEqual({
      ok: true,
      save: sampleSave({
        campaign: baseFilled({
          ...sampleSave().campaign,
          storedCans: [],
          carriedCans: [],
          stock: startingStock(),
          stats: v17Stats,
        }),
      }),
    })
    // A format 16 save loads the same way.
    expect(parseSave(legacy({ ...raw(), version: 16 }))).toEqual({
      ok: true,
      save: sampleSave({ campaign: baseFilled({ ...sampleSave().campaign, storedCans: [] }) }),
    })
  })

  it('refuses bad resin or powder in the stock, and leaves out a can with a bad base', () => {
    for (const change of [
      { resin: -1 },
      { resin: 2.5 },
      { powder: -1 },
      { powder: 'lots' },
      { resin: SAVE_CONFIG.maxStockAmount + 1 },
    ]) {
      expect(
        parseSave(rawCampaign({ stock: { ...stock(), ...change } })),
        JSON.stringify(change)
      ).toEqual({ ok: false, error: 'invalid' })
    }
    const mixedBase = { ...storedCan(), ...mixedBaseContents('matte') }
    const badCans: unknown[] = [
      { ...storedCan(), resin: -1 },
      { ...storedCan(), water: 1.5 },
      { ...storedCan(), water: undefined },
      { ...storedCan(), scoops: 9 },
      { ...storedCan(), water: 0, resin: 0 }, // paint without a base
      { ...mixedBase, sheen: 'highGloss' }, // matte's scoops, yet High-Gloss
      { ...mixedBase, sheen: null },
      { ...mixedBase, state: 'base' }, // an unmixed base has no sheen yet
    ]
    const logged: string[] = []
    setLogSink((_level, message) => logged.push(message))
    try {
      for (const bad of badCans) {
        logged.length = 0
        const result = parseSave(rawCampaign({ storedCans: [bad, storedCan()] }))
        expect(result, JSON.stringify(bad)).toEqual({ ok: true, save: sampleSave() })
        expect(logged).toEqual(['Stored can left out of a save'])
      }
    } finally {
      setLogSink(null)
    }
  })
})
