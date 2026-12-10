import {
  CONFIG,
  customerQueue,
  queueSpots,
  stressArrival,
  tick,
  type Config,
  type GameState,
} from '@/src/sim'
import { NET_CONFIG } from '@/src/net/config'
import { openGame, SIMULATION } from './simHelpers'

const nodeProcess = (
  globalThis as {
    process?: {
      env: Record<string, string | undefined>
      cpuUsage(): { user: number; system: number }
    }
  }
).process
const env = nodeProcess?.env

/**
 * Milliseconds of CPU this process has used. The benchmark times the sim by this rather than the
 * wall clock: while the whole suite runs on every core (or the machine is busy with other work),
 * the wall clock also counts the time the test sat waiting for a core. `cpuUsage` counts every
 * thread in the process, so this is the test's own CPU only while each test file has a process
 * to itself: Vitest's default `forks` pool (with `threads`, other files' work would count too).
 */
function cpuMs(): number {
  const usage = nodeProcess!.cpuUsage()
  return (usage.user + usage.system) / 1000
}

/** The dev stress fill (5.7, `&stress=N`): N customers in the store at once. */
const STRESS: Config = { ...CONFIG, debug: { ...CONFIG.debug, stressCustomers: 30 } }

function run(state: GameState, ticks: number, config: Config): GameState {
  let next = state
  for (let i = 0; i < ticks; i++) next = tick(next, {}, config)
  return next
}

describe('stress fill (dev only)', () => {
  it('is off in the shipped config', () => {
    expect(CONFIG.debug.stressCustomers).toBe(0)
    const state = openGame(3)
    expect(stressArrival(state, CONFIG)).toBe(state)
    const later = run(state, 400, CONFIG)
    expect(later.customers.length).toBeLessThanOrEqual(CONFIG.customers.maxInStore)
  })

  it('fills the store to 30: a full queue, everyone else waiting with an order', () => {
    const state = run(openGame(3), 600, STRESS)
    expect(state.customers).toHaveLength(30)
    const queue = customerQueue(state)
    expect(queue.length).toBe(queueSpots(state.layout).length)
    const waiting = state.customers.filter((c) => c.phase === 'waiting')
    expect(waiting.length).toBe(30 - queue.length)
    for (const c of waiting) {
      expect(c.orderNumber).not.toBeNull()
      expect(c.waitSpot).not.toBeNull()
    }
    // Every wait spot is someone's alone.
    const spots = new Set(waiting.map((c) => `${c.waitSpot?.x},${c.waitSpot?.y}`))
    expect(spots.size).toBe(waiting.length)
    expect(state.orders.filter((o) => o.status === 'open')).toHaveLength(waiting.length)
  })

  it('keeps 30 in the store while it is open, and stops once it closes', SIMULATION, () => {
    let state = run(openGame(5), 600, STRESS)
    let lowest = Infinity
    for (let i = 0; i < 1500; i++) {
      state = tick(state, {}, STRESS)
      if (state.day.phase === 'open') lowest = Math.min(lowest, state.customers.length)
    }
    expect(lowest).toBe(30)
    const closed = { ...state, day: { ...state.day, phase: 'afterHours' as const } }
    expect(stressArrival({ ...closed, customers: [] }, STRESS).customers).toHaveLength(0)
  })

  it('never keeps more than its limit, which fits in a snapshot', () => {
    expect(CONFIG.debug.maxStressCustomers).toBeLessThanOrEqual(NET_CONFIG.maxCustomers)
    const many: Config = { ...CONFIG, debug: { ...CONFIG.debug, stressCustomers: 1000 } }
    const state = run(openGame(3), 300, many)
    expect(state.customers.length).toBeLessThanOrEqual(CONFIG.debug.maxStressCustomers)
  })

  it('runs ticks with 30 customers far faster than real time (benchmark)', SIMULATION, () => {
    const full = run(openGame(7), 600, STRESS)
    expect(full.customers.length).toBe(30)
    const ticks = 1000
    const start = cpuMs()
    run(full, ticks, STRESS)
    const seconds = (cpuMs() - start) / 1000
    const perSecond = ticks / seconds
    if (env?.STRESS_REPORT) console.log(`sim: ${perSecond.toFixed(0)} ticks/s, 30 customers`)
    // The game needs 20 ticks a second; a generous floor so a slow CI machine never flakes.
    expect(perSecond).toBeGreaterThan(10 * CONFIG.tickRate)
  })
})
