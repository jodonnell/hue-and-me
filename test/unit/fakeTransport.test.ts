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
