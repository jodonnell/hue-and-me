import { decodeGuestMessage, encodeMessage, type GuestInput } from '../../src/net/protocol'
import { createGuestInputQueue } from '../../src/session'
import {
  CONFIG,
  hammerTicks,
  materialCost,
  shakeTicks,
  toOunces,
  type Can,
  type CanContents,
  type GameState,
} from '../../src/sim'
import { netGamePair } from './netGameHelpers'
import { openGame } from './simHelpers'

const TICK_MS = 1000 / CONFIG.tickRate
const AT_LID = { x: 5500, y: 2400 }
const NEAR_LID = { x: 5900, y: 2500 }
const AT_SHAKER = { x: 7500, y: 2400 }
const NEAR_SHAKER = { x: 7100, y: 2500 }
const ASIDE = { x: 11500, y: 4500 }
const HAMMER = hammerTicks(CONFIG)
const SHAKE = shakeTicks(CONFIG)

function fullCan(location: Can['location'], extra: Partial<CanContents> = {}): Can {
  const ounces = toOunces({ white: 4 })
  return {
    id: 'can-1',
    sheen: 'matte',
    ounces,
    state: 'mixing',
    hammerTicks: 0,
    shakeTicks: 0,
    cost: materialCost(ounces, 'matte'),
    location,
    assignment: null,
    ...extra,
  }
}

const LID_SLOT = { kind: 'slot', stationId: 'lid-station-1', slot: 0 } as const
const SHAKER_SLOT = { kind: 'slot', stationId: 'shaker-1', slot: 0 } as const

function withPlayers(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  cans: Can[]
): GameState {
  const game = openGame(1)
  return {
    ...game,
    players: game.players.map((p) => ({ ...p, ...(p.id === 'p1' ? p1 : p2) })),
    cans,
    nextCanId: cans.length + 1,
  }
}

function decodeInput(input: unknown) {
  return decodeGuestMessage(JSON.stringify({ t: 'input', input }))
}

describe('hold messages', () => {
  it('carry a held interact with or without a command', () => {
    const inputs: GuestInput[] = [
      { seq: 1, moveX: 0, moveY: 0, action: 'none', seenFocus: null, hold: true },
      {
        seq: 2,
        moveX: 1,
        moveY: 0,
        action: 'interact',
        seenFocus: { stationId: 'lid-station-1', slot: 0, action: 'hammer' },
        hold: true,
      },
    ]
    for (const input of inputs) {
      expect(decodeGuestMessage(encodeMessage({ t: 'input', input }))).toEqual({
        t: 'input',
        input,
      })
    }
    // `false` is the same as no hold.
    expect(decodeInput({ seq: 3, moveX: 0, moveY: 0, hold: false })).toEqual({
      t: 'input',
      input: { seq: 3, moveX: 0, moveY: 0, action: 'none', seenFocus: null },
    })
  })

  it.each([
    ['a string', 'yes'],
    ['a number', 1],
    ['null', null],
    ['an object', {}],
  ])('refuse a hold that is %s', (_, hold) => {
    expect(decodeInput({ seq: 4, moveX: 0, moveY: 0, hold })).toBeNull()
  })

  it('keep a hold when the host input queue catches up, but never repeat it', () => {
    const queue = createGuestInputQueue({
      holdTicks: 3,
      maxQueued: 10,
      drainAfterTicks: 1,
      maxHeld: 64,
    })
    queue.push({ seq: 1, moveX: 0, moveY: 0, action: 'none', seenFocus: null, hold: true })
    queue.push({ seq: 2, moveX: 1, moveY: 0, action: 'none', seenFocus: null })
    queue.push({ seq: 3, moveX: 1, moveY: 0, action: 'none', seenFocus: null, hold: true })
    expect(queue.next()).toMatchObject({ moveX: 1, hold: true })
    expect(queue.next()).toMatchObject({ moveX: 1, hold: true })
    // Nothing waiting: the movement is repeated for a while, the hold is not.
    const repeated = queue.next()
    expect(repeated).toMatchObject({ moveX: 1, action: 'none' })
    expect(repeated.hold).toBeUndefined()
  })
})

describe('holds in the host input queue', () => {
  const options = { holdTicks: 3, maxQueued: 2, drainAfterTicks: 1, maxHeld: 64 }
  const input = (seq: number, hold: boolean): GuestInput => ({
    seq,
    moveX: 0,
    moveY: 0,
    action: 'none',
    seenFocus: null,
    ...(hold ? { hold: true } : {}),
  })

  it('never trims away a held tick, only plain movement', () => {
    const queue = createGuestInputQueue(options)
    for (let seq = 1; seq <= 6; seq++) queue.push(input(seq, seq % 2 === 0))
    let held = 0
    for (let i = 0; i < 10; i++) if (queue.next().hold) held++
    expect(held).toBe(3)
  })

  it('never merges two held ticks into one when catching up', () => {
    const queue = createGuestInputQueue({ ...options, maxQueued: 64 })
    for (let seq = 1; seq <= 8; seq++) queue.push(input(seq, true))
    let held = 0
    for (let i = 0; i < 12; i++) if (queue.next().hold) held++
    expect(held).toBe(8)
  })
})

describe('the lid station and shaker in networked play', () => {
  it('hammers on the host while the guest holds interact, and stops when it lets go', async () => {
    const state = withPlayers(ASIDE, AT_LID, [fullCan(LID_SLOT, { state: 'looseLid' })])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 40 } })
    await pair.run(200)
    expect(pair.guest.getHud().focus?.action).toBe('hammer')
    pair.guestKeys.holdInteract(true)
    await pair.run(TICK_MS * 20)
    pair.guestKeys.holdInteract(false)
    await pair.run(300)
    const progress = pair.host.state.cans[0].hammerTicks
    // Twenty ticks of holding, give or take one at either end for timing.
    expect(progress).toBeGreaterThanOrEqual(19)
    expect(progress).toBeLessThanOrEqual(21)
    await pair.run(500)
    expect(pair.host.state.cans[0].hammerTicks).toBe(progress)
    // The guest sees the same progress.
    expect(pair.guest.getFrame().current.cans[0].hammerTicks).toBe(progress)
  })

  it('shares hammering between host and guest at single speed', async () => {
    const state = withPlayers(AT_LID, NEAR_LID, [fullCan(LID_SLOT, { state: 'looseLid' })])
    const pair = await netGamePair({ initialState: state })
    await pair.run(200)
    pair.hostKeys.holdInteract(true)
    pair.guestKeys.holdInteract(true)
    await pair.run(TICK_MS * (HAMMER / 2))
    const midway = pair.host.state.cans[0]
    expect(midway.state).toBe('hammering')
    expect(midway.hammerTicks).toBeLessThanOrEqual(HAMMER / 2 + 2)
    await pair.run(TICK_MS * (HAMMER / 2 + 5))
    expect(pair.host.state.cans[0].state).toBe('sealed')
  })

  it('does not hammer while the game is paused', async () => {
    const state = withPlayers(ASIDE, AT_LID, [fullCan(LID_SLOT, { state: 'looseLid' })])
    const pair = await netGamePair({ initialState: state })
    await pair.run(200)
    pair.guestKeys.holdInteract(true)
    await pair.run(TICK_MS * 5)
    pair.host.setPaused(true)
    pair.guest.setPaused(true)
    await pair.run(100)
    const progress = pair.host.state.cans[0].hammerTicks
    await pair.run(1000)
    expect(pair.host.state.cans[0].hammerTicks).toBe(progress)
  })

  it('lets exactly one player take a finished can out of the shaker', async () => {
    const state = withPlayers(AT_SHAKER, NEAR_SHAKER, [
      fullCan(SHAKER_SLOT, { state: 'shaking', hammerTicks: HAMMER, shakeTicks: SHAKE - 4 }),
    ])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 30 } })
    await pair.run(400)
    expect(pair.host.state.cans[0].shakeTicks).toBe(SHAKE)
    expect(pair.guest.getHud().focus?.action).toBe('pickUp')
    // Both press at once, and the guest presses again (a quick double press).
    pair.hostKeys.press('interact')
    pair.guestKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(500)
    const cans = pair.host.state.cans
    expect(cans).toHaveLength(1)
    expect(cans[0]).toMatchObject({
      state: 'finished',
      location: { kind: 'player', playerId: 'p1' },
    })
    expect(pair.guest.getFrame().current.cans).toHaveLength(1)
    expect(pair.guest.getHud().carrying).toBeNull()
  })

  it('lets the guest load the shaker and collect the can once', async () => {
    const sealed = fullCan(
      { kind: 'player', playerId: 'p2' },
      { state: 'sealed', hammerTicks: HAMMER }
    )
    const pair = await netGamePair({
      initialState: withPlayers(ASIDE, AT_SHAKER, [sealed]),
      conditions: { latencyMs: 40 },
    })
    await pair.run(200)
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(pair.host.state.cans[0]).toMatchObject({ state: 'shaking', location: SHAKER_SLOT })
    expect(pair.guest.getHud().focus).toMatchObject({
      action: 'unavailable',
      reason: 'Still shaking.',
    })
    // A press while it's still shaking is dropped.
    pair.guestKeys.press('interact')
    await pair.run(TICK_MS * SHAKE)
    expect(pair.host.state.cans[0]).toMatchObject({ state: 'shaking', shakeTicks: SHAKE })
    pair.guestKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(pair.host.state.cans).toHaveLength(1)
    expect(pair.host.state.cans[0]).toMatchObject({
      state: 'finished',
      location: { kind: 'player', playerId: 'p2' },
    })
    expect(pair.guest.getHud().carrying?.state).toBe('finished')
  })
})
