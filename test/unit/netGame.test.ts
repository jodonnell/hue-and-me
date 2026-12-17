import { NET_CONFIG } from '../../src/net'
import {
  CONFIG,
  canInSlot,
  carriedCan,
  emptyCanContents,
  toUnits,
  type Can,
  type GameState,
} from '../../src/sim'
import { netGamePair, positionOf } from './netGameHelpers'
import { openGame } from './simHelpers'

const TICK_MS = 1000 / CONFIG.tickRate

/** A new game with both players standing in front of the front counter and cans in its slots. */
function atCounter(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  slots: number[]
): GameState {
  const game = openGame(1)
  const cans: Can[] = slots.map((slot, i) => ({
    id: `can-${i + 1}`,
    ...emptyCanContents(),
    location: { kind: 'slot', stationId: 'front-counter', slot },
    assignment: null,
  }))
  return {
    ...game,
    players: game.players.map((p) => ({ ...p, ...(p.id === 'p1' ? p1 : p2) })),
    cans,
    nextCanId: cans.length + 1,
  }
}

/** A new game with one player holding a can at the disposal bin, the other out of the way. */
function holding(id: 'p1' | 'p2'): GameState {
  const game = openGame(1)
  return {
    ...game,
    players: game.players.map((p) =>
      p.id === id ? { ...p, x: 12500, y: 2400 } : { ...p, x: 5500, y: 5500 }
    ),
    cans: [
      {
        id: 'can-1',
        ...emptyCanContents(),
        location: { kind: 'player', playerId: id },
        assignment: null,
      },
    ],
    nextCanId: 2,
  }
}

describe('networked play', () => {
  it('ticks the host from timers alone, so a hidden tab (no animation frames) keeps going', async () => {
    const pair = await netGamePair()
    await pair.run(1000)
    // No getFrame (animation frame) call at all: the timer did every tick.
    expect(pair.host.getFrame().current.tick).toBeGreaterThanOrEqual(CONFIG.tickRate - 1)
    expect(pair.guest.getFrame().current.tick).toBeGreaterThan(CONFIG.tickRate - 3)
  })

  it('moves the host player on its next tick, with no added latency', async () => {
    const pair = await netGamePair({ conditions: { latencyMs: 150 } })
    const start = positionOf(pair.host.getFrame().current, 'p1')
    pair.hostKeys.walk(1, 0)
    await pair.run(TICK_MS, TICK_MS)
    expect(positionOf(pair.host.getFrame().current, 'p1').x).toBeGreaterThan(start.x)
  })

  it('predicts the guest at once and converges to the host under latency and jitter', async () => {
    const pair = await netGamePair({ conditions: { latencyMs: 80, jitterMs: 40, seed: 3 } })
    await pair.run(400)
    const start = positionOf(pair.guest.getFrame().current, 'p2')

    // The guest walks north (away from the desk) for a while; the host walks west.
    pair.guestKeys.walk(0, -1)
    pair.hostKeys.walk(-1, 0)
    let last = start.y
    let backwards = 0
    await pair.run(TICK_MS * 2, 5)
    // Moved on screen before any snapshot could have answered (round trip is 160 ms or more).
    expect(positionOf(pair.guest.getFrame().current, 'p2').y).toBeLessThan(start.y)
    await pair.run(500, 5, () => {
      const y = positionOf(pair.guest.getFrame().current, 'p2').y
      if (y > last) backwards++
      last = y
    })
    // Ahead of what the host has seen of it.
    expect(positionOf(pair.guest.getFrame().current, 'p2').y).toBeLessThan(
      positionOf(pair.host.getFrame().current, 'p2').y
    )
    // Corrections never pull the guest back while walking.
    expect(backwards).toBe(0)

    pair.guestKeys.walk(0, 0)
    pair.hostKeys.walk(0, 0)
    await pair.run(1000)
    const hostState = pair.host.getFrame().current
    const guestFrame = pair.guest.getFrame()
    expect(positionOf(guestFrame.current, 'p2')).toEqual(positionOf(hostState, 'p2'))
    // The partner, drawn from snapshots, has caught up with the host too.
    expect(positionOf(guestFrame.current, 'p1')).toEqual(positionOf(hostState, 'p1'))
    expect(positionOf(guestFrame.previous, 'p1')).toEqual(positionOf(hostState, 'p1'))
    expect(positionOf(hostState, 'p2').y).toBeLessThan(start.y)
  })

  it('converges when the guest walks into its partner', async () => {
    // p1 stands still right below the guest's path; the guest walks into it and keeps pushing.
    const game = openGame(1)
    const p1 = positionOf(game, 'p1')
    const p2 = positionOf(game, 'p2')
    const pair = await netGamePair({ conditions: { latencyMs: 60, jitterMs: 20, seed: 9 } })
    await pair.run(300)
    expect(p2.x).toBeGreaterThan(p1.x)
    pair.guestKeys.walk(-1, 0)
    let jumps = 0
    let last = positionOf(pair.guest.getFrame().current, 'p2').x
    await pair.run(1500, 5, () => {
      const x = positionOf(pair.guest.getFrame().current, 'p2').x
      if (x > last) jumps++
      last = x
    })
    // Pressed against the partner, the guest holds still instead of jittering.
    expect(jumps).toBe(0)
    const host = pair.host.getFrame().current
    expect(positionOf(pair.guest.getFrame().current, 'p2')).toEqual(positionOf(host, 'p2'))
    expect(positionOf(host, 'p2').x - positionOf(host, 'p1').x).toBe(2 * CONFIG.playerHalfSize)
  })

  it('lets the host settle a can both players grab: the host was first', async () => {
    const state = atCounter({ x: 5100, y: 5500 }, { x: 5900, y: 5500 }, [1])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 70 } })
    await pair.run(300)
    expect(pair.guest.getHud().focus).toMatchObject({ stationId: 'front-counter', slot: 1 })
    pair.guestKeys.press('interact')
    pair.hostKeys.press('interact')
    let guestEverCarried = false
    await pair.run(800, 5, () => {
      if (pair.guest.getHud().carrying) guestEverCarried = true
    })
    const host = pair.host.getFrame().current
    expect(carriedCan(host, 'p1')?.id).toBe('can-1')
    expect(carriedCan(host, 'p2')).toBeUndefined()
    // The guest never showed the can in its hands, and now sees it with the host.
    expect(guestEverCarried).toBe(false)
    expect(carriedCan(pair.guest.getFrame().current, 'p1')?.id).toBe('can-1')
  })

  it('lets the host settle a can both players grab: the guest was first', async () => {
    const state = atCounter({ x: 5100, y: 5500 }, { x: 5900, y: 5500 }, [1])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 70 } })
    await pair.run(300)
    pair.guestKeys.press('interact')
    await pair.run(120) // the guest's press reaches the host and is used
    pair.hostKeys.press('interact')
    await pair.run(600)
    const host = pair.host.getFrame().current
    expect(carriedCan(host, 'p2')?.id).toBe('can-1')
    expect(carriedCan(host, 'p1')).toBeUndefined()
    expect(pair.guest.getHud().carrying?.id).toBe('can-1')
  })

  it('lets the host settle a can both players grab in the same host tick', async () => {
    const state = atCounter({ x: 5100, y: 5500 }, { x: 5900, y: 5500 }, [1])
    const pair = await netGamePair({ initialState: state })
    await pair.run(300)
    // Hold the guest's press back until just after a host tick (ticks fall on multiples of the
    // tick length), then press on the host too: both reach the host's next tick together.
    pair.guestKeys.press('interact')
    const arrival = 300 + 2.5 * TICK_MS
    pair.network.stall(arrival)
    await pair.run(arrival - 300)
    expect(pair.host.getFrame().current.cans[0].location.kind).toBe('slot')
    pair.hostKeys.press('interact')
    await pair.run(500)
    const host = pair.host.getFrame().current
    // The host runs players in order, p1 first: the host gets it, the guest's press is refused.
    expect(carriedCan(host, 'p1')?.id).toBe('can-1')
    expect(carriedCan(host, 'p2')).toBeUndefined()
    expect(carriedCan(pair.guest.getFrame().current, 'p1')?.id).toBe('can-1')
  })

  it('rejects a guest command whose focus changed before it reached the host', async () => {
    // Cans in slots 1 and 2. The guest aims at slot 1, the nearer one; the host takes that can
    // first. Without the focus check the guest's late press would take slot 2's can instead.
    const state = atCounter({ x: 5200, y: 5500 }, { x: 5900, y: 5500 }, [1, 2])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 80 } })
    await pair.run(300)
    expect(pair.guest.getHud().focus).toMatchObject({ slot: 1, action: 'pickUp' })
    pair.hostKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(800)
    const host = pair.host.getFrame().current
    expect(carriedCan(host, 'p1')?.id).toBe('can-1')
    expect(carriedCan(host, 'p2')).toBeUndefined()
    expect(canInSlot(host, 'front-counter', 2)?.id).toBe('can-2')
    // The guest's prompt now points at the other can, and a fresh press takes it.
    expect(pair.guest.getHud().focus).toMatchObject({ slot: 2, action: 'pickUp' })
    pair.guestKeys.press('interact')
    await pair.run(500)
    expect(carriedCan(pair.host.getFrame().current, 'p2')?.id).toBe('can-2')
  })

  it('shows both players carrying, placing and throwing away cans', async () => {
    const state = atCounter({ x: 5100, y: 5500 }, { x: 5900, y: 5500 }, [1])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 50 } })
    await pair.run(300)
    // The host picks the can up and puts it into slot 0; the guest takes it from there.
    pair.hostKeys.press('interact')
    await pair.run(200)
    pair.hostKeys.walk(-1, 0)
    await pair.run(TICK_MS * 4)
    pair.hostKeys.walk(0, 0)
    pair.hostKeys.press('interact')
    await pair.run(400)
    expect(canInSlot(pair.guest.getFrame().current, 'front-counter', 0)?.id).toBe('can-1')
    pair.hostKeys.walk(-1, 0)
    await pair.run(TICK_MS * 6)
    pair.hostKeys.walk(0, 0)
    pair.guestKeys.walk(-1, 0)
    await pair.run(TICK_MS * 8)
    pair.guestKeys.walk(0, 0)
    await pair.run(300)
    expect(pair.guest.getHud().focus).toMatchObject({ slot: 0, action: 'pickUp' })
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(carriedCan(pair.host.getFrame().current, 'p2')?.id).toBe('can-1')
    expect(pair.guest.getHud().carrying?.id).toBe('can-1')
  })

  it('lets the guest take the last empty can, once, and shows both the stock running out', async () => {
    const game = openGame(1)
    const state: GameState = {
      ...game,
      players: game.players.map((p) =>
        p.id === 'p2' ? { ...p, x: 1500, y: 2400 } : { ...p, x: 5500, y: 5500 }
      ),
      front: { ...game.front, emptyCans: 1 },
    }
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 60 } })
    await pair.run(300)
    expect(pair.guest.getHud().focus).toMatchObject({ stationId: 'can-supply', action: 'takeCan' })
    pair.guestKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(500)
    for (const side of [pair.host, pair.guest]) {
      const current = side.getFrame().current
      expect(current.cans).toHaveLength(1)
      expect(carriedCan(current, 'p2')?.state).toBe('empty')
      expect(current.front.emptyCans).toBe(0)
    }
    expect(pair.guest.getHud().carrying?.state).toBe('empty')
  })

  it('lets the guest throw a can away, confirming once the host has armed the bin', async () => {
    const state = holding('p2')
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 60 } })
    await pair.run(300)
    expect(pair.guest.getHud().focus).toMatchObject({
      stationId: 'disposal-bin',
      action: 'dispose',
    })
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(pair.guest.getHud().focus?.action).toBe('confirmDispose')
    expect(pair.host.getFrame().current.cans).toHaveLength(1)
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(pair.host.getFrame().current.cans).toEqual([])
    expect(pair.guest.getFrame().current.cans).toEqual([])
    expect(pair.guest.getHud().carrying).toBeNull()
  })

  it('lets the guest throw a can away with a quick double press', async () => {
    const pair = await netGamePair({ initialState: holding('p2'), conditions: { latencyMs: 60 } })
    await pair.run(300)
    pair.guestKeys.press('interact')
    await pair.run(TICK_MS)
    // The host's confirm hasn't come back yet: the guest still sees "throw away".
    expect(pair.guest.getHud().focus?.action).toBe('dispose')
    pair.guestKeys.press('interact')
    await pair.run(500)
    expect(pair.host.getFrame().current.cans).toEqual([])
    expect(pair.guest.getHud().carrying).toBeNull()
  })

  it("keeps a can in the partner's hands on the guest's screen until the partner gets there", async () => {
    const state = atCounter({ x: 5500, y: 5500 }, { x: 9500, y: 4500 }, [])
    const withCan = {
      ...state,
      cans: [
        {
          id: 'can-1',
          ...emptyCanContents(),
          location: { kind: 'player' as const, playerId: 'p1' as const },
          assignment: null,
        },
      ],
      nextCanId: 2,
    }
    const pair = await netGamePair({ initialState: withCan })
    await pair.run(300)
    pair.hostKeys.press('interact')
    const seen: string[] = []
    await pair.run(400, 5, () => {
      const host = pair.host.getFrame().current.cans[0].location.kind
      const guest = pair.guest.getFrame().current.cans[0].location.kind
      const last = seen[seen.length - 1]
      const now = `${host}/${guest}`
      if (now !== last) seen.push(now)
    })
    // The host puts it down first; the guest draws it in p1's hands a little longer.
    expect(seen).toEqual(['player/player', 'slot/player', 'slot/slot'])
  })

  it("highlights the guest's focus from the newest snapshot, not the drawn cans", async () => {
    const state = atCounter({ x: 5100, y: 5500 }, { x: 5900, y: 5500 }, [1])
    const pair = await netGamePair({ initialState: state })
    await pair.run(300)
    pair.hostKeys.press('interact')
    let checked = 0
    await pair.run(300, 5, () => {
      const frame = pair.guest.getFrame()
      expect(frame.focus).toEqual(
        pair.guest.getHud().focus && {
          stationId: pair.guest.getHud().focus?.stationId,
          slot: pair.guest.getHud().focus?.slot,
          action: pair.guest.getHud().focus?.action,
        }
      )
      checked++
    })
    expect(checked).toBeGreaterThan(0)
    expect(pair.guest.getFrame().focus).toBeNull()
  })

  it('sends the layout once and keeps the guest layout object between snapshots', async () => {
    const pair = await netGamePair({ conditions: { latencyMs: 30 } })
    await pair.run(200)
    const layout = pair.guest.getFrame().current.layout
    pair.guestKeys.walk(0, 1)
    await pair.run(500)
    expect(pair.guest.getFrame().current.layout).toBe(layout)
    expect(pair.guest.getFrame().previous.layout).toBe(layout)
    const snapshots = pair.hostSent.filter((m) => m?.t === 'snapshot')
    expect(snapshots.length).toBeGreaterThan(10)
    expect(snapshots.filter((m) => m?.t === 'snapshot' && m.layout !== null)).toHaveLength(1)
  })

  it('skips snapshots on a slow link so the guest still gets recent state', async () => {
    // About 2 KB/s: a twentieth of what 20 snapshots a second need (the first snapshot, with the
    // layout and the warehouse from day 1, is about 17 KB).
    const charsPerMs = 2
    const pair = await netGamePair({ conditions: { latencyMs: 40, charsPerMs } })
    pair.guestKeys.walk(0, -1)
    pair.hostKeys.walk(-1, 0)
    const seconds = 15
    await pair.run(seconds * 1000, 10)
    const snapshots = pair.hostSent.filter((m) => m?.t === 'snapshot')
    const size = JSON.stringify(snapshots[snapshots.length - 1]).length
    const hostTick = pair.host.getFrame().current.tick
    // No more was sent than the link could carry (plus one backlog's worth).
    expect(snapshots.length).toBeLessThan(hostTick / 3)
    expect(snapshots.length * size).toBeLessThan(
      seconds * 1000 * charsPerMs + NET_CONFIG.snapshotSkipBufferedBytes + 20000
    )
    // The guest's newest snapshot is at most about one backlog behind, not ever further.
    const backlogMs = (NET_CONFIG.snapshotSkipBufferedBytes + 2 * size) / charsPerMs + 40
    const backlogTicks = backlogMs / TICK_MS
    const guestTick = pair.guest.getFrame().current.tick
    expect(hostTick - guestTick).toBeLessThan(backlogTicks)
  })

  it('gets back to a short input delay after a stall', async () => {
    const pair = await netGamePair({ conditions: { latencyMs: 40 } })
    pair.guestKeys.walk(0, -1)
    await pair.run(500)
    const lastAck = () => {
      const snapshots = pair.hostSent.filter((m) => m?.t === 'snapshot')
      const newest = snapshots[snapshots.length - 1]
      return newest?.t === 'snapshot' ? newest.ack : 0
    }
    const steady = pair.newestInput() - lastAck()
    expect(steady).toBeLessThanOrEqual(1)
    pair.network.stall(pair.clock.now() + 600)
    await pair.run(600)
    // The burst arrives; within a second the host is using inputs as they come again.
    await pair.run(1000)
    const lags: number[] = []
    await pair.run(1000, TICK_MS, () => lags.push(pair.newestInput() - lastAck()))
    expect(Math.max(...lags)).toBeLessThanOrEqual(steady + 1)
  })

  it('catches up after a stall delivers a burst of inputs and snapshots', async () => {
    const pair = await netGamePair({ conditions: { latencyMs: 40 } })
    await pair.run(200)
    pair.guestKeys.walk(0, 1)
    pair.network.stall(pair.clock.now() + 600)
    await pair.run(600)
    pair.guestKeys.walk(0, 0)
    await pair.run(1200)
    const host = pair.host.getFrame().current
    expect(positionOf(pair.guest.getFrame().current, 'p2')).toEqual(positionOf(host, 'p2'))
  })
})

describe('restocking online (5.10)', () => {
  /** The state with p2 put at a spot, p1 parked out of the way and nobody due. */
  const placed = (state: GameState, at: { x: number; y: number }): GameState => ({
    ...state,
    day: { ...state.day, arrivals: [] },
    players: state.players.map((p) =>
      p.id === 'p2' ? { ...p, ...at, facingX: 0, facingY: -1 } : { ...p, x: 5500, y: 5500 }
    ),
  })
  const AT_CAN_CASES = { x: 14500, y: 2400 }
  const AT_RACK = { x: 18500, y: 2400 }
  const AT_CANS = { x: 1500, y: 2400 }
  const AT_MIXER = { x: 4500, y: 2400 }
  const carrying = (state: GameState) => state.players.find((p) => p.id === 'p2')?.carrying

  it('lets the guest fetch a case and a cartridge and put them up front, once each', async () => {
    const game = openGame(1)
    const start: GameState = placed(
      {
        ...game,
        front: {
          ...game.front,
          emptyCans: 2,
          canisters: game.front.canisters.map((c, i) =>
            i === 0 ? { ...c, ounces: { ...c.ounces, yellow: 600 } } : c
          ),
        },
      },
      AT_CAN_CASES
    )
    const warehouse = start.stock

    // Take a case of empty cans at the warehouse shelf (no picker: it holds one thing).
    let pair = await netGamePair({ initialState: start, conditions: { latencyMs: 50 } })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({ action: 'takeSupply' })
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(carrying(pair.host.state)).toBe('emptyCans')
    expect(pair.guest.getHud().carryingSupply).toBe('emptyCans')
    expect(pair.host.state.stock).toEqual(warehouse)

    // Unload it at the can supply: exactly the 4 missing cans leave the warehouse.
    pair = await netGamePair({
      initialState: placed(pair.host.state, AT_CANS),
      conditions: { latencyMs: 50 },
    })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({ action: 'unloadCase' })
    pair.guestKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(400)
    for (const state of [pair.host.state, pair.guest.getFrame().current]) {
      expect(carrying(state)).toBeNull()
      expect(state.front.emptyCans).toBe(CONFIG.front.emptyCans)
      expect(state.stock.emptyCans).toBe(warehouse.emptyCans - (CONFIG.front.emptyCans - 2))
    }

    // A Yellow cartridge: Interact at the rack opens the picker; the choice is sent with it.
    pair = await netGamePair({
      initialState: placed(pair.host.state, AT_RACK),
      conditions: { latencyMs: 50 },
    })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({ action: 'takeSupply' })
    pair.guestKeys.press('interact')
    await pair.run(100)
    expect(pair.guest.getHud().supplyPicker?.kind).toBe('cartridgeRack')
    expect(carrying(pair.host.state)).toBeNull()
    pair.guest.sendPanel({ kind: 'takeSupply', supply: 'yellow' })
    await pair.run(400)
    expect(pair.guest.getHud().supplyPicker).toBeNull()
    expect(carrying(pair.host.state)).toBe('yellow')

    // Install it: 16 oz from the warehouse, the 6 oz left in the canister lost (once).
    pair = await netGamePair({
      initialState: placed(pair.host.state, AT_MIXER),
      conditions: { latencyMs: 50 },
    })
    await pair.run(200)
    const waste = pair.host.state.stats.waste
    expect(pair.guest.getHud().focus).toMatchObject({ action: 'installCartridge' })
    pair.guestKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(400)
    for (const state of [pair.host.state, pair.guest.getFrame().current]) {
      expect(carrying(state)).toBeNull()
      expect(state.front.canisters[0].ounces.yellow).toBe(toUnits(CONFIG.front.canisterOunces))
      expect(state.stock.ounces.yellow).toBe(
        warehouse.ounces.yellow - toUnits(CONFIG.front.canisterOunces)
      )
    }
    expect(pair.host.state.stats.waste).toBe(waste + 6 * 1)
  })

  it('lets the guest fetch resin and powder for the base station, once each (8.4)', async () => {
    const AT_BASE_SHELF = { x: 16500, y: 2400 }
    const AT_BASE = { x: 2500, y: 2400 }
    const game = openGame(1)
    // 8.5: the warehouse given a full starting stock of resin and powder (48 oz and 60 scoops),
    // since the bigger canister and hopper (32 oz and 48 scoops, from 16 and 24) need more than
    // the 16 oz and 12 scoops a new game leaves there.
    const start = placed(
      {
        ...game,
        front: { ...game.front, resin: 400, powder: 5 },
        stock: {
          ...game.stock,
          resin: toUnits(CONFIG.startingStock.resin),
          powder: CONFIG.startingStock.powder,
        },
      },
      AT_BASE_SHELF
    )
    const warehouse = start.stock
    const waste = start.stats.waste
    const resinFull = toUnits(CONFIG.front.resinOunces)
    const hopperFull = CONFIG.front.powderScoops
    expect(warehouse.resin).toBeGreaterThan(resinFull)
    expect(warehouse.powder).toBeGreaterThan(hopperFull - 5)

    // A resin cartridge from the base shelf's picker, installed at the base station.
    let pair = await netGamePair({ initialState: start, conditions: { latencyMs: 50 } })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({ action: 'takeSupply' })
    pair.guestKeys.press('interact')
    await pair.run(100)
    expect(pair.guest.getHud().supplyPicker).toMatchObject({
      kind: 'baseShelf',
      options: [
        { id: 'resin', stock: warehouse.resin, fillsTo: resinFull },
        { id: 'powder', stock: warehouse.powder, fillsTo: hopperFull },
      ],
    })
    pair.guest.sendPanel({ kind: 'takeSupply', supply: 'resin' })
    await pair.run(400)
    expect(carrying(pair.host.state)).toBe('resin')
    pair = await netGamePair({
      initialState: placed(pair.host.state, AT_BASE),
      conditions: { latencyMs: 50 },
    })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({ action: 'installCartridge' })
    pair.guestKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(400)
    for (const state of [pair.host.state, pair.guest.getFrame().current]) {
      expect(carrying(state)).toBeNull()
      expect(state.front.resin).toBe(resinFull)
      expect(state.stock.resin).toBe(warehouse.resin - resinFull)
    }
    // The 4 oz left in the canister lost, once.
    expect(pair.host.state.stats.waste).toBe(waste + 4 * CONFIG.pricing.resinCostPerOunce)

    // A bag of powder: only what the hopper is missing leaves the warehouse.
    pair = await netGamePair({
      initialState: placed(pair.host.state, AT_BASE_SHELF),
      conditions: { latencyMs: 50 },
    })
    await pair.run(200)
    pair.guestKeys.press('interact')
    await pair.run(100)
    pair.guest.sendPanel({ kind: 'takeSupply', supply: 'powder' })
    await pair.run(400)
    expect(carrying(pair.host.state)).toBe('powder')
    pair = await netGamePair({
      initialState: placed(pair.host.state, AT_BASE),
      conditions: { latencyMs: 50 },
    })
    await pair.run(200)
    expect(pair.guest.getHud().focus).toMatchObject({ action: 'unloadCase' })
    pair.guestKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(400)
    for (const state of [pair.host.state, pair.guest.getFrame().current]) {
      expect(carrying(state)).toBeNull()
      expect(state.front.powder).toBe(hopperFull)
      expect(state.stock.powder).toBe(warehouse.powder - (hopperFull - 5))
    }
  })
})
