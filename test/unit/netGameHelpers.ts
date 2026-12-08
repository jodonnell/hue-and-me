import {
  createFakeNetwork,
  decodeGuestMessage,
  decodeHostMessage,
  type Connection,
  type LinkConditions,
} from '../../src/net'
import {
  createGuestGame,
  createHostGame,
  screenDirectionToInput,
  type GuestGame,
  type HostGame,
  type KeyboardTracker,
  type ScreenDirection,
} from '../../src/session'
import { CONFIG, type Axis, type Config, type GameState, type PlayerAction } from '../../src/sim'
import { manualTimers } from './netHelpers'

/** A keyboard the test drives: a held world direction and queued command presses. */
export function scriptedKeys() {
  let direction: ScreenDirection = { x: 0, y: 0 }
  const commands: PlayerAction[] = []
  let interactDown = false
  const tracker: KeyboardTracker = {
    direction: () => direction,
    takeCommand: () => commands.shift() ?? 'none',
    interactHeld: () => interactDown,
    dispose() {},
  }
  return {
    tracker,
    /** Holds the keys that walk in this world direction (0, 0 to stop). */
    walk(moveX: Axis, moveY: Axis) {
      for (const x of [-1, 0, 1] as const) {
        for (const y of [-1, 0, 1] as const) {
          const input = screenDirectionToInput(x, y)
          if (input.moveX === moveX && input.moveY === moveY) {
            direction = { x, y }
            return
          }
        }
      }
      throw new Error(`No keys walk ${moveX},${moveY}`)
    },
    press(command: Exclude<PlayerAction, 'none'>) {
      commands.push(command)
    },
    /** Holds interact down (hammering) or lets it go. */
    holdInteract(down: boolean) {
      interactDown = down
    },
  }
}

/**
 * A host game and a guest game on a fake network with a manual clock, wired the way the online
 * lobby wires them (minus the lobby), so tests can start from any state.
 */
export async function netGamePair({
  initialState,
  conditions = {},
  config = CONFIG,
}: { initialState?: GameState; conditions?: LinkConditions; config?: Config } = {}) {
  const clock = manualTimers()
  const network = createFakeNetwork({ now: clock.now })
  const listener = await network.transport().listen('host')
  let hostEnd: Connection | null = null
  listener.onConnection((connection) => {
    hostEnd = connection
  })
  const pending = network.transport().connect('host')
  await network.flush()
  const guestEnd = await pending
  if (!hostEnd) throw new Error('no host end')
  const hostConnection: Connection = hostEnd
  network.setConditions(conditions)

  /** Every message the host sent, decoded. */
  const hostSent: ReturnType<typeof decodeHostMessage>[] = []
  const send = hostConnection.send.bind(hostConnection)
  const spied: Connection = {
    get remoteId() {
      return hostConnection.remoteId
    },
    get open() {
      return hostConnection.open
    },
    get bufferedAmount() {
      return hostConnection.bufferedAmount
    },
    send(message) {
      hostSent.push(JSON.parse(message))
      send(message)
    },
    onMessage: (l) => hostConnection.onMessage(l),
    onClose: (l) => hostConnection.onClose(l),
    close: () => hostConnection.close(),
  }

  const hostKeys = scriptedKeys()
  const guestKeys = scriptedKeys()
  const host: HostGame = createHostGame({
    connection: spied,
    seed: 7,
    initialState,
    timers: clock.timers,
    now: clock.now,
    config,
  })
  host.input.plug(hostKeys.tracker)
  let newestInput = 0
  hostConnection.onMessage((data) => {
    const message = decodeGuestMessage(data)
    if (message?.t === 'signal') host.receiveSignal(message.signal)
    if (message?.t !== 'input') return
    newestInput = Math.max(newestInput, message.input.seq)
    host.receive(message.input)
  })

  let guest: GuestGame | null = null
  guestEnd.onMessage((data) => {
    const message = decodeHostMessage(data, config, guest?.layout ?? null)
    if (message?.t === 'signal') guest?.receiveSignal(message.signal)
    if (message?.t !== 'snapshot') return
    if (guest) guest.receive(message)
    else if (message.layout) {
      guest = createGuestGame({
        connection: guestEnd,
        selfId: 'p2',
        first: { ...message, layout: message.layout },
        timers: clock.timers,
        now: clock.now,
        config,
      })
      guest.input.plug(guestKeys.tracker)
      guest.start()
    }
  })

  host.start()

  const getGuest = (): GuestGame => {
    if (!guest) throw new Error('The guest has no snapshot yet')
    return guest
  }

  return {
    clock,
    network,
    host,
    hostKeys,
    guestKeys,
    hostSent,
    guestEnd,
    hostEnd: hostConnection,
    get guest() {
      return getGuest()
    },
    /** The newest guest input number that has reached the host. */
    newestInput: () => newestInput,
    /** Moves time on in small steps, delivering what's due after each. */
    async run(ms: number, stepMs = 5, each?: () => void) {
      for (let t = 0; t < ms; t += stepMs) {
        clock.advance(stepMs)
        await network.flush()
        each?.()
      }
    },
  }
}

/** A player's position in a state. */
export function positionOf(state: GameState, id: 'p1' | 'p2') {
  const p = state.players.find((player) => player.id === id)
  if (!p) throw new Error(`missing ${id}`)
  return { x: p.x, y: p.y }
}
