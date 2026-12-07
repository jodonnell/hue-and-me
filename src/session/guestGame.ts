import {
  NET_CONFIG,
  encodeMessage,
  type Connection,
  type GuestInput,
  type Snapshot,
} from '@/src/net'
import {
  CONFIG,
  FOCUS_ACTION_COMMAND,
  findFocus,
  movePlayer,
  tickDurationMs,
  type Can,
  type Config,
  type GameState,
  type Player,
  type PlayerId,
  type PlayerInput,
  type StoreLayout,
} from '@/src/sim'
import { createFixedStepClock } from './fixedStep'
import type { GameFrame, NetGame } from './gameFrame'
import { playerHudEqual, selectPlayerHud } from './hud'
import { createKeyboardInput } from './keyboard'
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
 * is drawn at its newest (predicted) position. A drawn can that would share a slot with one of
 * those is left out.
 */
export function cansForGuestFrame(
  drawn: readonly Can[],
  latest: readonly Can[],
  selfId: PlayerId
): Can[] {
  const mine = (can: Can) => can.location.kind === 'player' && can.location.playerId === selfId
  const own = new Set<string>()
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
  let ack = first.ack
  let seq = first.ack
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
  let hud = selectPlayerHud(view, selfId, config)
  const listeners = new Set<() => void>()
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

  const refresh = () => {
    view = withSelf(server, selfCurrent)
    const next = selectPlayerHud(view, selfId, config)
    if (playerHudEqual(next, hud)) return
    hud = next
    for (const listener of [...listeners]) listener()
  }

  /** The host's position for this player with every input it hasn't used yet replayed on top. */
  const reconcile = (): Player => {
    let players = server.players
    let self = selfOf(server)
    for (const sent of pending) {
      self = movePlayer(layout, players, selfId, sent.move, config)
      players = players.map((p) => (p.id === selfId ? self : p))
    }
    return self
  }

  const clock = createFixedStepClock({
    stepMs,
    maxCatchUpSteps: NET_CONFIG.guestMaxCatchUpTicks,
    step: () => {
      const read = input.read()
      const move: PlayerInput = { moveX: read.moveX, moveY: read.moveY, action: 'none' }
      // A command goes with the focus shown right now; with nothing it applies to, it's dropped.
      const focus = findFocus(view, selfId, config)
      const action = read.action ?? 'none'
      const command = action !== 'none' && focus && FOCUS_ACTION_COMMAND[focus.action] === action
      seq++
      const sent: GuestInput = {
        seq,
        moveX: move.moveX,
        moveY: move.moveY,
        action: command ? action : 'none',
        seenFocus: command ? focus : null,
      }
      connection.send(encodeMessage({ t: 'input', input: sent }))
      pending.push({ seq, move })
      if (pending.length > NET_CONFIG.maxUnackedInputs) {
        pending = pending.slice(-NET_CONFIG.maxUnackedInputs)
      }
      selfPrevious = selfCurrent
      selfCurrent = movePlayer(layout, view.players, selfId, move, config)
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
      const cans = cansForGuestFrame(from.cans, view.cans, selfId)
      const place = (self: Player, partners: readonly Player[]): GameState => ({
        ...view,
        cans,
        players: view.players.map((p) =>
          p.id === selfId ? self : (partners.find((o) => o.id === p.id) ?? p)
        ),
      })
      return {
        previous: place(selfPrevious, others(from)),
        current: place(selfCurrent, others(to)),
        alpha: running && !paused ? clock.alpha(now()) : 1,
        playerAlpha,
        // What this player acts on: the newest snapshot with its predicted self.
        focus: findFocus(view, selfId, config),
      }
    },
    getHud: () => hud,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    receive(snapshot) {
      if (stopped || snapshot.state.tick <= server.tick) return
      if (snapshot.layout) layout = snapshot.layout
      server = { ...snapshot.state, layout }
      timeline.add(server)
      ack = Math.max(ack, snapshot.ack)
      pending = pending.filter((sent) => sent.seq > ack)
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
