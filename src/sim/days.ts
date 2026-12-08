import type { Outcome } from './cans'
import { CONFIG, secondsToTicks, type Config } from './config'
import { daySchedule, openTicks } from './demand'
import { addStats, recordClosing, recordWaste, zeroStats } from './ledger'
import { log } from './log'
import { releaseAllMixerLocks } from './mixer'
import { buyCart, cartProblem } from './purchasing'
import { applyReview, defaultDiscards } from './review'
import type { DayState, DayStep, GameState, PlayerId } from './types'
import { earnDayUnlocks } from './unlocks'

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
 * out once when the host confirms. Before opening and at the results both players also fill a
 * shared shopping cart (see `purchasing.ts`), bought once when the host confirms.
 *
 * Production only happens while `open` or `after hours`: in every other phase nobody can
 * interact (players can still walk around), mixers stop pouring and shakers and lids keep their
 * progress, so a can left in a machine carries on from where it was the next day.
 *
 * The timer counts ticks, so it stops whenever the game does (a pause or menu stops ticks).
 * Ready marks come in as player commands (`dayReady`); confirming is the host's alone, so it is a
 * function the host's session calls (`confirmDay`), never a guest command.
 */

/** Day `number`, before opening: nobody ready, no countdown, fresh day totals. */
export function newDay(number: number, seed: number): DayState {
  return {
    number: Math.max(1, Math.floor(Number.isFinite(number) ? number : 1)),
    phase: 'beforeOpening',
    ticksLeft: null,
    ready: [],
    endVotes: [],
    arrivals: [],
    stats: zeroStats(),
    seed: seed >>> 0,
    discard: [],
    cart: [],
    newUnlocks: [],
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

/**
 * After hours of day `day`, marks `playerId` as wanting to end the day early (`vote`), or no
 * longer (4.4's "End day" button). Ignored at any other time or for another day, so a press that
 * arrives after lights out never counts. Once every player has chosen it, lights out comes at the
 * end of the tick (`advanceDay`); in solo the idle partner always has (see the session).
 */
export function setEndDayVote(
  state: GameState,
  playerId: PlayerId,
  vote: boolean,
  day: number
): GameState {
  const current = state.day
  if (current.phase !== 'afterHours' || current.number !== day) return state
  if (!state.players.some((p) => p.id === playerId)) return state
  if (current.endVotes.includes(playerId) === vote) return state
  const marks = new Set(
    vote ? [...current.endVotes, playerId] : current.endVotes.filter((p) => p !== playerId)
  )
  const ordered = state.players.map((p) => p.id).filter((id) => marks.has(id))
  log.info('End day vote', { playerId, vote, day })
  return { ...state, day: { ...current, endVotes: ordered } }
}

/** True after hours once every player has chosen to end the day early. */
export function everyoneEndsDay(state: Pick<GameState, 'day' | 'players'>): boolean {
  return (
    state.day.phase === 'afterHours' &&
    state.players.length > 0 &&
    state.players.every((p) => state.day.endVotes.includes(p.id))
  )
}

/** The customers still waiting (not leaving) who'd be lost if the lights went out now. */
export function customersStillWaiting(state: Pick<GameState, 'customers'>): number {
  return state.customers.filter((c) => c.phase !== 'leaving').length
}

/**
 * Why the host can't confirm right now, or `null` if they can: not waiting for ready marks, a
 * player not ready, or a cart that can't be bought (see `purchasing.ts`).
 */
export function confirmDayProblem(state: GameState, config: Config = CONFIG): string | null {
  const { day } = state
  if (!dayAwaitsReady(day)) {
    return day.phase === 'beforeOpening' ? 'The store is about to open.' : 'The day is under way.'
  }
  if (!state.players.every((p) => day.ready.includes(p.id))) return 'Both players must be ready.'
  // The tutorial's shop step is about buying something.
  if (state.tutorial?.step === 'shop' && day.cart.length === 0) {
    return 'Put something in the cart first.'
  }
  return cartProblem(state, day.cart, config)
}

/**
 * Carries out the round-end review (see `review.ts`), records what it threw away as waste in
 * today's and the lifetime totals and what it kept as the day's closing figures (`ledger.ts`),
 * once: the review is empty afterwards. Only at lights out (with the review the results would
 * start with) or the results; any other time it changes nothing.
 */
export function settleReview(state: GameState, config: Config = CONFIG): GameState {
  const { phase } = state.day
  if (phase !== 'results' && phase !== 'lightsOut') return state
  const discard = phase === 'results' ? state.day.discard : defaultDiscards(state, config)
  const { state: reviewed, wasted } = applyReview(state, discard, config)
  return recordClosing(recordWaste(reviewed, wasted), state.day.number, config)
}

/**
 * The host confirms: the shared cart is bought (`buyCart`: charged once, supplies delivered at
 * once). Before opening, the countdown then starts (the store opens at once with no countdown
 * configured) and the ready marks are done with; from the results, the round-end review is
 * carried out first (`settleReview`), the next day's before opening follows, and the cart is
 * bought as part of that day (its spending counts in the next day's totals, the day the supplies
 * are for), and then the new day's unlocks are earned (`earnDayUnlocks`). Refused, changing nothing, unless every player is ready and the cart can be bought
 * (see `confirmDayProblem`).
 */
export function confirmDay(state: GameState, config: Config = CONFIG): Outcome<GameState> {
  const problem = confirmDayProblem(state, config)
  if (problem) return { ok: false, reason: problem }
  if (state.day.phase === 'results') {
    log.info('Next day', { day: state.day.number + 1 })
    // The supplies are for the next day, so the purchase counts in its totals: the new day
    // starts with the cart, and buying it empties it.
    // Then the new day's unlocks, so tonight's purchases count towards them.
    const reviewed = settleReview(state, config)
    const next = newDay(state.day.number + 1, state.day.seed)
    const bought = buyCart({ ...reviewed, day: { ...next, cart: state.day.cart } }, config)
    return bought.ok ? { ok: true, value: earnDayUnlocks(bought.value, config) } : bought
  }
  const bought = buyCart(state, config)
  if (!bought.ok) return bought
  if (config.days.countdownSeconds <= 0) return { ok: true, value: openStore(bought.value, config) }
  const ticksLeft = secondsToTicks(config.days.countdownSeconds, config)
  return {
    ok: true,
    value: { ...bought.value, day: { ...bought.value.day, ticksLeft, ready: [] } },
  }
}

/**
 * The store opens now: the open timer starts and the day's customers are scheduled (in a
 * tutorial, none: its script brings them; see `tutorial.ts`).
 */
export function openStore(state: GameState, config: Config = CONFIG): GameState {
  const schedule = state.tutorial
    ? []
    : daySchedule(state.day.seed, state.day.number, state.unlocks, config)
  const arrivals = schedule.map((a) => ({
    tick: state.tick + a.tick,
    cans: a.cans,
  }))
  log.info('Store open', { day: state.day.number, customers: arrivals.length })
  return {
    ...state,
    day: {
      ...state.day,
      phase: 'open',
      ticksLeft: openTicks(config),
      ready: [],
      endVotes: [],
      arrivals,
      cart: [],
    },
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
      endVotes: [],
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
    day: {
      ...state.day,
      phase: 'results',
      ticksLeft: null,
      ready: [],
      arrivals: [],
      discard,
      cart: [],
    },
  }
}

/**
 * One tick of the day's clock, run at the end of `tick`: the countdown, open and after hours
 * timers run down and move the day on when they reach 0 (after hours also ends once every player
 * has chosen to end the day, `everyoneEndsDay`); lights out ends once every customer has walked
 * out (or its time is up).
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
      // The tutorial's clock doesn't run: nothing hurries the players.
      if (state.tutorial) return state
      if (ticksLeft > 0) return counted
      log.info('Doors closed', { day: day.number, notArrived: day.arrivals.length })
      return {
        ...counted,
        day: {
          ...counted.day,
          phase: 'afterHours',
          ticksLeft: secondsToTicks(config.days.afterHoursSeconds, config),
          endVotes: [],
          arrivals: [],
        },
      }
    case 'afterHours':
      if (ticksLeft > 0 && everyoneEndsDay(counted)) {
        log.info('Day ended early', { day: day.number, waiting: customersStillWaiting(state) })
      }
      return ticksLeft === 0 || everyoneEndsDay(counted) ? turnLightsOut(counted, config) : counted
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
