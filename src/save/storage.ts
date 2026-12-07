import { SAVE_CONFIG } from './config'
import { parseSave, type CampaignSave, type FormatOptions } from './format'

/*
 * Saved campaigns in `localStorage`: one key holding a JSON array of saves. Everything read back
 * goes through `parseSave` (migrated and checked); anything unreadable is skipped, and forgotten
 * at the next write. At most `maxCampaigns` are kept: saving one more forgets the least recently
 * saved, except that a partner's copy only ever pushes out another partner's copy (never a save
 * this browser made or imported); with no room, the copy itself is not kept.
 */

/** The bit of `localStorage` saves need. */
export interface SaveStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** What became of a save handed to the store. */
export type PutResult =
  /** It is in the list now. */
  | 'stored'
  /** The list already had this campaign saved at the same time; nothing changed. */
  | 'alreadySaved'
  /** The list has a later save of this campaign, which was kept; this one was not stored. */
  | 'newerKept'
  /** The list is full of saves that are kept ahead of it, so it was not stored. */
  | 'evicted'
  /** Storage refused it (missing, full or blocked). */
  | 'failed'

export interface SaveStore {
  /** Every saved campaign, most recently saved first. */
  list(): CampaignSave[]
  get(id: string): CampaignSave | null
  /**
   * Saves a campaign (this browser's own save, or an imported one), replacing an earlier or
   * same-time save of it; a later save of the same campaign is kept instead (`newerKept`).
   */
  put(save: CampaignSave): PutResult
  /**
   * Keeps a copy the partner sent, unless this browser already has the same campaign saved at
   * the same time or later (e.g. two tabs of one browser, or an older copy arriving late). It
   * never pushes one of this browser's own saves out of a full list.
   */
  putPartnerCopy(save: CampaignSave): PutResult
  /** Forgets a campaign. */
  remove(id: string): void
}

/** `localStorage`, or `null` where it can't be used. */
export function pageSaveStorage(): SaveStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function newestFirst(a: CampaignSave, b: CampaignSave): number {
  return b.savedAt - a.savedAt || a.id.localeCompare(b.id)
}

/** Saved campaigns kept in `storage` (default `localStorage`; `null` keeps nothing). */
export function createSaveStore(
  storage: SaveStorage | null = pageSaveStorage(),
  options: FormatOptions = {}
): SaveStore {
  const read = (): CampaignSave[] => {
    let raw: string | null
    try {
      raw = storage?.getItem(SAVE_CONFIG.storageKey) ?? null
    } catch {
      return []
    }
    if (!raw || raw.length > SAVE_CONFIG.maxStoredChars) return []
    let value: unknown
    try {
      value = JSON.parse(raw)
    } catch {
      return []
    }
    if (!Array.isArray(value)) return []
    const saves: CampaignSave[] = []
    for (const entry of value.slice(0, SAVE_CONFIG.maxCampaigns * 2)) {
      const result = parseSave(entry, options)
      // One save per campaign: the newest wins.
      if (!result.ok) continue
      const twin = saves.findIndex((s) => s.id === result.save.id)
      if (twin < 0) saves.push(result.save)
      else if (result.save.savedAt > saves[twin].savedAt) saves[twin] = result.save
    }
    return saves.sort(newestFirst)
  }

  const write = (saves: CampaignSave[]): boolean => {
    if (!storage) return false
    try {
      storage.setItem(SAVE_CONFIG.storageKey, JSON.stringify(saves))
      return true
    } catch {
      return false
    }
  }

  /**
   * Adds `save` (replacing any save of the same campaign) and makes room by forgetting the least
   * recently saved; with `partnerOnly`, only partners' copies may be forgotten.
   */
  const add = (save: CampaignSave, partnerOnly: boolean): PutResult => {
    if (!storage) return 'failed'
    const saves = read()
    const twin = saves.find((s) => s.id === save.id)
    if (twin && twin.savedAt > save.savedAt) return 'newerKept'
    if (partnerOnly && twin && twin.savedAt === save.savedAt) return 'alreadySaved'
    const list = [save, ...saves.filter((s) => s.id !== save.id)].sort(newestFirst)
    while (list.length > SAVE_CONFIG.maxCampaigns) {
      let victim = list.length - 1
      while (victim >= 0 && partnerOnly && !list[victim].fromPartner) victim--
      if (victim < 0) return 'evicted'
      list.splice(victim, 1)
    }
    if (!list.includes(save)) return 'evicted'
    return write(list) ? 'stored' : 'failed'
  }

  return {
    list: read,
    get: (id) => read().find((s) => s.id === id) ?? null,
    put: (save) => add(save, false),
    putPartnerCopy: (save) => add({ ...save, fromPartner: true }, true),
    remove(id) {
      const saves = read()
      if (saves.some((s) => s.id === id)) write(saves.filter((s) => s.id !== id))
    },
  }
}
