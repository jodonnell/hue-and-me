import { TransportError, type Connection, type Transport } from '../../src/net'

/** A network of transports for the shared tests: one `transport()` per simulated browser/tab. */
export interface TransportHarness {
  transport(): Transport
  /** Delivers everything waiting, and lets every pending timeout run, until it's quiet. */
  flush(): Promise<void>
}

/**
 * Behaviour every `Transport` shares (the in-memory fake and the `BroadcastChannel` one): the
 * session layer relies on it whichever transport it is given.
 */
export function describeTransportContract(name: string, makeHarness: () => TransportHarness) {
  describe(`${name}: transport contract`, () => {
    async function link(h: TransportHarness, id = 'host') {
      const listening = h.transport().listen(id)
      await h.flush()
      const listener = await listening
      const accepted: Connection[] = []
      listener.onConnection((connection) => accepted.push(connection))
      const pending = h.transport().connect(id)
      await h.flush()
      const guest = await pending
      return { listener, guest, host: accepted[0], accepted }
    }

    it('connects two peers and delivers messages both ways in order, only on flush', async () => {
      const h = makeHarness()
      const { guest, host, accepted } = await link(h)
      expect(accepted).toHaveLength(1)
      expect(guest.open).toBe(true)
      expect(host.open).toBe(true)
      const hostReceived: unknown[] = []
      const guestReceived: unknown[] = []
      host.onMessage((data) => hostReceived.push(data))
      guest.onMessage((data) => guestReceived.push(data))
      guest.send('one')
      guest.send('two')
      host.send('back')
      expect(hostReceived).toEqual([])
      await h.flush()
      expect(hostReceived).toEqual(['one', 'two'])
      expect(guestReceived).toEqual(['back'])
    })

    it('refuses a taken id and an absent peer', async () => {
      const h = makeHarness()
      const first = h.transport().listen('host')
      await h.flush()
      await first
      const second = h.transport().listen('host')
      const taken = expect(second).rejects.toMatchObject({ code: 'idTaken' })
      await h.flush()
      await taken
      const pending = h.transport().connect('nobody')
      const absent = expect(pending).rejects.toMatchObject({ code: 'peerUnavailable' })
      await h.flush()
      await absent
      await expect(pending).rejects.toBeInstanceOf(TransportError)
    })

    it('gives up connecting when the signal is aborted', async () => {
      const h = makeHarness()
      const listening = h.transport().listen('host')
      await h.flush()
      await listening
      const abort = new AbortController()
      abort.abort()
      const pending = h.transport().connect('host', { signal: abort.signal })
      const refused = expect(pending).rejects.toBeInstanceOf(TransportError)
      await h.flush()
      await refused
    })

    it('reports closes to both sides, after messages already sent', async () => {
      const h = makeHarness()
      const { guest, host } = await link(h)
      const events: string[] = []
      host.onMessage((data) => events.push(`message ${String(data)}`))
      host.onClose((reason) => events.push(`host closed (${reason})`))
      guest.onClose((reason) => events.push(`guest closed (${reason})`))
      guest.send('bye')
      guest.close()
      guest.send('ignored')
      guest.close()
      await h.flush()
      expect(events).toEqual(['guest closed (local)', 'message bye', 'host closed (remote)'])
      expect(host.open).toBe(false)
    })

    it('closes accepted connections when the listener closes, and frees the id', async () => {
      const h = makeHarness()
      const { listener, guest } = await link(h)
      const reasons: string[] = []
      guest.onClose((reason) => reasons.push(reason))
      listener.close()
      listener.close()
      await h.flush()
      expect(guest.open).toBe(false)
      expect(reasons).toEqual(['remote'])
      const again = h.transport().listen('host')
      await h.flush()
      await expect(again).resolves.toMatchObject({ id: 'host' })
    })

    it('only links the pair that connected', async () => {
      const h = makeHarness()
      const a = await link(h, 'room-a')
      const b = await link(h, 'room-b')
      const heard: string[] = []
      a.host.onMessage((data) => heard.push(`a:${String(data)}`))
      b.host.onMessage((data) => heard.push(`b:${String(data)}`))
      a.guest.onMessage((data) => heard.push(`guest a:${String(data)}`))
      b.guest.send('to b')
      b.host.send('back to b')
      await h.flush()
      expect(heard).toEqual(['b:to b'])
      expect(a.accepted).toHaveLength(1)
      expect(b.accepted).toHaveLength(1)
    })
  })
}
