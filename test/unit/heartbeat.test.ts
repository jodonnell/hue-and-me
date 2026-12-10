// @vitest-environment node
import { NET_CONFIG, createFakeNetwork, decodeGuestMessage, startHeartbeat } from '../../src/net'
import { manualTimers } from './netHelpers'

async function pair() {
  const network = createFakeNetwork()
  const clock = manualTimers()
  const listener = await network.transport().listen('host')
  const pending = network.transport().connect('host')
  await network.flush()
  const guestEnd = await pending
  const [, hostEnd] = network.connections()[0]
  void listener
  const received: unknown[] = []
  hostEnd.onMessage((data) => received.push(decodeGuestMessage(data)))
  return { network, clock, guestEnd, hostEnd, received }
}

describe('heartbeat', () => {
  it('pings at once and then every interval', async () => {
    const { network, clock, guestEnd, received } = await pair()
    startHeartbeat({ connection: guestEnd, timers: clock.timers, now: clock.now })
    await network.flush()
    expect(received).toEqual([{ t: 'ping' }])
    // Keep the link alive from the other side, so the heartbeat doesn't give up.
    for (let i = 0; i < 3; i++) {
      clock.advance(NET_CONFIG.pingIntervalMs)
      network.connections()[0][1].send('{"t":"ping"}')
      await network.flush()
    }
    expect(received).toHaveLength(4)
  })

  it('closes a link that stays silent for the timeout, and only then', async () => {
    const { network, clock, guestEnd } = await pair()
    const onTimeout = vi.fn(() => guestEnd.close())
    startHeartbeat({ connection: guestEnd, timers: clock.timers, now: clock.now, onTimeout })
    clock.advance(NET_CONFIG.linkTimeoutMs - 1)
    expect(onTimeout).not.toHaveBeenCalled()
    clock.advance(1)
    expect(onTimeout).toHaveBeenCalledTimes(1)
    expect(guestEnd.open).toBe(false)
    await network.flush()
    expect(clock.pending()).toBe(0)
  })

  it('counts any message as a sign of life', async () => {
    const { network, clock, guestEnd, hostEnd } = await pair()
    const onTimeout = vi.fn()
    startHeartbeat({ connection: guestEnd, timers: clock.timers, now: clock.now, onTimeout })
    for (let t = 0; t < NET_CONFIG.linkTimeoutMs * 3; t += 500) {
      clock.advance(500)
      hostEnd.send('anything at all')
      await network.flush()
    }
    expect(onTimeout).not.toHaveBeenCalled()
  })

  it('stops by itself when the connection closes, and when stopped', async () => {
    const { network, clock, guestEnd } = await pair()
    const onTimeout = vi.fn()
    const heartbeat = startHeartbeat({
      connection: guestEnd,
      timers: clock.timers,
      now: clock.now,
      onTimeout,
    })
    guestEnd.close()
    clock.advance(NET_CONFIG.linkTimeoutMs * 2)
    expect(onTimeout).not.toHaveBeenCalled()
    expect(clock.pending()).toBe(0)
    heartbeat.stop()
    await network.flush()
    const other = await pair()
    const stopped = startHeartbeat({
      connection: other.guestEnd,
      timers: other.clock.timers,
      now: other.clock.now,
      onTimeout,
    })
    stopped.stop()
    other.clock.advance(NET_CONFIG.linkTimeoutMs * 2)
    expect(onTimeout).not.toHaveBeenCalled()
    expect(other.clock.pending()).toBe(0)
  })
})
