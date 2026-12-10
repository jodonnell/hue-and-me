// @vitest-environment node
import type { GuestInput } from '../../src/net'
import { createGuestInputQueue } from '../../src/session/guestInputQueue'

function input(seq: number, changes: Partial<GuestInput> = {}): GuestInput {
  return { seq, moveX: 1, moveY: 0, action: 'none', seenFocus: null, ...changes }
}

const FOCUS = { stationId: 'front-counter', slot: 1, action: 'pickUp' } as const

describe('guest input queue', () => {
  const queue = () =>
    createGuestInputQueue({ holdTicks: 2, maxQueued: 3, drainAfterTicks: 3, maxHeld: 12 })

  /** Runs ticks until nothing waits; returns every input handed out. */
  const drain = (q: ReturnType<typeof queue>) => {
    const out = []
    for (let i = 0; i < 100 && q.size > 0; i++) out.push(q.next())
    return out
  }

  it('hands inputs out one per tick, in order, and acknowledges each', () => {
    const q = queue()
    q.push(input(2, { moveX: -1 }))
    q.push(input(1))
    expect(q.next()).toEqual({ moveX: 1, moveY: 0, action: 'none' })
    expect(q.ack).toBe(1)
    expect(q.next()).toEqual({ moveX: -1, moveY: 0, action: 'none' })
    expect(q.ack).toBe(2)
  })

  it('passes a command on with the focus the guest saw', () => {
    const q = queue()
    q.push(input(1, { action: 'interact', seenFocus: FOCUS }))
    expect(q.next()).toEqual({ moveX: 1, moveY: 0, action: 'interact', seenFocus: FOCUS })
  })

  it('ignores late, repeated and already-used inputs, so no command runs twice', () => {
    const q = queue()
    const command = input(1, { action: 'interact', seenFocus: { ...FOCUS, slot: null } })
    expect(q.push(command)).toBe(true)
    expect(q.push(command)).toBe(false)
    expect(q.next().action).toBe('interact')
    expect(q.push(command)).toBe(false)
    q.push(input(3))
    q.next()
    // 2 never came in time; once 3 is used, 2 is stale.
    expect(q.push(input(2, { action: 'interact', seenFocus: FOCUS }))).toBe(false)
    expect(q.ack).toBe(3)
    const actions = Array.from({ length: 5 }, () => q.next().action)
    expect(actions.every((a) => a === 'none')).toBe(true)
  })

  it('repeats the last movement for a few ticks when input is late, then stands still', () => {
    const q = queue()
    q.push(input(1, { moveX: -1, moveY: 1 }))
    q.next()
    // Filled-in ticks are marked `missing` (5.11: a pour waits for the guest's next input).
    expect(q.next()).toEqual({ moveX: -1, moveY: 1, action: 'none', missing: true })
    expect(q.next()).toEqual({ moveX: -1, moveY: 1, action: 'none', missing: true })
    expect(q.next()).toEqual({ moveX: 0, moveY: 0, action: 'none', missing: true })
    expect(q.ack).toBe(1)
    // A late input is still used when it arrives.
    q.push(input(2, { moveX: 0 }))
    expect(q.next()).toEqual({ moveX: 0, moveY: 0, action: 'none' })
    expect(q.ack).toBe(2)
  })

  it('stands still from the start until the first input', () => {
    expect(queue().next()).toEqual({ moveX: 0, moveY: 0, action: 'none', missing: true })
  })

  it('drops the oldest movements after a burst but never a command', () => {
    const q = queue()
    const cmd = (seq: number) =>
      input(seq, { moveX: -1, action: 'interact', seenFocus: { ...FOCUS, slot: seq } })
    for (let seq = 1; seq <= 20; seq++) q.push(seq === 2 || seq === 4 ? cmd(seq) : input(seq))
    const out = drain(q)
    const commands = out.filter((i) => i.action !== 'none')
    expect(commands.map((c) => c.seenFocus?.slot)).toEqual([2, 4])
    expect(q.ack).toBe(20)
    // Nothing comes again.
    for (let seq = 1; seq <= 20; seq++) expect(q.push(cmd(seq))).toBe(false)
    expect(q.next().action).toBe('none')
  })

  it('drains back to about one waiting input after a burst', () => {
    const q = queue()
    let seq = 0
    const send = () => q.push(input(++seq))
    // Steady: one in, one out.
    for (let i = 0; i < 5; i++) {
      send()
      q.next()
    }
    expect(seq - q.ack).toBe(0)
    // A stall, then a burst of 12; then steady again.
    for (let i = 0; i < 12; i++) send()
    const lag: number[] = []
    for (let i = 0; i < 20; i++) {
      send()
      q.next()
      lag.push(seq - q.ack)
    }
    expect(lag[0]).toBeLessThanOrEqual(3)
    // Back to the steady lag within a few ticks, and it stays there.
    expect(lag.slice(8)).toEqual(Array(12).fill(0))
  })

  it('does not merge two commands into one tick', () => {
    const q = queue()
    const cmd = (seq: number) => input(seq, { action: 'interact', seenFocus: FOCUS })
    for (let seq = 1; seq <= 6; seq++) q.push(cmd(seq))
    const out = drain(q)
    expect(out.filter((i) => i.action === 'interact')).toHaveLength(6)
  })

  it('caps how many inputs it holds, however many arrive at once', () => {
    const q = queue()
    for (let seq = 1; seq <= 1000; seq++) q.push(input(seq))
    expect(q.size).toBeLessThanOrEqual(12)
    q.next()
    expect(q.ack).toBe(998)
  })
})
