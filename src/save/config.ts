/*
 * Save constants: the save format's version, size limits for untrusted saves, and where saves
 * are kept. Game rules live in `src/sim/config.ts`.
 */

/**
 * The version of the save format (the JSON inside a save code and in `localStorage`). Bump it
 * whenever a save changes shape or meaning, and add a migration from the old version in
 * `format.ts`, so older saves still load.
 */
export const SAVE_FORMAT_VERSION = 21

/**
 * The version of the save-code wrapper (`HUE<n>.<checksum>.<data>`): how the JSON is packed, not
 * what it holds. A code with a higher number came from a newer game.
 */
export const SAVE_CODE_VERSION = 1

export const SAVE_CONFIG = {
  /** Every save code starts with this, followed by `SAVE_CODE_VERSION`. */
  codePrefix: 'HUE',
  /** Longest save code (or `.hue` file) read, in characters, before anything else is done. */
  maxCodeChars: 64 * 1024,
  /**
   * Most bytes a save code may unpack to. Unpacking stops as soon as it goes past this, so a tiny
   * code that unpacks to gigabytes (a "zip bomb") is refused without filling memory.
   */
  maxJsonBytes: 256 * 1024,
  /**
   * A save code's packed bytes are fed to the unpacker this many at a time, reading what comes
   * out before the next slice goes in, so the `maxJsonBytes` cap also bounds memory.
   */
  unpackSliceBytes: 4 * 1024,
  /** Highest day number a save may hold. */
  maxDay: 100_000,
  /** Longest campaign label, in characters (Unicode code points). */
  maxLabelChars: 40,
  /** Most stored cans (in station slots) a save may hold. */
  maxStoredCans: 64,
  /** Most cans a save may hold in the players' hands, both players together. */
  maxCarriedCans: 32,
  /**
   * Largest amount of money (cash, sales, tips, costs) or count (cans sold, customers, ticks of
   * fulfilment, satisfaction points) a save may hold.
   */
  maxMoney: 1_000_000_000,
  /** Longest station id a stored can may name, in characters. */
  maxStationIdChars: 64,
  /** Largest slot number a stored can may name (exclusive). */
  maxSlots: 64,
  /** Most shelf units a save may list. */
  maxShelves: 64,
  /** Largest amount of anything in stock (cans, sheen units, hundredths of an ounce) a save may hold. */
  maxStockAmount: 1_000_000,
  /** Most entries a save may list in each unlock list (ingredients, sheens, colors). */
  maxUnlockEntries: 256,
  /**
   * Most colours a save's wall of colours (9.2) may list before it's refused unread. Those the
   * catalog has, past the game's own limit (`CONFIG.colorWall.maxColors`), are left out.
   */
  maxColorsSold: 256,
  /** Largest order (in cans) a save's unlocks may allow. */
  maxOrderSize: 16,
  /** Most machines bought in a saved campaign. */
  maxMachines: 64,
  /** Most stations the store came with that a saved campaign lists as moved (6.8). */
  maxArranged: 64,
  /** Largest tile coordinate a saved machine may stand at. */
  maxTile: 255,
  /** Campaign ids: this many random bytes, as lowercase hex. */
  campaignIdBytes: 8,
  /** The `localStorage` key holding the saved campaigns. */
  storageKey: 'hue-and-me-saves',
  /** Most campaigns kept; saving one more forgets the least recently saved. */
  maxCampaigns: 20,
  /** Longest stored value read back from `localStorage`, in characters. */
  maxStoredChars: 2 * 1024 * 1024,
} as const
