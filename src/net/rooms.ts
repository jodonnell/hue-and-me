import { NET_CONFIG } from './config'

/*
 * Room codes, the host's peer id and invite links. A room is identified by a short code that
 * players can read aloud; the host registers `hue-and-me-<CODE>` with the broker, and the guest
 * connects to that id.
 */

/** Fills an array with random bytes. Default: `crypto.getRandomValues`. */
export type RandomBytes = (bytes: Uint8Array<ArrayBuffer>) => void

const cryptoBytes: RandomBytes = (bytes) => {
  crypto.getRandomValues(bytes)
}

/** A new random room code (uniform over the alphabet, by rejection sampling). */
export function generateRoomCode(randomBytes: RandomBytes = cryptoBytes): string {
  const alphabet = NET_CONFIG.roomCodeAlphabet
  // Bytes at or above this would favour the first letters; skip them.
  const limit = 256 - (256 % alphabet.length)
  let code = ''
  const bytes = new Uint8Array(NET_CONFIG.roomCodeLength * 2)
  while (code.length < NET_CONFIG.roomCodeLength) {
    randomBytes(bytes)
    for (const byte of bytes) {
      if (byte < limit && code.length < NET_CONFIG.roomCodeLength) {
        code += alphabet[byte % alphabet.length]
      }
    }
  }
  return code
}

/**
 * Reads a room code typed by a player: ignores case, spaces and dashes. Returns the code, or
 * `null` if it isn't a valid code.
 */
export function parseRoomCode(input: string): string | null {
  if (input.length > NET_CONFIG.maxRoomCodeInputChars) return null
  const code = input.replace(/[\s-]/g, '').toUpperCase()
  if (code.length !== NET_CONFIG.roomCodeLength) return null
  for (const char of code) {
    if (!NET_CONFIG.roomCodeAlphabet.includes(char)) return null
  }
  return code
}

/** The PeerJS id the host of a room registers. */
export function peerIdForRoom(code: string): string {
  return `${NET_CONFIG.peerIdPrefix}${code}`
}

/** The query parameter that carries a room code in an invite link. */
export const ROOM_PARAM = 'room'

/** The invite link for a room: the game's address with `?room=<CODE>` (other query and hash dropped). */
export function inviteUrl(pageUrl: string, code: string): string {
  const url = new URL(pageUrl)
  url.search = ''
  url.hash = ''
  url.searchParams.set(ROOM_PARAM, code)
  return url.toString()
}

/** The room code in a page address (`?room=<CODE>`), or `null` if there is none or it's invalid. */
export function roomCodeFromUrl(pageUrl: string): string | null {
  let value: string | null
  try {
    value = new URL(pageUrl).searchParams.get(ROOM_PARAM)
  } catch {
    return null
  }
  return value === null ? null : parseRoomCode(value)
}

/** The page address with the room parameter removed (to tidy the address bar after joining). */
export function withoutRoomParam(pageUrl: string): string {
  const url = new URL(pageUrl)
  url.searchParams.delete(ROOM_PARAM)
  return url.toString()
}
