import { NET_CONFIG } from './config'
import type { CandidateInfo } from './diagnostics'

/*
 * Scrubbing for the connection diagnostics (see `diagnostics.ts`): free text loses anything that
 * looks like an address or ICE credential, and a candidate is reduced to its type and protocols.
 */

// Scrubbing: nothing that could be an address leaves this module.

// SDP lines that carry addresses or ICE credentials, scrubbed whole.
const SDP_LINE = /\b(?:a=(?:ice-ufrag|ice-pwd|fingerprint|rtcp|remote-candidates)|c=IN)\b[^\n]*/gi
const CANDIDATE_LINE = /(?:a=)?candidate:[^\n]*/gi
// Bracketed IPv6 (with an optional %zone and :port), e.g. [fe80::1%en0]:5678.
const IPV6_BRACKETED = /\[[0-9a-f:.]*:[0-9a-f:.]*(?:%[\w.-]+)?\](?::\d{1,5})?/gi
// IPv4 with an optional :port.
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?\b/g
// IPv6: the full form (eight groups), or any run of hex groups with a '::' in it; then any %zone.
const IPV6 =
  /(?:\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b|(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?)(?:%[\w.-]+)?/gi
// mDNS host names (browsers hide local addresses behind `<uuid>.local`), and any other .local name.
const MDNS = /\b[\w-]+\.local\b/gi
// ICE credentials in any form: `ufrag X`, `ufrag=X`, `ice-ufrag:X`, `pwd: Y`.
const UFRAG = /\b(?:ice-)?(ufrag|pwd)[\s:=]+\S+/gi

/** Removes anything that looks like an address, a candidate line or a ufrag from `text`. */
export function scrubText(text: string): string {
  return scrubAddresses(text).slice(0, NET_CONFIG.diagnosticsMaxTextChars)
}

export function scrubAddresses(text: string): string {
  return text
    .replace(SDP_LINE, '[sdp]')
    .replace(CANDIDATE_LINE, '[candidate]')
    .replace(UFRAG, '$1 [hidden]')
    .replace(MDNS, '[address]')
    .replace(IPV6_BRACKETED, '[address]')
    .replace(IPV4, '[address]')
    .replace(IPV6, '[address]')
}

/**
 * A STUN/TURN URL reduced to scheme, host, port and transport. Any `user[:password]@` before the
 * host is dropped; anything else that doesn't fit the pattern exactly is not shown at all.
 */
export function iceServerLabel(url: unknown): string {
  if (typeof url !== 'string') return ''
  const match =
    /^(stuns?|turns?):(?:[^@/?#\s]*@)?([A-Za-z0-9.-]+|\[[0-9a-fA-F:]+\])(:\d{1,5})?(\?transport=(?:udp|tcp))?$/i.exec(
      url.trim()
    )
  return match
    ? `${match[1].toLowerCase()}:${match[2]}${match[3] ?? ''}${match[4] ?? ''}`
    : '(unreadable url)'
}

/** The URLs of a list of ICE servers, without usernames or credentials. */
export function iceServerUrls(servers: readonly RTCIceServer[] | null | undefined): string[] {
  const urls: string[] = []
  for (const server of servers ?? []) {
    if (!server || !server.urls) continue
    const list = Array.isArray(server.urls) ? server.urls : [server.urls]
    for (const url of list) urls.push(iceServerLabel(url))
  }
  return urls
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value.toLowerCase())
    ? (value.toLowerCase() as T)
    : null
}

const CANDIDATE_TYPES = ['host', 'srflx', 'prflx', 'relay'] as const
const PROTOCOLS = ['udp', 'tcp'] as const
const RELAY_PROTOCOLS = ['udp', 'tcp', 'tls'] as const

/**
 * The type and protocols of a candidate: an `RTCIceCandidate`, the plain object PeerJS sends
 * through the broker (`{ candidate: 'candidate:… typ srflx …' }`), or a stats entry. Only values
 * from fixed lists are kept, so a hostile remote candidate can't smuggle text into the report.
 */
export function candidateInfo(candidate: unknown): CandidateInfo {
  const c = (typeof candidate === 'object' && candidate !== null ? candidate : {}) as Record<
    string,
    unknown
  >
  // Stats entries name it `candidateType` (their `type` is e.g. 'local-candidate').
  let type = oneOf(c.candidateType, CANDIDATE_TYPES) ?? oneOf(c.type, CANDIDATE_TYPES)
  let protocol = oneOf(c.protocol, PROTOCOLS)
  const line = typeof c.candidate === 'string' ? c.candidate : ''
  if (line) {
    // candidate:<foundation> <component> <protocol> <priority> <address> <port> typ <type> …
    const fields = line.replace(/^a=/, '').split(/\s+/)
    protocol ??= oneOf(fields[2], PROTOCOLS)
    const typ = fields.indexOf('typ')
    if (typ >= 0) type ??= oneOf(fields[typ + 1], CANDIDATE_TYPES)
  }
  const resolvedType = type ?? 'unknown'
  return {
    type: resolvedType,
    protocol: protocol ?? 'unknown',
    relayProtocol: resolvedType === 'relay' ? oneOf(c.relayProtocol, RELAY_PROTOCOLS) : null,
  }
}

/** `relay/udp via tcp`, `srflx/udp`, …: how candidates are counted and shown. */
export function candidateKey(info: CandidateInfo): string {
  return `${info.type}/${info.protocol}${info.relayProtocol ? ` via ${info.relayProtocol}` : ''}`
}
