import { createFakeNetwork } from '../../src/net/fakeTransport'
import { TransportError } from '../../src/net/transport'

describe('fake network', () => {
  it('connects two peers and delivers messages in order, only on flush', async () => {
    const network = createFakeNetwork()
    const listener = await network.transport().listen('host')
    const hostReceived: unknown[] = []
    listener.onConnection((connection) => connection.onMessage((data) => hostReceived.push(data)))
    const pending = network.transport().connect('host')
    await network.flush()
    const guest = await pending
    guest.send('one')
    guest.send('two')
    expect(hostReceived).toEqual([])
    await network.flush()
    expect(hostReceived).toEqual(['one', 'two'])
  })

  it('refuses a taken id and an absent peer', async () => {
    const network = createFakeNetwork()
    await network.transport().listen('host')
    await expect(network.transport().listen('host')).rejects.toMatchObject({ code: 'idTaken' })
    const pending = network.transport().connect('nobody')
    await network.flush()
    await expect(pending).rejects.toBeInstanceOf(TransportError)
    await expect(pending).rejects.toMatchObject({ code: 'peerUnavailable' })
  })

  it('reports closes to both sides, after messages already sent', async () => {
    const network = createFakeNetwork()
    const listener = await network.transport().listen('host')
    const events: string[] = []
    listener.onConnection((connection) => {
      connection.onMessage((data) => events.push(`message ${String(data)}`))
      connection.onClose((reason) => events.push(`host closed (${reason})`))
    })
    const pending = network.transport().connect('host')
    await network.flush()
    const guest = await pending
    guest.onClose((reason) => events.push(`guest closed (${reason})`))
    guest.send('bye')
    guest.close()
    guest.send('ignored')
    await network.flush()
    expect(events).toEqual(['guest closed (local)', 'message bye', 'host closed (remote)'])
  })

  it('closes accepted connections when the listener closes, and frees the id', async () => {
    const network = createFakeNetwork()
    const listener = await network.transport().listen('host')
    const pending = network.transport().connect('host')
    await network.flush()
    const guest = await pending
    listener.close()
    await network.flush()
    expect(guest.open).toBe(false)
    expect(network.listeningIds()).toEqual([])
  })

  it('rethrows errors thrown by listeners on flush', async () => {
    const network = createFakeNetwork()
    const listener = await network.transport().listen('host')
    listener.onConnection(() => {
      throw new Error('boom')
    })
    void network.transport().connect('host')
    await expect(network.flush()).rejects.toThrow('boom')
  })
})

describe('fake network with time', () => {
  async function linked(
    conditions: Parameters<ReturnType<typeof createFakeNetwork>['setConditions']>[0]
  ) {
    let time = 0
    const network = createFakeNetwork({ now: () => time })
    const listener = await network.transport().listen('host')
    const received: [number, unknown][] = []
    listener.onConnection((connection) =>
      connection.onMessage((data) => received.push([time, data]))
    )
    const pending = network.transport().connect('host')
    await network.flush()
    const guest = await pending
    network.setConditions(conditions)
    return {
      network,
      guest,
      received,
      async at(ms: number) {
        time = ms
        await network.flush()
      },
    }
  }

  it('delays messages by the latency and keeps them in order despite jitter', async () => {
    const link = await linked({ latencyMs: 100, jitterMs: 80, seed: 1 })
    for (let i = 0; i < 20; i++) link.guest.send(`m${i}`)
    await link.at(99)
    expect(link.received).toEqual([])
    await link.at(1000)
    expect(link.received.map(([, data]) => data)).toEqual(
      Array.from({ length: 20 }, (_, i) => `m${i}`)
    )
  })

  it('counts what is still leaving a slow link in bufferedAmount', async () => {
    const link = await linked({ charsPerMs: 10 })
    link.guest.send('x'.repeat(100))
    link.guest.send('y'.repeat(100))
    expect(link.guest.bufferedAmount).toBe(200)
    await link.at(10)
    expect(link.guest.bufferedAmount).toBe(100)
    expect(link.received).toHaveLength(1)
    await link.at(20)
    expect(link.guest.bufferedAmount).toBe(0)
    expect(link.received.map(([t]) => t)).toEqual([10, 20])
  })

  it('holds deliveries during a stall and lets them through in one burst', async () => {
    const link = await linked({ latencyMs: 10 })
    link.guest.send('before')
    link.network.stall(500)
    await link.at(100)
    link.guest.send('during')
    await link.at(499)
    expect(link.received).toEqual([])
    await link.at(500)
    expect(link.received).toEqual([
      [500, 'before'],
      [500, 'during'],
    ])
  })

  it('reports 0 buffered once closed', async () => {
    const link = await linked({ charsPerMs: 1 })
    link.guest.send('slow')
    link.guest.close()
    expect(link.guest.bufferedAmount).toBe(0)
  })
})
