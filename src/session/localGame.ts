import {
  CONFIG,
  confirmDay,
  createGame,
  createTutorialGame,
  dayAwaitsReady,
  dayStep,
  sameDayStep,
  setDayReady,
  setEndDayVote,
  restock,
  spawnCustomer,
  tick,
  tickDurationMs,
  type Config,
  type DayStep,
  type GameState,
  type PlayerId,
  type PlayerInput,
} from '@/src/sim'
import { createFixedStepClock } from './fixedStep'
import type { GameFrame, PlayableGame } from './gameFrame'
import { selectPlayerHud, shareHud } from './hud'
import { createProductionPanels } from './panels'
import { createSignalChannel } from './signals'

/*
 * Local test play: runs the simulation in this browser, with no networking, for one
 * keyboard-controlled player (the other player stands still and does nothing). The sim ticks at
 * the configured fixed rate; the renderer reads `getFrame()` every animation frame and draws
 * between the last two states, and the HUD subscribes to the controlled player's `PlayerHud`.
 */

/** The two latest states and how far (0..1) the present lies between them (see `GameFrame`). */
export type LocalGameFrame = GameFrame

/** Schedules a callback for the next animation frame; returns a function that cancels it. */
export type FrameScheduler = (callback: () => void) => () => void

export interface LocalGameOptions {
  /** Read once per tick: the controlled player's movement and command (at most one per tick). */
  readInput: () => PlayerInput
  /** Which player the keyboard drives. Default `p1`. */
  playerId?: PlayerId
  seed?: number
  /** Starting state instead of a new game (tests). */
  initialState?: GameState
  /**
   * Play the tutorial (5.5) instead of a new campaign day: only the keyboard player takes part
   * (the idle partner never counts). Ignored with `initialState`.
   */
  tutorial?: boolean
  config?: Config
  /** Clock in milliseconds. Default `performance.now`. */
  now?: () => number
  /** Default `requestAnimationFrame`. */
  scheduleFrame?: FrameScheduler
}

export interface LocalGame extends PlayableGame {
  /** Starts (or resumes) ticking. */
  start(): void
  /** Pauses ticking; the frame stays readable. Call before throwing the game away. */
  stop(): void
  readonly running: boolean
  /**
   * Pauses (no ticks: nobody moves and no timer runs, the frame stays still) or carries on, for
   * the game menu. Carrying on starts from the present, so no time passes while paused.
   */
  setPaused(paused: boolean): void
  readonly paused: boolean
  /** The debug restock (`CONFIG.debug.restock`): supplies back up to the starting amounts. */
  restock(): void
  /**
   * The debug spawn (`CONFIG.debug.spawnCustomer`): a customer comes in now, if there's room.
   * Returns why not, or `null`.
   */
  spawnCustomer(): string | null
  /**
   * Goes on to the next step of the day in one press (solo skips the vote, 6.3): marks this player
   * ready (the idle partner always is) and confirms. With `readyFor`, only for that step (the one
   * the press was made on), so a quick second press can't count for the next step too. Returns
   * why not (nothing changes then), or `null`.
   */
  confirmDay(readyFor?: DayStep | null): string | null
}

const animationFrame: FrameScheduler = (callback) => {
  const id = requestAnimationFrame(callback)
  return () => cancelAnimationFrame(id)
}

export function createLocalGame({
  readInput,
  playerId = 'p1',
  seed = 1,
  initialState,
  tutorial = false,
  config = CONFIG,
  now = () => performance.now(),
  scheduleFrame = animationFrame,
}: LocalGameOptions): LocalGame {
  const partnerId: PlayerId = playerId === 'p1' ? 'p2' : 'p1'
  /**
   * The idle partner is always ready, and after hours always wants to end the day, so one player
   * decides when the day moves on (one press of "End day" ends it).
   */
  const readyPartner = (state: GameState) =>
    dayAwaitsReady(state.day) && !state.day.ready.includes(partnerId)
      ? setDayReady(state, partnerId, true)
      : state.day.phase === 'afterHours' && !state.day.endVotes.includes(partnerId)
        ? setEndDayVote(state, partnerId, true, state.day.number)
        : state
  const fresh = () =>
    tutorial ? createTutorialGame(seed, [playerId], config) : createGame(seed, config)
  let current = readyPartner(initialState ?? fresh())
  let previous = current
  let cancelFrame: (() => void) | null = null
  let paused = false
  /** While paused: how far between the last two states the picture froze (0..1). */
  let frozenAlpha = 1
  const listeners = new Set<() => void>()
  const selectHud = () =>
    selectPlayerHud(current, playerId, config, {
      sheenPickerOpen: panels.sheenPickerOpen,
      supplyPickerFor: panels.supplyPickerFor,
      notice: panels.notice,
      moveWaiting: panels.moveWaiting,
      moveRefusal: panels.moveRefusal,
    })
  const updateHud = () => {
    const next = shareHud(hud, selectHud())
    if (next === hud) return
    hud = next
    for (const listener of [...listeners]) listener()
  }
  const panels = createProductionPanels({ selfId: playerId, config, onChange: updateHud })
  let hud = selectHud()
  // Solo: your own pings show as on a partner's screen (the idle partner sends none).
  const signals = createSignalChannel({ selfId: playerId, now, config })

  const clock = createFixedStepClock({
    stepMs: tickDurationMs(config),
    step: () => {
      previous = current
      const input = panels.next(readInput(), current)
      current = readyPartner(tick(current, { [playerId]: input }, config))
      if (input.action === 'moveMachine' && input.machine) {
        panels.settleMove(input.machine, current)
      }
      updateHud()
    },
  })

  const loop = () => {
    if (!paused) clock.advance(now())
    cancelFrame = scheduleFrame(loop)
  }
  const ticking = () => cancelFrame !== null && !paused

  return {
    selfId: playerId,
    getFrame() {
      // Catch up first, so a renderer frame never lands past the latest tick.
      if (ticking()) clock.advance(now())
      if (ticking()) return { previous, current, alpha: clock.alpha(now()) }
      return { previous, current, alpha: paused && cancelFrame ? frozenAlpha : 1 }
    },
    latestState() {
      if (ticking()) clock.advance(now())
      return current
    },
    getHud: () => hud,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    sendPanel: (command) => panels.send(command),
    setPour: (ingredient) => panels.setPour(ingredient),
    closeSheenPicker: () => panels.closeSheenPicker(),
    closeSupplyPicker: () => panels.closeSupplyPicker(),
    signals: signals.board,
    sendSignal(request) {
      signals.send(request, current)
    },
    restock() {
      current = restock(current, config)
      previous = { ...previous, stock: current.stock, front: current.front }
      updateHud()
    },
    spawnCustomer() {
      const result = spawnCustomer(current, config)
      if (!result.ok) return result.reason
      current = result.value
      return null
    },
    confirmDay(readyFor) {
      if (paused) return 'The game is paused.'
      if (readyFor !== undefined && !sameDayStep(readyFor, dayStep(current.day))) {
        return 'That was for an earlier step.'
      }
      const ready = dayAwaitsReady(current.day) ? setDayReady(current, playerId, true) : current
      const result = confirmDay(ready, config)
      if (!result.ok) return result.reason
      // The idle partner is ready for the next step at once, as after a tick.
      current = readyPartner(result.value)
      updateHud()
      return null
    },
    start() {
      if (cancelFrame) return
      clock.reset(now())
      cancelFrame = scheduleFrame(loop)
    },
    stop() {
      cancelFrame?.()
      cancelFrame = null
    },
    get running() {
      return cancelFrame !== null
    },
    setPaused(next) {
      if (next === paused) return
      if (next) {
        // Freeze the picture where it is (between the last two states), rather than snapping.
        if (cancelFrame) clock.advance(now())
        frozenAlpha = cancelFrame ? clock.alpha(now()) : 1
        paused = true
        return
      }
      paused = false
      // Carry on from the frozen moment: no time passes while paused, and nothing jumps.
      clock.reset(now(), frozenAlpha * tickDurationMs(config))
    },
    get paused() {
      return paused
    },
  }
}
