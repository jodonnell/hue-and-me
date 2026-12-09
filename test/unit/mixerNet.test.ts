import { PROTOCOL_VERSION } from '../../src/net/config'
import { decodeSnapshotState } from '../../src/net/gameCodec'
import { decodeGuestMessage, encodeMessage, type GuestInput } from '../../src/net/protocol'
import { cansForGuestFrame, createGuestInputQueue } from '../../src/session'
import {
  CONFIG,
  easedPourUnits,
  emptyCanContents,
  materialCost,
  mixedBaseContents,
  mixerLockOf,
  pourUnitsPerTick,
  tick,
  toOunces,
  type Can,
  type GameState,
} from '../../src/sim'
import { netGamePair, positionOf } from './netGameHelpers'
import { openGame } from './simHelpers'

const TICK_MS = 1000 / CONFIG.tickRate
const AT_MIXER = { x: 4500, y: 2400 }
const AT_BASE = { x: 2500, y: 2400 }
const ASIDE = { x: 5500, y: 4500 }

/** A mixed Matte base in the mixer. */
function mixerCan(): Can {
  return {
    id: 'can-1',
    ...mixedBaseContents('matte'),
    location: { kind: 'slot', stationId: 'mixer-1', slot: 0 },
    assignment: null,
  }
}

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

describe('mixer messages', () => {
  it('uses protocol 30 or later (5.11: eased pouring)', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(30)
  })

  it('round-trip panel commands and held keys', () => {
    const inputs: GuestInput[] = [
      { seq: 1, moveX: 0, moveY: 0, action: 'mixerCancel', seenFocus: null },
      { seq: 2, moveX: 0, moveY: 0, action: 'mixerEmpty', seenFocus: null },
      { seq: 5, moveX: 0, moveY: 0, action: 'mixerTake', seenFocus: null },
      // A held canister key (5.4), alone or with a panel command.
      { seq: 3, moveX: 0, moveY: 0, action: 'none', seenFocus: null, pour: 'white' },
      { seq: 6, moveX: 0, moveY: 0, action: 'mixerEmpty', seenFocus: null, pour: 'blue' },
      // 8.1: the base station's water and resin keys, and a scoop of powder.
      { seq: 12, moveX: 0, moveY: 0, action: 'none', seenFocus: null, pour: 'water' },
      { seq: 13, moveX: 0, moveY: 0, action: 'baseScoop', seenFocus: null, pour: 'resin' },
      // 5.11: a tick of a pour easing to a stop after its key was let go.
      { seq: 11, moveX: 0, moveY: 0, action: 'none', seenFocus: null, flowing: true },
      // 5.10: a case or cartridge chosen at a warehouse shelf, or none (the can cases).
      {
        seq: 7,
        moveX: 0,
        moveY: 0,
        action: 'interact',
        seenFocus: { stationId: 'cartridge-rack', slot: null, action: 'takeSupply' },
        supply: 'yellow',
      },
      {
        seq: 9,
        moveX: 0,
        moveY: 0,
        action: 'interact',
        seenFocus: { stationId: 'can-cases', slot: null, action: 'takeSupply' },
      },
      {
        seq: 10,
        moveX: 0,
        moveY: 0,
        action: 'interact',
        seenFocus: { stationId: 'mixer-1', slot: null, action: 'installCartridge' },
      },
    ]
    for (const input of inputs) {
      expect(decodeGuestMessage(encodeMessage({ t: 'input', input }))).toEqual({
        t: 'input',
        input,
      })
    }
  })

  it.each([
    ['the old Dispense command', { action: 'mixerDispense', seenFocus: null, pours: ['white'] }],
    ['an unknown canister', { action: 'none', seenFocus: null, pour: 'gold' }],
    ['a canister that is not a name', { action: 'none', seenFocus: null, pour: 3 }],
    ['several canisters at once', { action: 'none', seenFocus: null, pour: ['white', 'blue'] }],
    ['a flow that is not true or false', { action: 'none', seenFocus: null, flowing: 'yes' }],
    [
      'a panel command with a focus',
      { action: 'mixerCancel', seenFocus: { stationId: 'mixer-1', slot: 0, action: 'openMixer' } },
    ],
    [
      'Take the can with a focus',
      { action: 'mixerTake', seenFocus: { stationId: 'mixer-1', slot: 0, action: 'pickUp' } },
    ],
    [
      'the old Choose a sheen (8.1: sheens come from scoops)',
      {
        action: 'interact',
        seenFocus: { stationId: 'sheen-supply', slot: null, action: 'chooseSheen' },
        sheen: 'matte',
      },
    ],
    [
      'a sheen case (8.1: no more sheen units)',
      {
        action: 'interact',
        seenFocus: { stationId: 'cartridge-rack', slot: null, action: 'takeSupply' },
        supply: 'semiGloss',
      },
    ],
    [
      'a scoop with a focus',
      {
        action: 'baseScoop',
        seenFocus: { stationId: 'base-station', slot: 0, action: 'openMixer' },
      },
    ],
    [
      'an unknown supply at a warehouse shelf',
      {
        action: 'interact',
        seenFocus: { stationId: 'cartridge-rack', slot: null, action: 'takeSupply' },
        supply: 'gold',
      },
    ],
    [
      'a supply that is not a name',
      {
        action: 'interact',
        seenFocus: { stationId: 'cartridge-rack', slot: null, action: 'takeSupply' },
        supply: ['yellow'],
      },
    ],
    [
      'an unavailable focus',
      {
        action: 'interact',
        seenFocus: { stationId: 'can-supply', slot: null, action: 'unavailable' },
      },
    ],
  ])('refuses %s', (_, fields) => {
    expect(decodeInput({ seq: 5, moveX: 0, moveY: 0, ...fields })).toBeNull()
  })

  it('carries a mixer lock and what it pours in snapshots, and refuses broken ones', () => {
    const game = openGame(1)
    const lock = {
      stationId: 'mixer-1',
      slot: 0,
      canId: 'can-1',
      pouring: 'white' as const,
      flow: { ingredient: 'white' as const, level: 1000 },
    }
    const can = { ...mixerCan(), state: 'mixing' as const, ounces: toOunces({ white: 0.1 }) }
    const state: GameState = {
      ...game,
      players: game.players.map((p) => (p.id === 'p1' ? { ...p, mixerLock: lock } : p)),
      cans: [{ ...can, cost: materialCost(can) }],
      nextCanId: 2,
    }
    const { layout, ...rest } = state
    const json = (value: unknown) => JSON.parse(JSON.stringify(value))
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const withLock = (mixerLock: unknown) => ({
      ...rest,
      players: rest.players.map((p) => (p.id === 'p1' ? { ...p, mixerLock } : p)),
    })
    const broken = [
      withLock({ ...lock, pouring: 'gold' }),
      withLock({ ...lock, pouring: undefined }),
      withLock({ ...lock, stationId: 'shelf-1' }),
      withLock({ ...lock, canId: 'can-7' }),
      // 5.11: the flow is an ingredient and a level from 1 to the full rate, and what poured on
      // the last tick is what flows.
      withLock({ ...lock, flow: undefined }),
      withLock({ ...lock, flow: { ingredient: 'white', level: 0 } }),
      withLock({ ...lock, flow: { ingredient: 'white', level: 1001 } }),
      withLock({ ...lock, flow: { ingredient: 'white', level: 2.5 } }),
      withLock({ ...lock, flow: { ingredient: 'gold', level: 500 } }),
      withLock({ ...lock, flow: { ingredient: 'blue', level: 500 } }),
      withLock({ ...lock, flow: null }),
      withLock({ ...lock, flow: 'white' }),
      // A flow into a base with no pigments yet can't be: a flow only starts with a pour.
      { ...withLock({ ...lock, pouring: null }), cans: [mixerCan()] },
      // Pouring into a can with no pigments in it yet can't be: a pour always leaves paint.
      { ...withLock(lock), cans: [mixerCan()] },
      // 8.1: water and resin pour only at the base station.
      withLock({ ...lock, pouring: 'water', flow: { ingredient: 'water', level: 1000 } }),
      // Two players at one panel.
      { ...rest, players: rest.players.map((p) => ({ ...p, mixerLock: lock })) },
    ]
    broken.forEach((bad, i) =>
      expect(decodeSnapshotState(json(bad), layout), `case ${i}`).toBeNull()
    )
    // A pour waiting for the player's next input: flowing, but nothing went in on the last tick.
    const waiting = withLock({ ...lock, pouring: null })
    expect(decodeSnapshotState(json(waiting), layout)).toEqual(waiting)
    // 8.1: a lock at the base station, pouring resin into a base.
    const baseLock = {
      stationId: 'base-station',
      slot: 0,
      canId: 'can-1',
      pouring: 'resin' as const,
      flow: { ingredient: 'resin' as const, level: 1000 },
    }
    const base = { ...emptyCanContents(), state: 'base' as const, water: 100, resin: 10 }
    const atBase = {
      ...withLock(baseLock),
      cans: [
        {
          ...base,
          cost: materialCost(base),
          id: 'can-1',
          location: { kind: 'slot' as const, stationId: 'base-station', slot: 0 },
          assignment: null,
        },
      ],
    }
    expect(decodeSnapshotState(json(atBase), layout)).toEqual(atBase)
    for (const bad of [
      withLock({ ...baseLock, pouring: 'white', flow: { ingredient: 'white', level: 1000 } }),
      { ...atBase, cans: [{ ...atBase.cans[0], ...mixedBaseContents('matte') }] },
    ]) {
      expect(decodeSnapshotState(json(bad), layout)).toBeNull()
    }
  })

  it('never merges or drops a tick of a pour easing to a stop (5.11)', () => {
    const queue = createGuestInputQueue({
      holdTicks: 3,
      maxQueued: 2,
      drainAfterTicks: 1,
      maxHeld: 64,
    })
    const tail = { moveX: 0, moveY: 0, action: 'none', seenFocus: null, flowing: true } as const
    for (let seq = 1; seq <= 6; seq++) queue.push({ ...tail, seq })
    // Backed up past `maxQueued`, yet every tail tick is used, one a tick.
    for (let seq = 1; seq <= 6; seq++) {
      expect(queue.next()).toEqual({ moveX: 0, moveY: 0, action: 'none' })
      expect(queue.ack).toBe(seq)
    }
    // Nothing waiting: a filled-in tick, on which the pour waits.
    expect(queue.next()).toMatchObject({ missing: true })
  })

  it('never repeats, merges or drops held canister ticks when the input queue catches up', () => {
    const queue = createGuestInputQueue({
      holdTicks: 3,
      maxQueued: 10,
      drainAfterTicks: 1,
      maxHeld: 64,
    })
    queue.push({ seq: 1, moveX: 0, moveY: 0, action: 'none', seenFocus: null, pour: 'white' })
    queue.push({ seq: 2, moveX: 0, moveY: 0, action: 'none', seenFocus: null, pour: 'white' })
    queue.push({ seq: 3, moveX: 1, moveY: 0, action: 'mixerTake', seenFocus: null })
    queue.push({ seq: 4, moveX: 1, moveY: 0, action: 'none', seenFocus: null })
    // Backed up, but each tick of pouring is used on its own tick, and the last one isn't
    // merged with the command after it (the sim would run the command first).
    expect(queue.next()).toMatchObject({ pour: 'white', action: 'none' })
    expect(queue.next()).toMatchObject({ pour: 'white', action: 'none' })
    // The command can go with plain movement after it.
    expect(queue.next()).toMatchObject({ action: 'mixerTake' })
    expect(queue.next()).not.toHaveProperty('pour')
    // Nothing waiting: movement repeats for a moment, a canister key never does.
    expect(queue.next()).not.toHaveProperty('pour')
  })

  it('pours every queued tick before the command after it, through the sim', () => {
    const lock = { stationId: 'mixer-1', slot: 0, canId: 'can-1', pouring: null, flow: null }
    const base = withPlayers(AT_MIXER, ASIDE, [mixerCan()])
    const start: GameState = {
      ...base,
      players: base.players.map((p) => (p.id === 'p1' ? { ...p, mixerLock: lock } : p)),
    }
    const run = (inputs: Omit<GuestInput, 'seq' | 'seenFocus'>[]) => {
      const queue = createGuestInputQueue({
        holdTicks: 0,
        maxQueued: 10,
        drainAfterTicks: 1,
        maxHeld: 64,
      })
      inputs.forEach((input, i) => queue.push({ seenFocus: null, ...input, seq: i + 1 }))
      let state = start
      for (let i = 0; i < inputs.length + 2; i++) state = tick(state, { p1: queue.next() })
      return state
    }
    const pour = { moveX: 0, moveY: 0, action: 'none', pour: 'white' } as const
    // Pour, pour, Empty: the second pour lands before the can is emptied, not after.
    const emptied = run([pour, pour, { moveX: 0, moveY: 0, action: 'mixerEmpty' }])
    expect(emptied.cans[0].ounces.white).toBe(0)
    // Poured from the mixer's canister (5.10), easing in (5.11); Empty cuts the flow.
    // Two held ticks from still: 0.02 + 0.02 oz (8.5: from 0.03 + 0.04, as the mixer pours half
    // as fast).
    const twoTicks = 4
    expect(emptied.front.canisters[0].ounces.white).toBe(
      start.front.canisters[0].ounces.white - twoTicks
    )
    // Pour, pour, Take: both pours are in the can taken, and the flow stops with it.
    const taken = run([pour, pour, { moveX: 0, moveY: 0, action: 'mixerTake' }])
    expect(taken.cans[0].location).toEqual({ kind: 'player', playerId: 'p1' })
    expect(taken.cans[0].ounces.white).toBe(twoTicks)
  })

  it('pours the same through the queue whenever the inputs arrive, tail included (5.11)', () => {
    const lock = { stationId: 'mixer-1', slot: 0, canId: 'can-1', pouring: null, flow: null }
    const base = withPlayers(AT_MIXER, ASIDE, [mixerCan()])
    const start: GameState = {
      ...base,
      players: base.players.map((p) => (p.id === 'p1' ? { ...p, mixerLock: lock } : p)),
    }
    const pour = { moveX: 0, moveY: 0, action: 'none', pour: 'white' } as const
    const tail = { moveX: 0, moveY: 0, action: 'none', flowing: true } as const
    const inputs: Omit<GuestInput, 'seq' | 'seenFocus'>[] = [
      ...Array.from({ length: 20 }, () => pour),
      ...Array.from({ length: 8 }, () => tail),
    ]
    /** Runs the inputs through the host's queue, `arrive(i)` saying how many have arrived by tick i. */
    const run = (arrive: (tick: number) => number) => {
      const queue = createGuestInputQueue({
        holdTicks: 3,
        maxQueued: 4,
        drainAfterTicks: 2,
        maxHeld: 64,
      })
      let state = start
      let sent = 0
      for (let i = 0; i < 120; i++) {
        for (; sent < Math.min(inputs.length, arrive(i)); sent++) {
          queue.push({ seenFocus: null, ...inputs[sent], seq: sent + 1 })
        }
        state = tick(state, { p1: queue.next() })
      }
      return state
    }
    const steady = run((i) => i + 1)
    expect(steady.cans[0].ounces.white).toBe(easedPourUnits(20, pourUnitsPerTick()))
    // In bursts with gaps (the host fills in `missing` ticks), all at once, or late.
    for (const arrive of [
      (i: number) => Math.floor(i / 5) * 5,
      (i: number) => (i < 40 ? 0 : 99),
      (i: number) => Math.max(0, i - 30),
      (i: number) => (i % 7 < 3 ? i : i - 4),
    ]) {
      expect(run(arrive).cans[0].ounces).toEqual(steady.cans[0].ounces)
    }
  })

  it('keeps panel commands when the input queue catches up', () => {
    const queue = createGuestInputQueue({
      holdTicks: 3,
      maxQueued: 10,
      drainAfterTicks: 1,
      maxHeld: 64,
    })
    queue.push({ seq: 1, moveX: 0, moveY: 0, action: 'mixerEmpty', seenFocus: null })
    queue.push({ seq: 2, moveX: 1, moveY: 0, action: 'none', seenFocus: null })
    queue.push({ seq: 3, moveX: 1, moveY: 0, action: 'none', seenFocus: null })
    // Backed up: the first two inputs are used together, keeping the first one's command.
    expect(queue.next()).toMatchObject({ moveX: 1, action: 'mixerEmpty' })
  })
})

describe('the mixer in networked play', () => {
  it('lets the guest prepare a base at the base station: water, resin and scoops', async () => {
    const state = withPlayers(ASIDE, AT_BASE, [
      {
        id: 'can-1',
        ...emptyCanContents(),
        location: { kind: 'player', playerId: 'p2' },
        assignment: null,
      },
    ])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 40 } })
    await pair.run(200)
    expect(pair.guest.getHud().focus?.action).toBe('place')
    // Placing the empty can opens the base station's panel at once.
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(mixerLockOf(pair.host.state, 'p2')).toMatchObject({ stationId: 'base-station' })
    expect(pair.guest.getHud().mixer).toMatchObject({
      kind: 'base',
      canId: 'can-1',
      state: 'empty',
    })
    pair.guest.setPour('water')
    await pair.run(TICK_MS * 20)
    pair.guest.setPour(null)
    await pair.run(400)
    pair.guest.setPour('resin')
    await pair.run(TICK_MS * 20)
    pair.guest.setPour(null)
    await pair.run(400)
    for (let i = 0; i < 2; i++) {
      pair.guest.sendPanel({ kind: 'baseScoop' })
      await pair.run(TICK_MS * 3)
    }
    await pair.run(300)
    const can = pair.host.state.cans[0]
    const holds = Array.from({ length: 80 }, (_, n) => easedPourUnits(n + 1, pourUnitsPerTick()))
    expect(can).toMatchObject({ state: 'base', scoops: 2, sheen: null })
    expect(holds).toContain(can.water)
    expect(holds).toContain(can.resin)
    // Resin and powder from the base station's canister and hopper (8.4); water is free.
    expect(pair.host.state.stock).toEqual(state.stock)
    expect(pair.host.state.front).toEqual({
      ...state.front,
      resin: state.front.resin - can.resin,
      powder: state.front.powder - 2,
    })
    expect(pair.guest.getFrame().current.front).toEqual(pair.host.state.front)
    expect(pair.guest.getHud().mixer).toMatchObject({
      water: can.water,
      resin: can.resin,
      scoops: 2,
      scoopSheen: 'satin',
      pouring: null,
    })
    expect(pair.guest.getFrame().current.cans[0]).toEqual(can)
    // Take the can: the guest walks off with the base, as the host has it.
    pair.guest.sendPanel({ kind: 'mixerTake' })
    await pair.run(300)
    expect(pair.guest.getHud().mixer).toBeNull()
    expect(pair.host.state.cans[0]).toEqual({
      ...can,
      location: { kind: 'player', playerId: 'p2' },
    })
    expect(pair.guest.getFrame().current.cans).toEqual(pair.host.state.cans)
    expect(pair.guest.getFrame().current.stock).toEqual(pair.host.state.stock)
  })

  it('holds the guest in place at the panel, and pours on the host for as long as it holds a canister', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 50 } })
    await pair.run(200)
    expect(pair.guest.getHud().focus?.action).toBe('openMixer')
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(mixerLockOf(pair.host.state, 'p2')).not.toBeNull()
    expect(pair.guest.getHud().mixer).toMatchObject({
      kind: 'mixer',
      canId: 'can-1',
      sheen: 'matte',
    })
    // Held in place, on the host and in the guest's own prediction.
    const before = positionOf(pair.guest.getFrame().current, 'p2')
    pair.guestKeys.walk(0, 1)
    await pair.run(300)
    expect(positionOf(pair.guest.getFrame().current, 'p2')).toEqual(before)
    expect(positionOf(pair.host.state, 'p2')).toEqual(before)
    pair.guestKeys.walk(0, 0)
    // Hold White: the guest sees its can fill at once (predicted), ahead of the host.
    pair.guest.setPour('white')
    await pair.run(TICK_MS * 6)
    const predicted = pair.guest.getHud().mixer?.ounces.white ?? 0
    expect(predicted).toBeGreaterThan(pair.host.state.cans[0].ounces.white)
    expect(pair.guest.getHud().mixer?.pouring).toBe('white')
    await pair.run(TICK_MS * 24)
    pair.guest.setPour(null)
    pair.guest.setPour('yellow')
    await pair.run(TICK_MS * 10)
    pair.guest.setPour(null)
    await pair.run(400)
    // Every held tick poured exactly once on the host, easing in and out (5.11), and both
    // sides agree.
    const poured = pair.host.state.cans[0].ounces
    const holds = Array.from({ length: 80 }, (_, n) => easedPourUnits(n + 1, pourUnitsPerTick()))
    expect(holds).toContain(poured.white)
    expect(holds).toContain(poured.yellow)
    // 8.5: at least 0.75 oz (from 1.5), as the mixer pours half as fast.
    expect(poured.white).toBeGreaterThanOrEqual(toOunces({ white: 0.75 }).white)
    expect(pair.guest.getFrame().current.cans[0].ounces).toEqual(poured)
    expect(pair.guest.getHud().mixer?.ounces).toEqual(poured)
    expect(pair.guest.getHud().mixer?.pouring).toBeNull()
    expect(pair.host.state.front.canisters[0].ounces.white).toBe(
      state.front.canisters[0].ounces.white - poured.white
    )
    // Take the can: the guest walks off with it.
    pair.guest.sendPanel({ kind: 'mixerTake' })
    await pair.run(300)
    expect(pair.guest.getHud().mixer).toBeNull()
    expect(pair.host.state.cans[0].location).toEqual({ kind: 'player', playerId: 'p2' })
  })

  it('predicts the guest’s eased pour tick by tick as the host makes it, over a jittery link', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const pair = await netGamePair({
      initialState: state,
      conditions: { latencyMs: 150, jitterMs: 120, seed: 3 },
    })
    await pair.run(400)
    pair.guestKeys.press('interact')
    await pair.run(800)
    expect(mixerLockOf(pair.host.state, 'p2')).not.toBeNull()
    // The guest's newest input number, from what it sends.
    let seq = 0
    const send = pair.guestEnd.send.bind(pair.guestEnd)
    pair.guestEnd.send = (message: string) => {
      const sent = JSON.parse(message) as { t: string; input?: { seq: number } }
      if (sent.t === 'input' && sent.input) seq = sent.input.seq
      send(message)
    }
    /** The guest's predicted White after each of its inputs, and every sample in order. */
    const predicted = new Map<number, number>()
    const samples: number[] = []
    const sample = () => {
      const white = pair.guest.getHud().mixer?.ounces.white
      if (white === undefined) return
      predicted.set(seq, white)
      samples.push(white)
    }
    pair.guest.setPour('white')
    await pair.run(TICK_MS * 10, 5, sample)
    pair.guest.setPour(null)
    await pair.run(1500, 5, sample)
    // Never runs backwards while it pours and trails off.
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i], `sample ${i}`).toBeGreaterThanOrEqual(samples[i - 1])
    }
    // At every input number the host has used, the host's can holds what the guest predicted.
    let compared = 0
    for (const message of pair.hostSent) {
      if (message?.t !== 'snapshot') continue
      const guess = predicted.get(message.ack)
      if (guess === undefined) continue
      const can = message.state.cans.find((c) => c.id === 'can-1')
      expect(can?.ounces.white, `input ${message.ack}`).toBe(guess)
      compared++
    }
    expect(compared).toBeGreaterThan(10)
    const total = pair.host.state.cans[0].ounces.white
    expect(total).toBe(easedPourUnits(10, pourUnitsPerTick()))
    expect(samples.at(-1)).toBe(total)
  })

  it('lands an eased guest pour, tail included, where the guest predicted, over a jittery link', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const pair = await netGamePair({
      initialState: state,
      conditions: { latencyMs: 60, jitterMs: 80, seed: 7 },
    })
    await pair.run(300)
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(mixerLockOf(pair.host.state, 'p2')).not.toBeNull()
    for (const [ingredient, ms] of [
      ['white', 800],
      ['blue', 300],
      ['white', 200],
    ] as const) {
      pair.guest.setPour(ingredient)
      await pair.run(ms)
      pair.guest.setPour(null)
      // Still pouring on the guest's own panel just after letting go.
      await pair.run(TICK_MS)
      expect(pair.guest.getHud().mixer?.pouring).toBe(ingredient)
      // The tail has run out on the guest's panel before the host has caught up.
      await pair.run(TICK_MS * 9)
      expect(pair.guest.getHud().mixer).toMatchObject({ pouring: null, flow: 0 })
    }
    const predicted = pair.guest.getHud().mixer?.ounces
    await pair.run(1500)
    expect(pair.host.state.cans[0].ounces).toEqual(predicted)
    expect(pair.guest.getHud().mixer?.ounces).toEqual(predicted)
    expect(mixerLockOf(pair.host.state, 'p2')).toMatchObject({ pouring: null, flow: null })
  })

  it('lets both players use the mixer, one at a time', async () => {
    const state = withPlayers(AT_MIXER, { x: 3500, y: 3100 }, [mixerCan()])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 40 } })
    await pair.run(200)
    // The host opens it; the guest is told it's in use.
    pair.hostKeys.press('interact')
    await pair.run(200)
    expect(pair.host.getHud().mixer).not.toBeNull()
    pair.guestKeys.walk(0, -1)
    await pair.run(150)
    pair.guestKeys.walk(0, 0)
    await pair.run(150)
    expect(pair.guest.getHud().focus).toMatchObject({
      action: 'unavailable',
      reason: 'Your partner is using the mixer.',
    })
    pair.guestKeys.press('interact')
    await pair.run(200)
    expect(mixerLockOf(pair.host.state, 'p2')).toBeNull()
    // The host pours some White, leaves the panel and walks off; the guest tops the can up.
    pair.host.setPour('white')
    await pair.run(TICK_MS * 10)
    pair.host.setPour(null)
    pair.host.sendPanel({ kind: 'mixerCancel' })
    await pair.run(TICK_MS * 2)
    pair.hostKeys.walk(1, 0)
    await pair.run(400)
    pair.hostKeys.walk(0, 0)
    const white = pair.host.state.cans[0].ounces.white
    expect(white).toBeGreaterThan(0)
    pair.guestKeys.walk(0, -1)
    await pair.run(150)
    pair.guestKeys.walk(0, 0)
    await pair.run(150)
    expect(pair.guest.getHud().focus?.action).toBe('openMixer')
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(pair.guest.getHud().mixer?.ounces.white).toBe(white)
    pair.guest.setPour('blue')
    await pair.run(TICK_MS * 10)
    pair.guest.setPour(null)
    await pair.run(400)
    const blue = pair.host.state.cans[0].ounces.blue
    expect(blue).toBeGreaterThan(0)
    expect(pair.guest.getFrame().current.cans[0].ounces).toEqual(pair.host.state.cans[0].ounces)
  })

  it('draws the can at the guest’s own panel as predicted, never coming up short', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 60 } })
    await pair.run(200)
    pair.guestKeys.press('interact')
    await pair.run(300)
    pair.guest.setPour('white')
    let last = 0
    let shrank = false
    await pair.run(TICK_MS * 20, 5, () => {
      const drawn = pair.guest.getFrame().current.cans[0].ounces.white
      if (drawn < last) shrank = true
      last = drawn
    })
    pair.guest.setPour(null)
    expect(shrank).toBe(false)
    expect(last).toBeGreaterThan(0)
  })

  it('lets go of a guest who drops while at the panel', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const pair = await netGamePair({ initialState: state })
    await pair.run(200)
    pair.guestKeys.press('interact')
    await pair.run(200)
    expect(mixerLockOf(pair.host.state, 'p2')).not.toBeNull()
    pair.host.detach()
    expect(mixerLockOf(pair.host.state, 'p2')).toBeNull()
  })

  it('starts a continued game with nobody at a panel', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const locked: GameState = {
      ...state,
      players: state.players.map((p) => ({
        ...p,
        mixerLock:
          p.id === 'p2'
            ? { stationId: 'mixer-1', slot: 0, canId: 'can-1', pouring: null, flow: null }
            : null,
      })),
    }
    const pair = await netGamePair({ initialState: locked })
    expect(mixerLockOf(pair.host.state, 'p2')).toBeNull()
  })
})

describe('cansForGuestFrame', () => {
  it('takes the can at the guest’s own panel from its latest (predicted) state', () => {
    const can = mixerCan()
    const predicted = { ...can, state: 'mixing' as const, ounces: toOunces({ white: 1 }) }
    expect(cansForGuestFrame([can], [predicted], 'p2')).toEqual([can])
    expect(cansForGuestFrame([can], [predicted], 'p2', 'can-1')).toEqual([predicted])
  })
})
