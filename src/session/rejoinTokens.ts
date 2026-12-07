import { NET_CONFIG, isRejoinToken, parseRoomCode } from '@/src/net'

/*
 * The guest's rejoin tokens. When a guest gets into a room, the host gives it a random token;
 * the guest keeps it here (in `localStorage`, by room code) so that if its link drops, or its tab
 * is closed and opened again, it can ask for its place back in that room's game. The host only
 * gives the place to the guest with the matching token, and only while the place is empty.
 *
 * Tokens of the last few rooms are kept; older ones are forgotten.
 */

export interface RejoinTokens {
  get(roomCode: string): string | null
  set(roomCode: string, token: string): void
  remove(roomCode: string): void
}

/** The bit of `localStorage` the tokens need. */
export interface TokenStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** `localStorage`, or `null` where it can't be used. */
function pageStorage(): TokenStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Longest stored value read back, in characters (far above what we write). */
const MAX_STORED_CHARS = 16 * 1024

/**
 * Reads the stored tokens, oldest first, skipping anything malformed (a token must be one the
 * host could have sent: see `isRejoinToken`). `dropped` says whether anything was skipped.
 */
function read(storage: TokenStorage | null): { entries: [string, string][]; dropped: boolean } {
  let raw: string | null
  try {
    raw = storage?.getItem(NET_CONFIG.rejoinTokenStorageKey) ?? null
  } catch {
    return { entries: [], dropped: false }
  }
  if (!raw) return { entries: [], dropped: false }
  let value: unknown = null
  if (raw.length <= MAX_STORED_CHARS) {
    try {
      value = JSON.parse(raw)
    } catch {
      value = null
    }
  }
  if (!Array.isArray(value)) return { entries: [], dropped: true }
  const entries: [string, string][] = []
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2) continue
    const [code, token] = entry as unknown[]
    if (typeof code !== 'string' || parseRoomCode(code) !== code || !isRejoinToken(token)) continue
    entries.push([code, token])
  }
  const kept = entries.slice(-NET_CONFIG.maxRejoinTokens)
  return { entries: kept, dropped: kept.length !== value.length }
}

function write(storage: TokenStorage | null, entries: [string, string][]) {
  try {
    storage?.setItem(
      NET_CONFIG.rejoinTokenStorageKey,
      JSON.stringify(entries.slice(-NET_CONFIG.maxRejoinTokens))
    )
  } catch {
    // Storage full or blocked: the guest just can't rejoin after a reload.
  }
}

/** Rejoin tokens kept in `storage` (default `localStorage`; `null` keeps nothing). */
export function createRejoinTokens(storage: TokenStorage | null = pageStorage()): RejoinTokens {
  return {
    get(roomCode) {
      const { entries, dropped } = read(storage)
      // Forget whatever couldn't be read, so it isn't read again.
      if (dropped) write(storage, entries)
      return entries.find(([code]) => code === roomCode)?.[1] ?? null
    },
    set(roomCode, token) {
      if (!isRejoinToken(token)) return
      // Newest last, so the oldest is the one forgotten.
      const { entries } = read(storage)
      write(storage, [...entries.filter(([code]) => code !== roomCode), [roomCode, token]])
    },
    remove(roomCode) {
      const { entries } = read(storage)
      if (entries.some(([code]) => code === roomCode)) {
        write(
          storage,
          entries.filter(([code]) => code !== roomCode)
        )
      }
    },
  }
}
