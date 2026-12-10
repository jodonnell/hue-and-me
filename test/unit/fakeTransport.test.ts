// @vitest-environment node
import { createFakeNetwork } from '../../src/net/fakeTransport'
import { describeTransportContract } from './transportContract'

describeTransportContract('fake network', () => createFakeNetwork())

describe('fake network', () => {
  it('forgets the id of a closed listener', async () => {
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

describe('fake network failures', () => {
  it('cuts a link silently: nothing arrives, not even a close', async () => {
    const network = createFakeNetwork()
    await network.transport().listen('host')
    const pending = network.transport().connect('host')
    await network.flush()
    await pending
    const [guest, host] = network.connections()[0]
    const got: unknown[] = []
    host.onMessage((data) => got.push(data))
    guest.cut()
    guest.send('hello?')
    guest.close()
    await network.flush()
    expect(got).toEqual([])
    expect(host.open).toBe(true)
  })

  it('takes a listener off the broker and puts it back', async () => {
    const network = createFakeNetwork()
    const listener = await network.transport().listen('host')
    const changes: boolean[] = []
    listener.onBrokerChange((up) => changes.push(up))
    network.setBrokerUp('host', false)
    await expect(
      (async () => {
        const attempt = network.transport().connect('host')
        await network.flush()
        return attempt
      })()
    ).rejects.toMatchObject({ code: 'peerUnavailable' })
    network.setBrokerUp('host', true)
    const attempt = network.transport().connect('host')
    await network.flush()
    await expect(attempt).resolves.toMatchObject({ open: true })
    expect(changes).toEqual([false, true])
  })
})
