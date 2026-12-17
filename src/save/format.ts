import {
  APRONS,
  CONFIG,
  DEFAULT_PLAYER_NAMES,
  INGREDIENT_IDS,
  MACHINE_KINDS,
  OUNCE_UNITS,
  PLAYER_IDS,
  campaignUnlocks,
  cleanName,
  cleanText,
  createStoreLayout,
  emptyCanContents,
  isFields,
  ownField,
  readClosing,
  readColorsSold,
  readStats,
  readUnlocks,
  wholeInRange,
  zeroStats,
  type Fields,
  isConfigStationId,
  isDirection,
  isMachineId,
  keptValue,
  log,
  noUpgrades,
  placedMachines,
  readUpgrades,
  readCanContents,
  readStock,
  readFront,
  fillFront,
  emptyFront,
  startingStock,
  startingUnlocks,
  withMachines,
  startingShelves,
  withShelves,
  type BuiltShelf,
  type CampaignPlayer,
  type Config,
  type CampaignState,
  type CarriedCan,
  type CanContents,
  type ClosingValue,
  type MachineKind,
  type ArrangedStation,
  type PlacedMachine,
  type PlayerId,
  type Stock,
  type StoreStats,
  type StoredCan,
  type Unlocks,
} from '@/src/sim'
import { SAVE_CONFIG, SAVE_FORMAT_VERSION } from './config'

/*
 * The campaign save format: what a saved campaign looks like in `localStorage` and inside a save
 * code, how older versions are brought up to date, and how an untrusted save is checked.
 *
 * Saves are plain JSON. Anything read back (from storage, a pasted code, a file or the partner)
 * is untrusted: `parseSave` never throws, copies only the fields it expects into fresh objects (so
 * unknown fields, `__proto__` included, are dropped), checks every value's type and range, and
 * returns an error for anything it can't use.
 */

export interface CampaignSave {
  /** `SAVE_FORMAT_VERSION` when written. Older saves are migrated when read. */
  version: number
  /** Identifies the campaign across saves, browsers and partners (random lowercase hex). */
  id: string
  /** Shown in the Continue list (the players' names, e.g. "Rosa & Theo"). */
  label: string
  /** When the campaign was first saved, in ms since 1970 (UTC). */
  createdAt: number
  /** When it was last saved, in ms since 1970 (UTC). */
  savedAt: number
  /**
   * The room code the campaign was last played in, so a continued game opens the same room and
   * the partner can rejoin with the code they know. `null` if unknown.
   */
  roomCode: string | null
  /** The player this browser played (`p1` for the host). The other one is the partner. */
  selfId: PlayerId
  /** True for the copy the host sent this browser (the partner's save). */
  fromPartner: boolean
  campaign: CampaignState
}

/** Why a save couldn't be read. */
export type SaveError =
  /** Nothing was given. */
  | 'empty'
  /** Not a save code at all. */
  | 'notACode'
  /** A save code, but cut short, mistyped or otherwise damaged (the checksum doesn't match). */
  | 'damaged'
  /** Made by a newer version of the game. */
  | 'futureVersion'
  /** Bigger than any real save. */
  | 'tooLarge'
  /** Readable, but not a campaign this game can load. */
  | 'invalid'

export type SaveResult = { ok: true; save: CampaignSave } | { ok: false; error: SaveError }

/** What to tell the player about each error. */
export const SAVE_ERROR_MESSAGES: Readonly<Record<SaveError, string>> = {
  empty: 'Paste a save code or choose a .hue file first.',
  notACode: `That isn't a Hue And Me save code. Save codes start with ${SAVE_CONFIG.codePrefix}1.`,
  damaged:
    'That save code is damaged or incomplete. Copy the whole code (it is one long line) and try ' +
    'again.',
  futureVersion:
    'That save was made by a newer version of Hue And Me. Refresh the page to get the latest ' +
    'version, then import it again.',
  tooLarge: 'That is too big to be a Hue And Me save.',
  invalid: "That save code doesn't hold a campaign this game can load.",
}

/**
 * The rules' amounts in ounces as they were before format 20 (4 oz cans, half today's), for the
 * migrations up to format 19: what they fill in (starting stock, the front's canisters and resin)
 * must be in that format's ounces, since `migrateV19` doubles every ounce amount afterwards.
 */
const FOUR_OZ_CONFIG: Config = {
  ...CONFIG,
  startingStock: {
    ...CONFIG.startingStock,
    ounces: Object.fromEntries(
      Object.entries(CONFIG.startingStock.ounces).map(([id, oz]) => [id, (oz ?? 0) / 2])
    ),
    resin: CONFIG.startingStock.resin / 2,
  },
  front: {
    ...CONFIG.front,
    canisterOunces: CONFIG.front.canisterOunces / 2,
    resinOunces: CONFIG.front.resinOunces / 2,
  },
}

/** Turns a save of one version into the next version's shape (`MIGRATIONS[n]`: n → n + 1). */
export type Migration = (save: Fields) => Fields

/**
 * v0.1 (format 1) → v0.2 (format 2). A v0.1 stored can was `{ stationId, slot, base: 'white',
 * state: 'open' }`: an empty can, so it becomes an empty can without a sheen. v0.1 had no stock
 * or unlocks, so the campaign gets the starting ones. Anything that wasn't a valid v0.1 can is
 * passed on unchanged for the decoder to refuse.
 */
function migrateV1(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 2 }
  const rawCans = ownField(campaign, 'storedCans')
  const storedCans = Array.isArray(rawCans)
    ? (rawCans as unknown[]).map((entry) =>
        isFields(entry) &&
        ownField(entry, 'base') === 'white' &&
        ownField(entry, 'state') === 'open'
          ? {
              stationId: ownField(entry, 'stationId'),
              slot: ownField(entry, 'slot'),
              ...emptyCanContents(CONFIG),
            }
          : entry
      )
    : rawCans
  return {
    ...save,
    version: 2,
    campaign: {
      ...campaign,
      storedCans,
      // In whole ounces, as format 2 kept them (format 12 counts hundredths).
      stock: wholeOunceStock(startingStock(FOUR_OZ_CONFIG)),
      unlocks: startingUnlocks(CONFIG),
    },
  }
}

/**
 * Format 2 → format 3 (2.9: delivery and payment). Format 2 saved only the shelf's cans, in the
 * same shape stored cans still have; format 3 adds carried cans (none), shared cash (the starting
 * cash) and running totals (all zero).
 */
function migrateV2(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 3 }
  return {
    ...save,
    version: 3,
    campaign: {
      ...campaign,
      carriedCans: [],
      cash: CONFIG.pricing.startingCash,
      stats: zeroStats(),
    },
  }
}

/**
 * Format 3 → format 4 (3.1: days). Format 4 adds the day a continued game starts on; campaigns
 * saved before days existed start at day 1.
 */
function migrateV3(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 4 }
  return { ...save, version: 4, campaign: { ...campaign, day: 1 } }
}

/**
 * Format 4 → format 5 (3.2: end-of-day results). Format 5's running totals add the material cost
 * of cans sold, waste, fulfilment time and satisfaction, all zero for older campaigns (their days
 * weren't counted). Its saves are made after the round-end review, but a format 4 save's cans
 * load as they are (the shelf rule applies from the next day's review).
 */
function migrateV4(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 5 }
  const stats = ownField(campaign, 'stats')
  if (!isFields(stats)) return { ...save, version: 5 }
  return {
    ...save,
    version: 5,
    campaign: { ...campaign, stats: { ...zeroStats(), ...stats } },
  }
}

/**
 * Format 5 → format 6 (3.3: accounting). Format 6's running totals add walk-out tips and cash spent
 * on purchases by category (zero for older campaigns, which couldn't buy anything and counted
 * walk-out tips only inside the tips), keeping every existing total. It also holds the value of
 * what the last round-end review kept: a format 5 save was made after its review (or mid-day,
 * from that day's start), so that's every can it holds (completed paint as stored value, the
 * rest as work in progress), for the day before the one it continues on. Cans the decoder will
 * leave out (unreadable) count for nothing.
 */
function migrateV5(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 6 }
  const stats = ownField(campaign, 'stats')
  const day = ownField(campaign, 'day')
  const cans: CanContents[] = []
  for (const key of ['storedCans', 'carriedCans']) {
    const list = ownField(campaign, key)
    if (!Array.isArray(list)) continue
    for (const entry of list as unknown[]) {
      // Format 5 kept whole ounces; the reader takes hundredths.
      const contents = readCanContents(scaleCanOunces(entry), CONFIG, { fitToConfig: true })
      if (contents) cans.push(contents)
    }
  }
  const closing: ClosingValue = {
    day: typeof day === 'number' && Number.isSafeInteger(day) && day > 1 ? day - 1 : 0,
    ...keptValue(cans, CONFIG),
  }
  return {
    ...save,
    version: 6,
    campaign: {
      ...campaign,
      stats: isFields(stats) ? { ...zeroStats(), ...stats } : stats,
      closing,
    },
  }
}

/**
 * Format 6 → format 7 (3.5: leftover paint and storage). Format 7 holds the completed-paint
 * shelf's capacity; shelves couldn't be upgraded before, so older saves have the starting one.
 */
function migrateV6(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 7 }
  return {
    ...save,
    version: 7,
    campaign: { ...campaign, shelfCapacity: 2 },
  }
}

/**
 * Format 7 → format 8 (3.6: progression and supplier credit). Format 8's running totals add the
 * supplier credit taken and repaid (zero: there was none), the campaign holds what's still owed
 * on it (nothing), and its unlocks hold the largest order. Older campaigns' unlocks are worked out
 * again from the progression rules, their day and their lifetime totals (`campaignUnlocks`), so a
 * campaign saved before progression (Task 2's open store unlocked the early colors from the
 * start, and multi-can orders came with the demand table) lines up with one played since.
 */
function migrateV7(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 8 }
  const rawStats = ownField(campaign, 'stats')
  const stats = isFields(rawStats) ? { ...zeroStats(), ...rawStats } : rawStats
  // Totals that won't pass the decoder count as nothing here: the decoder refuses the save.
  const totals = zeroStats()
  if (isFields(stats)) {
    for (const key of Object.keys(totals) as (keyof StoreStats)[]) {
      totals[key] = wholeInRange(ownField(stats, key), 0, SAVE_CONFIG.maxMoney) ?? 0
    }
  }
  const day = wholeInRange(ownField(campaign, 'day'), 1, SAVE_CONFIG.maxDay) ?? 1
  return {
    ...save,
    version: 8,
    campaign: {
      ...campaign,
      stats,
      creditOwed: 0,
      unlocks: campaignUnlocks(day, totals, CONFIG),
    },
  }
}

/**
 * Format 8 → format 9 (4.1: equipment). Format 9's running totals add cash spent on equipment
 * (zero: none could be bought), the campaign lists the machines bought (none: it has the starting
 * mixer, lid station and shaker), and its unlocks list the machines the shop sells, worked out
 * from the progression rules for its day and lifetime totals (`campaignUnlocks`).
 */
function migrateV8(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 9 }
  const rawStats = ownField(campaign, 'stats')
  const stats = isFields(rawStats) ? { ...zeroStats(), ...rawStats } : rawStats
  const totals = zeroStats()
  if (isFields(stats)) {
    for (const key of Object.keys(totals) as (keyof StoreStats)[]) {
      totals[key] = wholeInRange(ownField(stats, key), 0, SAVE_CONFIG.maxMoney) ?? 0
    }
  }
  const day = wholeInRange(ownField(campaign, 'day'), 1, SAVE_CONFIG.maxDay) ?? 1
  const unlocks = ownField(campaign, 'unlocks')
  return {
    ...save,
    version: 9,
    campaign: {
      ...campaign,
      stats,
      machines: [],
      unlocks: isFields(unlocks)
        ? { ...unlocks, machines: campaignUnlocks(day, totals, CONFIG).machines }
        : unlocks,
    },
  }
}

/**
 * Format 9 → format 10 (4.2: placing equipment). Format 10 lists each machine bought with its id
 * and where it stands (`{ kind, id, x, y, facing }`). Format 9 machines stood where 4.1 built them:
 * in the order bought, each in the first free spot of the equipment area, so they're built that way
 * here (beside the starting shelf: older shelves aren't carried over, see format 16) and their
 * places written down. A name that isn't
 * a known machine is left out (and logged), as format 9 did; a list format 9 would have refused
 * (too long, not all strings) is passed on for the decoder to refuse.
 */
function migrateV9(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 10 }
  const raw = ownField(campaign, 'machines')
  const list = Array.isArray(raw) ? (raw as unknown[]) : null
  if (!list || list.length > SAVE_CONFIG.maxMachines || list.some((m) => typeof m !== 'string')) {
    return { ...save, version: 10 }
  }
  const kinds: MachineKind[] = []
  for (const entry of list as string[]) {
    const kind = MACHINE_KINDS.find((k) => k === entry)
    if (kind) kinds.push(kind)
    else log.warn('Unknown machine left out of a save', { machine: entry.slice(0, 32) })
  }
  // Built beside the starting shelf (playtest: older shelves aren't carried over, see format 16).
  const store = withShelves(createStoreLayout(CONFIG.store), startingShelves(CONFIG), CONFIG)
  const machines = placedMachines(withMachines(store, kinds, CONFIG).layout, CONFIG)
  return { ...save, version: 10, campaign: { ...campaign, machines } }
}

/**
 * Format 10 → format 11 (4.3: warehouse and expansions). Format 11 holds how many expansions the
 * store has bought (none: they couldn't be bought), and its unlocks list the expansions the shop
 * sells, worked out from the progression rules for its day and lifetime totals
 * (`campaignUnlocks`), as format 9 did for machines (the warehouse rule also unlocks the worktable
 * and supply rack, so those are worked out again too).
 */
function migrateV10(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 11 }
  const stats = ownField(campaign, 'stats')
  const totals = zeroStats()
  if (isFields(stats)) {
    for (const key of Object.keys(totals) as (keyof StoreStats)[]) {
      totals[key] = wholeInRange(ownField(stats, key), 0, SAVE_CONFIG.maxMoney) ?? 0
    }
  }
  const day = wholeInRange(ownField(campaign, 'day'), 1, SAVE_CONFIG.maxDay) ?? 1
  const earned = campaignUnlocks(day, totals, CONFIG)
  const unlocks = ownField(campaign, 'unlocks')
  const machines = isFields(unlocks) ? ownField(unlocks, 'machines') : undefined
  return {
    ...save,
    version: 11,
    campaign: {
      ...campaign,
      expansions: 0,
      unlocks: isFields(unlocks)
        ? {
            ...unlocks,
            machines: Array.isArray(machines)
              ? [...new Set([...(machines as unknown[]), ...earned.machines])]
              : machines,
            expansions: earned.expansions,
          }
        : unlocks,
    },
  }
}

/** Format 2 to 11 stock: the ingredients in whole ounces rather than hundredths. */
function wholeOunceStock(stock: Stock): Stock {
  const ounces = { ...stock.ounces }
  for (const id of INGREDIENT_IDS) ounces[id] = Math.round(ounces[id] / OUNCE_UNITS)
  return { ...stock, ounces }
}

/** Whole ounces (formats 2 to 11) as hundredths of an ounce, leaving anything else unchanged. */
function scaleOunces(value: unknown): unknown {
  if (!isFields(value)) return value
  const scaled: Fields = { ...value }
  for (const id of INGREDIENT_IDS) {
    const amount = ownField(value, id)
    if (typeof amount === 'number') scaled[id] = amount * OUNCE_UNITS
  }
  return scaled
}

/** A can entry's ounces (formats 2 to 11) as hundredths of an ounce. */
function scaleCanOunces(entry: unknown): unknown {
  if (!isFields(entry) || !Object.hasOwn(entry, 'ounces')) return entry
  return { ...entry, ounces: scaleOunces(ownField(entry, 'ounces')) }
}

/**
 * Format 11 → format 12 (5.4: hold-to-pour mixing). Ounces become fractional, so cans and stock
 * count whole hundredths of an ounce: every can's ounces and the stock's ingredients are
 * multiplied by 100 (a full can of a recipe stays exactly that recipe). The running totals add
 * perfect mixes and their bonuses, zero for older campaigns.
 */
function migrateV11(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 12 }
  const next: Fields = { ...campaign }
  for (const key of ['storedCans', 'carriedCans']) {
    const list = ownField(campaign, key)
    if (Array.isArray(list)) next[key] = (list as unknown[]).map(scaleCanOunces)
  }
  const stock = ownField(campaign, 'stock')
  if (isFields(stock) && Object.hasOwn(stock, 'ounces')) {
    next.stock = { ...stock, ounces: scaleOunces(ownField(stock, 'ounces')) }
  }
  const stats = ownField(campaign, 'stats')
  if (isFields(stats)) next.stats = { ...zeroStats(), ...stats }
  return { ...save, version: 12, campaign: next }
}

/**
 * Format 12 → format 13 (5.10: the warehouse from the start, physical restocking). The warehouse
 * is part of every store now, so a campaign that hadn't bought it has it (and it's unlocked), and
 * the campaign holds the supplies up front: the stock it had becomes the warehouse's, and the
 * front starts full from it (the can supply, each unlocked sheen, and each mixer's canisters of the
 * unlocked ingredients, as much as the stock has; `fillFront`). Anything malformed is passed on for
 * the decoder to refuse.
 */
function migrateV12(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 13 }
  const next: Fields = { ...campaign }
  const expansions = ownField(campaign, 'expansions')
  if (typeof expansions === 'number' && Number.isSafeInteger(expansions)) {
    next.expansions = Math.max(CONFIG.startingExpansions, expansions)
  }
  const rawUnlocks = ownField(campaign, 'unlocks')
  const owned = CONFIG.expansions.slice(0, CONFIG.startingExpansions).map((e) => e.id)
  const listed = isFields(rawUnlocks) ? ownField(rawUnlocks, 'expansions') : undefined
  if (isFields(rawUnlocks) && Array.isArray(listed)) {
    next.unlocks = { ...rawUnlocks, expansions: [...new Set([...owned, ...(listed as unknown[])])] }
  }
  // 8.1: an old stock has no resin or powder (format 17 → 18 sets them); read it without.
  const oldStock = ownField(campaign, 'stock')
  const stock = readStock(
    isFields(oldStock) ? { ...oldStock, resin: 0, powder: 0 } : oldStock,
    SAVE_CONFIG.maxStockAmount
  )
  const unlocks = decodeUnlocks(next.unlocks)
  const machines = decodeMachines(ownField(campaign, 'machines'))
  if (!stock || !unlocks || !machines) return { ...save, version: 13, campaign: next }
  // The mixers the store will have: the starting ones and those bought.
  const layout = createStoreLayout(CONFIG.store)
  const mixers = [
    ...layout.stations.filter((s) => s.type === 'mixer').map((s) => s.id),
    ...machines.filter((m) => CONFIG.machines[m.kind].type === 'mixer').map((m) => m.id),
  ]
  const filled = fillFront(
    stock,
    emptyFront(),
    {
      ...layout,
      stations: mixers.map((id) => ({ ...layout.stations[0], id, type: 'mixer' as const })),
    },
    unlocks,
    FOUR_OZ_CONFIG
  )
  return { ...save, version: 13, campaign: { ...next, stock: filled.stock, front: filled.front } }
}

/**
 * Format 13 → format 14 (6.8: arranging everything inside). Format 14 lists the stations the
 * store came with that players moved (`arranged`); older campaigns never moved any, so their
 * stores stand as config builds them, with the bought machines where they were.
 */
function migrateV13(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 14 }
  return { ...save, version: 14, campaign: { ...campaign, arranged: [] } }
}

/**
 * Format 14 → format 15 (6.9: store upgrades). Format 15 lists the tiers of each store upgrade
 * bought (`upgrades`); older campaigns had none to buy.
 */
function migrateV14(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 15 }
  return { ...save, version: 15, campaign: { ...campaign, upgrades: noUpgrades() } }
}

/**
 * Format 15 → format 16 (playtest: shelves bought one by one, 2 slots then 4). Format 16 lists
 * the shelf units built with their slots (`shelves`) instead of one capacity. Older shelves aren't
 * carried over (the user: save compatibility needn't be kept): an older save loads with the
 * starting shelf, and cans that no longer fit are thrown away as on any load.
 */
function migrateV15(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 16 }
  const shelves = startingShelves(CONFIG)
  const rest = Object.fromEntries(Object.entries(campaign).filter(([k]) => k !== 'shelfCapacity'))
  return { ...save, version: 16, campaign: { ...rest, shelves } }
}

/**
 * Format 16 → format 17 (7.2: orders in any size). Nothing changes shape: a kept can's paint
 * already records its ounces, and from 17 on it fills an item of any amount it sells at (a can
 * just under a full one may now also count as 3 oz). Saves hold no orders, so the bump only marks
 * the new meaning.
 */
function migrateV16(save: Fields): Fields {
  return { ...save, version: 17 }
}

/**
 * Format 17 → format 18 (8.1: paint bases). Sheen units are gone: the stock keeps resin and
 * matting powder instead (an older campaign gets the starting amounts of each), the front has no
 * sheen supply and the sheen supply upgrade is gone (`readUpgrades` skips it). Kept cans aren't
 * carried over (the user: save compatibility needn't be kept): their paint has no base, so an
 * older save loads with none on the shelves or in hand. Anything malformed is passed on for the
 * decoder to refuse.
 */
function migrateV17(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 18 }
  const next: Fields = { ...campaign }
  for (const key of ['storedCans', 'carriedCans']) {
    if (Array.isArray(ownField(campaign, key))) next[key] = []
  }
  const stock = ownField(campaign, 'stock')
  if (isFields(stock)) {
    next.stock = {
      emptyCans: ownField(stock, 'emptyCans'),
      ounces: ownField(stock, 'ounces'),
      resin: FOUR_OZ_CONFIG.startingStock.resin * OUNCE_UNITS,
      powder: CONFIG.startingStock.powder,
    }
  }
  const front = ownField(campaign, 'front')
  if (isFields(front)) {
    next.front = {
      emptyCans: ownField(front, 'emptyCans'),
      canisters: ownField(front, 'canisters'),
    }
  }
  const stats = ownField(campaign, 'stats')
  if (isFields(stats)) {
    // Formats before 6 had no `spentOnSheens`: their stats already have `spentOnBase` (0).
    if (Object.hasOwn(stats, 'spentOnSheens')) {
      const { spentOnSheens, ...rest } = stats
      next.stats = { ...rest, spentOnBase: spentOnSheens }
    }
  }
  return { ...save, version: 18, campaign: next }
}

/**
 * Format 18 → format 19 (8.4: the base station's own resin and powder). The front gains the base
 * station's resin canister and powder hopper, filled from the warehouse's stock (as much as it has,
 * up to today's limits), so a migrated campaign starts with them full like a new one. Anything
 * malformed is passed on for the decoder to refuse.
 */
function migrateV18(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 19 }
  const stock = ownField(campaign, 'stock')
  const front = ownField(campaign, 'front')
  if (!isFields(stock) || !isFields(front)) return { ...save, version: 19 }
  const have = (key: string) => {
    const value = ownField(stock, key)
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0
  }
  const resin = Math.min(have('resin'), FOUR_OZ_CONFIG.front.resinOunces * OUNCE_UNITS)
  const powder = Math.min(have('powder'), CONFIG.front.powderScoops)
  const left: Fields = { ...stock }
  if (resin > 0) left.resin = have('resin') - resin
  if (powder > 0) left.powder = have('powder') - powder
  return {
    ...save,
    version: 19,
    campaign: { ...campaign, stock: left, front: { ...front, resin, powder } },
  }
}

/**
 * Format 19 → format 20 (from the user: a full can is 8 oz, was 4). Every amount in ounces
 * doubled with it, so a migrated campaign keeps what it had: the warehouse's ingredients and
 * resin, the mixers' canisters and the base station's resin, and the paint in kept and carried
 * cans (their water, resin and pigments; a full 4 oz can becomes a full 8 oz one). Anything that
 * isn't a whole number of hundredths is passed on unchanged for the decoder to refuse.
 */
function migrateV19(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 20 }
  const twice = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value * 2 : value
  const twiceEach = (value: unknown) =>
    isFields(value)
      ? Object.fromEntries(Object.entries(value).map(([key, v]) => [key, twice(v)]))
      : value
  const next: Fields = { ...campaign }
  const stock = ownField(campaign, 'stock')
  if (isFields(stock)) {
    next.stock = {
      ...stock,
      ounces: twiceEach(ownField(stock, 'ounces')),
      resin: twice(ownField(stock, 'resin')),
    }
  }
  const front = ownField(campaign, 'front')
  if (isFields(front)) {
    const canisters = ownField(front, 'canisters')
    next.front = {
      ...front,
      canisters: Array.isArray(canisters)
        ? canisters.map((c: unknown) =>
            isFields(c) ? { ...c, ounces: twiceEach(ownField(c, 'ounces')) } : c
          )
        : canisters,
      resin: twice(ownField(front, 'resin')),
    }
  }
  for (const key of ['storedCans', 'carriedCans']) {
    const cans = ownField(campaign, key)
    if (!Array.isArray(cans)) continue
    next[key] = cans.map((can: unknown) =>
      isFields(can)
        ? {
            ...can,
            ounces: twiceEach(ownField(can, 'ounces')),
            water: twice(ownField(can, 'water')),
            resin: twice(ownField(can, 'resin')),
          }
        : can
    )
  }
  return { ...save, version: 20, campaign: next }
}

/**
 * Format 20 → format 21 (characters 9.2): campaigns remember the colours sold, for the wall of
 * colours. Nothing recorded them before, so an older campaign starts with an empty wall.
 */
function migrateV20(save: Fields): Fields {
  const campaign = ownField(save, 'campaign')
  if (!isFields(campaign)) return { ...save, version: 21 }
  return { ...save, version: 21, campaign: { ...campaign, colorsSold: [] } }
}

/** Save-format migrations, keyed by the version they upgrade from. */
const MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: migrateV1,
  2: migrateV2,
  3: migrateV3,
  4: migrateV4,
  5: migrateV5,
  6: migrateV6,
  7: migrateV7,
  8: migrateV8,
  9: migrateV9,
  10: migrateV10,
  11: migrateV11,
  12: migrateV12,
  13: migrateV13,
  14: migrateV14,
  15: migrateV15,
  16: migrateV16,
  17: migrateV17,
  18: migrateV18,
  19: migrateV19,
  20: migrateV20,
}

export interface FormatOptions {
  /** The version saves are brought up to. Default `SAVE_FORMAT_VERSION` (tests override it). */
  version?: number
  /** Default `MIGRATIONS` (tests override it). */
  migrations?: Readonly<Record<number, Migration>>
}

/** Latest time accepted (the largest a JavaScript `Date` can hold), in ms. */
const MAX_TIME = 8.64e15

const CAMPAIGN_ID = new RegExp(`^[0-9a-f]{${SAVE_CONFIG.campaignIdBytes * 2}}$`)
/** Room codes are checked fully where rooms are opened (`src/net`); this only bounds them. */
const ROOM_CODE = /^[A-Z0-9]{1,16}$/

/** A label as shown in the Continue list: cleaned and cut to `maxLabelChars`; '' if blank. */
function cleanLabel(raw: string): string {
  return cleanText(raw, SAVE_CONFIG.maxLabelChars)
}

/** The default label: the players' names, the host's first. */
export function campaignLabel(campaign: CampaignState): string {
  return cleanLabel(campaign.players.map((p) => p.name).join(' & '))
}

/** Whether `value` is a well-formed campaign id. */
export function isCampaignId(value: unknown): value is string {
  return typeof value === 'string' && CAMPAIGN_ID.test(value)
}

/** A new campaign id from `randomBytes` (default `crypto.getRandomValues`). */
export function newCampaignId(
  randomBytes: (bytes: Uint8Array<ArrayBuffer>) => void = (bytes) => {
    crypto.getRandomValues(bytes)
  }
): string {
  const bytes = new Uint8Array(SAVE_CONFIG.campaignIdBytes)
  randomBytes(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function decodePlayers(value: unknown): CampaignPlayer[] | null {
  if (!Array.isArray(value) || value.length !== PLAYER_IDS.length) return null
  const players: CampaignPlayer[] = []
  for (const entry of value as unknown[]) {
    if (!isFields(entry)) return null
    const id = PLAYER_IDS.find((p) => p === ownField(entry, 'id'))
    const rawName = ownField(entry, 'name')
    const apron = APRONS.find((a) => a === ownField(entry, 'apron'))
    if (!id || !apron || typeof rawName !== 'string') return null
    if (players.some((p) => p.id === id || p.apron === apron)) return null
    // Names are cleaned as the lobby cleans them; one with nothing left gets the default.
    const name =
      cleanName(rawName.slice(0, SAVE_CONFIG.maxLabelChars * 4)) || DEFAULT_PLAYER_NAMES[id]
    players.push({ id, name, apron })
  }
  return PLAYER_IDS.map((id) => players.find((p) => p.id === id)!)
}

/**
 * Stored cans. A list that's too long or not a list makes the save unreadable, but a single can
 * that can't be read (damaged, or impossible under the current rules) is left out and logged, so
 * one bad can never costs the players their campaign.
 */
function decodeStoredCans(value: unknown): StoredCan[] | null {
  if (!Array.isArray(value) || value.length > SAVE_CONFIG.maxStoredCans) return null
  const cans: StoredCan[] = []
  for (const [index, entry] of (value as unknown[]).entries()) {
    const stationId = isFields(entry) ? ownField(entry, 'stationId') : undefined
    const slot = isFields(entry)
      ? wholeInRange(ownField(entry, 'slot'), 0, SAVE_CONFIG.maxSlots - 1)
      : null
    const contents = readCanContents(entry, CONFIG, { fitToConfig: true })
    if (
      typeof stationId !== 'string' ||
      stationId.length === 0 ||
      stationId.length > SAVE_CONFIG.maxStationIdChars ||
      slot === null ||
      !contents
    ) {
      log.warn('Stored can left out of a save', { index })
      continue
    }
    cans.push({ stationId, slot, ...contents })
  }
  return cans
}

/**
 * Cans in the players' hands, read like stored cans: a can that can't be read is left out and
 * logged.
 */
function decodeCarriedCans(value: unknown): CarriedCan[] | null {
  if (!Array.isArray(value) || value.length > SAVE_CONFIG.maxCarriedCans) return null
  const cans: CarriedCan[] = []
  for (const [index, entry] of (value as unknown[]).entries()) {
    const playerId = isFields(entry)
      ? PLAYER_IDS.find((p) => p === ownField(entry, 'playerId'))
      : null
    const contents = readCanContents(entry, CONFIG, { fitToConfig: true })
    if (!playerId || !contents) {
      log.warn('Carried can left out of a save', { index })
      continue
    }
    cans.push({ playerId, ...contents })
  }
  return cans
}

function decodeStats(value: unknown): StoreStats | null {
  return readStats(value, SAVE_CONFIG.maxMoney)
}

/** What the last round-end review kept: a day before `day` and two amounts within bounds. */
function decodeClosing(value: unknown, day: number): ClosingValue | null {
  return readClosing(value, day - 1, SAVE_CONFIG.maxMoney)
}

/**
 * Unlock lists, in config order, and the largest order. Unknown entries are left out (a color
 * retired in tuning just isn't unlocked any more), but each list must be an array of strings.
 * Loading a campaign adds whatever progression has unlocked by its day (`earnDayUnlocks`).
 */
function decodeUnlocks(value: unknown): Unlocks | null {
  return readUnlocks(value, CONFIG, {
    maxOrderSize: SAVE_CONFIG.maxOrderSize,
    list: (raw, options) => {
      if (!Array.isArray(raw) || raw.length > SAVE_CONFIG.maxUnlockEntries) return null
      if (!(raw as unknown[]).every((v) => typeof v === 'string')) return null
      return options.filter((option) => (raw as unknown[]).includes(option))
    },
  })
}

/**
 * The machines bought, in the order they were built, and where each stands: a list of at most
 * `SAVE_CONFIG.maxMachines` entries `{ kind, id, x, y, facing }` with a tile inside the largest
 * store and a different id of the sim's form for its kind (anything else refuses the save). A name
 * that isn't a known machine (one since retired) is left out and logged. Whether each still fits
 * there is up to the game: one that doesn't goes to the first free spot, or is left out when
 * there's no room (`withPlacedMachines`).
 */
function decodeMachines(value: unknown): PlacedMachine[] | null {
  if (!Array.isArray(value) || value.length > SAVE_CONFIG.maxMachines) return null
  const machines: PlacedMachine[] = []
  const ids = new Set<string>()
  for (const entry of value as unknown[]) {
    if (!isFields(entry)) return null
    const name = ownField(entry, 'kind')
    const id = ownField(entry, 'id')
    const x = wholeInRange(ownField(entry, 'x'), 0, SAVE_CONFIG.maxTile)
    const y = wholeInRange(ownField(entry, 'y'), 0, SAVE_CONFIG.maxTile)
    const facing = ownField(entry, 'facing')
    if (typeof name !== 'string' || x === null || y === null || !isDirection(facing)) return null
    if (typeof id !== 'string' || id.length > SAVE_CONFIG.maxStationIdChars || ids.has(id)) {
      return null
    }
    ids.add(id)
    const kind = MACHINE_KINDS.find((k) => k === name)
    if (!kind) {
      log.warn('Unknown machine left out of a save', { machine: name.slice(0, 32) })
      continue
    }
    if (!isMachineId(id, kind)) return null
    machines.push({ kind, id, x, y, facing })
  }
  return machines
}

/**
 * The stations the store came with that players moved (6.8): a list of at most
 * `SAVE_CONFIG.maxArranged` entries `{ id, x, y, facing }`, each a different id with a tile inside
 * the largest store (anything else refuses the save). An id the game doesn't know (a station
 * since retired) is left out. Whether each still fits there is up to the game: one that doesn't
 * stays where config puts it (`withArrangedStations`).
 */
function decodeArranged(value: unknown): ArrangedStation[] | null {
  if (!Array.isArray(value) || value.length > SAVE_CONFIG.maxArranged) return null
  const arranged: ArrangedStation[] = []
  const ids = new Set<string>()
  for (const entry of value as unknown[]) {
    if (!isFields(entry)) return null
    const id = ownField(entry, 'id')
    const x = wholeInRange(ownField(entry, 'x'), 0, SAVE_CONFIG.maxTile)
    const y = wholeInRange(ownField(entry, 'y'), 0, SAVE_CONFIG.maxTile)
    const facing = ownField(entry, 'facing')
    if (x === null || y === null || !isDirection(facing)) return null
    if (typeof id !== 'string' || id.length > SAVE_CONFIG.maxStationIdChars || ids.has(id)) {
      return null
    }
    ids.add(id)
    if (!isConfigStationId(id, CONFIG)) {
      log.warn('Unknown station left out of a save', { id: id.slice(0, 32) })
      continue
    }
    arranged.push({ id, x, y, facing })
  }
  return arranged
}

/**
 * The shelf units built, with their slots: unknown units are left out (retired in tuning), slots
 * snap to 2 or 4, and the starting shelf is always there. `null` for a list that can't be one.
 */
function decodeShelves(value: unknown): BuiltShelf[] | null {
  if (!Array.isArray(value) || value.length > SAVE_CONFIG.maxShelves) return null
  const { startingSlots, upgradedSlots } = CONFIG.storage
  const found = new Map<string, number>()
  for (const entry of value as unknown[]) {
    if (!isFields(entry)) return null
    const id = ownField(entry, 'id')
    const slots = wholeInRange(ownField(entry, 'slots'), 0, SAVE_CONFIG.maxSlots)
    if (typeof id !== 'string' || id.length > SAVE_CONFIG.maxStationIdChars || slots === null) {
      return null
    }
    if (found.has(id)) return null
    if (!CONFIG.storage.shelves.some((u) => u.id === id)) {
      log.warn('Unknown shelf left out of a save', { id: id.slice(0, 32) })
      continue
    }
    found.set(id, slots >= upgradedSlots ? upgradedSlots : startingSlots)
  }
  for (const start of startingShelves(CONFIG)) {
    if (!found.has(start.id)) found.set(start.id, start.slots)
  }
  return CONFIG.storage.shelves
    .filter((u) => found.has(u.id))
    .map((u) => ({ id: u.id, slots: found.get(u.id) ?? startingSlots }))
}

function decodeCampaign(value: unknown): CampaignState | null {
  if (!isFields(value)) return null
  const players = decodePlayers(ownField(value, 'players'))
  const storedCans = decodeStoredCans(ownField(value, 'storedCans'))
  const carriedCans = decodeCarriedCans(ownField(value, 'carriedCans'))
  const stock = readStock(ownField(value, 'stock'), SAVE_CONFIG.maxStockAmount)
  // Read within wide limits: the game fits the front to today's when it loads (`fitFront`).
  const front = readFront(
    ownField(value, 'front'),
    SAVE_CONFIG.maxMachines + 1,
    SAVE_CONFIG.maxStationIdChars,
    CONFIG,
    {
      emptyCans: SAVE_CONFIG.maxStockAmount,
      canisterUnits: SAVE_CONFIG.maxStockAmount,
      resinUnits: SAVE_CONFIG.maxStockAmount,
      powderScoops: SAVE_CONFIG.maxStockAmount,
    }
  )
  const unlocks = decodeUnlocks(ownField(value, 'unlocks'))
  // 6.9: tiers past what an upgrade has now (retuned since) count as all it has.
  const upgrades = readUpgrades(ownField(value, 'upgrades'), CONFIG)
  const cash = wholeInRange(ownField(value, 'cash'), 0, SAVE_CONFIG.maxMoney)
  const creditOwed = wholeInRange(ownField(value, 'creditOwed'), 0, SAVE_CONFIG.maxMoney)
  const stats = decodeStats(ownField(value, 'stats'))
  const day = wholeInRange(ownField(value, 'day'), 1, SAVE_CONFIG.maxDay)
  if (!players || !storedCans || !carriedCans || !stock || !front || !unlocks) return null
  if (cash === null || creditOwed === null || !stats || day === null) return null
  const closing = decodeClosing(ownField(value, 'closing'), day)
  const shelves = decodeShelves(ownField(value, 'shelves'))
  const machines = decodeMachines(ownField(value, 'machines'))
  // More expansions than the game has (some retired in tuning): all it has.
  const savedExpansions = wholeInRange(
    ownField(value, 'expansions'),
    0,
    SAVE_CONFIG.maxUnlockEntries
  )
  const arranged = decodeArranged(ownField(value, 'arranged'))
  // 9.2: colours the catalog no longer has (retired in tuning) are left out.
  const colorsSold = readColorsSold(ownField(value, 'colorsSold'), CONFIG, {
    strict: false,
    maxEntries: SAVE_CONFIG.maxColorsSold,
  })
  if (!closing || !shelves || !machines || savedExpansions === null) return null
  if (!arranged || !upgrades || !colorsSold) return null
  const expansions = Math.min(savedExpansions, CONFIG.expansions.length)
  return {
    players,
    storedCans,
    carriedCans,
    stock,
    front,
    unlocks,
    upgrades,
    cash,
    creditOwed,
    stats,
    closing,
    shelves,
    expansions,
    machines,
    arranged,
    colorsSold,
    day,
  }
}

/** Brings a save up to `version` with `migrations`, or says why it can't. */
function migrate(
  raw: Fields,
  version: number,
  migrations: Readonly<Record<number, Migration>>
): { ok: true; save: Fields } | { ok: false; error: SaveError } {
  const from = wholeInRange(ownField(raw, 'version'), 1, Number.MAX_SAFE_INTEGER)
  if (from === null) return { ok: false, error: 'invalid' }
  if (from > version) return { ok: false, error: 'futureVersion' }
  let save = raw
  for (let v = from; v < version; v++) {
    const step = Object.hasOwn(migrations, v) ? migrations[v] : undefined
    if (!step) return { ok: false, error: 'invalid' }
    let next: unknown
    try {
      next = step(save)
    } catch {
      return { ok: false, error: 'invalid' }
    }
    if (!isFields(next)) return { ok: false, error: 'invalid' }
    save = next
  }
  return { ok: true, save }
}

/**
 * Reads a save from untrusted data (parsed JSON): migrates it to the current version, then checks
 * it. Never throws.
 */
export function parseSave(value: unknown, options: FormatOptions = {}): SaveResult {
  const version = options.version ?? SAVE_FORMAT_VERSION
  if (!isFields(value)) return { ok: false, error: 'invalid' }
  const migrated = migrate(value, version, options.migrations ?? MIGRATIONS)
  if (!migrated.ok) return migrated
  const raw = migrated.save
  const id = ownField(raw, 'id')
  const savedAt = wholeInRange(ownField(raw, 'savedAt'), 0, MAX_TIME)
  const createdAt = wholeInRange(ownField(raw, 'createdAt'), 0, MAX_TIME)
  const rawLabel = ownField(raw, 'label')
  const rawRoom = ownField(raw, 'roomCode')
  const selfId = PLAYER_IDS.find((p) => p === ownField(raw, 'selfId'))
  const fromPartner = ownField(raw, 'fromPartner')
  const campaign = decodeCampaign(ownField(raw, 'campaign'))
  if (!isCampaignId(id) || savedAt === null || createdAt === null || !selfId || !campaign) {
    return { ok: false, error: 'invalid' }
  }
  if (typeof fromPartner !== 'boolean') return { ok: false, error: 'invalid' }
  // Optional extras: a malformed one is just left out.
  const roomCode = typeof rawRoom === 'string' && ROOM_CODE.test(rawRoom) ? rawRoom : null
  const label =
    (typeof rawLabel === 'string' &&
      cleanLabel(rawLabel.slice(0, SAVE_CONFIG.maxLabelChars * 4))) ||
    campaignLabel(campaign)
  return {
    ok: true,
    save: {
      version,
      id,
      label,
      createdAt: Math.min(createdAt, savedAt),
      savedAt,
      roomCode,
      selfId,
      fromPartner,
      campaign,
    },
  }
}
