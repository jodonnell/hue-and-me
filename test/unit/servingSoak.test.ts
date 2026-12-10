import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  createGame,
  openStore,
  createRng,
  customerSettled,
  deskClaims,
  entrances,
  findFocus,
  finishedCanContents,
  isCustomerTile,
  nextInt,
  queueSpots,
  tick,
  type Can,
  type Config,
  type Customer,
  type GameState,
  type RngState,
  type TickInputs,
  type TilePoint,
} from '@/src/sim'
import { SIMULATION_TIMEOUT_MS, testCan } from './simHelpers'

/*
 * Serving across the desk under load (2.12): customers arrive faster than they can be served,
 * so the queue stays full while others walk up to collection spots, collect and leave, and
 * people give up and walk out. Some paint is set out on the front counter for customers to take
 * by themselves (4.4). Whatever happens, no two customers share a tile or a collection spot,
 * nobody is sent to a spot another customer stands on, nobody is stuck away from where they're
 * heading, orders keep being taken, and every can that leaves the game is a can sold.
 */

const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2

/**
 * Arrivals every 4 s or so over a 10-minute open period (the queue is always full); short queue
 * patience so people give up.
 */
const BUSY: Config = {
  ...CONFIG,
  days: {
    ...CONFIG.days,
    openSeconds: 600,
    firstArrivalSeconds: 1,
    demand: [{ fromDay: 1, cans: { min: 200, max: 200 } }],
  },
  customers: {
    ...CONFIG.customers,
    queuePatienceSeconds: 30,
    productionPatienceSeconds: [40, 40, 40, 40],
    orderSize: { min: 1, max: 2 },
  },
}

/** p1 takes orders at the register; p2 hands paint over behind the pickup area and counter. */
const AT_REGISTER = { x: center(1), y: 5600 }
const BEHIND_PICKUP = { x: 3500, y: 5600 }
/** Where p2 can stand behind the desk: at each pickup slot and counter slot. */
const SERVING_XS = [2333, 3000, 3667, 4500, 5500, 6500, 7500]

function sameTile(a: TilePoint, b: TilePoint) {
  return a.x === b.x && a.y === b.y
}

/** Where a customer should be heading (what `customers.ts` walks them to). */
function goalOf(state: GameState, customer: Customer, queueIndex: number): TilePoint | null {
  const spots = queueSpots(state.layout)
  switch (customer.phase) {
    case 'queueing':
      return spots[Math.min(queueIndex, spots.length - 1)]
    case 'ordering':
      return null
    case 'waiting':
      return customer.collectSpot ?? customer.waitSpot
    case 'leaving': {
      const doors = entrances(state.layout, BUSY).map((d) => d.tile)
      const distance = (t: TilePoint) =>
        Math.abs(t.x - customer.tile.x) + Math.abs(t.y - customer.tile.y)
      return doors.reduce((best, t) => (distance(t) < distance(best) ? t : best))
    }
  }
}

/**
 * Paint for an open order's next undelivered item: in the pickup area, set out on a front counter
 * slot, or p2 holds it.
 */
function supply(state: GameState, rng: RngState): { state: GameState; rng: RngState } {
  const roll = nextInt(rng, 0, 3)
  const busy = new Set([
    ...state.cans.flatMap((c) => (c.assignment ? [c.assignment.order] : [])),
    ...deskClaims(state, BUSY).map((c) => c.order),
  ])
  const order = state.orders.find((o) => o.status === 'open' && !busy.has(o.number))
  if (!order) return { state, rng: roll.rng }
  const item = order.items.findIndex((i) => i.status !== 'delivered')
  if (item < 0) return { state, rng: roll.rng }
  const { color, sheen } = order.items[item]
  const id = `can-${state.nextCanId}`
  const p2Holds = state.cans.some((c) => c.location.kind === 'player')
  let can: Can
  if (roll.value === 0 && !p2Holds) {
    can = testCan(id, { kind: 'player', playerId: 'p2' }, finishedCanContents(color, sheen))
  } else if (roll.value === 2) {
    const used = new Set(
      state.cans.flatMap((c) =>
        c.location.kind === 'slot' && c.location.stationId === 'front-counter'
          ? [c.location.slot]
          : []
      )
    )
    const slot = [0, 1, 2, 3].find((s) => !used.has(s))
    if (slot === undefined) return { state, rng: roll.rng }
    can = testCan(
      id,
      { kind: 'slot', stationId: 'front-counter', slot },
      finishedCanContents(color, sheen)
    )
  } else {
    const used = new Set(
      state.cans.flatMap((c) =>
        c.location.kind === 'slot' && c.location.stationId === 'pickup-area'
          ? [c.location.slot]
          : []
      )
    )
    const slot = [0, 1, 2].find((s) => !used.has(s))
    if (slot === undefined) return { state, rng: roll.rng }
    can = {
      ...testCan(
        id,
        { kind: 'slot', stationId: 'pickup-area', slot },
        { ...finishedCanContents(color, sheen), state: 'ready' }
      ),
      assignment: { order: order.number, item },
    }
  }
  return {
    state: { ...state, cans: [...state.cans, can], nextCanId: state.nextCanId + 1 },
    rng: roll.rng,
  }
}

function soak(seed: number, seconds: number) {
  const start = openStore(createGame(seed, BUSY), BUSY)
  let state: GameState = {
    ...start,
    players: start.players.map((p) => ({
      ...p,
      ...(p.id === 'p1' ? AT_REGISTER : BEHIND_PICKUP),
    })),
  }
  let rng = createRng(seed * 7919)
  const still = new Map<string, number>()
  let worstStuck = 0
  let served = 0
  let lost = 0
  let counterSales = 0
  const sharing = new Map<string, number>()
  let worstSharing = 0
  const ordersPerMinute: number[] = []
  let lastOrders = 0
  const ticks = seconds * BUSY.tickRate
  // Checked every tick with plain conditions, and `expect` only to report a failure: an `expect`
  // for each customer every tick cost about as much as the simulation itself.
  for (let t = 0; t < ticks; t++) {
    // Hand some paint over every few seconds.
    if (t % 60 === 0) {
      const next = supply(state, rng)
      state = next.state
      rng = next.rng
    }
    const inputs: TickInputs = {}
    if (findFocus(state, 'p1', BUSY)?.action === 'takeOrder') {
      inputs.p1 = { moveX: 0, moveY: 0, action: 'interact' }
    }
    // p2 steps (instantly) to wherever behind the desk a customer can be served, and serves, but
    // only for a second every 20 s, so collectors stand at the desk for a while.
    for (const x of t % 400 < 20 ? SERVING_XS : []) {
      const moved = {
        ...state,
        players: state.players.map((p) => (p.id === 'p2' ? { ...p, x, y: 5600 } : p)),
      }
      const action = findFocus(moved, 'p2', BUSY)?.action
      if (action === 'handOver' || action === 'deliver') {
        state = moved
        inputs.p2 = { moveX: 0, moveY: 0, action: 'interact' }
        break
      }
    }
    const before = state
    state = tick(state, inputs, BUSY)
    // Every can that left the game was sold, once.
    const ids = new Set(state.cans.map((c) => c.id))
    const gone = before.cans.filter((c) => !ids.has(c.id))
    const sold = state.stats.cansSold - before.stats.cansSold
    if (gone.length !== sold) expect(gone.length, `cans gone at ${t}`).toBe(sold)
    counterSales += gone.filter(
      (c) => c.location.kind === 'slot' && c.location.stationId === 'front-counter'
    ).length
    // Paint nobody waits for any more (a customer gave up): throw it away (as a player would).
    const claimed = new Set(deskClaims(state, BUSY).map((c) => c.canId))
    if (state.cans.some((c) => c.state === 'finished' && !claimed.has(c.id))) {
      state = {
        ...state,
        cans: state.cans.filter((c) => c.state !== 'finished' || claimed.has(c.id)),
      }
    }
    served = state.stats.customersServed
    lost = state.stats.customersLost

    // No two customers on one tile, nobody off the customer floor.
    // No two customers on one tile, except two passing each other (each heading for the tile the
    // other just left, see `walk` in customers.ts), and only for a moment; nobody off the
    // customer floor.
    for (const c of state.customers) {
      for (const o of state.customers) {
        if (o.id <= c.id || !sameTile(c.tile, o.tile)) continue
        const key = `${c.id}/${o.id}`
        // At least one of them is still stepping onto the tile.
        const passing = !customerSettled(c, BUSY) || !customerSettled(o, BUSY)
        if (!passing) expect.fail(`${key} share ${c.tile.x},${c.tile.y} at ${t}`)
        sharing.set(key, (sharing.get(key) ?? 0) + 1)
        worstSharing = Math.max(worstSharing, sharing.get(key)!)
      }
    }
    // No two collectors share a spot, and nobody is sent to a spot another customer stands on.
    const spots = state.customers.flatMap((c) => (c.collectSpot ? [c] : []))
    const spotKeys = new Set(spots.map((c) => `${c.collectSpot!.x},${c.collectSpot!.y}`))
    if (spotKeys.size !== spots.length) expect.fail(`two collectors share a spot at ${t}`)
    for (const c of spots) {
      const sent = before.customers.find((b) => b.id === c.id)?.collectSpot
      if (sent && sameTile(sent, c.collectSpot!)) continue
      // Newly sent this tick: the spot was free.
      const standing = before.customers.filter((o) => o.id !== c.id && o.phase !== 'leaving')
      if (standing.some((o) => sameTile(o.tile, c.collectSpot!))) {
        expect.fail(`${c.id} sent to an occupied spot at ${t}`)
      }
    }
    for (const c of state.customers) {
      if (!isCustomerTile(state.layout, c.tile.x, c.tile.y)) {
        expect.fail(`${c.id} off the customer floor at ${c.tile.x},${c.tile.y} at ${t}`)
      }
    }
    // Nobody stands still away from their goal for long.
    let queueIndex = 0
    for (const c of state.customers) {
      const index = c.phase === 'queueing' || c.phase === 'ordering' ? queueIndex++ : 0
      const goal = goalOf(state, c, index)
      const was = before.customers.find((b) => b.id === c.id)
      const moved = !was || was.x !== c.x || was.y !== c.y
      const atGoal = goal === null || (sameTile(c.tile, goal) && customerSettled(c, BUSY))
      const count = moved || atGoal ? 0 : (still.get(c.id) ?? 0) + 1
      still.set(c.id, count)
      worstStuck = Math.max(worstStuck, count)
    }
    if ((t + 1) % (60 * BUSY.tickRate) === 0) {
      ordersPerMinute.push(state.nextOrderNumber - 1 - lastOrders)
      lastOrders = state.nextOrderNumber - 1
    }
  }
  return { worstStuck, worstSharing, served, lost, counterSales, ordersPerMinute, state }
}

describe('serving across the desk under load', () => {
  it.each([1, 2, 3, 4, 5, 6])(
    'never jams the queue or the collection spots (seed %i)',
    (seed) => {
      const result = soak(seed, 8 * 60)
      // Nobody waits more than 10 s away from where they're going (a step around someone is quick).
      expect(result.worstStuck).toBeLessThan(10 * BUSY.tickRate)
      // Two customers passing each other overlap for under a second (a tile's step).
      expect(result.worstSharing).toBeLessThan(BUSY.tickRate)
      // Orders keep being taken every minute, and customers are both served and lost.
      expect(Math.min(...result.ordersPerMinute)).toBeGreaterThan(0)
      expect(result.served).toBeGreaterThan(0)
      expect(result.lost).toBeGreaterThan(0)
      // Customers took paint set out on the counter by themselves.
      expect(result.counterSales).toBeGreaterThan(0)
    },
    SIMULATION_TIMEOUT_MS
  )
})
