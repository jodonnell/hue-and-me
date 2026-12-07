/*
 * Connection constants. Game rules live in `src/sim/config.ts`; these only shape how two
 * browsers find and talk to each other.
 */

/**
 * Replaced by Vite (`define` in vite.config.ts): `<package version>+<git short SHA>` in
 * production builds (a date stamp if git is missing), `dev` under `vite dev` and Vitest.
 */
declare const __APP_BUILD__: string

/**
 * The version of the message protocol. Bump it whenever a message changes shape or meaning.
 * The handshake checks it as well as the build id, so a protocol change is caught even
 * between two dev servers (whose build id is always `dev`).
 */
export const PROTOCOL_VERSION = 1

/**
 * This build. The handshake refuses a guest whose build differs from the host's, since two
 * deployed builds may run different game rules even with the same protocol.
 */
export const BUILD_VERSION: string = __APP_BUILD__

export const NET_CONFIG = {
  /** Characters in a room code. */
  roomCodeLength: 6,
  /** Room code characters: capital letters and digits without look-alikes (0/O, 1/I/L). */
  roomCodeAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  /** The host's peer id is this prefix plus the room code. */
  peerIdPrefix: 'hue-and-me-',
  /** Fresh room codes the host tries when a peer id is already taken. */
  hostCodeAttempts: 5,
  /** How long the guest waits to reach the host before giving up, in ms. */
  connectTimeoutMs: 20000,
  /** How long either side waits for the other's hello/welcome after connecting, in ms. */
  handshakeTimeoutMs: 10000,
  /** How long the host keeps a refused connection open so the refusal arrives, in ms. */
  refusalCloseDelayMs: 1500,
  /** Longest incoming message, in characters. Longer messages are dropped unread. */
  maxMessageChars: 256 * 1024,
  /** Longest text field (a name or version string) accepted before cleaning, in characters. */
  maxFieldChars: 256,
} as const

export type NetConfig = typeof NET_CONFIG
