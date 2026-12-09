import {
  NET_CONFIG,
  encodeMessage,
  type Connection,
  type GuestInput,
  type Snapshot,
} from '@/src/net'
import {
  CONFIG,
  findFocus,
  focusActs,
  isKeyCommand,
  movePlayer,
  movementInput,
  pourAtPanel,
  orderTakenBy,
  tickDurationMs,
  type Can,
  type Config,
  type GameState,
  type IngredientId,
  type MachineMove,
  type Player,
  type PlayerId,
  type PlayerInput,
  type Signal,
  type StoreLayout,
  upgradedConfig,
} from '@/src/sim'
import { createFixedStepClock } from './fixedStep'
import type { GameFrame, NetGame } from './gameFrame'
import { selectPlayerHud, shareHud } from './hud'
import { createKeyboardInput } from './keyboard'
import { createProductionPanels } from './panels'
import { createSignalChannel } from './signals'
import { createSnapshotTimeline } from './snapshotTimeline'
import { realClock, type Clock, type Timers } from './timers'

/*
 * The guest's side of an online game. The host is authoritative; the guest:
 * - ticks at the same rate, and each tick sends its numbered input (held movement and at most
 *   one command) to the host;
 * - predicts its own movement straight away with the sim's own `movePlayer`, and when a snapshot
 *   arrives, starts again from the host's position and replays the inputs the host hasn't used
 *   yet (reconciliation), so its player answers the keys at once and still ends where the host
 *   says;
 * - doesn't predict commands: a can moves when the host's snapshot says it has. A command
 *   carries the focus the guest saw, worked out from its own latest view (the newest snapshot
 *   with its predicted self), and the host runs it only if that is still the guest's focus there;
 * - predicts its own pouring at the mixer panel (5.4) for the panel and its own mixer only: each
 *   input the host hasn't used yet is poured again on top of the newest snapshot with the sim's
 *   own `pourAtPanel` (easing up while a canister key is held, and down after, 5.11). The host
 *   pours exactly one tick per input (a tick with no input from the guest waits, see
 *   `PlayerInput.missing`), so the can ends up where the host says (unless the partner used the
 *   same stock first);
 * - predicts its own press at the register (6.4): while the host hasn't used that input yet, the
 *   front customer is shown as having their order taken by this player (the sim's own
 *   `orderTakenBy`: `startTakingOrder` without its log line), so the register sound and the
 *   "Taking the order…" prompt come at once and pressing again sends nothing; the customer as
 *   drawn shows it too (their thinking bubble), still walking where the snapshots say. If the
 *   host refuses the press, the sound director forgets that start (`droppedOrderStarts`);
 * - draws its partner a little in the past, between two snapshots (`snapshotTimeline.ts`).
 *
 * Prediction treats the partner as standing where the newest snapshot has them, and every replay
 * starts from a snapshot in which the two don't overlap. Pushing against a partner who stands
 * still therefore predicts exactly what the host does (no jitter). If the partner moves, the guest
 * may be held back a little behind them until the next snapshot, or (walking into a partner who
 * walks towards it) corrected back once; neither repeats back and forth.
 *
 * The layout object is kept between snapshots (it only changes when the host sends a new one),
 * so the renderer doesn't rebuild the store's sprites every snapshot.
 */

export interface GuestGame extends NetGame {
  readonly role: 'guest'
  /** The layout snapshots are checked against (the newest one received). */
  readonly layout: StoreLayout
  /** Takes a snapshot from the host (already decoded against `layout`). */
  receive(snapshot: Snapshot): void
  /** Takes a ping or quick message from the host (already decoded; the host is trusted). */
  receiveSignal(signal: Signal): void
  /** Starts ticking. Called once, by the lobby. */
  start(): void
  /**
   * Pauses (no inputs sent, nothing predicted) or carries on, as the host says. Carrying on drops
   * any key presses made meanwhile.
   */
  setPaused(paused: boolean): void
  readonly paused: boolean
}

export interface GuestGameOptions {
  connection: Connection
  /** The guest's player. */
  selfId: PlayerId
  /** The first snapshot; it must carry the layout. */
  first: Snapshot & { layout: StoreLayout }
  timers: Timers
  now?: Clock
  config?: Config
}

/**
 * The cans a guest draws: `drawn` (as of the snapshot its partner is drawn from), except that any
 * can this player holds, or held, in either state is taken from `latest`, since the player itself
 * is drawn at its newest (predicted) position; so is the can at this player's mixer panel
 * (`pouringInto`), whose paint is predicted. A drawn can that would share a slot with one of
 * those is left out.
 */
export function cansForGuestFrame(
  drawn: readonly Can[],
  latest: readonly Can[],
  selfId: PlayerId,
  pouringInto: string | null = null
): Can[] {
  const mine = (can: Can) => can.location.kind === 'player' && can.location.playerId === selfId
  const own = new Set<string>()
  if (pouringInto !== null && latest.some((c) => c.id === pouringInto)) own.add(pouringInto)
  for (const can of drawn) if (mine(can)) own.add(can.id)
  for (const can of latest) if (mine(can)) own.add(can.id)
  const ownCans = latest.filter((can) => own.has(can.id))
  const ownSlots = new Set(
    ownCans.map((c) =>
      c.location.kind === 'slot' ? `${c.location.stationId}/${c.location.slot}` : ''
    )
  )
  const others = drawn.filter((can) => {
    if (own.has(can.id)) return false
    return !(
      can.location.kind === 'slot' && ownSlots.has(`${can.location.stationId}/${can.location.slot}`)
    )
  })
  return [...others, ...ownCans]
}

interface SentInput {
  seq: number
  move: PlayerInput
  /** It closed the mixer panel (Cancel or Take), so the host lets the player go then. */
  unlocks: boolean
  /** The canister key it held at the mixer panel, if any (5.4). */
  pour: IngredientId | null
  /** It pressed Interact to take the order at the register (6.4: predicted until acked). */
  takesOrder: boolean
}

export function createGuestGame({
  connection,
  selfId,
  first,
  timers,
  now = realClock,
  config = CONFIG,
}: GuestGameOptions): GuestGame {
  const input = createKeyboardInput()
  const stepMs = tickDurationMs(config)
  let layout: StoreLayout = first.layout
  /** The newest snapshot, as a full state. */
  let server: GameState = { ...first.state, layout }
  /**
   * The config as the store's upgrades (in the host's newest state) make it (6.9: walking speed,
   * pour rates), so what this player predicts is what the host does.
   */
  const live = () => upgradedConfig(config, server.upgrades)
  let ack = first.ack
  let seq = first.ack
  /** Station moves sent (6.8) the host hasn't acknowledged yet, with their inputs' numbers. */
  let movesSent: { seq: number; move: MachineMove }[] = []
  let pending: SentInput[] = []
  const selfOf = (state: GameState): Player => {
    const self = state.players.find((p) => p.id === selfId)
    if (!self) throw new Error(`No player ${selfId} in the snapshot`)
    return self
  }
  let selfCurrent = selfOf(server)
  let selfPrevious = selfCurrent
  /** The newest snapshot with the predicted self in it: what the guest acts on. */
  let view = server
  const listeners = new Set<() => void>()
  const selectHud = () =>
    selectPlayerHud(view, selfId, config, {
      sheenPickerOpen: panels.sheenPickerOpen,
      supplyPickerFor: panels.supplyPickerFor,
      notice: panels.notice,
      moveWaiting: panels.moveWaiting,
      moveRefusal: panels.moveRefusal,
    })
  const notify = () => {
    const next = shareHud(hud, selectHud())
    if (next === hud) return
    hud = next
    for (const listener of [...listeners]) listener()
  }
  const panels = createProductionPanels({ selfId, config, onChange: notify })
  let hud = selectHud()
  const signals = createSignalChannel({ selfId, now, config })
  const timeline = createSnapshotTimeline({
    first: server,
    stepMs,
    delayTicks: NET_CONFIG.interpolationDelayTicks,
    snapTicks: NET_CONFIG.interpolationSnapTicks,
    bufferSize: NET_CONFIG.snapshotBufferSize,
  })
  let running = false
  let stopped = false
  let paused = false
  let cancelTimer: (() => void) | null = null

  const withSelf = (state: GameState, self: Player): GameState => ({
    ...state,
    players: state.players.map((p) => (p.id === selfId ? self : p)),
  })

  /**
   * The newest snapshot with the predicted self in it and, at the mixer panel, the pours the host
   * hasn't used yet poured on top (each tick a canister key was held, as the host will).
   */
  const refresh = () => {
    let next = withSelf(server, selfCurrent)
    if (selfCurrent.mixerLock) {
      // Replayed from the host's own lock (5.11: its flow is as of the inputs the host has used),
      // not the predicted one, which already has the pending pours in it.
      const hostLock = selfOf(server).mixerLock
      next = withSelf(server, {
        ...selfCurrent,
        mixerLock: hostLock ?? { ...selfCurrent.mixerLock, pouring: null, flow: null },
      })
      for (const sent of pending) next = pourAtPanel(next, selfId, sent.pour, live())
      // The predicted lock (what's pouring) goes with the predicted self.
      selfCurrent = { ...selfCurrent, mixerLock: selfOf(next).mixerLock }
    }
    if (pending.some((sent) => sent.takesOrder)) {
      // Refused here (the partner got there first, say): the snapshot's word stands.
      const started = orderTakenBy(next, selfId, config)
      if (started.ok) next = started.value
    }
    view = next
    notify()
  }

  /**
   * The host's position for this player with every input it hasn't used yet replayed on top. The
   * host holds a player at the mixer panel in place, and lets them go on Cancel or Dispense, so
   * the replay does too.
   */
  const reconcile = (): Player => {
    let players = server.players
    let self = selfOf(server)
    for (const sent of pending) {
      if (sent.unlocks) {
        self = { ...self, mixerLock: null }
        players = players.map((p) => (p.id === selfId ? self : p))
      }
      self = movePlayer(layout, players, selfId, movementInput(self, sent.move), live())
      players = players.map((p) => (p.id === selfId ? self : p))
    }
    return self
  }

  const clock = createFixedStepClock({
    stepMs,
    maxCatchUpSteps: NET_CONFIG.guestMaxCatchUpTicks,
    step: () => {
      const read = panels.next(input.read(), view)
      const move: PlayerInput = { moveX: read.moveX, moveY: read.moveY, action: 'none' }
      const action = read.action ?? 'none'
      seq++
      const sent: GuestInput = {
        seq,
        moveX: move.moveX,
        moveY: move.moveY,
        action: 'none',
        seenFocus: null,
      }
      // Holding interact (hammering) goes every tick, whatever else is pressed; so does a
      // canister key held at the mixer panel (pouring).
      if (read.hold) sent.hold = true
      if (read.pour !== undefined && selfCurrent.mixerLock) sent.pour = read.pour
      // A pour still easing to a stop (5.11): each input is a tick of its tail, so the host must
      // use it on its own, like a held key.
      else if (selfCurrent.mixerLock?.flow) sent.flowing = true
      if (isKeyCommand(action)) {
        // A key command goes with the focus shown right now; with nothing it applies to, it's
        // dropped (so is one that can only be refused).
        const focus = findFocus(view, selfId, config)
        const usable =
          focusActs(focus) && (focus.action !== 'chooseSheen' || read.sheen !== undefined)
        if (usable) {
          sent.action = action
          sent.seenFocus = focus
          if (focus.action === 'chooseSheen') sent.sheen = read.sheen
          if (focus.action === 'takeSupply' && read.supply !== undefined) sent.supply = read.supply
        }
      } else if (action === 'dayReady' && read.ready !== undefined && read.readyFor) {
        // A day ready mark: needs no focus; the host checks it's for the step it's at.
        sent.action = action
        sent.ready = read.ready
        sent.readyFor = { ...read.readyFor }
      } else if (action === 'reviewCan' && read.review) {
        // A round-end review mark: needs no focus; the host checks the day and the shelf.
        sent.action = action
        sent.review = { ...read.review }
      } else if (action === 'cartChange' && read.cart) {
        // A shopping cart change: needs no focus; the host checks the step, cash and room.
        sent.action = action
        sent.cart = { ...read.cart, step: { ...read.cart.step } }
      } else if (action === 'restock' && read.restock) {
        // "Restock": needs no focus; the host works out the cart from its own state.
        sent.action = action
        sent.restock = { ...read.restock }
      } else if (action === 'moveMachine' && read.machine) {
        // A machine move: needs no focus; the host checks the step and the place.
        sent.action = action
        sent.machine = { ...read.machine, step: { ...read.machine.step } }
      } else if (action === 'endDay' && read.endDay) {
        // An end-day vote: needs no focus; the host checks it's after hours of that day.
        sent.action = action
        sent.endDay = { ...read.endDay }
      } else if (action === 'tutorial' && read.tutorial) {
        // The tutorial (color book opened, or a skip): needs no focus; the host checks the step.
        sent.action = action
        sent.tutorial = { ...read.tutorial }
      } else if (action === 'claimOrder' && read.claim) {
        // A ticket's "mine" button: needs no focus; the host checks the order is still open.
        sent.action = action
        sent.claim = { ...read.claim }
      } else if (action !== 'none' && selfCurrent.mixerLock) {
        // A mixer panel button: it acts on the mixer the player is held at.
        sent.action = action
      }
      connection.send(encodeMessage({ t: 'input', input: sent }))
      if (sent.machine) movesSent.push({ seq, move: sent.machine })
      const unlocks = sent.action === 'mixerCancel' || sent.action === 'mixerTake'
      const takesOrder = sent.seenFocus?.action === 'takeOrder'
      pending.push({ seq, move, unlocks, pour: sent.pour ?? null, takesOrder })
      if (pending.length > NET_CONFIG.maxUnackedInputs) {
        pending = pending.slice(-NET_CONFIG.maxUnackedInputs)
      }
      selfPrevious = selfCurrent
      // Closing the panel lets the player walk at once, as the host will.
      const self = unlocks ? { ...selfCurrent, mixerLock: null } : selfCurrent
      const players = view.players.map((p) => (p.id === selfId ? self : p))
      selfCurrent = movePlayer(layout, players, selfId, movementInput(self, move), live())
      refresh()
    },
  })

  const pump = () => {
    if (running && !paused) clock.advance(now())
  }

  const schedule = () => {
    const wait = Math.max(1, Math.ceil(stepMs * (1 - clock.alpha(now()))))
    cancelTimer = timers.setTimeout(() => {
      cancelTimer = null
      pump()
      if (running && !paused) schedule()
    }, wait)
  }

  return {
    role: 'guest',
    selfId,
    input,
    get layout() {
      return layout
    },
    getFrame(): GameFrame {
      pump()
      const { from, to, alpha: partnerAlpha } = timeline.sample(now())
      const others = (state: GameState) => state.players.filter((p) => p.id !== selfId)
      const playerAlpha: Partial<Record<PlayerId, number>> = {}
      for (const p of others(to)) playerAlpha[p.id] = partnerAlpha
      // The partner between two snapshots, this player between its own last two ticks.
      // Cans as of the snapshot the partner is being drawn from, so a can stays in the partner's
      // hands until they get there; this player's own cans as of the newest snapshot.
      // The can at this player's mixer panel too, as predicted while pouring.
      const cans = cansForGuestFrame(
        from.cans,
        view.cans,
        selfId,
        selfCurrent.mixerLock?.canId ?? null
      )
      // Customers walk between the same two snapshots as the partner; the orders they carry
      // come from the newer one, so a number never shows before its order. One this player is
      // taking the order of (predicted, 6.4) shows it at once, still where the snapshots put them.
      const taking = view.customers.filter(
        (c) => c.phase === 'ordering' && c.ordering?.playerId === selfId
      )
      const customersAt = (at: GameState) =>
        taking.length === 0
          ? at.customers
          : at.customers.map((c) => {
              const mine = c.phase === 'queueing' && taking.find((t) => t.id === c.id)
              return mine ? { ...c, phase: mine.phase, ordering: mine.ordering } : c
            })
      const place = (self: Player, partners: readonly Player[], at: GameState): GameState => ({
        ...view,
        cans,
        customers: customersAt(at),
        orders: to.orders,
        players: view.players.map((p) =>
          p.id === selfId ? self : (partners.find((o) => o.id === p.id) ?? p)
        ),
      })
      return {
        previous: place(selfPrevious, others(from), from),
        current: place(selfCurrent, others(to), to),
        alpha: running && !paused ? clock.alpha(now()) : 1,
        playerAlpha,
        customerAlpha: partnerAlpha,
        ordersTick: from.tick + (to.tick - from.tick) * partnerAlpha,
        // What this player acts on: the newest snapshot with its predicted self.
        focus: findFocus(view, selfId, config),
      }
    },
    latestState() {
      pump()
      return view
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
      // Worked out from what this player sees: the newest snapshot with its predicted self.
      if (stopped || !running) return
      const signal = signals.send(request, view)
      if (signal) connection.send(encodeMessage({ t: 'signal', signal }))
    },
    receiveSignal(signal) {
      if (!stopped && running) signals.receive(signal, view, false)
    },
    receive(snapshot) {
      // A snapshot at the newest tick again is taken too: the host changed the state between
      // ticks (a confirm), maybe with a new layout it sends only once. The timeline keeps its
      // entry for that tick (it only takes newer ones); everything else uses the new state.
      if (stopped || snapshot.state.tick < server.tick) return
      if (snapshot.layout) layout = snapshot.layout
      server = { ...snapshot.state, layout }
      timeline.add(server)
      ack = Math.max(ack, snapshot.ack)
      pending = pending.filter((sent) => sent.seq > ack)
      // The host has had these station moves (6.8): made, or refused.
      const settled = movesSent.filter((sent) => sent.seq <= ack)
      movesSent = movesSent.filter((sent) => sent.seq > ack)
      for (const sent of settled) panels.settleMove(sent.move, server)
      selfCurrent = reconcile()
      refresh()
    },
    start() {
      if (running || stopped) return
      running = true
      clock.reset(now())
      if (!paused) schedule()
    },
    setPaused(next) {
      if (next === paused || stopped) return
      paused = next
      if (paused) {
        cancelTimer?.()
        cancelTimer = null
        selfPrevious = selfCurrent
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
