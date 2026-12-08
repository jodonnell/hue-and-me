import type { Outcome } from './cans'
import { CONFIG, secondsToTicks, type Config } from './config'
import { daySchedule, openTicks } from './demand'
import { log } from './log'
import { releaseAllMixerLocks } from './mixer'
import { applyReview, defaultDiscards } from './review'
import type { DayState, DayStep, GameState, PlayerId, StoreStats } from './types'

/*
 * The business day (the Days spec, decided for Task 3): before opening, both players mark ready
 * and the host confirms, then a short countdown; the store is open for `openSeconds` (customers
 * arrive only now, on the day's schedule from `demand.ts`); after hours for `afterHoursSeconds`
 * (no arrivals; customers inside keep waiting and players keep working); then lights out:
 * production stops, every customer still inside walks out (unserved ones count as lost, their
 * set-aside cans go back to plain finished paint where they are, and collection spots clear),
 * and once they're out (or after `lightsOutSeconds`) the results show. From the results both
 * mark ready again and the host confirms to go on to the next day's before opening. At the
 * results players also make the round-end review (which cans are kept; see `review.ts`), carried
 * out once when the host confirms.
 *
 * Production only happens while `open` or `after hours`: in every other phase nobody can
 * interact (players can still walk around), mixers stop pouring and shakers and lids keep their
 * progress, so a can left in a machine carries on from where it was the next day.
 *
 * The timer counts ticks, so it stops whenever the game does (a pause or menu stops ticks).
 * Ready marks come in as player commands (`dayReady`); confirming is the host's alone, so it is a
 * function the host's session calls (`confirmDay`), never a guest command.
 */

/** Plain zero totals. */
export function zeroStats(): StoreStats {
  return {
    cansSold: 0,
    sales: 0,
    tips: 0,
    customersServed: 0,
    customersLost: 0,
    materialCost: 0,
    waste: 0,
    fulfilmentTicks: 0,
    satisfaction: 0,
  }
}

/** Adds `delta` to both the lifetime totals and the day's. */
export function addStats(state: GameState, delta: Partial<StoreStats>): GameState {
  const add = (stats: StoreStats): StoreStats => {
    const next = { ...stats }
    for (const key of Object.keys(delta) as (keyof StoreStats)[]) next[key] += delta[key] ?? 0
    return next
  }
  return { ...state, stats: add(state.stats), day: { ...state.day, stats: add(state.day.stats) } }
}

/** Day `number`, before opening: nobody ready, no countdown, fresh day totals. */
export function newDay(number: number, seed: number): DayState {
  return {
    number: Math.max(1, Math.floor(Number.isFinite(number) ? number : 1)),
    phase: 'beforeOpening',
    ticksLeft: null,
    ready: [],
    arrivals: [],
    stats: zeroStats(),
    seed: seed >>> 0,
    discard: [],
  }
}

/** True while players can work: the store is open, or after hours. */
export function productionOpen(state: Pick<GameState, 'day'>): boolean {
  return state.day.phase === 'open' || state.day.phase === 'afterHours'
}

/** True when players may mark themselves ready: before opening (no countdown yet), or results. */
export function dayAwaitsReady(day: Readonly<DayState>): boolean {
  return (day.phase === 'beforeOpening' && day.ticksLeft === null) || day.phase === 'results'
}

/** The step players can mark themselves ready for now, or `null` when it's no time for one. */
export function dayStep(day: Readonly<DayState>): DayStep | null {
  if (!dayAwaitsReady(day)) return null
  return { day: day.number, step: day.phase === 'results' ? 'next' : 'open' }
}

/** Whether two steps are the same. */
export function sameDayStep(a: DayStep | null | undefined, b: DayStep | null | undefined): boolean {
  return !!a && !!b && a.day === b.day && a.step === b.step
}

/**
 * Marks `playerId` ready (or not) to open or to go on. Ignored at any other time, and, given the
 * step the mark was made for (`readyFor`), at any other step: a press that arrives late (after
 * the host confirmed) never counts for the next step.
 */
export function setDayReady(
  state: GameState,
  playerId: PlayerId,
  ready: boolean,
  readyFor?: DayStep
): GameState {
  const { day } = state
  if (!dayAwaitsReady(day) || !state.players.some((p) => p.id === playerId)) return state
  if (readyFor !== undefined && !sameDayStep(readyFor, dayStep(day))) return state
  if (day.ready.includes(playerId) === ready) return state
  const marks = new Set(ready ? [...day.ready, playerId] : day.ready.filter((p) => p !== playerId))
  const ordered = state.players.map((p) => p.id).filter((id) => marks.has(id))
  return { ...state, day: { ...day, ready: ordered } }
}

/** Why the host can't confirm right now, or `null` if they can. */
export function confirmDayProblem(state: GameState): string | null {
  const { day } = state
  if (!dayAwaitsReady(day)) {
    return day.phase === 'beforeOpening' ? 'The store is about to open.' : 'The day is under way.'
  }
  if (!state.players.every((p) => day.ready.includes(p.id))) return 'Both players must be ready.'
  return null
}

/**
 * Carries out the round-end review (see `review.ts`) and records what it threw away as waste in
 * today's and the lifetime totals, once: the review is empty afterwards. Only at lights out (with
 * the review the results would start with) or the results; any other time it changes nothing.
 */
export function settleReview(state: GameState, config: Config = CONFIG): GameState {
  const { phase } = state.day
  if (phase !== 'results' && phase !== 'lightsOut') return state
  const discard = phase === 'results' ? state.day.discard : defaultDiscards(state, config)
  const { state: reviewed, wasted } = applyReview(state, discard, config)
  return wasted > 0 ? addStats(reviewed, { waste: wasted }) : reviewed
}

/**
 * The host confirms: before opening, the countdown starts (the store opens at once with no
 * countdown configured) and the ready marks are done with; from the results, the round-end
 * review is carried out (`settleReview`) and the next day's before opening follows. Refused
 * unless every player is ready (see `confirmDayProblem`).
 */
export function confirmDay(state: GameState, config: Config = CONFIG): Outcome<GameState> {
  const problem = confirmDayProblem(state)
  if (problem) return { ok: false, reason: problem }
  if (state.day.phase === 'results') {
    log.info('Next day', { day: state.day.number + 1 })
    const reviewed = settleReview(state, config)
    return {
      ok: true,
      value: { ...reviewed, day: newDay(state.day.number + 1, state.day.seed) },
    }
  }
  if (config.days.countdownSeconds <= 0) return { ok: true, value: openStore(state, config) }
  const ticksLeft = secondsToTicks(config.days.countdownSeconds, config)
  return { ok: true, value: { ...state, day: { ...state.day, ticksLeft, ready: [] } } }
}

/** The store opens now: the open timer starts and the day's customers are scheduled. */
export function openStore(state: GameState, config: Config = CONFIG): GameState {
  const arrivals = daySchedule(state.day.seed, state.day.number, config).map((a) => ({
    tick: state.tick + a.tick,
    cans: a.cans,
  }))
  log.info('Store open', { day: state.day.number, customers: arrivals.length })
  return {
    ...state,
    day: { ...state.day, phase: 'open', ticksLeft: openTicks(config), ready: [], arrivals },
  }
}

/**
 * Lights out: every customer still inside who hasn't been served walks out and counts as lost
 * (no other penalty); their orders close and the cans set aside for them become plain finished
 * paint where they are; collection spots clear; anyone at a mixer panel is let go (their pour,
 * if already started, waits in the mixer for tomorrow); started disposals are dropped.
 */
export function turnLightsOut(state: GameState, config: Config = CONFIG): GameState {
  const staying = state.customers.filter((c) => c.phase !== 'leaving')
  const lostOrders = new Set(
    staying.flatMap((c) => (c.orderNumber === null ? [] : [c.orderNumber]))
  )
  log.info('Lights out', { day: state.day.number, lost: staying.length })
  const next: GameState = {
    ...releaseAllMixerLocks(state),
    customers: state.customers.map((c) =>
      c.phase === 'leaving'
        ? c
        : {
            ...c,
            phase: 'leaving',
            exit: 'angry',
            waitSpot: null,
            collectSpot: null,
            ordering: null,
            moving: false,
          }
    ),
    orders: state.orders.filter((o) => !lostOrders.has(o.number)),
    cans: state.cans.map((c) =>
      c.assignment && lostOrders.has(c.assignment.order)
        ? { ...c, state: 'finished', assignment: null }
        : c
    ),
    day: {
      ...state.day,
      phase: 'lightsOut',
      ticksLeft: secondsToTicks(config.days.lightsOutSeconds, config),
      arrivals: [],
    },
  }
  const players = next.players.map((p) => (p.disposalConfirm ? { ...p, disposalConfirm: null } : p))
  return addStats({ ...next, players }, { customersLost: staying.length })
}

/**
 * The results: anyone still walking out is gone, and nobody is ready yet. Their orders went at
 * lights out; any can still set aside for an order becomes plain finished paint, as there. The
 * round-end review starts with completed paint kept as far as the shelf has room
 * (`defaultDiscards`).
 */
function showResults(state: GameState, config: Config): GameState {
  log.info('Day over', { day: state.day.number, ...state.day.stats })
  const cans = state.cans.map((c): typeof c =>
    c.assignment ? { ...c, state: 'finished', assignment: null } : c
  )
  const discard = defaultDiscards({ cans, layout: state.layout }, config)
  return {
    ...state,
    customers: [],
    orders: [],
    cans,
    day: { ...state.day, phase: 'results', ticksLeft: null, ready: [], arrivals: [], discard },
  }
}

/**
 * One tick of the day's clock, run at the end of `tick`: the countdown, open and after hours
 * timers run down and move the day on when they reach 0; lights out ends once every customer has
 * walked out (or its time is up).
 */
export function advanceDay(state: GameState, config: Config = CONFIG): GameState {
  const { day } = state
  if (day.ticksLeft === null) return state
  const ticksLeft = Math.max(0, day.ticksLeft - 1)
  const counted: GameState = { ...state, day: { ...day, ticksLeft } }
  switch (day.phase) {
    case 'beforeOpening':
      return ticksLeft === 0 ? openStore(counted, config) : counted
    case 'open':
      if (ticksLeft > 0) return counted
      log.info('Doors closed', { day: day.number, notArrived: day.arrivals.length })
      return {
        ...counted,
        day: {
          ...counted.day,
          phase: 'afterHours',
          ticksLeft: secondsToTicks(config.days.afterHoursSeconds, config),
          arrivals: [],
        },
      }
    case 'afterHours':
      return ticksLeft === 0 ? turnLightsOut(counted, config) : counted
    case 'lightsOut':
      return ticksLeft === 0 || state.customers.length === 0
        ? showResults(counted, config)
        : counted
    case 'results':
      return state
  }
}

/** Whole seconds left on the day's timer (rounded up), or `null` with no timer running. */
export function daySecondsLeft(day: Readonly<DayState>, config: Config = CONFIG): number | null {
  return day.ticksLeft === null ? null : Math.ceil(day.ticksLeft / config.tickRate)
}
