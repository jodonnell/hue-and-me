import { finishShaking, type Outcome } from './cans'
import { CONFIG, type Config } from './config'
import { cansValue, isCompletedPaint, keptValue, operatingProfit } from './ledger'
import { log } from './log'
import type { Can, CanReview, GameState, PlayerId, StoreLayout, StoreStats } from './types'

/*
 * The round-end review and the day's results (the Days, Pricing and Leftover paint specs).
 *
 * Review. At the results both players see every can in the store. Completed paint (finished, or
 * shaken and waiting in the shaker) must fit on the persistent shelf or be thrown away; every
 * other can (empty, in the mixer, on the lid station, sealed, still shaking, wherever it is) is
 * kept where it is or thrown away. The review is the list of cans marked to be thrown away
 * (`DayState.discard`); everything else is kept. When the results show, completed paint is kept
 * as far as the shelf has room (cans already on it first, then the rest in can order) and the
 * rest is marked to be thrown away; every other can is kept. Either player then changes marks
 * (`reviewCan`, validated here; a change clears both ready marks so both agree to the final
 * list), and marking a completed can to keep is refused while the shelf has no room for it. An
 * unfinished can kept on the shelf keeps its slot, so it takes room from completed paint.
 *
 * When the host confirms (`confirmDay`), the review is carried out once (`applyReview`): cans
 * marked are thrown away (their material cost is waste), and completed paint kept anywhere but
 * the shelf moves into the shelf's free slots (a shaken can coming out of the shaker is
 * finished). Kept unfinished cans stay where they are, so machines resume tomorrow.
 *
 * Results. The day's numbers come from the day's running totals (`DayState.stats`, see
 * `days.ts`), with the review's pending throw-aways counted as waste and the completed paint it
 * keeps as stored value, so the screen shows what confirming will record. Operating profit is
 * sales and tips less the material cost of the cans sold and the waste; stored paint keeps its
 * material value (it's neither a cost nor a profit until it's sold or thrown away), as do kept
 * unfinished cans (work in progress), and purchases are left out (see `ledger.ts`).
 */

function ok<T>(value: T): Outcome<T> {
  return { ok: true, value }
}

function refuse<T>(reason: string): Outcome<T> {
  return { ok: false, reason }
}

/** Every slot of every completed-paint shelf, in station then slot order. */
export function shelfSlots(layout: Pick<StoreLayout, 'stations'>): {
  stationId: string
  slot: number
}[] {
  return layout.stations
    .filter((s) => s.type === 'shelf')
    .flatMap((s) => Array.from({ length: s.slots }, (_, slot) => ({ stationId: s.id, slot })))
}

/** How many completed cans the shelf holds. */
export function shelfCapacity(layout: Pick<StoreLayout, 'stations'>): number {
  return shelfSlots(layout).length
}

/** True if the can sits on a completed-paint shelf. */
export function isOnShelf(can: Readonly<Pick<Can, 'location'>>, layout: StoreLayout): boolean {
  const { location } = can
  if (location.kind !== 'slot') return false
  return layout.stations.some((s) => s.id === location.stationId && s.type === 'shelf')
}

type ReviewState = Pick<GameState, 'cans' | 'layout'>

/**
 * Why a review (the cans marked `discard`) can't be carried out, or `null` if it can: the kept
 * completed paint and the kept unfinished cans on the shelf must fit in the shelf's slots.
 */
export function reviewProblem(
  state: ReviewState,
  discard: readonly string[],
  config: Config = CONFIG
): string | null {
  const thrown = new Set(discard)
  let needed = 0
  for (const can of state.cans) {
    if (thrown.has(can.id)) continue
    if (isCompletedPaint(can, config) || isOnShelf(can, state.layout)) needed++
  }
  const capacity = shelfCapacity(state.layout)
  if (needed <= capacity) return null
  return `The shelf holds ${capacity} cans: throw ${needed - capacity} more away.`
}

/**
 * The review the results start with: completed paint kept as far as the shelf has room (cans on
 * the shelf first, then the rest in can order), the rest marked to be thrown away; every other
 * can kept.
 */
export function defaultDiscards(state: ReviewState, config: Config = CONFIG): string[] {
  const onShelf = (c: Can) => isOnShelf(c, state.layout)
  const completed = state.cans.filter((c) => isCompletedPaint(c, config))
  const unfinishedOnShelf = state.cans.filter((c) => onShelf(c) && !isCompletedPaint(c, config))
  let room = Math.max(0, shelfCapacity(state.layout) - unfinishedOnShelf.length)
  const kept = new Set<string>()
  for (const can of [...completed.filter(onShelf), ...completed.filter((c) => !onShelf(c))]) {
    if (room <= 0) break
    kept.add(can.id)
    room--
  }
  return completed.filter((c) => !kept.has(c.id)).map((c) => c.id)
}

/** The review's discard list in can order, without ids of cans that aren't there. */
function inCanOrder(state: ReviewState, ids: ReadonlySet<string>): string[] {
  return state.cans.filter((c) => ids.has(c.id)).map((c) => c.id)
}

/**
 * A player keeps a can or marks it to be thrown away in the round-end review (see the top of the
 * file). Only at the results of the day the mark was made for; refused for a can that isn't there
 * or a completed can the shelf has no room for. A change clears both ready marks.
 */
export function reviewCan(
  state: GameState,
  playerId: PlayerId,
  review: Readonly<CanReview>,
  config: Config = CONFIG
): Outcome<GameState> {
  const { day } = state
  if (day.phase !== 'results') return refuse('The review is only at the end of the day.')
  if (review.day !== day.number) return refuse('That was for another day.')
  if (!state.players.some((p) => p.id === playerId)) return refuse('Unknown player.')
  if (!state.cans.some((c) => c.id === review.canId)) return refuse('That can is gone.')
  const marked = new Set(day.discard)
  if (marked.has(review.canId) !== review.keep) return ok(state)
  if (review.keep) marked.delete(review.canId)
  else marked.add(review.canId)
  const discard = inCanOrder(state, marked)
  if (review.keep) {
    const problem = reviewProblem(state, discard, config)
    if (problem) return refuse('The shelf is full: throw another can away first.')
  }
  log.info('Can reviewed', { playerId, canId: review.canId, keep: review.keep })
  return ok({ ...state, day: { ...day, discard, ready: [] } })
}

/** What carrying out a review did. */
export interface ReviewOutcome {
  state: GameState
  /** Material cost of the cans thrown away, in whole dollars. */
  wasted: number
  /** How many cans were thrown away. */
  thrown: number
}

/**
 * Carries out a review (see the top of the file): the cans in `discard` are thrown away, and
 * kept completed paint off the shelf moves into the shelf's free slots in can order. A completed
 * can with no room left (only if the review was over capacity, which `reviewCan` never allows)
 * is thrown away too and logged. Afterwards the review is empty. The caller records the waste.
 */
export function applyReview(
  state: GameState,
  discard: readonly string[],
  config: Config = CONFIG
): ReviewOutcome {
  const marked = new Set(discard)
  let wasted = 0
  let thrown = 0
  const kept: Can[] = []
  for (const can of state.cans) {
    if (marked.has(can.id)) {
      wasted += can.cost
      thrown++
    } else {
      kept.push(can)
    }
  }
  const taken = new Set(
    kept.flatMap((c) =>
      c.location.kind === 'slot' && isOnShelf(c, state.layout)
        ? [`${c.location.stationId}/${c.location.slot}`]
        : []
    )
  )
  const free = shelfSlots(state.layout).filter((s) => !taken.has(`${s.stationId}/${s.slot}`))
  const cans: Can[] = []
  for (const can of kept) {
    if (!isCompletedPaint(can, config) || isOnShelf(can, state.layout)) {
      cans.push(can)
      continue
    }
    const place = free.shift()
    if (!place) {
      log.warn('Completed can thrown away: no room on the shelf', { canId: can.id })
      wasted += can.cost
      thrown++
      continue
    }
    const finished = can.state === 'shaking' ? finishShaking(can, config) : null
    const contents: Can = finished?.ok ? finished.value : can
    cans.push({
      ...contents,
      state: contents.state === 'ready' ? 'finished' : contents.state,
      assignment: null,
      location: { kind: 'slot', stationId: place.stationId, slot: place.slot },
    })
  }
  const gone = new Set(state.cans.map((c) => c.id))
  for (const can of cans) gone.delete(can.id)
  if (thrown > 0) log.info('Review carried out', { thrown, wasted })
  return {
    state: {
      ...state,
      cans,
      pours: state.pours.filter((p) => !gone.has(p.canId)),
      day: { ...state.day, discard: [] },
    },
    wasted,
    thrown,
  }
}

/** Material value of the completed paint kept on the shelf, in whole dollars. */
export function storedValue(state: ReviewState, config: Config = CONFIG): number {
  return cansValue(
    state.cans.filter((c) => isCompletedPaint(c, config) && isOnShelf(c, state.layout))
  )
}

/** A can as the review lists it. */
export interface ReviewEntry {
  can: Can
  /** Completed paint: it must go on the shelf if kept. */
  completed: boolean
  onShelf: boolean
  keep: boolean
}

/** Every can in the review, in can order (empty outside the results). */
export function reviewEntries(state: GameState, config: Config = CONFIG): ReviewEntry[] {
  if (state.day.phase !== 'results') return []
  const marked = new Set(state.day.discard)
  return state.cans.map((can) => ({
    can,
    completed: isCompletedPaint(can, config),
    onShelf: isOnShelf(can, state.layout),
    keep: !marked.has(can.id),
  }))
}

export type Medal = 'gold' | 'silver' | 'bronze'

/**
 * The day's rating (the Pricing spec defaults, `CONFIG.results.ratings`): the first whose share
 * served and satisfaction the day reaches, compared exactly (no rounding), or `null`. A day with
 * no customers has none.
 */
export function dayRating(stats: Readonly<StoreStats>, config: Config = CONFIG): Medal | null {
  const customers = stats.customersServed + stats.customersLost
  if (customers <= 0) return null
  for (const rating of config.results.ratings) {
    const served = stats.customersServed * 100 >= rating.minServedPercent * customers
    // Satisfaction is kept in basis points: 100 per percent.
    const happy = stats.satisfaction >= rating.minSatisfactionPercent * 100 * customers
    if (served && happy) return rating.medal
  }
  return null
}

/**
 * The day's satisfaction so far (the Pricing spec) in whole percent, rounded down so it never
 * reads as reaching a rating's threshold the day hasn't (84.6% shows 84%, not 85%): the average
 * over every customer served or lost; `null` before any.
 */
export function satisfactionPercent(stats: Readonly<StoreStats>): number | null {
  const customers = stats.customersServed + stats.customersLost
  return customers > 0 ? Math.floor(stats.satisfaction / customers / 100) : null
}

/** The end-of-day results (the Days spec), all money in whole dollars. */
export interface DayResults {
  day: number
  customersServed: number
  customersLost: number
  cansSold: number
  sales: number
  tips: number
  /** Material cost of the cans sold (cost of goods sold). */
  materialCost: number
  /** Material value thrown away today, the review's pending throw-aways included. */
  waste: number
  /** Material value of the completed paint kept on the shelf (after the review). */
  storedValue: number
  /** Material value of the unfinished cans kept (after the review): work in progress. */
  workInProgress: number
  /** Average seconds from order to completion over served customers, or `null` if none. */
  averageFulfilmentSeconds: number | null
  /** Satisfaction in whole percent (rounded half up), or `null` with no customers. */
  satisfactionPercent: number | null
  /** Sales and tips less material cost and waste (purchases and stored paint left out). */
  operatingProfit: number
  /** Shared cash now. */
  cash: number
  /** Still owed on the emergency supplier credit (see `credit.ts`). */
  creditOwed: number
  /** Sales over every day played (the lifetime total). */
  lifetimeSales: number
  rating: Medal | null
}

/** Material cost of the cans the review will throw away (0 outside the results). */
export function pendingWaste(state: Pick<GameState, 'cans' | 'day'>): number {
  if (state.day.phase !== 'results') return 0
  const marked = new Set(state.day.discard)
  return cansValue(state.cans.filter((c) => marked.has(c.id)))
}

/**
 * Material value of what the review keeps: completed paint (stored value) and unfinished cans
 * (work in progress), as confirming will record them (`recordClosing`). Outside the results
 * nothing is marked, so that's every can.
 */
export function keptValues(
  state: Pick<GameState, 'cans' | 'day'>,
  config: Config = CONFIG
): { storedValue: number; workInProgress: number } {
  const marked = new Set(state.day.discard)
  return keptValue(
    state.cans.filter((c) => !marked.has(c.id)),
    config
  )
}

/** The day's results so far (see the top of the file). */
export function dayResults(state: GameState, config: Config = CONFIG): DayResults {
  const stats: StoreStats = state.day.stats
  const waste = stats.waste + pendingWaste(state)
  const kept = keptValues(state, config)
  return {
    day: state.day.number,
    customersServed: stats.customersServed,
    customersLost: stats.customersLost,
    cansSold: stats.cansSold,
    sales: stats.sales,
    tips: stats.tips,
    materialCost: stats.materialCost,
    waste,
    storedValue: kept.storedValue,
    workInProgress: kept.workInProgress,
    averageFulfilmentSeconds:
      stats.customersServed > 0
        ? Math.round(stats.fulfilmentTicks / stats.customersServed / config.tickRate)
        : null,
    satisfactionPercent: satisfactionPercent(stats),
    operatingProfit: operatingProfit(stats, waste),
    cash: state.cash,
    creditOwed: state.creditOwed,
    lifetimeSales: state.stats.sales,
    rating: dayRating(stats, config),
  }
}
