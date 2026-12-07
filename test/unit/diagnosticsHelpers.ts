import type { WatchedPeerConnection } from '../../src/net'

/*
 * A stand-in RTCPeerConnection for the connection diagnostics: tests set its states, fire its
 * events and give it the stats `getStats` returns. Candidates carry real-looking addresses, ports
 * and ufrags, so tests can check none of them reach a report.
 */

/** Addresses, ports and ufrags used in the candidates below; none may appear in a report. */
export const SECRETS = [
  '192.168.1.23',
  '203.0.113.77',
  '198.51.100.9',
  '2001:db8::42',
  'fe80::1c2b:3a4d',
  '6f1e2d3c-aaaa-bbbb-cccc-1234567890ab.local',
  '54321',
  '61234',
  '49152',
  'Xyz9',
  'secretUfrag',
  'candidate:',
]

export const CANDIDATES = {
  host: 'candidate:1 1 udp 2122260223 6f1e2d3c-aaaa-bbbb-cccc-1234567890ab.local 54321 typ host generation 0 ufrag Xyz9',
  hostV6: 'candidate:2 1 udp 2122197247 2001:db8::42 61234 typ host generation 0 ufrag Xyz9',
  srflx:
    'candidate:3 1 udp 1686052607 203.0.113.77 49152 typ srflx raddr 192.168.1.23 rport 54321 generation 0 ufrag Xyz9',
  relay:
    'candidate:4 1 udp 41885439 198.51.100.9 61234 typ relay raddr 203.0.113.77 rport 49152 generation 0 ufrag Xyz9',
  tcpHost:
    'candidate:5 1 tcp 1518280447 192.168.1.23 9 typ host tcptype active generation 0 ufrag secretUfrag',
  remoteSrflx:
    'candidate:6 1 udp 1686052607 198.51.100.9 54321 typ srflx raddr fe80::1c2b:3a4d rport 9 ufrag secretUfrag',
}

type Listener = (event: Event) => void

export class FakePeerConnection implements WatchedPeerConnection {
  iceConnectionState = 'new'
  iceGatheringState = 'new'
  connectionState = 'new'
  signalingState = 'stable'
  stats: Record<string, unknown>[] = []
  /** Candidates PeerJS added (passed through to the real method in a browser). */
  readonly added: unknown[] = []
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly iceServers: RTCIceServer[]

  constructor(iceServers: RTCIceServer[] = DEFAULT_TEST_ICE) {
    this.iceServers = iceServers
  }

  addEventListener(type: string, listener: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)?.add(listener)
  }

  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener)
  }

  listenerCount(): number {
    let n = 0
    for (const set of this.listeners.values()) n += set.size
    return n
  }

  addIceCandidate(candidate?: unknown): Promise<void> {
    this.added.push(candidate)
    return Promise.resolve()
  }

  getStats() {
    const entries = this.stats
    return Promise.resolve({
      forEach: (callback: (value: unknown) => void) => entries.forEach(callback),
    })
  }

  getConfiguration() {
    return { iceServers: this.iceServers }
  }

  fire(type: string, fields: Record<string, unknown> = {}) {
    const event = Object.assign(new Event(type), fields)
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  /** A local candidate gathered (as the browser's `icecandidate` event carries it). */
  gather(line: string | null, extra: Record<string, unknown> = {}) {
    this.fire('icecandidate', { candidate: line === null ? null : { candidate: line, ...extra } })
  }

  setState(kind: 'ice' | 'gathering' | 'connection' | 'signaling', value: string) {
    if (kind === 'ice') {
      this.iceConnectionState = value
      this.fire('iceconnectionstatechange')
    } else if (kind === 'gathering') {
      this.iceGatheringState = value
      this.fire('icegatheringstatechange')
    } else if (kind === 'connection') {
      this.connectionState = value
      this.fire('connectionstatechange')
    } else {
      this.signalingState = value
      this.fire('signalingstatechange')
    }
  }

  /** Runs the offer/answer exchange as the side that offers. */
  negotiate() {
    this.setState('signaling', 'have-local-offer')
    this.setState('gathering', 'gathering')
    this.setState('signaling', 'stable')
  }
}

export const DEFAULT_TEST_ICE: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  {
    urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
    username: 'peerjs',
    credential: 'peerjsp',
  },
]

/** Chrome-style stats for a selected srflx (local) to relay (remote) pair. */
export function selectedPairStats(): Record<string, unknown>[] {
  return [
    { id: 'T1', type: 'transport', selectedCandidatePairId: 'P1' },
    {
      id: 'P1',
      type: 'candidate-pair',
      state: 'succeeded',
      nominated: true,
      localCandidateId: 'L1',
      remoteCandidateId: 'R1',
    },
    {
      id: 'P2',
      type: 'candidate-pair',
      state: 'failed',
      localCandidateId: 'L2',
      remoteCandidateId: 'R1',
    },
    {
      id: 'L1',
      type: 'local-candidate',
      candidateType: 'srflx',
      protocol: 'udp',
      address: '203.0.113.77',
      port: 49152,
    },
    {
      id: 'L2',
      type: 'local-candidate',
      candidateType: 'host',
      protocol: 'udp',
      address: '192.168.1.23',
    },
    {
      id: 'R1',
      type: 'remote-candidate',
      candidateType: 'relay',
      protocol: 'udp',
      relayProtocol: 'tcp',
      address: '198.51.100.9',
      port: 61234,
    },
  ]
}

/** Fails if `text` holds any of the test addresses, ports, ufrags or candidate lines. */
export function expectNoSecrets(text: string) {
  for (const secret of SECRETS) expect(text).not.toContain(secret)
  expect(text).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)
}
