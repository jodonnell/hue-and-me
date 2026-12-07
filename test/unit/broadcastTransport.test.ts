import {
  NET_CONFIG,
  createBroadcastTransport,
  decodeEnvelope,
  type Connection,
  type Transport,
} from '../../src/net'
import { createMemoryBroadcast } from './memoryBroadcastChannel'
import { manualTimers } from './netHelpers'
import { describeTransportContract } from './transportContract'

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

/** Tabs sharing one in-memory channel, with timers the test drives. */
function tabs() {
  const memory = createMemoryBroadcast()
  const clock = manualTimers()
  let nextId = 0
  const hides: (() => void)[][] = []
  const tab = () => {
    const ownHides: (() => void)[] = []
    hides.push(ownHides)
    const transport = createBroadcastTransport({
      createChannel: memory.channel,
      timers: clock.timers,
      randomId: () => `r${++nextId}`,
      onPageHide: (listener) => {
        ownHides.push(listener)
        return () => {}
      },
    })
    return { transport, hide: () => ownHides.forEach((listener) => listener()) }
  }
  return {
    memory,
    clock,
    tab,
    transport: (): Transport => tab().transport,
    /** Delivers posts; when none are left, runs the next timer; until neither is left. */
    async flush() {
      for (let guard = 0; guard < 10000; guard++) {
        await settle()
        if (memory.deliver() > 0) continue
        await settle()
        if (memory.pending() > 0) continue
        if (!clock.runNext()) return
      }
      throw new Error('The tabs never went quiet.')
    },
  }
}

describeTransportContract('BroadcastChannel transport', tabs)

describe('BroadcastChannel transport', () => {
  async function linked() {
    const t = tabs()
    const hostTab = t.tab()
    const guestTab = t.tab()
    const listening = hostTab.transport.listen('hue-and-me-SEATAB')
    await t.flush()
    const listener = await listening
    const accepted: Connection[] = []
    listener.onConnection((connection) => accepted.push(connection))
    const pending = guestTab.transport.connect('hue-and-me-SEATAB')
    await t.flush()
    const guest = await pending
    return { ...t, hostTab, guestTab, listener, guest, host: accepted[0] }
  }

  it('waits for other tabs to object before it listens', async () => {
    const t = tabs()
    let listening = false
    void t
      .transport()
      .listen('x')
      .then(() => (listening = true))
    await settle()
    t.memory.deliver()
    await settle()
    expect(listening).toBe(false)
    t.clock.advance(NET_CONFIG.broadcastListenProbeMs)
    await settle()
    expect(listening).toBe(true)
  })

  it('lets exactly one of two tabs listen when they probe one id at once', async () => {
    for (let round = 0; round < 4; round++) {
      const t = tabs()
      // Skip some ids so the nonces compare differently each round.
      for (let i = 0; i < round * 3; i++) t.tab()
      const outcomes: string[] = []
      const listens = [t.tab(), t.tab(), t.tab()].map((tab) =>
        tab.transport.listen('seat').then(
          () => 'listening',
          (error: { code: string }) => error.code
        )
      )
      await t.flush()
      for (const outcome of await Promise.all(listens)) outcomes.push(outcome)
      expect(outcomes.sort()).toEqual(['idTaken', 'idTaken', 'listening'])
    }
  })

  it('disposes: says goodbye, closes the channel and stops listening for the page going away', async () => {
    const t = await linked()
    const reasons: string[] = []
    t.guest.onClose((reason) => reasons.push(reason))
    const transport = t.hostTab.transport as ReturnType<typeof createBroadcastTransport>
    transport.dispose()
    transport.dispose()
    await t.flush()
    expect(reasons).toEqual(['remote'])
    await expect(transport.listen('again')).rejects.toMatchObject({ code: 'other' })
    // The id is free for another tab.
    const again = t.tab().transport.listen('hue-and-me-SEATAB')
    await t.flush()
    await expect(again).resolves.toMatchObject({ id: 'hue-and-me-SEATAB' })
  })

  it('fails pending listens and connects when disposed', async () => {
    const t = tabs()
    const transport = createBroadcastTransport({
      createChannel: t.memory.channel,
      timers: t.clock.timers,
      onPageHide: () => () => {},
    })
    const listening = transport.listen('x')
    const connecting = transport.connect('y')
    transport.dispose()
    await expect(listening).rejects.toMatchObject({ code: 'other' })
    await expect(connecting).rejects.toMatchObject({ code: 'other' })
    expect(t.clock.pending()).toBe(0)
  })

  it('refuses a second listen on one id in the same tab', async () => {
    const t = tabs()
    const transport = t.transport()
    const first = transport.listen('x')
    await expect(transport.listen('x')).rejects.toMatchObject({ code: 'idTaken' })
    await t.flush()
    await expect(first).resolves.toMatchObject({ id: 'x' })
  })

  it('records its connects and incoming connections for the connection report', async () => {
    const { hostTab, guestTab, guest, flush } = await linked()
    expect(guestTab.transport.diagnostics?.()).toMatchObject({
      transport: 'tabs',
      broker: null,
      attempts: [{ kind: 'connect', outcome: 'open', localCandidates: {} }],
    })
    expect(hostTab.transport.diagnostics?.()).toMatchObject({
      transport: 'tabs',
      brokerEvents: [{ text: 'listening' }],
      attempts: [{ kind: 'incoming', outcome: 'open' }],
    })
    guest.close()
    await flush()
    expect(hostTab.transport.diagnostics?.().attempts[0].closedAtMs).not.toBeNull()
    expect(guestTab.transport.diagnostics?.().attempts[0].closedAtMs).not.toBeNull()
    const failing = guestTab.transport.connect('hue-and-me-NOBODY')
    const failed = expect(failing).rejects.toMatchObject({ code: 'peerUnavailable' })
    await flush()
    await failed
    expect(guestTab.transport.diagnostics?.().attempts[1]).toMatchObject({
      outcome: 'failed',
      stoppedAt: 'offerAnswer',
      errorCode: 'peerUnavailable',
    })
  })

  it('has nothing buffered', async () => {
    const { guest, host } = await linked()
    guest.send('x'.repeat(1000))
    expect(guest.bufferedAmount).toBe(0)
    expect(host.bufferedAmount).toBe(0)
  })

  it('ignores posts that are not addressed envelopes for this connection', async () => {
    const t = await linked()
    const heard: unknown[] = []
    t.host.onMessage((data) => heard.push(data))
    const name = NET_CONFIG.broadcastChannelName
    // Junk, and data for the right connection claiming to be from someone else.
    t.memory.inject(name, 'hello')
    t.memory.inject(name, null)
    t.memory.inject(name, { tag: 'other', kind: 'data' })
    // Ids come from the counter: r1 is the listen probe's nonce, then the guest's endpoint id
    // (r2) and its connection id (r3).
    const conn = 'r3'
    t.memory.inject(name, {
      tag: 'hue-and-me/tabs/1',
      kind: 'data',
      to: 'hue-and-me-SEATAB',
      from: 'tab-intruder',
      conn,
      data: 'forged',
    })
    t.memory.inject(name, {
      tag: 'hue-and-me/tabs/1',
      kind: 'close',
      to: 'hue-and-me-SEATAB',
      from: 'tab-intruder',
      conn,
    })
    // The real guest's message still arrives, and the connection is still open.
    t.guest.send('real')
    await t.flush()
    expect(heard).toEqual(['real'])
    expect(t.host.open).toBe(true)
    expect(t.host.remoteId).toBe('tab-r2')
  })

  it('drops messages over the size cap unread', async () => {
    const t = await linked()
    const heard: unknown[] = []
    t.host.onMessage((data) => heard.push(typeof data === 'string' ? data.length : data))
    t.guest.send('x'.repeat(NET_CONFIG.maxMessageChars + 1))
    t.guest.send('x'.repeat(NET_CONFIG.maxMessageChars))
    await t.flush()
    expect(heard).toEqual([NET_CONFIG.maxMessageChars])
  })

  it('passes non-string data on as untrusted data', async () => {
    const t = await linked()
    const heard: unknown[] = []
    t.host.onMessage((data) => heard.push(data))
    t.memory.inject(NET_CONFIG.broadcastChannelName, {
      tag: 'hue-and-me/tabs/1',
      kind: 'data',
      to: 'hue-and-me-SEATAB',
      from: 'tab-r2',
      conn: 'r3',
      data: { t: 'hello' },
    })
    await t.flush()
    expect(heard).toEqual([{ t: 'hello' }])
  })

  it('closes its connections and listeners when the page goes away', async () => {
    const t = await linked()
    const reasons: string[] = []
    t.guest.onClose((reason) => reasons.push(reason))
    t.hostTab.hide()
    await t.flush()
    expect(reasons).toEqual(['remote'])
    expect(t.host.open).toBe(false)
    // The id is free for the reloaded tab.
    const again = t.tab().transport.listen('hue-and-me-SEATAB')
    await t.flush()
    await expect(again).resolves.toMatchObject({ id: 'hue-and-me-SEATAB' })
  })

  it('tells the guest side when the guest tab goes away', async () => {
    const t = await linked()
    const reasons: string[] = []
    t.host.onClose((reason) => reasons.push(reason))
    t.guestTab.hide()
    await t.flush()
    expect(reasons).toEqual(['remote'])
  })

  it('closes a connection accepted after the guest gave up', async () => {
    const t = tabs()
    const hostTab = t.tab()
    const listening = hostTab.transport.listen('h')
    await t.flush()
    const listener = await listening
    const accepted: Connection[] = []
    listener.onConnection((connection) => accepted.push(connection))
    const pending = t.tab().transport.connect('h')
    const refused = expect(pending).rejects.toMatchObject({ code: 'peerUnavailable' })
    // The guest's timeout runs before any post is delivered.
    await settle()
    t.clock.advance(NET_CONFIG.broadcastConnectTimeoutMs)
    await refused
    await t.flush()
    expect(accepted).toHaveLength(1)
    expect(accepted[0].open).toBe(false)
  })

  it('reports an unsupported browser', async () => {
    const transport = createBroadcastTransport({
      createChannel: () => {
        throw new Error('no BroadcastChannel')
      },
    })
    await expect(transport.listen('x')).rejects.toMatchObject({ code: 'unsupported' })
  })

  it('reads only well-formed envelopes', () => {
    const tag = 'hue-and-me/tabs/1'
    expect(decodeEnvelope({ tag, kind: 'probe', id: 'x', nonce: 'n' })).toEqual({
      kind: 'probe',
      id: 'x',
      nonce: 'n',
    })
    expect(decodeEnvelope({ tag, kind: 'taken', id: 'x' })).toBeNull()
    expect(decodeEnvelope({ tag, kind: 'probe', id: '', nonce: 'n' })).toBeNull()
    expect(decodeEnvelope({ tag, kind: 'probe', id: 'x'.repeat(1000) })).toBeNull()
    expect(decodeEnvelope({ tag, kind: 'open', to: 'a', from: 'b' })).toBeNull()
    expect(decodeEnvelope({ tag, kind: 'open', to: 'a', from: 'b', conn: 'c', extra: 1 })).toEqual({
      kind: 'open',
      to: 'a',
      from: 'b',
      conn: 'c',
    })
    expect(decodeEnvelope({ tag, kind: 'nope', id: 'x' })).toBeNull()
    expect(decodeEnvelope({ kind: 'probe', id: 'x' })).toBeNull()
    expect(decodeEnvelope('probe')).toBeNull()
  })
})
