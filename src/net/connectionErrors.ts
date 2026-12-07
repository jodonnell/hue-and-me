import type { TransportError, TransportErrorCode } from './transport'

/*
 * What went wrong with a connection, in plain words for players: what happened, and what they
 * can do about it. PeerJS's own messages ("Negotiation of connection to hue-and-me-ABC234
 * failed.") mean little to them.
 */

/** Where in the README a self-hosting player sets up a relay (TURN) server. */
export const TURN_HELP = 'see "Online play settings" in the README'

export interface ConnectionErrorContext {
  /** Opening a room (host) or joining one (guest). */
  role: 'host' | 'guest'
  /** The room's code, when known. */
  roomCode?: string | null
  /** The host asked for this exact code (reopening a room) rather than any free one. */
  fixedCode?: boolean
}

/** Advice for two networks that can't reach each other directly. */
export const DIRECT_LINK_ADVICE =
  'Some home, school, work and mobile networks block direct connections between players. Try ' +
  'again on another network for one of you (a phone hotspot often works). If you run this game ' +
  `yourself, adding a relay (TURN) server fixes this: ${TURN_HELP}.`

function room(code: string | null | undefined): string {
  return code ? `room ${code}` : 'the room'
}

/** A player-facing explanation of a failed listen or connect. */
export function describeConnectionError(
  error: Pick<TransportError, 'code' | 'message'>,
  { role, roomCode = null, fixedCode = false }: ConnectionErrorContext
): string {
  const code: TransportErrorCode = error.code
  switch (code) {
    case 'negotiationFailed':
      return (
        `Found ${room(roomCode)}, but your two networks couldn't connect directly. ` +
        DIRECT_LINK_ADVICE
      )
    case 'peerUnavailable':
      return role === 'guest'
        ? `No room with code ${roomCode ?? '(unknown)'} is open. Check the code with your ` +
            'partner, and that their Host Game screen is still open.'
        : `Couldn't reach ${room(roomCode)}.`
    case 'idTaken':
      return fixedCode && roomCode
        ? `Room ${roomCode} is already open in another tab or window.`
        : "Couldn't find a free room code. Try again in a moment."
    case 'network':
      return (
        "Couldn't reach the matchmaking server, which introduces the two players' browsers. " +
        'Check your internet connection and try again.'
      )
    case 'server':
      return (
        `The matchmaking server turned this game away (${error.message}). Try again in a few ` +
        `minutes. If it keeps happening, the game's server settings may be wrong: ${TURN_HELP}.`
      )
    case 'unsupported':
      return (
        "This browser can't make direct connections to other players (WebRTC is unavailable " +
        'or blocked). Try an up-to-date Chrome, Edge, Firefox or Safari, without extensions ' +
        'that block WebRTC.'
      )
    case 'other':
      return role === 'host'
        ? `Couldn't open a room (${error.message}).`
        : `Couldn't join ${room(roomCode)} (${error.message}).`
  }
}

/** Why a guest's try at reaching a room took too long. */
export function connectTimeoutMessage(roomCode: string): string {
  return (
    `Couldn't reach room ${roomCode} in time. Check the code and your connection. If both are ` +
    `fine, your two networks may not be able to connect directly. ${DIRECT_LINK_ADVICE}`
  )
}
