import {
  NET_CONFIG,
  candidateInfo,
  iceServerLabel,
  iceServerUrls,
  createDiagnosticsLog,
  describeBrowser,
  formatConnectionReport,
  scrubText,
  type ConnectionDiagnostics,
  type ReportContext,
} from '../../src/net'
import {
  CANDIDATES,
  FakePeerConnection,
  expectNoSecrets,
  selectedPairStats,
} from './diagnosticsHelpers'

const CONTEXT: ReportContext = {
  build: '0.1.0+abc1234',
  protocol: 6,
  browser: 'Chrome 131 on macOS',
  role: 'guest',
  roomCode: 'ABC234',
  phase: 'ended',
  connectError: 'negotiationFailed',
  generatedAt: Date.UTC(2026, 11, 7, 12, 30, 0),
}

/** A log with a clock the test moves, and intervals it can see. */
function makeLog() {
  let time = Date.UTC(2026, 11, 7, 12, 0, 0)
  const intervals = new Set<() => void>()
  const log = createDiagnosticsLog({
    transport: 'peerjs',
    broker: '0.peerjs.com:443/',
    iceServers: ['PeerJS defaults'],
    now: () => time,
    setInterval: (callback) => {
      intervals.add(callback)
      return callback
    },
    clearInterval: (handle) => intervals.delete(handle as () => void),
  })
  return {
    log,
    intervals,
    advance: (ms: number) => {
      time += ms
    },
  }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

function report(diagnostics: ConnectionDiagnostics, context: Partial<ReportContext> = {}) {
  return formatConnectionReport(diagnostics, { ...CONTEXT, ...context })
}

describe('connection diagnostics', () => {
  it('records a successful join: candidates, states, the selected pair, no addresses', async () => {
    const { log, advance, intervals } = makeLog()
    const pc = new FakePeerConnection()
    const attempt = log.startAttempt('connect')
    attempt.event('broker: registering')
    advance(800)
    attempt.brokerOpen()
    attempt.watch(pc)
    expect(intervals.size).toBe(1)
    advance(10)
    pc.negotiate()
    pc.gather(CANDIDATES.host)
    pc.gather(CANDIDATES.hostV6)
    pc.gather(CANDIDATES.srflx)
    pc.gather(CANDIDATES.relay, { relayProtocol: 'udp' })
    pc.gather(CANDIDATES.tcpHost)
    pc.gather(null)
    // The other side's candidates arrive through PeerJS's addIceCandidate, and still get added.
    await pc.addIceCandidate({ candidate: CANDIDATES.remoteSrflx, sdpMid: '0' })
    await pc.addIceCandidate({ candidate: CANDIDATES.relay, sdpMid: '0' })
    expect(pc.added).toHaveLength(2)
    advance(300)
    pc.setState('ice', 'checking')
    advance(700)
    pc.stats = selectedPairStats()
    pc.setState('ice', 'connected')
    pc.setState('connection', 'connected')
    advance(50)
    attempt.open()
    expect(intervals.size).toBe(0)
    await settle()

    const diagnostics = log.snapshot()
    const [a] = diagnostics.attempts
    expect(a).toMatchObject({
      kind: 'connect',
      outcome: 'open',
      stoppedAt: null,
      errorCode: null,
      openedAtMs: 1860,
      iceServers: [
        'stun:stun.l.google.com:19302',
        'turn:eu-0.turn.peerjs.com:3478',
        'turn:us-0.turn.peerjs.com:3478',
      ],
      localCandidates: { 'host/udp': 2, 'host/tcp': 1, 'srflx/udp': 1, 'relay/udp via udp': 1 },
      remoteCandidates: { 'srflx/udp': 1, 'relay/udp': 1 },
      pairs: { succeeded: 1, failed: 1 },
      selectedPair: {
        local: { type: 'srflx', protocol: 'udp', relayProtocol: null },
        remote: { type: 'relay', protocol: 'udp', relayProtocol: 'tcp' },
      },
    })
    expect(a.events.map((e) => e.text)).toEqual([
      'broker: registering',
      'broker: registered',
      'signaling: have-local-offer',
      'gathering: gathering',
      'signaling: stable',
      'gathering: last local candidate',
      'ICE: checking',
      'ICE: connected',
      'connection: connected',
      'data channel: open',
    ])

    const text = report(diagnostics, { phase: 'lobby', connectError: null })
    expect(text).toContain('Build: 0.1.0+abc1234 (protocol 6)')
    expect(text).toContain('Browser: Chrome 131 on macOS')
    expect(text).toContain('Role: guest, room ABC234, lobby')
    expect(text).toContain('Transport: PeerJS (WebRTC), broker 0.peerjs.com:443/')
    expect(text).toContain('Attempt 1 (join, started 2026-12-07T12:00:00Z): opened after 1.86s')
    expect(text).toContain(
      'ICE servers: stun:stun.l.google.com:19302, turn:eu-0.turn.peerjs.com:3478, turn:us-0.turn.peerjs.com:3478'
    )
    expect(text).toContain(
      'Local candidates: 1 host/tcp, 2 host/udp, 1 relay/udp via udp, 1 srflx/udp'
    )
    expect(text).toContain('Remote candidates: 1 relay/udp, 1 srflx/udp')
    expect(text).toContain('Candidate pairs: 1 failed, 1 succeeded')
    expect(text).toContain('Selected pair: srflx/udp -> relay/udp via tcp')
    expect(text).toContain('+1.81s ICE: connected')
    expect(text).not.toContain('Note: no relay')
    // No credentials either.
    expect(text).not.toContain('peerjsp')
    expectNoSecrets(text)
  })

  it('records a failed join: where it stopped, candidate errors, no addresses', async () => {
    const { log, advance, intervals } = makeLog()
    const pc = new FakePeerConnection()
    const attempt = log.startAttempt('connect')
    attempt.brokerOpen()
    attempt.watch(pc)
    pc.negotiate()
    pc.gather(CANDIDATES.host)
    pc.gather(CANDIDATES.srflx)
    // The TURN server can't be reached; the browser's text names the local address.
    for (let i = 0; i < 2; i++) {
      pc.fire('icecandidateerror', {
        errorCode: 701,
        url: 'turn:eu-0.turn.peerjs.com:3478?transport=udp',
        errorText: 'TURN allocate request timed out. (local 192.168.1.23:54321)',
        address: '192.168.1.23',
        port: 54321,
      })
    }
    await pc.addIceCandidate({ candidate: CANDIDATES.remoteSrflx })
    pc.setState('ice', 'checking')
    advance(1000)
    // A stats sample while checking (the interval), then ICE gives up.
    pc.stats = [
      {
        id: 'P1',
        type: 'candidate-pair',
        state: 'in-progress',
        localCandidateId: 'L',
        remoteCandidateId: 'R',
      },
      {
        id: 'P2',
        type: 'candidate-pair',
        state: 'failed',
        localCandidateId: 'L',
        remoteCandidateId: 'R',
      },
    ]
    for (const tick of intervals) tick()
    await settle()
    advance(9000)
    pc.setState('ice', 'failed')
    attempt.fail(
      'negotiationFailed',
      'Negotiation of connection to hue-and-me-ABC234 failed. candidate:1 1 udp 1 10.1.2.3 5 typ host'
    )
    expect(intervals.size).toBe(0)
    await settle()
    // Done watching: the peer connection's listeners are gone.
    expect(pc.listenerCount()).toBe(0)

    const [a] = log.snapshot().attempts
    expect(a).toMatchObject({
      outcome: 'failed',
      stoppedAt: 'ice',
      errorCode: 'negotiationFailed',
      localCandidates: { 'host/udp': 1, 'srflx/udp': 1 },
      remoteCandidates: { 'srflx/udp': 1 },
      candidateErrors: [
        {
          code: 701,
          server: 'turn:eu-0.turn.peerjs.com:3478?transport=udp',
          text: 'TURN allocate request timed out. (local [address])',
          count: 2,
        },
      ],
      selectedPair: null,
    })
    const text = report(log.snapshot())
    expect(text).toContain('Role: guest, room ABC234, ended (negotiationFailed)')
    expect(text).toContain(
      'failed at ICE (negotiationFailed: Negotiation of connection to hue-and-me-ABC234 failed. [candidate])'
    )
    expect(text).toContain('Candidate errors: 701 turn:eu-0.turn.peerjs.com:3478?transport=udp')
    expect(text).toContain('x2')
    expect(text).toContain('Selected pair: none')
    expect(text).toContain('Note: no relay (TURN) candidates here')
    expect(text).toContain('+10.00s ICE: failed')
    expect(text).not.toContain('10.1.2.3')
  })

  it('says which stage a failure or a give-up stopped at', () => {
    const { log } = makeLog()
    // The broker never registered us.
    log.startAttempt('connect').fail('network', 'Lost connection to server.')
    // Registered, but the offer found nobody.
    const unanswered = log.startAttempt('connect')
    unanswered.brokerOpen()
    unanswered.watch(new FakePeerConnection())
    unanswered.fail('peerUnavailable', 'Could not connect to peer hue-and-me-ABC234')
    // ICE connected, but the data channel never opened, and we stopped waiting.
    const pc = new FakePeerConnection()
    const slow = log.startAttempt('connect')
    slow.brokerOpen()
    slow.watch(pc)
    pc.negotiate()
    pc.setState('ice', 'checking')
    slow.cancel('timed out after 20 s')
    const stuck = log.startAttempt('connect')
    const pc2 = new FakePeerConnection()
    stuck.brokerOpen()
    stuck.watch(pc2)
    pc2.negotiate()
    pc2.setState('ice', 'connected')
    stuck.fail('other', 'The connection closed before it opened.')

    const attempts = log.snapshot().attempts
    expect(attempts.map((a) => [a.outcome, a.stoppedAt])).toEqual([
      ['failed', 'broker'],
      ['failed', 'offerAnswer'],
      ['cancelled', 'ice'],
      ['failed', 'dataChannel'],
    ])
    const text = report(log.snapshot())
    expect(text).toContain(
      'Attempt 1 (join, started 2026-12-07T12:00:00Z): failed at broker (network'
    )
    expect(text).toContain('Attempt 2 (join, started 2026-12-07T12:00:00Z): failed at offer/answer')
    expect(text).toContain('given up at ICE (timed out after 20 s)')
    expect(text).toContain(
      'failed at data channel (other: The connection closed before it opened.)'
    )
  })

  it("records a host's incoming connections and broker events", async () => {
    const { log, advance } = makeLog()
    log.brokerEvent('registered')
    advance(5000)
    const pc = new FakePeerConnection()
    const incoming = log.startAttempt('incoming')
    incoming.watch(pc)
    // The answering side: the offer arrives, the answer goes back.
    pc.setState('signaling', 'have-remote-offer')
    pc.setState('signaling', 'stable')
    await pc.addIceCandidate({ candidate: CANDIDATES.srflx })
    pc.stats = selectedPairStats()
    pc.setState('ice', 'connected')
    incoming.open()
    advance(2000)
    incoming.closed()
    log.brokerEvent('lost')
    await settle()

    const text = report(log.snapshot(), { role: 'host', phase: 'lobby', connectError: null })
    expect(text).toContain('Role: host, room ABC234, lobby')
    expect(text).toContain('Broker:\n  +0.00s registered\n  +7.00s lost')
    expect(text).toContain(
      'Attempt 1 (incoming guest, started 2026-12-07T12:00:05Z): opened after 0.00s, closed at 2.00s'
    )
    expect(text).toContain('Remote candidates: 1 srflx/udp')
    expectNoSecrets(text)
  })

  it('says so when nobody has tried yet', () => {
    const { log } = makeLog()
    expect(report(log.snapshot(), { role: 'host' })).toContain('No guest has tried to connect yet.')
    expect(report(log.snapshot())).toContain('No attempts yet.')
  })

  it('keeps only the latest attempts and caps the timeline', () => {
    const { log } = makeLog()
    for (let i = 0; i < NET_CONFIG.diagnosticsMaxAttempts + 3; i++) {
      log.startAttempt('connect').fail('network', `try ${i}`)
    }
    const attempts = log.snapshot().attempts
    expect(attempts).toHaveLength(NET_CONFIG.diagnosticsMaxAttempts)
    expect(attempts[0].note).toBe('try 3')

    const busy = log.startAttempt('connect')
    for (let i = 0; i < NET_CONFIG.diagnosticsMaxEvents + 5; i++) busy.event('tick')
    const last = log.snapshot().attempts.at(-1)
    expect(last?.events).toHaveLength(NET_CONFIG.diagnosticsMaxEvents)
    expect(last?.droppedEvents).toBe(5)
    expect(report(log.snapshot())).toContain('(5 later events left out)')
  })

  it('keeps only known words from candidates, so a hostile one carries nothing in', () => {
    expect(
      candidateInfo({ candidate: 'candidate:1 1 UDP 1 1.2.3.4 5 typ relay', relayProtocol: 'tls' })
    ).toEqual({ type: 'relay', protocol: 'udp', relayProtocol: 'tls' })
    expect(
      candidateInfo({ candidate: 'candidate:1 1 evil<script> 1 1.2.3.4 5 typ 10.0.0.1' })
    ).toEqual({ type: 'unknown', protocol: 'unknown', relayProtocol: null })
    expect(
      candidateInfo({ candidateType: 'prflx', protocol: 'tcp', relayProtocol: 'udp' })
    ).toEqual({ type: 'prflx', protocol: 'tcp', relayProtocol: null })
    expect(candidateInfo(null)).toEqual({
      type: 'unknown',
      protocol: 'unknown',
      relayProtocol: null,
    })
  })

  it('drops usernames and passwords from ICE server URLs, and shows nothing it cannot read', () => {
    expect(iceServerLabel('turn:bob@turn.example.com')).toBe('turn:turn.example.com')
    expect(iceServerLabel('turn:bob:12345@turn.example.com:3478?transport=tcp')).toBe(
      'turn:turn.example.com:3478?transport=tcp'
    )
    expect(iceServerLabel('turns:[2001:db8::1]:5349')).toBe('turns:[2001:db8::1]:5349')
    expect(iceServerLabel('turn:turn.example.com:3478?transport=udp&secret=abc')).toBe(
      '(unreadable url)'
    )
    expect(iceServerLabel('turn:turn.example.com/path?user=bob')).toBe('(unreadable url)')
    expect(iceServerLabel('https://bob:pw@example.com')).toBe('(unreadable url)')
    // Entries without URLs are skipped.
    expect(
      iceServerUrls([
        { urls: '' },
        { urls: 'stun:stun.example.com' },
        {} as RTCIceServer,
        { urls: ['turn:u:p@relay.example.com:443?transport=tcp'], username: 'u', credential: 'p' },
      ])
    ).toEqual(['stun:stun.example.com', 'turn:relay.example.com:443?transport=tcp'])
  })

  it('scrubs ICE credentials in their SDP and other forms', () => {
    const scrubbed = scrubText(
      'a=ice-ufrag:Xyz9\na=ice-pwd:SecretPwd123\nufrag=AbCd pwd: QwErTy ice-ufrag:MnOp ufrag Zz99'
    )
    for (const secret of ['Xyz9', 'SecretPwd123', 'AbCd', 'QwErTy', 'MnOp', 'Zz99']) {
      expect(scrubbed).not.toContain(secret)
    }
    expect(scrubText('c=IN IP4 203.0.113.7')).toBe('[sdp]')
    expect(scrubText('a=fingerprint:sha-256 AB:CD:EF')).toBe('[sdp]')
  })

  it('scrubs ports and zones next to addresses, and any .local name', () => {
    const scrubbed = scrubText(
      'from 192.168.1.23:5678 to [2001:db8::42]:61234 via fe80::1%en0 and [fe80::2%eth0] on ' +
        'my-laptop.local or 6f1e2d3c-aaaa-bbbb-cccc-1234567890ab.local'
    )
    expect(scrubbed).toBe(
      'from [address] to [address] via [address] and [address] on [address] or [address]'
    )
    for (const part of ['5678', '61234', 'en0', 'eth0', 'my-laptop']) {
      expect(scrubbed).not.toContain(part)
    }
  })

  it('never breaks a connection it cannot watch', async () => {
    const { log } = makeLog()
    const attempt = log.startAttempt('incoming')
    // No addEventListener, no addIceCandidate, a getStats that throws.
    const odd = {
      iceConnectionState: 'new',
      iceGatheringState: 'new',
      signalingState: 'stable',
      getStats: () => Promise.reject(new Error('closed')),
    }
    expect(() => attempt.watch(odd as never)).not.toThrow()
    attempt.open()
    await settle()
    expect(log.snapshot().attempts[0].outcome).toBe('open')
    expect(log.snapshot().attempts[0].events.map((e) => e.text)).toContain(
      'diagnostics: could not watch this connection'
    )
    // A frozen connection (defineProperty throws) is just as harmless.
    const frozen = Object.freeze(new FakePeerConnection())
    const second = log.startAttempt('connect')
    expect(() => second.watch(frozen)).not.toThrow()
    second.fail('other', 'x')
  })

  it('stops sampling stats after the connect timeout, and when an attempt is forgotten', () => {
    const { log, intervals } = makeLog()
    const attempt = log.startAttempt('connect')
    attempt.brokerOpen()
    attempt.watch(new FakePeerConnection())
    expect(intervals.size).toBe(1)
    const ticks = NET_CONFIG.connectTimeoutMs / NET_CONFIG.diagnosticsStatsIntervalMs
    for (let i = 0; i < ticks; i++) for (const tick of [...intervals]) tick()
    expect(intervals.size).toBe(0)

    const pc = new FakePeerConnection()
    log.startAttempt('connect').watch(pc)
    expect(intervals.size).toBe(1)
    for (let i = 0; i < NET_CONFIG.diagnosticsMaxAttempts; i++) log.startAttempt('connect')
    expect(intervals.size).toBe(0)
    expect(pc.listenerCount()).toBe(0)
  })

  it('scrubs addresses, candidate lines and ufrags from free text', () => {
    const scrubbed = scrubText(
      'Failed 192.168.1.23 and 2001:db8::42 and fe80::1 via ' +
        '6f1e2d3c-aaaa-bbbb-cccc-1234567890ab.local ufrag secretUfrag at 12:01:02'
    )
    expect(scrubbed).toBe(
      'Failed [address] and [address] and [address] via [address] ufrag [hidden] at 12:01:02'
    )
    expect(scrubText('a=candidate:1 1 udp 1 1.2.3.4 5 typ host')).toBe('[candidate]')
    expect(scrubText('x'.repeat(1000))).toHaveLength(NET_CONFIG.diagnosticsMaxTextChars)
  })

  it('describes the browser by name, major version and OS only', () => {
    expect(
      describeBrowser(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.86 Safari/537.36'
      )
    ).toBe('Chrome 131 on macOS')
    expect(
      describeBrowser(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0'
      )
    ).toBe('Firefox 133 on Windows')
    expect(
      describeBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
      )
    ).toBe('Safari 18 on iOS')
    expect(
      describeBrowser(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'
      )
    ).toBe('Edge 131 on Windows')
    expect(describeBrowser('')).toBe('unknown browser')
  })
})
