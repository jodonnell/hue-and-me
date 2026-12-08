import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage, decodeSnapshotState } from '@/src/net'
import {
  CONFIG,
  createGame,
  finishedCanContents,
  type Can,
  type CanLocation,
  type GameState,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'

/*
 * 3.2 in networked play: the guest's review marks go through its input (validated by the host),
 * the review and the new totals reach the guest in snapshots, and broken reviews are refused.
 */

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

const slot = (stationId: string, n = 0): CanLocation => ({ kind: 'slot', stationId, slot: n })
const can = (id: string, location: CanLocation): Can => ({
  id,
  ...finishedCanContents('BLU-02', 'matte'),
  location,
  assignment: null,
})

/** Day 1's results with three finished cans: two on the shelf, one on the counter (to throw). */
function atResults(): GameState {
  const base = createGame(5)
  return {
    ...base,
    cans: [
      can('can-1', slot('shelf-1', 0)),
      can('can-2', slot('shelf-1', 1)),
      can('can-3', slot('front-counter', 0)),
    ],
    nextCanId: 4,
    day: { ...base.day, phase: 'results', ticksLeft: null, discard: ['can-3'] },
  }
}

describe('the review in snapshots', () => {
  it('uses protocol 16 or later (results and review)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(16)
  })

  it('carries the review and the new totals, and refuses broken reviews without throwing', () => {
    const { layout, ...rest } = atResults()
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const broken: unknown[] = [
      // Over the shelf's capacity.
      { ...rest, day: { ...rest.day, discard: [] } },
      // A can that isn't there, a repeat, out of can order, not an id.
      { ...rest, day: { ...rest.day, discard: ['can-3', 'can-9'] } },
      { ...rest, day: { ...rest.day, discard: ['can-3', 'can-3'] } },
      { ...rest, day: { ...rest.day, discard: ['can-3', 'can-1'] } },
      { ...rest, day: { ...rest.day, discard: [3] } },
      { ...rest, day: { ...rest.day, discard: undefined } },
      // Only at the results.
      { ...rest, day: { ...rest.day, phase: 'beforeOpening' } },
      // Every total is a whole number from 0.
      { ...rest, stats: { ...rest.stats, waste: -1 } },
      { ...rest, stats: { ...rest.stats, materialCost: undefined } },
      { ...rest, day: { ...rest.day, stats: { ...rest.day.stats, satisfaction: 1.5 } } },
    ]
    for (const value of broken) {
      expect(() => decodeSnapshotState(json(value), layout)).not.toThrow()
      expect(decodeSnapshotState(json(value), layout), JSON.stringify(value)).toBeNull()
    }
  })
})

describe('review marks from the guest', () => {
  const decode = (input: Record<string, unknown>) =>
    decodeGuestMessage(
      JSON.stringify({
        t: 'input',
        input: { seq: 1, moveX: 0, moveY: 0, action: 'reviewCan', seenFocus: null, ...input },
      })
    )

  it('carry the day, the can and whether it is kept', () => {
    expect(decode({ review: { day: 2, canId: 'can-14', keep: false } })).toEqual({
      t: 'input',
      input: {
        seq: 1,
        moveX: 0,
        moveY: 0,
        action: 'reviewCan',
        seenFocus: null,
        review: { day: 2, canId: 'can-14', keep: false },
      },
    })
  })

  it('are refused when malformed', () => {
    for (const bad of [
      {},
      { review: { day: 1, canId: 'can-1' } },
      { review: { day: 0, canId: 'can-1', keep: true } },
      { review: { day: 100_001, canId: 'can-1', keep: true } },
      { review: { day: 1, canId: 'shelf-1', keep: true } },
      { review: { day: 1, canId: 'can-0', keep: true } },
      { review: { day: 1, canId: 7, keep: true } },
      { review: [1, 'can-1', true] },
      { review: { day: 1, canId: 'can-1', keep: true }, seenFocus: { action: 'takeCan' } },
    ]) {
      expect(decode(bad), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe('the review in networked play', () => {
  it("takes the guest's marks, refuses what the shelf can't hold, and moves on once", async () => {
    const pair = await netGamePair({ initialState: atResults(), config: CONFIG })
    await pair.run(200)
    const guest = pair.guest
    expect(guest.getHud().day.review).toMatchObject({ day: 1, shelfCapacity: 2, shelfUsed: 2 })
    expect(guest.getHud().day.review?.cans.map((c) => [c.id, c.keep, c.canKeep])).toEqual([
      ['can-1', true, true],
      ['can-2', true, true],
      ['can-3', false, false],
    ])

    // Both ready; then the guest keeps the counter's can: refused, the shelf is full.
    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day: 1, step: 'next' } })
    }
    await pair.run(200)
    guest.sendPanel({ kind: 'reviewCan', day: 1, canId: 'can-3', keep: true })
    await pair.run(200)
    expect(pair.host.state.day).toMatchObject({ discard: ['can-3'], ready: ['p1', 'p2'] })

    // Throwing a shelf can away makes room: both ready marks clear.
    guest.sendPanel({ kind: 'reviewCan', day: 1, canId: 'can-1', keep: false })
    await pair.run(200)
    guest.sendPanel({ kind: 'reviewCan', day: 1, canId: 'can-3', keep: true })
    await pair.run(200)
    expect(pair.host.state.day).toMatchObject({ discard: ['can-1'], ready: [] })
    expect(guest.getHud().day.review?.cans.map((c) => c.keep)).toEqual([false, true, true])
    expect(guest.getHud().day.results?.waste).toBe(finishedCanContents('BLU-02', 'matte').cost)
    expect(pair.host.confirmDay()).toBe('Both players must be ready.')

    for (const game of [pair.host, guest]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day: 1, step: 'next' } })
    }
    await pair.run(200)
    let ended = 0
    expect(pair.host.confirmDay()).toBeNull()
    // A second confirm does nothing more: the next day waits for its own ready marks.
    expect(pair.host.confirmDay()).toBe('Both players must be ready.')
    // A late mark for day 1's review is ignored on day 2.
    guest.sendPanel({ kind: 'reviewCan', day: 1, canId: 'can-2', keep: false })
    await pair.run(300, 5, () => {
      if (guest.getHud().day.number === 2) ended++
    })
    expect(ended).toBeGreaterThan(0)
    const state = pair.host.state
    expect(state.cans.map((c) => [c.id, c.location])).toEqual([
      ['can-2', slot('shelf-1', 1)],
      ['can-3', slot('shelf-1', 0)],
    ])
    expect(state.stats.waste).toBe(finishedCanContents('BLU-02', 'matte').cost)
    expect(guest.getFrame().current.cans.map((c) => c.id)).toEqual(['can-2', 'can-3'])
    expect(guest.getHud().day.totals.waste).toBe(state.stats.waste)
  })
})
