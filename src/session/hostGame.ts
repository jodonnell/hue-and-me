import { NET_CONFIG, encodeMessage, type Connection, type GuestInput } from '@/src/net'
import {
  CONFIG,
  confirmDay,
  createGame,
  releaseAllMixerLocks,
  releaseMixerLock,
  restock,
  spawnCustomer,
  tick,
  tickDurationMs,
  ticksPerSnapshot,
  type Config,
  type GameState,
  type PlayerId,
  type Signal,
  type StoreLayout,
} from '@/src/sim'
import { createFixedStepClock } from './fixedStep'
import type { GameFrame, NetGame } from './gameFrame'
import { createGuestInputQueue } from './guestInputQueue'
import { selectPlayerHud, shareHud } from './hud'
import { createKeyboardInput } from './keyboard'
import { createProductionPanels } from './panels'
import { createSignalChannel } from './signals'
import { realClock, type Clock, type Timers } from './timers'

/*
 * The host's side of an online game. The host's browser is authoritative: it runs the sim at the
 * configured tick rate, with its own player's keyboard input read each tick (no added latency)
 * and the guest's inputs from the network (see `guestInputQueue.ts`), and sends the guest a
 * snapshot of the state after its ticks.
 *
 * It ticks from a timer, not `requestAnimationFrame`, so it keeps going while the host's tab is
 * hidden (animation frames stop there; see `backgroundTimers` for keeping the timer's pace).
 * Snapshots carry the whole state but the layout, which goes only with the first snapshot and
 * whenever it changes; one is skipped while the connection still has a backlog to send, so a
 * slow link carries recent states rather than a queue of old ones.
 */

export interface HostGame extends NetGame {
  readonly role: 'host'
  /** Takes one input from the guest (already decoded). Ignored while paused or detached. */
  receive(input: GuestInput): void
  /**
   * Takes a ping or quick message from the guest (already decoded): shown only if its target
   * exists and the guest is within its rate limit. Returns whether it was.
   */
  receiveSignal(signal: Signal): boolean
  /** Starts ticking. Called once, by the lobby. */
  start(): void
  /**
   * Sends snapshots over this connection from now on (a guest took its place back): its input
   * numbers start again, and the next snapshot, sent at once, carries the layout.
   */
  attach(connection: Connection): void
  /** The guest's connection is gone: stop sending, and forget its inputs. */
  detach(): void
  /**
   * Pauses (no ticks: nobody moves and no timer runs) or carries on. Carrying on drops any key
   * presses made meanwhile, so they don't all go off at once.
   */
  setPaused(paused: boolean): void
  readonly paused: boolean
  /** The newest state (what a save captures). */
  readonly state: GameState
  /** The debug restock (`CONFIG.debug.restock`): supplies back up to the starting amounts. */
  restock(): void
  /**
   * The debug spawn (`CONFIG.debug.spawnCustomer`): a customer comes in now, if there's room.
   * Returns why not, or `null`.
   */
  spawnCustomer(): string | null
  /** The host confirms the day (see `PlayableGame.confirmDay`). Refused while paused. */
  confirmDay(): string | null
}

export interface HostGameOptions {
  /** The connection to the guest (`null` to start without one). */
  connection: Connection | null
  seed: number
  /** The host's player. Default `p1`; the guest plays the other one. */
  selfId?: PlayerId
  /** Starting state instead of a new game (a continued campaign, or tests). */
  initialState?: GameState
  timers: Timers
  now?: Clock
  config?: Config
  /**
   * Called once the host has confirmed a day's results (the round-end review is carried out and
   * the next day's before opening has begun), with the new state: the autosave.
   */
  onDayEnded?: (state: GameState) => void
  /**
   * Called once when a day's results appear (before the review is confirmed), with that state:
   * the autosave that keeps the day if the host leaves at the results.
   */
  onResults?: (state: GameState) => void
}

export function createHostGame({
  connection: firstConnection,
  seed,
  selfId = 'p1',
  initialState,
  timers,
  now = realClock,
  config = CONFIG,
  onDayEnded,
  onResults,
}: HostGameOptions): HostGame {
  const guestId: PlayerId = selfId === 'p1' ? 'p2' : 'p1'
  const input = createKeyboardInput()
  const newInputQueue = () =>
    createGuestInputQueue({
      holdTicks: NET_CONFIG.inputHoldTicks,
      maxQueued: NET_CONFIG.maxQueuedInputs,
      drainAfterTicks: NET_CONFIG.inputDrainAfterTicks,
      maxHeld: NET_CONFIG.maxHeldInputs,
    })
  let connection = firstConnection
  let guestInputs = newInputQueue()
  let paused = false
  // Nobody is at a mixer panel when a game starts (its pours were only on that player's machine).
  let current = releaseAllMixerLocks(initialState ?? createGame(seed, config))
  let previous = current
  const listeners = new Set<() => void>()
  let running = false
  let stopped = false
  let cancelTimer: (() => void) | null = null
  let snapshotDue = true
  let sentLayout: StoreLayout | null = null
  const stepMs = tickDurationMs(config)
  const snapshotEvery = ticksPerSnapshot(config)

  const selectHud = () =>
    selectPlayerHud(current, selfId, config, {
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
  const panels = createProductionPanels({ selfId, config, onChange: updateHud })
  let hud = selectHud()
  const signals = createSignalChannel({ selfId, now, config })

  const clock = createFixedStepClock({
    stepMs,
    maxCatchUpSteps: NET_CONFIG.hostMaxCatchUpTicks,
    step: () => {
      previous = current
      const own = panels.next(input.read(), current)
      current = tick(current, { [selfId]: own, [guestId]: guestInputs.next() }, config)
      if (own.action === 'moveMachine' && own.machine) {
        panels.settleMove(own.machine, current)
      }
      if (current.tick % snapshotEvery === 0) snapshotDue = true
      updateHud()
      if (previous.day.phase !== 'results' && current.day.phase === 'results') onResults?.(current)
    },
  })

  const sendSnapshot = () => {
    if (!snapshotDue || !connection?.open) return
    // Still sending earlier ones: wait, and send the newest state once the link catches up.
    if (connection.bufferedAmount > NET_CONFIG.snapshotSkipBufferedBytes) return
    const { layout, ...state } = current
    connection.send(
      encodeMessage({
        t: 'snapshot',
        ack: guestInputs.ack,
        layout: layout === sentLayout ? null : layout,
        state,
      })
    )
    sentLayout = layout
    snapshotDue = false
  }

  /** Runs the ticks that are due and sends a snapshot if one is. */
  const pump = () => {
    if (!running || paused) return
    clock.advance(now())
    sendSnapshot()
  }

  const schedule = () => {
    // Wake up when the next tick is due (the clock carries any lateness over).
    const wait = Math.max(1, Math.ceil(stepMs * (1 - clock.alpha(now()))))
    cancelTimer = timers.setTimeout(() => {
      cancelTimer = null
      pump()
      if (running && !paused) schedule()
    }, wait)
  }

  return {
    role: 'host',
    selfId,
    input,
    getFrame(): GameFrame {
      // Catch up first, so a frame never lands past the latest tick.
      pump()
      return { previous, current, alpha: running && !paused ? clock.alpha(now()) : 1 }
    },
    latestState() {
      pump()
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
      if (stopped) return
      const signal = signals.send(request, current)
      if (signal && running && connection?.open) {
        connection.send(encodeMessage({ t: 'signal', signal }))
      }
    },
    receiveSignal(signal) {
      if (stopped || !running || !connection) return false
      return signals.receive(signal, current, true)
    },
    restock() {
      if (stopped) return
      current = restock(current, config)
      previous = { ...previous, stock: current.stock, front: current.front }
      snapshotDue = true
      updateHud()
    },
    spawnCustomer() {
      if (stopped) return 'The game has ended.'
      const result = spawnCustomer(current, config)
      if (!result.ok) return result.reason
      current = result.value
      snapshotDue = true
      return null
    },
    confirmDay() {
      if (stopped) return 'The game has ended.'
      if (paused) return 'The game is paused.'
      const ended = current.day.phase === 'results'
      const result = confirmDay(current, config)
      if (!result.ok) return result.reason
      current = result.value
      // The review moved and threw away cans: draw the new state without easing from the old.
      if (ended) previous = current
      snapshotDue = true
      updateHud()
      if (ended) onDayEnded?.(current)
      return null
    },
    receive(guestInput) {
      if (running && !paused && connection) guestInputs.push(guestInput)
    },
    start() {
      if (running || stopped) return
      running = true
      clock.reset(now())
      sendSnapshot()
      if (!paused) schedule()
    },
    attach(next) {
      if (stopped) return
      connection = next
      guestInputs = newInputQueue()
      sentLayout = null
      snapshotDue = true
      if (running) sendSnapshot()
    },
    detach() {
      connection = null
      guestInputs = newInputQueue()
      // The guest's mixer panel (and the pours entered in it) went with them: let them go.
      current = releaseMixerLock(current, guestId)
      previous = releaseMixerLock(previous, guestId)
      snapshotDue = true
    },
    setPaused(next) {
      if (next === paused || stopped) return
      paused = next
      if (paused) {
        cancelTimer?.()
        cancelTimer = null
        // Show the state the game stopped in, without easing between two ticks.
        previous = current
        return
      }
      input.discardCommands()
      panels.discard()
      if (!running) return
      clock.reset(now())
      schedule()
    },
    get paused() {
      return paused
    },
    get state() {
      return current
    },
    stop() {
      stopped = true
      running = false
      cancelTimer?.()
      cancelTimer = null
    },
    get running() {
      return running
    },
  }
}
