// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION, decodeGuestMessage, decodeSnapshotState } from '@/src/net'
import { createLocalGame, selectDayHud } from '@/src/session'
import {
  CONFIG,
  createGame,
  customersStillWaiting,
  everyoneEndsDay,
  sanitizeInput,
  setEndDayVote,
  tick,
  type Customer,
  type GameState,
  type Order,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openDay } from './simHelpers'

/*
 * 4.4: ending the day early. After hours each player may choose "End day"; once both have (one
 * press solo), the lights go out at once. Either can take their choice back first, each sees
 * the other's, and the choice warns about customers still waiting.
 */

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

function waiting(number: number, x: number, y: number): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: center(x),
    y: center(y),
    tile: { x, y },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 5000,
    patienceTotal: 5000,
    ordering: null,
    orderNumber: number,
    waitSpot: { x, y },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items: [{ color: 'BLU-02', sheen: 'matte', amount: 400, status: 'toDo' }],
    placedTick: 0,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

/** Day 1 after hours with 30 seconds left and two customers still waiting. */
function afterHours(): GameState {
  const game = createGame(3)
  return {
    ...game,
    tick: 10,
    day: { ...openDay(), phase: 'afterHours', ticksLeft: 30 * CONFIG.tickRate },
    customers: [waiting(1, 10, 9), waiting(2, 8, 9)],
    orders: [order(1), order(2)],
    nextCustomerId: 3,
    nextOrderNumber: 3,
  }
}

const vote = (state: GameState, playerId: 'p1' | 'p2', choice: boolean, day = 1) =>
  tick(state, {
    [playerId]: { moveX: 0, moveY: 0, action: 'endDay', endDay: { day, vote: choice } },
  })

describe('the end-day vote in the sim', () => {
  it('needs both players, keeps their choices in player order, and lets either take theirs back', () => {
    let s = vote(afterHours(), 'p2', true)
    expect(s.day).toMatchObject({ phase: 'afterHours', endVotes: ['p2'] })
    expect(everyoneEndsDay(s)).toBe(false)
    s = vote(s, 'p2', false)
    expect(s.day.endVotes).toEqual([])
    s = vote(vote(s, 'p2', true), 'p1', true)
    // Both chose it: lights out at once, and everyone still waiting leaves, lost.
    expect(s.day).toMatchObject({ phase: 'lightsOut', endVotes: [] })
    expect(s.customers.every((c) => c.phase === 'leaving' && c.exit === 'angry')).toBe(true)
    expect(s.orders).toEqual([])
  })

  it('only counts after hours of the same day', () => {
    const late = afterHours()
    // Another day's vote, or a vote while open, changes nothing.
    expect(setEndDayVote(late, 'p1', true, 2)).toBe(late)
    const open = { ...late, day: { ...late.day, phase: 'open' as const } }
    expect(setEndDayVote(open, 'p1', true, 1)).toBe(open)
    expect(vote(open, 'p1', true).day.endVotes).toEqual([])
    // Voting twice is the same as once.
    const once = setEndDayVote(late, 'p1', true, 1)
    expect(setEndDayVote(once, 'p1', true, 1)).toBe(once)
  })

  it('counts the customers still waiting, for the warning', () => {
    const s = afterHours()
    expect(customersStillWaiting(s)).toBe(2)
    const one = {
      ...s,
      customers: s.customers.map((c, i) => (i === 0 ? { ...c, phase: 'leaving' as const } : c)),
    }
    expect(customersStillWaiting(one)).toBe(1)
    expect(selectDayHud(one, 'p1').endDay).toEqual({
      day: 1,
      selfVoted: false,
      partnerVoted: false,
      waiting: 1,
    })
    // Only after hours.
    expect(selectDayHud({ ...s, day: openDay() }, 'p1').endDay).toBeNull()
  })

  it('takes only well-formed votes from input', () => {
    const base = { moveX: 0, moveY: 0, action: 'endDay' }
    expect(sanitizeInput({ ...base, endDay: { day: 2, vote: true } }).endDay).toEqual({
      day: 2,
      vote: true,
    })
    for (const bad of [
      { day: 0, vote: true },
      { day: 1, vote: 'yes' },
      { day: 1.5, vote: true },
    ]) {
      expect(sanitizeInput({ ...base, endDay: bad }).endDay).toBeUndefined()
    }
  })
})

describe('the end-day vote in snapshots and guest input', () => {
  it('uses protocol 24 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(24)
  })

  it('carries the votes after hours, and refuses them at other times', () => {
    const { layout, ...rest } = setEndDayVote(afterHours(), 'p2', true, 1)
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    for (const bad of [
      { ...rest, day: { ...rest.day, endVotes: ['p3'] } },
      { ...rest, day: { ...rest.day, endVotes: ['p2', 'p1'] } },
      { ...rest, day: { ...rest.day, endVotes: ['p1', 'p1'] } },
      { ...rest, day: { ...rest.day, endVotes: undefined } },
      { ...rest, day: { ...rest.day, phase: 'open' } },
    ]) {
      expect(() => decodeSnapshotState(json(bad), layout)).not.toThrow()
      expect(decodeSnapshotState(json(bad), layout), JSON.stringify(bad.day.endVotes)).toBeNull()
    }
  })

  it('decodes a guest vote and refuses malformed ones', () => {
    const decode = (input: Record<string, unknown>) =>
      decodeGuestMessage(
        JSON.stringify({
          t: 'input',
          input: { seq: 1, moveX: 0, moveY: 0, action: 'endDay', seenFocus: null, ...input },
        })
      )
    const endDay = { day: 4, vote: false }
    expect(decode({ endDay })).toEqual({
      t: 'input',
      input: { seq: 1, moveX: 0, moveY: 0, action: 'endDay', seenFocus: null, endDay },
    })
    for (const bad of [
      {},
      { endDay: { day: 4 } },
      { endDay: { ...endDay, vote: 1 } },
      { endDay: { ...endDay, day: -1 } },
      { endDay: { ...endDay, day: 100_001 } },
      { endDay: [4, false] },
      { endDay, seenFocus: { action: 'takeCan' } },
    ]) {
      expect(decode(bad), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe('ending the day in networked play', () => {
  it('waits for both, shows each the other, lets the guest take it back, then lights out', async () => {
    const pair = await netGamePair({ initialState: afterHours() })
    await pair.run(200)
    const guest = pair.guest
    expect(guest.getHud().day.endDay).toEqual({
      day: 1,
      selfVoted: false,
      partnerVoted: false,
      waiting: 2,
    })

    guest.sendPanel({ kind: 'endDay', day: 1, vote: true })
    await pair.run(200)
    expect(pair.host.state.day).toMatchObject({ phase: 'afterHours', endVotes: ['p2'] })
    expect(pair.host.getHud().day.endDay).toMatchObject({ selfVoted: false, partnerVoted: true })
    expect(guest.getHud().day.endDay).toMatchObject({ selfVoted: true, partnerVoted: false })

    // The guest changes their mind.
    guest.sendPanel({ kind: 'endDay', day: 1, vote: false })
    await pair.run(200)
    expect(pair.host.state.day.endVotes).toEqual([])
    expect(pair.host.getHud().day.endDay).toMatchObject({ partnerVoted: false })

    // The host chooses it alone: still after hours.
    pair.host.sendPanel({ kind: 'endDay', day: 1, vote: true })
    await pair.run(200)
    expect(pair.host.state.day).toMatchObject({ phase: 'afterHours', endVotes: ['p1'] })
    expect(guest.getHud().day.endDay).toMatchObject({ selfVoted: false, partnerVoted: true })

    // Both: lights out at once; the two waiting customers leave, lost.
    guest.sendPanel({ kind: 'endDay', day: 1, vote: true })
    await pair.run(200)
    const host = pair.host.state
    expect(host.day.phase).toBe('lightsOut')
    expect(host.day.ticksLeft).toBeGreaterThan(0)
    expect(host.customers.every((c) => c.phase === 'leaving')).toBe(true)
    expect(guest.getHud().day.phase).toBe('lightsOut')
    expect(guest.getHud().day.endDay).toBeNull()

    // A late vote for day 1 changes nothing.
    guest.sendPanel({ kind: 'endDay', day: 1, vote: false })
    await pair.run(200)
    expect(pair.host.state.day.endVotes).toEqual([])
    expect(pair.host.state.day.phase).not.toBe('afterHours')
  })
})

describe('ending the day solo', () => {
  it('takes one press: the idle partner always agrees', () => {
    let scheduled: (() => void) | null = null
    let time = 0
    const game = createLocalGame({
      readInput: () => ({ moveX: 0, moveY: 0 }),
      now: () => time,
      scheduleFrame: (callback) => {
        scheduled = callback
        return () => {}
      },
      initialState: afterHours(),
    })
    const frame = () => {
      time += 1000 / CONFIG.tickRate
      const run = scheduled
      scheduled = null
      run?.()
    }
    game.start()
    frame()
    expect(game.getHud().day).toMatchObject({
      phase: 'afterHours',
      endDay: { selfVoted: false, partnerVoted: true, waiting: 2 },
    })
    game.sendPanel({ kind: 'endDay', day: 1, vote: true })
    frame()
    frame()
    expect(game.getHud().day.phase).toBe('lightsOut')
    game.stop()
  })
})
