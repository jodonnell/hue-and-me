// @vitest-environment node
import { DEFAULT_PEER_OPTIONS, createPeerTransport, formatConnectionReport } from '../../src/net'
import {
  CANDIDATES,
  FakePeerConnection,
  expectNoSecrets,
  selectedPairStats,
} from './diagnosticsHelpers'

/*
 * The PeerJS transport's diagnostics, with PeerJS replaced by a stand-in whose data connections
 * carry a fake RTCPeerConnection (as PeerJS's `dc.peerConnection`).
 */

const fake = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void
  class Emitter {
    private handlers = new Map<string, Set<Handler>>()
    on(event: string, handler: Handler) {
      if (!this.handlers.has(event)) this.handlers.set(event, new Set())
      this.handlers.get(event)?.add(handler)
      return this
    }
    once(event: string, handler: Handler) {
      const wrapped: Handler = (...args) => {
        this.off(event, wrapped)
        handler(...args)
      }
      return this.on(event, wrapped)
    }
    off(event: string, handler: Handler) {
      this.handlers.get(event)?.delete(handler)
      return this
    }
    emit(event: string, ...args: unknown[]) {
      for (const handler of [...(this.handlers.get(event) ?? [])]) handler(...args)
    }
  }
  const state = { makePc: (): unknown => null, peers: [] as FakePeer[] }
  class FakeDataConnection extends Emitter {
    peerConnection = state.makePc()
    dataChannel = { bufferedAmount: 0 }
    readonly peer: string
    readonly serialization: string
    readonly reliable: boolean
    constructor(peer: string, options: { serialization?: string; reliable?: boolean }) {
      super()
      this.peer = peer
      this.serialization = options.serialization ?? 'default'
      this.reliable = !!options.reliable
    }
    send() {}
    close() {
      this.emit('close')
    }
  }
  class FakePeer extends Emitter {
    destroyed = false
    disconnected = false
    readonly connections: FakeDataConnection[] = []
    constructor() {
      super()
      state.peers.push(this)
    }
    connect(id: string, options: { serialization?: string; reliable?: boolean }) {
      const dc = new FakeDataConnection(id, options)
      this.connections.push(dc)
      return dc
    }
    destroy() {
      this.destroyed = true
    }
    reconnect() {}
  }
  return { state, FakePeer, FakeDataConnection }
})

vi.mock('peerjs', () => ({ Peer: fake.FakePeer }))

function peerError(type: string, message: string) {
  return Object.assign(new Error(message), { type })
}

async function nextPeer(count: number) {
  await vi.waitFor(() => expect(fake.state.peers).toHaveLength(count))
  return fake.state.peers[count - 1]
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

const context = {
  build: 'dev',
  protocol: 6,
  browser: 'Chrome 131 on macOS',
  roomCode: 'ABC234',
  connectError: null,
  generatedAt: 0,
}

describe('PeerJS transport diagnostics', () => {
  beforeEach(() => {
    fake.state.peers.length = 0
    fake.state.makePc = () => new FakePeerConnection()
  })

  it('records a join that opens', async () => {
    const transport = createPeerTransport(DEFAULT_PEER_OPTIONS)
    const pending = transport.connect('hue-and-me-ABC234')
    const peer = await nextPeer(1)
    peer.emit('open', 'guest-id')
    await settle()
    const dc = peer.connections[0]
    expect(dc).toMatchObject({ serialization: 'raw', reliable: true })
    const pc = dc.peerConnection as FakePeerConnection
    pc.negotiate()
    pc.gather(CANDIDATES.host)
    pc.gather(CANDIDATES.srflx)
    await pc.addIceCandidate({ candidate: CANDIDATES.remoteSrflx })
    pc.setState('ice', 'checking')
    pc.stats = selectedPairStats()
    pc.setState('ice', 'connected')
    dc.emit('open')
    const connection = await pending
    await settle()

    const diagnostics = transport.diagnostics?.()
    expect(diagnostics).toMatchObject({
      transport: 'peerjs',
      broker: '0.peerjs.com:443/',
      iceServers: ['PeerJS defaults'],
    })
    expect(diagnostics?.attempts).toHaveLength(1)
    expect(diagnostics?.attempts[0]).toMatchObject({
      kind: 'connect',
      outcome: 'open',
      localCandidates: { 'host/udp': 1, 'srflx/udp': 1 },
      remoteCandidates: { 'srflx/udp': 1 },
      selectedPair: { local: { type: 'srflx' }, remote: { type: 'relay' } },
    })
    const text = formatConnectionReport(diagnostics!, { ...context, role: 'guest', phase: 'lobby' })
    expect(text).toContain('opened after')
    expect(text).toContain('Selected pair: srflx/udp -> relay/udp via tcp')
    expectNoSecrets(text)

    // The link closing later shows too.
    dc.emit('close')
    expect(connection.open).toBe(false)
    expect(transport.diagnostics?.().attempts[0].closedAtMs).not.toBeNull()
  })

  it('records a join that fails in ICE', async () => {
    const transport = createPeerTransport(DEFAULT_PEER_OPTIONS)
    const pending = transport.connect('hue-and-me-ABC234')
    const failed = expect(pending).rejects.toMatchObject({ code: 'negotiationFailed' })
    const peer = await nextPeer(1)
    peer.emit('open', 'guest-id')
    await settle()
    const dc = peer.connections[0]
    const pc = dc.peerConnection as FakePeerConnection
    pc.negotiate()
    pc.gather(CANDIDATES.host)
    pc.fire('icecandidateerror', {
      errorCode: 701,
      url: 'turn:us-0.turn.peerjs.com:3478',
      errorText: 'STUN host lookup received error.',
      address: '192.168.1.23',
      port: 54321,
    })
    pc.setState('ice', 'checking')
    pc.setState('ice', 'failed')
    dc.emit(
      'error',
      peerError('negotiation-failed', 'Negotiation of connection to hue-and-me-ABC234 failed.')
    )
    await failed
    expect(peer.destroyed).toBe(true)
    await settle()

    const [attempt] = transport.diagnostics?.().attempts ?? []
    expect(attempt).toMatchObject({
      outcome: 'failed',
      stoppedAt: 'ice',
      errorCode: 'negotiationFailed',
      remoteCandidates: {},
      candidateErrors: [{ code: 701, server: 'turn:us-0.turn.peerjs.com:3478', count: 1 }],
    })
    const text = formatConnectionReport(transport.diagnostics!(), {
      ...context,
      role: 'guest',
      phase: 'ended',
      connectError: 'negotiationFailed',
    })
    expect(text).toContain('failed at ICE (negotiationFailed')
    expect(text).toContain('Remote candidates: none')
    expectNoSecrets(text)
  })

  it('records why a join was given up (a timeout) and a broker that never answered', async () => {
    const transport = createPeerTransport(DEFAULT_PEER_OPTIONS)
    const abort = new AbortController()
    const pending = transport.connect('hue-and-me-ABC234', { signal: abort.signal })
    const cancelled = expect(pending).rejects.toMatchObject({ code: 'other' })
    const peer = await nextPeer(1)
    peer.emit('open', 'guest-id')
    await settle()
    const pc = peer.connections[0].peerConnection as FakePeerConnection
    pc.negotiate()
    pc.setState('ice', 'checking')
    abort.abort('timed out after 20 s')
    await cancelled

    const second = transport.connect('hue-and-me-ABC234')
    const unreachable = expect(second).rejects.toMatchObject({ code: 'network' })
    const peer2 = await nextPeer(2)
    peer2.emit('error', peerError('server-error', 'Could not get an ID from the server.'))
    await unreachable

    const attempts = transport.diagnostics?.().attempts ?? []
    expect(attempts.map((a) => [a.outcome, a.stoppedAt, a.note])).toEqual([
      ['cancelled', 'ice', 'timed out after 20 s'],
      ['failed', 'broker', 'Could not get an ID from the server.'],
    ])
  })

  it('accepts and refuses connections as usual when the peer connection cannot be watched', async () => {
    // A peer connection with none of the methods diagnostics use.
    fake.state.makePc = () => ({})
    const transport = createPeerTransport(DEFAULT_PEER_OPTIONS)
    const listening = transport.listen('hue-and-me-ABC234')
    const peer = await nextPeer(1)
    peer.emit('open', 'hue-and-me-ABC234')
    const listener = await listening
    const accepted = vi.fn()
    listener.onConnection(accepted)
    const refused = new fake.FakeDataConnection('guest-1', { reliable: true })
    const closeRefused = vi.spyOn(refused, 'close')
    peer.emit('connection', refused)
    expect(closeRefused).toHaveBeenCalled()
    const good = new fake.FakeDataConnection('guest-2', { serialization: 'raw', reliable: true })
    peer.emit('connection', good)
    good.emit('open')
    expect(accepted).toHaveBeenCalledTimes(1)
    listener.close()
  })

  it('records pending incoming connections as cancelled when the room closes', async () => {
    const transport = createPeerTransport(DEFAULT_PEER_OPTIONS)
    const listening = transport.listen('hue-and-me-ABC234')
    const peer = await nextPeer(1)
    peer.emit('open', 'hue-and-me-ABC234')
    const listener = await listening
    peer.emit(
      'connection',
      new fake.FakeDataConnection('g', { serialization: 'raw', reliable: true })
    )
    listener.close()
    expect(transport.diagnostics?.().attempts[0]).toMatchObject({
      outcome: 'cancelled',
      note: 'room closed',
    })
  })

  it('fails the attempt and lets go of the peer when connecting throws', async () => {
    const transport = createPeerTransport(DEFAULT_PEER_OPTIONS)
    const pending = transport.connect('hue-and-me-ABC234')
    const failed = expect(pending).rejects.toMatchObject({ code: 'network' })
    const peer = await nextPeer(1)
    peer.connect = () => {
      throw new Error('boom')
    }
    peer.emit('open', 'guest-id')
    await failed
    expect(peer.destroyed).toBe(true)
    expect(transport.diagnostics?.().attempts[0]).toMatchObject({
      outcome: 'failed',
      stoppedAt: 'offerAnswer',
    })
  })

  it("records the host's broker link and its incoming connections", async () => {
    const transport = createPeerTransport(DEFAULT_PEER_OPTIONS)
    const listening = transport.listen('hue-and-me-ABC234')
    const peer = await nextPeer(1)
    peer.emit('open', 'hue-and-me-ABC234')
    const listener = await listening
    const accepted = vi.fn()
    listener.onConnection(accepted)

    // A guest whose ICE fails...
    const lost = new fake.FakeDataConnection('guest-1', { serialization: 'raw', reliable: true })
    peer.emit('connection', lost)
    const lostPc = lost.peerConnection as FakePeerConnection
    lostPc.setState('signaling', 'have-remote-offer')
    lostPc.setState('signaling', 'stable')
    lostPc.setState('ice', 'failed')
    lost.emit(
      'error',
      peerError('negotiation-failed', 'Negotiation of connection to guest-1 failed.')
    )
    // ...a channel of the wrong kind, refused...
    peer.emit('connection', new fake.FakeDataConnection('guest-2', { reliable: true }))
    // ...and one that opens.
    const good = new fake.FakeDataConnection('guest-3', { serialization: 'raw', reliable: true })
    peer.emit('connection', good)
    const goodPc = good.peerConnection as FakePeerConnection
    goodPc.setState('signaling', 'have-remote-offer')
    goodPc.setState('signaling', 'stable')
    await goodPc.addIceCandidate({ candidate: CANDIDATES.relay })
    goodPc.setState('ice', 'connected')
    good.emit('open')
    expect(accepted).toHaveBeenCalledTimes(1)
    peer.disconnected = true
    peer.emit('disconnected')
    await settle()

    const diagnostics = transport.diagnostics!()
    expect(diagnostics.brokerEvents.map((e) => e.text)).toEqual([
      'registering the room',
      'registered',
      'lost',
    ])
    expect(diagnostics.attempts.map((a) => [a.kind, a.outcome, a.stoppedAt])).toEqual([
      ['incoming', 'failed', 'ice'],
      ['incoming', 'cancelled', 'offerAnswer'],
      ['incoming', 'open', null],
    ])
    expect(diagnostics.attempts[1].note).toBe('refused: not a reliable raw channel')
    expect(diagnostics.attempts[2].remoteCandidates).toEqual({ 'relay/udp': 1 })
    const text = formatConnectionReport(diagnostics, { ...context, role: 'host', phase: 'lobby' })
    expect(text).toContain('Attempt 1 (incoming guest')
    expectNoSecrets(text)
    listener.close()
  })
})
