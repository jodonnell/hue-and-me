import { decodeGuestMessage } from '@/src/net'
import {
  SPEECH_CONFIG,
  placeBubble,
  speechBubbles,
  thinkingBubbles,
} from '@/src/render/speechBubbles'
import {
  DEFAULT_KEY_BINDINGS,
  SOUND_CONFIG,
  createSoundDirector,
  droppedOrderStarts,
  selectPlayerHud,
  soundCues,
  type SignalFeed,
  type SoundCueKind,
  type SoundOutput,
} from '@/src/session'
import {
  CONFIG,
  createGame,
  secondsToTicks,
  spawnCustomer,
  tick,
  type Config,
  type GameState,
  type PlayerId,
} from '@/src/sim'
import { hudPrompt } from '@/src/ui/prompts'
import { netGamePair } from './netGameHelpers'
import { openDay } from './simHelpers'

/*
 * 6.4: instant feedback when taking an order. The press at the register makes a sound, puts a
 * "thinking" bubble over the customer and tells the player the order is being taken, all at
 * once; the order itself shows `orderSeconds` (about 0.4 s) later.
 */

const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const AT_REGISTER = { x: center(1), y: center(5) }
const ORDER_TICKS = secondsToTicks(CONFIG.customers.orderSeconds)
const TICK_MS = 1000 / CONFIG.tickRate
const NO_SIGNALS: SignalFeed = { entries: [], note: null }
const INTERACT = { moveX: 0, moveY: 0, action: 'interact' } as const

/** A customer standing at the register, ready to order, and `taker` standing at it. */
function readyToOrder(taker: PlayerId = 'p1'): GameState {
  const game = { ...createGame(7, NO_ARRIVALS), day: openDay() }
  const spawned = spawnCustomer(game, NO_ARRIVALS)
  if (!spawned.ok) throw new Error(spawned.reason)
  return {
    ...spawned.value,
    players: spawned.value.players.map((p) =>
      p.id === taker ? { ...p, ...AT_REGISTER } : { ...p, x: center(9), y: center(3) }
    ),
    customers: spawned.value.customers.map((c) => ({
      ...c,
      x: center(1),
      y: center(7),
      tile: { x: 1, y: 7 },
      moving: false,
    })),
  }
}

function recorder() {
  const played: { kind: SoundCueKind; volume: number }[] = []
  const output: SoundOutput = {
    setVolume: () => {},
    play: (kind, volume) => played.push({ kind, volume }),
  }
  const count = (kind: SoundCueKind) => played.filter((p) => p.kind === kind).length
  return { output, played, count }
}

describe('taking an order: instant feedback', () => {
  it('reveals the order about 0.4 s after the press', () => {
    expect(CONFIG.customers.orderSeconds).toBeGreaterThanOrEqual(0.3)
    expect(CONFIG.customers.orderSeconds).toBeLessThanOrEqual(0.5)
    let s = tick(readyToOrder(), { p1: INTERACT }, NO_ARRIVALS)
    expect(s.customers[0].phase).toBe('ordering')
    // The press's own tick counts: revealed on the `ORDER_TICKS`th tick from the press.
    for (let i = 0; i < ORDER_TICKS - 2; i++) s = tick(s, {}, NO_ARRIVALS)
    expect(s.orders).toEqual([])
    s = tick(s, {}, NO_ARRIVALS)
    expect(s.orders).toHaveLength(1)
    expect(s.customers[0].phase).toBe('waiting')
  })

  it('sounds the register the moment the order starts, by whoever pressed', () => {
    const before = readyToOrder()
    const after = tick(before, { p1: INTERACT }, NO_ARRIVALS)
    expect(soundCues(before, after, 'p1', NO_ARRIVALS)).toEqual([
      { kind: 'orderStarted', source: 'self', key: 'orderStart:customer-1' },
    ])
    expect(soundCues(before, after, 'p2', NO_ARRIVALS)).toEqual([
      { kind: 'orderStarted', source: 'partner', key: 'orderStart:customer-1' },
    ])
    // Still ordering: no new sound.
    expect(soundCues(after, tick(after, {}, NO_ARRIVALS), 'p1', NO_ARRIVALS)).toEqual([])
  })

  it('shows a thinking bubble and the "being taken" prompt until the order is revealed', () => {
    const before = readyToOrder()
    expect(thinkingBubbles(before)).toEqual([])
    expect(hudPrompt(selectPlayerHud(before, 'p1', NO_ARRIVALS), DEFAULT_KEY_BINDINGS)).toEqual({
      key: 'E',
      text: "Take the customer's order",
    })

    let s = tick(before, { p1: INTERACT }, NO_ARRIVALS)
    expect(thinkingBubbles(s)).toEqual([{ customerId: 'customer-1', text: '…' }])
    expect(speechBubbles(s)).toEqual([])
    expect(hudPrompt(selectPlayerHud(s, 'p1', NO_ARRIVALS), DEFAULT_KEY_BINDINGS)).toEqual({
      key: null,
      text: 'Taking the order…',
    })
    // The partner sees the bubble too, and is told who's taking it if they come over.
    const partner = {
      ...s,
      players: s.players.map((p) =>
        p.id === 'p2' ? { ...p, x: AT_REGISTER.x + 400, y: AT_REGISTER.y } : p
      ),
    }
    expect(hudPrompt(selectPlayerHud(partner, 'p2', NO_ARRIVALS), DEFAULT_KEY_BINDINGS)).toEqual({
      key: null,
      text: 'Your partner is taking this order.',
    })

    for (let i = 0; i < ORDER_TICKS - 1; i++) s = tick(s, {}, NO_ARRIVALS)
    // Revealed: the order's own bubble takes over.
    expect(thinkingBubbles(s)).toEqual([])
    expect(speechBubbles(s).map((b) => b.customerId)).toEqual(['customer-1'])
  })

  it('does nothing harmful, and makes no new sound, when pressed again during the wait', () => {
    const out = recorder()
    const sounds = createSoundDirector({ output: out.output, selfId: 'p1', config: NO_ARRIVALS })
    let s = readyToOrder()
    let now = 0
    const frame = () => {
      now += TICK_MS
      sounds.update({ state: s, signals: NO_SIGNALS, gain: 1, now })
    }
    frame()
    s = tick(s, { p1: INTERACT }, NO_ARRIVALS)
    frame()
    expect(out.played.map((p) => p.kind)).toEqual(['orderStarted'])
    const started = s.customers[0].ordering
    // Mashing Interact through the wait.
    for (let i = 0; i < ORDER_TICKS - 2; i++) {
      s = tick(s, { p1: INTERACT }, NO_ARRIVALS)
      expect(s.customers[0].ordering).toEqual(started)
      frame()
    }
    expect(out.played.map((p) => p.kind)).toEqual(['orderStarted'])
    s = tick(s, { p1: INTERACT }, NO_ARRIVALS)
    frame()
    expect(s.orders).toHaveLength(1)
    expect(s.nextOrderNumber).toBe(2)
    expect(out.played.map((p) => p.kind)).toEqual(['orderStarted', 'orderTaken'])
  })
})

describe("a guest's refused prediction", () => {
  it('forgets the start it played, so the real start sounds again', () => {
    const queueing = readyToOrder('p2')
    // The guest's predicted press, then the host's refusal (back in the queue), then the order
    // really starting a while later.
    const predicted = tick(queueing, { p2: INTERACT }, NO_ARRIVALS)
    expect(predicted.customers[0].phase).toBe('ordering')
    const refused = { ...predicted, tick: predicted.tick + 2, customers: queueing.customers }
    expect(droppedOrderStarts(predicted, refused)).toEqual(['orderStart:customer-1'])
    expect(droppedOrderStarts(queueing, predicted)).toEqual([])
    const later = { ...refused, tick: refused.tick + 20 }
    const real = tick(later, { p2: INTERACT }, NO_ARRIVALS)

    const out = recorder()
    const sounds = createSoundDirector({ output: out.output, selfId: 'p2', config: NO_ARRIVALS })
    let now = 0
    for (const state of [queueing, predicted, refused, later, real]) {
      now += 1000
      sounds.update({ state, signals: NO_SIGNALS, gain: 1, now })
    }
    expect(out.count('orderStarted')).toBe(2)
  })
})

describe('the thinking bubble', () => {
  const view = { width: 1280, height: 800 }
  const none = { top: 0, right: 0, bottom: 0, left: 0 }
  const { width, height } = SPEECH_CONFIG.thinking
  const { gap, tailHeight } = SPEECH_CONFIG

  it("goes over the customer's head, its tail pointing down at them", () => {
    const place = placeBubble(
      { x: 600, y: 300 },
      { x: 600, y: 200 },
      width,
      height,
      view,
      none,
      [],
      'above'
    )!
    expect(place.below).toBe(false)
    expect(place.tip).toEqual({ x: 600, y: 200 - gap })
    expect(place.box.y + place.box.height).toBe(200 - gap - tailHeight)
    expect(place.tail).toBe(true)
  })

  it('goes under them only when there is no room over them', () => {
    const high = placeBubble(
      { x: 600, y: 120 },
      { x: 600, y: 20 },
      width,
      height,
      view,
      none,
      [],
      'above'
    )!
    expect(high.below).toBe(true)
  })
})

describe('taking an order online', () => {
  it("plays the guest's own press at once (predicted), and only once", async () => {
    const pair = await netGamePair({
      initialState: readyToOrder('p2'),
      config: NO_ARRIVALS,
      conditions: { latencyMs: 120 },
    })
    await pair.run(600)
    expect(pair.guest.getHud().focus?.action).toBe('takeOrder')
    // Every input the host gets that asks to interact.
    let interacts = 0
    pair.hostEnd.onMessage((data) => {
      const message = decodeGuestMessage(data)
      if (message?.t === 'input' && message.input.action === 'interact') interacts++
    })
    const host = recorder()
    const guest = recorder()
    const hostSounds = createSoundDirector({
      output: host.output,
      selfId: 'p1',
      config: NO_ARRIVALS,
    })
    const guestSounds = createSoundDirector({
      output: guest.output,
      selfId: 'p2',
      config: NO_ARRIVALS,
    })
    const frame = () => {
      const now = pair.clock.now()
      hostSounds.update({ state: pair.host.latestState(), signals: NO_SIGNALS, gain: 1, now })
      guestSounds.update({ state: pair.guest.latestState(), signals: NO_SIGNALS, gain: 1, now })
    }
    frame()
    pair.guestKeys.press('interact')
    // One guest tick: the press is on its way, far from the host yet.
    await pair.run(TICK_MS + 5, 5, frame)
    expect(pair.host.state.customers[0].phase).toBe('queueing')
    expect(guest.played).toEqual([{ kind: 'orderStarted', volume: 0.4 }])
    expect(SOUND_CONFIG.cues.orderStarted.volume).toBe(0.4)
    expect(pair.guest.getHud().focus?.reason).toBe('Taking the order…')
    // Its thinking bubble shows at once on the guest's screen too.
    expect(thinkingBubbles(pair.guest.getFrame().current)).toEqual([
      { customerId: 'customer-1', text: '…' },
    ])

    // Pressing again while it's being taken sends nothing.
    pair.guestKeys.press('interact')
    await pair.run(TICK_MS * 2, 5, frame)
    pair.guestKeys.press('interact')
    await pair.run(2000, 16, frame)

    expect(pair.host.state.orders).toHaveLength(1)
    expect(pair.host.state.customers[0].orderNumber).toBe(1)
    expect(interacts).toBe(1)
    // Heard once on each screen (the host's state arriving adds none), the order too.
    expect(guest.count('orderStarted')).toBe(1)
    expect(host.count('orderStarted')).toBe(1)
    expect(host.played.find((p) => p.kind === 'orderStarted')?.volume).toBeCloseTo(
      0.4 * SOUND_CONFIG.partnerVolume
    )
    expect(guest.count('orderTaken')).toBe(1)
    expect(host.count('orderTaken')).toBe(1)
  })

  it('adds no second sound when the host takes the order first', async () => {
    const start = readyToOrder('p2')
    // Both stand at the register: p1 west of p2.
    const initialState: GameState = {
      ...start,
      players: start.players.map((p) =>
        p.id === 'p1' ? { ...p, x: AT_REGISTER.x + 600, y: AT_REGISTER.y } : p
      ),
    }
    const pair = await netGamePair({
      initialState,
      config: NO_ARRIVALS,
      conditions: { latencyMs: 120 },
    })
    await pair.run(600)
    expect(pair.host.getHud().focus?.action).toBe('takeOrder')
    expect(pair.guest.getHud().focus?.action).toBe('takeOrder')
    const guest = recorder()
    const guestSounds = createSoundDirector({
      output: guest.output,
      selfId: 'p2',
      config: NO_ARRIVALS,
    })
    const frame = () =>
      guestSounds.update({
        state: pair.guest.latestState(),
        signals: NO_SIGNALS,
        gain: 1,
        now: pair.clock.now(),
      })
    frame()
    pair.hostKeys.press('interact')
    pair.guestKeys.press('interact')
    await pair.run(2000, 16, frame)
    // The host got there first; the guest's press was refused there.
    expect(pair.host.state.orders).toHaveLength(1)
    expect(guest.count('orderStarted')).toBe(1)
    expect(guest.count('orderTaken')).toBe(1)
  })
})
