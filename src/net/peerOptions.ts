/*
 * Where PeerJS finds the signaling broker and which ICE (STUN/TURN) servers WebRTC uses. Read
 * from Vite env vars at build time so a self-hosted PeerServer or a TURN server can be swapped in
 * without code changes (no relay service is bundled). Every variable is optional; the defaults are
 * the public PeerJS cloud broker and PeerJS's own ICE list. See README.md, "Online play: broker
 * and relay".
 */

export interface PeerOptions {
  host: string
  port: number
  path: string
  secure: boolean
  key: string
  /**
   * `null` keeps PeerJS's built-in ICE list: a Google STUN server and PeerJS's public TURN hosts,
   * which no longer resolve (2.4), so in practice no relay. Set `VITE_ICE_SERVERS` to add one.
   */
  iceServers: RTCIceServer[] | null
}

/** The public PeerJS cloud broker. */
export const DEFAULT_PEER_OPTIONS: PeerOptions = {
  host: '0.peerjs.com',
  port: 443,
  path: '/',
  secure: true,
  key: 'peerjs',
  iceServers: null,
}

/** The env vars this module reads (all strings, all optional). */
export interface PeerEnv {
  VITE_PEER_HOST?: string
  VITE_PEER_PORT?: string
  VITE_PEER_PATH?: string
  VITE_PEER_SECURE?: string
  VITE_PEER_KEY?: string
  VITE_ICE_SERVERS?: string
}

function text(value: string | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

function isIceServer(value: unknown): value is RTCIceServer {
  if (typeof value !== 'object' || value === null) return false
  const urls = (value as { urls?: unknown }).urls
  const isUrl = (url: unknown) => typeof url === 'string' && url.length > 0
  return isUrl(urls) || (Array.isArray(urls) && urls.length > 0 && urls.every(isUrl))
}

/**
 * Builds PeerJS options from env vars. Values that don't parse fall back to the default and are
 * reported in `problems` (so a typo in a deploy is visible in the console rather than silent).
 */
export function readPeerOptions(env: PeerEnv): { options: PeerOptions; problems: string[] } {
  const problems: string[] = []
  const options = { ...DEFAULT_PEER_OPTIONS }

  const host = text(env.VITE_PEER_HOST)
  if (host) options.host = host

  const port = text(env.VITE_PEER_PORT)
  if (port) {
    const value = Number(port)
    if (Number.isInteger(value) && value > 0 && value < 65536) options.port = value
    else problems.push(`VITE_PEER_PORT must be a port number, not "${port}".`)
  }

  const path = text(env.VITE_PEER_PATH)
  if (path) options.path = path

  const secure = text(env.VITE_PEER_SECURE)?.toLowerCase()
  if (secure === 'true' || secure === '1') options.secure = true
  else if (secure === 'false' || secure === '0') options.secure = false
  else if (secure) problems.push(`VITE_PEER_SECURE must be true or false, not "${secure}".`)

  const key = text(env.VITE_PEER_KEY)
  if (key) options.key = key

  const ice = text(env.VITE_ICE_SERVERS)
  if (ice) {
    let parsed: unknown
    try {
      parsed = JSON.parse(ice)
    } catch {
      parsed = undefined
    }
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(isIceServer)) {
      options.iceServers = parsed
    } else {
      problems.push('VITE_ICE_SERVERS must be a JSON array of RTCIceServer objects with "urls".')
    }
  }

  return { options, problems }
}
