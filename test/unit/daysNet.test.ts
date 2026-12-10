// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage, decodeSnapshotState } from '@/src/net'
import { CONFIG, createGame, openStore, type Config, type GameState } from '@/src/sim'
import { netGamePair } from './netGameHelpers'

/*
 * A business day played through in networked play: both players mark ready (the guest's mark
 * goes through its input), only the host confirms, the countdown and timers run on the host and
 * reach the guest in snapshots (never ahead of the host, and not at all while paused), customers
 * arrive only while open, and lights out and the results reach both.
 */

/** A short day: 12 s open, 5 s after hours, 3 s lights out, two one-can customers. */
const SHORT: Config = {
  ...CONFIG,
  days: {
    ...CONFIG.days,
    openSeconds: 12,
    afterHoursSeconds: 5,
    lightsOutSeconds: 3,
    firstArrivalSeconds: 1,
    demand: [{ fromDay: 1, cans: { min: 2, max: 2 } }],
  },
}

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

describe('days in snapshots', () => {
  it('uses protocol 14 or later (days)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(14)
  })

  it('carries the day, and refuses broken days without throwing', () => {
    const { layout, ...rest } = openStore(createGame(5))
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const { layout: closedLayout, ...closed } = createGame(5)
    expect(decodeSnapshotState(json(closed), closedLayout)).toEqual(closed)
    const customer = {
      id: 'customer-1',
      look: 0,
      x: 6500,
      y: 12500,
      tile: { x: 6, y: 12 },
      facingX: 0,
      facingY: -1,
      moving: false,
      phase: 'queueing',
      patience: 10,
      patienceTotal: 10,
      ordering: null,
      orderNumber: null,
      waitSpot: null,
      collectSpot: null,
      exit: null,
      orderSize: 1,
    }
    const broken: unknown[] = [
      { ...rest, day: undefined },
      { ...rest, day: { ...rest.day, phase: 'brunch' } },
      { ...rest, day: { ...rest.day, number: 0 } },
      { ...rest, day: { ...rest.day, ticksLeft: null } },
      { ...rest, day: { ...rest.day, ticksLeft: -1 } },
      { ...rest, day: { ...rest.day, ready: ['p1'] } },
      { ...rest, day: { ...rest.day, arrivals: [{ tick: 5, cans: 0 }] } },
      {
        ...rest,
        day: { ...rest.day, arrivals: [{ tick: 9 }, { tick: 5 }].map((a) => ({ ...a, cans: 1 })) },
      },
      { ...rest, day: { ...rest.day, stats: { cansSold: -1 } } },
      { ...closed, day: { ...closed.day, arrivals: [{ tick: 5, cans: 1 }] } },
      { ...closed, day: { ...closed.day, phase: 'results', ticksLeft: 5 } },
      { ...closed, day: { ...closed.day, ready: ['p2', 'p1'] } },
      // Nobody visits a closed store.
      { ...closed, customers: [customer], nextCustomerId: 2 },
    ]
    for (const value of broken) {
      expect(() => decodeSnapshotState(json(value), layout)).not.toThrow()
      expect(decodeSnapshotState(json(value), layout)).toBeNull()
    }
  })
})

describe('ready marks from the guest', () => {
  const decode = (input: Record<string, unknown>) =>
    decodeGuestMessage(
      JSON.stringify({
        t: 'input',
        input: { seq: 1, moveX: 0, moveY: 0, action: 'dayReady', seenFocus: null, ...input },
      })
    )

  it('carry whether ready and the step they were made for', () => {
    expect(decode({ ready: true, readyFor: { day: 4, step: 'next' } })).toEqual({
      t: 'input',
      input: {
        seq: 1,
        moveX: 0,
        moveY: 0,
        action: 'dayReady',
        seenFocus: null,
        ready: true,
        readyFor: { day: 4, step: 'next' },
      },
    })
  })

  it('are refused without a valid step', () => {
    for (const bad of [
      { ready: true },
      { ready: 'yes', readyFor: { day: 1, step: 'open' } },
      { ready: true, readyFor: { day: 0, step: 'open' } },
      { ready: true, readyFor: { day: 1.5, step: 'open' } },
      { ready: true, readyFor: { day: 100_001, step: 'open' } },
      { ready: true, readyFor: { day: 1, step: 'close' } },
      { ready: true, readyFor: [1, 'open'] },
      { ready: true, readyFor: { day: 1, step: 'open' }, seenFocus: { action: 'takeCan' } },
    ]) {
      expect(decode(bad), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe('a day in networked play', () => {
  it('opens on both ready and the host confirming, runs, pauses, closes and moves on', async () => {
    const pair = await netGamePair({ initialState: createGame(7, SHORT), config: SHORT })
    await pair.run(200)
    const guest = pair.guest
    expect(guest.getHud().day).toMatchObject({
      number: 1,
      phase: 'beforeOpening',
      awaitingReady: true,
      selfReady: false,
      partnerReady: false,
    })
    // The guest can't confirm: its game has no way to.
    expect(guest.confirmDay).toBeUndefined()
    expect(pair.host.confirmDay()).toBe('Both players must be ready.')

    guest.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day: 1, step: 'open' as const } })
    await pair.run(300)
    expect(pair.host.state.day.ready).toEqual(['p2'])
    expect(pair.host.getHud().day.partnerReady).toBe(true)
    expect(pair.host.confirmDay()).toBe('Both players must be ready.')
    pair.host.sendPanel({
      kind: 'dayReady',
      ready: true,
      readyFor: { day: 1, step: 'open' as const },
    })
    await pair.run(300)
    expect(guest.getHud().day).toMatchObject({
      selfReady: true,
      partnerReady: true,
      canConfirm: true,
    })

    expect(pair.host.confirmDay()).toBeNull()
    await pair.run(300)
    expect(guest.getHud().day.phase).toBe('beforeOpening')
    expect(guest.getHud().day.secondsLeft).toBeGreaterThan(0)
    expect(guest.getHud().day.readyFor).toBeNull()
    // A ready press during the countdown (made for opening day 1) counts for nothing.
    guest.sendPanel({ kind: 'dayReady', ready: false, readyFor: { day: 1, step: 'open' as const } })
    guest.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day: 1, step: 'open' as const } })
    await pair.run(300)
    expect(pair.host.state.day).toMatchObject({ phase: 'beforeOpening', ready: [] })
    await pair.run(3000)
    expect(pair.host.state.day.phase).toBe('open')
    expect(guest.getHud().day.phase).toBe('open')
    expect(guest.getHud().day.secondsLeft).toBeLessThanOrEqual(SHORT.days.openSeconds)

    // The guest's timer comes from snapshots: never ahead of the host's.
    let ahead = 0
    await pair.run(2000, 5, () => {
      const hostLeft = pair.host.state.day.ticksLeft ?? 0
      const guestLeft = guest.getFrame().current.day.ticksLeft ?? 0
      if (guestLeft < hostLeft) ahead++
    })
    expect(ahead).toBe(0)

    // Paused (a menu, a drop): no time passes on either side.
    pair.host.setPaused(true)
    guest.setPaused(true)
    await pair.run(200)
    const hostLeft = pair.host.state.day.ticksLeft
    const guestLeft = guest.getHud().day.secondsLeft
    await pair.run(4000)
    expect(pair.host.state.day.ticksLeft).toBe(hostLeft)
    expect(guest.getHud().day.secondsLeft).toBe(guestLeft)
    pair.host.setPaused(false)
    guest.setPaused(false)

    // Both customers come in while open (debug spawns refused once closed).
    await pair.run((SHORT.days.openSeconds + 1) * 1000)
    const closed: GameState = pair.host.state
    expect(closed.day.phase).toBe('afterHours')
    expect(closed.nextCustomerId - 1).toBe(2)
    expect(pair.host.spawnCustomer()).toBe('The store is closed.')
    expect(guest.getHud().day.phase).toBe('afterHours')

    // Nobody served them: at lights out both are lost, and the results reach the guest.
    await pair.run((SHORT.days.afterHoursSeconds + SHORT.days.lightsOutSeconds + 1) * 1000)
    expect(pair.host.state.day.phase).toBe('results')
    expect(guest.getHud().day).toMatchObject({ phase: 'results', awaitingReady: true })
    expect(guest.getHud().day.stats.customersLost).toBe(2)
    expect(guest.getFrame().current.customers).toEqual([])

    // The next day: both ready again, the host confirms. The guest double-clicks Ready: its
    // second press (made for going on from day 1) is still on its way when the host confirms, and
    // must not mark the guest ready to open day 2.
    guest.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day: 1, step: 'next' as const } })
    pair.host.sendPanel({
      kind: 'dayReady',
      ready: true,
      readyFor: { day: 1, step: 'next' as const },
    })
    await pair.run(300)
    expect(pair.host.state.day.ready).toEqual(['p1', 'p2'])
    guest.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day: 1, step: 'next' as const } })
    expect(pair.host.confirmDay()).toBeNull()
    await pair.run(300)
    expect(pair.newestInput()).toBeGreaterThan(0)
    expect(pair.host.state.day).toMatchObject({ number: 2, phase: 'beforeOpening', ready: [] })
    expect(guest.getHud().day).toMatchObject({
      number: 2,
      phase: 'beforeOpening',
      selfReady: false,
      partnerReady: false,
    })
    expect(guest.getHud().day.stats.customersLost).toBe(0)
    expect(pair.host.state.stats.customersLost).toBe(2)
  })
})
